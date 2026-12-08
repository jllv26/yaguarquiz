import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, CalendarCheck2, ClipboardList, FileCheck2, Megaphone, MessageCircle, MessagesSquare, Pin, Send, Star } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { markSeen, portalFeed, portalMessages, portalSendMessage, seenAt, type PortalEvent } from '../../lib/api/communication'
import { cn } from '../../lib/cn'

type Login = { code: string; ru: string; ci: string }
const when = (iso: string) => new Date(iso).toLocaleString('es-BO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

function useFeed({ code, ru, ci }: Login) {
  return useQuery({ queryKey: ['portal-feed', code, ru], queryFn: () => portalFeed(code, ru, ci), staleTime: 30_000, refetchInterval: 90_000 })
}

/** Avisos del docente arriba de Mi aula: los fijados y los de las últimas dos semanas. */
export function AulaNotices(login: Login) {
  const feed = useFeed(login)
  const [all, setAll] = useState(false)
  const data = feed.data && feed.data.ok ? feed.data : null
  if (!data) return null
  const recent = data.announcements.filter((a) => a.pinned || Date.now() - new Date(a.created_at).getTime() < 14 * 86400e3)
  const list = all ? data.announcements : recent.slice(0, 3)
  if (!list.length) return null
  return (
    <section aria-label="Avisos del docente" className="flex flex-col gap-2">
      {list.map((a) => (
        <article key={a.id} className="rounded-2xl border border-uap-gold/40 bg-uap-gold/10 p-4">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#7a5e12]">
            {a.pinned ? <Pin className="size-3.5" /> : <Megaphone className="size-3.5" />} Aviso · {when(a.created_at)}
          </p>
          <h3 className="mt-0.5 font-display text-lg font-black leading-snug">{a.title}</h3>
          <p className="mt-1 whitespace-pre-line text-sm">{a.body}</p>
        </article>
      ))}
      {data.announcements.length > list.length && (
        <button onClick={() => setAll(true)} className="self-start px-1 text-sm font-semibold text-uap-blue underline dark:text-game-electric">
          Ver todos los avisos ({data.announcements.length})
        </button>
      )}
    </section>
  )
}

const EV_ICON: Record<PortalEvent['type'], typeof Bell> = { announcement: Megaphone, task: ClipboardList, grade: Star, leave: FileCheck2, message: MessageCircle }
const EV_LABEL: Record<PortalEvent['type'], string> = { announcement: 'Aviso', task: 'Tarea nueva', grade: 'Nota publicada', leave: 'Licencia', message: 'Respuesta del docente' }

/** Botones «Novedades» y «Consultar al docente» del encabezado de Mi aula. */
export function AulaCommsButtons(login: Login) {
  const feed = useFeed(login)
  const key = `aula-${login.code}-${login.ru}`
  const [seen, setSeen] = useState(() => seenAt(key))
  const [open, setOpen] = useState<'news' | 'chat' | null>(null)
  const data = feed.data && feed.data.ok ? feed.data : null
  const fresh = data ? data.events.filter((e) => e.type !== 'message' && (!seen || e.at > seen)).length : 0
  const unread = data?.unread_messages ?? 0

  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => {
        setOpen('news')
        markSeen(key)
      }} aria-label={`Novedades${fresh ? ` (${fresh} nuevas)` : ''}`} className="relative">
        <Bell className="size-4" />
        {fresh > 0 && <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-uap-red px-1 text-[10px] font-black leading-5 text-white">{fresh}</span>}
      </Button>
      <Button variant="secondary" size="sm" onClick={() => setOpen('chat')} className="relative">
        <MessagesSquare className="size-4" /> Consultar
        {unread > 0 && <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-uap-red px-1 text-[10px] font-black leading-5 text-white">{unread}</span>}
      </Button>

      <Modal open={open === 'news'} onClose={() => {
        setOpen(null)
        setSeen(seenAt(key))
      }} title="Novedades" subtitle="Lo nuevo de los últimos 60 días">
        <ul className="flex flex-col divide-y divide-line">
          {(data?.events ?? []).map((e, i) => {
            const Icon = EV_ICON[e.type]
            const isNew = !seen || e.at > seen
            return (
              <li key={`${e.type}-${e.ref}-${i}`} className="flex items-start gap-3 py-2.5">
                <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', isNew ? 'bg-uap-gold/25 text-[#7a5e12]' : 'bg-ink/6 text-ink-soft')}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-2 text-xs text-ink-soft">
                    <span className="font-bold uppercase tracking-wide">{EV_LABEL[e.type]}</span>
                    <span>{when(e.at)}</span>
                  </span>
                  <span className={cn('block', isNew && 'font-bold')}>{e.title}</span>
                  {e.detail && <span className="block text-sm text-ink-soft">{e.type === 'task' ? `Hasta el ${e.detail}` : e.detail}</span>}
                </span>
              </li>
            )
          })}
          {!data?.events.length && (
            <li className="flex flex-col items-center gap-2 py-8 text-center text-ink-soft">
              <CalendarCheck2 className="size-8" /> Todavía no hay novedades.
            </li>
          )}
        </ul>
      </Modal>
      {open === 'chat' && <ChatModal {...login} onClose={() => setOpen(null)} />}
    </>
  )
}

const SEND_ERR: Record<string, string> = {
  empty: 'Escribe tu consulta.',
  long: 'El mensaje es muy largo (máximo 2000 letras).',
  too_many: 'Enviaste muchos mensajes en poco tiempo. Espera un rato.',
  locked: 'Demasiados intentos con el CI equivocado. Espera 15 minutos.',
}

function ChatModal({ code, ru, ci, onClose }: Login & { onClose: () => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['portal-messages', code, ru], queryFn: () => portalMessages(code, ru, ci), refetchInterval: 20_000 })
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const list = q.data && q.data.ok ? q.data.messages : []
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [list.length])
  useEffect(() => {
    if (q.data?.ok) void qc.invalidateQueries({ queryKey: ['portal-feed', code, ru] })
  }, [q.data, qc, code, ru])

  async function send() {
    if (!text.trim()) return
    setSending(true)
    setMsg(null)
    try {
      const r = await portalSendMessage(code, ru, ci, text.trim())
      if (!r.ok) return setMsg(SEND_ERR[r.error] ?? 'No se pudo enviar.')
      setText('')
      void q.refetch()
    } catch {
      setMsg('Sin conexión a internet. Intenta de nuevo.')
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Consultar al docente" subtitle="Mensaje privado: solo lo ve tu docente">
      <div className="flex h-[55vh] flex-col">
        <div className="flex-1 space-y-2 overflow-y-auto rounded-xl bg-ink/[0.03] p-3">
          {!list.length && <p className="py-6 text-center text-sm text-ink-soft">¿Tienes una duda sobre una tarea, tu nota o la clase? Escríbela aquí.</p>}
          {list.map((m) => (
            <div key={m.id} className={cn('flex', m.from_teacher ? 'justify-start' : 'justify-end')}>
              <div className={cn('max-w-[85%] rounded-2xl px-3.5 py-2 text-sm', m.from_teacher ? 'rounded-bl-md bg-surface-2 shadow-sm' : 'rounded-br-md bg-uap-blue text-white')}>
                {m.from_teacher && <p className="text-[11px] font-bold text-uap-blue dark:text-game-electric">Docente</p>}
                <p className="whitespace-pre-line">{m.body}</p>
                <p className={cn('mt-1 text-right text-[10px]', m.from_teacher ? 'text-ink-soft' : 'text-white/75')}>
                  {when(m.created_at)}
                  {!m.from_teacher && (m.read_at ? ' · visto' : ' · enviado')}
                </p>
              </div>
            </div>
          ))}
          <div ref={end} />
        </div>
        {msg && (
          <p role="alert" className="mt-2 rounded-xl bg-uap-red/10 px-3 py-2 text-sm font-semibold text-uap-red">
            {msg}
          </p>
        )}
        <form
          className="mt-2 flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="Escribe tu consulta…"
            className="min-h-12 flex-1 resize-none rounded-2xl border-2 border-line bg-surface-2 px-3 py-2 text-base outline-none focus:border-uap-blue"
            aria-label="Tu consulta"
          />
          <Button type="submit" variant="success" disabled={sending || !text.trim()} aria-label="Enviar">
            <Send className="size-4" />
          </Button>
        </form>
      </div>
    </Modal>
  )
}
