import { describe, expect, it } from 'vitest'
import { followUp, neededToPass } from '../../src/lib/followup'
import type { GbData } from '../../src/lib/gradebook'

describe('cuánto me falta para aprobar', () => {
  it('calcula los puntos y el promedio que necesita en lo que falta', () => {
    expect(neededToPass(20, 40, 100, 51)).toEqual({ points: 31, remaining: 60, pct: 51.7, state: 'possible' })
    expect(neededToPass(55, 60, 100, 51).state).toBe('passed')
    expect(neededToPass(10, 60, 100, 51).state).toBe('impossible')
    expect(neededToPass(20, 60, 100, 51).state).toBe('possible')
    expect(neededToPass(30, 100, 100, 51).state).toBe('closed')
  })
})

describe('seguimiento temprano', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  const data: GbData = {
    subject: { id: 's', code: 'X', parallel: 'A', name: 'X', career: null, period: null },
    plan: {
      id: 'p',
      pass_mark: 51,
      max_score: 100,
      items: [
        { id: 'tr', term: 1, category: 'Trabajos', weight: 30, source: 'manual' },
        { id: 'as', term: 1, category: 'Asistencia', weight: 10, source: 'manual' },
        { id: 'ex', term: 2, category: 'Examen', weight: 60, source: 'manual' },
      ],
    },
    item_meta: [{ id: 'as', kind: 'attendance' }],
    students: [
      { id: 'a', code: '1', name: 'Ana' },
      { id: 'b', code: '2', name: 'Beto' },
    ],
    sessions: [],
    grades: [],
    manual: [],
    details: [
      { id: 'd1', item_id: 'tr', title: 'Ensayo', max_points: 10, due_at: '2026-12-01T00:00:00Z', closed: false },
      { id: 'd2', item_id: 'tr', title: 'Mapa', max_points: 10, due_at: '2026-12-05T00:00:00Z', closed: false },
    ],
    detail_scores: [
      { detail_id: 'd1', student_id: 'a', points: 9, status: 'graded' },
      { detail_id: 'd2', student_id: 'a', points: 8, status: 'graded' },
    ],
    attendance: [
      { term: 1, student_id: 'a', held: 10, attended: 10 },
      { term: 1, student_id: 'b', held: 10, attended: 6 },
    ],
  }
  it('marca asistencia baja, trabajos sin entregar y nota baja', () => {
    const f = followUp(data, null, now)
    expect(f.evaluated).toBe(40)
    const [ana, beto] = f.rows
    expect(ana.level).toBe('ok')
    expect(beto.attendancePct).toBe(60)
    expect(beto.missing.map((m) => m.title)).toEqual(['Ensayo', 'Mapa'])
    expect(beto.alerts).toEqual(['attendance', 'missing', 'grade'])
    expect(beto.level).toBe('risk')
    // Beto: 0 de trabajos + 6 de asistencia = 6 de 40; le faltan 45 de 60 posibles
    expect(beto.needed).toMatchObject({ points: 45, remaining: 60, pct: 75, state: 'possible' })
  })
  it('respeta las reglas del docente', () => {
    const f = followUp(data, { attendance: 50, missing: 3, grade: 10 }, now)
    expect(f.rows[1].alerts).toEqual([])
    expect(f.rows[1].level).toBe('ok')
  })
})
