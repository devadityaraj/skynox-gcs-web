// Unit system (metric / imperial / nautical / aviation) used by every display.
export type UnitSystem = 'metric' | 'imperial' | 'nautical' | 'aviation'
export type Quantity = 'distance' | 'altitude' | 'speed' | 'vspeed' | 'temperature' | 'area' | 'length' | 'none'

interface Conv { unit: string; f: (si: number) => number; inv: (v: number) => number }
const id = (unit: string): Conv => ({ unit, f: (x) => x, inv: (x) => x })
const lin = (unit: string, k: number): Conv => ({ unit, f: (x) => x * k, inv: (x) => x / k })

const TABLE: Record<UnitSystem, Record<Quantity, Conv>> = {
  metric: { distance: id('m'), altitude: id('m'), speed: id('m/s'), vspeed: id('m/s'), temperature: id('°C'), area: id('m²'), length: id('m'), none: id('') },
  imperial: { distance: lin('ft', 3.28084), altitude: lin('ft', 3.28084), speed: lin('mph', 2.236936), vspeed: lin('ft/s', 3.28084), temperature: { unit: '°F', f: (c) => c * 1.8 + 32, inv: (f) => (f - 32) / 1.8 }, area: lin('ft²', 10.7639), length: lin('ft', 3.28084), none: id('') },
  nautical: { distance: lin('nm', 1 / 1852), altitude: lin('ft', 3.28084), speed: lin('kn', 1.943844), vspeed: lin('ft/min', 196.8504), temperature: id('°C'), area: lin('ha', 1e-4), length: lin('m', 1), none: id('') },
  aviation: { distance: lin('nm', 1 / 1852), altitude: lin('ft', 3.28084), speed: lin('kt', 1.943844), vspeed: lin('fpm', 196.8504), temperature: id('°C'), area: lin('ha', 1e-4), length: lin('ft', 3.28084), none: id('') },
}

export function conv(q: Quantity, sys: UnitSystem): Conv { return TABLE[sys][q] }

/** Format an SI value for display; distances switch to km/mi automatically. */
export function fmt(si: number | undefined | null, q: Quantity, sys: UnitSystem, decimals = 1): string {
  if (si === undefined || si === null || !Number.isFinite(si)) return '—'
  if (q === 'distance' && sys === 'metric' && Math.abs(si) >= 1000) return `${(si / 1000).toFixed(2)} km`
  if (q === 'distance' && sys === 'imperial' && Math.abs(si) >= 1609.34) return `${(si / 1609.344).toFixed(2)} mi`
  const c = conv(q, sys)
  return `${c.f(si).toFixed(decimals)}${c.unit ? ' ' + c.unit : ''}`
}
export const unitOf = (q: Quantity, sys: UnitSystem) => conv(q, sys).unit
export const toDisplay = (si: number, q: Quantity, sys: UnitSystem) => conv(q, sys).f(si)
export const fromDisplay = (v: number, q: Quantity, sys: UnitSystem) => conv(q, sys).inv(v)

export function fmtDuration(s: number): string {
  if (!Number.isFinite(s) || s < 0) return '—'
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}
export const fmtBytes = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KiB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MiB` : `${(b / 1073741824).toFixed(2)} GiB`)
