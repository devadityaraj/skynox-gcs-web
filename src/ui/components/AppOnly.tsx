import type { ReactNode } from 'react'
import { Laptop } from 'lucide-react'

/** Compact badge for features that run on the physical Skynox GCS Desktop App only. */
export function AppOnlyBadge({ label = 'App only' }: { label?: string }) {
  return (
    <span
      className="badge warn"
      style={{ fontSize: '0.72em', letterSpacing: '0.06em', textTransform: 'uppercase', display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}
    >
      <Laptop size={10} aria-hidden />
      {label}
    </span>
  )
}

/** Consistent notice card shown inside tabs/sections that require the desktop app. */
export function AppOnlyNotice({
  title,
  description,
  webAlternative,
  actions,
}: {
  title: string
  description: ReactNode
  webAlternative?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div
      className="card col"
      style={{
        gap: 10,
        padding: 18,
        borderColor: 'color-mix(in srgb, var(--warn) 45%, var(--border))',
        background: 'color-mix(in srgb, var(--warn) 6%, var(--panel))',
      }}
    >
      <div className="row wrap" style={{ gap: 8 }}>
        <Laptop size={18} className="warn" aria-hidden />
        <b className="t-card grow">{title}</b>
        <AppOnlyBadge label="Available on Desktop App" />
      </div>
      <div className="small dim" style={{ lineHeight: 1.55 }}>{description}</div>
      {webAlternative && (
        <div className="small" style={{ lineHeight: 1.5 }}>
          <b className="ok">Available on Web Beta:</b> {webAlternative}
        </div>
      )}
      {actions && <div className="row wrap" style={{ gap: 8, marginTop: 2 }}>{actions}</div>}
    </div>
  )
}
