import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { friendlyError, supabase } from '../supabase'

/**
 * Yaguar UAP · comunicación (0039): avisos del curso, consultas privadas estudiante ↔ docente
 * y notificaciones del panel.
 */
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(friendlyError(error.message))
  return data as T
}
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendlyError(res.error.message))
  return res.data
}

// ---------------------------------------------------------------- Avisos
export interface Announcement {
  id: string
  subject_id: string
  title: string
  body: string
  pinned: boolean
  email: boolean
  created_at: string
}
export const useAnnouncements = (subjectId: string) =>
  useQuery({
    queryKey: ['announcements', subjectId],
    queryFn: async () =>
      (check(
        await supabase.from('announcements').select('id, subject_id, title, body, pinned, email, created_at').eq('subject_id', subjectId).order('pinned', { ascending: false }).order('created_at', { ascending: false }),
      ) as Announcement[]) ?? [],
  })
export function useSaveAnnouncement(subjectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (a: { id?: string; title: string; body: string; pinned: boolean; email: boolean }) => {
      const row = { subject_id: subjectId, title: a.title.trim(), body: a.body.trim(), pinned: a.pinned, email: a.email, updated_at: new Date().toISOString() }
      if (a.id) return check(await supabase.from('announcements').update(row).eq('id', a.id).select('id').single())
      return check(await supabase.from('announcements').insert(row).select('id').single())
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['announcements', subjectId] }),
  })
}
export function useDeleteAnnouncement(subjectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => check(await supabase.from('announcements').delete().eq('id', id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['announcements', subjectId] }),
  })
}

// ---------------------------------------------------------------- Consultas
export interface InboxThread {
  subject_id: string
  student_id: string
  subject_code: string
  parallel: string
  name: string
  code: string
  last_at: string
  last_body: string
  last_from_teacher: boolean
  unread: number
}
export interface Message {
  id: string
  from_teacher: boolean
  body: string
  created_at: string
  read_at: string | null
}
export const useInbox = (subjectId?: string) =>
  useQuery({ queryKey: ['inbox', subjectId ?? 'all'], queryFn: () => rpc<InboxThread[]>('inbox', { p_subject: subjectId ?? null }), refetchInterval: 60_000 })
export const useThread = (subjectId: string, studentId: string | null) => {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['thread', subjectId, studentId],
    enabled: !!studentId,
    refetchInterval: 20_000,
    queryFn: async () => {
      const r = await rpc<Message[]>('thread', { p_subject: subjectId, p_student: studentId })
      void qc.invalidateQueries({ queryKey: ['inbox'] })
      void qc.invalidateQueries({ queryKey: ['teacher-feed'] })
      return r
    },
  })
}
export function useReply(subjectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { student: string; body: string }) => rpc<string>('reply_message', { p_subject: subjectId, p_student: v.student, p_body: v.body }),
    onSuccess: (_, v) => {
      void qc.invalidateQueries({ queryKey: ['thread', subjectId, v.student] })
      void qc.invalidateQueries({ queryKey: ['inbox'] })
    },
  })
}

// ---------------------------------------------------------------- Notificaciones del docente
export interface TeacherEvent {
  type: 'submission' | 'leave' | 'message' | 'locked' | 'redemption'
  ref: string
  subject_id: string | null
  subject_code: string | null
  who: string
  title: string
  at: string
}
export const useTeacherFeed = () => useQuery({ queryKey: ['teacher-feed'], queryFn: () => rpc<TeacherEvent[]>('teacher_feed', { p_days: 14 }), refetchInterval: 60_000 })

// ---------------------------------------------------------------- Mi aula
type PortalErr = { ok: false; error: 'code' | 'ru' | 'ci' | 'locked' }
export interface PortalEvent {
  type: 'announcement' | 'task' | 'grade' | 'leave' | 'message'
  ref: string
  title: string
  detail: string | null
  at: string
}
export interface PortalFeed {
  ok: true
  announcements: { id: string; title: string; body: string; pinned: boolean; created_at: string }[]
  unread_messages: number
  events: PortalEvent[]
}
export const portalFeed = (code: string, ru: string, ci: string) => rpc<PortalFeed | PortalErr>('portal_feed', { p_code: code, p_ru: ru, p_ci: ci || null })
export const portalMessages = (code: string, ru: string, ci: string) =>
  rpc<{ ok: true; messages: Message[] } | PortalErr>('portal_messages', { p_code: code, p_ru: ru, p_ci: ci || null })
export const portalSendMessage = (code: string, ru: string, ci: string, body: string) =>
  rpc<{ ok: true } | { ok: false; error: 'code' | 'ru' | 'ci' | 'locked' | 'empty' | 'long' | 'too_many' }>('portal_send_message', { p_code: code, p_ru: ru, p_ci: ci || null, p_body: body })

/** «Ya visto» por navegador: fecha de la última vez que se abrieron las novedades. */
export function seenAt(key: string) {
  try {
    return localStorage.getItem(`yq-seen-${key}`) ?? ''
  } catch {
    return ''
  }
}
export function markSeen(key: string) {
  try {
    localStorage.setItem(`yq-seen-${key}`, new Date().toISOString())
  } catch {
    /* sin almacenamiento */
  }
}

/** Enlace para compartir un texto por WhatsApp (el docente elige el grupo). */
export const whatsappUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`
