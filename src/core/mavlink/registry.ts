import type { Dialect, EnumDef, MessageDef } from './dialect'
import builtin from './generated/dialect.json'

/** Global message/enum registry. Built-in = official all.xml; custom dialects can be merged at runtime. */
class Registry {
  byId = new Map<number, MessageDef>()
  byName = new Map<string, MessageDef>()
  enums = new Map<string, EnumDef>()
  enumValueName = new Map<string, Map<number, string>>()

  constructor(d: Dialect) { this.merge(d, false) }

  merge(d: Dialect, override = true) {
    for (const m of d.messages) {
      if (!override && this.byId.has(m.id)) continue
      this.byId.set(m.id, m)
      this.byName.set(m.name, m)
    }
    for (const e of d.enums) {
      const existing = this.enums.get(e.name)
      if (existing) {
        for (const en of e.entries) if (!existing.entries.some((x) => x.name === en.name)) existing.entries.push(en)
      } else this.enums.set(e.name, { ...e, entries: [...e.entries] })
      const map = this.enumValueName.get(e.name) ?? new Map<number, string>()
      for (const en of this.enums.get(e.name)!.entries) if (!map.has(en.value)) map.set(en.value, en.name)
      this.enumValueName.set(e.name, map)
    }
  }

  /** Human-friendly enum value name (prefix stripped), e.g. enumName('MAV_TYPE', 2) -> 'QUADROTOR'. */
  enumName(enumName: string, value: number): string {
    const n = this.enumValueName.get(enumName)?.get(value)
    if (!n) return String(value)
    return n.startsWith(enumName + '_') ? n.slice(enumName.length + 1) : n
  }

  /** Decode a bitmask into the list of set flag names. */
  bitmaskNames(enumName: string, value: number): string[] {
    const e = this.enums.get(enumName)
    if (!e) return []
    return e.entries.filter((x) => x.value && (value & x.value) === x.value).map((x) => x.name.replace(enumName + '_', ''))
  }

  command(id: number) {
    return this.enums.get('MAV_CMD')?.entries.find((e) => e.value === id)
  }
}

export const registry = new Registry(builtin as unknown as Dialect)
