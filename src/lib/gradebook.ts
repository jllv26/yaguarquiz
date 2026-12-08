/**
 * Conversor de notas (libreta): convierte las notas sobre 100 de cada actividad en el aporte de su categoría
 * del plan de calificación y suma la nota final.
 *   aporte = (promedio de las actividades de la categoría / 100) × peso de la categoría
 * Reglas:
 *   - Varias actividades en la misma categoría se promedian.
 *   - Si una actividad ya cerró y el estudiante no participó, cuenta 0 en ese promedio.
 *   - Las categorías manuales (asistencia, exposiciones, proyecto…) usan la nota que escribe el docente.
 *   - Una categoría sin actividades ni nota todavía queda "pendiente" (no suma).
 *   - Detalles (Yaguar UAP): cada detalle se califica en puntos (0..máximo) y cuenta como una actividad más
 *     (puntos ÷ máximo × 100). «No presentó» = 0; «Justificado» no cuenta; sin nota y ya cerrado/vencido = 0.
 *   - Rubros «extra»: suman al parcial, pero no entran en el máximo del parcial; la nota final nunca pasa del máximo (100).
 */
export interface GbItem {
  id: string
  term: number
  category: string
  weight: number
  source: 'yaguarquiz' | 'manual'
  /** activity (por defecto) · attendance · extra */
  kind?: 'activity' | 'attendance' | 'extra'
}
export interface GbDetail {
  id: string
  item_id: string
  title: string
  max_points: number
  due_at: string | null
  closed: boolean
  allow_submission?: boolean
  description?: string | null
  sort_order?: number
  /** 0038: notas visibles para los estudiantes */
  published?: boolean
  /** 0038: qué pasa con una entrega fuera de plazo */
  late_policy?: 'accept' | 'penalty' | 'reject'
  /** 0038: % que se descuenta por cada día de atraso (política «penalty») */
  late_penalty?: number
  rubric_id?: string | null
}
export interface GbDetailScore {
  detail_id: string
  student_id: string
  points: number | null
  status: 'graded' | 'missing' | 'excused'
  feedback?: string | null
}
export interface GbTerm {
  term: number
  name: string | null
  starts_on: string | null
  ends_on: string | null
}
export interface GbData {
  subject: { id: string; code: string; parallel: string; name: string; career: string | null; period: string | null }
  plan: { id: string; pass_mark: number; max_score: number; items: GbItem[] } | null
  students: { id: string; code: string; name: string }[]
  sessions: { id: string; mode: string; title: string; date: string; grading_item_id: string | null; done: boolean }[]
  grades: { session_id: string; student_id: string; grade: number | null }[]
  manual: { item_id: string; student_id: string; score: number }[]
  /** Yaguar UAP (0035): tipo de cada rubro, parciales, detalles y sus notas */
  item_meta?: { id: string; kind: GbItem['kind']; description?: string | null }[]
  terms?: GbTerm[]
  details?: GbDetail[]
  detail_scores?: GbDetailScore[]
  /** asistencia por parcial (0036): clases tomadas y asistidas (presente, atraso o licencia) */
  attendance?: { term: number; student_id: string; held: number; attended: number }[]
  /** entregas desde Mi aula (0038): solo la fecha, para el atraso */
  submissions?: { detail_id: string; student_id: string; submitted_at: string }[]
  /** reglas de alerta del seguimiento (0040) */
  alert_rules?: { attendance: number; missing: number; grade: number } | null
  /** competencias y sus evidencias (0041) */
  competencies?: { id: string; code: string; description: string; links: { item_id: string | null; detail_id: string | null; session_id: string | null }[] }[]
}

const DAY = 86_400_000
/** Días de atraso de una entrega (0 si llegó a tiempo); cada día empezado cuenta. */
export function lateDays(dueAt: string | null | undefined, submittedAt: string | null | undefined) {
  if (!dueAt || !submittedAt) return 0
  const diff = new Date(submittedAt).getTime() - new Date(dueAt).getTime()
  return diff > 0 ? Math.ceil(diff / DAY) : 0
}
/** Factor que queda tras el descuento por atraso (1 = sin descuento). */
export function lateFactor(x: Pick<GbDetail, 'late_policy' | 'late_penalty' | 'due_at'>, submittedAt: string | null | undefined) {
  if (x.late_policy !== 'penalty' || !x.late_penalty) return 1
  return Math.max(0, 1 - (Number(x.late_penalty) * lateDays(x.due_at, submittedAt)) / 100)
}
export interface GbCell {
  /** promedio sobre 100 (null = pendiente) */
  score: number | null
  /** aporte a la nota final (0..peso) */
  contribution: number | null
  /** nota de cada actividad (solo categorías de YaguarQuiz) */
  parts: { session_id: string; grade: number | null }[]
  /** asistencia del parcial (solo rubros de asistencia) */
  attendance?: { held: number; attended: number; grade: number } | null
  /** nota de cada detalle sobre 100 (null = todavía sin nota) */
  details: { detail_id: string; grade: number | null; points: number | null; status: GbDetailScore['status'] | null; submitted?: boolean; lateDays?: number }[]
}
export interface GbRow {
  student: GbData['students'][number]
  cells: Record<string, GbCell>
  termTotals: Record<number, number>
  final: number
  /** suma antes del tope (con puntos extra puede pasar del máximo) */
  raw: number
  /** nota final redondeada al entero (como en la libreta oficial) */
  finalRounded: number
  pending: number
  passed: boolean
}

const r2 = (n: number) => Math.round(n * 100) / 100
/** redondeo de totales sobre el valor exacto guardado (como el sistema de calificaciones anterior: 62,9349… → 62,93) */
const t2 = (n: number) => Number(n.toFixed(2))

export function computeGradebook(d: GbData, now: Date = new Date()): { rows: GbRow[]; items: GbItem[]; terms: number[]; maxByTerm: Record<number, number> } {
  const kindOf = new Map((d.item_meta ?? []).map((m) => [m.id, m.kind]))
  const items = [...(d.plan?.items ?? [])]
    .map((i) => ({ ...i, kind: i.kind ?? kindOf.get(i.id) ?? 'activity' }))
    .sort((a, b) => a.term - b.term)
  const terms = [...new Set(items.map((i) => i.term))].sort((a, b) => a - b)
  const maxByTerm: Record<number, number> = {}
  for (const t of terms) maxByTerm[t] = 0
  for (const i of items) if (i.kind !== 'extra') maxByTerm[i.term] = r2((maxByTerm[i.term] ?? 0) + Number(i.weight))
  const pass = Number(d.plan?.pass_mark ?? 51)
  const maxScore = Number(d.plan?.max_score ?? 100)
  const gradeOf = new Map(d.grades.map((g) => [`${g.session_id}|${g.student_id}`, g.grade === null ? null : Number(g.grade)]))
  const manualOf = new Map(d.manual.map((m) => [`${m.item_id}|${m.student_id}`, Number(m.score)]))
  const details = d.details ?? []
  const dScore = new Map((d.detail_scores ?? []).map((x) => [`${x.detail_id}|${x.student_id}`, x]))
  const attOf = new Map((d.attendance ?? []).map((a) => [`${a.term}|${a.student_id}`, a]))
  const subOf = new Map((d.submissions ?? []).map((x) => [`${x.detail_id}|${x.student_id}`, x.submitted_at]))
  const detailDone = (x: GbDetail) => x.closed || (!!x.due_at && new Date(x.due_at) <= now)

  const rows = d.students.map((student) => {
    const cells: Record<string, GbCell> = {}
    const termTotals: Record<number, number> = {}
    const rawTerm: Record<number, number> = {}
    let pending = 0
    for (const it of items) {
      const counted: number[] = []
      const linked = d.sessions.filter((s) => s.grading_item_id === it.id)
      const parts: GbCell['parts'] = linked.map((s) => ({ session_id: s.id, grade: gradeOf.get(`${s.id}|${student.id}`) ?? null }))
      // cuentan las actividades cerradas (ausente = 0) y las abiertas donde ya tiene nota
      for (const s of linked) {
        const g = gradeOf.get(`${s.id}|${student.id}`)
        if (g !== undefined && g !== null) counted.push(g)
        else if (s.done) counted.push(0)
      }
      const dets: GbCell['details'] = []
      for (const x of details.filter((x) => x.item_id === it.id)) {
        const sc = dScore.get(`${x.id}|${student.id}`)
        const max = Number(x.max_points) || 1
        let grade: number | null = null
        if (sc?.status === 'excused') grade = null
        else if (sc?.status === 'missing') grade = 0
        else if (sc && sc.points !== null && sc.points !== undefined) grade = (Number(sc.points) / max) * 100 * lateFactor(x, subOf.get(`${x.id}|${student.id}`))
        // vencido sin nota: 0, salvo que haya entregado y falte calificar (queda pendiente)
        else if (detailDone(x) && !subOf.has(`${x.id}|${student.id}`)) grade = 0
        const sub = subOf.get(`${x.id}|${student.id}`)
        dets.push({ detail_id: x.id, grade: grade === null ? null : r2(grade), points: sc?.points ?? null, status: sc?.status ?? null, submitted: !!sub, lateDays: lateDays(x.due_at, sub) })
        if (grade !== null) counted.push(grade)
      }
      const manual = manualOf.get(`${it.id}|${student.id}`)
      if (manual !== undefined) counted.push(manual)
      let attendance: GbCell['attendance'] = null
      if (it.kind === 'attendance') {
        const a = attOf.get(`${it.term}|${student.id}`)
        if (a && a.held > 0) {
          attendance = { held: a.held, attended: a.attended, grade: r2((a.attended / a.held) * 100) }
          counted.push((a.attended / a.held) * 100)
        }
      }
      // se suma sin redondear y se redondea solo al mostrar (igual que el sistema de calificaciones anterior)
      const rawScore = counted.length ? counted.reduce((a, b) => a + b, 0) / counted.length : null
      const score = rawScore === null ? null : r2(rawScore)
      const rawContribution = rawScore === null ? null : (rawScore / 100) * Number(it.weight)
      const contribution = rawContribution === null ? null : r2(rawContribution)
      if (contribution === null && it.kind !== 'extra') pending++
      rawTerm[it.term] = (rawTerm[it.term] ?? 0) + (rawContribution ?? 0)
      termTotals[it.term] = t2(rawTerm[it.term])
      cells[it.id] = { score, contribution, parts, details: dets, attendance }
    }
    const raw = t2(Object.values(rawTerm).reduce((a, b) => a + b, 0))
    const final = Math.min(raw, maxScore)
    const finalRounded = Math.round(final + 1e-9)
    return { student, cells, termTotals, final, raw, finalRounded, pending, passed: finalRounded >= pass }
  })
  return { rows, items, terms, maxByTerm }
}
