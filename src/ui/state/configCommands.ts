// Vehicle configuration commands shared by Control Center tabs and Skynox AI (failsafe, etc.).
// Action values are resolved from the official parameter metadata, never hard-coded per firmware.
import { bus } from './commands'
import { gcs } from './app'
import { CommandError } from '../../core/commandBus'
import { loadMeta } from '../services/paramMeta'
import type { Vehicle } from '../../core/vehicle/Vehicle'
import { actionValue } from '../../core/data/failsafe'
export { actionValue }

const V = (c: { vehicle: any }) => { if (!c.vehicle) throw new CommandError('No vehicle connected'); return c.vehicle as Vehicle }

const TRIGGER_KEYS: Record<string, string[]> = {
  rc: ['FS_THR_ENABLE', 'THR_FAILSAFE', 'FS_ACTION', 'NAV_RCL_ACT'],
  gcs: ['FS_GCS_ENABLE', 'FS_GCS_ENABL', 'NAV_DLL_ACT'],
  ekf: ['FS_EKF_ACTION'],
  batteryLow: ['BATT_FS_LOW_ACT', 'COM_LOW_BAT_ACT'],
  batteryCritical: ['BATT_FS_CRT_ACT'],
  fence: ['FENCE_ACTION', 'GF_ACTION'],
}

function pick(v: Vehicle, names: string[]) { return names.find((n) => v.params.has(n)) }

bus.registerAll([
  { id: 'failsafe.set', title: 'Set failsafe action', description: 'Set what the vehicle does on a failsafe. trigger: rc | gcs | ekf | batteryLow | batteryCritical | fence. action: rtl | smartrtl | land | brake | continue | terminate | disabled.',
    category: 'edit', risk: 'risky', needsVehicle: true,
    args: { trigger: { type: 'string', description: 'Failsafe trigger', required: true, enum: Object.keys(TRIGGER_KEYS) }, action: { type: 'string', description: 'Action', required: true } },
    describe: (a, c) => `Set ${a.trigger} failsafe → ${a.action}${c.vehicle ? ` (${pick(c.vehicle, TRIGGER_KEYS[a.trigger] ?? []) ?? 'unsupported'})` : ''}`,
    run: async (a, c) => {
      const v = V(c)
      const name = pick(v, TRIGGER_KEYS[a.trigger] ?? [])
      if (!name) throw new CommandError(`This vehicle has no ${a.trigger} failsafe parameter`)
      const meta = (await loadMeta(v.vclass)).get(name)
      const val = actionValue(meta, a.action)
      if (val === undefined) throw new CommandError(`"${a.action}" is not a valid action for ${name}. Options: ${Object.values(meta?.Values ?? {}).join(', ')}`)
      await v.params.set(name, val)
      return `${name} = ${val} (${meta?.Values?.[String(val)] ?? a.action})`
    } },
  { id: 'failsafe.battery', title: 'Configure battery failsafe', description: 'Set the low-battery failsafe threshold and action. unit: voltage | percent | mah.',
    category: 'edit', risk: 'risky', needsVehicle: true,
    args: { action: { type: 'string', description: 'rtl | smartrtl | land | disabled', default: 'rtl' }, value: { type: 'number', description: 'Threshold (V, % or mAh)' }, unit: { type: 'string', description: 'voltage | percent | mah', enum: ['voltage', 'percent', 'mah'], default: 'voltage' }, level: { type: 'string', description: 'low | critical', enum: ['low', 'critical'], default: 'low' } },
    describe: (a) => `Battery ${a.level ?? 'low'} failsafe: ${a.value !== undefined ? `at ${a.value}${a.unit === 'voltage' ? ' V' : a.unit === 'percent' ? ' %' : ' mAh'}, ` : ''}action ${a.action}`,
    run: async (a, c) => {
      const v = V(c)
      const crit = a.level === 'critical'
      const meta = await loadMeta(v.vclass)
      const values: Record<string, number> = {}
      const actName = pick(v, crit ? TRIGGER_KEYS.batteryCritical : TRIGGER_KEYS.batteryLow)
      if (actName && a.action) {
        const val = actionValue(meta.get(actName), a.action)
        if (val === undefined) throw new CommandError(`"${a.action}" is not valid for ${actName}`)
        values[actName] = val
      }
      if (a.value !== undefined && a.value !== null) {
        if (a.unit === 'mah') { const n = pick(v, [crit ? 'BATT_CRT_MAH' : 'BATT_LOW_MAH']); if (!n) throw new CommandError('No mAh threshold parameter'); values[n] = a.value }
        else if (a.unit === 'percent') {
          const px4 = pick(v, [crit ? 'BAT_CRIT_THR' : 'BAT_LOW_THR'])
          if (px4) values[px4] = a.value / 100
          else {
            const cap = v.params.get('BATT_CAPACITY') ?? 0
            if (!cap) throw new CommandError('BATT_CAPACITY is 0 — set the battery capacity first, or use a voltage threshold')
            values[crit ? 'BATT_CRT_MAH' : 'BATT_LOW_MAH'] = Math.round((cap * a.value) / 100)
          }
        } else {
          const n = pick(v, [crit ? 'BATT_CRT_VOLT' : 'BATT_LOW_VOLT'])
          if (!n) throw new CommandError('No voltage threshold parameter on this firmware')
          values[n] = a.value
        }
      }
      if (!Object.keys(values).length) throw new CommandError('Nothing to change')
      const failed = await v.params.setMany(values)
      if (failed.length) throw new CommandError(failed.map((f) => `${f.name}: ${f.error}`).join(', '))
      return Object.entries(values).map(([k, x]) => `${k}=${x}`).join(', ')
    } },
  { id: 'failsafe.summary', title: 'Failsafe summary', description: 'Describe every configured failsafe and its action.', category: 'read', risk: 'safe', needsVehicle: true,
    run: async (_a, c) => {
      const v = V(c)
      const meta = await loadMeta(v.vclass)
      const out: Record<string, string> = {}
      for (const [t, names] of Object.entries(TRIGGER_KEYS)) {
        const n = pick(v, names)
        if (n) { const val = v.params.get(n)!; out[t] = `${n}=${val} (${meta.get(n)?.Values?.[String(val)] ?? '?'})` }
      }
      for (const n of ['BATT_LOW_VOLT', 'BATT_CRT_VOLT', 'BATT_LOW_MAH', 'BATT_CRT_MAH', 'FS_THR_VALUE', 'FS_GCS_TIMEOUT', 'FS_EKF_THRESH']) if (v.params.has(n)) out[n] = String(v.params.get(n))
      return out
    } },
])

export { TRIGGER_KEYS }
void gcs
