const fields = 'level_id stage attempt_num cause_of_death checkpoint_or_zone time_alive_sec progress_pct duration_sec deaths_in_level score reason max_level total_deaths session_duration_sec'.split(' ')

function safe(fn) {
  return (...args) => {
    try { return fn(...args) } catch { return undefined }
  }
}

function clean(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value)
  if (typeof value === 'string' && !value.includes('@')) return value.slice(0, 60)
}

function gate(host, location, nav) {
  const query = new URLSearchParams(location.search)
  if (!/^https?:$/.test(location.protocol)) return 'protocol'
  if (!host || /(^|\.)(localhost|local)$|^(127|10|192\.168|172\.(1[6-9]|2\d|3[01])|169\.254)\.|^\[(::1|f[cd]|fe[89ab]|::ffff:)/i.test(host)) return 'local'
  if (nav.webdriver || /headless|(?:^|[^u])bot\b|crawl|spider|slurp|lighthouse|facebookexternalhit/i.test(nav.userAgent)) return 'automation'
  for (const flag of ['dev','test','internal','shot','capture','qa']) {
    if (query.has(flag)) return flag
  }
  if (query.get('telemetry') === '0') return 'telemetry'
  if (host.endsWith('.vercel.app') && query.get('analytics') !== 'preview') return 'preview'
  return false
}

export function createAnalytics(options = {}) {
  const log = []
  const env = safe(() => options.env ?? globalThis)() || {}
  const win = safe(() => env.window)()
  const doc = safe(() => win.document)()
  const loc = safe(() => env.location || win.location)() || {}
  const nav = safe(() => env.navigator || win.navigator)() || {}
  const host = safe(() => loc.hostname.toLowerCase().replace(/\.$/, ''))() || ''
  const mutedBy = win ? (safe(gate)(host, loc, nav) ?? 'offline') || null : 'offline'
  let run, level
  let elapsed = 0
  let paused = false
  let hidden = safe(() => doc.hidden)()
  const now = () => safe(() => (env.now || env.clock || Date.now)())() ?? 0
  let last = now()
  function tick() {
    const time = now()
    if (!paused && !hidden) elapsed += Math.max(0, time - last)
    last = time
    return elapsed
  }

  function send(event, params = {}) {
    const mode = safe(() => typeof options.inputMode === 'function' ? options.inputMode() : options.inputMode)()
    const ua = nav.userAgent || ''
    const tablet = /ipad|tablet|android(?!.*mobile)/i.test(ua) || (/mac/i.test(ua) && nav.maxTouchPoints > 1)
    const data = {
      event, game_id: clean(options.gameId), site_host: clean(host),
      build_env: host.endsWith('.vercel.app') ? 'preview' : ['dev','preview'].includes(options.buildEnv) ? options.buildEnv : 'prod',
      device_type: tablet ? 'tablet' : /mobile|iphone|android|ipod/i.test(ua) ? 'phone' : 'desktop',
      input_mode: ['touch','gamepad','keyboard'].includes(mode) ? mode : undefined
    }
    for (const key of fields) data[key] = clean(params[key])
    log.push({ ...data })
    if (log.length > 100) log.shift()
    if (options.debug) safe(() => console.debug(data))()
    if (!mutedBy) { (win.dataLayer ||= []).push(data) }
  }

  function end(reason, values = {}) {
    if (!run || !['quit','victory','game_over'].includes(reason)) return
    const old = run
    run = level = undefined
    send('run_end', { reason, max_level: values.maxLevel ?? old.max,
      total_deaths: values.totalDeaths ?? old.deaths,
      session_duration_sec: values.sessionDurationSec ?? (tick() - old.start) / 1000 })
  }
  const start = safe(() => {
    safe(end)('quit')
    paused = false
    run = { start: tick(), attempts: new Map(), deaths: 0 }
    send('game_start')
  })
  const levelStart = safe(({ levelId, stage, attemptNum }) => {
    if (!run) return
    const id = clean(levelId)
    const prior = run.attempts.get(id)
    const attempt = { count: (prior?.count || 0) + 1, deaths: prior?.deaths || 0 }
    run.attempts.set(id, attempt)
    const time = tick()
    level = { id, stage, attempt, start: level?.id === id ? level.start : time, alive: time }
    // The furthest: numbers (also written as text) by size, names by the first visit.
    const size = (v) => v === undefined || v === '' ? NaN : Number(v)
    if (size(id) >= 0 && size(run.max) >= 0 ? size(id) > size(run.max) : !prior) run.max = id
    send('level_start', { level_id: id, stage, attempt_num: attemptNum ?? attempt.count })
  })
  safe(() => doc.addEventListener('visibilitychange', safe(() => {
    tick()
    hidden = doc.hidden
  })))()
  // Leaving ends the run. A page that comes back out of the browser's cache plays on: a new run, same level.
  let left = null
  safe(() => win.addEventListener('pagehide', safe(() => {
    if (run) left = { level: level && { levelId: level.id, stage: level.stage } }
    end('quit')
  })))()
  safe(() => win.addEventListener('pageshow', safe(e => {
    if (e.persisted) {
      run = level = undefined
      paused = false
      hidden = doc.hidden
      last = now()
      const back = left
      left = null
      if (back) { start(); if (back.level) levelStart(back.level) }
    }
  })))()

  return {
    log, mutedBy, end: safe(end),
    pause: safe(() => { tick(); paused = true }),
    resume: safe(() => { tick(); paused = false }),
    start, levelStart,
    death: safe((values = {}) => {
      if (!run) return
      const time = tick()
      const alive = time - (level?.alive ?? run.start)
      if (level) { level.alive = time; level.attempt.deaths++ }
      run.deaths++
      const pct = values.progressPct
      send('player_death', { level_id: values.levelId ?? level?.id, stage: values.stage ?? level?.stage,
        cause_of_death: values.causeOfDeath, checkpoint_or_zone: values.checkpointOrZone,
        time_alive_sec: values.timeAliveSec ?? alive / 1000,
        progress_pct: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : undefined })
    }),
    levelComplete: safe((values = {}) => {
      if (!run || !level) return
      const current = level
      const deaths = current.attempt.deaths
      current.attempt.deaths = 0
      level = undefined
      send('level_complete', { level_id: values.levelId ?? current.id,
        duration_sec: values.durationSec ?? (tick() - current.start) / 1000,
        deaths_in_level: values.deathsInLevel ?? deaths, score: values.score })
    }),
    loadGtm: safe(({ containerId = 'GTM-NNMQ22F' } = {}) => {
      if (mutedBy || !/^GTM-[A-Z0-9]+$/.test(containerId)) return
      if (Array.from(doc.scripts).some(s => s.src && new URL(s.src, loc.href || "https://" + host).searchParams.get('id') === containerId)) return
      win.dataLayer ||= []
      // Google's own snippet starts with this push; page-view triggers wait for it.
      win.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' })
      const script = doc.createElement('script')
      script.async = true
      script.src = 'https://www.googletagmanager.com/gtm.js?id=' + containerId
      doc.head.appendChild(script)
    })
  }
}

