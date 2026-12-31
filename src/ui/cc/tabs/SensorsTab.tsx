import { useState } from 'react'
import { Satellite, Compass, Gauge, Ruler, Eye, Wind, Plane, Camera, Hand, Umbrella, Cable, Lightbulb, Network, AlertTriangle } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, useParamsRev } from '../paramUi'
import { Section, Kv, Empty, Tabs, cls } from '../../components/ui'
import { decodeDevId } from '../../../core/health/devid'

const FIX = ['No GPS', 'No fix', '2D fix', '3D fix', 'DGPS', 'RTK float', 'RTK fixed', 'Static', 'PPP']
const GROUPS = [
  { id: 'gps', label: 'GPS', icon: Satellite },
  { id: 'compass', label: 'Compass', icon: Compass },
  { id: 'baro', label: 'Barometer & IMU', icon: Gauge },
  { id: 'range', label: 'Rangefinder', icon: Ruler },
  { id: 'flow', label: 'Optical flow', icon: Eye },
  { id: 'airspeed', label: 'Airspeed', icon: Wind },
  { id: 'adsb', label: 'ADS-B', icon: Plane },
  { id: 'gimbal', label: 'Gimbal / mount', icon: Camera },
  { id: 'gripper', label: 'Gripper & winch', icon: Hand },
  { id: 'parachute', label: 'Parachute', icon: Umbrella },
  { id: 'serial', label: 'Serial ports', icon: Cable },
  { id: 'can', label: 'CAN / DroneCAN', icon: Network },
  { id: 'led', label: 'LEDs & buzzer', icon: Lightbulb },
] as const

function Gps() {
  const g = useV((s) => ({ ...s.gps }), { hz: 2 })
  const g2 = useV((s) => (s.gps2 ? { ...s.gps2 } : null), { hz: 2 })
  const rtk = useV((s) => s.rtk, { hz: 2 })
  return (
    <>
      <Section title="Live GPS">
        {!g && <Empty title="No GPS data yet" />}
        <div className="row wrap" style={{ gap: 24, alignItems: 'flex-start' }}>
          {[g, g2].filter(Boolean).map((x, i) => (
            <div key={i} className="col" style={{ minWidth: 260 }}><b>GPS {i + 1}</b>
              <Kv k="Fix" v={<span className={x!.fix >= 3 ? 'ok' : 'warn'}>{FIX[x!.fix] ?? x!.fix}</span>} /><Kv k="Satellites" v={x!.sats} /><Kv k="HDOP / VDOP" v={`${x!.hdop.toFixed(2)} / ${x!.vdop.toFixed(2)}`} />
              <Kv k="Horizontal accuracy" v={Number.isFinite(x!.hAcc) ? `${x!.hAcc.toFixed(2)} m` : '—'} /><Kv k="Position" v={Number.isFinite(x!.lat) ? `${x!.lat.toFixed(7)}, ${x!.lon.toFixed(7)}` : '—'} />
            </div>
          ))}
          {rtk && <div className="col" style={{ minWidth: 220 }}><b>RTK</b><Kv k="Baseline" v={`${rtk.baseline.toFixed(2)} m`} /><Kv k="Accuracy" v={rtk.accuracy} /><Kv k="Satellites" v={rtk.nsats} /><Kv k="IAR hypotheses" v={rtk.iar} /></div>}
        </div>
      </Section>
      <ParamSection title="GPS configuration" params={['GPS_TYPE', 'GPS1_TYPE', 'GPS_TYPE2', 'GPS2_TYPE', 'GPS_AUTO_SWITCH', 'GPS_AUTO_CONFIG', 'GPS_GNSS_MODE', 'GPS1_GNSS_MODE', 'GPS_RATE_MS', 'GPS_PRIMARY', 'GPS_POS1_X', 'GPS_POS1_Y', 'GPS_POS1_Z', 'GPS1_POS_X', 'GPS1_POS_Y', 'GPS1_POS_Z', 'GPS_INJECT_TO', 'GPS_DRV_OPTIONS', 'EK3_SRC1_YAW', 'GPS_MB1_TYPE']} />
    </>
  )
}

function Compasses() {
  const v = useActiveVehicle()!
  useParamsRev()
  const rows = [1, 2, 3].map((i) => {
    const suf = i === 1 ? '' : String(i)
    const id = v.params.get(`COMPASS_DEV_ID${suf}`) ?? v.params.get(`CAL_MAG${i - 1}_ID`)
    if (id === undefined) return null
    const dev = id ? decodeDevId(id, 'mag') : null
    const ofs = [`COMPASS_OFS${suf}_X`, `COMPASS_OFS${suf}_Y`, `COMPASS_OFS${suf}_Z`].map((n) => v.params.get(n) ?? 0)
    const len = Math.hypot(...ofs)
    return { i, id, dev, use: v.params.get(i === 1 ? 'COMPASS_USE' : `COMPASS_USE${i}`), ext: v.params.get(i === 1 ? 'COMPASS_EXTERNAL' : `COMPASS_EXTERN${i}`), orient: v.params.get(i === 1 ? 'COMPASS_ORIENT' : `COMPASS_ORIENT${i}`), len }
  }).filter(Boolean) as any[]
  return (
    <>
      <Section title="Detected compasses" sub="decoded from device IDs">
        {!rows.length ? <Empty icon={<Compass size={24} />} title="No compass detected" /> : <div className="cc-table-scroll"><table className="tbl"><thead><tr><th>#</th><th>Device</th><th>Bus</th><th>Use</th><th>External</th><th>Orientation</th><th className="num">Offsets length</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.i}><td>{r.i}</td><td>{r.dev?.name ?? (r.id ? `0x${r.id.toString(16)}` : 'none')}</td><td className="mono small">{r.dev ? `${r.dev.bus}${r.dev.busNum} @0x${r.dev.address.toString(16)}` : '—'}</td><td>{r.use ? 'yes' : 'no'}</td><td>{r.ext ? 'yes' : 'internal'}</td><td>{r.orient ?? '—'}</td><td className={cls('num', r.len > 600 ? 'crit' : r.len > 300 ? 'warn' : 'ok')}>{r.len > 300 && <AlertTriangle size={12} style={{ verticalAlign: '-.1em', marginRight: 4 }} aria-label={r.len > 600 ? 'too high' : 'high'} />}{r.len.toFixed(0)}</td></tr>)}</tbody></table></div>}
        <div className="tiny dim">Offsets above 600 usually mean interference or a calibration problem.</div>
      </Section>
      <ParamSection title="Compass settings" params={['COMPASS_ENABLE', 'COMPASS_USE', 'COMPASS_USE2', 'COMPASS_USE3', 'COMPASS_ORIENT', 'COMPASS_ORIENT2', 'COMPASS_ORIENT3', 'COMPASS_EXTERNAL', 'COMPASS_EXTERN2', 'COMPASS_AUTODEC', 'COMPASS_DEC', 'COMPASS_LEARN', 'COMPASS_MOTCT', 'COMPASS_TYPEMASK', 'COMPASS_PRIO1_ID', 'COMPASS_AUTO_ROT', 'COMPASS_CAL_FIT', 'COMPASS_OPTIONS', 'CAL_MAG0_ROT', 'SENS_MAG_MODE']} />
    </>
  )
}

function BaroImu() {
  const imu = useV((s) => ({ ...s.imu }), { hz: 4 })
  const baro = useV((s) => s.baro, { hz: 2 })
  const vibe = useV((s) => s.vibe, { hz: 4 })
  return (
    <>
      <Section title="Live sensors">
        {!imu || !baro || !vibe ? <Empty title="No IMU, barometer or vibration data yet" /> : <div className="row wrap" style={{ gap: 24, alignItems: 'flex-start' }}>
          <div className="col" style={{ minWidth: 240 }}><b>IMU</b><Kv k="Accel (m/s²)" v={[imu.xacc, imu.yacc, imu.zacc].map((a) => ((a * 9.80665) / 1000).toFixed(2)).join(' ')} /><Kv k="Gyro (mrad/s)" v={[imu.xgyro, imu.ygyro, imu.zgyro].map((g) => g.toFixed(0)).join(' ')} /><Kv k="Temperature" v={Number.isFinite(imu.temp) ? `${imu.temp.toFixed(1)} °C` : '—'} /></div>
          <div className="col" style={{ minWidth: 220 }}><b>Barometer</b><Kv k="Pressure" v={Number.isFinite(baro.press) ? `${baro.press.toFixed(2)} hPa` : '—'} /><Kv k="Temperature" v={Number.isFinite(baro.temp) ? `${baro.temp.toFixed(1)} °C` : '—'} /></div>
          <div className="col" style={{ minWidth: 220 }}><b>Vibration</b><Kv k="X / Y / Z" v={`${vibe.x.toFixed(1)} / ${vibe.y.toFixed(1)} / ${vibe.z.toFixed(1)}`} /><Kv k="Clipping" v={vibe.clip.join(' / ')} /></div>
        </div>}
      </Section>
      <ParamSection title="IMU & barometer" params={['INS_GYRO_FILTER', 'INS_ACCEL_FILTER', 'INS_USE', 'INS_USE2', 'INS_USE3', 'INS_FAST_SAMPLE', 'INS_TCAL1_ENABLE', 'AHRS_ORIENTATION', 'AHRS_EKF_TYPE', 'BARO_PRIMARY', 'BARO_EXT_BUS', 'BARO_ALT_OFFSET', 'BARO_OPTIONS', 'BARO1_GND_PRESS', 'EK3_PRIMARY', 'SENS_BOARD_ROT', 'IMU_GYRO_CUTOFF']} />
    </>
  )
}

function SerialPorts() {
  const v = useActiveVehicle()!
  useParamsRev()
  const ports = Array.from({ length: 10 }, (_, i) => i).filter((i) => v.params.has(`SERIAL${i}_PROTOCOL`))
  return <ParamSection title="Serial ports" sub="protocol, baud rate and options per UART" params={ports.flatMap((i) => [`SERIAL${i}_PROTOCOL`, `SERIAL${i}_BAUD`, `SERIAL${i}_OPTIONS`])} />
}

const BODY: Record<string, () => any> = {
  gps: Gps,
  compass: Compasses,
  baro: BaroImu,
  range: () => <><RangeLive /><ParamSection title="Rangefinder 1" params={['RNGFND1_TYPE', 'RNGFND1_ORIENT', 'RNGFND1_MIN_CM', 'RNGFND1_MAX_CM', 'RNGFND1_MIN', 'RNGFND1_MAX', 'RNGFND1_GNDCLEAR', 'RNGFND1_ADDR', 'RNGFND1_PIN', 'RNGFND1_SCALING', 'RNGFND1_OFFSET', 'RNGFND_LANDING', 'SENS_EN_LL40LS']} /><ParamSection title="Rangefinder 2" params={['RNGFND2_TYPE', 'RNGFND2_ORIENT', 'RNGFND2_MIN_CM', 'RNGFND2_MAX_CM', 'RNGFND2_MIN', 'RNGFND2_MAX']} /><ParamSection title="Proximity / avoidance" params={['PRX1_TYPE', 'PRX_TYPE', 'AVOID_ENABLE', 'AVOID_MARGIN', 'AVOID_BEHAVE', 'OA_TYPE']} /></>,
  flow: () => <><FlowLive /><ParamSection title="Optical flow" params={['FLOW_TYPE', 'FLOW_FXSCALER', 'FLOW_FYSCALER', 'FLOW_ORIENT_YAW', 'FLOW_POS_X', 'FLOW_POS_Y', 'FLOW_POS_Z', 'FLOW_ADDR', 'EK3_SRC1_POSXY', 'EK3_SRC1_VELXY', 'SENS_FLOW_ROT']} /></>,
  airspeed: () => <ParamSection title="Airspeed sensor" params={['ARSPD_TYPE', 'ARSPD_USE', 'ARSPD_PIN', 'ARSPD_RATIO', 'ARSPD_OFFSET', 'ARSPD_AUTOCAL', 'ARSPD_TUBE_ORDR', 'ARSPD_SKIP_CAL', 'ARSPD_BUS', 'ARSPD_OPTIONS', 'ARSPD_WIND_MAX', 'ARSPD2_TYPE', 'ASPD_PRIMARY', 'SENS_DPRES_OFF']} />,
  adsb: () => <ParamSection title="ADS-B receiver" params={['ADSB_TYPE', 'ADSB_ENABLE', 'ADSB_LIST_MAX', 'ADSB_LIST_RADIUS', 'ADSB_LIST_ALT', 'ADSB_ICAO_ID', 'ADSB_EMIT_TYPE', 'ADSB_OPTIONS', 'AVD_ENABLE', 'AVD_F_ACTION', 'AVD_W_ACTION', 'AVD_F_DIST_XY', 'AVD_W_DIST_XY']} />,
  gimbal: () => <ParamSection title="Mount 1" params={['MNT1_TYPE', 'MNT_TYPE', 'MNT1_DEFLT_MODE', 'MNT1_RC_RATE', 'MNT1_PITCH_MIN', 'MNT1_PITCH_MAX', 'MNT1_YAW_MIN', 'MNT1_YAW_MAX', 'MNT1_ROLL_MIN', 'MNT1_ROLL_MAX', 'MNT1_OPTIONS', 'MNT1_SYSID_DFLT', 'RC6_OPTION']} />,
  gripper: () => <ParamSection title="Gripper & winch" params={['GRIP_ENABLE', 'GRIP_TYPE', 'GRIP_GRAB', 'GRIP_RELEASE', 'GRIP_NEUTRAL', 'GRIP_REGRAB', 'GRIP_AUTOCLOSE', 'WINCH_TYPE', 'WINCH_RATE_MAX', 'WINCH_POS_P', 'WINCH_OPTIONS']} />,
  parachute: () => <ParamSection title="Parachute" params={['CHUTE_ENABLED', 'CHUTE_TYPE', 'CHUTE_SERVO_ON', 'CHUTE_SERVO_OFF', 'CHUTE_ALT_MIN', 'CHUTE_DELAY_MS', 'CHUTE_CRT_SINK', 'CHUTE_OPTIONS']} />,
  serial: SerialPorts,
  can: () => <ParamSection title="CAN buses" params={['CAN_P1_DRIVER', 'CAN_P2_DRIVER', 'CAN_P1_BITRATE', 'CAN_P2_BITRATE', 'CAN_D1_PROTOCOL', 'CAN_D2_PROTOCOL', 'CAN_D1_UC_NODE', 'CAN_D1_UC_ESC_BM', 'CAN_D1_UC_SRV_BM', 'CAN_D1_UC_OPTION', 'CAN_LOGLEVEL', 'UAVCAN_ENABLE', 'UAVCAN_NODE_ID']} />,
  led: () => <ParamSection title="Notification LEDs & buzzer" params={['NTF_LED_TYPES', 'NTF_LED_BRIGHT', 'NTF_LED_LEN', 'NTF_LED_OVERRIDE', 'NTF_BUZZ_TYPES', 'NTF_BUZZ_VOLUME', 'NTF_BUZZ_ON_LVL', 'NTF_DISPLAY_TYPE', 'NTF_OREO_THEME']} />,
}

function RangeLive() { const r = useV((s) => s.rangefinder, { hz: 5 }); return r ? <Section title="Live rangefinder"><Kv k="Distance" v={`${r.distance.toFixed(2)} m`} /><Kv k="Voltage" v={`${r.voltage.toFixed(2)} V`} /></Section> : null }
function FlowLive() { const f = useV((s) => s.flow, { hz: 5 }); return f ? <Section title="Live optical flow"><Kv k="Quality" v={`${f.quality} / 255`} /><Kv k="Flow X / Y" v={`${f.flowX} / ${f.flowY}`} /><Kv k="Ground distance" v={`${f.distance.toFixed(2)} m`} /></Section> : null }

export default function SensorsTab() {
  const v = useActiveVehicle()
  const [g, setG] = useState<string>('gps')
  const Body = BODY[g]
  return (
    <NeedVehicle what="sensor setup">
      {v && (
        <div className="col" style={{ gap: 12 }}>
          <div className="cc-tabs"><Tabs value={g} onChange={setG} tabs={GROUPS.map((x) => ({ id: x.id, label: <><x.icon size={13} />{x.label}</> }))} /></div>
          <div className="col" style={{ gap: 12 }}><Body /></div>
        </div>
      )}
    </NeedVehicle>
  )
}
