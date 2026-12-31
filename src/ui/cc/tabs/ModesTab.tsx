import { useState } from 'react'
import { Save } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, ParamsStatus, paramsPending, useParamsRev } from '../paramUi'
import { Button, Empty, Section, Select, cls } from '../../components/ui'
import { modeTable } from '../../../core/data/modes'
import { FLIGHT_MODE_PARAMS, FLIGHT_MODE_PARAMS_ROVER, FLIGHT_MODE_PARAMS_PX4 } from '../../../core/data/paramAliases'
import { bus } from '../../state/commands'
import { toast } from '../../state/app'

// PWM bands used by ArduPilot for the 6-position mode switch
const BANDS = [[0, 1230], [1231, 1360], [1361, 1490], [1491, 1620], [1621, 1749], [1750, 3000]]

export default function ModesTab() {
  const v = useActiveVehicle()
  useParamsRev()
  const [edits, setEdits] = useState<Record<string, number>>({})
  const rc = useV((s) => s.rc.channels, { hz: 10 }) ?? []
  const mode = useV((s) => s.mode)
  if (!v) return <NeedVehicle what="flight mode setup">{null}</NeedVehicle>
  const names = [FLIGHT_MODE_PARAMS, FLIGHT_MODE_PARAMS_ROVER, FLIGHT_MODE_PARAMS_PX4].find((l) => v.params.has(l[0])) ?? []
  const chParam = ['FLTMODE_CH', 'MODE_CH', 'RC_MAP_FLTMODE'].find((n) => v.params.has(n))
  const ch = chParam ? v.params.get(chParam)! : 5
  const pwm = rc[ch - 1] ?? 0
  const activeSlot = BANDS.findIndex(([a, b]) => pwm >= a && pwm <= b)
  const modes = modeTable(v.firmware, v.vclass)
  const simple = v.params.get('SIMPLE'), superSimple = v.params.get('SUPER_SIMPLE')
  const write = () => bus.run('params.setMany', { values: edits }).then(() => { setEdits({}); toast('ok', 'Flight modes saved') }).catch((e) => !/cancelled/.test(e.message) && toast('crit', 'Flight modes', e.message))
  return (
    <div className="col" style={{ gap: 12 }}>
      <Section title="Flight mode switch" sub={chParam ? `channel ${ch} · current PWM ${pwm || '—'} · active mode ${mode}` : paramsPending(v.params.state) ? 'waiting for parameters' : 'this firmware uses a different mode-switch scheme'}
        right={Object.keys(edits).length > 0 && <Button size="sm" variant="primary" icon={<Save size={13} />} onClick={write}>Write {Object.keys(edits).length}</Button>}>
        {!names.length && (paramsPending(v.params.state) ? <ParamsStatus /> : <Empty title="No flight mode slots"><div className="small">No flight mode slot parameters found on this vehicle.</div></Empty>)}
        <div className="col" style={{ gap: 6 }}>
          {names.map((n, i) => {
            const cur = edits[n] ?? v.params.get(n) ?? 0
            const on = i === activeSlot
            return (
              <div key={n} data-param={n} className={cls('step', on && 'on')} style={{ cursor: 'default', flexWrap: 'wrap' }}>
                <div className="num">{i + 1}</div>
                <div style={{ width: 130 }} className="small dim mono">PWM {BANDS[i][0] || '<'}–{BANDS[i][1] === 3000 ? '+' : BANDS[i][1]}</div>
                <div style={{ flex: '1 1 180px', maxWidth: 280 }}><Select value={cur} onChange={(x) => setEdits({ ...edits, [n]: Number(x) })} options={[...(modes.some((m) => m.number === cur) ? [] : [{ value: cur, label: `${cur} (unknown)` }]), ...modes.map((m) => ({ value: m.number, label: m.name }))]} /></div>
                {v.vclass === 'copter' && simple !== undefined && (
                  <>
                    <label className="row small"><input type="checkbox" checked={((edits.SIMPLE ?? simple) & (1 << i)) !== 0} onChange={(e) => setEdits({ ...edits, SIMPLE: e.target.checked ? (edits.SIMPLE ?? simple) | (1 << i) : (edits.SIMPLE ?? simple) & ~(1 << i) })} />Simple</label>
                    <label className="row small"><input type="checkbox" checked={((edits.SUPER_SIMPLE ?? superSimple ?? 0) & (1 << i)) !== 0} onChange={(e) => { const b = edits.SUPER_SIMPLE ?? superSimple ?? 0; setEdits({ ...edits, SUPER_SIMPLE: e.target.checked ? b | (1 << i) : b & ~(1 << i) }) }} />Super simple</label>
                  </>
                )}
                <div className="grow" />
                {on && <span className="badge ok">ACTIVE</span>}
              </div>
            )
          })}
        </div>
        <div className="tiny faint" style={{ marginTop: 8 }}>Move the mode switch on your transmitter — the active slot highlights live.</div>
      </Section>
      <ParamSection title="Mode switch & initial mode" params={['FLTMODE_CH', 'MODE_CH', 'INITIAL_MODE', 'FLTMODE_GCSBLOCK', 'RC_MAP_FLTMODE', 'COM_FLTMODE_CH']} />
    </div>
  )
}
