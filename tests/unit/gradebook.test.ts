import { describe, expect, it } from 'vitest'
import { computeGradebook, lateDays, lateFactor, type GbData } from '../../src/lib/gradebook'

const base: GbData = {
  subject: { id: 's', code: 'TSOS 023', parallel: 'A', name: 'TIC', career: null, period: 'II/2026' },
  plan: {
    id: 'p',
    pass_mark: 51,
    max_score: 100,
    items: [
      { id: 'ex1', term: 1, category: 'Examen', weight: 20, source: 'yaguarquiz' },
      { id: 'pr1', term: 1, category: 'Prácticas', weight: 10, source: 'yaguarquiz' },
      { id: 'ex2', term: 2, category: 'Examen', weight: 30, source: 'yaguarquiz' },
      { id: 'as3', term: 3, category: 'Asistencia', weight: 10, source: 'manual' },
      { id: 'pf3', term: 3, category: 'Proyecto final', weight: 30, source: 'manual' },
    ],
  },
  students: [
    { id: 'ana', code: '1', name: 'Ana' },
    { id: 'luis', code: '2', name: 'Luis' },
  ],
  sessions: [
    { id: 'q1', mode: 'exam', title: 'Examen 1', date: '2026-09-01', grading_item_id: 'ex1', done: true },
    { id: 'p1', mode: 'live', title: 'Práctica 1', date: '2026-09-02', grading_item_id: 'pr1', done: true },
    { id: 'p2', mode: 'homework', title: 'Práctica 2', date: '2026-09-09', grading_item_id: 'pr1', done: true },
    { id: 'q2', mode: 'exam', title: 'Examen 2', date: '2026-10-01', grading_item_id: 'ex2', done: false },
    { id: 'x', mode: 'live', title: 'Repaso sin nota', date: '2026-10-02', grading_item_id: null, done: true },
  ],
  grades: [
    { session_id: 'q1', student_id: 'ana', grade: 80 },
    { session_id: 'p1', student_id: 'ana', grade: 100 },
    { session_id: 'p2', student_id: 'ana', grade: 60 },
    { session_id: 'q2', student_id: 'ana', grade: 90 },
    { session_id: 'x', student_id: 'ana', grade: 10 },
    { session_id: 'q1', student_id: 'luis', grade: 50 },
    { session_id: 'p1', student_id: 'luis', grade: 70 },
  ],
  manual: [
    { item_id: 'as3', student_id: 'ana', score: 100 },
    { item_id: 'pf3', student_id: 'ana', score: 85 },
  ],
}

describe('conversor de notas', () => {
  const { rows, maxByTerm, terms } = computeGradebook(base)
  const ana = rows.find((r) => r.student.id === 'ana')!
  const luis = rows.find((r) => r.student.id === 'luis')!

  it('aporte = (nota / 100) × peso', () => {
    expect(ana.cells.ex1.contribution).toBe(16) // 80 % de 20
    expect(ana.cells.ex2.contribution).toBe(27) // 90 % de 30 (aunque el examen siga abierto, ya tiene nota)
  })
  it('varias actividades de una categoría se promedian', () => {
    expect(ana.cells.pr1.score).toBe(80) // (100 + 60) / 2
    expect(ana.cells.pr1.contribution).toBe(8)
  })
  it('ausente en una actividad cerrada cuenta 0; en una abierta queda pendiente', () => {
    expect(luis.cells.pr1.score).toBe(35) // (70 + 0) / 2
    expect(luis.cells.ex2.score).toBeNull()
    expect(luis.cells.ex2.contribution).toBeNull()
  })
  it('las actividades sin categoría no influyen', () => {
    expect(ana.final).toBe(16 + 8 + 27 + 10 + 25.5)
  })
  it('notas manuales y pendientes', () => {
    expect(ana.cells.pf3.contribution).toBe(25.5)
    expect(ana.pending).toBe(0)
    expect(luis.pending).toBe(3) // examen 2 abierto + asistencia + proyecto
  })
  it('totales por parcial, nota final redondeada y aprobación con 51', () => {
    expect(terms).toEqual([1, 2, 3])
    expect(maxByTerm).toEqual({ 1: 30, 2: 30, 3: 40 })
    expect(ana.termTotals).toEqual({ 1: 24, 2: 27, 3: 35.5 })
    expect(ana.finalRounded).toBe(87)
    expect(ana.passed).toBe(true)
    expect(luis.final).toBe(13.5) // 50 % de 20 = 10 + 35 % de 10 = 3,5
    expect(luis.passed).toBe(false)
  })
  it('50,5 se redondea a 51 (aprueba)', () => {
    const d: GbData = {
      ...base,
      plan: { ...base.plan!, items: [{ id: 'm', term: 1, category: 'Todo', weight: 100, source: 'manual' }] },
      manual: [{ item_id: 'm', student_id: 'ana', score: 50.5 }],
    }
    const r = computeGradebook(d).rows.find((x) => x.student.id === 'ana')!
    expect(r.finalRounded).toBe(51)
    expect(r.passed).toBe(true)
  })
  it('sin plan no rompe', () => {
    const r = computeGradebook({ ...base, plan: null })
    expect(r.rows[0].final).toBe(0)
    expect(r.items).toEqual([])
  })
})

describe('Yaguar UAP: detalles, extras y tope', () => {
  const d: GbData = {
    subject: { id: 's', code: 'ICOM-261', parallel: 'A', name: 'Marketing', career: null, period: 'II/2026' },
    plan: {
      id: 'p',
      pass_mark: 51,
      max_score: 100,
      items: [
        { id: 'pr', term: 1, category: 'Prácticas', weight: 60, source: 'manual' },
        { id: 'ex', term: 1, category: 'Examen', weight: 40, source: 'yaguarquiz' },
        { id: 'bo', term: 1, category: 'Puntos extra', weight: 5, source: 'manual' },
      ],
    },
    item_meta: [{ id: 'bo', kind: 'extra' }],
    students: [
      { id: 'ana', code: '1', name: 'Ana' },
      { id: 'luis', code: '2', name: 'Luis' },
    ],
    sessions: [{ id: 'q', mode: 'exam', title: 'Examen', date: '2026-09-01', grading_item_id: 'ex', done: true }],
    grades: [
      { session_id: 'q', student_id: 'ana', grade: 100 },
      { session_id: 'q', student_id: 'luis', grade: 50 },
    ],
    manual: [{ item_id: 'bo', student_id: 'ana', score: 100 }],
    details: [
      { id: 'd1', item_id: 'pr', title: 'Prác. 1', max_points: 5, due_at: '2026-09-01T23:59:00Z', closed: true },
      { id: 'd2', item_id: 'pr', title: 'Prác. 2', max_points: 5, due_at: '2026-09-08T23:59:00Z', closed: false },
      { id: 'd3', item_id: 'pr', title: 'Prác. 3', max_points: 5, due_at: null, closed: false },
    ],
    detail_scores: [
      { detail_id: 'd1', student_id: 'ana', points: 5, status: 'graded' },
      { detail_id: 'd2', student_id: 'ana', points: 4.5, status: 'graded' },
      { detail_id: 'd1', student_id: 'luis', points: null, status: 'excused' },
      { detail_id: 'd2', student_id: 'luis', points: 0, status: 'missing' },
    ],
  }
  const now = new Date('2026-09-20T00:00:00Z')
  const { rows, maxByTerm } = computeGradebook(d, now)
  const ana = rows.find((r) => r.student.id === 'ana')!
  const luis = rows.find((r) => r.student.id === 'luis')!

  it('los extras no entran en el máximo del parcial', () => {
    expect(maxByTerm[1]).toBe(100)
  })
  it('los detalles cuentan en puntos ÷ máximo; uno abierto y sin nota no cuenta', () => {
    // Ana: d1 100, d2 90, d3 sin fecha ni nota → pendiente → promedio 95 → 57 pts
    expect(ana.cells.pr.score).toBe(95)
    expect(ana.cells.pr.contribution).toBe(57)
  })
  it('justificado no cuenta y «No presentó» vale 0', () => {
    // Luis: d1 justificado (fuera), d2 no presentó (0), d3 pendiente → 0
    expect(luis.cells.pr.score).toBe(0)
  })
  it('la nota final no pasa de 100 aunque haya puntos extra', () => {
    // 57 + 40 + 5 extra = 102
    expect(ana.raw).toBe(102)
    expect(ana.final).toBe(100)
    expect(ana.finalRounded).toBe(100)
  })
  it('un rubro extra sin nota no deja la libreta como pendiente', () => {
    expect(luis.pending).toBe(0)
  })
})

describe('entregas con atraso (0038)', () => {
  const base0 = {
    subject: { id: 's', code: 'X', parallel: 'A', name: 'X', career: null, period: null },
    plan: { id: 'p', pass_mark: 51, max_score: 100, items: [{ id: 'i', term: 1, category: 'Trabajos', weight: 100, source: 'manual' as const }] },
    students: [{ id: 'a', code: '1', name: 'A' }, { id: 'b', code: '2', name: 'B' }],
    sessions: [],
    grades: [],
    manual: [],
  }
  const due = '2026-12-01T23:59:00Z'
  it('descuenta el % por cada día de atraso y deja pendiente lo entregado sin calificar', () => {
    const { rows } = computeGradebook(
      {
        ...base0,
        details: [{ id: 'd', item_id: 'i', title: 'Infografía', max_points: 10, due_at: due, closed: false, late_policy: 'penalty', late_penalty: 10 }],
        detail_scores: [{ detail_id: 'd', student_id: 'a', points: 10, status: 'graded' }],
        submissions: [
          { detail_id: 'd', student_id: 'a', submitted_at: '2026-12-03T10:00:00Z' },
          { detail_id: 'd', student_id: 'b', submitted_at: '2026-12-02T10:00:00Z' },
        ],
      },
      new Date('2026-12-08T12:00:00Z'),
    )
    // 2 días de atraso × 10 % = 20 % de descuento
    expect(rows[0].final).toBe(80)
    expect(rows[0].cells.i.details[0].lateDays).toBe(2)
    // entregó pero aún no tiene nota: no cuenta como 0
    expect(rows[1].cells.i.contribution).toBeNull()
  })
  it('sin política de descuento la nota queda igual', () => {
    expect(lateFactor({ late_policy: 'accept', late_penalty: 10, due_at: due }, '2026-12-05T00:00:00Z')).toBe(1)
    expect(lateFactor({ late_policy: 'penalty', late_penalty: 30, due_at: due }, '2026-12-10T00:00:00Z')).toBe(0)
    expect(lateDays(due, '2026-12-01T20:00:00Z')).toBe(0)
  })
})
