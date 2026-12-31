// GUI E2E: start SITL, connect, then open every Control Center tab and capture it.
// Run with SKYNOX_SCREENSHOT=<dir>/final.png SKYNOX_SHOT_DIR=<dir> (dir passed via window.__shotDir).
(async () => {
  const s = window.__skynox
  const dir = window.__shotDir
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (f, ms, what) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('timeout ' + what); await sleep(250) } }
  const r = await window.skynox.invoke('sitl:start', { frame: 'quadx', channel: 'stable', speedup: 1 })
  await sleep(500)
  await s.connect({ type: 'tcp', host: '127.0.0.1', port: r.port, label: 'SITL quad' })
  await until(() => s.gcs.active && s.gcs.active.params.state === 'ready', 90000, 'params')
  await sleep(2000)
  const tabs = ['setup', 'calibration', 'parameters', 'failsafe', 'mission', 'geofence', 'motors', 'radio', 'modes', 'sensors', 'tuning', 'power', 'telemetry', 'camera', 'logs', 'advanced', 'pro']
  const errors = []
  const onErr = (e) => errors.push(String(e.message || e.reason || e))
  window.addEventListener('error', onErr); window.addEventListener('unhandledrejection', onErr)
  const out = {}
  for (const t of tabs) {
    s.useApp.getState().openCC(t)
    await sleep(t === 'logs' ? 6000 : 1800)
    const body = document.querySelector('.cc-body')
    out[t] = { text: (body && body.innerText || '').slice(0, 80).replace(/\s+/g, ' '), boundary: !!document.querySelector('.error-boundary') }
    await window.skynox.invoke('app:capture', `${dir}/cc-${t}.png`)
  }
  // failsafe command via the bus (same path as Skynox AI)
  let fs
  try { fs = await s.bus.run('failsafe.summary') } catch (e) { fs = 'ERR ' + e.message }
  return { out, errors, failsafe: fs }
})()
