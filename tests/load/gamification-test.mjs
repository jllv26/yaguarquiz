// Prueba de 0041: competencias, monedas, insignias, canjes y monedas de Londra.
// Uso: node tests/load/gamification-test.mjs
import { execFileSync } from 'node:child_process'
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
const { rows: [subj] } = await admin.query(`select id, portal_code from public.subjects where code = 'DEMO 023' limit 1`)
const { rows: st } = await admin.query(
  `select s.id, s.university_code code from public.students s join public.enrollments e on e.student_id = s.id where e.subject_id = $1 and e.active order by s.university_code limit 3`, [subj.id])
await admin.query(`update public.students set ci = null where id = any($1)`, [st.map((s) => s.id)])
const C = subj.portal_code

console.log('▶ Competencias')
await rpc(host, 'save_grading_plan', [subj.id, 51, JSON.stringify([{ term: 1, category: 'Trabajos', weight: 100, source: 'manual' }])])
const { rows: [it] } = await admin.query(`select gi.id from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = $1`, [subj.id])
const { rows: [d] } = await host.query(
  `insert into public.grading_details (item_id, title, max_points, allow_submission, due_at, published) values ($1, 'Plan de marketing', 10, true, now() + interval '2 days', true) returning id`, [it.id])
const { rows: [comp] } = await host.query(`insert into public.competencies (subject_id, code, description) values ($1, 'C1', 'Diseña un plan de marketing digital') returning id`, [subj.id])
await host.query(`insert into public.competency_links (competency_id, detail_id) values ($1, $2)`, [comp.id, d.id])
let dup = ''
try {
  await host.query(`insert into public.competency_links (competency_id, detail_id) values ($1, $2)`, [comp.id, d.id])
} catch (e) {
  dup = e.message
}
check(dup !== '', 'no se repite la misma evidencia en una competencia')
const gb = await rpc(host, 'gradebook', [subj.id])
check(gb.competencies.length === 1 && gb.competencies[0].links[0].detail_id === d.id, 'la libreta trae las competencias y sus evidencias')
check((await rpc(anon, 'portal_grades', [C, st[0].code, null])).competencies.length === 1, '«Mis notas» también')

console.log('▶ Monedas e insignias')
check((await rpc(anon, 'portal_coins', [C, st[0].code, null])).enabled === false, 'apagado por defecto: Mi aula no muestra monedas')
await rpc(host, 'set_gamification', [subj.id, true, true])
const { rows: cls } = await admin.query(
  `insert into public.attendance_classes (teacher_id, subject_id, class_date, starts_at) select $1, $2, d::date, '19:00' from generate_series(current_date - 10, current_date - 6, interval '1 day') d returning id`, [TEACHER, subj.id])
for (const c of cls) await admin.query(`insert into public.attendance_records (teacher_id, class_id, student_id, status) values ($1, $2, $3, 'present'), ($1, $2, $4, 'absent')`, [TEACHER, c.id, st[0].id, st[1].id])
await rpc(anon, 'portal_submit', [C, st[0].code, null, d.id, 'https://drive.google.com/a', null])
await rpc(host, 'save_detail_scores', [d.id, JSON.stringify([{ student_id: st[0].id, points: 10 }])])
await host.query(`insert into public.coin_awards (subject_id, student_id, amount, reason) values ($1, $2, 15, 'Participación destacada')`, [subj.id, st[0].id])
let me = await rpc(anon, 'portal_coins', [C, st[0].code, null])
// 5 clases × 2 + 1 entrega a tiempo × 10 + 1 nota completa × 5 + 15 del docente = 40
check(me.enabled && me.me.total === 40 && me.me.auto === 25 && me.me.manual === 15, 'suma monedas por asistir, entregar a tiempo, nota completa y premio del docente')
check(me.me.badges.includes('attendance') && me.me.badges.includes('perfect'), 'gana las insignias de asistencia perfecta y nota perfecta')
check(me.ranking.length >= 3 && me.ranking[0].me && /^\S+ \S\.$/.test(me.ranking[0].name), 'ranking con nombre e inicial (sin RU ni apellido completo)')
let denied = ''
try {
  await anon.query(`select * from public.coin_awards`)
} catch (e) {
  denied = e.message
}
check(denied !== '', 'un visitante no lee las monedas de otros')

console.log('▶ Canjes')
const { rows: [rw] } = await host.query(`insert into public.rewards (subject_id, name, cost) values ($1, 'Un día más para entregar', 30) returning id`, [subj.id])
const { rows: [rw2] } = await host.query(`insert into public.rewards (subject_id, name, cost) values ($1, 'Punto extra', 500) returning id`, [subj.id])
check((await rpc(anon, 'portal_redeem', [C, st[0].code, null, rw2.id])).error === 'coins', 'sin monedas suficientes no se canjea')
const r1 = await rpc(anon, 'portal_redeem', [C, st[0].code, null, rw.id])
check(r1.ok && r1.left === 10, 'canjea y le quedan 10 monedas')
check((await rpc(anon, 'portal_redeem', [C, st[0].code, null, rw.id])).error === 'coins', 'el canje pendiente ya descuenta las monedas')
const board = await rpc(host, 'coins_board', [subj.id])
check(board.redemptions.length === 1 && board.redemptions[0].status === 'pending', 'el docente ve el canje por validar')
check((await rpc(host, 'teacher_feed', [14])).some((e) => e.type === 'redemption'), 'y le llega a la campana')
await rpc(host, 'decide_redemption', [board.redemptions[0].id, 'rejected', 'Ya pasó la fecha'])
me = await rpc(anon, 'portal_coins', [C, st[0].code, null])
check(me.me.total === 40 && me.redemptions[0].status === 'rejected', 'si lo rechaza, recupera sus monedas')

console.log('▶ Monedas de Londra')
await admin.query(`create table if not exists public.import_backup_londra (id bigserial primary key, kind text not null, data jsonb not null, created_at timestamptz not null default now())`)
await admin.query(`delete from public.import_backup_londra where kind = 'gamification'`)
await admin.query(`insert into public.import_backup_londra (kind, data) values ('gamification', $1)`, [
  JSON.stringify({ subject: subj.id, coins: { [st[2].code]: 3 }, rewards: [{ name: 'Participación en clases', cost: 15, points: 1 }] }),
])
for (let i = 0; i < 2; i++) execFileSync('psql', ['-h', '/tmp', '-p', '5544', '-U', 'postgres', '-d', 't', '-q', '-v', 'ON_ERROR_STOP=1', '-f', 'supabase/migrations/20261212_0041_competencias_gamificacion.sql'], { stdio: 'pipe' })
const { rows: lc } = await admin.query(`select amount from public.coin_awards where student_id = $1 and reason = 'Monedas de Londra'`, [st[2].id])
check(lc.length === 1 && lc[0].amount === 3, 'trae las monedas de Londra una sola vez (aunque se ejecute dos veces)')
check((await admin.query(`select 1 from public.rewards where subject_id = $1 and name = 'Participación en clases'`, [subj.id])).rowCount === 1, 'y el premio del catálogo de Londra')

await Promise.all([admin.end(), host.end(), anon.end()])
console.log(failures ? `✖ ${failures} fallas` : '✓ Competencias y gamificación: todo correcto')
process.exit(failures ? 1 : 0)
