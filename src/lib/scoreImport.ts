/**
 * Importar notas de un detalle desde Excel o CSV.
 * Busca una fila de encabezados con una columna de RU (RU, código, registro…) y otra de nota (nota, puntos, puntaje…).
 * Si no hay encabezados, toma la primera columna con RU conocidos y la última columna con números.
 */
export interface ScoreImport {
  rows: { student_id: string; points: number }[]
  /** RU que no están inscritos en el curso */
  unknown: string[]
  /** RU con una nota que no es número o está fuera de 0..máximo */
  invalid: { code: string; value: string }[]
  /** filas con RU conocido pero sin nota (se dejan como están) */
  empty: number
}

const norm = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
const RU_HEAD = /^(ru|r\.u\.?|codigo|cod\.?|codigo universitario|registro|registro universitario|matricula)$/
const SCORE_HEAD = /^(nota|notas|puntos|puntaje|calificacion|nota final|pts)$/
const cleanCode = (v: unknown) => String(v ?? '').trim().replace(/\.0+$/, '')

export function parseScoreMatrix(matrix: unknown[][], students: { id: string; code: string }[], max: number): ScoreImport {
  const byCode = new Map(students.map((s) => [s.code.trim().toUpperCase(), s.id]))
  let start = 0
  let ruCol = -1
  let scoreCol = -1
  for (let r = 0; r < Math.min(matrix.length, 15); r++) {
    const cells = (matrix[r] ?? []).map(norm)
    const ru = cells.findIndex((c) => RU_HEAD.test(c))
    const sc = cells.findIndex((c) => SCORE_HEAD.test(c))
    if (ru >= 0 && sc >= 0) {
      ruCol = ru
      scoreCol = sc
      start = r + 1
      break
    }
  }
  if (ruCol < 0) {
    // sin encabezados: la columna con más RU conocidos y la última columna numérica
    const width = Math.max(0, ...matrix.map((r) => r?.length ?? 0))
    let best = 0
    for (let c = 0; c < width; c++) {
      const hits = matrix.filter((r) => byCode.has(cleanCode(r?.[c]).toUpperCase())).length
      if (hits > best) {
        best = hits
        ruCol = c
      }
    }
    for (let c = width - 1; c >= 0 && ruCol >= 0; c--) {
      if (c === ruCol) continue
      if (matrix.some((r) => byCode.has(cleanCode(r?.[ruCol]).toUpperCase()) && Number.isFinite(Number(String(r?.[c] ?? '').replace(',', '.'))) && String(r?.[c] ?? '').trim() !== '')) {
        scoreCol = c
        break
      }
    }
  }
  const out: ScoreImport = { rows: [], unknown: [], invalid: [], empty: 0 }
  if (ruCol < 0 || scoreCol < 0) return out
  const seen = new Set<string>()
  for (const r of matrix.slice(start)) {
    const code = cleanCode(r?.[ruCol])
    if (!code) continue
    const id = byCode.get(code.toUpperCase())
    if (!id) {
      if (/\d/.test(code)) out.unknown.push(code)
      continue
    }
    const raw = String(r?.[scoreCol] ?? '').trim()
    if (raw === '') {
      out.empty++
      continue
    }
    const n = Number(raw.replace(',', '.'))
    if (!Number.isFinite(n) || n < 0 || n > max) {
      out.invalid.push({ code, value: raw })
      continue
    }
    if (seen.has(id)) continue
    seen.add(id)
    out.rows.push({ student_id: id, points: Math.round(n * 100) / 100 })
  }
  return out
}
