// A grid of tuning fields (label + NumberField, or a select for enum fields) for the Rate and Filter sub-tabs. Only
// fields the board / vehicle reports are shown. Same edit model and NumberField rules as the PID table.
import type { FieldMeta } from '../../core/tuning/fields'
import { Select, cls } from '../components/ui'
import { NumberField } from './NumberField'

export interface FieldProps { value: (n: string) => number | undefined; meta: (n: string) => FieldMeta; changed: (n: string) => boolean; onChange: (n: string, v: number) => void; disabled?: boolean
  /** parameters still downloading: panels show the loading card instead of their "not reported" state */
  loading?: boolean }

export function FieldGrid({ names, value, meta, changed, onChange, disabled }: FieldProps & { names: string[] }) {
  const shown = names.filter((n) => value(n) !== undefined)
  if (!shown.length) return null
  return (
    <div className="tune-fields">
      {shown.map((n) => {
        const m = meta(n), v = value(n)!
        return (
          <label key={n} className={cls('tune-field', changed(n) && 'changed')} data-param={n}>
            <span className="small">{m.label}<span className="mono tiny dim"> {n}</span></span>
            {m.options ? <Select value={v} ariaLabel={`${m.label} (${n})`} disabled={disabled} onChange={(x) => onChange(n, Number(x))} options={m.options.map((o, i) => ({ value: i, label: o }))} />
              : <NumberField value={v} meta={m} label={`${m.label} (${n})`} changed={changed(n)} disabled={disabled} onChange={(x) => onChange(n, x)} />}
          </label>
        )
      })}
    </div>
  )
}
