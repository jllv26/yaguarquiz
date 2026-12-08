import { computeGradebook, type GbData } from './gradebook'

/**
 * Logro de competencias: promedio (sobre 100) de las notas del estudiante en las evidencias
 * vinculadas a cada competencia (rubros completos, detalles o actividades de YaguarQuiz).
 * Niveles: Logrado ≥ 80 · En proceso desde la nota de aprobación · Inicial por debajo.
 */
export interface Competency {
  id: string
  code: string
  description: string
  links: { item_id: string | null; detail_id: string | null; session_id: string | null }[]
}
export type CompLevel = 'achieved' | 'progress' | 'initial' | 'none'
export const COMP_LABEL: Record<CompLevel, string> = { achieved: 'Logrado', progress: 'En proceso', initial: 'Inicial', none: 'Sin evidencia' }

export interface CompCell {
  value: number | null
  evidences: number
  level: CompLevel
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function computeCompetencies(data: GbData, now: Date = new Date()) {
  const comps = data.competencies ?? []
  const g = computeGradebook(data, now)
  const pass = Number(data.plan?.pass_mark ?? 51)
  const sessDone = new Map(data.sessions.map((s) => [s.id, s.done]))
  const level = (v: number | null): CompLevel => (v === null ? 'none' : v >= 80 ? 'achieved' : v >= pass ? 'progress' : 'initial')

  const rows = g.rows.map((row) => {
    const cells: Record<string, CompCell> = {}
    for (const c of comps) {
      const vals: number[] = []
      for (const l of c.links) {
        if (l.item_id) {
          const s = row.cells[l.item_id]?.score
          if (s !== null && s !== undefined) vals.push(s)
        } else if (l.detail_id) {
          for (const cell of Object.values(row.cells)) {
            const d = cell.details.find((x) => x.detail_id === l.detail_id)
            if (d && d.grade !== null) vals.push(d.grade)
          }
        } else if (l.session_id) {
          for (const cell of Object.values(row.cells)) {
            const p = cell.parts.find((x) => x.session_id === l.session_id)
            if (p) {
              if (p.grade !== null) vals.push(p.grade)
              else if (sessDone.get(l.session_id)) vals.push(0)
            }
          }
        }
      }
      const value = vals.length ? r1(vals.reduce((a, b) => a + b, 0) / vals.length) : null
      cells[c.id] = { value, evidences: vals.length, level: level(value) }
    }
    return { student: row.student, cells }
  })
  const summary = comps.map((c) => {
    const vals = rows.map((r) => r.cells[c.id].value).filter((v): v is number => v !== null)
    const avg = vals.length ? r1(vals.reduce((a, b) => a + b, 0) / vals.length) : null
    const count = (l: CompLevel) => rows.filter((r) => r.cells[c.id].level === l).length
    return { competency: c, avg, level: level(avg), achieved: count('achieved'), progress: count('progress'), initial: count('initial') }
  })
  return { rows, summary, pass }
}
