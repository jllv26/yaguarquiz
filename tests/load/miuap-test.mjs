// Prueba de 0042: «Mi UAP», un solo acceso para todas las materias del estudiante.
// Uso: node tests/load/miuap-test.mjs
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
const admin = new pg.Client(cfg)
await admin.connect()
const host = await client('authenticated', TEACHER)
const anon = await client('anon')
if (!(await admin.query(`select 1 from public.subjects where code = 'DEMO 023'`)).rowCount) await rpc(host, 'seed_demo_data', [])
const { rows: [subj] } = await admin.query(`select id, period_id, portal_code from public.subjects where code = 'DEMO 023' limit 1`)
const { rows: [st] } = await admin.query(`select s.id, s.university_code code from public.students s join public.enrollments e on e.student_id = s.id where e.subject_id = $1 order by s.university_code limit 1`, [subj.id])
// segunda materia del mismo estudiante
const { rows: [s2] } = await admin.query(
  `insert into public.subjects (teacher_id, period_id, code, name, parallel, portal_code) values ($1, $2, 'ICOM261', 'Marketing Digital', 'A', 'MKT261') returning id`, [TEACHER, subj.period_id])
await admin.query(`insert into public.enrollments (subject_id, student_id, teacher_id) values ($1, $2, $3)`, [s2.id, st.id, TEACHER])
await admin.query(`update public.students set ci = '1234567' where id = $1`, [st.id])

console.log('▶ Mi UAP')
check((await rpc(anon, 'portal_my_courses', ['NO-EXISTE', null])).error === 'ru', 'un RU que no existe no entra')
const s1 = await rpc(anon, 'portal_my_courses', [st.code, null])
check(s1.ok && s1.step === 'ci' && !s1.courses, 'con CI registrado pide los 3 dígitos antes de mostrar nada')
check((await rpc(anon, 'portal_my_courses', [st.code, '999'])).error === 'ci', 'con el CI equivocado no entra')
const ok = await rpc(anon, 'portal_my_courses', [st.code, '567'])
check(ok.ok && ok.step === 'list' && ok.courses.length === 2, 'con el CI correcto ve sus 2 materias')
check(ok.courses.every((c) => c.code && 'tasks' in c && 'activities' in c && 'messages' in c), 'cada materia trae su código de aula y lo pendiente')
for (let i = 0; i < 4; i++) await rpc(anon, 'portal_my_courses', [st.code, '000'])
check((await rpc(anon, 'portal_my_courses', [st.code, '567'])).error === 'locked', 'respeta el límite de intentos con el CI')

await Promise.all([admin.end(), host.end(), anon.end()])
console.log(failures ? `✖ ${failures} fallas` : '✓ Mi UAP: todo correcto')
process.exit(failures ? 1 : 0)
