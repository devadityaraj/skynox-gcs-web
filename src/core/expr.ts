// Safe arithmetic expression evaluator for custom widgets (no eval).
// Supports numbers, identifiers (resolved by a callback), + - * / % ^, parentheses, comparisons,
// ?: and functions abs min max sqrt sin cos tan atan2 round floor ceil clamp log exp hypot deg rad.
type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string }

function tokenize(s: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (/\s/.test(c)) { i++; continue }
    if (/[0-9.]/.test(c)) { const m = s.slice(i).match(/^\d*\.?\d+(e[+-]?\d+)?/i)!; out.push({ t: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue }
    if (/[A-Za-z_]/.test(c)) { const m = s.slice(i).match(/^[A-Za-z_][A-Za-z0-9_.]*/)!; out.push({ t: 'id', v: m[0] }); i += m[0].length; continue }
    const two = s.slice(i, i + 2)
    if (['<=', '>=', '==', '!=', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two }); i += 2; continue }
    if ('+-*/%^(),<>?:!'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue }
    throw new Error(`Unexpected "${c}"`)
  }
  return out
}

const FN: Record<string, (...a: number[]) => number> = {
  abs: Math.abs, min: Math.min, max: Math.max, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, atan2: Math.atan2,
  round: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d, floor: Math.floor, ceil: Math.ceil, clamp: (x, a, b) => Math.min(b, Math.max(a, x)),
  log: Math.log, exp: Math.exp, hypot: Math.hypot, deg: (x) => (x * 180) / Math.PI, rad: (x) => (x * Math.PI) / 180,
}

export function compileExpr(src: string): (lookup: (id: string) => number) => number {
  const toks = tokenize(src)
  let p = 0
  type Node = (l: (id: string) => number) => number
  const peek = () => toks[p], eat = (v?: string) => { const t = toks[p++]; if (v && (!t || t.v !== v)) throw new Error(`Expected "${v}"`); return t }
  const ternary = (): Node => { const c = or(); if (peek()?.v === '?') { eat('?'); const a = ternary(); eat(':'); const b = ternary(); return (l) => (c(l) ? a(l) : b(l)) } return c }
  const bin = (next: () => Node, ops: Record<string, (a: number, b: number) => number>) => (): Node => {
    let left = next()
    while (peek()?.t === 'op' && ops[peek()!.v as string]) { const f = ops[eat().v as string]; const r = next(); const L = left; left = (l) => f(L(l), r(l)) }
    return left
  }
  const pow = (): Node => { const b = unary(); if (peek()?.v === '^') { eat(); const e = pow(); return (l) => b(l) ** e(l) } return b }
  const mul = bin(pow, { '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b })
  const add = bin(mul, { '+': (a, b) => a + b, '-': (a, b) => a - b })
  const cmp = bin(add, { '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b), '==': (a, b) => +(a === b), '!=': (a, b) => +(a !== b) })
  const and = bin(cmp, { '&&': (a, b) => +(!!a && !!b) })
  const or = bin(and, { '||': (a, b) => +(!!a || !!b) })
  function unary(): Node {
    const t = peek()
    if (t?.v === '-') { eat(); const u = unary(); return (l) => -u(l) }
    if (t?.v === '!') { eat(); const u = unary(); return (l) => +!u(l) }
    return atom()
  }
  function atom(): Node {
    const t = eat()
    if (!t) throw new Error('Unexpected end')
    if (t.t === 'num') { const v = t.v; return () => v }
    if (t.v === '(') { const e = ternary(); eat(')'); return e }
    if (t.t === 'id') {
      if (peek()?.v === '(') {
        const f = FN[t.v]
        if (!f) throw new Error(`Unknown function ${t.v}`)
        eat('(')
        const args: Node[] = []
        if (peek()?.v !== ')') { args.push(ternary()); while (peek()?.v === ',') { eat(); args.push(ternary()) } }
        eat(')')
        return (l) => f(...args.map((a) => a(l)))
      }
      if (t.v === 'pi') return () => Math.PI
      const id = t.v
      return (l) => l(id)
    }
    throw new Error(`Unexpected "${t.v}"`)
  }
  const root = ternary()
  if (p < toks.length) throw new Error(`Unexpected "${toks[p].v}"`)
  return root
}
