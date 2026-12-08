// Prueba de la Fase 2 de Yaguar UAP (0036): asistencia por clase, licencias y «Mi asistencia».
// Uso: node tests/load/attendance-test.mjs
import pg from 'pg'

const TEACHER = '11111111-1111-1111-1111-111111111111'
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
const { rows: [subj] } = await admin.query(`select id, portal_code from public.subjects where code = 'DEMO 023' limit 1`)
const { rows: st } = await admin.query(
  `select s.id, s.university_code code from public.students s join public.enrollments e on e.student_id = s.id where e.subject_id = $1 and e.active order by s.university_code`, [subj.id])
await admin.query(`update public.students set ci = null where id = any($1)`, [st.slice(0, 3).map((x) => x.id)])
await rpc(host, 'save_terms', [subj.id, JSON.stringify([{ term: 1, starts_on: '2026-07-20', ends_on: '2026-08-29' }])])

console.log('▶ Tomar lista')
const all = (s) => st.map((x, i) => ({ student_id: x.id, status: i === 0 ? s : 'present' }))
const c1 = await rpc(host, 'save_attendance', [subj.id, '2026-07-22', '21:30', '23:00', JSON.stringify(all('absent')), 'Clase 1'])
const c1b = await rpc(host, 'save_attendance', [subj.id, '2026-07-22', '21:30', '23:00', JSON.stringify(all('late')), null])
check(c1 && c1 === c1b, 'la misma fecha y hora se actualiza (no se duplica la clase)')
await rpc(host, 'save_attendance', [subj.id, '2026-07-23', '20:00', '21:30', JSON.stringify(all('absent'))])
await rpc(host, 'save_attendance', [subj.id, '2026-07-25', '08:30', '10:00', JSON.stringify(all('absent'))])
const { rows: [s0] } = await admin.query(`select count(*) filter (where status = 'absent')::int f, count(*) filter (where status = 'late')::int l from public.attendance_records where student_id = $1`, [st[0].id])
check(s0.f === 2 && s0.l === 1, 'guarda falta y atraso por estudiante')

console.log('▶ Licencias')
const { rows: [lv] } = await host.query(
  `insert into public.leave_requests (subject_id, student_id, starts_on, ends_on, kind, reason) values ($1, $2, '2026-07-23', '2026-07-25', 'salud', 'Cita médica') returning id`, [subj.id, st[0].id])
check((await rpc(host, 'decide_leave', [lv.id, 'approved', null])) === 2, 'al validar, las 2 faltas de esos días pasan a «licencia»')
const sum = (await rpc(host, 'gradebook', [subj.id])).attendance.find((a) => a.student_id === st[0].id)
check(sum && sum.held === 1 && sum.attended === 1, `las clases con licencia no cuentan (1 de 1) ${JSON.stringify(sum)}`)
check((await rpc(host, 'decide_leave', [lv.id, 'rejected', 'Sin respaldo'])) === 2, 'al rechazarla, vuelven a ser faltas')
await rpc(host, 'decide_leave', [lv.id, 'approved', null])
await rpc(host, 'save_attendance', [subj.id, '2026-07-25', '08:30', '10:00', JSON.stringify(all('absent'))])
check((await admin.query(`select status from public.attendance_records r join public.attendance_classes c on c.id = r.class_id where c.class_date = '2026-07-25' and r.student_id = $1`, [st[0].id])).rows[0].status === 'excused', 'una falta nueva en día con licencia se guarda como licencia')

console.log('▶ «Mi asistencia» del estudiante')
const pa = await rpc(anon, 'portal_attendance', [subj.portal_code, st[0].code, null])
check(pa.ok && pa.classes.length === 3 && pa.leaves.length === 1, 've sus 3 clases y su licencia')
check((await rpc(anon, 'portal_attendance', [subj.portal_code, '000000', null])).error === 'ru', 'RU no inscrito: rechazado')
check((await rpc(anon, 'portal_request_leave', [subj.portal_code, st[1].code, null, new Date().toISOString().slice(0, 10), null, 'familiar', 'corto'])).error === 'reason', 'motivo muy corto: rechazado')
const req = await rpc(anon, 'portal_request_leave', [subj.portal_code, st[1].code, null, new Date().toISOString().slice(0, 10), null, 'familiar', 'Viaje por un trámite familiar urgente'])
check(req.ok, 'el estudiante pide una licencia')
const { rows: [nl] } = await admin.query(`select status, created_by from public.leave_requests where id = $1`, [req.id])
check(nl.status === 'pending' && nl.created_by === 'student', 'queda «por validar» y marcada como pedida por el estudiante')

console.log('▶ Seguridad')
let denied = ''
try {
  await anon.query(`select * from public.attendance_records`)
} catch (e) {
  denied = e.message
}
check(denied !== '', 'un visitante no lee la asistencia directamente')
check((await err(anon, 'save_attendance', [subj.id, '2026-07-30', null, null, '[]', null])) !== '', 'un visitante no puede tomar lista')

await Promise.all([admin.end(), host.end(), anon.end()])
console.log(failures ? `✖ ${failures} fallas` : '✓ Asistencia: todo correcto')
process.exit(failures ? 1 : 0)
