import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ScoreRing } from '../src/ui/health/ScoreRing'

const ring = (score: number, good?: number) => renderToStaticMarkup(createElement(ScoreRing, { score, good }))

describe('health score ring (shared by diagnostics and identity)', () => {
  it('states the score as a word, not colour alone', () => {
    expect(ring(92)).toContain('Good')
    expect(ring(70)).toContain('Fair')
    expect(ring(40)).toContain('Poor')
    expect(ring(40)).toContain('aria-label="Health score 40 of 100, Poor"')
  })
  it('keeps each panel\'s own "good" threshold (diagnostics 85, identity 80)', () => {
    expect(ring(82)).toContain('Good')
    expect(ring(82, 85)).toContain('Fair')
  })
})
