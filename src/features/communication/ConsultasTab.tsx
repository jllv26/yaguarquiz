import { ArrowLeft, MessagesSquare, Send } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { EmptyState, Skeleton } from '../../components/ui/Field'
import { useToast } from '../../components/ui/Toast'
import { useInbox, useReply, useThread, type InboxThread } from '../../lib/api/communication'
import { cn } from '../../lib/cn'

const short = (iso: string) => {
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? d.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('es-BO', { day: '2-digit', month: 'short' })
}

/** Consultas del curso: bandeja a la izquierda y la conversación con el estudiante a la derecha. */
export function ConsultasTab({ subjectId, initialStudent }: { subjectId: string; initialStudent?: string | null }) {
  const inbox = useInbox(subjectId)
  const [sel, setSel] = useState<string | null>(initialStudent ?? null)
  const threads = inbox.data ?? []
  const current = threads.find((t) => t.student_id === sel) ?? null

  if (inbox.isLoading) return <Skeleton className="h-80" />
  if (!threads.length)
    return (
      <EmptyState
        icon={<MessagesSquare className="size-6" />}
        title="Sin consultas todavía"
        text="Cuando un estudiante escriba desde Mi aula, aparecerá aquí. Usted también recibe un aviso en la campana."
      />
    )
  return (
    <div className="grid h-[min(70vh,640px)] overflow-hidden rounded-xl border border-line bg-surface-2 md:grid-cols-[300px_1fr]">
      <ul className={cn('overflow-y-auto border-line md:border-r', current && 'hidden md:block')} aria-label="Conversaciones">
        {threads.map((t) => (
          <li key={t.student_id}>
            <button
              onClick={() => setSel(t.student_id)}
              className={cn('flex w-full flex-col gap-0.5 border-b border-line px-4 py-3 text-left hover:bg-ink/[0.03]', sel === t.student_id && 'bg-[#1F3864]/[0.06]')}
            >
              <span className="flex items-center justify-between gap-2">
                <span className={cn('truncate text-sm', t.unread ? 'font-bold' : 'font-medium')}>{t.name}</span>
                <span className="shrink-0 text-[11px] text-ink-soft">{short(t.last_at)}</span>
              </span>
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-xs text-ink-soft">
                  {t.last_from_teacher ? 'Usted: ' : ''}
                  {t.last_body}
                </span>
                {t.unread > 0 && <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#8B1A1A] text-[10px] font-bold text-white">{t.unread}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {current ? (
        <Conversation subjectId={subjectId} t={current} onBack={() => setSel(null)} />
      ) : (
        <div className="hidden place-items-center text-sm text-ink-soft md:grid">Elija una conversación</div>
      )}
    </div>
  )
}

function Conversation({ subjectId, t, onBack }: { subjectId: string; t: InboxThread; onBack: () => void }) {
  const thread = useThread(subjectId, t.student_id)
  const reply = useReply(subjectId)
  const toast = useToast()
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [thread.data?.length])

  async function send() {
    if (!text.trim()) return
    try {
      await reply.mutateAsync({ student: t.student_id, body: text })
      setText('')
    } catch (e) {
      toast.error('No se pudo enviar', (e as Error).message)
    }
  }

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <button onClick={onBack} className="rounded-md p-1 text-ink-soft hover:bg-ink/5 md:hidden" aria-label="Volver a la bandeja">
          <ArrowLeft className="size-5" />
        </button>
        <div className="min-w-0">
          <p className="truncate font-semibold">{t.name}</p>
          <p className="text-xs text-ink-soft">RU {t.code}</p>
        </div>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto bg-ink/[0.02] px-4 py-3">
        {thread.isLoading && <Skeleton className="h-20" />}
        {(thread.data ?? []).map((m) => (
          <div key={m.id} className={cn('flex', m.from_teacher ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-sm', m.from_teacher ? 'rounded-br-md bg-[#1F3864] text-white' : 'rounded-bl-md border border-line bg-surface-2')}>
              <p className="whitespace-pre-line">{m.body}</p>
              <p className={cn('mt-1 text-right text-[10px]', m.from_teacher ? 'text-white/70' : 'text-ink-soft')}>
                {new Date(m.created_at).toLocaleString('es-BO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                {m.from_teacher && (m.read_at ? ' · leído' : ' · enviado')}
              </p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form
        className="flex items-end gap-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
          rows={2}
          maxLength={2000}
          placeholder="Escriba su respuesta… (Enter envía, Shift+Enter nueva línea)"
          className="min-h-11 flex-1 resize-none rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm"
          aria-label="Respuesta"
        />
        <Button type="submit" disabled={reply.isPending || !text.trim()} aria-label="Enviar">
          <Send className="size-4" />
        </Button>
      </form>
    </div>
  )
}
