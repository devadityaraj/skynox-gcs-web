import { useState } from 'react'
import { BatteryCharging, Calculator } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, useParamsRev } from '../paramUi'
import { Button, Empty, NumberInput, Section, Kv, Select, RollingNumber } from '../../components/ui'
import { bus } from '../../state/commands'
import { toast } from '../../state/app'

const CHEM = { lipo: { full: 4.2, nominal: 3.7, low: 3.5, crit: 3.3 }, lihv: { full: 4.35, nominal: 3.8, low: 3.55, crit: 3.35 }, liion: { full: 4.2, nominal: 3.6, low: 3.1, crit: 2.9 }, life: { full: 3.6, nominal: 3.3, low: 3.0, crit: 2.8 } }

function LiveBatteries() {
  const bats = useV((s) => s.battery.map((b) => ({ ...b })), { hz: 3 }) ?? []
  const power = useV((s) => s.power, { hz: 2 })
  return (
    <Section title={<><BatteryCharging size={16} />Live power</>} sub={power && Number.isFinite(power.vcc) ? `board ${power.vcc.toFixed(2)} V${Number.isFinite(power.vservo) ? ` · servo rail ${power.vservo.toFixed(2)} V` : ''}` : undefined}>
      {!bats.length && <Empty icon={<BatteryCharging size={24} />} title="No battery telemetry yet"><div className="small">Enable a battery monitor below, then reboot the vehicle.</div></Empty>}
      <div className="row wrap" style={{ gap: 12 }}>
        {bats.map((b) => (
          <div key={b.id} className="card col" style={{ minWidth: 230 }}>
            <b>Battery {b.id + 1}</b>
            <div className="t-value"><RollingNumber value={b.voltage} decimals={2} /><span className="t-unit">V</span></div>
            <Kv k="Current" v={b.current >= 0 ? `${b.current.toFixed(1)} A` : '—'} /><Kv k="Consumed" v={`${b.consumed.toFixed(0)} mAh`} /><Kv k="Remaining" v={b.remaining >= 0 ? `${b.remaining}%` : '—'} />
            {b.cells.length > 0 && <Kv k="Cells" v={b.cells.map((c) => c.toFixed(2)).join(' ')} />}
            {Number.isFinite(b.temperature) && <Kv k="Temperature" v={`${b.temperature.toFixed(0)} °C`} />}
          </div>
        ))}
      </div>
    </Section>
  )
}

/** Voltage/current divider calibration: enter the value measured with a multimeter / clamp meter. */
function CalHelper() {
  const v = useActiveVehicle()!
  useParamsRev()
  const [inst, setInst] = useState(1)
  const bat = useV((s) => { const b = s.battery.find((x) => x.id === inst - 1); return b ? { voltage: b.voltage, current: b.current } : null }, { hz: 2 })
  const pfx = inst === 1 ? 'BATT_' : `BATT${inst}_`
  const [mv, setMv] = useState(0)
  const [ma, setMa] = useState(0)
  const mult = v.params.get(`${pfx}VOLT_MULT`), apv = v.params.get(`${pfx}AMP_PERVLT`) ?? v.params.get(`${pfx}AMP_PERVOL`)
  const ampName = v.params.has(`${pfx}AMP_PERVLT`) ? `${pfx}AMP_PERVLT` : `${pfx}AMP_PERVOL`
  const reportedV = bat?.voltage ?? 0, reportedA = bat?.current ?? 0
  const newMult = mult && reportedV > 0 && mv > 0 ? +(mult * (mv / reportedV)).toFixed(4) : undefined
  const newApv = apv && reportedA > 0.2 && ma > 0 ? +(apv * (ma / reportedA)).toFixed(4) : undefined
  const write = (values: Record<string, number>) => bus.run('params.setMany', { values }).then(() => toast('ok', 'Calibration written')).catch((e) => !/cancelled/.test(e.message) && toast('crit', 'Calibration', e.message))
  const [cells, setCells] = useState(4)
  const [chem, setChem] = useState<keyof typeof CHEM>('lipo')
  const c = CHEM[chem]
  return (
    <Section title={<><Calculator size={16} />Calibration & threshold helper</>} right={<Select value={inst} onChange={(x) => setInst(Number(x))} options={[1, 2, 3].map((i) => ({ value: i, label: `Monitor ${i}` }))} />}>
      <div className="cc-grid" style={{ '--min': '280px', gap: 16 } as React.CSSProperties}>
        <div className="col">
          <b className="small">Voltage</b>
          <Kv k="Reported" v={`${reportedV.toFixed(2)} V`} /><Kv k={`${pfx}VOLT_MULT`} v={mult ?? 'n/a'} />
          <div className="row"><span className="dim">Measured</span><NumberInput value={mv} onChange={setMv} unit="V" /></div>
          <Button size="sm" variant="primary" disabled={!newMult} onClick={() => write({ [`${pfx}VOLT_MULT`]: newMult! })}>Write VOLT_MULT = {newMult ?? '—'}</Button>
        </div>
        <div className="col">
          <b className="small">Current</b>
          <Kv k="Reported" v={`${reportedA.toFixed(2)} A`} /><Kv k={ampName} v={apv ?? 'n/a'} />
          <div className="row"><span className="dim">Measured</span><NumberInput value={ma} onChange={setMa} unit="A" /></div>
          <Button size="sm" variant="primary" disabled={!newApv} onClick={() => write({ [ampName]: newApv! })}>Write AMP_PERVLT = {newApv ?? '—'}</Button>
          <div className="tiny dim">Measure under a steady load (motors spinning, props off or tethered) of at least 2 A.</div>
        </div>
        <div className="col">
          <b className="small">Failsafe thresholds from pack</b>
          <div className="row"><NumberInput value={cells} min={1} max={14} onChange={(x) => setCells(Math.round(x))} unit="cells" /><Select value={chem} onChange={setChem} options={[{ value: 'lipo', label: 'LiPo' }, { value: 'lihv', label: 'LiHV' }, { value: 'liion', label: 'Li-ion' }, { value: 'life', label: 'LiFePO4' }]} /></div>
          <Kv k="Full / nominal" v={`${(c.full * cells).toFixed(2)} / ${(c.nominal * cells).toFixed(2)} V`} />
          <Kv k="Low / critical" v={`${(c.low * cells).toFixed(2)} / ${(c.crit * cells).toFixed(2)} V`} />
          <Button size="sm" variant="primary" onClick={() => write(Object.fromEntries(Object.entries({ [`${pfx}LOW_VOLT`]: +(c.low * cells).toFixed(2), [`${pfx}CRT_VOLT`]: +(c.crit * cells).toFixed(2), MOT_BAT_VOLT_MAX: +(c.full * cells).toFixed(2), MOT_BAT_VOLT_MIN: +(c.crit * cells).toFixed(2) }).filter(([k]) => v.params.has(k))))}>Write thresholds</Button>
        </div>
      </div>
    </Section>
  )
}

export default function PowerTab() {
  const v = useActiveVehicle()
  return (
    <NeedVehicle what="power setup">
      {v && (
        <div className="col" style={{ gap: 12 }}>
          <LiveBatteries />
          <CalHelper />
          <ParamSection title="Battery monitor 1" params={['BATT_MONITOR', 'BATT_CAPACITY', 'BATT_VOLT_PIN', 'BATT_CURR_PIN', 'BATT_VOLT_MULT', 'BATT_AMP_PERVLT', 'BATT_AMP_OFFSET', 'BATT_ARM_VOLT', 'BATT_ARM_MAH', 'BATT_SERIAL_NUM', 'BATT_OPTIONS', 'BATT_I2C_BUS', 'BAT1_SOURCE', 'BAT1_N_CELLS', 'BAT1_V_CHARGED', 'BAT1_V_EMPTY', 'BAT1_CAPACITY', 'BAT1_V_DIV', 'BAT1_A_PER_V']} />
          <ParamSection title="Battery monitor 2" params={['BATT2_MONITOR', 'BATT2_CAPACITY', 'BATT2_VOLT_PIN', 'BATT2_CURR_PIN', 'BATT2_VOLT_MULT', 'BATT2_AMP_PERVLT', 'BATT2_AMP_OFFSET', 'BAT2_SOURCE', 'BAT2_N_CELLS']} />
          <ParamSection title="Power board & ESC power" params={['BRD_VBUS_MIN', 'BRD_VSERVO_MIN', 'BRD_PWM_VOLT_SEL', 'MOT_BAT_VOLT_MAX', 'MOT_BAT_VOLT_MIN', 'MOT_BAT_CURR_MAX', 'MOT_BAT_IDX', 'BATT_WATT_MAX']} />
        </div>
      )}
    </NeedVehicle>
  )
}
