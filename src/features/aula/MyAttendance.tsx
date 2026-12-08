import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck2, FileCheck2, Send } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Select, Skeleton, Textarea } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { portalAttendance, portalRequestLeave } from '../../lib/api/portal'
import { cn } from '../../lib/cn'

const ST = {
  present: { label: 'Presente', cls: 'bg-uap-green/15 text-uap-green' },
  late: { label: 'Atraso', cls: 'bg-[#b45309]/15 text-[#b45309]' },
  absent: { label: 'Falta', cls: 'bg-uap-red/12 text-uap-red' },
  excused: { label: 'Licencia', cls: 'bg-[#0f766e]/12 text-[#0f766e]' },
} as const
const LEAVE_ST = { pending: 'Por validar', approved: 'Validada', rejected: 'Rechazada' } as const
const DAYS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
const fmtDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-BO', { weekday: 'short', day: '2-digit', month: 'short' })
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)

/** «Mi asistencia»: sus clases, su porcentaje, su horario y sus licencias (puede pedir una nueva). */
export function MyAttendance({ code, ru, ci }: { code: string; ru: string; ci: string }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['portal-att', code, ru], queryFn: () => portalAttendance(code, ru, ci), staleTime: 30_000 })
  const [form, setForm] = useState(false)
  const [f, setF] = useState({ starts: today(), ends: '', kind: 'salud', reason: '' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [sending, setSending] = useState(false)

  if (q.isLoading) return <Skeleton className="h-64" />
  if (!q.data || !q.data.ok) return <Card className="text-center text-ink-soft">No se pudo cargar tu asistencia. Toca ↻ para intentar otra vez.</Card>
  const d = q.data
  const counted = d.classes.filter((c) => c.status !== 'excused')
  const attended = counted.filter((c) => c.status === 'present' || c.status === 'late').length
  const pct = counted.length ? Math.round((attended / counted.length) * 100) : null

  async function send() {
    if (f.reason.trim().length < 10) return setMsg({ ok: false, text: 'Explica el motivo (al menos 10 letras).' })
    setSending(true)
    try {
      const r = await portalRequestLeave(code, ru, ci, { starts: f.starts, ends: f.ends || null, kind: f.kind, reason: f.reason })
      if (!r.ok)
        setMsg({
          ok: false,
          text: { dates: 'Revisa las fechas (hasta 30 días atrás o 60 adelante).', reason: 'Explica mejor el motivo.', too_many: 'Ya tienes 5 licencias por validar.' }[
            r.error as 'dates' | 'reason' | 'too_many'
          ] ?? 'No se pudo enviar.',
        })
      else {
        setMsg({ ok: true, text: 'Licencia enviada. El docente la revisará.' })
        setForm(false)
        setF({ starts: today(), ends: '', kind: 'salud', reason: '' })
        void qc.invalidateQueries({ queryKey: ['portal-att', code, ru] })
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-uap-green/15 text-uap-green">
          <CalendarCheck2 className="size-8" />
        </span>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-ink-soft">Tu asistencia</p>
          <p className="font-display text-4xl font-black tabular-nums">{pct === null ? '—' : `${pct}%`}</p>
          <p className="text-xs text-ink-soft">
            {attended} de {counted.length} clases{d.classes.length > counted.length ? ` · ${d.classes.length - counted.length} con licencia (no cuentan)` : ''}
          </p>
        </div>
      </Card>

      {d.schedule.length > 0 && (
        <Card>
          <p className="mb-2 font-display font-black">Horario de clases</p>
          <ul className="grid gap-1 text-sm sm:grid-cols-3">
            {d.schedule.map((s, i) => (
              <li key={i} className="rounded-xl bg-ink/5 px-3 py-2">
                <strong>{DAYS[s.weekday]}</strong> {s.starts_at.slice(0, 5)}–{s.ends_at.slice(0, 5)}
                {s.room ? ` · ${s.room}` : ''}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="flex items-center gap-2 font-display font-black">
            <FileCheck2 className="size-5 text-[#0f766e]" /> Mis licencias
          </p>
          {!form && (
            <Button size="sm" variant="secondary" onClick={() => { setForm(true); setMsg(null) }}>
              Pedir licencia
            </Button>
          )}
        </div>
        {msg && <p className={cn('mb-2 rounded-xl px-3 py-2 text-sm font-semibold', msg.ok ? 'bg-uap-green/12 text-uap-green' : 'bg-uap-red/10 text-uap-red')}>{msg.text}</p>}
        {form && (
          <div className="mb-3 flex flex-col gap-2 rounded-2xl border border-line p-3">
            <div className="grid gap-2 sm:grid-cols-3">
              <Input label="Desde" type="date" value={f.starts} onChange={(e) => setF({ ...f, starts: e.target.value })} />
              <Input label="Hasta (opcional)" type="date" value={f.ends} onChange={(e) => setF({ ...f, ends: e.target.value })} />
              <Select label="Tipo" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
                <option value="salud">Salud</option>
                <option value="familiar">Familiar</option>
                <option value="trabajo">Trabajo</option>
                <option value="estudio">Estudio</option>
                <option value="otro">Otro</option>
              </Select>
            </div>
            <Textarea label="Motivo" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Explica por qué no pudiste asistir" />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setForm(false)}>
                Cancelar
              </Button>
              <Button size="sm" onClick={() => void send()} disabled={sending}>
                <Send className="size-4" /> Enviar
              </Button>
            </div>
          </div>
        )}
        <ul className="flex flex-col gap-1 text-sm">
          {d.leaves.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 rounded-xl bg-ink/5 px-3 py-2">
              <span className="min-w-0 truncate">
                {fmtDay(l.starts_on)}
                {l.ends_on ? ` → ${fmtDay(l.ends_on)}` : ''} · {l.reason}
              </span>
              <span className={cn('shrink-0 font-bold', l.status === 'approved' ? 'text-uap-green' : l.status === 'rejected' ? 'text-uap-red' : 'text-[#8a6416]')}>{LEAVE_ST[l.status]}</span>
            </li>
          ))}
          {!d.leaves.length && <li className="text-ink-soft">No tienes licencias.</li>}
        </ul>
      </Card>

      <Card>
        <p className="mb-2 font-display font-black">Mis clases</p>
        <ul className="flex flex-col gap-1 text-sm">
          {d.classes.map((c, i) => (
            <li key={i} className="flex items-center justify-between rounded-xl bg-ink/5 px-3 py-1.5">
              <span className="capitalize">
                {fmtDay(c.date)} {c.starts_at ? <span className="text-ink-soft">· {c.starts_at.slice(0, 5)}</span> : null}
              </span>
              <span className={cn('rounded-full px-2 py-0.5 text-xs font-bold', ST[c.status].cls)}>{ST[c.status].label}</span>
            </li>
          ))}
          {!d.classes.length && <li className="text-ink-soft">Todavía no hay clases registradas.</li>}
        </ul>
      </Card>
    </div>
  )
}
