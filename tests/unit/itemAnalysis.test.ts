import { describe, expect, it } from 'vitest'
import { analyzeItems } from '../../src/lib/itemAnalysis'

// 10 estudiantes, 4 preguntas: q1 la aciertan los buenos (discrimina), q2 todos, q3 al revés (mala), q4 al azar
const pattern: Record<string, number[]> = {
  q1: [1, 1, 1, 1, 1, 0, 0, 0, 0, 0],
  q2: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  q3: [0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
  q4: [1, 1, 1, 0, 1, 0, 1, 0, 0, 0],
}
const answers = Object.entries(pattern).flatMap(([q, xs]) => xs.map((x, i) => ({ participant_id: `s${i}`, question_id: q, partial: x })))

describe('análisis de preguntas', () => {
  const r = analyzeItems(answers)
  const by = (q: string) => r.items.find((i) => i.question_id === q)!
  it('calcula la dificultad', () => {
    expect(by('q1').p).toBe(0.5)
    expect(by('q2').p).toBe(1)
    expect(by('q2').level).toBe('very_easy')
  })
  it('distingue preguntas que discriminan de las que no', () => {
    expect(by('q1').d).toBeGreaterThanOrEqual(0.4)
    expect(by('q1').quality).toBe('excellent')
    expect(by('q2').d).toBe(0)
    expect(by('q3').d).toBeLessThan(0)
    expect(by('q3').quality).toBe('poor')
    expect(by('q3').rpb).toBeLessThan(0)
  })
  it('calcula la confiabilidad solo si hay suficientes datos', () => {
    expect(r.students).toBe(10)
    expect(typeof r.alpha).toBe('number')
    expect(analyzeItems(answers.filter((a) => ['s0', 's1', 's2'].includes(a.participant_id))).alpha).toBeNull()
  })
})
