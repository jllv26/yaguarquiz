import { computeGradebook, type GbData, type GbRow } from './gradebook'

/**
 * Seguimiento temprano: a partir de la libreta, quién necesita atención y por qué.
 * Las reglas las define el docente por asignatura (0040); por defecto 75 % de asistencia,
 * 2 trabajos vencidos sin entregar y 51 sobre 100 con lo evaluado hasta hoy.
 */
export interface AlertRules {
  attendance: number
  missing: number
  grade: number
}
export const DEFAULT_RULES: AlertRules = { attendance: 75, missing: 2, grade: 51 }

export type Alert = 'attendance' | 'missing' | 'grade'
export const ALERT_LABEL: Record<Alert, string> = { attendance: 'Asistencia baja', missing: 'Trabajos sin entregar', grade: 'Nota baja' }

export interface Needed {
  /** puntos que le faltan para aprobar (0 si ya aprobó) */
  points: number
  /** puntos que todavía se pueden ganar */
  remaining: number
  /** promedio que necesita en lo que falta (0..100; más de 100 = ya no alcanza) */
  pct: number | null
  state: 'passed' | 'possible' | 'hard' | 'impossible' | 'closed'
}

export interface FollowRow {
  row: GbRow
  held: number
  attended: number
  attendancePct: number | null
  missing: { id: string; title: string }[]
  /** nota sobre 100 con lo evaluado hasta hoy (null si aún no hay nada evaluado) */
  current: number | null
  needed: Needed
  alerts: Alert[]
  level: 'ok' | 'watch' | 'risk'
}

const r1 = (n: number) => Math.round(n * 10) / 10

/** Cuánto le falta para aprobar, con los puntos que aún se pueden ganar. */
export function neededToPass(final: number, evaluated: number, maxScore: number, pass: number): Needed {
  const remaining = Math.max(0, r1(maxScore - evaluated))
  const points = Math.max(0, r1(pass - final))
  if (points <= 0) return { points: 0, remaining, pct: 0, state: 'passed' }
  if (remaining <= 0) return { points, remaining: 0, pct: null, state: 'closed' }
  const pct = r1((points / remaining) * 100)
  return { points, remaining, pct, state: pct > 100 ? 'impossible' : pct > 80 ? 'hard' : 'possible' }
}

export function followUp(data: GbData, rules: Partial<AlertRules> | null | undefined, now: Date = new Date()) {
  const R: AlertRules = { ...DEFAULT_RULES, ...(rules ?? {}) }
  const g = computeGradebook(data, now)
  const pass = Number(data.plan?.pass_mark ?? 51)
  const maxScore = Number(data.plan?.max_score ?? 100)
  // puntos ya evaluados: rubros (sin extras) con al menos una nota en el curso
  const evaluated = g.items
    .filter((it) => it.kind !== 'extra' && g.rows.some((r) => r.cells[it.id]?.contribution !== null && r.cells[it.id]?.contribution !== undefined))
    .reduce((a, it) => a + Number(it.weight), 0)
  const titleOf = new Map((data.details ?? []).map((d) => [d.id, d.title]))
  const sessOf = new Map(data.sessions.map((s) => [s.id, s]))

  const rows: FollowRow[] = g.rows.map((row) => {
    const att = (data.attendance ?? []).filter((a) => a.student_id === row.student.id)
    const held = att.reduce((a, x) => a + x.held, 0)
    const attended = att.reduce((a, x) => a + x.attended, 0)
    const attendancePct = held ? r1((attended / held) * 100) : null
    const missing: FollowRow['missing'] = []
    for (const c of Object.values(row.cells)) {
      for (const d of c.details) if (d.grade === 0 && d.points === null && d.status !== 'excused' && !d.submitted) missing.push({ id: d.detail_id, title: titleOf.get(d.detail_id) ?? 'Trabajo' })
      for (const p of c.parts) {
        const s = sessOf.get(p.session_id)
        if (s?.done && p.grade === null) missing.push({ id: s.id, title: s.title })
      }
    }
    // lo evaluado para este estudiante (lo entregado y aún sin calificar no cuenta como 0)
    const mine = g.items.filter((it) => it.kind !== 'extra' && row.cells[it.id]?.contribution !== null && row.cells[it.id]?.contribution !== undefined).reduce((a, it) => a + Number(it.weight), 0)
    const current = mine > 0 ? r1((row.final / mine) * 100) : null
    const alerts: Alert[] = []
    if (attendancePct !== null && attendancePct < R.attendance) alerts.push('attendance')
    if (missing.length >= R.missing) alerts.push('missing')
    if (current !== null && current < R.grade) alerts.push('grade')
    const needed = neededToPass(row.final, mine, maxScore, pass)
    const level: FollowRow['level'] = alerts.includes('grade') || alerts.length >= 2 || needed.state === 'impossible' ? 'risk' : alerts.length ? 'watch' : 'ok'
    return { row, held, attended, attendancePct, missing, current, needed, alerts, level }
  })
  return { rows, rules: R, evaluated, maxScore, pass }
}
