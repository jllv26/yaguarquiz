import { Mail, Megaphone, Pencil, Pin, Plus, Send, Share2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { useConfirm } from '../../components/ui/Confirm'
import { EmptyState, Skeleton, Textarea } from '../../components/ui/Field'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { useAnnouncements, useDeleteAnnouncement, useSaveAnnouncement, whatsappUrl, type Announcement } from '../../lib/api/communication'
import { portalUrl } from '../../lib/api/portal'
import { mailNow, useMailStatus } from '../../lib/sheets'

const when = (iso: string) => new Date(iso).toLocaleString('es-BO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Avisos del curso: los estudiantes los ven en Mi aula; opcionalmente por correo y para compartir por WhatsApp. */
export function AnnouncementsTab({ subjectId, courseLabel, portalCode }: { subjectId: string; courseLabel: string; portalCode: string | null }) {
  const list = useAnnouncements(subjectId)
  const del = useDeleteAnnouncement(subjectId)
  const confirm = useConfirm()
  const toast = useToast()
  const [edit, setEdit] = useState<Announcement | 'new' | null>(null)

  const share = (a: Announcement) =>
    window.open(whatsappUrl(`*${courseLabel} · ${a.title}*\n\n${a.body}${portalCode ? `\n\nMi aula: ${portalUrl(portalCode)}` : ''}`), '_blank', 'noopener')

  async function remove(a: Announcement) {
    if (!(await confirm({ title: `¿Eliminar el aviso «${a.title}»?`, message: 'Los estudiantes ya no lo verán en Mi aula.', confirmText: 'Eliminar', danger: true }))) return
    try {
      await del.mutateAsync(a.id)
      toast.success('Aviso eliminado')
    } catch (e) {
      toast.error('No se pudo eliminar', (e as Error).message)
    }
  }

  if (list.isLoading) return <Skeleton className="h-48" />
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-soft">Los avisos aparecen arriba en Mi aula. Los fijados se quedan primero. Puede enviarlos también por correo o compartirlos en el grupo de WhatsApp.</p>
        <Button onClick={() => setEdit('new')}>
          <Plus className="size-4" /> Nuevo aviso
        </Button>
      </div>
      {!list.data?.length ? (
        <EmptyState icon={<Megaphone className="size-6" />} title="Todavía no hay avisos" text="Por ejemplo: cambio de aula, fecha del examen o material nuevo." />
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((a) => (
            <li key={a.id} className="rounded-xl border border-line bg-surface-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 font-semibold">
                    {a.pinned && <Pin className="size-4 text-[#C9A23A]" aria-label="Fijado" />}
                    {a.title}
                  </h3>
                  <p className="text-xs text-ink-soft">
                    {when(a.created_at)}
                    {a.email && (
                      <span className="ml-2 inline-flex items-center gap-1">
                        <Mail className="size-3.5" /> enviado por correo
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => share(a)} className="rounded-md p-2 text-ink-soft hover:bg-ink/5 hover:text-[#1B7339]" title="Compartir por WhatsApp" aria-label="Compartir por WhatsApp">
                    <Share2 className="size-4" />
                  </button>
                  <button onClick={() => setEdit(a)} className="rounded-md p-2 text-ink-soft hover:bg-ink/5" aria-label="Editar aviso">
                    <Pencil className="size-4" />
                  </button>
                  <button onClick={() => void remove(a)} className="rounded-md p-2 text-ink-soft hover:bg-ink/5 hover:text-[#8B1A1A]" aria-label="Eliminar aviso">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
              <p className="mt-2 whitespace-pre-line text-sm">{a.body}</p>
            </li>
          ))}
        </ul>
      )}
      {edit && <AnnouncementModal subjectId={subjectId} a={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onShare={share} />}
    </div>
  )
}

function AnnouncementModal({ subjectId, a, onClose, onShare }: { subjectId: string; a?: Announcement; onClose: () => void; onShare: (a: Announcement) => void }) {
  const save = useSaveAnnouncement(subjectId)
  const mail = useMailStatus()
  const toast = useToast()
  const [title, setTitle] = useState(a?.title ?? '')
  const [body, setBody] = useState(a?.body ?? '')
  const [pinned, setPinned] = useState(a?.pinned ?? false)
  const [email, setEmail] = useState(a?.email ?? false)
  const [whats, setWhats] = useState(false)
  const mailOn = !!mail.data?.enabled

  async function onSave() {
    if (!title.trim() || !body.trim()) return toast.error('Escriba el título y el texto del aviso')
    try {
      const r = (await save.mutateAsync({ id: a?.id, title, body, pinned, email: email && mailOn })) as { id: string }
      toast.success(a ? 'Aviso actualizado' : 'Aviso publicado', email && mailOn && !a?.email ? 'El correo sale en los próximos minutos.' : 'Ya se ve en Mi aula.')
      if (email && mailOn && !a?.email) void mailNow().catch(() => null)
      if (whats) onShare({ id: r.id, subject_id: subjectId, title, body, pinned, email, created_at: new Date().toISOString() })
      onClose()
    } catch (e) {
      toast.error('No se pudo guardar', (e as Error).message)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={a ? 'Editar aviso' : 'Nuevo aviso'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void onSave()} disabled={save.isPending}>
            <Send className="size-4" /> {a ? 'Guardar' : 'Publicar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Título" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Examen del segundo parcial" autoFocus />
        <Textarea label="Texto" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={5} placeholder="Será el lunes 15 a las 19:00 en el aula 204. Traigan calculadora." />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="size-4 accent-[#1F3864]" /> Fijar arriba
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={email && mailOn} disabled={!mailOn || a?.email} onChange={(e) => setEmail(e.target.checked)} className="mt-0.5 size-4 accent-[#1F3864]" />
          <span>
            Enviar también por correo a los estudiantes
            {!mailOn && <span className="block text-xs text-ink-soft">Los correos están apagados: actívelos en Configuración → Correos.</span>}
            {a?.email && <span className="block text-xs text-ink-soft">Este aviso ya se envió por correo.</span>}
          </span>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={whats} onChange={(e) => setWhats(e.target.checked)} className="size-4 accent-[#1F3864]" /> Abrir WhatsApp para compartirlo en el grupo
        </label>
      </div>
    </Modal>
  )
}
