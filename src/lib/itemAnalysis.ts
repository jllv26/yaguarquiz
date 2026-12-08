/**
 * Análisis de preguntas de un examen (teoría clásica de los tests).
 *  · Dificultad p: proporción de acierto (0 a 1; con crédito parcial, el promedio del crédito).
 *  · Discriminación D: p del 27 % con mejor puntaje − p del 27 % con peor puntaje (Kelley).
 *  · Correlación punto-biserial r: entre acertar la pregunta y el puntaje en el resto del examen.
 *  · Confiabilidad del examen: alfa de Cronbach (= KR-20 si no hay crédito parcial).
 * Criterios de Ebel para D: ≥ 0,40 excelente · 0,30–0,39 buena · 0,20–0,29 revisar · < 0,20 reformular o descartar.
 * Si el examen sortea preguntas, cada pregunta se analiza solo con quienes la respondieron.
 */
export interface AnswerLike {
  participant_id: string
  question_id: string
  partial: number
}

export type Quality = 'excellent' | 'good' | 'review' | 'poor' | 'few'
export interface ItemStat {
  question_id: string
  n: number
  p: number
  d: number | null
  rpb: number | null
  level: 'very_hard' | 'hard' | 'ok' | 'easy' | 'very_easy'
  quality: Quality
}
export interface TestStat {
  students: number
  items: ItemStat[]
  alpha: number | null
  mean: number
  sd: number
}

export const LEVEL_LABEL: Record<ItemStat['level'], string> = {
  very_hard: 'Muy difícil',
  hard: 'Difícil',
  ok: 'Adecuada',
  easy: 'Fácil',
  very_easy: 'Muy fácil',
}
export const QUALITY_LABEL: Record<Quality, string> = {
  excellent: 'Excelente',
  good: 'Buena',
  review: 'Revisar',
  poor: 'Reformular o descartar',
  few: 'Pocas respuestas',
}

const r2 = (n: number) => Math.round(n * 100) / 100
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const sd = (xs: number[]) => {
  if (xs.length < 2) return 0
  const m = mean(xs)
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))
}

function levelOf(p: number): ItemStat['level'] {
  if (p < 0.2) return 'very_hard'
  if (p < 0.45) return 'hard'
  if (p <= 0.75) return 'ok'
  if (p <= 0.9) return 'easy'
  return 'very_easy'
}
function qualityOf(d: number | null): Quality {
  if (d === null) return 'few'
  if (d >= 0.4) return 'excellent'
  if (d >= 0.3) return 'good'
  if (d >= 0.2) return 'review'
  return 'poor'
}

export function analyzeItems(answers: AnswerLike[], minStudents = 6): TestStat {
  const byStudent = new Map<string, Map<string, number>>()
  for (const a of answers) {
    if (!byStudent.has(a.participant_id)) byStudent.set(a.participant_id, new Map())
    byStudent.get(a.participant_id)!.set(a.question_id, Math.max(0, Math.min(1, Number(a.partial) || 0)))
  }
  const students = [...byStudent.keys()]
  // puntaje relativo (proporción) para comparar estudiantes que respondieron distinto número de preguntas
  const total = new Map(students.map((s) => {
    const m = byStudent.get(s)!
    return [s, m.size ? [...m.values()].reduce((a, b) => a + b, 0) / m.size : 0]
  }))
  const questions = [...new Set(answers.map((a) => a.question_id))]

  const items: ItemStat[] = questions.map((q) => {
    const who = students.filter((s) => byStudent.get(s)!.has(q))
    const xs = who.map((s) => byStudent.get(s)!.get(q)!)
    const p = mean(xs)
    let d: number | null = null
    let rpb: number | null = null
    if (who.length >= minStudents) {
      const sorted = [...who].sort((a, b) => total.get(b)! - total.get(a)!)
      const k = Math.max(1, Math.round(sorted.length * 0.27))
      const hi = mean(sorted.slice(0, k).map((s) => byStudent.get(s)!.get(q)!))
      const lo = mean(sorted.slice(-k).map((s) => byStudent.get(s)!.get(q)!))
      d = r2(hi - lo)
      // puntaje del resto del examen (sin esta pregunta), para no inflar la correlación
      const rest = who.map((s) => {
        const m = byStudent.get(s)!
        const n = m.size - 1
        return n > 0 ? ([...m.values()].reduce((a, b) => a + b, 0) - m.get(q)!) / n : 0
      })
      const sx = sd(xs)
      const sy = sd(rest)
      if (sx > 0 && sy > 0) {
        const mx = mean(xs)
        const my = mean(rest)
        const cov = xs.reduce((a, x, i) => a + (x - mx) * (rest[i] - my), 0) / (xs.length - 1)
        rpb = r2(cov / (sx * sy))
      } else rpb = 0
    }
    return { question_id: q, n: who.length, p: r2(p), d, rpb, level: levelOf(p), quality: qualityOf(d) }
  })

  // alfa de Cronbach: solo con estudiantes que respondieron todas las preguntas (examen sin sorteo)
  const full = students.filter((s) => byStudent.get(s)!.size === questions.length)
  let alpha: number | null = null
  if (questions.length >= 3 && full.length >= minStudents) {
    const k = questions.length
    const itemVar = questions.reduce((a, q) => a + sd(full.map((s) => byStudent.get(s)!.get(q)!)) ** 2, 0)
    const totVar = sd(full.map((s) => [...byStudent.get(s)!.values()].reduce((a, b) => a + b, 0))) ** 2
    if (totVar > 0) alpha = r2((k / (k - 1)) * (1 - itemVar / totVar))
  }
  const scores = students.map((s) => total.get(s)! * 100)
  return { students: students.length, items, alpha, mean: r2(mean(scores)), sd: r2(sd(scores)) }
}

/** Lectura simple de la confiabilidad. */
export function alphaLabel(a: number | null) {
  if (a === null) return 'No se calcula (preguntas sorteadas o pocos estudiantes)'
  if (a >= 0.8) return 'Alta: el examen mide de forma consistente'
  if (a >= 0.7) return 'Aceptable'
  if (a >= 0.6) return 'Baja: revise las preguntas marcadas'
  return 'Muy baja: varias preguntas no miden lo mismo que el resto'
}
