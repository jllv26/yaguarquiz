import { History } from 'lucide-react'
import { useState } from 'react'
import { SolidCard } from '../../components/ui/Card'
import { EmptyState, Skeleton } from '../../components/ui/Field'
import { useAudit } from '../../lib/api/structure'

const ST: Record<string, string> = { graded: '', missing: 'No presentó', excused: 'Justificado' }
const fmt = (n: number | null, s: string | null) => (s && ST[s] ? ST[s] : n === null ? '—' : (Math.round(Number(n) * 100) / 100).toLocaleString('es-BO'))
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Historial de cambios de nota: quién, qué rubro/detalle, antes y después, cuándo. */
export function AuditTab({ subjectId }: { subjectId: string }) {
  const q = useAudit(subjectId, true)
  const [f, setF] = useState('')
  if (q.isLoading) return <Skeleton className="h-64" />
  const rows = (q.data ?? []).filter((r) => !f || norm(`${r.label} ${r.students?.last_names} ${r.students?.first_names} ${r.students?.university_code}`).includes(norm(f)))
  if (!q.data?.length)
    return <EmptyState icon={<History className="size-8" />} title="Sin cambios todavía" text="Aquí quedará cada nota que se ponga, cambie o borre." />
  return (
    <SolidCard className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-4">
        <h3 className="flex items-center gap-2 font-display text-lg font-bold">
          <History className="size-5 text-uap-gold" /> Historial de cambios de nota
        </h3>
        <input
          value={f}
          onChange={(e) => setF(e.target.value)}
          placeholder="Filtrar por estudiante o rubro…"
          className="h-10 w-64 max-w-full rounded-xl border-2 border-line bg-surface-2 px-3 outline-none focus:border-uap-blue"
        />
      </div>
      <div className="max-h-[65vh] overflow-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="sticky top-0 bg-surface-2 text-left text-xs uppercase tracking-wider text-ink-soft">
            <tr>
              <th className="px-4 py-2">Fecha</th>
              <th className="px-4 py-2">Estudiante</th>
              <th className="px-4 py-2">Rubro · detalle</th>
              <th className="px-4 py-2 text-center">Antes</th>
              <th className="px-4 py-2 text-center">Ahora</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="whitespace-nowrap px-4 py-2 text-ink-soft">{new Date(r.created_at).toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td className="px-4 py-2">
                  {r.students ? `${r.students.last_names}, ${r.students.first_names}` : '—'}
                  <span className="block text-xs text-ink-soft">RU {r.students?.university_code}</span>
                </td>
                <td className="px-4 py-2">{r.label}</td>
                <td className="px-4 py-2 text-center font-semibold text-ink-soft">{r.old_points === null && !r.old_status ? 'nuevo' : fmt(r.old_points, r.old_status)}</td>
                <td className="px-4 py-2 text-center font-display font-bold">{r.new_points === null && !r.new_status ? 'borrada' : fmt(r.new_points, r.new_status)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SolidCard>
  )
}
