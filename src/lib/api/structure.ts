import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { friendlyError, supabase } from '../supabase'

/**
 * Yaguar UAP · Fase 1: estructura académica completa de una asignatura
 * (parciales con fechas, rubros con tipo, detalles con puntaje y fecha límite, horario y feriados).
 */

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(friendlyError(error.message))
  return data as T
}
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendlyError(res.error.message))
  return res.data
}

export type ItemKind = 'activity' | 'attendance' | 'extra'
export const KIND_LABEL: Record<ItemKind, string> = { activity: 'Actividad', attendance: 'Asistencia', extra: 'Puntos extra' }

export interface Term {
  term: number
  name: string | null
  starts_on: string | null
  ends_on: string | null
}
export interface Detail {
  id: string
  item_id: string
  title: string
  description: string | null
  max_points: number
  due_at: string | null
  closed: boolean
  allow_submission: boolean
  sort_order: number
}
export interface StructureItem {
  id: string
  term: number
  category: string
  weight: number
  source: 'yaguarquiz' | 'manual'
  kind: ItemKind
  description: string | null
  sort_order: number
  grading_details: Detail[]
}
export interface ScheduleRow {
  id?: string
  weekday: number
  starts_at: string
  ends_at: string
  room: string | null
}
export interface CalendarEvent {
  id: string
  subject_id: string | null
  starts_on: string
  ends_on: string | null
  title: string
  kind: 'holiday' | 'event'
  cancels_class: boolean
}
export interface Structure {
  planId: string | null
  passMark: number
  terms: Term[]
  items: StructureItem[]
  schedule: ScheduleRow[]
  events: CalendarEvent[]
}

export const WEEKDAYS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
export const TERM_NAME = (t: number) => `${['', 'Primer', 'Segundo', 'Tercer', 'Cuarto', 'Quinto', 'Sexto'][t] ?? t + '°'} parcial`

const key = (subjectId: string) => ['structure', subjectId] as const

export function useStructure(subjectId: string) {
  return useQuery({
    queryKey: key(subjectId),
    enabled: !!subjectId,
    queryFn: async (): Promise<Structure> => {
      const [plan, terms, schedule, events] = await Promise.all([
        supabase
          .from('grading_plans')
          .select('id, pass_mark, grading_items(id, term, category, weight, source, kind, description, sort_order, grading_details(*))')
          .eq('subject_id', subjectId)
          .maybeSingle(),
        supabase.from('grading_terms').select('term, name, starts_on, ends_on').eq('subject_id', subjectId).order('term'),
        supabase.from('class_schedules').select('id, weekday, starts_at, ends_at, room').eq('subject_id', subjectId).order('weekday').order('starts_at'),
        supabase.from('calendar_events').select('*').or(`subject_id.eq.${subjectId},subject_id.is.null`).order('starts_on'),
      ])
      const p = check(plan) as { id: string; pass_mark: number; grading_items: StructureItem[] } | null
      const items = [...(p?.grading_items ?? [])]
        .map((i) => ({ ...i, grading_details: [...(i.grading_details ?? [])].sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, 'es', { numeric: true })) }))
        .sort((a, b) => a.term - b.term || a.sort_order - b.sort_order)
      return {
        planId: p?.id ?? null,
        passMark: Number(p?.pass_mark ?? 51),
        terms: (check(terms) as Term[]) ?? [],
        items,
        schedule: ((check(schedule) as ScheduleRow[]) ?? []).map((r) => ({ ...r, starts_at: r.starts_at.slice(0, 5), ends_at: r.ends_at.slice(0, 5) })),
        events: (check(events) as CalendarEvent[]) ?? [],
      }
    },
  })
}

function useInvalidate(subjectId: string) {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: key(subjectId) })
    void qc.invalidateQueries({ queryKey: ['gradebook', subjectId] })
    void qc.invalidateQueries({ queryKey: ['plan', subjectId] })
    void qc.invalidateQueries({ queryKey: ['detail-scores'] })
  }
}

export function useSaveTerms(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({ mutationFn: (terms: Term[]) => rpc<number>('save_terms', { p_subject: subjectId, p_terms: terms }), onSuccess: inv })
}

export function useSaveSchedule(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({
    mutationFn: (rows: ScheduleRow[]) => rpc<number>('save_schedule', { p_subject: subjectId, p_rows: rows.map(({ weekday, starts_at, ends_at, room }) => ({ weekday, starts_at, ends_at, room })) }),
    onSuccess: inv,
  })
}

export type DetailInput = Partial<Omit<Detail, 'id'>> & { id?: string; item_id: string; title: string; max_points: number }
export function useSaveDetail(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({
    mutationFn: async (d: DetailInput) => {
      const row = {
        item_id: d.item_id,
        title: d.title.trim(),
        description: d.description?.trim() || null,
        max_points: d.max_points,
        due_at: d.due_at || null,
        allow_submission: d.allow_submission ?? false,
        ...(d.sort_order !== undefined ? { sort_order: d.sort_order } : {}),
      }
      if (d.id) return check(await supabase.from('grading_details').update(row).eq('id', d.id).select('id').single())
      return check(await supabase.from('grading_details').insert(row).select('id').single())
    },
    onSuccess: inv,
  })
}

export function useDeleteDetail(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({ mutationFn: async (id: string) => check(await supabase.from('grading_details').delete().eq('id', id)), onSuccess: inv })
}

export function useReorderDetails(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({
    mutationFn: async (ids: string[]) => {
      for (const [i, id] of ids.entries()) check(await supabase.from('grading_details').update({ sort_order: i + 1 }).eq('id', id))
    },
    onSuccess: inv,
  })
}

export interface DetailScore {
  student_id: string
  points: number | null
  status: 'graded' | 'missing' | 'excused'
  feedback: string | null
  submitted_at: string | null
  updated_at: string
}
export const useDetailScores = (detailId: string | null) =>
  useQuery({
    queryKey: ['detail-scores', detailId],
    enabled: !!detailId,
    queryFn: async () => (check(await supabase.from('detail_scores').select('student_id, points, status, feedback, submitted_at, updated_at').eq('detail_id', detailId!)) as DetailScore[]) ?? [],
  })

export type ScoreInput = { student_id: string; points?: number | null; status: 'graded' | 'missing' | 'excused' | 'clear'; feedback?: string | null }
export function useSaveDetailScores(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({ mutationFn: (v: { detailId: string; rows: ScoreInput[] }) => rpc<number>('save_detail_scores', { p_detail: v.detailId, p_rows: v.rows }), onSuccess: inv })
}

export function useCloseDetail(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({ mutationFn: (v: { detailId: string; closed: boolean }) => rpc<number>('close_detail', { p_detail: v.detailId, p_closed: v.closed }), onSuccess: inv })
}

export interface CopyOptions {
  details: boolean
  topics: boolean
  schedule: boolean
  dates: boolean
}
export function useCopyStructure(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({
    mutationFn: (v: { from: string; options: CopyOptions }) =>
      rpc<{ items: number; details: number; topics: number; schedule: number }>('copy_subject_structure', { p_from: v.from, p_to: subjectId, p_options: v.options }),
    onSuccess: inv,
  })
}

export function useSaveEvent(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({
    mutationFn: async (e: Partial<CalendarEvent> & { starts_on: string; title: string }) => {
      const row = {
        subject_id: e.subject_id ?? null,
        starts_on: e.starts_on,
        ends_on: e.ends_on || null,
        title: e.title.trim(),
        kind: e.kind ?? 'holiday',
        cancels_class: e.cancels_class ?? true,
      }
      if (e.id) return check(await supabase.from('calendar_events').update(row).eq('id', e.id))
      return check(await supabase.from('calendar_events').insert(row))
    },
    onSuccess: inv,
  })
}
export function useDeleteEvent(subjectId: string) {
  const inv = useInvalidate(subjectId)
  return useMutation({ mutationFn: async (id: string) => check(await supabase.from('calendar_events').delete().eq('id', id)), onSuccess: inv })
}

export interface AuditRow {
  id: number
  student_id: string | null
  label: string
  old_points: number | null
  new_points: number | null
  old_status: string | null
  new_status: string | null
  created_at: string
  students: { university_code: string; last_names: string; first_names: string } | null
}
export const useAudit = (subjectId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['audit', subjectId],
    enabled: !!subjectId && enabled,
    queryFn: async () =>
      (check(
        await supabase
          .from('grade_audit')
          .select('id, student_id, label, old_points, new_points, old_status, new_status, created_at, students(university_code, last_names, first_names)')
          .eq('subject_id', subjectId)
          .order('created_at', { ascending: false })
          .limit(300),
      ) as unknown as AuditRow[]) ?? [],
  })

/** Clases de la asignatura entre dos fechas: según el horario, sin los días con feriado/evento que suspende clases. */
export function classDates(schedule: ScheduleRow[], events: CalendarEvent[], from: string, to: string) {
  const out: { date: string; weekday: number; starts_at: string; ends_at: string; cancelled: CalendarEvent | null }[] = []
  if (!from || !to) return out
  const d = new Date(`${from}T12:00:00`)
  const end = new Date(`${to}T12:00:00`)
  while (d <= end) {
    const iso = d.toISOString().slice(0, 10)
    const wd = ((d.getDay() + 6) % 7) + 1
    for (const s of schedule.filter((x) => x.weekday === wd)) {
      const ev = events.find((e) => e.cancels_class && iso >= e.starts_on && iso <= (e.ends_on ?? e.starts_on)) ?? null
      out.push({ date: iso, weekday: wd, starts_at: s.starts_at, ends_at: s.ends_at, cancelled: ev })
    }
    d.setDate(d.getDate() + 1)
  }
  return out
}
