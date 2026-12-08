import { useQuery } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { supabase } from '../../lib/supabase'

/** Asignatura (curso) con su período y gestión, para el selector del panel. */
export interface CourseOption {
  id: string
  code: string
  name: string
  parallel: string
  career: string | null
  theme_color: string | null
  portal_code: string | null
  period: string
  year: number
  starts_on: string | null
  ends_on: string | null
  students: number
}

const KEY = 'yq-course'

export function useCourses() {
  return useQuery({
    queryKey: ['courses'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('subjects')
        .select('id, code, name, parallel, career, theme_color, portal_code, enrollments(count), periods(name, starts_on, ends_on, academic_years(year))')
      if (error) throw new Error(error.message)
      type Row = {
        id: string
        code: string
        name: string
        parallel: string
        career: string | null
        theme_color: string | null
        portal_code: string | null
        enrollments: { count: number }[]
        periods: { name: string; starts_on: string | null; ends_on: string | null; academic_years: { year: number } | null } | null
      }
      return ((data ?? []) as unknown as Row[])
        .map(
          (r): CourseOption => ({
            id: r.id,
            code: r.code,
            name: r.name,
            parallel: r.parallel,
            career: r.career,
            theme_color: r.theme_color,
            portal_code: r.portal_code,
            period: r.periods?.name ?? '',
            year: r.periods?.academic_years?.year ?? 0,
            starts_on: r.periods?.starts_on ?? null,
            ends_on: r.periods?.ends_on ?? null,
            students: r.enrollments?.[0]?.count ?? 0,
          }),
        )
        .sort((a, b) => b.year - a.year || (b.starts_on ?? '').localeCompare(a.starts_on ?? '') || a.code.localeCompare(b.code))
    },
  })
}

interface CourseState {
  courses: CourseOption[]
  loading: boolean
  course: CourseOption | null
  setCourse: (id: string | null) => void
}

const Ctx = createContext<CourseState>({ courses: [], loading: true, course: null, setCourse: () => undefined })

function readStored() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** El curso elegido se recuerda en este navegador; si no hay ninguno, se toma el más reciente. */
export function CourseProvider({ children }: { children: ReactNode }) {
  const q = useCourses()
  const [picked, setPicked] = useState<string | null>(readStored)
  const courses = useMemo(() => q.data ?? [], [q.data])
  const course = useMemo(() => courses.find((c) => c.id === picked) ?? courses.find((c) => c.code !== 'DEMO 023') ?? courses[0] ?? null, [courses, picked])
  const setCourse = useCallback((id: string | null) => {
    setPicked(id)
    try {
      if (id) localStorage.setItem(KEY, id)
      else localStorage.removeItem(KEY)
    } catch {
      /* navegador sin almacenamiento */
    }
  }, [])
  const value = useMemo(() => ({ courses, loading: q.isLoading, course, setCourse }), [courses, q.isLoading, course, setCourse])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useCourse = () => useContext(Ctx)

export const courseLabel = (c: CourseOption) => `${c.code} · ${c.parallel}`
/** «II/2026» o «Segundo semestre 2026» (sin repetir el año si el nombre ya lo trae) */
export const periodLabel = (c: CourseOption) => (c.year && !c.period.includes(String(c.year)) ? `${c.period} ${c.year}`.trim() : c.period) || 'Sin período'
