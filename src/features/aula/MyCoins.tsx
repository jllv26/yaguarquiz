import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Gift, Trophy } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { BADGES, portalCoins, portalRedeem, type PortalCoins } from '../../lib/api/pedagogy'
import { cn } from '../../lib/cn'

type Login = { code: string; ru: string; ci: string }
const ERR: Record<string, string> = {
  coins: 'Todavía no te alcanzan las monedas.',
  too_many: 'Ya tienes 3 canjes esperando al docente.',
  reward: 'Ese premio ya no está disponible.',
  off: 'Las monedas no están activas en esta materia.',
}
const ST = { pending: 'Esperando al docente', approved: 'Aprobado', rejected: 'Rechazado' } as const

/** Botón con el saldo de monedas (solo si el docente activó la gamificación) y su ventana. */
export function MyCoinsButton(login: Login) {
  const q = useQuery({ queryKey: ['portal-coins', login.code, login.ru], queryFn: () => portalCoins(login.code, login.ru, login.ci), staleTime: 60_000 })
  const [open, setOpen] = useState(false)
  const d = q.data && q.data.ok && q.data.enabled ? (q.data as PortalCoins) : null
  if (!d?.me) return null
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)} aria-label={`Mis monedas: ${d.me.total}`}>
        <span aria-hidden>🪙</span> <span className="tabular-nums">{d.me.total}</span>
      </Button>
      {open && <CoinsModal d={d} login={login} onClose={() => setOpen(false)} />}
    </>
  )
}

function CoinsModal({ d, login, onClose }: { d: PortalCoins; login: Login; onClose: () => void }) {
  const qc = useQueryClient()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const me = d.me!

  async function redeem(id: string, name: string) {
    setBusy(id)
    setMsg(null)
    try {
      const r = await portalRedeem(login.code, login.ru, login.ci, id)
      if (!r.ok) setMsg({ ok: false, text: ERR[r.error] ?? 'No se pudo canjear.' })
      else {
        setMsg({ ok: true, text: `¡Pediste «${name}»! Te quedan ${r.left} monedas. El docente lo validará.` })
        void qc.invalidateQueries({ queryKey: ['portal-coins', login.code, login.ru] })
      }
    } catch {
      setMsg({ ok: false, text: 'Sin conexión a internet.' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal open onClose={onClose} title="Mis monedas" subtitle="Asiste, entrega a tiempo y saca notas completas para ganar más">
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-4 rounded-2xl bg-uap-gold/15 p-4">
          <span className="text-5xl" aria-hidden>
            🪙
          </span>
          <div>
            <p className="font-display text-4xl font-black tabular-nums">{me.total}</p>
            <p className="text-xs text-ink-soft">
              {me.attended} {me.attended === 1 ? 'clase' : 'clases'} (+{me.attended * 2}) · {me.on_time} {me.on_time === 1 ? 'entrega' : 'entregas'} a tiempo (+{me.on_time * 10}) ·{' '}
              {me.full_marks} {me.full_marks === 1 ? 'nota completa' : 'notas completas'} (+{me.full_marks * 5})
              {me.manual ? ` · docente ${me.manual > 0 ? '+' : ''}${me.manual}` : ''}
              {me.spent ? ` · canjeadas −${me.spent}` : ''}
            </p>
          </div>
        </div>

        <section>
          <h3 className="mb-2 font-display font-black">Insignias</h3>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(BADGES).map(([k, b]) => {
              const has = me.badges.includes(k)
              return (
                <div key={k} className={cn('rounded-xl border p-2.5 text-sm', has ? 'border-uap-gold/60 bg-uap-gold/10' : 'border-line opacity-55 grayscale')}>
                  <span className="text-2xl" aria-hidden>
                    {b.emoji}
                  </span>
                  <p className="font-bold leading-tight">{b.label}</p>
                  <p className="text-[11px] text-ink-soft">{has ? '¡Lograda!' : b.hint}</p>
                </div>
              )
            })}
          </div>
        </section>

        {msg && <p role="status" className={cn('rounded-xl px-3 py-2 text-sm font-semibold', msg.ok ? 'bg-uap-green/12 text-uap-green' : 'bg-uap-red/10 text-uap-red')}>{msg.text}</p>}

        {(d.rewards?.length ?? 0) > 0 && (
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-display font-black">
              <Gift className="size-4" /> Premios
            </h3>
            <ul className="flex flex-col gap-2">
              {d.rewards!.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 rounded-xl border border-line p-3">
                  <span className="min-w-0">
                    <span className="block font-bold">{r.name}</span>
                    {r.description && <span className="block text-xs text-ink-soft">{r.description}</span>}
                  </span>
                  <Button size="sm" variant={me.total >= r.cost ? 'success' : 'secondary'} disabled={me.total < r.cost || busy !== null} onClick={() => void redeem(r.id, r.name)}>
                    🪙 {r.cost}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(d.redemptions?.length ?? 0) > 0 && (
          <section>
            <h3 className="mb-1 text-sm font-bold">Mis canjes</h3>
            <ul className="text-sm">
              {d.redemptions!.map((r, i) => (
                <li key={i} className="flex justify-between gap-2 border-b border-line py-1.5">
                  <span>
                    {r.reward} <span className="text-ink-soft">(−{r.cost})</span>
                    {r.answer && <span className="block text-xs italic text-ink-soft">«{r.answer}»</span>}
                  </span>
                  <span className={cn('shrink-0 text-xs font-bold', r.status === 'approved' ? 'text-uap-green' : r.status === 'rejected' ? 'text-uap-red' : 'text-ink-soft')}>{ST[r.status]}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {d.ranking && d.ranking.length > 0 && (
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-display font-black">
              <Trophy className="size-4 text-uap-gold" /> Ranking del curso
            </h3>
            <ol className="flex flex-col gap-1 text-sm">
              {d.ranking.map((r) => (
                <li key={r.pos} className={cn('flex items-center justify-between rounded-lg px-3 py-1.5', r.me ? 'bg-uap-blue font-bold text-white' : 'bg-ink/4')}>
                  <span>
                    {r.pos}. {r.me ? `${r.name} (tú)` : r.name}
                  </span>
                  <span className="tabular-nums">🪙 {r.total}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {(d.awards?.length ?? 0) > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Monedas del docente</summary>
            <ul className="mt-1">
              {d.awards!.map((a, i) => (
                <li key={i} className="flex justify-between border-b border-line py-1">
                  <span>{a.reason}</span>
                  <span className={cn('font-bold tabular-nums', a.amount > 0 ? 'text-uap-green' : 'text-uap-red')}>
                    {a.amount > 0 ? '+' : ''}
                    {a.amount}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Modal>
  )
}
