import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// Every training-tour step must still point at something the UI renders (layout changes must keep these hooks).
const tsx = (readdirSync('src/ui', { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx')).map((f) => readFileSync(join('src/ui', f), 'utf8'))
// class lists from className="a b" and cls('a b', …)
const classLists = tsx.flatMap((s) => [...s.matchAll(/className="([^"]*)"|cls\('([^']*)'/g)].map((m) => (m[1] ?? m[2]).split(/\s+/)))
const cc = readFileSync('src/ui/cc/ControlCenter.tsx', 'utf8')
const sels = [...readFileSync('src/ui/training/TrainingPanel.tsx', 'utf8').matchAll(/sel: '([^']+)'/g)].map((m) => m[1])

describe('training tour selectors', () => {
  it('reads the tour steps', () => expect(sels.length).toBeGreaterThanOrEqual(9))
  for (const sel of sels) {
    it(`${sel} is rendered`, () => {
      const tab = sel.match(/^\[data-training="cc-(\w+)"\]$/)
      if (tab) {
        expect(cc).toContain('data-training={`cc-${t.id}`}')
        expect(cc).toContain(`id: '${tab[1]}'`)
        return
      }
      expect(sel).toMatch(/^(\.[\w-]+)+$/)
      const need = sel.slice(1).split('.')
      expect(classLists.some((l) => need.every((c) => l.includes(c)))).toBe(true)
    })
  }
})
