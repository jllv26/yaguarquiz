import { AnimatePresence, motion } from 'framer-motion'
import { Check, ChevronsUpDown, Hourglass, Loader2, LogOut, Menu, Moon, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Search, Sun, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { BRAND } from '../../lib/brand'
import { cn } from '../../lib/cn'
import { FormalContext } from '../../lib/formal'
import { useTheme } from '../../lib/theme'
import { useAuth } from '../auth/AuthProvider'
import { CommandPalette } from './CommandPalette'
import { courseLabel, CourseProvider, periodLabel, useCourse, type CourseOption } from './course'
import { MOBILE_TABS, NAV_GROUPS, type NavEntry } from './nav'
import { NotificationBell, useNavBadges } from './NotificationBell'
import { OfflineBanner } from './OfflineBanner'

const NAVY = '#16294A'
const COLLAPSE_KEY = 'yq-nav-collapsed'

/** Panel del docente (Yaguar UAP): estilo formal e institucional, con el curso como eje. */
export function AdminLayout() {
  const { loading, session, teacher, signOut } = useAuth()

  // estilo formal en toda la página (también en las ventanas que se abren encima)
  useEffect(() => {
    document.documentElement.classList.add('formal')
    return () => document.documentElement.classList.remove('formal')
  }, [])

  if (loading) return <FullScreenLoader />
  if (!session) return <Navigate to="/admin/login" replace />
  if (!teacher || !teacher.approved) return <PendingApproval email={session.user.email ?? ''} onSignOut={signOut} />

  return (
    <FormalContext.Provider value>
      <CourseProvider>
        <Shell name={teacher.full_name || 'Docente'} email={teacher.email} onSignOut={signOut} />
      </CourseProvider>
    </FormalContext.Provider>
  )
}

function Shell({ name, email, onSignOut }: { name: string; email: string; onSignOut: () => Promise<void> }) {
  const loc = useLocation()
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1'
    } catch {
      return false
    }
  })
  const [drawer, setDrawer] = useState(false)
  const [palette, setPalette] = useState(false)
  const [lastPath, setLastPath] = useState(loc.pathname)
  if (loc.pathname !== lastPath) {
    setLastPath(loc.pathname)
    setDrawer(false)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1')
      } catch {
        /* sin almacenamiento */
      }
      return !c
    })

  return (
    <div className="flex min-h-dvh bg-surface">
      {/* Menú lateral (escritorio) */}
      <aside
        className={cn('sticky top-0 hidden h-dvh shrink-0 flex-col text-white transition-[width] duration-200 lg:flex', collapsed ? 'w-[72px]' : 'w-[264px]')}
        style={{ background: NAVY }}
        aria-label="Menú del panel"
      >
        <SidebarContent collapsed={collapsed} name={name} email={email} onSignOut={onSignOut} onToggle={toggleCollapsed} />
      </aside>

      {/* Menú del celular (cajón) */}
      <AnimatePresence>
        {drawer && (
          <motion.div className="fixed inset-0 z-40 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} aria-hidden />
            <motion.aside
              className="absolute inset-y-0 left-0 flex w-[86%] max-w-[300px] flex-col text-white shadow-2xl"
              style={{ background: NAVY }}
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.22 }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={{ left: 0.4, right: 0 }}
              onDragEnd={(_, i) => i.offset.x < -80 && setDrawer(false)}
              aria-label="Menú del panel"
            >
              <button onClick={() => setDrawer(false)} className="absolute right-3 top-4 rounded-md p-1.5 text-white/70 hover:bg-white/10" aria-label="Cerrar menú">
                <X className="size-5" />
              </button>
              <SidebarContent collapsed={false} name={name} email={email} onSignOut={onSignOut} />
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra superior */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface-2/95 px-3 backdrop-blur sm:px-5">
          <button onClick={() => setDrawer(true)} className="rounded-md p-2 text-ink-soft hover:bg-ink/5 lg:hidden" aria-label="Abrir menú">
            <Menu className="size-5" />
          </button>
          <div className="min-w-0 flex-1 lg:hidden">
            <CourseSelector compact />
          </div>
          <div className="hidden flex-1 lg:block" />
          <button
            onClick={() => setPalette(true)}
            className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-sm text-ink-soft hover:border-ink/25 sm:min-w-56"
            aria-label="Buscar (Ctrl+K)"
          >
            <Search className="size-4" />
            <span className="hidden flex-1 text-left sm:inline">Buscar…</span>
            <kbd className="hidden rounded border border-line px-1.5 text-[10px] sm:inline">Ctrl K</kbd>
          </button>
          <NotificationBell />
          <ThemeButton />
        </header>

        <OfflineBanner />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-5 sm:px-6 lg:pb-10 lg:pt-7">
          <motion.div key={loc.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: 'easeOut' }}>
            <Outlet />
          </motion.div>
        </main>

        {/* Barra inferior (celular) */}
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-surface-2 pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Accesos rápidos">
          {MOBILE_TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-[#1F3864] dark:text-sky-200' : 'text-ink-soft')}
            >
              {({ isActive }) => (
                <>
                  <span className={cn('grid h-7 w-12 place-items-center rounded-full', isActive && 'bg-[#1F3864]/10 dark:bg-white/10')}>
                    <t.icon className="size-5" />
                  </span>
                  {t.label}
                </>
              )}
            </NavLink>
          ))}
          <button onClick={() => setDrawer(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-ink-soft">
            <span className="grid h-7 w-12 place-items-center">
              <MoreHorizontal className="size-5" />
            </span>
            Más
          </button>
        </nav>
      </div>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  )
}

function SidebarContent({
  collapsed,
  name,
  email,
  onSignOut,
  onToggle,
}: {
  collapsed: boolean
  name: string
  email: string
  onSignOut: () => Promise<void>
  onToggle?: () => void
}) {
  const badges = useNavBadges()
  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex items-center gap-3 px-4 pb-4 pt-5', collapsed && 'justify-center px-2')}>
        <img src={BRAND.logoColor} alt="Escudo UAP" className="size-10 shrink-0 rounded-md bg-white object-contain p-0.5" />
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <p className="text-[15px] font-bold tracking-tight">
              Yaguar <span className="text-[#C9A23A]">UAP</span>
            </p>
            <p className="truncate text-[11px] text-white/60">Universidad Amazónica de Pando</p>
          </div>
        )}
      </div>

      {!collapsed && (
        <div className="px-3 pb-3">
          <CourseSelector />
        </div>
      )}

      <nav className="scrollbar-thin flex-1 overflow-y-auto px-2 pb-3">
        {NAV_GROUPS.map((g) => (
          <div key={g.title} className="mt-3 first:mt-0">
            {collapsed ? (
              <div className="mx-3 my-2 border-t border-white/10" />
            ) : (
              <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-white/45">{g.title}</p>
            )}
            {g.items.map((it) => (
              <SideLink key={it.to} item={it} collapsed={collapsed} badge={badges[it.to] ?? 0} />
            ))}
          </div>
        ))}
      </nav>

      <div className={cn('border-t border-white/10 p-3', collapsed && 'flex flex-col items-center gap-2 px-2')}>
        {!collapsed && (
          <div className="mb-2 px-1">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-white/55">{email}</p>
          </div>
        )}
        <div className={cn('flex gap-1', collapsed && 'flex-col')}>
          <button onClick={() => void onSignOut()} className="flex flex-1 items-center justify-center gap-2 rounded-md px-2 py-2 text-sm text-white/80 hover:bg-white/10" title="Cerrar sesión">
            <LogOut className="size-4" /> {!collapsed && 'Salir'}
          </button>
          {onToggle && (
            <button onClick={onToggle} className="rounded-md p-2 text-white/70 hover:bg-white/10" title={collapsed ? 'Expandir menú' : 'Contraer menú'} aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}>
              {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function SideLink({ item, collapsed, badge = 0 }: { item: NavEntry; collapsed: boolean; badge?: number }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        cn(
          'relative my-0.5 flex items-center gap-3 rounded-md px-3 py-2 text-[13.5px] transition-colors',
          collapsed && 'justify-center px-0',
          isActive ? 'bg-white/[0.12] font-semibold text-white' : 'text-white/75 hover:bg-white/[0.07] hover:text-white',
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-[#C9A23A]" aria-hidden />}
          <item.icon className="size-[18px] shrink-0" />
          {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
          {badge > 0 && (
            <span
              className={cn('grid min-w-5 place-items-center rounded-full bg-[#C9A23A] px-1.5 text-[10.5px] font-bold leading-5 text-[#16294A]', collapsed && 'absolute right-2 top-1 min-w-4 px-1 leading-4')}
              aria-label={`${badge} pendientes`}
            >
              {badge}
            </span>
          )}
        </>
      )}
    </NavLink>
  )
}

/** Selector del curso de trabajo (asignatura + paralelo), agrupado por período. */
function CourseSelector({ compact = false }: { compact?: boolean }) {
  const { courses, course, setCourse, loading } = useCourse()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const groups = courses.reduce<Record<string, CourseOption[]>>((a, c) => {
    const k = periodLabel(c)
    ;(a[k] ??= []).push(c)
    return a
  }, {})

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={cn(
          'flex w-full items-center gap-2 rounded-lg text-left',
          compact ? 'h-9 px-2 text-ink hover:bg-ink/5' : 'border border-white/15 bg-white/[0.06] px-3 py-2 hover:bg-white/[0.1]',
        )}
      >
        <span className="min-w-0 flex-1">
          {!compact && <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-white/50">Curso</span>}
          <span className={cn('block truncate font-semibold', compact ? 'text-sm' : 'text-[13.5px]')}>
            {loading ? 'Cargando…' : course ? courseLabel(course) : 'Sin cursos'}
          </span>
          {!compact && course && <span className="block truncate text-xs text-white/60">{course.name}</span>}
        </span>
        <ChevronsUpDown className={cn('size-4 shrink-0', compact ? 'text-ink-soft' : 'text-white/60')} />
      </button>
      {open && courses.length > 0 && (
        <div
          role="listbox"
          className={cn(
            'absolute z-50 mt-1 max-h-[60vh] overflow-y-auto rounded-lg border border-line bg-surface-2 p-1 text-ink shadow-xl',
            compact ? 'left-0 w-[min(88vw,340px)]' : 'inset-x-0',
          )}
        >
          {Object.entries(groups).map(([g, cs]) => (
            <div key={g}>
              <p className="px-2.5 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-soft">{g}</p>
              {cs.map((c) => (
                <button
                  key={c.id}
                  role="option"
                  aria-selected={course?.id === c.id}
                  onClick={() => {
                    setCourse(c.id)
                    setOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-ink/5"
                >
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: c.theme_color ?? '#1F3864' }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{courseLabel(c)}</span>
                    <span className="block truncate text-xs text-ink-soft">
                      {c.name} · {c.students} est.
                    </span>
                  </span>
                  {course?.id === c.id && <Check className="size-4 text-[#1F3864] dark:text-sky-300" />}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function ThemeButton() {
  const { theme, toggle } = useTheme()
  return (
    <button onClick={toggle} className="rounded-md p-2 text-ink-soft hover:bg-ink/5" aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'} title={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}>
      {theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  )
}

function FullScreenLoader() {
  return (
    <div className="grid min-h-dvh place-items-center bg-surface">
      <Loader2 className="size-8 animate-spin text-[#1F3864]" aria-label="Cargando" />
    </div>
  )
}

function PendingApproval({ email, onSignOut }: { email: string; onSignOut: () => Promise<void> }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-surface px-4">
      <div className="w-full max-w-md rounded-xl border border-line bg-surface-2 p-8 text-center shadow-sm">
        <Hourglass className="mx-auto mb-3 size-10 text-[#C9A23A]" />
        <h1 className="text-xl font-bold">Cuenta pendiente de aprobación</h1>
        <p className="mt-3 text-sm text-ink-soft">
          Su cuenta <strong className="text-ink">{email}</strong> fue creada. El administrador de {BRAND.appName} debe aprobarla antes de que pueda usar el
          panel.
        </p>
        <FormalContext.Provider value>
          <Button variant="secondary" className="mt-6" onClick={() => void onSignOut()}>
            <LogOut className="size-4" /> Cerrar sesión
          </Button>
        </FormalContext.Provider>
      </div>
    </div>
  )
}
