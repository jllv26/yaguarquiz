import { Loader2, Printer } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useGradebook } from '../../lib/api/reports'
import { BRAND } from '../../lib/brand'
import { computeGradebook, type GbData } from '../../lib/gradebook'
import { useAuth } from '../auth/AuthProvider'
import { useGradebookClosure } from './GradebookClosure'
import { TERM_LABEL } from './gradingDefaults'

const UNITS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve']
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa']

/** Nota en letras (0 a 100), como se escribe en las actas. */
export function inWords(n: number) {
  const v = Math.max(0, Math.min(100, Math.round(n)))
  if (v === 100) return 'cien'
  if (v < 30) return UNITS[v]
  const t = Math.floor(v / 10)
  const u = v % 10
  return u ? `${TENS[t]} y ${UNITS[u]}` : TENS[t]
}

/** Acta de calificaciones en A4 (imprimir o «Guardar como PDF»). */
export function ActaPage() {
  const { loading, session } = useAuth()
  if (loading) return <Loader2 className="m-10 size-8 animate-spin" />
  if (!session) return <Navigate to="/admin/login" replace />
  return <ActaBody />
}

function ActaBody() {
  const { id = '' } = useParams()
  const gb = useGradebook(id)
  const closure = useGradebookClosure(id)
  const { teacher } = useAuth()
  useEffect(() => {
    if (gb.data) document.title = `Acta ${gb.data.subject.code} ${gb.data.subject.parallel}`
  }, [gb.data])
  if (gb.isLoading || closure.isLoading) return <Loader2 className="m-10 size-8 animate-spin" />
  if (!gb.data?.plan?.items.length) return <p className="m-10">Esta asignatura todavía no tiene plan de calificación.</p>
  return <Acta data={gb.data} teacher={teacher?.full_name ?? ''} closedAt={closure.data?.closed_at ?? null} />
}

function Acta({ data, teacher, closedAt }: { data: GbData; teacher: string; closedAt: string | null }) {
  const { rows, terms, maxByTerm } = useMemo(() => computeGradebook(data), [data])
  const sorted = [...rows].sort((a, b) => a.student.name.localeCompare(b.student.name, 'es'))
  const pass = Number(data.plan?.pass_mark ?? 51)
  const passed = rows.filter((r) => r.finalRounded >= pass).length
  const s = data.subject
  const today = new Date().toLocaleDateString('es-BO', { day: 'numeric', month: 'long', year: 'numeric' })
  const termName = (t: number) => data.terms?.find((x) => x.term === t)?.name || TERM_LABEL(t)

  return (
    <div className="acta mx-auto max-w-[210mm] overflow-x-auto bg-white p-4 text-[10pt] text-black sm:p-8">
      <style>{`
        @page { size: A4; margin: 12mm 11mm 14mm; }
        @media print { .no-print { display: none !important } body { background: #fff !important } .acta { padding: 0 !important; max-width: none !important } }
        .acta table { border-collapse: collapse; width: 100% }
        .acta th, .acta td { border: 1px solid #9a9a9a; padding: 2.5px 5px; }
        .acta th { background: #1F3864; color: #fff; font-weight: 700; font-size: 8.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .acta tbody tr:nth-child(even) td { background: #f3f5f9; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .acta tr { break-inside: avoid; }
        .acta td.num { text-align: center; font-variant-numeric: tabular-nums; }
      `}</style>
      <div className="no-print fixed right-4 top-4 flex flex-col items-end gap-2">
        <button onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-[#1F3864] px-4 py-2 text-sm font-semibold text-white shadow-lg">
          <Printer className="size-4" /> Imprimir / Guardar PDF
        </button>
        {!closedAt && <p className="max-w-56 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow">Borrador: la libreta aún no está cerrada. Ciérrela en Calificaciones al emitir el acta oficial.</p>}
      </div>

      <header className="flex items-center gap-4 border-b-[3px] pb-3" style={{ borderColor: '#8B1A1A' }}>
        <img src={BRAND.logoColor} alt="Escudo UAP" className="size-[72px] object-contain" />
        <div className="flex-1 text-center">
          <p className="text-[14pt] font-bold tracking-wide" style={{ color: '#1F3864' }}>
            UNIVERSIDAD AMAZÓNICA DE PANDO
          </p>
          <p className="text-[9pt] tracking-wide text-[#4d4d4d]">Cobija · Pando · Bolivia</p>
          <p className="mt-1.5 text-[12.5pt] font-bold tracking-[0.08em]" style={{ color: '#8B1A1A' }}>
            ACTA DE CALIFICACIONES{closedAt ? '' : ' (BORRADOR)'}
          </p>
        </div>
        <div className="w-[72px]" />
      </header>

      <table className="mt-3 text-[9.5pt]" style={{ border: 'none' }}>
        <tbody>
          <tr>
            <Meta k="Asignatura" v={s.name} />
            <Meta k="Sigla" v={s.code} />
          </tr>
          <tr>
            <Meta k="Carrera" v={s.career ?? '—'} />
            <Meta k="Paralelo" v={s.parallel} />
          </tr>
          <tr>
            <Meta k="Docente" v={teacher} />
            <Meta k="Período" v={s.period ?? '—'} />
          </tr>
        </tbody>
      </table>

      <table className="mt-3">
        <thead>
          <tr>
            <th style={{ width: '6%' }}>N°</th>
            <th style={{ width: '11%' }}>RU</th>
            <th>Apellidos y nombres</th>
            {terms.map((t) => (
              <th key={t} style={{ width: '8%' }}>
                {termName(t)}
                <br />
                <span style={{ fontWeight: 400 }}>({maxByTerm[t]})</span>
              </th>
            ))}
            <th style={{ width: '8%' }}>Nota final</th>
            <th style={{ width: '16%' }}>Literal</th>
            <th style={{ width: '10%' }}>Observación</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => {
            const ok = r.finalRounded >= pass
            return (
              <tr key={r.student.id}>
                <td className="num">{i + 1}</td>
                <td className="num" style={{ whiteSpace: 'nowrap' }}>{r.student.code}</td>
                <td>{r.student.name}</td>
                {terms.map((t) => (
                  <td key={t} className="num">
                    {(r.termTotals[t] ?? 0).toLocaleString('es-BO', { maximumFractionDigits: 2 })}
                  </td>
                ))}
                <td className="num" style={{ fontWeight: 700 }}>
                  {r.finalRounded}
                </td>
                <td>{inWords(r.finalRounded)}</td>
                <td className="num" style={{ color: ok ? '#1B7339' : '#8B1A1A', fontWeight: 700 }}>
                  {ok ? 'Aprobado' : 'Reprobado'}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>

      <p className="mt-3 text-[9pt]">
        <b>Resumen:</b> {rows.length} inscritos · {passed} aprobados · {rows.length - passed} reprobados ·{' '}
        {rows.length ? Math.round((passed / rows.length) * 100) : 0} % de aprobación. Nota mínima de aprobación: {pass} sobre {Number(data.plan?.max_score ?? 100)}.
      </p>

      <div className="mt-16 grid grid-cols-2 gap-16 text-center text-[9pt]" style={{ breakInside: 'avoid' }}>
        <div>
          <div className="border-t border-black pt-1 font-semibold">{teacher || 'Docente'}</div>
          <div>DOCENTE</div>
        </div>
        <div>
          <div className="border-t border-black pt-1 font-semibold">&nbsp;</div>
          <div>DIRECTOR(A) DE CARRERA</div>
        </div>
      </div>
      <p className="mt-8 text-right text-[8.5pt] text-[#4d4d4d]">Cobija, {today}</p>
    </div>
  )
}

function Meta({ k, v }: { k: string; v: string }) {
  return (
    <>
      <td style={{ border: 'none', width: '12%', fontWeight: 700, color: '#1F3864', padding: '1px 4px' }}>{k}:</td>
      <td style={{ border: 'none', borderBottom: '1px dotted #9a9a9a', padding: '1px 4px' }}>{v}</td>
    </>
  )
}
