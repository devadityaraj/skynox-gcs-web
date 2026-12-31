// GUI E2E: SITL + every panel + My Screen presets + log download/analysis through the Command Bus.
(async () => {
  const s = window.__skynox
  const dir = window.__shotDir
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (f, ms, what) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('timeout ' + what); await sleep(250) } }
  const shot = (n) => window.skynox.invoke('app:capture', `${dir}/${n}.png`)
  const errors = []
  window.addEventListener('error', (e) => errors.push(String(e.message)))
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason && e.reason.message || e.reason)))
  const r = await window.skynox.invoke('sitl:start', { frame: 'quadx', channel: 'stable', speedup: 1 })
  await sleep(500)
  await s.connect({ type: 'tcp', host: '127.0.0.1', port: r.port, label: 'SITL quad' })
  await until(() => s.gcs.active && s.gcs.active.params.state === 'ready' && s.gcs.active.state.gps.fix >= 3, 120000, 'params+gps')
  const out = {}
  // fly a little so logs and widgets have data
  for (let i = 0; i < 20; i++) { try { await s.bus.run('vehicle.takeoff', { altitude: 15 }, { confirmed: true }); break } catch (e) { await sleep(3000) } }
  await until(() => s.gcs.active.state.pos.relAlt > 10, 60000, 'climb')
  const panels = ['identity', 'preflight', 'ai', 'palette', 'settings', 'fleet', 'replay', 'training', 'about', 'video', 'firmware', 'fpv']
  for (const p of panels) {
    s.useApp.setState({ panels: { [p]: true } })
    await sleep(p === 'identity' ? 5000 : p === 'firmware' ? 2500 : 1500)
    out[p] = !!document.querySelector('.error-boundary') ? 'CRASH' : 'ok'
    await shot(`p-${p}`)
  }
  s.useApp.setState({ panels: {} })
  // My Screen: presets in run + edit mode
  await s.bus.run('myscreen.applyPreset', { preset: 'multirotor-survey' })
  await sleep(2500); await shot('ms-run')
  s.useApp.setState({ panels: { myScreenEdit: true } })
  await sleep(1500); await shot('ms-edit')
  await s.bus.run('myscreen.applyPreset', { preset: 'health-monitor' })
  s.useApp.setState({ panels: { myScreen: true } })
  await sleep(2500); await shot('ms-health')
  out.myscreen = !!document.querySelector('.error-boundary') ? 'CRASH' : 'ok'
  s.useApp.setState({ panels: {} })
  // land, disarm, then download + analyze the flight log
  await s.bus.run('vehicle.land', {}, { confirmed: true }).catch(() => {})
  await until(() => !s.gcs.active.state.armed, 120000, 'disarm')
  await sleep(3000)
  try { out.download = await s.bus.run('logs.downloadLatest') } catch (e) { out.download = 'ERR ' + e.message }
  try { const a = await s.bus.run('logs.analyzeLatest'); out.analysis = { log: a.log, duration: a.duration, findings: a.findings.slice(0, 6) } } catch (e) { out.analysis = 'ERR ' + e.message }
  await sleep(2500); await shot('logs-viewer')
  try { out.identity = await s.bus.run('health.identityReport') } catch (e) { out.identity = 'ERR ' + e.message }
  try { out.preflight = await s.bus.run('health.preflight') } catch (e) { out.preflight = 'ERR ' + e.message }
  return { out, errors: errors.slice(0, 20) }
})()
