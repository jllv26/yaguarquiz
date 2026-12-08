import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Bug, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { useToast } from '../../components/ui/Toast'
import { accessFailuresRecent, clientErrorsRecent, unlockStudentAccess } from '../../lib/api/security'
import { fmtDateTime } from '../../lib/dates'
import { useAuth } from '../auth/AuthProvider'

/** Intentos de ingreso con el CI equivocado (últimas 72 h), con desbloqueo. */
export function AccessFailuresCard() {
  const q = useQuery({ queryKey: ['access-failures'], queryFn: () => accessFailuresRecent(72), refetchInterval: 60_000 })
  const qc = useQueryClient()
  const toast = useToast()
  const rows = q.data ?? []
  if (!rows.length) return null
  return (
    <section className="rounded-xl border border-amber-300/60 bg-amber-50 p-4 dark:border-amber-400/30 dark:bg-amber-400/10">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
        <ShieldAlert className="size-4" aria-hidden /> Intentos de ingreso con el CI equivocado (últimas 72 horas)
      </h2>
      <ul className="mt-2 divide-y divide-amber-200/70 text-sm dark:divide-amber-300/20">
        {rows.map((r) => (
          <li key={r.student_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <b className="font-medium">{r.name}</b> <span className="text-ink-soft">· RU {r.code}</span>
              <span className="block text-xs text-ink-soft">
                {r.fails} {r.fails === 1 ? 'intento' : 'intentos'} · último {fmtDateTime(r.last_at)} · {r.sources}
              </span>
            </span>
            {r.locked ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void unlockStudentAccess(r.student_id).then(
                    () => {
                      toast.success('Acceso desbloqueado', r.name)
                      void qc.invalidateQueries({ queryKey: ['access-failures'] })
                    },
                    (e: Error) => toast.error('No se pudo desbloquear', e.message),
                  )
                }
              >
                Desbloquear
              </Button>
            ) : (
              <span className="text-xs text-ink-soft">sin bloqueo</span>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-amber-900/80 dark:text-amber-200/80">
        Si no fue el estudiante, alguien podría estar intentando entrar con su RU. Tras 5 fallas el acceso se pausa 15 minutos.
      </p>
    </section>
  )
}

/** Errores que vieron los navegadores en los últimos 7 días (solo el administrador). */
export function AppErrorsCard() {
  const { teacher } = useAuth()
  const isAdmin = teacher?.role === 'admin'
  const q = useQuery({ queryKey: ['client-errors'], queryFn: () => clientErrorsRecent(7), enabled: isAdmin })
  const [open, setOpen] = useState<number | null>(null)
  const rows = q.data ?? []
  if (!isAdmin || !rows.length) return null
  return (
    <section className="rounded-xl border border-ink/10 bg-white p-4 dark:bg-white/5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Bug className="size-4 text-[#8B1A1A]" aria-hidden /> Errores de la aplicación (últimos 7 días)
      </h2>
      <ul className="mt-2 divide-y divide-ink/10 text-sm">
        {rows.slice(0, 8).map((r, i) => (
          <li key={i} className="py-2">
            <button type="button" className="flex w-full items-start gap-2 text-left" onClick={() => setOpen(open === i ? null : i)}>
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.message}</span>
                <span className="text-xs text-ink-soft">
                  {r.path ?? '/'} · {r.times} {r.times === 1 ? 'vez' : 'veces'} · último {fmtDateTime(r.last_at)}
                </span>
              </span>
            </button>
            {open === i && r.detail && <pre className="mt-2 max-h-40 overflow-auto rounded bg-ink/5 p-2 text-[11px] leading-snug">{r.detail}</pre>}
          </li>
        ))}
      </ul>
    </section>
  )
}
