import { useQuery } from '@tanstack/react-query'
import { Copy } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Field'
import { Modal } from '../../components/ui/Modal'
import { useToast } from '../../components/ui/Toast'
import { useCopyStructure, type CopyOptions } from '../../lib/api/structure'
import { supabase } from '../../lib/supabase'

interface Opt {
  id: string
  code: string
  name: string
  parallel: string
  periods: { name: string; academic_years: { year: number } | null } | null
  grading_plans: { id: string } | null
}

/** Copia el plan, los parciales y los detalles de otra asignatura (para empezar una materia nueva en un clic). */
export function CopyStructureModal({ open, onClose, subjectId }: { open: boolean; onClose: () => void; subjectId: string }) {
  const toast = useToast()
  const copy = useCopyStructure(subjectId)
  const [from, setFrom] = useState('')
  const [opts, setOpts] = useState<CopyOptions>({ details: true, topics: false, schedule: false, dates: false })
  const subjects = useQuery({
    queryKey: ['subjects-with-plan'],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('subjects')
        .select('id, code, name, parallel, periods(name, academic_years(year)), grading_plans(id)')
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data as unknown as Opt[]).filter((s) => s.id !== subjectId && s.grading_plans)
    },
  })

  async function run() {
    if (!from) return toast.error('Elige la asignatura de origen')
    try {
      const r = await copy.mutateAsync({ from, options: opts })
      toast.success('Estructura copiada', `${r.items} rubros, ${r.details} detalles${r.topics ? `, ${r.topics} temas` : ''}${r.schedule ? `, ${r.schedule} horarios` : ''}.`)
      onClose()
    } catch (e) {
      toast.error('No se pudo copiar', (e as Error).message)
    }
  }

  const toggle = (k: keyof CopyOptions, label: string, hint: string) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line bg-surface-2 p-3">
      <input type="checkbox" checked={opts[k]} onChange={(e) => setOpts((o) => ({ ...o, [k]: e.target.checked }))} className="mt-1 size-5 accent-uap-green" />
      <span>
        <span className="font-semibold">{label}</span>
        <span className="block text-sm text-ink-soft">{hint}</span>
      </span>
    </label>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Copiar estructura de otra asignatura"
      subtitle="Plan de calificación, parciales y rubros. Las notas nunca se copian."
      footer={
        <Button variant="success" onClick={() => void run()} disabled={copy.isPending || !from}>
          <Copy className="size-5" /> Copiar estructura
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Select label="Copiar desde" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">— Elige una asignatura —</option>
          {(subjects.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} · {s.name} ({s.parallel}) — {s.periods?.name} {s.periods?.academic_years?.year}
            </option>
          ))}
        </Select>
        {toggle('details', 'Detalles de cada rubro', 'Títulos y puntajes de prácticas, ejercicios, investigaciones… (sin fechas ni notas).')}
        {toggle('topics', 'Temas', 'Los temas de la asignatura de origen que todavía no existan aquí.')}
        {toggle('schedule', 'Horario de clases', 'Días y horas (reemplaza el horario de esta asignatura).')}
        {toggle('dates', 'Fechas de los parciales', 'Normalmente no: cada período tiene sus propias fechas.')}
        <p className="rounded-2xl bg-uap-gold/12 p-3 text-sm">
          Si esta asignatura ya tiene notas, su estructura <strong>no</strong> se reemplaza (para no perder nada).
        </p>
      </div>
    </Modal>
  )
}
