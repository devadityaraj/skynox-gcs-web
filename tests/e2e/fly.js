(async () => {
  const s = window.__skynox
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const until = async (f, ms, what) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('timeout ' + what); await sleep(250) } }
  const r = await window.skynox.invoke('sitl:start', { frame: 'quadx', channel: 'stable', speedup: 1 })
  await sleep(500)
  await s.connect({ type: 'tcp', host: '127.0.0.1', port: r.port, label: 'SITL quad' })
  await until(() => s.gcs.active && s.gcs.active.state.gps.fix >= 3 && s.gcs.active.params.state === 'ready', 90000, 'gps+params')
  let ok = false
  for (let i = 0; i < 30 && !ok; i++) { try { await s.bus.run('vehicle.takeoff', { altitude: 25 }, { confirmed: true }); ok = true } catch (e) { await sleep(3000) } }
  await until(() => s.gcs.active.state.pos.relAlt > 20, 60000, 'climb')
  const p = s.gcs.active.state.pos
  await s.bus.run('vehicle.flyTo', { lat: p.lat + 0.0008, lon: p.lon + 0.0006 }, { confirmed: true })
  s.usePlan.getState().set(() => ({ items: [
    { id: 'a', command: 22, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: 0, y: 0, z: 25, autocontinue: 1 },
    { id: 'b', command: 16, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: p.lat + 0.001, y: p.lon - 0.0008, z: 30, autocontinue: 1 },
    { id: 'c', command: 16, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: p.lat + 0.0016, y: p.lon + 0.0004, z: 35, autocontinue: 1 },
    { id: 'd', command: 16, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: p.lat + 0.0004, y: p.lon + 0.0014, z: 30, autocontinue: 1 },
    { id: 'e', command: 20, frame: 2, param1: 0, param2: 0, param3: 0, param4: 0, x: 0, y: 0, z: 0, autocontinue: 1 },
  ], fence: [{ id: 'f', kind: 'circle', inclusion: true, center: { lat: p.lat, lon: p.lon }, radius: 300 }] }))
  await sleep(9000)
  const v = s.gcs.active.state
  return { mode: v.mode, armed: v.armed, alt: v.pos.relAlt, params: s.gcs.active.params.count, version: v.version && v.version.versionString, trail: v.trail.length }
})()
