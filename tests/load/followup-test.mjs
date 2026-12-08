// Prueba de 0040: reglas de alerta del seguimiento.
// Uso: node tests/load/followup-test.mjs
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
const { rows: [st] } = await admin.query(`select s.university_code code from public.students s join public.enrollments e on e.student_id = s.id where e.subject_id = $1 limit 1`, [subj.id])
await admin.query(`update public.students set ci = null where university_code = $1`, [st.code])
await rpc(host, 'save_grading_plan', [subj.id, 51, JSON.stringify([{ term: 1, category: 'Trabajos', weight: 100, source: 'manual' }])])

console.log('▶ Reglas de alerta')
let gb = await rpc(host, 'gradebook', [subj.id])
check(gb.alert_rules?.attendance === 75 && gb.alert_rules?.missing === 2 && gb.alert_rules?.grade === 51, 'por defecto: 75 % de asistencia, 2 trabajos, nota 51')
const saved = await rpc(host, 'save_alert_rules', [subj.id, JSON.stringify({ attendance: 80, missing: 3, grade: 60 })])
check(saved.attendance === 80 && saved.missing === 3, 'el docente las cambia')
gb = await rpc(host, 'gradebook', [subj.id])
check(gb.alert_rules.grade === 60, 'la libreta trae las reglas nuevas')
const pg1 = await rpc(anon, 'portal_grades', [subj.portal_code, st.code, null])
check(pg1.alert_rules?.attendance === 80, '«Mis notas» también (para avisarle al estudiante)')
check((await err(host, 'save_alert_rules', [subj.id, JSON.stringify({ attendance: 150 })])).includes('Revise'), 'rechaza valores fuera de rango')
check((await err(anon, 'save_alert_rules', [subj.id, '{}'])) !== '', 'un visitante no puede cambiarlas')

await Promise.all([admin.end(), host.end(), anon.end()])
console.log(failures ? `✖ ${failures} fallas` : '✓ Seguimiento: todo correcto')
process.exit(failures ? 1 : 0)
