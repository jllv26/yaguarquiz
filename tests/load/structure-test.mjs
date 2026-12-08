// Prueba de la Fase 1 de Yaguar UAP (0035): parciales, rubros con tipo, detalles, notas, historial,
// horario, feriados, copiar estructura, libreta y «Mis notas» con detalles, y seguridad.
// Uso: node tests/load/structure-test.mjs
import pg from 'pg'

const TEACHER = '11111111-1111-1111-1111-111111111111'
const OTHER = '22222222-2222-2222-2222-222222222222'
const cfg = { host: '/tmp', port: 5544, user: 'postgres', database: 't' }
let failures = 0
const check = (cond, msg) => {
  if (!cond) failures++
  console.log(cond ? '  ✓' : '  ✖', msg)
}
async function client(role, sub = '') {
  const c = new pg.Client(cfg)
  await c.connect()
  await c.query(`set role ${role}`)
  await c.query(`select set_config('request.jwt.claim.sub', $1, false)`, [sub])
  return c
}
const rpc = async (c, fn, args) => (await c.query(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')}) as r`, args)).rows[0].r
const err = async (c, fn, args) => {
  try {
    await rpc(c, fn, args)
    return ''
  } catch (e) {
    return e.message
  }
}
const admin = new pg.Client(cfg)
await admin.connect()
const host = await client('authenticated', TEACHER)
const anon = await client('anon')
if (!(await admin.query(`select 1 from public.subjects where code = 'DEMO 023'`)).rowCount) await rpc(host, 'seed_demo_data', [])
const { rows: [subj] } = await admin.query(`select id, period_id, portal_code from public.subjects where code = 'DEMO 023' limit 1`)
const { rows: st } = await admin.query(
  `select s.id, s.university_code code, s.ci from public.students s join public.enrollments e on e.student_id = s.id
    where e.subject_id = $1 and e.active order by s.university_code`, [subj.id])
await admin.query(`update public.students set ci = null where id = $1`, [st[0].id])

console.log('▶ Plan con tipos de rubro y puntos extra')
const items = [
  { term: 1, category: 'Asistencia y compromiso', weight: 10, source: 'manual' },
  { term: 1, category: 'Prácticas para casa', weight: 40, source: 'manual' },
  { term: 1, category: 'Examen', weight: 50, source: 'yaguarquiz' },
  { term: 1, category: 'Puntos extra', weight: 5, source: 'manual', kind: 'extra' },
]
check(!!(await rpc(host, 'save_grading_plan', [subj.id, 51, JSON.stringify(items)])), 'los extras no cuentan para la suma de 100')
const { rows: gi } = await admin.query(
  `select gi.id, gi.category, gi.kind from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = $1 order by gi.sort_order`, [subj.id])
check(gi.find((x) => x.category.startsWith('Asistencia'))?.kind === 'attendance', '«Asistencia…» queda como rubro de asistencia')
check(gi.find((x) => x.category === 'Puntos extra')?.kind === 'extra', 'el rubro extra se guarda como extra')
check((await err(host, 'save_grading_plan', [subj.id, 51, JSON.stringify(items.slice(0, 3).map((x, i) => (i === 0 ? { ...x, weight: 5 } : x)))])).includes('debe ser exactamente'), 'sin extras, la suma debe ser 100')
const prac = gi.find((x) => x.category === 'Prácticas para casa')

console.log('▶ Parciales con fechas')
check((await rpc(host, 'save_terms', [subj.id, JSON.stringify([{ term: 1, name: 'Primer parcial', starts_on: '2026-07-20', ends_on: '2026-08-29' }])])) === 1, 'guarda nombre y fechas del parcial')
check((await err(host, 'save_terms', [subj.id, JSON.stringify([{ term: 1, starts_on: '2026-08-29', ends_on: '2026-07-20' }])])) !== '', 'rechaza fechas al revés')

console.log('▶ Detalles y notas')
const { rows: [d1] } = await host.query(`insert into public.grading_details (item_id, title, max_points, due_at) values ($1, 'Prác. 1', 5, now() - interval '1 day') returning id`, [prac.id])
const { rows: [d2] } = await host.query(`insert into public.grading_details (item_id, title, max_points, due_at) values ($1, 'Prác. 2', 5, now() + interval '3 day') returning id`, [prac.id])
check(
  (await rpc(host, 'save_detail_scores', [d1.id, JSON.stringify([
    { student_id: st[0].id, points: 5 },
    { student_id: st[1].id, status: 'missing' },
    { student_id: st[2].id, status: 'excused' },
  ])])) === 3,
  'guarda tres notas (nota, no presentó, justificado)',
)
check((await err(host, 'save_detail_scores', [d1.id, JSON.stringify([{ student_id: st[0].id, points: 6 }])])).includes('puntaje máximo'), 'no deja pasar del puntaje máximo')
await rpc(host, 'save_detail_scores', [d1.id, JSON.stringify([{ student_id: st[0].id, points: 4 }])])
const { rows: aud } = await admin.query(`select * from public.grade_audit where detail_id = $1 and student_id = $2 order by id`, [d1.id, st[0].id])
check(aud.length === 2 && Number(aud[1].old_points) === 5 && Number(aud[1].new_points) === 4, 'el historial guarda el cambio 5 → 4')
const { rows: [miss] } = await admin.query(`select points from public.detail_scores where detail_id = $1 and student_id = $2`, [d1.id, st[1].id])
check(Number(miss.points) === 0, '«No presentó» queda con 0')

console.log('▶ Finalizar la revisión')
const filled = await rpc(host, 'close_detail', [d2.id, true])
check(filled === st.length, `al finalizar, los ${st.length} sin nota quedan como «No presentó»`)
check((await err(host, 'save_detail_scores', [d2.id, JSON.stringify([{ student_id: st[0].id, points: 3 }])])).includes('finalizada'), 'con la revisión finalizada no se edita')
await rpc(host, 'close_detail', [d2.id, false])
check((await rpc(host, 'save_detail_scores', [d2.id, JSON.stringify([{ student_id: st[0].id, points: 3 }])])) === 1, 'al habilitarla otra vez, sí se edita')

console.log('▶ Libreta y «Mis notas»')
const gb = await rpc(host, 'gradebook', [subj.id])
check(gb.details?.length === 2 && gb.detail_scores?.length >= 3 && gb.terms?.[0]?.name === 'Primer parcial', 'la libreta trae detalles, notas y parciales')
check(gb.item_meta?.some((m) => m.kind === 'extra'), 'la libreta trae el tipo de cada rubro')
// (0038) los detalles nuevos empiezan sin publicar: el estudiante no los ve hasta publicarlos
const pg0 = await rpc(anon, 'portal_grades', [subj.portal_code, st[0].code, null])
check(pg0.ok && pg0.details.length === 0, '«Mis notas» no muestra detalles sin publicar')
await rpc(host, 'publish_details', [gb.details.map((d) => d.id), true])
const pg1 = await rpc(anon, 'portal_grades', [subj.portal_code, st[0].code, null])
check(pg1.ok && pg1.detail_scores.every((x) => x.student_id === st[0].id) && pg1.detail_scores.length === 2, '«Mis notas» solo trae las notas del propio estudiante')

console.log('▶ Horario y feriados')
check((await rpc(host, 'save_schedule', [subj.id, JSON.stringify([{ weekday: 3, starts_at: '21:30', ends_at: '23:00' }, { weekday: 6, starts_at: '08:30', ends_at: '10:00', room: 'Lab 2' }])])) === 2, 'guarda el horario')
check((await err(host, 'save_schedule', [subj.id, JSON.stringify([{ weekday: 3, starts_at: '23:00', ends_at: '21:30' }])])) !== '', 'rechaza hora final antes que la inicial')
await host.query(`insert into public.calendar_events (subject_id, starts_on, title) values ($1, '2026-08-06', 'Día de la Patria')`, [subj.id])
await host.query(`insert into public.calendar_events (subject_id, starts_on, title) values (null, '2026-08-07', 'Feriado general')`)
check((await host.query(`select count(*)::int n from public.calendar_events`)).rows[0].n === 2, 'feriado de la asignatura y feriado para todas')

console.log('▶ Copiar estructura')
const { rows: [dst] } = await admin.query(
  `insert into public.subjects (teacher_id, period_id, code, name, parallel) values ($1, $2, 'NUEVA 101', 'Materia nueva', 'A') returning id`, [TEACHER, subj.period_id])
const cp = await rpc(host, 'copy_subject_structure', [subj.id, dst.id, JSON.stringify({ details: true, schedule: true })])
check(cp.items === 4 && cp.details === 2 && cp.schedule === 2, `copia rubros, detalles y horario (${JSON.stringify(cp)})`)
const { rows: [cnt] } = await admin.query(
  `select (select count(*) from public.detail_scores ds join public.grading_details d on d.id = ds.detail_id join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = $1)::int scores,
          (select count(*) from public.grading_details d join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = $1 and d.due_at is not null)::int dated,
          (select name from public.grading_terms where subject_id = $1 and term = 1) term_name,
          (select starts_on from public.grading_terms where subject_id = $1 and term = 1) term_start`, [dst.id])
check(cnt.scores === 0 && cnt.dated === 0, 'no copia notas ni fechas de los detalles')
check(cnt.term_name === 'Primer parcial' && cnt.term_start === null, 'copia el nombre del parcial, no sus fechas')
check((await err(host, 'copy_subject_structure', [dst.id, subj.id, '{}'])).includes('ya tiene notas'), 'no reemplaza la estructura de una asignatura con notas')

console.log('▶ Renombrar un rubro no pierde sus detalles')
const renamed = gi.map((x) => ({ ...items.find((i) => i.category === x.category), id: x.id, category: x.category === 'Prácticas para casa' ? 'Prácticas' : x.category }))
await rpc(host, 'save_grading_plan', [subj.id, 51, JSON.stringify(renamed)])
check((await admin.query(`select count(*)::int n from public.grading_details where item_id = $1`, [prac.id])).rows[0].n === 2, 'el rubro renombrado conserva sus 2 detalles')

console.log('▶ Seguridad')
const other = await client('authenticated', OTHER)
await admin.query(`insert into public.teachers (id, email, approved) values ($1, 'otro@uap.edu.bo', true) on conflict (id) do update set approved = true`, [OTHER])
check((await other.query(`select count(*)::int n from public.grading_details`)).rows[0].n === 0, 'otro docente no ve tus detalles')
check((await other.query(`select count(*)::int n from public.grade_audit`)).rows[0].n === 0, 'otro docente no ve tu historial')
check((await err(other, 'save_detail_scores', [d1.id, JSON.stringify([{ student_id: st[0].id, points: 1 }])])).includes('no es tuyo'), 'otro docente no puede calificar tus detalles')
check((await err(anon, 'save_terms', [subj.id, '[]'])) !== '', 'un visitante no puede cambiar parciales')
let denied = ''
try {
  await host.query(`update public.grade_audit set new_points = 0`)
} catch (e) {
  denied = e.message
}
check(denied !== '', 'el historial no se puede editar')

await Promise.all([admin.end(), host.end(), anon.end(), other.end()])
console.log(failures ? `✖ ${failures} fallas` : '✓ Estructura: todo correcto')
process.exit(failures ? 1 : 0)
