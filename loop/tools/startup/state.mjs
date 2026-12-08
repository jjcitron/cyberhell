import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { TextDecoder } from 'node:util';
import { fileURLToPath } from 'node:url';

const LOCK_WAIT_MS = 2_000;
const LOCK_RETRY_MS = 25;
const MAX_JSON_BYTES = 512 * 1024;
const UTF8 = new TextDecoder('utf-8', { fatal: true });

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function safeRegularFile(filePath, label) {
  let stat;
  try {
    const absolute = path.resolve(filePath);
    const parsed = path.parse(absolute);
    let cursor = parsed.root;
    const parts = path.relative(parsed.root, absolute).split(path.sep).filter(Boolean);
    for (const part of parts) {
      cursor = path.join(cursor, part);
      const component = await fs.lstat(cursor);
      if (component.isSymbolicLink()) throw fail('unsafe_symlink', `${label} must not traverse a symlink: ${filePath}`);
    }
    stat = await fs.lstat(absolute);
  } catch (error) {
    if (error?.code === 'unsafe_symlink') throw error;
    throw fail(error.code === 'ENOENT' ? 'missing_file' : 'read_error', `${label} is not readable: ${filePath}`);
  }
  if (stat.isSymbolicLink()) throw fail('unsafe_symlink', `${label} must not be a symlink: ${filePath}`);
  if (!stat.isFile()) throw fail('unsafe_path', `${label} must be a regular file: ${filePath}`);
  return stat;
}

export async function sha256File(filePath) {
  await safeRegularFile(filePath, 'state file');
  const bytes = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

async function readJson(filePath, label) {
  const stat = await safeRegularFile(filePath, label);
  if (stat.size > MAX_JSON_BYTES) throw fail('file_too_large', `${label} exceeds the bounded JSON size: ${filePath}`);
  let text;
  try { text = UTF8.decode(await fs.readFile(filePath)); } catch (error) {
    if (error instanceof TypeError) throw fail('malformed_utf8', `${label} is not valid UTF-8: ${filePath}`);
    throw fail('read_error', `${label} could not be read: ${filePath}`);
  }
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('object required');
    return value;
  } catch { throw fail('malformed_json', `${label} must contain a JSON object: ${filePath}`); }
}

function mergePreserving(existing, candidate) {
  if (Object.hasOwn(existing, 'do_not') && Object.hasOwn(candidate, 'do_not')) {
    const preserved = Array.isArray(existing.do_not) && Array.isArray(candidate.do_not)
      ? existing.do_not.every((guard) => candidate.do_not.includes(guard))
      : JSON.stringify(existing.do_not) === JSON.stringify(candidate.do_not);
    if (!preserved) throw fail('guard_removal', 'Candidate would remove an existing do_not guard.');
  }
  const merged = { ...existing, ...candidate };
  if (existing.env && typeof existing.env === 'object' && !Array.isArray(existing.env)) {
    const incoming = candidate.env && typeof candidate.env === 'object' && !Array.isArray(candidate.env) ? candidate.env : {};
    merged.env = { ...existing.env, ...incoming };
  }
  return merged;
}

async function acquireLock(lockPath) {
  try {
    const existing = await fs.lstat(lockPath);
    if (existing.isSymbolicLink()) throw fail('unsafe_symlink', `State lock must not be a symlink: ${lockPath}`);
  } catch (error) {
    if (error?.code === 'unsafe_symlink') throw error;
    if (error?.code !== 'ENOENT') throw fail('lock_error', `Could not inspect state lock: ${lockPath}`);
  }
  const started = Date.now();
  while (Date.now() - started <= LOCK_WAIT_MS) {
    try {
      const handle = await fs.open(lockPath, 'wx', 0o600);
      await handle.writeFile(`${process.pid}\n`);
      return handle;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw fail('lock_error', `Could not acquire state lock: ${lockPath}`);
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
    }
  }
  throw fail('lock_timeout', `Timed out acquiring state lock: ${lockPath}`);
}

async function replaceFile(tempPath, targetPath) {
  try { await fs.rename(tempPath, targetPath); }
  catch { throw fail('atomic_replace_unavailable', `Atomic state replacement is unavailable: ${targetPath}`); }
}

export async function compareAndSwapState({ file, expectedSha256, input }) {
  if (!file || !input) throw fail('usage', '--file, --expected-sha256, and --input are required');
  if (!/^[a-f0-9]{64}$/i.test(String(expectedSha256 || ''))) throw fail('usage', '--expected-sha256 must be a SHA-256 hex digest');
  const filePath = path.resolve(file);
  const inputPath = path.resolve(input);
  const stateStat = await safeRegularFile(filePath, 'state file');
  if (stateStat.size > MAX_JSON_BYTES) throw fail('file_too_large', `state file exceeds the bounded JSON size: ${filePath}`);
  await safeRegularFile(inputPath, 'candidate file');
  const lockPath = `${filePath}.lock`;
  const lock = await acquireLock(lockPath);
  let tempPath;
  try {
    const actual = await sha256File(filePath);
    if (actual.toLowerCase() !== String(expectedSha256).toLowerCase()) throw fail('hash_mismatch', 'State changed before the compare-and-swap update.');
    const existing = await readJson(filePath, 'state file');
    const candidate = await readJson(inputPath, 'candidate file');
    const merged = mergePreserving(existing, candidate);
    const text = `${JSON.stringify(merged, null, 2)}\n`;
    tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    const tempHandle = await fs.open(tempPath, 'wx', 0o600);
    await tempHandle.writeFile(text, 'utf8');
    await tempHandle.close();
    const beforeReplaceHash = await sha256File(filePath);
    if (beforeReplaceHash.toLowerCase() !== String(expectedSha256).toLowerCase()) throw fail('hash_mismatch', 'State changed before atomic replacement.');
    await safeRegularFile(filePath, 'state file');
    await replaceFile(tempPath, filePath);
    tempPath = null;
    const intendedHash = crypto.createHash('sha256').update(text).digest('hex');
    const publishedHash = await sha256File(filePath);
    if (publishedHash !== intendedHash) throw fail('concurrent_write', 'Published state was changed by another writer; their bytes were preserved.');
    return { file: filePath, sha256: publishedHash, lock_scope: 'cooperative', external_writers: 'not prevented', preserved_keys: Object.keys(existing), preserved_env_keys: existing.env && typeof existing.env === 'object' ? Object.keys(existing.env) : [] };
  } finally {
    if (tempPath) await fs.unlink(tempPath).catch(() => {});
    await lock.close().catch(() => {});
    await fs.unlink(lockPath).catch(() => {});
  }
}

function cliArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--file') args.file = argv[++index];
    else if (arg === '--expected-sha256') args.expectedSha256 = argv[++index];
    else if (arg === '--input') args.input = argv[++index];
    else throw fail('usage', `Unknown argument: ${arg}`);
  }
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await compareAndSwapState(cliArgs(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    process.stderr.write(`${error.code || 'error'}: ${error.message}\n`);
    process.exitCode = 1;
  }
}
