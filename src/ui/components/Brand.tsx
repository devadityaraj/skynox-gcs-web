// Skynox Sentinals company logo. The artwork ships as alpha masks so it is drawn in the active
// theme's colours instead of a fixed-colour PNG.
import type { CSSProperties } from 'react'
import markUrl from '../assets/skynox-mark.png'
import logoUrl from '../assets/skynox-logo.png'

const mask = (url: string): CSSProperties => ({ WebkitMaskImage: `url(${url})`, maskImage: `url(${url})` })

/** Wings mark inside the rounded brand tile. */
export function BrandMark({ size, style }: { size?: number; style?: CSSProperties }) {
  return (
    <span className="brand-logo" style={size ? { width: size, height: size, ...style } : style} role="img" aria-label="Skynox Sentinals">
      <i className="brand-wings" style={mask(markUrl)} />
    </span>
  )
}

/** Full lock-up: wings + "SKYNOX SENTINALS · Guardians of the Sky". */
export function BrandLogo({ width = 260, style }: { width?: number; style?: CSSProperties }) {
  return <span className="brand-full" role="img" aria-label="Skynox Sentinals — Guardians of the Sky" style={{ width, aspectRatio: '1000 / 679', ...mask(logoUrl), ...style }} />
}
