import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn as defaultSpawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { TextDecoder } from 'node:util';
import { fileURLToPath } from 'node:url';

const SCHEMA_VERSION = 1;
const CHILD_LIMIT_MS = 10_000;
const TOTAL_LIMIT_MS = 30_000;
const MAX_TEXT_BYTES = 128 * 1024;
// The host openfiles board is append-only and currently exceeds 256 KiB. Keep
// the read bounded, but large enough to inspect the full ownership history.
const MAX_BOARD_BYTES = 4 * 1024 * 1024;
const UTF8 = new TextDecoder('utf-8', { fatal: true });
const WINDOWS1252 = new TextDecoder('windows-1252');
const REQUIRED_HARNESS_DOCS = [
  'AGENTS.md',
  'CODEX.md',
  'CLAUDE.md',
  'GROK.md',
  'GEMINI.md',
  path.join('.github', 'copilot-instructions.md'),
];
const OPTIONAL_HARNESS_DOCS = ['CODEX.md', 'GROK.md', 'GEMINI.md', path.join('.github', 'copilot-instructions.md')];
const SAFE_STATE_FILES = [
  path.join('loop', 'memory', 'STATE.md'),
  path.join('loop', 'memory', 'state.json'),
  path.join('loop', 'memory', 'AGENT_NOTES.md'),
  path.join('loop', 'memory', 'trust.tsv'),
  path.join('loop', 'memory', 'dispatch.tsv'),
  path.join('loop', 'memory', 'usage.log'),
  path.join('loop', 'goals', 'startup-rollout.md'),
];

const isoNow = () => new Date().toISOString();
const cleanString = (value) => String(value ?? '').trim();
const normalizePath = (value) => cleanString(value).replaceAll('\\', '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase();
const isAbsoluteAny = (value) => path.isAbsolute(value) || /^[a-z]:[\\/]/i.test(value) || value.startsWith('\\\\');
const isWithin = (candidate, parent) => {
  const child = normalizePath(candidate);
  const base = normalizePath(parent);
  return child === base || child.startsWith(`${base}/`);
};

function reason(code, message, sourcePath, { blocks = false, limited = true } = {}) {
  return { code, message, ...(sourcePath ? { source_path: sourcePath } : {}), blocks, limited };
}

async function lstatSafe(filePath) {
  try {
    const absolute = path.resolve(filePath);
    const parsed = path.parse(absolute);
    let cursor = parsed.root;
    const parts = path.relative(parsed.root, absolute).split(path.sep).filter(Boolean);
    for (const [index, part] of parts.entries()) {
      cursor = path.join(cursor, part);
      const component = await fs.lstat(cursor);
      if (component.isSymbolicLink()) return { status: 'unknown', code: 'unsafe_symlink', stat: component };
      if (index < parts.length - 1 && !component.isDirectory()) return { status: 'unknown', code: 'unsafe_path', stat: component };
      if (index === parts.length - 1) {
        if (!component.isFile() && !component.isDirectory()) return { status: 'unknown', code: 'unsafe_path', stat: component };
        return { status: 'present', stat: component };
      }
    }
    const stat = await fs.lstat(absolute);
    return { status: 'present', stat };
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return { status: 'missing' };
    return { status: 'unknown', code: 'read_error', error };
  }
}

async function readSafe(filePath, maxBytes = MAX_TEXT_BYTES) {
  const checked = await lstatSafe(filePath);
  if (checked.status !== 'present' || !checked.stat.isFile()) return { ...checked, path: filePath };
  if (checked.stat.size > maxBytes) return { status: 'unknown', code: 'file_too_large', path: filePath };
  try {
    return { status: 'present', path: filePath, text: UTF8.decode(await fs.readFile(filePath)), stat: checked.stat };
  } catch (error) {
    return { status: 'unknown', code: error instanceof TypeError ? 'malformed_utf8' : 'read_error', path: filePath, error };
  }
}

async function readBoardSafe(filePath) {
  const checked = await lstatSafe(filePath);
  if (checked.status !== 'present' || !checked.stat.isFile()) return { ...checked, path: filePath };
  if (checked.stat.size > MAX_BOARD_BYTES) return { status: 'unknown', code: 'file_too_large', path: filePath };
  try {
    const bytes = await fs.readFile(filePath);
    try { return { status: 'present', path: filePath, text: UTF8.decode(bytes), stat: checked.stat, encoding: 'utf-8' }; }
    catch { return { status: 'present', path: filePath, text: WINDOWS1252.decode(bytes), stat: checked.stat, encoding: 'windows-1252-fallback', encoding_limited: true }; }
  } catch (error) {
    return { status: 'unknown', code: 'read_error', path: filePath, error };
  }
}

function parseTimestamp(value) {
  const source = cleanString(value);
  const milliseconds = Date.parse(source);
  if (!source || Number.isNaN(milliseconds)) return { value: source || null, status: 'unknown' };
  const age = Date.now() - milliseconds;
  return {
    value: source,
    iso: new Date(milliseconds).toISOString(),
    status: age < 0 ? 'future' : age > 24 * 60 * 60 * 1000 ? 'stale' : 'recent',
    age_ms: age,
    source: 'board_timestamp',
  };
}

function expandBraces(value, limit = 64) {
  const start = value.indexOf('{');
  if (start < 0) return [value];
  const end = value.indexOf('}', start + 1);
  if (end < 0) return [value];
  const parts = value.slice(start + 1, end).split(',');
  if (parts.length > limit) return [value];
  const expanded = [];
  for (const part of parts) {
    for (const rest of expandBraces(`${value.slice(0, start)}${part}${value.slice(end + 1)}`, limit)) {
      expanded.push(rest);
      if (expanded.length >= limit) return expanded;
    }
  }
  return expanded;
}

function pathTokens(value) {
  const body = cleanString(value).replace(/^['"]|['"]$/g, '');
  const starts = [];
  const windows = /[a-z]:[\\/]/gi;
  for (const match of body.matchAll(windows)) starts.push(match.index);
  if (starts.length) {
    return starts.map((start, index) => body.slice(start, starts[index + 1] ?? body.length)
      .trim().replace(/[;,]+$/, '').replace(/^['"]|['"]$/g, ''));
  }
  return body.split(/\s+/).map((item) => item.replace(/[;,]+$/, '')).filter(Boolean);
}

function normalizeJob(value) {
  return cleanString(value).replace(/\s+(?:complete|done|pushed|finished|resolved)\b.*$/i, '')
    .replace(/\s+vibe-\d+\b.*$/i, '').split(/\s+(?:[—–-]{1,2}|â.{1,3})\s+|;|\s+\(|\s+delegated\b/i, 1)[0].trim().toLowerCase();
}

function patternIsRelevant(pattern, root) {
  let candidate = cleanString(pattern).replace(/^['"]|['"]$/g, '');
  if (!candidate) return false;
  // Global host claims must use absolute paths; resolving every relative word
  // against this project would make unrelated historical claims look active.
  if (!isAbsoluteAny(candidate)) return false;
  const rootName = normalizePath(root);
  const candidateName = normalizePath(candidate);
  const firstGlob = candidateName.search(/[?*[]/);
  if (firstGlob < 0) return isWithin(candidateName, rootName) || isWithin(rootName, candidateName);
  const prefix = candidateName.slice(0, firstGlob).replace(/\/$/, '');
  return Boolean(prefix) && (isWithin(prefix, rootName) || isWithin(rootName, prefix));
}

function patternCovers(release, claim, root) {
  const releaseName = normalizePath(isAbsoluteAny(release) ? release : path.resolve(root, release));
  const claimName = normalizePath(isAbsoluteAny(claim) ? claim : path.resolve(root, claim));
  const releaseGlob = /[?*[]/.test(releaseName);
  const claimGlob = /[?*[]/.test(claimName);
  if (!releaseGlob && !claimGlob) return releaseName === claimName;
  const releasePrefix = releaseName.split(/[?*[]/, 1)[0].replace(/\/$/, '');
  const claimPrefix = claimName.split(/[?*[]/, 1)[0].replace(/\/$/, '');
  if (!releaseGlob) return claimGlob && (releaseName === claimPrefix || isWithin(claimPrefix, releaseName));
  return isWithin(claimPrefix, releasePrefix) || releasePrefix === claimPrefix;
}

function releaseCoversClaim(releasePaths, claimPaths, root) {
  return claimPaths.every((claim) => releasePaths.some((release) => patternCovers(release, claim, root)));
}

function redactCommand(command) {
  return String(command).replace(/([A-Z_]*(?:TOKEN|SECRET|PASSWORD|PASS|KEY|CREDENTIAL)[A-Z_]*)\s*=\s*("[^"]*"|'[^']*'|\S+)/gi, '$1=[REDACTED]')
    .replace(/((?:token|secret|password|pass|key|credential)[\w-]*\s*[:=]\s*["']?)([^\s"']+)/gi, '$1[REDACTED]');
}

function claimsMatch(left, right, root) {
  const a = left.flatMap((item) => expandBraces(item));
  const b = right.flatMap((item) => expandBraces(item));
  return a.some((one) => b.some((two) => {
    const oneName = isAbsoluteAny(one) ? normalizePath(one) : normalizePath(path.resolve(root, one));
    const twoName = isAbsoluteAny(two) ? normalizePath(two) : normalizePath(path.resolve(root, two));
    const oneStatic = oneName.split(/[?*[]/, 1)[0].replace(/\/$/, '');
    const twoStatic = twoName.split(/[?*[]/, 1)[0].replace(/\/$/, '');
    return isWithin(oneStatic, twoStatic) || isWithin(twoStatic, oneStatic);
  }));
}

function parseBoardEvents(text, sourcePath, root) {
  const events = [];
  const malformed = [];
  for (const [lineNumber, line] of text.split(/\r?\n/).entries()) {
    if (!/\b(?:CLAIM|RELEASE)\b/i.test(line)) continue;
    const standard = line.match(/^\s*\[([^\]]+)\]\s+\[([^\]]+)\]\s+(CLAIM|RELEASE)\s+(.+?)(?:\s+\(job:\s*([^)]*)\))?\s*$/i);
    const prefix = line.match(/^\s*(CLAIM|RELEASE)\s+\[([^\]]+)\]\s+\[([^\]]+)\]\s+(.+?)(?:\s+(?:[—–-]{1,2}|â.{1,3})\s+.*)?\s*$/i);
    const match = standard || (prefix && [prefix[0], prefix[2], prefix[3], prefix[1], prefix[4], '']);
    if (!match) {
      if (new RegExp(normalizePath(root).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(normalizePath(line))) {
        malformed.push({ line: lineNumber + 1, source_path: sourcePath, status: 'unknown', code: 'malformed_ownership' });
      }
      continue;
    }
    const suffix = match[4].match(/\s+(?:[—–-]{1,2}|â.{1,3})\s+(.+)$/);
    const pathText = (!match[5] && suffix) ? match[4].slice(0, suffix.index).trim() : match[4];
    const eventJob = cleanString(match[5] || (suffix ? suffix[1] : ''));
    const paths = pathTokens(pathText).flatMap((item) => expandBraces(item));
    const relevant = paths.some((item) => patternIsRelevant(item, root));
    if (!relevant) continue;
    const timestamp = parseTimestamp(match[1]);
    events.push({
      type: match[3].toUpperCase(), actor: cleanString(match[2]), job: eventJob, job_key: normalizeJob(eventJob),
      paths, timestamp, source_path: sourcePath, line: lineNumber + 1,
    });
    if (timestamp.status === 'unknown' || paths.length === 0) {
      malformed.push({ line: lineNumber + 1, source_path: sourcePath, status: 'unknown', code: 'malformed_ownership' });
    }
  }
  return { events, malformed };
}

function summarizeClaims(events, malformed, root, ownJobName = null) {
  const evidence = [];
  const conflicts = [];
  const history = { claims_scanned: 0, released_claims: 0, releases_scanned: events.filter(item => item.type === 'RELEASE').length, malformed_rows: malformed.length };
  const sorted = [...events].sort((a, b) => (Date.parse(a.timestamp.value || '') || 0) - (Date.parse(b.timestamp.value || '') || 0));
  for (const event of events) {
    if (event.type !== 'CLAIM') continue;
    history.claims_scanned += 1;
    const released = sorted.some((other) => other.type === 'RELEASE'
      && releaseCoversClaim(other.paths, event.paths, root)
      && event.actor === other.actor
      && (!event.job_key || !other.job_key || event.job_key === other.job_key)
      && event.timestamp.status !== 'unknown'
      && other.timestamp.status !== 'unknown'
      && Date.parse(other.timestamp.value) >= Date.parse(event.timestamp.value));
    const ownJob = Boolean(ownJobName && event.job_key === normalizeJob(ownJobName));
    const item = {
      type: 'CLAIM', actor: event.actor, job: event.job || null, paths: event.paths,
      source_path: event.source_path, line: event.line, timestamp: event.timestamp,
      active: !released, own_job: ownJob,
      freshness: event.timestamp.status,
    };
    if (released) history.released_claims += 1;
    else evidence.push(item);
    if (!released && !ownJob) conflicts.push(item);
  }
  for (const item of malformed) evidence.push(item);
  return { evidence, conflicts, history, malformed: malformed.length > 0 };
}

function childResultError(error, args) {
  return { status: 'unknown', code: error?.code === 'ETIMEDOUT' ? 'subprocess_timeout' : 'git_failed', error: String(error?.message || error), args };
}

export function runCommand(args, { cwd, executable = 'git', spawnImpl = defaultSpawn, deadline = performance.now() + CHILD_LIMIT_MS } = {}) {
  const remaining = Math.max(1, Math.min(CHILD_LIMIT_MS, deadline - performance.now()));
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  const gitArgs = executable === 'git' ? ['-c', 'core.fsmonitor=false', ...args] : args;
  return new Promise((resolve) => {
    let child;
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timer;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };
    try {
      child = spawnImpl(executable, gitArgs, { cwd, env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout?.on('data', (chunk) => { stdout += String(chunk); if (stdout.length > MAX_TEXT_BYTES) child.kill?.(); });
      child.stderr?.on('data', (chunk) => { stderr += String(chunk); if (stderr.length > MAX_TEXT_BYTES) child.kill?.(); });
      child.once?.('error', (error) => finish(childResultError(error, args)));
      child.once?.('close', (code, signal) => finish({ status: code === 0 ? 'present' : 'unknown', code: code === 0 ? null : 'git_failed', exit_code: code, signal, stdout: stdout.slice(0, MAX_TEXT_BYTES), stderr: stderr.slice(0, MAX_TEXT_BYTES), args }));
      timer = setTimeout(() => { child.kill?.(); finish({ status: 'unknown', code: 'subprocess_timeout', args }); }, remaining);
    } catch (error) {
      finish(childResultError(error, args));
    }
  });
}

async function establishInput(inputPath) {
  const requested = path.resolve(inputPath || process.cwd());
  const checked = await lstatSafe(requested);
  if (checked.status !== 'present' || !checked.stat.isDirectory()) {
    return { requested, safe: false, status: checked.status, code: checked.code || 'unsafe_path' };
  }
  try {
    const real = await fs.realpath(requested);
    return { requested, real, safe: true };
  } catch (error) {
    return { requested, safe: false, status: 'unknown', code: 'unsafe_path', error };
  }
}

async function gitInfo(input, context) {
  const info = { status: 'unknown', root: null, git_dir: null, branch: null, head: null, dirty: null, worktree: null, evidence: [] };
  const rootResult = await runCommand(['rev-parse', '--show-toplevel'], { cwd: input.requested, spawnImpl: context.spawnImpl, deadline: context.deadline });
  info.evidence.push(rootResult);
  if (rootResult.status !== 'present' || !rootResult.stdout?.trim()) return info;
  info.root = path.resolve(rootResult.stdout.trim());
  const [gitDir, inside, branch, head, status] = await Promise.all([
    runCommand(['rev-parse', '--git-dir'], { cwd: input.requested, spawnImpl: context.spawnImpl, deadline: context.deadline }),
    runCommand(['rev-parse', '--is-inside-work-tree'], { cwd: input.requested, spawnImpl: context.spawnImpl, deadline: context.deadline }),
    runCommand(['symbolic-ref', '--short', '-q', 'HEAD'], { cwd: input.requested, spawnImpl: context.spawnImpl, deadline: context.deadline }),
    runCommand(['rev-parse', 'HEAD'], { cwd: input.requested, spawnImpl: context.spawnImpl, deadline: context.deadline }),
    runCommand(['status', '--porcelain=v1', '-uno'], { cwd: input.requested, spawnImpl: context.spawnImpl, deadline: context.deadline }),
  ]);
  info.evidence.push(gitDir, inside, branch, head, status);
  info.git_dir = gitDir.status === 'present' ? gitDir.stdout.trim() : null;
  info.branch = branch.status === 'present' && branch.stdout.trim() ? branch.stdout.trim() : '(detached)';
  info.head = head.status === 'present' ? head.stdout.trim() : null;
  info.dirty = status.status === 'present' ? Boolean(status.stdout.trim()) : null;
  const resolvedGitDir = info.git_dir && (isAbsoluteAny(info.git_dir) ? info.git_dir : path.resolve(info.root, info.git_dir));
  info.worktree = Boolean(resolvedGitDir && normalizePath(resolvedGitDir) !== normalizePath(path.join(info.root, '.git')));
  info.status = info.head && info.dirty !== null ? 'present' : 'unknown';
  return info;
}

async function instructionChain(root, cwd) {
  const chain = [];
  const target = isWithin(cwd, root) ? cwd : root;
  const relative = path.relative(root, target);
  const directories = [root];
  if (relative && relative !== '.') {
    let current = root;
    for (const segment of relative.split(path.sep)) { current = path.join(current, segment); directories.push(current); }
  }
  for (const directory of directories) {
    for (const name of ['AGENTS.md', 'AGENTS.override.md', 'AGENTS.override']) {
      const filePath = path.join(directory, name);
      const read = await readSafe(filePath);
      if (read.status === 'present') chain.push({ path: filePath, kind: name.startsWith('AGENTS.override') ? 'override' : 'instruction', precedence: chain.length });
      else if (read.status === 'unknown') chain.push({ path: filePath, kind: 'unknown', status: 'unknown', code: read.code, precedence: chain.length });
    }
  }
  return chain;
}

function documentedFromText(text, sourcePath) {
  const commands = [];
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { inFence = !inFence; continue; }
    if (inFence && /^\s*(?:[$#]|(?:node|npm|pnpm|git|bash|sh|powershell|pwsh)\s)/i.test(line)) {
      commands.push({ source_path: sourcePath, command: redactCommand(line.trim().replace(/^[$#]\s*/, '')), executed: false });
      if (commands.length >= 50) break;
    }
  }
  return commands;
}

function packageEvidence(packageRead, sourcePath) {
  if (packageRead.status !== 'present') return { status: packageRead.status, path: sourcePath, ...(packageRead.code ? { code: packageRead.code } : {}) };
  try {
    const parsed = JSON.parse(packageRead.text);
    const scripts = parsed && typeof parsed.scripts === 'object' && parsed.scripts !== null ? parsed.scripts : {};
    const commands = Object.entries(scripts).filter(([, value]) => typeof value === 'string').map(([name, command]) => ({ source_path: sourcePath, name, command: redactCommand(command), executed: false }));
    return { status: 'present', path: sourcePath, name: typeof parsed.name === 'string' ? parsed.name : null, commands };
  } catch {
    return { status: 'unknown', path: sourcePath, code: 'malformed_config' };
  }
}

async function stateEvidence(root) {
  const evidence = [];
  for (const relative of SAFE_STATE_FILES) {
    const filePath = path.join(root, relative);
    const read = await readSafe(filePath, MAX_TEXT_BYTES);
    const item = { path: filePath, relative, status: read.status, ...(read.code ? { code: read.code } : {}) };
    if (read.status === 'present') {
      item.bytes = read.stat.size;
      item.modified_at = read.stat.mtime.toISOString();
      if (relative.toLowerCase().endsWith('.json')) {
        try {
          const parsed = JSON.parse(read.text);
          item.json = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? 'object' : 'unknown';
          if (item.json === 'unknown') { item.status = 'unknown'; item.code = 'malformed_config'; }
        } catch {
          item.status = 'unknown';
          item.code = 'malformed_config';
        }
      }
      const timestamp = read.text.match(/(?:updated|timestamp|as_of)\s*[:=]\s*["']?([^"'\s]+(?:[T ][^"'\s]+)?)/i);
      if (timestamp) item.source_timestamp = timestamp[1];
    }
    evidence.push(item);
  }
  return evidence;
}

async function boardEvidence(root, hostBoardsDir, ownJobName) {
  const candidates = [hostBoardsDir, 'C:\\Dev\\agentnotes', path.resolve(root, '..', 'agentnotes')].filter(Boolean);
  const directories = [...new Set(candidates.map((item) => path.resolve(item)))];
  const unknownDirectories = [];
  for (const directory of directories) {
    const marker = await lstatSafe(directory);
    if (marker.status === 'unknown') { unknownDirectories.push({ directory, status: 'unknown', code: marker.code || 'unsafe_path' }); continue; }
    if (marker.status !== 'present' || !marker.stat.isDirectory()) continue;
    const boards = {};
    let parsedClaims = { events: [], malformed: [] };
    for (const name of ['notes.txt', 'jobs.txt', 'openfiles.txt']) {
      const filePath = path.join(directory, name);
      const read = await readBoardSafe(filePath);
      boards[name] = { path: filePath, status: read.status, ...(read.code ? { code: read.code } : {}), ...(read.encoding ? { encoding: read.encoding } : {}), ...(read.encoding_limited ? { encoding_limited: true } : {}) };
      if (read.status === 'present') {
        boards[name].bytes = read.stat.size;
        boards[name].modified_at = read.stat.mtime.toISOString();
        if (name === 'openfiles.txt') parsedClaims = parseBoardEvents(read.text, filePath, root);
      } else if (name === 'openfiles.txt' && read.status === 'unknown') {
        parsedClaims.malformed.push({ source_path: filePath, status: 'unknown', code: read.code || 'unsafe_path' });
      }
    }
    return { directory, boards, claims: summarizeClaims(parsedClaims.events, parsedClaims.malformed, root, ownJobName) };
  }
  return { directory: unknownDirectories[0]?.directory || null, optional: true, boards: {}, unknown: unknownDirectories, claims: { evidence: unknownDirectories, conflicts: [], malformed: unknownDirectories.length > 0 } };
}

function textOutput(report) {
  const lines = [`readiness: ${report.readiness}`, `root: ${report.git.root || report.input.path}`, `branch: ${report.git.branch || 'unknown'}`, `head: ${report.git.head || 'unknown'}`, `dirty: ${report.git.dirty === null ? 'unknown' : report.git.dirty}`, `reasons: ${report.reasons.length}`];
  for (const item of report.reasons) lines.push(`- ${item.code}: ${item.message}`);
  lines.push(`required docs: ${report.instructions.present.length}/${report.instructions.required.length} present`);
  lines.push(`documented commands: ${report.documented_commands.length} (executed: none)`);
    lines.push(`claims: ${report.claims.conflicts.length} conflicting active claim(s)`);
    for (const item of report.claims.conflicts) lines.push(`- ${item.actor} / ${item.job || "unknown job"}: ${item.paths.join(", ")} (${item.source_path}:${item.line})`);
    for (const item of report.claims.evidence.filter(item => item.status === "unknown")) lines.push(`- ownership unknown: ${item.code} (${item.source_path}:${item.line})`);
  return `${lines.join('\n')}\n`;
}

async function runPreflightInternal({ root = process.cwd(), intent = 'inspect', spawnImpl = defaultSpawn, hostBoardsDir, job = null, totalTimeoutMs = TOTAL_LIMIT_MS } = {}) {
  const startedAt = isoNow();
  const started = performance.now();
  const selectedIntent = ['inspect', 'diagnose', 'change'].includes(intent) ? intent : 'inspect';
  const input = await establishInput(root);
  const report = {
    schema_version: SCHEMA_VERSION, readiness: 'READY', reasons: [], intent: selectedIntent,
    input: { path: input.requested, status: input.safe ? 'present' : input.status || 'unknown' },
    git: { status: 'unknown', root: null, branch: null, head: null, dirty: null, worktree: null, evidence: [] },
    instructions: { required: REQUIRED_HARNESS_DOCS, optional: OPTIONAL_HARNESS_DOCS, present: [], missing: [], optional_missing: [], unknown: [], chain: [] },
    documented_commands: [],
    state: { evidence: [], timestamps: { started_at: startedAt } },
    claims: { board: null, evidence: [], conflicts: [], malformed: false },
    skills: { selected: [], autoloaded: false },
  };
  if (!input.safe) {
    report.reasons.push(reason(input.code || 'unsafe_path', 'The requested startup path is not a safe, readable directory.', input.requested, { blocks: selectedIntent === 'change' }));
    report.readiness = selectedIntent === 'change' ? 'BLOCKED' : 'LIMITED';
    report.state.timestamps.finished_at = isoNow();
    report.state.timestamps.elapsed_ms = Math.round(performance.now() - started);
    return report;
  }
  const context = { spawnImpl, deadline: started + Math.min(totalTimeoutMs, TOTAL_LIMIT_MS) };
  report.git = await gitInfo(input, context);
  const discoveredRoot = report.git.root && isWithin(input.requested, report.git.root) ? report.git.root : input.real;
  report.input.git_root = discoveredRoot;
  if (report.git.status !== 'present') report.reasons.push(reason('git_unknown', 'Git root, HEAD, or dirty state could not be established.', input.requested, { blocks: selectedIntent === 'change' }));
  if (report.git.root && !isWithin(input.requested, report.git.root)) report.reasons.push(reason('unsafe_git_root', 'Git resolved outside the requested path.', report.git.root, { blocks: selectedIntent === 'change' }));
  for (const relative of REQUIRED_HARNESS_DOCS) {
    const filePath = path.join(discoveredRoot, relative);
    const read = await readSafe(filePath);
    if (read.status === 'present') {
      report.instructions.present.push(relative);
      report.documented_commands.push(...documentedFromText(read.text, filePath));
    } else if (read.status === 'missing') report.instructions.missing.push(relative);
    else {
      report.instructions.unknown.push({ path: relative, code: read.code || 'unknown' });
      report.reasons.push(reason(read.code || 'instruction_unknown', `Required instruction source could not be read safely: ${relative}.`, filePath, { blocks: selectedIntent === 'change' }));
    }
  }
  report.instructions.optional_missing = report.instructions.missing.filter((item) => OPTIONAL_HARNESS_DOCS.includes(item));
  const requiredMissing = report.instructions.missing.filter((item) => !OPTIONAL_HARNESS_DOCS.includes(item));
  if (requiredMissing.length) report.reasons.push(reason('missing_instruction', `${requiredMissing.length} required harness instruction source(s) are missing.`, discoveredRoot));
  report.instructions.chain = await instructionChain(discoveredRoot, input.requested);
  for (const item of report.instructions.chain) if (item.status === 'unknown') report.reasons.push(reason(item.code || 'instruction_unknown', 'A nested instruction source is unsafe or unreadable.', item.path, { blocks: selectedIntent === 'change' }));
  const packagePath = path.join(discoveredRoot, 'package.json');
  const packageReport = packageEvidence(await readSafe(packagePath), packagePath);
  report.state.package = packageReport.status;
  if (packageReport.status === 'present') {
    report.documented_commands.push(...packageReport.commands);
  } else if (packageReport.status === 'unknown') {
    report.reasons.push(reason(packageReport.code || 'package_unknown', 'package.json is malformed or unsafe; its commands were not run.', packagePath, { blocks: selectedIntent === 'change' }));
  }
  report.state.evidence = await stateEvidence(discoveredRoot);
  for (const item of report.state.evidence) if (item.status === 'unknown') report.reasons.push(reason(item.code || 'state_unknown', 'A known state source is unsafe or unreadable.', item.path, { blocks: selectedIntent === 'change' }));
  const board = await boardEvidence(discoveredRoot, hostBoardsDir, job);
  const { claims: boardClaims, ...boardMetadata } = board;
  report.claims.board = boardMetadata;
  report.claims.evidence = board.claims.evidence;
  report.claims.conflicts = board.claims.conflicts;
  report.claims.history = boardClaims.history;
  report.claims.malformed = board.claims.malformed;
  if (report.claims.malformed) report.reasons.push(reason('malformed_ownership', 'Relevant ownership evidence is malformed; no claim was assumed released.', board.directory, { blocks: selectedIntent === 'change' }));
  if (report.claims.conflicts.length) report.reasons.push(reason('active_claim_conflict', 'A relevant active claim is held by another job; inspect is safe, change is blocked.', report.claims.conflicts[0].source_path, { blocks: selectedIntent === 'change' }));
  report.state.timestamps.finished_at = isoNow();
  report.state.timestamps.elapsed_ms = Math.round(performance.now() - started);
  const blocked = report.reasons.some((item) => item.blocks);
  const limited = report.reasons.some((item) => item.limited);
  report.readiness = blocked ? 'BLOCKED' : limited ? 'LIMITED' : 'READY';
  return report;
}

function timeoutReport(root, intent) {
  return {
    schema_version: SCHEMA_VERSION, readiness: intent === 'change' ? 'BLOCKED' : 'LIMITED', intent,
    reasons: [reason('total_timeout', 'Startup preflight exceeded its real-time deadline.', path.resolve(root), { blocks: intent === 'change' })],
    input: { path: path.resolve(root), status: 'unknown' },
    git: { status: 'unknown', root: null, branch: null, head: null, dirty: null, worktree: null, evidence: [] },
    instructions: { required: REQUIRED_HARNESS_DOCS, optional: OPTIONAL_HARNESS_DOCS, present: [], missing: [], optional_missing: [], unknown: [], chain: [] },
    documented_commands: [], state: { evidence: [], timestamps: { started_at: isoNow(), finished_at: isoNow() } },
    claims: { board: null, evidence: [], conflicts: [], malformed: false }, skills: { selected: [], autoloaded: false },
  };
}

export async function runPreflight(options = {}) {
  const totalTimeoutMs = Math.max(1, Math.min(Number.isFinite(options.totalTimeoutMs) ? options.totalTimeoutMs : TOTAL_LIMIT_MS, TOTAL_LIMIT_MS));
  const intent = ['inspect', 'diagnose', 'change'].includes(options.intent) ? options.intent : 'inspect';
  let timer;
  try {
    return await Promise.race([
      runPreflightInternal({ ...options, totalTimeoutMs }),
      new Promise((resolve) => { timer = setTimeout(() => resolve(timeoutReport(options.root || process.cwd(), intent)), totalTimeoutMs); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseArgs(argv) {
  const args = { root: process.cwd(), format: 'text', intent: 'inspect' };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--root') args.root = argv[++index];
    else if (item === '--format') args.format = argv[++index];
    else if (item === '--intent') args.intent = argv[++index];
    else if (item === '--job') args.job = argv[++index];
    else throw new Error(`Unknown argument: ${item}`);
  }
  if (!['json', 'text'].includes(args.format)) throw new Error('--format must be json or text');
  if (!['inspect', 'diagnose', 'change'].includes(args.intent)) throw new Error('--intent must be inspect, diagnose, or change');
  return args;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const report = await runPreflight(args);
    process.exitCode = report.readiness === 'BLOCKED' ? 1 : 0;
    process.stdout.write(args.format === 'json' ? `${JSON.stringify(report, null, 2)}\n` : textOutput(report), () => {
      // A hung filesystem read must not keep the CLI alive past its deadline.
      if (report.reasons.some(item => item.code === 'total_timeout')) process.exit(process.exitCode);
    });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
