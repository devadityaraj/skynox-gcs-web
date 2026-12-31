// Failsafe action resolution from official parameter metadata (shared by UI, AI and tests).
/** Map a spoken/typed action ("rtl", "smartrtl", "land", "disabled", "continue") to a metadata value. */
export function actionValue(meta: { Values?: Record<string, string> } | undefined, action: string): number | undefined {
  const vals = Object.entries(meta?.Values ?? {})
  if (!vals.length) return undefined
  const a = action.toLowerCase().replace(/[\s_-]/g, '')
  const norm = (s: string) => s.toLowerCase().replace(/[\s_-]/g, '')
  const score = (label: string) => {
    const l = norm(label)
    if (a.startsWith('disable') || a === 'none' || a === 'off') return /^(disabled?|none)/.test(l) ? 3 : /^warn/.test(l) ? 2 : 0
    if (a === 'smartrtl') return l.startsWith('smartrtlorrtl') ? 3 : l.includes('smartrtl') ? 2 : 0
    if (a === 'rtl') return l === 'rtl' || l.startsWith('enabledalwaysrtl') || l === 'enabled' ? 3 : l.startsWith('rtl') ? 2 : l.includes('rtl') && !l.includes('smart') ? 1 : 0
    if (a === 'land') return l === 'land' || l.startsWith('enabledalwaysland') ? 3 : l.startsWith('land') ? 2 : l.includes('land') && !l.includes('smart') && !l.includes('start') && !l.includes('qland') ? 1 : 0
    if (a === 'continue') return l.includes('continue') ? 3 : 0
    if (a === 'brake') return l.startsWith('brake') ? 3 : 0
    if (a === 'terminate') return l.includes('terminate') ? 3 : 0
    return l.includes(a) ? 1 : 0
  }
  const best = vals.map(([k, l]) => ({ k: Number(k), s: score(l) })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s)[0]
  return best?.k
}

