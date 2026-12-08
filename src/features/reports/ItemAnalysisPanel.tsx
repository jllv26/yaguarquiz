import { BarChart3, Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Skeleton } from '../../components/ui/Field'
import { useAnswers, type SessionReport } from '../../lib/api/reports'
import { cn } from '../../lib/cn'
import { alphaLabel, analyzeItems, LEVEL_LABEL, QUALITY_LABEL, type ItemStat } from '../../lib/itemAnalysis'

const n2 = (n: number | null) => (n === null ? '—' : n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const QCLS: Record<ItemStat['quality'], string> = {
  excellent: 'bg-[#1B7339]/12 text-[#1B7339] dark:text-emerald-300',
  good: 'bg-[#1F3864]/10 text-[#1F3864] dark:text-sky-300',
  review: 'bg-[#C9A23A]/20 text-[#7a5e12] dark:text-amber-200',
  poor: 'bg-[#8B1A1A]/10 text-[#8B1A1A] dark:text-red-300',
  few: 'bg-ink/8 text-ink-soft',
}

function advice(i: ItemStat) {
  if (i.quality === 'few') return 'Muy pocas respuestas para juzgarla.'
  if (i.d !== null && i.d < 0) return 'La aciertan más los que van mal que los que van bien: revise la clave o la redacción.'
  if (i.quality === 'poor' && i.level === 'very_easy') return 'Casi todos la aciertan: no distingue; úsela como repaso o hágala más exigente.'
  if (i.quality === 'poor' && (i.level === 'very_hard' || i.level === 'hard')) return 'Casi nadie la acierta y no distingue: revise si el tema se vio o si la pregunta es confusa.'
  if (i.quality === 'poor') return 'No distingue a quien sabe: reformúlela o revise los distractores.'
  if (i.quality === 'review') return 'Funciona, pero puede mejorar (distractores más creíbles).'
  return 'Buena pregunta: consérvela en el banco.'
}

/**
 * Análisis de las preguntas de un examen o actividad: dificultad, discriminación y confiabilidad.
 * Sirve para mejorar el banco de preguntas y como evidencia para investigación educativa.
 */
export function ItemAnalysisPanel({ rep }: { rep: SessionReport }) {
  const answers = useAnswers(rep.session.id)
  const [open, setOpen] = useState(false)
  const stats = useMemo(() => (answers.data ? analyzeItems(answers.data) : null), [answers.data])
  const prompt = (id: string) => rep.questions.find((q) => q.id === id)
  if (answers.isLoading) return <Skeleton className="h-28" />
  if (!stats || stats.students < 2) return null
  const items = [...stats.items].sort((a, b) => (prompt(a.question_id)?.index ?? 0) - (prompt(b.question_id)?.index ?? 0))
  const bad = items.filter((i) => i.quality === 'poor').length

  return (
    <section className="rounded-xl border border-line bg-surface-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <BarChart3 className="size-4 text-[#1F3864] dark:text-sky-300" /> Análisis de las preguntas
          </h3>
          <p className="mt-0.5 text-sm text-ink-soft">
            {stats.students} estudiantes · acierto promedio {n2(stats.mean)} % (desviación {n2(stats.sd)}) · confiabilidad (alfa) <b className="text-ink">{n2(stats.alpha)}</b>:{' '}
            {alphaLabel(stats.alpha)}
          </p>
          {bad > 0 && (
            <p className="mt-1 text-sm font-semibold text-[#8B1A1A] dark:text-red-300">
              {bad} {bad === 1 ? 'pregunta no distingue' : 'preguntas no distinguen'} a quien sabe de quien no: conviene revisarlas.
            </p>
          )}
        </div>
        <button onClick={() => setOpen((o) => !o)} className="rounded-md border border-line px-3 py-1.5 text-sm font-medium hover:bg-ink/5" aria-expanded={open}>
          {open ? 'Ocultar detalle' : 'Ver detalle por pregunta'}
        </button>
      </div>
      {open && (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr className="border-b border-line">
                  <th className="py-2 pr-2">N°</th>
                  <th className="py-2 pr-2">Pregunta</th>
                  <th className="py-2 pr-2 text-center" title="Proporción de acierto">Dificultad</th>
                  <th className="py-2 pr-2 text-center" title="27 % superior − 27 % inferior">Discriminación</th>
                  <th className="py-2 pr-2 text-center" title="Correlación con el resto del examen">r</th>
                  <th className="py-2 pr-2">Calidad</th>
                  <th className="py-2">Sugerencia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map((i) => {
                  const q = prompt(i.question_id)
                  return (
                    <tr key={i.question_id}>
                      <td className="py-2 pr-2 font-semibold">{q?.index ?? '—'}</td>
                      <td className="max-w-[260px] truncate py-2 pr-2" title={q?.prompt}>
                        {q?.prompt ?? '—'}
                      </td>
                      <td className="tabular py-2 pr-2 text-center">
                        {Math.round(i.p * 100)} %<span className="block text-[11px] text-ink-soft">{LEVEL_LABEL[i.level]}</span>
                      </td>
                      <td className={cn('tabular py-2 pr-2 text-center', i.d !== null && i.d < 0.2 && 'font-semibold text-[#8B1A1A] dark:text-red-300')}>{n2(i.d)}</td>
                      <td className="tabular py-2 pr-2 text-center">{n2(i.rpb)}</td>
                      <td className="py-2 pr-2">
                        <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold', QCLS[i.quality])}>{QUALITY_LABEL[i.quality]}</span>
                      </td>
                      <td className="py-2 text-xs text-ink-soft">{advice(i)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-xs text-ink-soft">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            Dificultad: proporción de acierto (ideal entre 45 % y 75 %). Discriminación (Ebel): ≥ 0,40 excelente, 0,30–0,39 buena, 0,20–0,29 revisar, menos de 0,20
            reformular. Con preguntas sorteadas, cada una se analiza con quienes la respondieron; se necesitan al menos 6.
          </p>
        </>
      )}
    </section>
  )
}
