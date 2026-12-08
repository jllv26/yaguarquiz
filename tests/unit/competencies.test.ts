import { describe, expect, it } from 'vitest'
import { computeCompetencies } from '../../src/lib/competencies'
import type { GbData } from '../../src/lib/gradebook'

describe('logro de competencias', () => {
  const data: GbData & { competencies: { id: string; code: string; description: string; links: { item_id: string | null; detail_id: string | null; session_id: string | null }[] }[] } = {
    subject: { id: 's', code: 'X', parallel: 'A', name: 'X', career: null, period: null },
    plan: { id: 'p', pass_mark: 51, max_score: 100, items: [{ id: 'tr', term: 1, category: 'Trabajos', weight: 40, source: 'manual' }, { id: 'ex', term: 1, category: 'Examen', weight: 60, source: 'manual' }] },
    students: [{ id: 'a', code: '1', name: 'Ana' }, { id: 'b', code: '2', name: 'Beto' }],
    sessions: [{ id: 'q1', mode: 'exam', title: 'Quiz', date: '2026-12-01', grading_item_id: 'ex', done: true }],
    grades: [{ session_id: 'q1', student_id: 'a', grade: 90 }],
    manual: [],
    details: [
      { id: 'd1', item_id: 'tr', title: 'Plan', max_points: 10, due_at: null, closed: false },
      { id: 'd2', item_id: 'tr', title: 'Video', max_points: 10, due_at: null, closed: false },
    ],
    detail_scores: [
      { detail_id: 'd1', student_id: 'a', points: 8, status: 'graded' },
      { detail_id: 'd2', student_id: 'a', points: 10, status: 'graded' },
      { detail_id: 'd1', student_id: 'b', points: 4, status: 'graded' },
    ],
    competencies: [
      { id: 'c1', code: 'C1', description: 'Planifica', links: [{ item_id: null, detail_id: 'd1', session_id: null }, { item_id: null, detail_id: 'd2', session_id: null }] },
      { id: 'c2', code: 'C2', description: 'Evalúa', links: [{ item_id: null, detail_id: null, session_id: 'q1' }] },
      { id: 'c3', code: 'C3', description: 'Sin evidencias', links: [] },
    ],
  }
  const r = computeCompetencies(data, new Date('2026-12-08T12:00:00Z'))
  it('promedia las evidencias de cada competencia', () => {
    expect(r.rows[0].cells.c1).toEqual({ value: 90, evidences: 2, level: 'achieved' })
    expect(r.rows[1].cells.c1).toMatchObject({ value: 40, level: 'initial' })
  })
  it('una actividad cerrada sin participar cuenta 0', () => {
    expect(r.rows[1].cells.c2).toMatchObject({ value: 0, level: 'initial' })
  })
  it('resume el curso por competencia', () => {
    expect(r.summary[0]).toMatchObject({ avg: 65, level: 'progress', achieved: 1, initial: 1 })
    expect(r.summary[2].level).toBe('none')
  })
})
