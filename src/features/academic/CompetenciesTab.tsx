import { Download, Link2, Pencil, Plus, Target, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { useConfirm } from '../../components/ui/Confirm'
import { EmptyState, Skeleton, Textarea } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { useCompetencyMutations } from '../../lib/api/pedagogy'
import { useGradebook } from '../../lib/api/reports'
import { TERM_NAME, useStructure } from '../../lib/api/structure'
import { cn } from '../../lib/cn'
import { COMP_LABEL, computeCompetencies, type CompLevel, type Competency } from '../../lib/competencies'
import { buildWorkbook, downloadBlob, headerCell, titleCell } from '../../lib/excel'

const fmt = (n: number | null) => (n === null ? '—' : n.toLocaleString('es-BO', { maximumFractionDigits: 1 }))
export const LEVEL_CLS: Record<CompLevel, string> = {
  achieved: 'bg-[#1B7339]/12 text-[#1B7339] dark:text-emerald-300',
  progress: 'bg-[#C9A23A]/20 text-[#7a5e12] dark:text-amber-200',
  initial: 'bg-[#8B1A1A]/10 text-[#8B1A1A] dark:text-red-300',
  none: 'bg-ink/6 text-ink-soft',
}

/**
 * Competencias (resultados de aprendizaje): se definen, se vinculan a sus evidencias y se ve el logro
 * de cada estudiante y del curso. Útil para el enfoque por competencias y para la investigación.
 */
export function CompetenciesTab({ subjectId, label }: { subjectId: string; label: string }) {
  const gb = useGradebook(subjectId)
  const m = useCompetencyMutations(subjectId)
  const confirm = useConfirm()
  const toast = useToast()
  const [edit, setEdit] = useState<Competency | 'new' | null>(null)
  const [links, setLinks] = useState<Competency | null>(null)
  const comps = gb.data?.competencies ?? []
  const res = useMemo(() => (gb.data?.plan ? computeCompetencies(gb.data) : null), [gb.data])

  async function remove(c: Competency) {
    if (!(await confirm({ title: `¿Eliminar ${c.code}?`, message: 'Se quitan también sus vínculos con las evidencias. Las notas no cambian.', confirmText: 'Eliminar', danger: true }))) return
    try {
      await m.remove.mutateAsync(c.id)
    } catch (e) {
      toast.error('No se pudo eliminar', (e as Error).message)
    }
  }

  async function exportExcel() {
    if (!res) return
    const head = ['RU', 'Estudiante', ...comps.map((c) => c.code)].map(headerCell)
    const body = res.rows.map((r) => [r.student.code, r.student.name, ...comps.map((c) => (r.cells[c.id].value === null ? '' : `${fmt(r.cells[c.id].value)} · ${COMP_LABEL[r.cells[c.id].level]}`))])
    const legend = comps.map((c) => [c.code, c.description])
    const blob = await buildWorkbook([
      { sheet: 'Logro', data: [[titleCell(`Logro de competencias · ${label}`)], head, ...body], columns: [{ width: 12 }, { width: 36 }, ...comps.map(() => ({ width: 18 }))] },
      { sheet: 'Competencias', data: [['Código', 'Descripción'].map(headerCell), ...legend], columns: [{ width: 10 }, { width: 80 }] },
    ])
    downloadBlob(blob, `Competencias ${label}.xlsx`)
  }

  if (gb.isLoading) return <Skeleton className="h-64" />
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-soft">
          Defina las competencias o resultados de aprendizaje y vincule cada una con sus evidencias (rubros, detalles o actividades de YaguarQuiz). El logro es el
          promedio de esas notas: <b className="text-ink">Logrado</b> desde 80, <b className="text-ink">En proceso</b> desde {res?.pass ?? 51} e{' '}
          <b className="text-ink">Inicial</b> por debajo.
        </p>
        <div className="flex gap-2">
          {comps.length > 0 && (
            <Button variant="secondary" onClick={() => void exportExcel()}>
              <Download className="size-4" /> Excel
            </Button>
          )}
          <Button onClick={() => setEdit('new')}>
            <Plus className="size-4" /> Nueva competencia
          </Button>
        </div>
      </div>

      {!comps.length ? (
        <EmptyState icon={<Target className="size-6" />} title="Sin competencias todavía" text="Ejemplo: «C1 · Diseña un plan de marketing digital para un emprendimiento local»." />
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            {res?.summary.map((s) => (
              <section key={s.competency.id} className="rounded-xl border border-line bg-surface-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1F3864] dark:text-sky-300">{s.competency.code}</p>
                    <p className="text-sm font-medium">{s.competency.description}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button onClick={() => setLinks(s.competency)} className="rounded-md p-2 text-ink-soft hover:bg-ink/5" title="Evidencias" aria-label={`Evidencias de ${s.competency.code}`}>
                      <Link2 className="size-4" />
                    </button>
                    <button onClick={() => setEdit(s.competency)} className="rounded-md p-2 text-ink-soft hover:bg-ink/5" aria-label={`Editar ${s.competency.code}`}>
                      <Pencil className="size-4" />
                    </button>
                    <button onClick={() => void remove(s.competency)} className="rounded-md p-2 text-ink-soft hover:bg-ink/5 hover:text-[#8B1A1A]" aria-label={`Eliminar ${s.competency.code}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-xs text-ink-soft">
                  {s.competency.links.length} {s.competency.links.length === 1 ? 'evidencia' : 'evidencias'} · promedio del curso <b className="text-ink">{fmt(s.avg)}</b>
                </p>
                {s.competency.links.length ? (
                  <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-ink/8" aria-label="Distribución de niveles">
                    {(['achieved', 'progress', 'initial'] as const).map((l) => {
                      const n = s[l]
                      const tot = s.achieved + s.progress + s.initial || 1
                      return <div key={l} className={cn(l === 'achieved' ? 'bg-[#1B7339]' : l === 'progress' ? 'bg-[#C9A23A]' : 'bg-[#8B1A1A]')} style={{ width: `${(n / tot) * 100}%` }} title={`${COMP_LABEL[l]}: ${n}`} />
                    })}
                  </div>
                ) : (
                  <button onClick={() => setLinks(s.competency)} className="mt-2 text-xs font-semibold text-[#1F3864] underline dark:text-sky-300">
                    Vincular evidencias
                  </button>
                )}
                {s.competency.links.length > 0 && (
                  <p className="mt-1 text-[11px] text-ink-soft">
                    Logrado {s.achieved} · En proceso {s.progress} · Inicial {s.initial}
                  </p>
                )}
              </section>
            ))}
          </div>

          <div className="overflow-x-auto rounded-xl border border-line bg-surface-2">
            <table className="w-full text-sm">
              <thead className="bg-ink/[0.03] text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr>
                  <th className="px-3 py-2.5">Estudiante</th>
                  {comps.map((c) => (
                    <th key={c.id} className="px-3 py-2.5 text-center" title={c.description}>
                      {c.code}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {res?.rows.map((r) => (
                  <tr key={r.student.id}>
                    <td className="px-3 py-2">{r.student.name}</td>
                    {comps.map((c) => {
                      const x = r.cells[c.id]
                      return (
                        <td key={c.id} className="px-3 py-2 text-center">
                          <span className={cn('tabular inline-block min-w-16 rounded-full px-2 py-0.5 text-xs font-semibold', LEVEL_CLS[x.level])} title={`${COMP_LABEL[x.level]} · ${x.evidences} evidencias`}>
                            {fmt(x.value)}
                          </span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {edit && <CompModal subjectId={subjectId} c={edit === 'new' ? undefined : edit} next={comps.length + 1} onClose={() => setEdit(null)} />}
      {links && <LinksModal subjectId={subjectId} c={comps.find((x) => x.id === links.id) ?? links} sessions={gb.data?.sessions ?? []} onClose={() => setLinks(null)} />}
    </div>
  )
}

function CompModal({ subjectId, c, next, onClose }: { subjectId: string; c?: Competency; next: number; onClose: () => void }) {
  const m = useCompetencyMutations(subjectId)
  const toast = useToast()
  const [code, setCode] = useState(c?.code ?? `C${next}`)
  const [desc, setDesc] = useState(c?.description ?? '')
  async function save() {
    if (!code.trim() || !desc.trim()) return toast.error('Escriba el código y la descripción')
    try {
      await m.save.mutateAsync({ id: c?.id, code, description: desc, ...(c ? {} : { sort_order: next }) })
      onClose()
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={c ? 'Editar competencia' : 'Nueva competencia'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={m.save.isPending}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Código" value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} />
        <Textarea label="Descripción (verbo + objeto + condición)" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={600} rows={3} placeholder="Diseña un plan de marketing digital para un emprendimiento de Pando, usando métricas de redes sociales." />
      </div>
    </Modal>
  )
}

function LinksModal({ subjectId, c, sessions, onClose }: { subjectId: string; c: Competency; sessions: { id: string; title: string; grading_item_id: string | null }[]; onClose: () => void }) {
  const st = useStructure(subjectId)
  const m = useCompetencyMutations(subjectId)
  const toast = useToast()
  const has = (k: 'item_id' | 'detail_id' | 'session_id', id: string) => c.links.some((l) => l[k] === id)
  const toggle = (k: 'item_id' | 'detail_id' | 'session_id', id: string) =>
    m.link.mutate({ competency: c.id, target: { [k]: id }, on: !has(k, id) }, { onError: (e) => toast.error('No se pudo cambiar', (e as Error).message) })
  const terms = [...new Set((st.data?.items ?? []).map((i) => i.term))]
  return (
    <Modal open onClose={onClose} size="lg" title={`Evidencias de ${c.code}`} subtitle={c.description} footer={<Button onClick={onClose}>Listo</Button>}>
      {st.isLoading ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-xs text-ink-soft">Marque un rubro completo o solo algunos de sus detalles o actividades. Los cambios se guardan al marcar.</p>
          {terms.map((t) => (
            <section key={t}>
              <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-soft">{TERM_NAME(t)}</h4>
              <ul className="flex flex-col gap-1">
                {(st.data?.items ?? [])
                  .filter((i) => i.term === t)
                  .map((it) => (
                    <li key={it.id} className="rounded-lg border border-line p-2">
                      <label className="flex items-center gap-2 text-sm font-semibold">
                        <input type="checkbox" checked={has('item_id', it.id)} onChange={() => toggle('item_id', it.id)} className="size-4 accent-[#1F3864]" />
                        {it.category} <span className="font-normal text-ink-soft">(rubro completo)</span>
                      </label>
                      <div className="mt-1 flex flex-col gap-1 pl-6">
                        {it.grading_details.map((d) => (
                          <label key={d.id} className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={has('detail_id', d.id)} onChange={() => toggle('detail_id', d.id)} disabled={has('item_id', it.id)} className="size-4 accent-[#1F3864]" />
                            {d.title}
                          </label>
                        ))}
                        {sessions
                          .filter((s) => s.grading_item_id === it.id)
                          .map((s) => (
                            <label key={s.id} className="flex items-center gap-2 text-sm">
                              <input type="checkbox" checked={has('session_id', s.id)} onChange={() => toggle('session_id', s.id)} disabled={has('item_id', it.id)} className="size-4 accent-[#1F3864]" />
                              {s.title} <span className="text-xs text-ink-soft">(YaguarQuiz)</span>
                            </label>
                          ))}
                      </div>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Modal>
  )
}
