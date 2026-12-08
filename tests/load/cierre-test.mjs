// Prueba de 0043: cierre de gestión y limpieza de privacidad.
// Uso: node tests/load/cierre-test.mjs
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
const fails = async (p) => {
  try {
    await p
    return null
  } catch (e) {
    return e.message
  }
}
const admin = new pg.Client(cfg)
await admin.connect()
const host = await client('authenticated', TEACHER)
const other = await client('authenticated', OTHER)
if (!(await admin.query(`select 1 from public.subjects where code = 'DEMO 023'`)).rowCount) await rpc(host, 'seed_demo_data', [])
const { rows: [subj] } = await admin.query(`select id, code, period_id from public.subjects where code = 'DEMO 023' limit 1`)
const { rows: studs } = await admin.query(
  `select s.id from public.students s join public.enrollments e on e.student_id = s.id where e.subject_id = $1 order by s.university_code limit 2`, [subj.id])
const [a, b] = studs.map((s) => s.id)
// datos personales de prueba
await admin.query(`update public.students set phone = '70000000', address = 'Av. 9 de Febrero', extra_emails = 'x@y.bo' where id = any($1)`, [[a, b]])
await admin.query(`insert into public.messages (teacher_id, subject_id, student_id, from_teacher, body) values ($1, $2, $3, false, 'Consulta privada')`, [TEACHER, subj.id, a])
await admin.query(`insert into public.announcements (teacher_id, subject_id, title, body) values ($1, $2, 'Aviso', 'Texto')`, [TEACHER, subj.id])
await admin.query(
  `insert into public.leave_requests (teacher_id, subject_id, student_id, starts_on, ends_on, kind, reason, evidence_url, status)
   values ($1, $2, $3, current_date, current_date, 'salud', 'Motivo de salud privado', 'https://ejemplo.bo/cert.pdf', 'approved')`, [TEACHER, subj.id, a])
await admin.query(`insert into public.access_failures (teacher_id, student_id, source) values ($1, $2, 'aula')`, [TEACHER, a])
const { rows: [item] } = await admin.query(
  `select gi.id from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = $1 limit 1`, [subj.id])
const { rows: [det] } = await admin.query(
  `insert into public.grading_details (teacher_id, item_id, title, max_points, allow_submission) values ($1, $2, 'Trabajo final', 10, true) returning id`, [TEACHER, item.id])
await admin.query(`insert into public.detail_scores (teacher_id, detail_id, student_id, points) values ($3, $1, $2, 8)`, [det.id, b, TEACHER])
{
  await admin.query(`insert into public.submissions (teacher_id, detail_id, student_id, link, note) values ($1, $2, $3, 'https://drive.google.com/x', 'nota') on conflict do nothing`, [TEACHER, det.id, b])
}
// el estudiante b cursa otra materia con libreta abierta: sus datos de contacto NO se borran
const { rows: [s2] } = await admin.query(
  `insert into public.subjects (teacher_id, period_id, code, name, parallel) values ($1, $2, 'ICOM261', 'Marketing Digital', 'A') returning id`, [TEACHER, subj.period_id])
await admin.query(`insert into public.enrollments (subject_id, student_id, teacher_id) values ($1, $2, $3)`, [s2.id, b, TEACHER])
const notasAntes = (await admin.query(`select count(*)::int n, coalesce(sum(points),0)::numeric s from public.detail_scores`)).rows[0]
const asisAntes = (await admin.query(`select count(*)::int n from public.attendance_records`)).rows[0].n

console.log('▶ Panorama')
check(await fails(rpc(other, 'closing_overview', [subj.id])), 'otro docente no ve el panorama')
const ov = await rpc(host, 'closing_overview', [subj.id])
check(ov.closed_at === null && ov.pending && ov.cleanup, 'trae lo pendiente y lo que se puede borrar')
check(ov.pending.messages >= 1, 'cuenta la consulta sin responder')
check(ov.cleanup.messages >= 1 && ov.cleanup.leaves >= 1 && ov.cleanup.contacts >= 1 && ov.cleanup.logs >= 1, 'cuenta consultas, licencias, contactos y registros')

console.log('▶ Limpieza')
check(/cierre la libreta/.test(await fails(rpc(host, 'privacy_cleanup', [subj.id, ['messages'], subj.code]))), 'con la libreta abierta no se puede limpiar')
await rpc(host, 'set_gradebook_closed', [subj.id, true, null])
check(/sigla/.test(await fails(rpc(host, 'privacy_cleanup', [subj.id, ['messages'], 'OTRA']))), 'sin escribir la sigla correcta no borra nada')
check(/al menos un tipo/.test(await fails(rpc(host, 'privacy_cleanup', [subj.id, ['notas'], subj.code]))), 'no acepta categorías inventadas (ni notas)')
check(await fails(rpc(other, 'privacy_cleanup', [subj.id, ['messages'], subj.code])), 'otro docente no puede limpiar')
const all = ['messages', 'submissions', 'leaves', 'announcements', 'redemptions', 'logs', 'contacts']
const res = await rpc(host, 'privacy_cleanup', [subj.id, all, subj.code.toLowerCase()])
check(res.messages >= 1 && res.leaves >= 1 && res.announcements >= 1 && res.logs >= 1, 'borra consultas, avisos, registros y el motivo de las licencias')
check((await admin.query(`select count(*)::int n from public.messages where subject_id = $1`, [subj.id])).rows[0].n === 0, 'no quedan consultas')
const lv = (await admin.query(`select reason, evidence_url, status, starts_on from public.leave_requests where subject_id = $1`, [subj.id])).rows[0]
check(lv.status === 'approved' && lv.starts_on && !lv.evidence_url && /borrado/.test(lv.reason), 'la licencia conserva fecha y estado, sin motivo ni evidencia')
const ca = (await admin.query(`select phone, address, extra_emails from public.students where id = $1`, [a])).rows[0]
const cb = (await admin.query(`select phone from public.students where id = $1`, [b])).rows[0]
check(!ca.phone && !ca.address && !ca.extra_emails, 'borra el contacto de quien ya no cursa otra materia abierta')
check(cb.phone === '70000000', 'conserva el contacto de quien sigue en otra materia abierta')
{
  const sb = (await admin.query(`select link, note, submitted_at from public.submissions where detail_id = $1 and student_id = $2`, [det.id, b])).rows[0]
  check(sb && sb.link === '' && sb.note === null && sb.submitted_at, 'la entrega conserva la fecha (atraso) sin el enlace')
}
const notasDesp = (await admin.query(`select count(*)::int n, coalesce(sum(points),0)::numeric s from public.detail_scores`)).rows[0]
check(notasDesp.n === notasAntes.n && String(notasDesp.s) === String(notasAntes.s), 'las notas quedan intactas')
check((await admin.query(`select count(*)::int n from public.attendance_records`)).rows[0].n === asisAntes, 'la asistencia queda intacta')
const ov2 = await rpc(host, 'closing_overview', [subj.id])
check(ov2.log.length === 1 && ov2.log[0].categories.length === 7, 'queda registrada la limpieza (qué y cuánto)')
check(Object.entries(ov2.cleanup).every(([k, v]) => k === 'contacts' || v === 0), 'después de limpiar no queda nada pendiente de borrar (salvo contactos en uso)')

await Promise.all([admin.end(), host.end(), other.end()])
console.log(failures ? `✖ ${failures} fallas` : '✓ Cierre de gestión: todo correcto')
process.exit(failures ? 1 : 0)
