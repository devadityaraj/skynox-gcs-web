/** 0-100 score ring shared by the diagnostics and identity panels; the number and a word carry the state, not only the colour.
 *  `size` is px at the 13 px base; the ring is sized in em so it grows with the Text size setting along with its number. */
export function ScoreRing({ score, size = 86, good = 80 }: { score: number; size?: number; good?: number }) {
  const sw = size / 10, r = (size - sw) / 2 - 2, c = 2 * Math.PI * r, h = size / 2, em = `${+(size / 13).toFixed(2)}em`
  const [col, word] = score >= good ? ['var(--ok)', 'Good'] : score >= 60 ? ['var(--warn)', 'Fair'] : ['var(--crit)', 'Poor']
  return (
    <div role="img" aria-label={`Health score ${score} of 100, ${word}`} style={{ position: 'relative', width: em, height: em, flex: 'none' }}>
      <svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={h} cy={h} r={r} fill="none" stroke="var(--border)" strokeWidth={sw} />
        <circle cx={h} cy={h} r={r} fill="none" stroke={col} strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} transform={`rotate(-90 ${h} ${h})`} style={{ transition: 'stroke-dasharray .8s cubic-bezier(.2,.8,.2,1)' }} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', textAlign: 'center' }}>
        <span className="t-value lg">{score}</span>
        <span className="label" style={{ color: col }}>{word}</span>
      </div>
    </div>
  )
}
