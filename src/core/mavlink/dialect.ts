// MAVLink XML dialect compiler. Implements the public MAVLink serialization rules:
// field reordering by type size, extension fields, and CRC_EXTRA seed computation.
// Pure TS (no DOM / Node APIs) so it can run in the renderer (custom dialect loader),
// in tests, and in the code generator.

export interface XmlNode {
  tag: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const ENTITY: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const decodeEntities = (s: string) =>
  s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e: string) => {
    if (e[0] === '#') return String.fromCharCode(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    return ENTITY[e] ?? m
  })

/** Minimal XML parser sufficient for MAVLink definition files. */
export function parseXml(src: string): XmlNode {
  const root: XmlNode = { tag: '#root', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) { top.text += m[1]; continue }
    if (m[6] !== undefined) { top.text += decodeEntities(m[6]); continue }
    if (!m[3]) continue // comment / PI
    if (m[2] === '/') { if (stack.length > 1) stack.pop(); continue }
    const attrs: Record<string, string> = {}
    const ar = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
    let a: RegExpExecArray | null
    while ((a = ar.exec(m[4] || ''))) attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '')
    const node: XmlNode = { tag: m[3], attrs, children: [], text: '' }
    top.children.push(node)
    if (m[5] !== '/') stack.push(node)
  }
  return root
}

export type BaseType =
  | 'char' | 'int8_t' | 'uint8_t' | 'int16_t' | 'uint16_t' | 'int32_t' | 'uint32_t'
  | 'int64_t' | 'uint64_t' | 'float' | 'double'

export const TYPE_SIZE: Record<BaseType, number> = {
  char: 1, int8_t: 1, uint8_t: 1, int16_t: 2, uint16_t: 2, int32_t: 4, uint32_t: 4,
  float: 4, int64_t: 8, uint64_t: 8, double: 8,
}

export interface FieldDef {
  name: string
  type: BaseType
  arrayLength: number // 0 = scalar
  ext: boolean
  offset: number
  size: number
  enum?: string
  units?: string
  display?: string
  desc?: string
}

export interface MessageDef {
  id: number
  name: string
  crcExtra: number
  fields: FieldDef[] // wire order
  minLength: number // bytes of non-extension fields (v1 length)
  maxLength: number
  desc?: string
}

export interface EnumParam { index: number; label?: string; units?: string; enum?: string; desc?: string; min?: number; max?: number; increment?: number }
export interface EnumEntry { name: string; value: number; desc?: string; params?: EnumParam[]; deprecated?: boolean }
export interface EnumDef { name: string; bitmask: boolean; desc?: string; entries: EnumEntry[] }

export interface Dialect {
  name: string
  messages: MessageDef[]
  enums: EnumDef[]
}

// X.25 CRC (CRC-16/MCRF4XX) as used by MAVLink
export function crcAccumulate(byte: number, crc: number): number {
  let tmp = (byte ^ (crc & 0xff)) & 0xff
  tmp = (tmp ^ (tmp << 4)) & 0xff
  return ((crc >> 8) ^ (tmp << 8) ^ (tmp << 3) ^ (tmp >> 4)) & 0xffff
}
function crcString(s: string, crc: number) {
  for (let i = 0; i < s.length; i++) crc = crcAccumulate(s.charCodeAt(i) & 0xff, crc)
  return crc
}

function parseType(t: string): { type: BaseType; arrayLength: number } {
  const m = /^([a-z0-9_]+?)(?:_mavlink_version)?(?:\[(\d+)\])?$/.exec(t.trim())
  if (!m) throw new Error(`Bad MAVLink type ${t}`)
  const type = m[1] as BaseType
  if (!(type in TYPE_SIZE)) throw new Error(`Unknown MAVLink type ${t}`)
  return { type, arrayLength: m[2] ? parseInt(m[2], 10) : 0 }
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

/** Compute wire order, offsets and CRC_EXTRA for one message. */
export function finalizeMessage(id: number, name: string, rawFields: Omit<FieldDef, 'offset' | 'size'>[], desc?: string): MessageDef {
  const base = rawFields.filter((f) => !f.ext)
  const ext = rawFields.filter((f) => f.ext)
  // stable sort by element type size, descending
  const ordered = base
    .map((f, i) => ({ f, i }))
    .sort((a, b) => TYPE_SIZE[b.f.type] - TYPE_SIZE[a.f.type] || a.i - b.i)
    .map((x) => x.f)
  let crc = 0xffff
  crc = crcString(name + ' ', crc)
  for (const f of ordered) {
    crc = crcString(f.type + ' ', crc)
    crc = crcString(f.name + ' ', crc)
    if (f.arrayLength) crc = crcAccumulate(f.arrayLength, crc)
  }
  const crcExtra = ((crc & 0xff) ^ (crc >> 8)) & 0xff
  let offset = 0
  const fields: FieldDef[] = []
  for (const f of [...ordered, ...ext]) {
    const size = TYPE_SIZE[f.type] * (f.arrayLength || 1)
    fields.push({ ...f, offset, size })
    offset += size
  }
  const minLength = fields.filter((f) => !f.ext).reduce((s, f) => s + f.size, 0)
  return { id, name, crcExtra, fields, minLength, maxLength: offset, desc }
}

export interface CompileOptions {
  /** Resolve an <include> file name to its XML text. */
  resolveInclude?: (file: string) => string | undefined
  includeDescriptions?: boolean
}

/** Compile one XML dialect (with includes) into message/enum definitions. */
export function compileDialect(name: string, xml: string, opts: CompileOptions = {}): Dialect {
  const msgs = new Map<number, MessageDef>()
  const enums = new Map<string, EnumDef>()
  const seen = new Set<string>()
  const withDesc = opts.includeDescriptions !== false

  const visit = (file: string, text: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const root = parseXml(text).children.find((c) => c.tag === 'mavlink')
    if (!root) throw new Error(`${file}: no <mavlink> root`)
    for (const inc of root.children.filter((c) => c.tag === 'include')) {
      const incName = clean(inc.text)
      const incText = opts.resolveInclude?.(incName)
      if (incText) visit(incName, incText)
    }
    for (const enumsNode of root.children.filter((c) => c.tag === 'enums')) {
      for (const e of enumsNode.children.filter((c) => c.tag === 'enum')) {
        const ename = e.attrs.name
        let def = enums.get(ename)
        if (!def) {
          def = { name: ename, bitmask: e.attrs.bitmask === 'true', entries: [] }
          enums.set(ename, def)
        }
        const d = e.children.find((c) => c.tag === 'description')
        if (d && withDesc && !def.desc) def.desc = clean(d.text)
        let next = 0
        for (const en of e.children.filter((c) => c.tag === 'entry')) {
          const value = en.attrs.value !== undefined ? Number(en.attrs.value) : next
          next = value + 1
          if (def.entries.some((x) => x.name === en.attrs.name)) continue
          const entry: EnumEntry = { name: en.attrs.name, value }
          const ed = en.children.find((c) => c.tag === 'description')
          if (ed && withDesc) entry.desc = clean(ed.text)
          if (en.children.some((c) => c.tag === 'deprecated')) entry.deprecated = true
          const params = en.children.filter((c) => c.tag === 'param')
          if (params.length) {
            entry.params = params.map((p) => {
              const ep: EnumParam = { index: Number(p.attrs.index) }
              if (p.attrs.label) ep.label = p.attrs.label
              if (p.attrs.units) ep.units = p.attrs.units
              if (p.attrs.enum) ep.enum = p.attrs.enum
              if (p.attrs.minValue !== undefined) ep.min = Number(p.attrs.minValue)
              if (p.attrs.maxValue !== undefined) ep.max = Number(p.attrs.maxValue)
              if (p.attrs.increment !== undefined) ep.increment = Number(p.attrs.increment)
              if (withDesc && clean(p.text)) ep.desc = clean(p.text)
              return ep
            })
          }
          def.entries.push(entry)
        }
      }
    }
    for (const msgsNode of root.children.filter((c) => c.tag === 'messages')) {
      for (const m of msgsNode.children.filter((c) => c.tag === 'message')) {
        const id = Number(m.attrs.id)
        if (msgs.has(id)) continue
        let inExt = false
        const raw: Omit<FieldDef, 'offset' | 'size'>[] = []
        for (const c of m.children) {
          if (c.tag === 'extensions') { inExt = true; continue }
          if (c.tag !== 'field') continue
          const { type, arrayLength } = parseType(c.attrs.type)
          const f: Omit<FieldDef, 'offset' | 'size'> = { name: c.attrs.name, type, arrayLength, ext: inExt }
          if (c.attrs.enum) f.enum = c.attrs.enum
          if (c.attrs.units) f.units = c.attrs.units
          if (c.attrs.display) f.display = c.attrs.display
          if (withDesc && clean(c.text)) f.desc = clean(c.text)
          raw.push(f)
        }
        const d = m.children.find((c) => c.tag === 'description')
        msgs.set(id, finalizeMessage(id, m.attrs.name, raw, d && withDesc ? clean(d.text) : undefined))
      }
    }
  }
  visit(name, xml)
  return {
    name,
    messages: [...msgs.values()].sort((a, b) => a.id - b.id),
    enums: [...enums.values()],
  }
}
