// Roll / Pitch / Yaw PID table: an axis-coloured left marker per row, one NumberField per cell, changed cells on the
// accent-soft background. Shared by the Control Center (MAVLink params) and the FPV panel (Betaflight CLI).
import type { FieldMeta } from '../../core/tuning/fields'
import { AXES, AXIS_LABEL, COL_LABEL, type TableSpec } from './model'
import { NumberField } from './NumberField'

export function PidTable({ spec, value, meta, changed, onChange, disabled }: { spec: TableSpec; value: (n: string) => number | undefined; meta: (n: string) => FieldMeta; changed: (n: string) => boolean; onChange: (n: string, v: number) => void; disabled?: boolean }) {
  return (
    <div className="cc-table-scroll">
      <table className="tbl pid-tbl" aria-label={spec.title}>
        <thead><tr><th>Axis</th>{spec.cols.map((c) => <th key={c} className="num">{COL_LABEL[c]}</th>)}</tr></thead>
        <tbody>
          {AXES.map((a) => (
            <tr key={a} className={`pid-row axis-${a}`}>
              <th scope="row">{AXIS_LABEL[a]}</th>
              {spec.cols.map((c) => {
                const n = spec.name(a, c)
                const v = n ? value(n) : undefined
                return <td key={c} className="num">{n && v !== undefined ? <NumberField value={v} meta={meta(n)} changed={changed(n)} label={`${AXIS_LABEL[a]} ${COL_LABEL[c]} (${n})`} disabled={disabled} onChange={(x) => onChange(n, x)} /> : <span className="dim">—</span>}</td>
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
