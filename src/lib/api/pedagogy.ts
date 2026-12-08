import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { friendlyError, supabase } from '../supabase'

/** Yaguar UAP · competencias y gamificación (0041). */
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(friendlyError(error.message))
  return data as T
}
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(friendlyError(res.error.message))
  return res.data
}

// ---------------------------------------------------------------- Competencias
export function useCompetencyMutations(subjectId: string) {
  const qc = useQueryClient()
  const inv = () => qc.invalidateQueries({ queryKey: ['gradebook', subjectId] })
  return {
    save: useMutation({
      mutationFn: async (c: { id?: string; code: string; description: string; sort_order?: number }) => {
        const row = { subject_id: subjectId, code: c.code.trim(), description: c.description.trim(), ...(c.sort_order !== undefined ? { sort_order: c.sort_order } : {}) }
        if (c.id) return check(await supabase.from('competencies').update(row).eq('id', c.id))
        return check(await supabase.from('competencies').insert(row))
      },
      onSuccess: inv,
    }),
    remove: useMutation({ mutationFn: async (id: string) => check(await supabase.from('competencies').delete().eq('id', id)), onSuccess: inv }),
    /** marca o desmarca una evidencia (rubro, detalle o actividad) */
    link: useMutation({
      mutationFn: async (v: { competency: string; target: { item_id?: string; detail_id?: string; session_id?: string }; on: boolean }) => {
        const [col, val] = Object.entries(v.target)[0] as [string, string]
        if (v.on) return check(await supabase.from('competency_links').insert({ competency_id: v.competency, [col]: val }))
        return check(await supabase.from('competency_links').delete().eq('competency_id', v.competency).eq(col, val))
      },
      onSuccess: inv,
    }),
  }
}

// ---------------------------------------------------------------- Gamificación
export interface CoinRow {
  student_id: string
  code: string
  name: string
  attended: number
  on_time: number
  full_marks: number
  auto: number
  manual: number
  spent: number
  total: number
  badges: string[]
}
export interface Redemption {
  id: string
  student_id: string
  name: string
  reward: string
  cost: number
  status: 'pending' | 'approved' | 'rejected'
  answer: string | null
  created_at: string
}
export interface CoinsBoard {
  settings: { enabled: boolean; ranking: boolean }
  students: CoinRow[]
  redemptions: Redemption[]
}
export interface Reward {
  id: string
  name: string
  description: string | null
  cost: number
  active: boolean
}
export const BADGES: Record<string, { label: string; emoji: string; hint: string }> = {
  attendance: { label: 'Asistencia perfecta', emoji: '🗓️', hint: 'Asistió a todas las clases (5 o más)' },
  punctual: { label: 'Siempre puntual', emoji: '⏰', hint: '3 o más entregas, todas a tiempo' },
  perfect: { label: 'Nota perfecta', emoji: '🎯', hint: 'Puntaje completo en un trabajo' },
  hundred: { label: '100 monedas', emoji: '🪙', hint: 'Juntó 100 monedas' },
}

export const useCoinsBoard = (subjectId: string) => useQuery({ queryKey: ['coins', subjectId], queryFn: () => rpc<CoinsBoard>('coins_board', { p_subject: subjectId }) })
export const useRewards = (subjectId: string) =>
  useQuery({
    queryKey: ['rewards', subjectId],
    queryFn: async () => (check(await supabase.from('rewards').select('id, name, description, cost, active').eq('subject_id', subjectId).order('cost')) as Reward[]) ?? [],
  })
export function useGamificationMutations(subjectId: string) {
  const qc = useQueryClient()
  const inv = () => {
    void qc.invalidateQueries({ queryKey: ['coins', subjectId] })
    void qc.invalidateQueries({ queryKey: ['rewards', subjectId] })
    void qc.invalidateQueries({ queryKey: ['teacher-feed'] })
  }
  return {
    settings: useMutation({ mutationFn: (v: { enabled: boolean; ranking: boolean }) => rpc('set_gamification', { p_subject: subjectId, p_enabled: v.enabled, p_ranking: v.ranking }), onSuccess: inv }),
    award: useMutation({
      mutationFn: async (v: { students: string[]; amount: number; reason: string }) =>
        check(await supabase.from('coin_awards').insert(v.students.map((s) => ({ subject_id: subjectId, student_id: s, amount: v.amount, reason: v.reason.trim() })))),
      onSuccess: inv,
    }),
    saveReward: useMutation({
      mutationFn: async (r: { id?: string; name: string; description: string; cost: number; active: boolean }) => {
        const row = { subject_id: subjectId, name: r.name.trim(), description: r.description.trim() || null, cost: r.cost, active: r.active }
        if (r.id) return check(await supabase.from('rewards').update(row).eq('id', r.id))
        return check(await supabase.from('rewards').insert(row))
      },
      onSuccess: inv,
    }),
    deleteReward: useMutation({ mutationFn: async (id: string) => check(await supabase.from('rewards').delete().eq('id', id)), onSuccess: inv }),
    decide: useMutation({ mutationFn: (v: { id: string; status: 'approved' | 'rejected'; answer?: string }) => rpc('decide_redemption', { p_id: v.id, p_status: v.status, p_answer: v.answer ?? null }), onSuccess: inv }),
  }
}

// ---------------------------------------------------------------- Mi aula
type PortalErr = { ok: false; error: 'code' | 'ru' | 'ci' | 'locked' }
export interface PortalCoins {
  ok: true
  enabled: boolean
  me?: { attended: number; on_time: number; full_marks: number; auto: number; manual: number; spent: number; total: number; badges: string[] }
  awards?: { amount: number; reason: string; at: string }[]
  rewards?: { id: string; name: string; description: string | null; cost: number }[]
  redemptions?: { reward: string; cost: number; status: 'pending' | 'approved' | 'rejected'; answer: string | null; at: string }[]
  ranking?: { pos: number; name: string; total: number; me: boolean }[] | null
}
export const portalCoins = (code: string, ru: string, ci: string) => rpc<PortalCoins | PortalErr>('portal_coins', { p_code: code, p_ru: ru, p_ci: ci || null })
export const portalRedeem = (code: string, ru: string, ci: string, reward: string) =>
  rpc<{ ok: true; left: number } | { ok: false; error: string }>('portal_redeem', { p_code: code, p_ru: ru, p_ci: ci || null, p_reward: reward })
