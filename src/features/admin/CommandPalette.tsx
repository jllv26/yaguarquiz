import { AnimatePresence, motion } from 'framer-motion'
import { CornerDownLeft, GraduationCap, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { courseLabel, periodLabel, useCourse } from './course'
import { ALL_NAV } from './nav'

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

interface Cmd {
  id: string
  label: string
  hint: string
  icon: typeof Search
  run: () => void
  text: string
}

/**
 * Búsqueda rápida (Ctrl+K o ⌘K): ir a cualquier pantalla o cambiar de curso sin usar el ratón.
 */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const { courses, setCourse } = useCourse()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const [lastOpen, setLastOpen] = useState(open)
  if (open !== lastOpen) {
    setLastOpen(open)
    if (open) {
      setQ('')
      setSel(0)
    }
  }

  const cmds = useMemo<Cmd[]>(
    () => [
      ...ALL_NAV.map((n) => ({
        id: n.to,
        label: n.label,
        hint: n.group,
        icon: n.icon,
        text: norm(`${n.label} ${n.group} ${n.keywords ?? ''}`),
        run: () => navigate(n.to),
      })),
      ...courses.map((c) => ({
        id: `c-${c.id}`,
        label: `${courseLabel(c)} — ${c.name}`,
        hint: `Cambiar de curso · ${periodLabel(c)}`,
        icon: GraduationCap,
        text: norm(`${c.code} ${c.name} ${c.parallel} ${c.career ?? ''} curso asignatura`),
        run: () => setCourse(c.id),
      })),
    ],
    [courses, navigate, setCourse],
  )
  const list = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean)
    return cmds.filter((c) => words.every((w) => c.text.includes(w))).slice(0, 12)
  }, [cmds, q])

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 30)
  }, [open])

  function pick(c: Cmd | undefined) {
    if (!c) return
    c.run()
    onClose()
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-[#0d1a33]/45" onClick={onClose} aria-hidden />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Búsqueda rápida"
            initial={{ y: -8, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -8, opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="relative w-full max-w-lg overflow-hidden rounded-xl border border-line bg-surface-2 shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search className="size-4 text-ink-soft" aria-hidden />
              <input
                ref={input}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value)
                  setSel(0)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setSel((s) => Math.min(s + 1, list.length - 1))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setSel((s) => Math.max(s - 1, 0))
                  } else if (e.key === 'Enter') pick(list[sel])
                  else if (e.key === 'Escape') onClose()
                }}
                placeholder="Ir a… (asistencia, libreta, ICOM261…)"
                className="no-ring h-12 flex-1 bg-transparent text-sm outline-none"
                aria-label="Buscar pantalla o curso"
                role="combobox"
                aria-expanded="true"
                aria-controls="cmd-list"
              />
              <kbd className="rounded border border-line px-1.5 py-0.5 text-[10px] text-ink-soft">Esc</kbd>
            </div>
            <ul id="cmd-list" role="listbox" className="max-h-80 overflow-y-auto p-1.5">
              {list.map((c, i) => (
                <li key={c.id} role="option" aria-selected={i === sel}>
                  <button
                    type="button"
                    onMouseEnter={() => setSel(i)}
                    onClick={() => pick(c)}
                    className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm', i === sel ? 'bg-[#1F3864] text-white' : 'text-ink')}
                  >
                    <c.icon className="size-4 shrink-0 opacity-80" />
                    <span className="min-w-0 flex-1 truncate">{c.label}</span>
                    <span className={cn('shrink-0 text-xs', i === sel ? 'text-white/75' : 'text-ink-soft')}>{c.hint}</span>
                    {i === sel && <CornerDownLeft className="size-3.5 shrink-0" />}
                  </button>
                </li>
              ))}
              {!list.length && <li className="px-3 py-6 text-center text-sm text-ink-soft">Sin resultados.</li>}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
