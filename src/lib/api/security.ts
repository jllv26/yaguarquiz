import { supabase } from '../supabase'

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}

export interface AccessFailure {
  student_id: string
  code: string
  name: string
  fails: number
  last_at: string
  sources: string
  locked: boolean
}
export const accessFailuresRecent = (hours = 72) => rpc<AccessFailure[]>('access_failures_recent', { p_hours: hours })
export const unlockStudentAccess = (student: string) => rpc<number>('unlock_student_access', { p_student: student })

export interface ClientError {
  message: string
  path: string | null
  times: number
  last_at: string
  first_at: string
  detail: string | null
}
export const clientErrorsRecent = (days = 7) => rpc<ClientError[]>('client_errors_recent', { p_days: days })

export interface GradebookStatus {
  closed_at: string | null
  log: { action: 'close' | 'reopen'; reason: string | null; at: string }[]
}
export const gradebookStatus = (subject: string) => rpc<GradebookStatus | null>('gradebook_status', { p_subject: subject })
export const setGradebookClosed = (subject: string, closed: boolean, reason?: string) =>
  rpc<string | null>('set_gradebook_closed', { p_subject: subject, p_closed: closed, p_reason: reason ?? null })

export const studentDataExport = (student: string) => rpc<Record<string, unknown>>('student_data_export', { p_student: student })

/** Descarga los datos de un estudiante como archivo JSON (para entregárselos si los pide). */
export async function downloadStudentData(student: string, code: string) {
  const data = await studentDataExport(student)
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `datos_${code.replace(/[^\w-]/g, '_')}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

// ---------------------------------------------------------------------
// Cierre de gestión y limpieza de privacidad (0043)
export type CleanupCategory = 'messages' | 'submissions' | 'leaves' | 'announcements' | 'redemptions' | 'logs' | 'contacts'
export interface ClosingOverview {
  closed_at: string | null
  has_plan: boolean
  students: number
  pending: { ungraded: number; open_details: number; unpublished: number; leaves: number; redemptions: number; messages: number }
  cleanup: Record<CleanupCategory, number>
  log: { at: string; categories: CleanupCategory[]; counts: Partial<Record<CleanupCategory, number>> }[]
}
export const closingOverview = (subject: string) => rpc<ClosingOverview>('closing_overview', { p_subject: subject })
export const privacyCleanup = (subject: string, categories: CleanupCategory[], confirm: string) =>
  rpc<Partial<Record<CleanupCategory, number>>>('privacy_cleanup', { p_subject: subject, p_categories: categories, p_confirm: confirm })
