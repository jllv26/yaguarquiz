import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Eye, MessageSquare, ScrollText, Send, Settings2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { EmptyState, Skeleton, Textarea } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { useGradebook } from '../../lib/api/reports'
import { cn } from '../../lib/cn'
import { ALERT_LABEL, followUp, type AlertRules, type FollowRow } from '../../lib/followup'
import { friendlyError, supabase } from '../../lib/supabase'

const fmt = (n: number | null) => (n === null ? '—' : n.toLocaleString('es-BO', { maximumFractionDigits: 1 }))
const LEVEL = {
  risk: { label: 'En riesgo', cls: 'bg-[#8B1A1A]/10 text-[#8B1A1A] dark:text-red-300' },
  watch: { label: 'Atención', cls: 'bg-[#C9A23A]/20 text-[#7a5e12] dark:text-amber-200' },
  ok: { label: 'Al día', cls: 'bg-[#1B7339]/10 text-[#1B7339] dark:text-emerald-300' },
} as const
type Filter = 'all' | 'risk' | 'watch' | 'ok'

const TEMPLATE =
  'Hola, {nombre}. Te escribo para hacer seguimiento a tu avance en {materia}.\n\n' +
  'Asistencia: {asistencia}. Trabajos sin entregar: {pendientes}. Nota con lo evaluado: {nota} sobre 100.\n' +
  '{falta}\n\n' +
  'Si tienes alguna dificultad, respóndeme por aquí y vemos cómo ayudarte.'

/** Seguimiento temprano del curso: quién necesita atención, por qué y cuánto le falta para aprobar. */
export function FollowUpTab({ subjectId, subjectLabel }: { subjectId: string; subjectLabel: string }) {
  const gb = useGradebook(subjectId)
  const [filter, setFilter] = useState<Filter>('all')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [rulesOpen, setRulesOpen] = useState(false)
  const [msgOpen, setMsgOpen] = useState(false)
  const f = useMemo(() => (gb.data?.plan?.items.length ? followUp(gb.data, gb.data.alert_rules) : null), [gb.data])

  if (gb.isLoading) return <Skeleton className="h-72" />
  if (!f) return <EmptyState icon={<AlertTriangle className="size-6" />} title="Falta el plan de calificación" text="Defina los rubros del curso para ver el seguimiento." />
  const count = (l: FollowRow['level']) => f.rows.filter((r) => r.level === l).length
  const order = { risk: 0, watch: 1, ok: 2 }
  const list = f.rows.filter((r) => filter === 'all' || r.level === filter).sort((a, b) => order[a.level] - order[b.level] || (a.current ?? 0) - (b.current ?? 0))
  const toggle = (id: string) => setSel((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-lg border border-line bg-surface-2 p-0.5" role="radiogroup" aria-label="Filtrar">
          {(
            [
              ['all', `Todos (${f.rows.length})`],
              ['risk', `En riesgo (${count('risk')})`],
              ['watch', `Atención (${count('watch')})`],
              ['ok', `Al día (${count('ok')})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="radio"
              aria-checked={filter === k}
              onClick={() => setFilter(k)}
              className={cn('rounded-md px-3 py-1.5 text-sm font-medium', filter === k ? 'bg-uap-blue text-white shadow-sm' : 'text-ink-soft hover:text-ink')}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setRulesOpen(true)}>
            <Settings2 className="size-4" /> Reglas
          </Button>
          <Button onClick={() => setMsgOpen(true)} disabled={!sel.size}>
            <Send className="size-4" /> Mensaje de seguimiento{sel.size ? ` (${sel.size})` : ''}
          </Button>
        </div>
      </div>
      <p className="text-sm text-ink-soft">
        Alerta si la asistencia baja de <b className="text-ink">{fmt(f.rules.attendance)} %</b>, si tiene <b className="text-ink">{f.rules.missing}</b> o más trabajos
        vencidos sin entregar, o si con lo evaluado hasta hoy ({fmt(f.evaluated)} de {fmt(f.maxScore)} pts) va por debajo de <b className="text-ink">{fmt(f.rules.grade)}</b> sobre
        100.
      </p>

      <div className="overflow-x-auto rounded-xl border border-line bg-surface-2">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-ink/[0.03] text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr>
              <th className="w-10 px-3 py-2.5">
                <input
                  type="checkbox"
                  aria-label="Elegir todos los que se muestran"
                  checked={list.length > 0 && list.every((r) => sel.has(r.row.student.id))}
                  onChange={(e) => setSel(e.target.checked ? new Set([...sel, ...list.map((r) => r.row.student.id)]) : new Set([...sel].filter((id) => !list.some((r) => r.row.student.id === id))))}
                  className="size-4 accent-[#1F3864]"
                />
              </th>
              <th className="px-3 py-2.5">Estudiante</th>
              <th className="px-3 py-2.5 text-center">Asistencia</th>
              <th className="px-3 py-2.5 text-center">Sin entregar</th>
              <th className="px-3 py-2.5 text-center">Nota hoy</th>
              <th className="px-3 py-2.5">Para aprobar</th>
              <th className="px-3 py-2.5">Estado</th>
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((r) => (
              <tr key={r.row.student.id} className={cn(sel.has(r.row.student.id) && 'bg-[#1F3864]/[0.04]')}>
                <td className="px-3 py-2">
                  <input type="checkbox" checked={sel.has(r.row.student.id)} onChange={() => toggle(r.row.student.id)} className="size-4 accent-[#1F3864]" aria-label={`Elegir a ${r.row.student.name}`} />
                </td>
                <td className="px-3 py-2">
                  <p className="font-medium">{r.row.student.name}</p>
                  <p className="text-xs text-ink-soft">RU {r.row.student.code}</p>
                </td>
                <td className={cn('tabular px-3 py-2 text-center', r.alerts.includes('attendance') && 'font-semibold text-[#8B1A1A] dark:text-red-300')}>
                  {r.attendancePct === null ? '—' : `${fmt(r.attendancePct)} %`}
                  {r.held > 0 && <span className="block text-[11px] font-normal text-ink-soft">{r.attended} de {r.held}</span>}
                </td>
                <td className={cn('tabular px-3 py-2 text-center', r.alerts.includes('missing') && 'font-semibold text-[#8B1A1A] dark:text-red-300')} title={r.missing.map((m) => m.title).join(' · ')}>
                  {r.missing.length || '—'}
                </td>
                <td className={cn('tabular px-3 py-2 text-center', r.alerts.includes('grade') && 'font-semibold text-[#8B1A1A] dark:text-red-300')}>{fmt(r.current)}</td>
                <td className="px-3 py-2 text-xs">
                  <NeededText r={r} />
                </td>
                <td className="px-3 py-2">
                  <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold', LEVEL[r.level].cls)}>{LEVEL[r.level].label}</span>
                  {r.alerts.length > 0 && <p className="mt-1 text-[11px] text-ink-soft">{r.alerts.map((a) => ALERT_LABEL[a]).join(' · ')}</p>}
                </td>
                <td className="px-3 py-2 text-right">
                  <div className="flex justify-end gap-1">
                    <Link to={`/admin/curso/consultas?estudiante=${r.row.student.id}`} className="rounded-md p-2 text-ink-soft hover:bg-ink/5" title="Escribirle" aria-label={`Escribir a ${r.row.student.name}`}>
                      <MessageSquare className="size-4" />
                    </Link>
                    <Link to={`/boletin/${subjectId}?ru=${encodeURIComponent(r.row.student.code)}`} target="_blank" className="rounded-md p-2 text-ink-soft hover:bg-ink/5" title="Boletín" aria-label={`Boletín de ${r.row.student.name}`}>
                      <ScrollText className="size-4" />
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-ink-soft">
                  <CheckCircle2 className="mx-auto mb-1 size-6 text-[#1B7339]" /> Nadie en este grupo.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {rulesOpen && <RulesModal subjectId={subjectId} rules={f.rules} onClose={() => setRulesOpen(false)} />}
      {msgOpen && (
        <MessageModal
          subjectId={subjectId}
          subjectLabel={subjectLabel}
          rows={f.rows.filter((r) => sel.has(r.row.student.id))}
          pass={f.pass}
          onClose={(sent) => {
            setMsgOpen(false)
            if (sent) setSel(new Set())
          }}
        />
      )}
    </div>
  )
}

function NeededText({ r }: { r: FollowRow }) {
  const n = r.needed
  if (n.state === 'passed') return <span className="font-semibold text-[#1B7339] dark:text-emerald-300">Ya aprobó</span>
  if (n.state === 'closed') return <span className="font-semibold text-[#8B1A1A]">Reprobado (falta {fmt(n.points)})</span>
  if (n.state === 'impossible') return <span className="font-semibold text-[#8B1A1A] dark:text-red-300">Le faltan {fmt(n.points)} de {fmt(n.remaining)}: ya no alcanza</span>
  return (
    <span className={cn(n.state === 'hard' && 'font-semibold text-[#7a5e12] dark:text-amber-200')}>
      {fmt(n.points)} pts de {fmt(n.remaining)} posibles ({fmt(n.pct)} %)
    </span>
  )
}

function RulesModal({ subjectId, rules, onClose }: { subjectId: string; rules: AlertRules; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [v, setV] = useState({ attendance: String(rules.attendance), missing: String(rules.missing), grade: String(rules.grade) })
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    const { error } = await supabase.rpc('save_alert_rules', {
      p_subject: subjectId,
      p_rules: { attendance: Number(v.attendance.replace(',', '.')), missing: Number(v.missing), grade: Number(v.grade.replace(',', '.')) },
    })
    setBusy(false)
    if (error) return toast.error('No se pudo guardar', friendlyError(error.message))
    toast.success('Reglas guardadas')
    void qc.invalidateQueries({ queryKey: ['gradebook', subjectId] })
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Reglas de alerta"
      subtitle="Se aplican solo a este curso"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={busy}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Asistencia mínima (%)" inputMode="decimal" value={v.attendance} onChange={(e) => setV({ ...v, attendance: e.target.value })} />
        <Input label="Trabajos vencidos sin entregar (desde cuántos)" inputMode="numeric" value={v.missing} onChange={(e) => setV({ ...v, missing: e.target.value.replace(/\D/g, '') })} />
        <Input label="Nota mínima con lo evaluado (sobre 100)" inputMode="decimal" value={v.grade} onChange={(e) => setV({ ...v, grade: e.target.value })} />
        <p className="text-xs text-ink-soft">En riesgo: nota baja, dos alertas a la vez o ya no le alcanza para aprobar. Atención: una sola alerta.</p>
      </div>
    </Modal>
  )
}

function fill(t: string, r: FollowRow, materia: string) {
  const n = r.needed
  const falta =
    n.state === 'passed'
      ? '¡Ya tienes la nota para aprobar! Sigue así.'
      : n.state === 'impossible' || n.state === 'closed'
        ? `Con lo que queda (${fmt(n.remaining)} pts) ya no alcanzas los puntos para aprobar; hablemos para ver tus opciones.`
        : `Para aprobar te faltan ${fmt(n.points)} puntos de los ${fmt(n.remaining)} que quedan (un promedio de ${fmt(n.pct)} sobre 100).`
  return t
    .replaceAll('{nombre}', r.row.student.name.split(',')[1]?.trim().split(' ')[0] || r.row.student.name)
    .replaceAll('{materia}', materia)
    .replaceAll('{asistencia}', r.attendancePct === null ? 'sin clases registradas' : `${fmt(r.attendancePct)} %`)
    .replaceAll('{pendientes}', r.missing.length ? `${r.missing.length} (${r.missing.map((m) => m.title).join(', ')})` : 'ninguno')
    .replaceAll('{nota}', fmt(r.current))
    .replaceAll('{falta}', falta)
}

function MessageModal({ subjectId, subjectLabel, rows, onClose }: { subjectId: string; subjectLabel: string; rows: FollowRow[]; pass: number; onClose: (sent: boolean) => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [text, setText] = useState(TEMPLATE)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)

  async function send() {
    setBusy(true)
    let ok = 0
    for (const r of rows) {
      const { error } = await supabase.rpc('reply_message', { p_subject: subjectId, p_student: r.row.student.id, p_body: fill(text, r, subjectLabel) })
      if (!error) ok++
    }
    setBusy(false)
    void qc.invalidateQueries({ queryKey: ['inbox'] })
    if (ok === rows.length) toast.success(`Mensaje enviado a ${ok} ${ok === 1 ? 'estudiante' : 'estudiantes'}`, 'Lo ven en Mi aula → Consultar (y por correo si no lo leen).')
    else toast.error(`Se enviaron ${ok} de ${rows.length}`, 'Revise la conexión e intente con los que faltan.')
    onClose(ok > 0)
  }

  return (
    <Modal
      open
      onClose={() => onClose(false)}
      size="lg"
      title="Mensaje de seguimiento"
      subtitle={`Se envía en privado a ${rows.length} ${rows.length === 1 ? 'estudiante' : 'estudiantes'}, cada uno con sus propios datos`}
      footer={
        <>
          <Button variant="secondary" onClick={() => setPreview((p) => !p)}>
            <Eye className="size-4" /> {preview ? 'Editar' : 'Vista previa'}
          </Button>
          <Button onClick={() => void send()} disabled={busy || !text.trim()}>
            <Send className="size-4" /> Enviar
          </Button>
        </>
      }
    >
      {preview ? (
        <div className="flex flex-col gap-3">
          {rows.slice(0, 3).map((r) => (
            <div key={r.row.student.id} className="rounded-lg border border-line p-3 text-sm">
              <p className="mb-1 text-xs font-semibold text-ink-soft">Para {r.row.student.name}</p>
              <p className="whitespace-pre-line">{fill(text, r, subjectLabel)}</p>
            </div>
          ))}
          {rows.length > 3 && <p className="text-xs text-ink-soft">…y {rows.length - 3} más.</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Textarea label="Mensaje" value={text} onChange={(e) => setText(e.target.value)} rows={9} maxLength={1800} />
          <p className="text-xs text-ink-soft">
            Se reemplazan solos: <code>{'{nombre}'}</code> <code>{'{materia}'}</code> <code>{'{asistencia}'}</code> <code>{'{pendientes}'}</code> <code>{'{nota}'}</code>{' '}
            <code>{'{falta}'}</code>
          </p>
        </div>
      )}
    </Modal>
  )
}
