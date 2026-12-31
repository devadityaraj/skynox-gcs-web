// Auto PID: the drone description (DroneProfile), its validator, and the LLM boundary helpers (schema text for the
// prompt, tolerant JSON extraction from a model reply, follow-up questions). Pure: no network, no UI.

export const VEHICLES = ['copter', 'plane', 'quadplane', 'rover', 'fpv-betaflight'] as const
export const FRAMES = ['quad', 'hex', 'octo', 'y6', 'x8', 'tri', 'other'] as const
export const PURPOSES = ['cinematic', 'freestyle', 'racing', 'survey', 'heavy-lift', 'long-range', 'beginner'] as const
export const CHEMISTRIES = ['lipo', 'lihv', 'liion'] as const
export const ISSUES = ['oscillation', 'sluggish', 'hot-motors', 'prop-wash', 'vibrations'] as const
export type Vehicle = (typeof VEHICLES)[number]
export type Frame = (typeof FRAMES)[number]
export type Purpose = (typeof PURPOSES)[number]
export type Chemistry = (typeof CHEMISTRIES)[number]
export type Issue = (typeof ISSUES)[number]

/** What the user told us about the drone. Units: inches, grams, mAh; `cells` = battery cells in series (the "S"). */
export interface DroneProfile {
  vehicle: Vehicle
  propIn: number
  cells: number
  purpose: Purpose
  frame?: Frame
  /** motor KV and/or stator size code such as "2207" */
  motorKv?: number
  motorSize?: string
  chemistry?: Chemistry
  weightG?: number
  capacityMah?: number
  payloadG?: number
  /** props larger or lower-pitch than typical for the frame */
  bigLowPitchProps?: boolean
  styleNotes?: string
  issues?: Issue[]
}

/** Field → [min, max] accepted (units as in DroneProfile). */
const RANGE = { propIn: [1, 40], cells: [1, 14], motorKv: [100, 20000], weightG: [15, 30000], capacityMah: [100, 50000], payloadG: [0, 20000] } as const
/** Missing any of these refuses a proposal. */
export const ESSENTIALS = ['vehicle', 'propIn', 'cells', 'purpose'] as const
type Key = keyof DroneProfile

export interface ProfileCheck { ok: boolean; profile?: DroneProfile; missing: Key[]; errors: string[]; warnings: string[] }

const LABEL: Record<Key, string> = {
  vehicle: 'the vehicle type', propIn: 'the prop size', cells: 'the battery cell count', purpose: 'what you fly it for', frame: 'the frame type',
  motorKv: 'the motor KV', motorSize: 'the motor size', chemistry: 'the battery type', weightG: 'the all-up weight', capacityMah: 'the battery capacity',
  payloadG: 'the camera/payload weight', bigLowPitchProps: 'whether the props are unusual', styleNotes: 'flying-style notes', issues: 'known issues',
}
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

/** Check units/ranges, refuse missing essentials with a specific message, flag inconsistent combinations. */
/** Never throws: anything malformed (wrong types, a non-object) comes back as validation errors. */
export function validateProfile(input: Partial<DroneProfile>): ProfileCheck {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, missing: [...ESSENTIALS], errors: ['The drone description is not an object.'], warnings: [] }
  const p = input as Record<Key, unknown> & Partial<DroneProfile>
  const errors: string[] = [], warnings: string[] = []
  const missing = ESSENTIALS.filter((k) => p[k] === undefined || p[k] === null || (typeof p[k] === 'number' && !Number.isFinite(p[k] as number))) as Key[]
  if (missing.length) errors.push(`I need ${list(missing.map((k) => LABEL[k]))}.`)
  const bad = (k: Key, why: string) => errors.push(`${LABEL[k][0].toUpperCase()}${LABEL[k].slice(1)} ${why}`)
  const oneOf = (k: Key, xs: readonly string[]) => { if (p[k] !== undefined && p[k] !== null && !xs.includes(p[k] as string)) bad(k, `must be one of ${xs.join(', ')}.`) }
  oneOf('vehicle', VEHICLES); oneOf('purpose', PURPOSES); oneOf('frame', FRAMES); oneOf('chemistry', CHEMISTRIES)
  if (p.issues !== undefined && !Array.isArray(p.issues)) bad('issues', `must be a list of ${ISSUES.join(', ')}.`)
  else for (const i of p.issues ?? []) if (!ISSUES.includes(i)) bad('issues', `"${String(i)}" is not one of ${ISSUES.join(', ')}.`)
  for (const [k, [lo, hi]] of Object.entries(RANGE) as [keyof typeof RANGE, readonly [number, number]][]) {
    const v = p[k]
    if (v !== undefined && v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi)) bad(k, `must be a number between ${lo} and ${hi} (got ${String(v)}).`)
  }
  if (typeof p.cells === 'number' && !Number.isInteger(p.cells)) bad('cells', 'must be a whole number (e.g. 4 for 4S).')
  for (const k of ['motorSize', 'styleNotes'] as const) if (p[k] !== undefined && typeof p[k] !== 'string') bad(k, 'must be text.')
  if (p.bigLowPitchProps !== undefined && typeof p.bigLowPitchProps !== 'boolean') bad('bigLowPitchProps', 'must be true or false.')
  if (errors.length) return { ok: false, missing, errors, warnings }
  // inconsistent combinations
  const { propIn: prop, cells, weightG: w } = p
  if (prop !== undefined && cells !== undefined) {
    if (prop <= 3.5 && cells >= 7) errors.push(`${cells}S on ${prop}" props does not make sense: small props run 1S–6S.`)
    if (prop >= 10 && cells <= 2) warnings.push(`${cells}S is very low for ${prop}" props; check the cell count.`)
  }
  if (prop !== undefined && w !== undefined) {
    if (prop <= 3 && w > 1500) errors.push(`${w} g is too heavy for ${prop}" props; check the weight (grams) and prop size (inches).`)
    if (prop >= 15 && w < 500) warnings.push(`${w} g is very light for ${prop}" props; check the weight is in grams.`)
  }
  if (p.payloadG !== undefined && w !== undefined && p.payloadG >= w) errors.push('The payload cannot weigh as much as the whole drone.')
  // no-load tip speed (KV x full-pack volts) above the speed of sound (~330 m/s) is unrealistic for the prop: heuristic
  if (p.motorKv !== undefined && cells !== undefined && prop !== undefined && (p.motorKv * cells * 4.2 / 60) * Math.PI * prop * 0.0254 > 330) warnings.push(`${p.motorKv} KV on ${cells}S is very fast for ${prop}" props; motors may run hot.`)
  if (p.vehicle === 'fpv-betaflight' && prop !== undefined && prop > 13) warnings.push(`${prop}" props are unusual for Betaflight; check the vehicle type.`)
  if (w === undefined && p.vehicle !== undefined) warnings.push('Without the all-up weight some checks are skipped.')
  return errors.length ? { ok: false, missing, errors, warnings } : { ok: true, profile: p as DroneProfile, missing, warnings, errors }
}

// ---------------- LLM boundary ----------------

/** Compact description of the JSON the model must return (for the prompt). */
export function profileSchemaForPrompt(): string {
  return JSON.stringify({
    description: 'Return ONE JSON object describing the drone. Omit a field you do not know; never guess. Units: inches, grams, mAh.',
    fields: {
      vehicle: { required: true, enum: VEHICLES }, propIn: { required: true, type: 'number', unit: 'inch' }, cells: { required: true, type: 'integer', note: 'battery cells in series, 6 for 6S' },
      purpose: { required: true, enum: PURPOSES }, frame: { enum: FRAMES }, motorKv: { type: 'number' }, motorSize: { type: 'string', example: '2207' },
      chemistry: { enum: CHEMISTRIES }, weightG: { type: 'number', unit: 'g', note: 'all-up weight with battery' }, capacityMah: { type: 'number', unit: 'mAh' },
      payloadG: { type: 'number', unit: 'g' }, bigLowPitchProps: { type: 'boolean' }, styleNotes: { type: 'string' }, issues: { type: 'array', items: ISSUES },
    },
  })
}

/** The first balanced {...} in text (skips code fences and prose; respects strings). */
function extractObject(text: string): string | undefined {
  const t = text.replace(/```(?:json)?/gi, '')
  for (let s = t.indexOf('{'); s >= 0; s = t.indexOf('{', s + 1)) {
    let depth = 0, str: string | null = null
    for (let i = s; i < t.length; i++) {
      const c = t[i]
      if (str) { if (c === '\\') i++; else if (c === str) str = null; continue }
      if (c === '"' || c === "'") str = c
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) return t.slice(s, i + 1)
    }
  }
  return undefined
}
function lenientParse(s: string): unknown {
  try { return JSON.parse(s) } catch { /* try the usual model mistakes */ }
  const fixed = s.replace(/,\s*([}\]])/g, '$1').replace(/'([^'"\\]*)'/g, '"$1"').replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":')
  try { return JSON.parse(fixed) } catch { return undefined }
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? +v : undefined)
const SYN: Record<string, Record<string, string[]>> = {
  vehicle: { copter: ['copter', 'multicopter', 'multirotor', 'arducopter', 'quadcopter', 'hexacopter', 'octocopter', 'drone'], plane: ['plane', 'fixed wing', 'fixed-wing', 'wing', 'arduplane'], quadplane: ['quadplane', 'vtol'], rover: ['rover', 'car', 'boat'], 'fpv-betaflight': ['fpv-betaflight', 'fpv', 'betaflight', 'fpv quad', 'whoop', 'cinewhoop'] },
  purpose: { cinematic: ['cinematic', 'cine', 'cinewhoop', 'filming', 'video'], freestyle: ['freestyle'], racing: ['racing', 'race', 'racer'], survey: ['survey', 'mapping', 'inspection'], 'heavy-lift': ['heavy-lift', 'heavy lift', 'heavylift', 'payload', 'lifting', 'delivery'], 'long-range': ['long-range', 'long range', 'longrange', 'lr'], beginner: ['beginner', 'learning', 'trainer', 'first'] },
  frame: { quad: ['quad', 'x', '+', 'quad x', 'quadcopter'], hex: ['hex', 'hexa', 'hexacopter'], octo: ['octo', 'octa', 'octocopter'], y6: ['y6'], x8: ['x8'], tri: ['tri', 'tricopter'], other: ['other'] },
  chemistry: { lipo: ['lipo', 'li-po', 'lithium polymer'], lihv: ['lihv', 'li-hv'], liion: ['liion', 'li-ion', 'lion', '18650', '21700'] },
  issues: { oscillation: ['oscillation', 'oscillations', 'oscillates', 'wobble', 'jello'], sluggish: ['sluggish', 'slow', 'mushy', 'soft'], 'hot-motors': ['hot-motors', 'hot motors', 'hot motor', 'motors hot'], 'prop-wash': ['prop-wash', 'prop wash', 'propwash'], vibrations: ['vibrations', 'vibration', 'vibe', 'vibes'] },
}
const canon = (field: string, v: unknown) => {
  if (typeof v !== 'string') return undefined
  const s = v.trim().toLowerCase()
  return Object.entries(SYN[field]).find(([, xs]) => xs.includes(s))?.[0]
}
const ALIASES: Record<string, Key> = {
  vehicle: 'vehicle', type: 'vehicle', vehicletype: 'vehicle', propin: 'propIn', prop: 'propIn', propsize: 'propIn', props: 'propIn', propeller: 'propIn',
  cells: 'cells', cellcount: 'cells', battery_cells: 'cells', s: 'cells', purpose: 'purpose', use: 'purpose', frame: 'frame', motorkv: 'motorKv', kv: 'motorKv',
  motorsize: 'motorSize', motor: 'motorSize', chemistry: 'chemistry', batterytype: 'chemistry', weightg: 'weightG', weight: 'weightG', auw: 'weightG',
  capacitymah: 'capacityMah', capacity: 'capacityMah', mah: 'capacityMah', payloadg: 'payloadG', payload: 'payloadG', camera: 'payloadG',
  biglowpitchprops: 'bigLowPitchProps', stylenotes: 'styleNotes', style: 'styleNotes', notes: 'styleNotes', issues: 'issues', problems: 'issues',
}

/** Grams from 850, "850 g", "1.5 kg", "2 lb"; a bare small number is ambiguous (could be kg) and is not converted. */
function grams(v: unknown, field: string, warnings: string[]): number | undefined {
  const n = num(v)
  if (n !== undefined) {
    if (n > 0 && n < 15) { warnings.push(`${field} ${n} looks like kilograms, not grams; please confirm.`); return undefined }
    return n
  }
  const m = typeof v === 'string' ? v.trim().toLowerCase().match(/^(-?\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|g|grams?|gr|lb|lbs|pounds?|oz)$/) : null
  if (!m) return undefined
  const f = /^k/.test(m[2]) ? 1000 : /^(lb|pound)/.test(m[2]) ? 453.592 : m[2] === 'oz' ? 28.3495 : 1
  return Math.round(+m[1] * f)
}
function inches(v: unknown, warnings: string[]): number | undefined {
  const n = num(v)
  if (n !== undefined) return n
  if (typeof v !== 'string') return undefined
  const s = v.trim().toLowerCase()
  let m = s.match(/^(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches|''|”)?(?:\s*(?:x|×)\s*\d+(?:\.\d+)?)?\s*(?:"|in|inch|inches)?$/)
  if (m) return +m[1]
  m = s.match(/^(\d+(?:\.\d+)?)\s*mm$/)
  if (m) return Math.round((+m[1] / 25.4) * 10) / 10
  warnings.push(`Could not read the prop size "${v}"; please give it in inches.`)
  return undefined
}
function cellCount(v: unknown, warnings: string[]): number | undefined {
  const n = num(v)
  if (n !== undefined) return n
  if (typeof v !== 'string') return undefined
  const s = v.trim().toLowerCase()
  const m = s.match(/^(\d{1,2})\s*s(?:\s*\d+\s*p)?$/)
  if (m) return +m[1]
  const volts = s.match(/^(\d+(?:\.\d+)?)\s*v$/)
  if (volts) {
    const c = +volts[1] / 3.7
    if (Math.abs(c - Math.round(c)) < 0.05) return Math.round(c)
  }
  warnings.push(`Could not read the cell count "${v}"; please give it like 4S or 6S.`)
  return undefined
}

/** Extract and normalise a DroneProfile from a model reply (code fences, prose, wrong types, unit strings). `profile` is set
 *  only when it validates; `partial` holds what was understood; `missing` lists essentials to ask for (see questionsFor). */
export function parseProfileJson(text: string): { profile: DroneProfile | null; partial: Partial<DroneProfile>; missing: Key[]; warnings: string[]; errors: string[] } {
  const warnings: string[] = []
  const raw = extractObject(text ?? '')
  const obj = raw === undefined ? undefined : lenientParse(raw)
  const out: Partial<DroneProfile> = {}
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) warnings.push('The reply did not contain a JSON object.')
  else for (const [k0, v] of Object.entries(obj as Record<string, unknown>)) {
    const k = ALIASES[k0.toLowerCase().replace(/[\s-]/g, '')]
    if (!k || v === null || v === undefined || v === '') continue
    switch (k) {
      case 'vehicle': case 'purpose': case 'frame': case 'chemistry': {
        const c = canon(k, v)
        if (c) (out as Record<string, unknown>)[k] = c
        else warnings.push(`Did not understand ${LABEL[k]} "${String(v)}".`)
        break
      }
      case 'propIn': { const x = inches(v, warnings); if (x !== undefined) out.propIn = x; break }
      case 'cells': { const x = cellCount(v, warnings); if (x !== undefined) out.cells = x; break }
      case 'weightG': case 'payloadG': { const x = grams(v, LABEL[k], warnings); if (x !== undefined) out[k] = x; break }
      case 'capacityMah': { const x = num(typeof v === 'string' ? v.replace(/\s*mah$/i, '') : v); if (x !== undefined) out.capacityMah = x; break }
      case 'motorKv': { const x = num(typeof v === 'string' ? v.replace(/\s*kv$/i, '') : v); if (x !== undefined) out.motorKv = x; break }
      case 'motorSize': {
        const s = String(v), size = s.match(/\b(\d{4})\b/)?.[1], kv = s.match(/(\d{3,5})\s*kv/i)?.[1]
        if (size) out.motorSize = size
        if (kv && out.motorKv === undefined) out.motorKv = +kv
        break
      }
      case 'bigLowPitchProps': out.bigLowPitchProps = v === true || /^(true|yes)$/i.test(String(v)); break
      case 'styleNotes': out.styleNotes = String(v).slice(0, 500); break
      case 'issues': {
        const items = Array.isArray(v) ? v : String(v).split(/[,;]/)
        const got = items.map((x) => canon('issues', x)).filter((x): x is Issue => !!x)
        if (got.length) out.issues = [...new Set(got)]
        if (got.length < items.length) warnings.push('Some issues were not recognised; known issues: ' + ISSUES.join(', ') + '.')
        break
      }
    }
  }
  const chk = validateProfile(out)
  return { profile: chk.ok ? chk.profile! : null, partial: out, missing: chk.missing, warnings: [...warnings, ...chk.warnings], errors: chk.ok ? [] : chk.errors.filter((e) => !e.startsWith('I need')) }
}

const QUESTIONS: Record<Key, string> = {
  vehicle: 'What kind of vehicle is it: an ArduPilot/PX4 multicopter, a plane, a VTOL quadplane, a rover, or a Betaflight FPV quad?',
  propIn: 'What prop size does it use, in inches (for example 5 or 10)?',
  cells: 'How many battery cells in series (the "S" number, for example 4S or 6S)?',
  purpose: `What do you mainly fly it for: ${PURPOSES.join(', ')}?`,
  frame: 'What frame is it: quad, hex, octo, Y6, X8 or tri?',
  motorKv: 'What is the motor KV?', motorSize: 'What motor size is it (for example 2207)?',
  chemistry: 'Is the battery LiPo, LiHV or Li-ion?', weightG: 'How much does it weigh ready to fly, with the battery, in grams?',
  capacityMah: 'What is the battery capacity in mAh?', payloadG: 'How heavy is the camera or payload, in grams?',
  bigLowPitchProps: 'Are the props bigger or lower-pitch than usual for this frame?', styleNotes: 'Anything about how you like it to fly?',
  issues: `Does it have any of these problems: ${ISSUES.join(', ')}?`,
}
/** Plain follow-up questions for the missing fields, in the order given. */
export const questionsFor = (missing: readonly string[]): string[] => missing.filter((k): k is Key => k in QUESTIONS).map((k) => QUESTIONS[k])
