// After parameters load: run Parameter Doctor quietly and surface dangerous settings.
import type { Vehicle } from '../../core/vehicle/Vehicle'
import { runParamDoctor } from '../../core/health/paramDoctor'
import { logLine } from '../state/console'
import { toast } from '../state/app'

export function afterParams(v: Vehicle) {
  const issues = runParamDoctor(v)
  const bad = issues.filter((i) => i.severity === 'critical')
  for (const i of issues.slice(0, 8)) logLine(i.severity === 'critical' ? 3 : 4, 'DOC', i.title)
  if (bad.length) toast('warn', 'Parameter Doctor', `${bad.length} critical issue(s): ${bad[0].title}. Open Health → Parameter Doctor.`)
}
