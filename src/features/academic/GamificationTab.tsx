import { Check, Coins, Download, Gift, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { useConfirm } from '../../components/ui/Confirm'
import { EmptyState, Skeleton, Textarea } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { BADGES, useCoinsBoard, useGamificationMutations, useRewards, type Reward } from '../../lib/api/pedagogy'
import { useGradebook } from '../../lib/api/reports'
import { cn } from '../../lib/cn'
import { buildWorkbook, downloadBlob, headerCell, titleCell } from '../../lib/excel'
import { computeGradebook } from '../../lib/gradebook'

/**
 * Monedas y premios del curso (gamificación, como en Londra): monedas automáticas y del docente,
 * insignias, catálogo de premios, canjes por validar y exportación para investigación.
 */
export function GamificationTab({ subjectId, label }: { subjectId: string; label: string }) {
  const board = useCoinsBoard(subjectId)
  const rewards = useRewards(subjectId)
  const gb = useGradebook(subjectId)
  const m = useGamificationMutations(subjectId)
  const toast = useToast()
  const confirm = useConfirm()
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [award, setAward] = useState(false)
  const [reward, setReward] = useState<Reward | 'new' | null>(null)
  if (board.isLoading) return <Skeleton className="h-72" />
  const b = board.data
  if (!b) return null
  const st = b.settings
  const pending = b.redemptions.filter((r) => r.status === 'pending')

  const setSettings = (v: { enabled: boolean; ranking: boolean }) =>
    m.settings.mutate(v, { onError: (e) => toast.error('No se pudo cambiar', (e as Error).message) })

  async function exportResearch() {
    // códigos anónimos para la tesis: nunca RU ni nombre
    const g = gb.data ? computeGradebook(gb.data) : null
    const finalOf = new Map((g?.rows ?? []).map((r) => [r.student.id, r.finalRounded]))
    const attOf = new Map<string, { h: number; a: number }>()
    for (const a of gb.data?.attendance ?? []) {
      const x = attOf.get(a.student_id) ?? { h: 0, a: 0 }
      attOf.set(a.student_id, { h: x.h + a.held, a: x.a + a.attended })
    }
    const rows = [...(board.data?.students ?? [])]
      .sort(() => Math.random() - 0.5)
      .map((s, i) => {
        const at = attOf.get(s.student_id)
        return [`E${String(i + 1).padStart(2, '0')}`, s.total + s.spent, s.auto, s.manual, s.spent, s.badges.length, s.attended, at?.h ? Math.round((at.a / at.h) * 1000) / 10 : '', s.on_time, s.full_marks, finalOf.get(s.student_id) ?? '']
      })
    const blob = await buildWorkbook([
      {
        sheet: 'Datos',
        data: [
          [titleCell(`Gamificación y rendimiento · ${label} (datos anónimos)`)],
          ['Código', 'Monedas ganadas', 'Automáticas', 'Del docente', 'Canjeadas', 'Insignias', 'Clases asistidas', 'Asistencia %', 'Entregas a tiempo', 'Notas completas', 'Nota final'].map(headerCell),
          ...rows,
        ],
        columns: Array.from({ length: 11 }, () => ({ width: 15 })),
      },
    ])
    downloadBlob(blob, `Gamificacion ${label} (anonimo).xlsx`)
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-4">
        <div className="flex flex-col gap-2 text-sm">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={st.enabled} onChange={(e) => setSettings({ enabled: e.target.checked, ranking: st.ranking })} className="size-4 accent-[#1F3864]" />
            Mostrar monedas, insignias y premios en Mi aula
          </label>
          <label className={cn('flex items-center gap-2', !st.enabled && 'opacity-50')}>
            <input type="checkbox" checked={st.ranking} disabled={!st.enabled} onChange={(e) => setSettings({ enabled: st.enabled, ranking: e.target.checked })} className="size-4 accent-[#1F3864]" />
            Mostrar el ranking del curso (top 10, solo nombre e inicial)
          </label>
          <p className="text-xs text-ink-soft">Monedas automáticas: 2 por clase asistida, 10 por entrega a tiempo, 5 por nota completa en un trabajo publicado.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void exportResearch()} title="Datos anónimos (sin RU ni nombres) para análisis de la tesis">
            <Download className="size-4" /> Datos para investigación
          </Button>
          <Button onClick={() => setAward(true)} disabled={!sel.size}>
            <Coins className="size-4" /> Dar monedas{sel.size ? ` (${sel.size})` : ''}
          </Button>
        </div>
      </section>

      {pending.length > 0 && (
        <section className="rounded-xl border border-[#C9A23A]/50 bg-[#C9A23A]/10 p-4">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Gift className="size-4" /> Canjes por validar ({pending.length})
          </h3>
          <ul className="divide-y divide-[#C9A23A]/30">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  <b>{r.name}</b> quiere «{r.reward}» por {r.cost} monedas
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="success" onClick={() => m.decide.mutate({ id: r.id, status: 'approved' })}>
                    <Check className="size-4" /> Aprobar
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => m.decide.mutate({ id: r.id, status: 'rejected' })}>
                    <X className="size-4" /> Rechazar
                  </Button>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-ink-soft">Si el premio vale puntos en la nota, aplíquelos usted en la libreta (por ejemplo, en un rubro extra).</p>
        </section>
      )}

      <div className="overflow-x-auto rounded-xl border border-line bg-surface-2">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-ink/[0.03] text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr>
              <th className="w-10 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label="Elegir a todos"
                  checked={b.students.length > 0 && sel.size === b.students.length}
                  onChange={(e) => setSel(e.target.checked ? new Set(b.students.map((s) => s.student_id)) : new Set())}
                  className="size-4 accent-[#1F3864]"
                />
              </th>
              <th className="px-3 py-2.5">Estudiante</th>
              <th className="px-3 py-2.5 text-center">Automáticas</th>
              <th className="px-3 py-2.5 text-center">Del docente</th>
              <th className="px-3 py-2.5 text-center">Canjeadas</th>
              <th className="px-3 py-2.5 text-center">Saldo</th>
              <th className="px-3 py-2.5">Insignias</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {b.students.map((s) => (
              <tr key={s.student_id} className={cn(sel.has(s.student_id) && 'bg-[#1F3864]/[0.04]')}>
                <td className="px-3 py-2">
                  <input
                    type="checkbox"
                    checked={sel.has(s.student_id)}
                    onChange={() => setSel((x) => (x.has(s.student_id) ? new Set([...x].filter((y) => y !== s.student_id)) : new Set(x).add(s.student_id)))}
                    className="size-4 accent-[#1F3864]"
                    aria-label={`Elegir a ${s.name}`}
                  />
                </td>
                <td className="px-3 py-2">
                  {s.name}
                  <span className="block text-xs text-ink-soft">RU {s.code}</span>
                </td>
                <td className="tabular px-3 py-2 text-center" title={`${s.attended} clases · ${s.on_time} a tiempo · ${s.full_marks} notas completas`}>
                  {s.auto}
                </td>
                <td className="tabular px-3 py-2 text-center">{s.manual}</td>
                <td className="tabular px-3 py-2 text-center">{s.spent || '—'}</td>
                <td className="tabular px-3 py-2 text-center font-semibold text-[#7a5e12] dark:text-amber-200">🪙 {s.total}</td>
                <td className="px-3 py-2">
                  {s.badges.map((x) => (
                    <span key={x} title={BADGES[x]?.label} className="mr-1 text-base">
                      {BADGES[x]?.emoji}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-semibold">
            <Gift className="size-4" /> Catálogo de premios
          </h3>
          <Button size="sm" variant="secondary" onClick={() => setReward('new')}>
            <Plus className="size-4" /> Premio
          </Button>
        </div>
        {!rewards.data?.length ? (
          <EmptyState icon={<Gift className="size-6" />} title="Sin premios" text="Ejemplos: un día más para entregar, elegir el tema de la exposición, punto de participación." />
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {rewards.data.map((r) => (
              <li key={r.id} className={cn('flex items-start justify-between gap-2 rounded-xl border border-line bg-surface-2 p-3', !r.active && 'opacity-60')}>
                <span className="min-w-0">
                  <span className="block font-medium">{r.name}</span>
                  <span className="block text-xs text-ink-soft">
                    🪙 {r.cost} monedas{r.description ? ` · ${r.description}` : ''}
                    {!r.active ? ' · oculto' : ''}
                  </span>
                </span>
                <span className="flex shrink-0">
                  <button onClick={() => setReward(r)} className="rounded-md p-1.5 text-ink-soft hover:bg-ink/5" aria-label={`Editar ${r.name}`}>
                    <Pencil className="size-4" />
                  </button>
                  <button
                    onClick={async () => {
                      if (await confirm({ title: `¿Eliminar «${r.name}»?`, message: 'Los canjes ya hechos se conservan.', confirmText: 'Eliminar', danger: true })) m.deleteReward.mutate(r.id)
                    }}
                    className="rounded-md p-1.5 text-ink-soft hover:bg-ink/5 hover:text-[#8B1A1A]"
                    aria-label={`Eliminar ${r.name}`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {award && <AwardModal subjectId={subjectId} students={[...sel]} onClose={(ok) => {
        setAward(false)
        if (ok) setSel(new Set())
      }} />}
      {reward && <RewardModal subjectId={subjectId} r={reward === 'new' ? undefined : reward} onClose={() => setReward(null)} />}
    </div>
  )
}

function AwardModal({ subjectId, students, onClose }: { subjectId: string; students: string[]; onClose: (ok: boolean) => void }) {
  const m = useGamificationMutations(subjectId)
  const toast = useToast()
  const [amount, setAmount] = useState('5')
  const [reason, setReason] = useState('Participación en clase')
  async function save() {
    const n = Math.round(Number(amount))
    if (!n || Math.abs(n) > 500) return toast.error('La cantidad debe estar entre −500 y 500 (sin 0)')
    if (!reason.trim()) return toast.error('Escriba el motivo')
    try {
      await m.award.mutateAsync({ students, amount: n, reason })
      toast.success(`${n > 0 ? 'Monedas entregadas' : 'Monedas descontadas'} a ${students.length}`)
      onClose(true)
    } catch (e) {
      toast.error('No se pudo', (e as Error).message)
    }
  }
  return (
    <Modal
      open
      onClose={() => onClose(false)}
      size="sm"
      title="Dar monedas"
      subtitle={`A ${students.length} ${students.length === 1 ? 'estudiante' : 'estudiantes'}`}
      footer={
        <>
          <Button variant="secondary" onClick={() => onClose(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={m.award.isPending}>
            Dar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Cantidad (negativa para descontar)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9-]/g, ''))} />
        <Input label="Motivo (lo ve el estudiante)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </div>
    </Modal>
  )
}

function RewardModal({ subjectId, r, onClose }: { subjectId: string; r?: Reward; onClose: () => void }) {
  const m = useGamificationMutations(subjectId)
  const toast = useToast()
  const [name, setName] = useState(r?.name ?? '')
  const [desc, setDesc] = useState(r?.description ?? '')
  const [cost, setCost] = useState(String(r?.cost ?? 30))
  const [active, setActive] = useState(r?.active ?? true)
  async function save() {
    const c = Math.round(Number(cost))
    if (!name.trim() || !c || c < 1) return toast.error('Escriba el nombre y un costo de al menos 1 moneda')
    try {
      await m.saveReward.mutateAsync({ id: r?.id, name, description: desc, cost: c, active })
      onClose()
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={r ? 'Editar premio' : 'Nuevo premio'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={m.saveReward.isPending}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Premio" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Un día más para entregar" />
        <Textarea label="Detalle (opcional)" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} rows={2} />
        <Input label="Costo en monedas" inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value.replace(/\D/g, ''))} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4 accent-[#1F3864]" /> Visible en Mi aula
        </label>
      </div>
    </Modal>
  )
}
