import { Loader2, Printer } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import { useGradebook } from '../../lib/api/reports'
import { BRAND } from '../../lib/brand'
import { computeGradebook, type GbData, type GbRow } from '../../lib/gradebook'
import { useAuth } from '../auth/AuthProvider'
import { inWords } from './ActaPage'
import { TERM_LABEL } from './gradingDefaults'

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString('es-BO', { maximumFractionDigits: 2 }))

/** Boletín de calificaciones: una hoja A4 por estudiante (o solo uno con ?ru=), para imprimir o guardar en PDF. */
export function BoletinPage() {
  const { loading, session } = useAuth()
  if (loading) return <Loader2 className="m-10 size-8 animate-spin" />
  if (!session) return <Navigate to="/admin/login" replace />
  return <Body />
}

function Body() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const gb = useGradebook(id)
  const { teacher } = useAuth()
  useEffect(() => {
    if (gb.data) document.title = `Boletines ${gb.data.subject.code} ${gb.data.subject.parallel}`
  }, [gb.data])
  if (gb.isLoading) return <Loader2 className="m-10 size-8 animate-spin" />
  if (!gb.data?.plan?.items.length) return <p className="m-10">Esta asignatura todavía no tiene plan de calificación.</p>
  return <Sheets data={gb.data} teacher={teacher?.full_name ?? ''} only={params.get('ru')} />
}

function Sheets({ data, teacher, only }: { data: GbData; teacher: string; only: string | null }) {
  const g = useMemo(() => computeGradebook(data), [data])
  const rows = [...g.rows].filter((r) => !only || r.student.code === only).sort((a, b) => a.student.name.localeCompare(b.student.name, 'es'))
  return (
    <div className="boletin bg-[#e9edf3] py-4 text-[10pt] text-black print:bg-white print:py-0">
      <style>{`
        @page { size: A4; margin: 12mm 12mm 14mm; }
        @media print { .no-print { display: none !important } body { background: #fff !important } .hoja { box-shadow: none !important; margin: 0 !important; padding: 0 !important; max-width: none !important } }
        .hoja { break-after: page; }
        .hoja:last-child { break-after: auto; }
        .boletin table { border-collapse: collapse; width: 100% }
        .boletin th, .boletin td { border: 1px solid #a8a8a8; padding: 2px 5px; }
        .boletin th { background: #1F3864; color: #fff; font-size: 8.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .boletin td.n { text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .boletin tr.rubro td { background: #eef1f6; font-weight: 600; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .boletin tr { break-inside: avoid; }
      `}</style>
      <button onClick={() => window.print()} className="no-print fixed right-4 top-4 z-10 flex items-center gap-2 rounded-lg bg-[#1F3864] px-4 py-2 text-sm font-semibold text-white shadow-lg">
        <Printer className="size-4" /> Imprimir / Guardar PDF
      </button>
      {rows.map((r) => (
        <Hoja key={r.student.id} row={r} data={data} g={g} teacher={teacher} />
      ))}
      {!rows.length && <p className="m-10">No hay estudiantes.</p>}
    </div>
  )
}

function Hoja({ row, data, g, teacher }: { row: GbRow; data: GbData; g: ReturnType<typeof computeGradebook>; teacher: string }) {
  const s = data.subject
  const pass = Number(data.plan?.pass_mark ?? 51)
  const termName = (t: number) => data.terms?.find((x) => x.term === t)?.name || TERM_LABEL(t)
  const detailsOf = (itemId: string) => (data.details ?? []).filter((d) => d.item_id === itemId)
  const sessionsOf = (itemId: string) => data.sessions.filter((x) => x.grading_item_id === itemId)
  const att = (data.attendance ?? []).filter((a) => a.student_id === row.student.id)
  const ok = row.finalRounded >= pass
  return (
    <section className="hoja mx-auto mb-4 max-w-[210mm] overflow-x-auto bg-white p-8 shadow">
      <header className="flex items-center gap-4 border-b-[3px] pb-2" style={{ borderColor: '#8B1A1A' }}>
        <img src={BRAND.logoColor} alt="Escudo UAP" className="size-14 object-contain" />
        <div className="flex-1">
          <p className="text-[12.5pt] font-bold" style={{ color: '#1F3864' }}>
            UNIVERSIDAD AMAZÓNICA DE PANDO
          </p>
          <p className="text-[10.5pt] font-bold tracking-wide" style={{ color: '#8B1A1A' }}>
            BOLETÍN DE CALIFICACIONES
          </p>
        </div>
        <div className="text-right text-[9pt]">
          <p>
            <b>{s.code}</b> · Paralelo {s.parallel}
          </p>
          <p>{s.period ?? ''}</p>
        </div>
      </header>
      <div className="mt-2 grid grid-cols-2 gap-x-6 text-[9.5pt]">
        <p>
          <b style={{ color: '#1F3864' }}>Estudiante:</b> {row.student.name}
        </p>
        <p>
          <b style={{ color: '#1F3864' }}>RU:</b> {row.student.code}
        </p>
        <p>
          <b style={{ color: '#1F3864' }}>Asignatura:</b> {s.name}
        </p>
        <p>
          <b style={{ color: '#1F3864' }}>Docente:</b> {teacher}
        </p>
      </div>

      {g.terms.map((t) => (
        <table key={t} className="mt-3">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>
                {termName(t)} · sobre {g.maxByTerm[t]} pts
              </th>
              <th style={{ width: '16%' }}>Nota</th>
              <th style={{ width: '14%' }}>Aporte</th>
            </tr>
          </thead>
          <tbody>
            {g.items
              .filter((it) => it.term === t)
              .map((it) => {
                const c = row.cells[it.id]
                const a = it.kind === 'attendance' ? att.find((x) => x.term === t) : null
                return [
                  <tr key={it.id} className="rubro">
                    <td>
                      {it.category} <span style={{ fontWeight: 400 }}>({it.kind === 'extra' ? `+${it.weight} extra` : `${it.weight} pts`})</span>
                    </td>
                    <td className="n">{c.score === null ? 'pendiente' : `${fmt(c.score)} / 100`}</td>
                    <td className="n">{fmt(c.contribution)}</td>
                  </tr>,
                  ...detailsOf(it.id).map((d) => {
                    const x = c.details.find((y) => y.detail_id === d.id)
                    const st = x?.status === 'excused' ? 'justificado' : x?.status === 'missing' ? 'no presentó' : null
                    return (
                      <tr key={d.id}>
                        <td style={{ paddingLeft: 14 }}>
                          {d.title}
                          {x?.lateDays ? <span style={{ color: '#8B1A1A' }}> · {x.lateDays} d. de atraso</span> : null}
                        </td>
                        <td className="n">{st ?? (x?.points !== null && x?.points !== undefined ? `${fmt(Number(x.points))} / ${fmt(Number(d.max_points))}` : '—')}</td>
                        <td />
                      </tr>
                    )
                  }),
                  ...sessionsOf(it.id).map((x) => {
                    const p = c.parts.find((y) => y.session_id === x.id)
                    return (
                      <tr key={x.id}>
                        <td style={{ paddingLeft: 14 }}>{x.title} (YaguarQuiz)</td>
                        <td className="n">{p?.grade === null || p?.grade === undefined ? (x.done ? '0 / 100' : '—') : `${fmt(p.grade)} / 100`}</td>
                        <td />
                      </tr>
                    )
                  }),
                  a ? (
                    <tr key={`${it.id}-a`}>
                      <td style={{ paddingLeft: 14 }}>Clases asistidas</td>
                      <td className="n">
                        {a.attended} de {a.held}
                      </td>
                      <td />
                    </tr>
                  ) : null,
                ]
              })}
            <tr>
              <td style={{ textAlign: 'right', fontWeight: 700 }}>Total del parcial</td>
              <td />
              <td className="n" style={{ fontWeight: 700 }}>
                {fmt(row.termTotals[t] ?? 0)}
              </td>
            </tr>
          </tbody>
        </table>
      ))}

      <table className="mt-3">
        <tbody>
          <tr>
            <td style={{ fontWeight: 700, width: '40%' }}>Nota final</td>
            <td className="n" style={{ fontWeight: 700, fontSize: '12pt' }}>
              {row.finalRounded}
            </td>
            <td>{inWords(row.finalRounded)}</td>
            <td className="n" style={{ color: ok ? '#1B7339' : '#8B1A1A', fontWeight: 700 }}>
              {ok ? 'APROBADO' : 'REPROBADO'}
            </td>
          </tr>
        </tbody>
      </table>
      <p className="mt-2 text-[8.5pt] text-[#4d4d4d]">
        Nota mínima de aprobación: {pass}. Emitido el {new Date().toLocaleDateString('es-BO', { day: 'numeric', month: 'long', year: 'numeric' })}.
      </p>
      <div className="mt-12 w-56 border-t border-black pt-1 text-center text-[9pt]">
        {teacher || 'Docente'}
        <br />
        DOCENTE
      </div>
    </section>
  )
}
