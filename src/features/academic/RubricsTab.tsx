import { ListChecks, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { useConfirm } from '../../components/ui/Confirm'
import { EmptyState, Skeleton } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { rubricMax, useDeleteRubric, useRubrics, useSaveRubric, type Rubric, type RubricCriterion } from '../../lib/api/structure'

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString('es-BO')
const LEVELS = () => [
  { label: 'Excelente', points: 4 },
  { label: 'Bueno', points: 3 },
  { label: 'Regular', points: 2 },
  { label: 'Insuficiente', points: 1 },
]

/**
 * Rúbricas reutilizables (sirven para todas sus asignaturas): criterios con niveles de logro.
 * Se asignan a un detalle y al calificar se elige un nivel por criterio.
 */
export function RubricsTab() {
  const rubrics = useRubrics()
  const del = useDeleteRubric()
  const confirm = useConfirm()
  const toast = useToast()
  const [edit, setEdit] = useState<Rubric | 'new' | null>(null)

  async function remove(r: Rubric) {
    if (!(await confirm({ title: `¿Eliminar la rúbrica «${r.title}»?`, message: 'Los detalles que la usan quedan sin rúbrica; las notas ya puestas no cambian.', confirmText: 'Eliminar', danger: true }))) return
    try {
      await del.mutateAsync(r.id)
      toast.success('Rúbrica eliminada')
    } catch (e) {
      toast.error('No se pudo eliminar', (e as Error).message)
    }
  }

  if (rubrics.isLoading) return <Skeleton className="h-48" />
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-soft">
          Una rúbrica define los criterios y sus niveles de logro. Asígnela a un detalle (al crearlo o editarlo) y califique eligiendo un nivel por criterio: la
          nota se calcula sola, proporcional al puntaje del detalle. Sirve para todas sus asignaturas.
        </p>
        <Button onClick={() => setEdit('new')}>
          <Plus className="size-4" /> Nueva rúbrica
        </Button>
      </div>
      {!rubrics.data?.length ? (
        <EmptyState icon={<ListChecks className="size-6" />} title="Todavía no tiene rúbricas" text="Cree una para infografías, exposiciones, informes o proyectos." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {rubrics.data.map((r) => (
            <section key={r.id} className="rounded-xl border border-line bg-surface-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{r.title}</h3>
                  <p className="text-xs text-ink-soft">
                    {r.criteria.length} {r.criteria.length === 1 ? 'criterio' : 'criterios'} · {fmt(rubricMax(r))} pts en total
                  </p>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => setEdit(r)} className="rounded-md p-2 text-ink-soft hover:bg-ink/5" aria-label={`Editar ${r.title}`}>
                    <Pencil className="size-4" />
                  </button>
                  <button onClick={() => void remove(r)} className="rounded-md p-2 text-ink-soft hover:bg-ink/5 hover:text-[#8B1A1A]" aria-label={`Eliminar ${r.title}`}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {r.criteria.map((c, i) => (
                  <li key={i} className="flex justify-between gap-2 border-t border-line pt-1">
                    <span>{c.name}</span>
                    <span className="text-xs text-ink-soft">{c.levels.map((l) => `${l.label} ${fmt(Number(l.points))}`).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {edit && <RubricModal rubric={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

function RubricModal({ rubric, onClose }: { rubric?: Rubric; onClose: () => void }) {
  const save = useSaveRubric()
  const toast = useToast()
  const [title, setTitle] = useState(rubric?.title ?? '')
  const [criteria, setCriteria] = useState<RubricCriterion[]>(
    rubric?.criteria ?? [
      { name: 'Contenido', levels: LEVELS() },
      { name: 'Presentación', levels: LEVELS() },
    ],
  )
  const upd = (i: number, c: Partial<RubricCriterion>) => setCriteria((cs) => cs.map((x, k) => (k === i ? { ...x, ...c } : x)))

  async function onSave() {
    const clean = criteria
      .map((c) => ({ name: c.name.trim(), levels: c.levels.filter((l) => l.label.trim()).map((l) => ({ label: l.label.trim(), points: Number(l.points) || 0 })) }))
      .filter((c) => c.name && c.levels.length)
    if (!title.trim()) return toast.error('Ponga un nombre a la rúbrica')
    if (!clean.length) return toast.error('Agregue al menos un criterio con niveles')
    if (rubricMax({ criteria: clean }) <= 0) return toast.error('Los niveles deben tener puntos')
    try {
      await save.mutateAsync({ id: rubric?.id, title, criteria: clean })
      toast.success(rubric ? 'Rúbrica actualizada' : 'Rúbrica creada')
      onClose()
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={rubric ? 'Editar rúbrica' : 'Nueva rúbrica'}
      subtitle={`Puntaje total: ${fmt(rubricMax({ criteria }))} pts (el nivel más alto de cada criterio)`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void onSave()} disabled={save.isPending}>
            <Save className="size-4" /> Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Nombre" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Rúbrica de infografía" autoFocus />
        {criteria.map((c, i) => (
          <div key={i} className="rounded-lg border border-line p-3">
            <div className="flex items-center gap-2">
              <input
                value={c.name}
                onChange={(e) => upd(i, { name: e.target.value })}
                placeholder="Criterio (ej. Contenido)"
                className="h-10 flex-1 rounded-lg border border-line bg-surface-2 px-3 text-sm font-semibold"
                aria-label={`Criterio ${i + 1}`}
              />
              <button onClick={() => setCriteria((cs) => cs.filter((_, k) => k !== i))} className="rounded-md p-2 text-ink-soft hover:bg-ink/5" aria-label="Quitar criterio">
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {c.levels.map((l, li) => (
                <div key={li} className="flex items-center gap-1 rounded-lg bg-ink/[0.03] p-1">
                  <input
                    value={l.label}
                    onChange={(e) => upd(i, { levels: c.levels.map((x, k) => (k === li ? { ...x, label: e.target.value } : x)) })}
                    className="h-8 w-28 rounded-md border border-line bg-surface-2 px-2 text-xs"
                    aria-label="Nivel"
                  />
                  <input
                    inputMode="decimal"
                    value={String(l.points)}
                    onChange={(e) => upd(i, { levels: c.levels.map((x, k) => (k === li ? { ...x, points: Number(e.target.value.replace(',', '.')) || 0 } : x)) })}
                    className="tabular h-8 w-12 rounded-md border border-line bg-surface-2 text-center text-xs"
                    aria-label="Puntos del nivel"
                  />
                  <button onClick={() => upd(i, { levels: c.levels.filter((_, k) => k !== li) })} className="p-1 text-ink-soft" aria-label="Quitar nivel">
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
              <button onClick={() => upd(i, { levels: [...c.levels, { label: 'Nivel', points: 0 }] })} className="rounded-md px-2 text-xs font-semibold text-[#1F3864] hover:underline dark:text-sky-300">
                + nivel
              </button>
            </div>
          </div>
        ))}
        <Button variant="secondary" size="sm" onClick={() => setCriteria((cs) => [...cs, { name: '', levels: LEVELS() }])}>
          <Plus className="size-4" /> Agregar criterio
        </Button>
      </div>
    </Modal>
  )
}
