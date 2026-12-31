// Generates MAVLink definitions from the official XML dialects in resources/mavlink.
// Usage: node scripts/gen-mavlink.ts   (re-download XML first with --fetch)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileDialect, type FieldDef } from '../src/core/mavlink/dialect.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const xmlDir = join(root, 'resources', 'mavlink')
const outDir = join(root, 'src', 'core', 'mavlink', 'generated')
mkdirSync(outDir, { recursive: true })

if (process.argv.includes('--fetch')) {
  const base = 'https://raw.githubusercontent.com/mavlink/mavlink/master/message_definitions/v1.0/'
  const todo = ['all.xml']
  const done = new Set<string>()
  while (todo.length) {
    const f = todo.pop()!
    if (done.has(f)) continue
    done.add(f)
    const res = await fetch(base + f)
    if (!res.ok) { console.warn('skip', f); continue }
    const text = await res.text()
    writeFileSync(join(xmlDir, f), text)
    for (const m of text.matchAll(/<include>([^<]+)<\/include>/g)) todo.push(m[1].trim())
  }
}

const read = (f: string) => {
  const p = join(xmlDir, f)
  return existsSync(p) ? readFileSync(p, 'utf8') : undefined
}
const dialect = compileDialect('all.xml', read('all.xml')!, { resolveInclude: read })

writeFileSync(join(outDir, 'dialect.json'), JSON.stringify(dialect))

// ---- enums.ts : const objects with prefix-stripped keys
const ident = (s: string) => (/^[0-9]/.test(s) ? '_' + s : s)
let enumsTs = '// AUTO-GENERATED from official MAVLink XML by scripts/gen-mavlink.ts. Do not edit.\n/* eslint-disable */\n'
for (const e of dialect.enums) {
  const prefix = e.name + '_'
  const lines = e.entries.map((en) => {
    const key = en.name.startsWith(prefix) ? en.name.slice(prefix.length) : en.name
    return `  ${ident(key)}: ${en.value},`
  })
  // dedupe keys
  const seenK = new Set<string>()
  const uniq = lines.filter((l) => { const k = l.split(':')[0]; if (seenK.has(k)) return false; seenK.add(k); return true })
  enumsTs += `export const ${e.name} = {\n${uniq.join('\n')}\n} as const\n`
}
writeFileSync(join(outDir, 'enums.ts'), enumsTs)

// ---- messages.ts : typed message interfaces
const tsType = (f: FieldDef) => {
  if (f.type === 'char' && f.arrayLength) return 'string'
  const t = 'number'
  return f.arrayLength ? `${t}[]` : t
}
let msgTs = '// AUTO-GENERATED from official MAVLink XML by scripts/gen-mavlink.ts. Do not edit.\n/* eslint-disable */\n'
for (const m of dialect.messages) {
  msgTs += `export interface ${m.name} {\n${m.fields.map((f) => `  ${f.name}: ${tsType(f)}`).join('\n')}\n}\n`
}
msgTs += 'export interface MessageMap {\n' + dialect.messages.map((m) => `  ${m.name}: ${m.name}`).join('\n') + '\n}\n'
msgTs += 'export type MessageName = keyof MessageMap\n'
msgTs += 'export const MSG_ID = {\n' + dialect.messages.map((m) => `  ${m.name}: ${m.id},`).join('\n') + '\n} as const\n'
writeFileSync(join(outDir, 'messages.ts'), msgTs)

console.log(`Generated ${dialect.messages.length} messages, ${dialect.enums.length} enums`)
