import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { friendlyError, supabase } from '../supabase'

/** Yaguar UAP · Fase 2: asistencia por clase y licencias. */

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(friendlyError(error.message))
  return data as T
}
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendlyError(res.error.message))
  return res.data
}

export type AttStatus = 'present' | 'absent' | 'late' | 'excused'
export const ATT_LABEL: Record<AttStatus, string> = { present: 'Presente', absent: 'Falta', late: 'Atraso', excused: 'Licencia' }

export interface AttClass {
  id: string
  class_date: string
  starts_at: string | null
  ends_at: string | null
  topic: string | null
  attendance_records: { student_id: string; status: AttStatus }[]
}

export const useAttendanceClasses = (subjectId: string) =>
  useQuery({
    queryKey: ['attendance', subjectId],
    enabled: !!subjectId,
    queryFn: async () =>
      ((check(
        await supabase
          .from('attendance_classes')
          .select('id, class_date, starts_at, ends_at, topic, attendance_records(student_id, status)')
          .eq('subject_id', subjectId)
          .order('class_date')
          .order('starts_at'),
      ) as AttClass[]) ?? []).map((c) => ({ ...c, starts_at: c.starts_at?.slice(0, 5) ?? null, ends_at: c.ends_at?.slice(0, 5) ?? null })),
  })

function useInv(subjectId: string) {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['attendance', subjectId] })
    void qc.invalidateQueries({ queryKey: ['leaves', subjectId] })
    void qc.invalidateQueries({ queryKey: ['gradebook', subjectId] })
  }
}

export function useSaveAttendance(subjectId: string) {
  const inv = useInv(subjectId)
  return useMutation({
    mutationFn: (v: { date: string; starts: string | null; ends: string | null; topic?: string | null; rows: { student_id: string; status: AttStatus }[] }) =>
      rpc<string>('save_attendance', { p_subject: subjectId, p_date: v.date, p_starts: v.starts, p_ends: v.ends, p_rows: v.rows, p_topic: v.topic ?? null }),
    // sin internet falla enseguida y la lista se guarda en el dispositivo (ver offlineAttendance)
    networkMode: 'always',
    onSuccess: inv,
  })
}

export function useDeleteClass(subjectId: string) {
  const inv = useInv(subjectId)
  return useMutation({ mutationFn: async (id: string) => check(await supabase.from('attendance_classes').delete().eq('id', id)), onSuccess: inv })
}

export type LeaveKind = 'salud' | 'familiar' | 'trabajo' | 'estudio' | 'otro'
export const LEAVE_KIND: Record<LeaveKind, string> = { salud: 'Salud', familiar: 'Familiar', trabajo: 'Trabajo', estudio: 'Estudio', otro: 'Otro' }
export interface Leave {
  id: string
  student_id: string
  starts_on: string
  ends_on: string | null
  kind: LeaveKind
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  answer: string | null
  created_by: 'teacher' | 'student'
  created_at: string
  students: { university_code: string; last_names: string; first_names: string } | null
}
export const useLeaves = (subjectId: string) =>
  useQuery({
    queryKey: ['leaves', subjectId],
    enabled: !!subjectId,
    queryFn: async () =>
      (check(
        await supabase
          .from('leave_requests')
          .select('id, student_id, starts_on, ends_on, kind, reason, status, answer, created_by, created_at, students(university_code, last_names, first_names)')
          .eq('subject_id', subjectId)
          .order('created_at', { ascending: false }),
      ) as unknown as Leave[]) ?? [],
  })

export function useDecideLeave(subjectId: string) {
  const inv = useInv(subjectId)
  return useMutation({
    mutationFn: (v: { id: string; status: Leave['status']; answer?: string }) => rpc<number>('decide_leave', { p_id: v.id, p_status: v.status, p_answer: v.answer ?? null }),
    onSuccess: inv,
  })
}

export function useCreateLeave(subjectId: string) {
  const inv = useInv(subjectId)
  return useMutation({
    mutationFn: async (v: { student_id: string; starts_on: string; ends_on: string | null; kind: LeaveKind; reason: string; approve: boolean }) => {
      const row = check(
        await supabase
          .from('leave_requests')
          .insert({ subject_id: subjectId, student_id: v.student_id, starts_on: v.starts_on, ends_on: v.ends_on || null, kind: v.kind, reason: v.reason.trim() })
          .select('id')
          .single(),
      ) as { id: string }
      if (v.approve) await rpc<number>('decide_leave', { p_id: row.id, p_status: 'approved', p_answer: null })
      return row.id
    },
    onSuccess: inv,
  })
}
