// Prueba de 0038: tareas con entrega, política de atraso, rúbricas y publicación de notas.
// Uso: node tests/load/tasks-test.mjs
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
  `select s.id, s.university_code code from public.students s join public.enrollments e on e.student_id = s.id where e.subject_id = $1 and e.active order by s.university_code limit 3`, [subj.id])
await admin.query(`update public.students set ci = null where id = any($1)`, [st.map((s) => s.id)])
const C = subj.portal_code

await rpc(host, 'save_grading_plan', [subj.id, 51, JSON.stringify([{ term: 1, category: 'Trabajos', weight: 100, source: 'manual' }])])
const { rows: [it] } = await admin.query(`select gi.id from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = $1`, [subj.id])
const past = new Date(Date.now() - 2.5 * 86400e3).toISOString()
const future = new Date(Date.now() + 3 * 86400e3).toISOString()
const ins = async (title, extra) =>
  (await host.query(
    `insert into public.grading_details (item_id, title, max_points, allow_submission, due_at, late_policy, late_penalty) values ($1, $2, 10, true, $3, $4, $5) returning id, published`,
    [it.id, title, extra.due, extra.policy ?? 'accept', extra.penalty ?? 0],
  )).rows[0]

console.log('▶ Publicación')
const t1 = await ins('Infografía', { due: past, policy: 'penalty', penalty: 10 })
const t2 = await ins('Video', { due: past, policy: 'reject' })
const t3 = await ins('Informe', { due: future })
check(t1.published === false, 'un detalle nuevo empieza sin publicar')
let gbT = await rpc(host, 'gradebook', [subj.id])
check(gbT.details.length === 3, 'el docente ve todos sus detalles en la libreta')
let gbS = await rpc(anon, 'portal_grades', [C, st[0].code, null])
check(gbS.details.length === 0, 'el estudiante no ve detalles sin publicar en «Mis notas»')

console.log('▶ Entregas desde Mi aula')
let T = await rpc(anon, 'portal_tasks', [C, st[0].code, null])
check(T.ok && T.tasks.length === 3, 'el estudiante ve las 3 tareas que piden entrega')
check(T.tasks.every((x) => x.score === null), 'sin notas publicadas, no ve ninguna nota')
check((await rpc(anon, 'portal_submit', [C, st[0].code, null, t1.id, 'no es un enlace', null])).error === 'link', 'rechaza algo que no es un enlace')
let r = await rpc(anon, 'portal_submit', [C, st[0].code, null, t1.id, 'https://drive.google.com/file/d/abc', 'Mi infografía'])
check(r.ok && r.late === true, 'entrega con atraso aceptada (política: descuento)')
check((await rpc(anon, 'portal_submit', [C, st[0].code, null, t2.id, 'https://youtu.be/x', null])).error === 'late', 'fuera de plazo no se recibe si la política lo prohíbe')
r = await rpc(anon, 'portal_submit', [C, st[0].code, null, t3.id, 'https://docs.google.com/a', null])
r = await rpc(anon, 'portal_submit', [C, st[0].code, null, t3.id, 'https://docs.google.com/b', 'corregido'])
check(r.ok && r.attempts === 2 && !r.late, 'puede reemplazar su entrega antes de que la califiquen')
const { rows: subs } = await host.query(`select link from public.submissions where detail_id = $1`, [t3.id])
check(subs.length === 1 && subs[0].link.endsWith('/b'), 'el docente ve la entrega más reciente')
let denied = ''
try {
  await anon.query(`select * from public.submissions`)
} catch (e) {
  denied = e.message
}
check(denied !== '', 'un visitante no puede leer las entregas')
check((await rpc(anon, 'portal_submit', [C, st[1].code, null, it.id, 'https://x.com/a', null])).error === 'task', 'no se puede entregar en algo que no es una tarea')

console.log('▶ Calificar con rúbrica')
const { rows: [rub] } = await host.query(
  `insert into public.rubrics (title, criteria) values ('Infografía', $1) returning id`,
  [JSON.stringify([{ name: 'Contenido', levels: [{ label: 'Bien', points: 6 }, { label: 'Regular', points: 3 }] }, { name: 'Diseño', levels: [{ label: 'Bien', points: 4 }, { label: 'Regular', points: 2 }] }])],
)
await host.query(`update public.grading_details set rubric_id = $1 where id = $2`, [rub.id, t1.id])
check((await err(host, 'close_detail', [t1.id, true])).includes('sin calificar'), 'no deja finalizar la revisión con entregas sin calificar')
check((await err(host, 'save_detail_scores', [t1.id, JSON.stringify([{ student_id: st[0].id, points: 11 }])])).includes('puntaje máximo'), 'la nota no puede pasar del máximo')
await rpc(host, 'save_detail_scores', [t1.id, JSON.stringify([{ student_id: st[0].id, points: 8, rubric: { 0: 0, 1: 1 } }])])
const { rows: [sc] } = await admin.query(`select points, rubric from public.detail_scores where detail_id = $1 and student_id = $2`, [t1.id, st[0].id])
check(Number(sc.points) === 8 && sc.rubric['1'] === 1, 'guarda la nota y los niveles elegidos de la rúbrica')
check((await rpc(anon, 'portal_submit', [C, st[0].code, null, t1.id, 'https://drive.google.com/otra', null])).error === 'graded', 'ya calificada, no se puede reemplazar la entrega')
let rubDenied = ''
try {
  const x = await anon.query(`select * from public.rubrics`)
  rubDenied = x.rowCount ? '' : 'vacío'
} catch (e) {
  rubDenied = e.message
}
check(rubDenied !== '', 'las rúbricas son solo del docente')

console.log('▶ Publicar notas')
check((await rpc(host, 'publish_details', [[t1.id, t3.id], true])) === 2, 'publica dos detalles a la vez')
gbS = await rpc(anon, 'portal_grades', [C, st[0].code, null])
check(gbS.details.length === 2 && !gbS.details.some((d) => d.id === t2.id), '«Mis notas» muestra solo lo publicado')
check(gbS.submissions.length === 2 && gbS.submissions.every((s) => s.student_id === st[0].id), 'y solo sus propias entregas (para calcular el atraso)')
T = await rpc(anon, 'portal_tasks', [C, st[0].code, null])
check(Number(T.tasks.find((x) => x.id === t1.id).score.points) === 8, 'en Tareas ve su nota publicada')
check(T.tasks.find((x) => x.id === t2.id).score === null, 'y no la de un detalle sin publicar')

console.log('▶ Libreta cerrada')
await rpc(host, 'set_gradebook_closed', [subj.id, true, null])
check((await rpc(anon, 'portal_submit', [C, st[2].code, null, t3.id, 'https://drive.google.com/z', null])).error === 'closed', 'con la libreta cerrada no se reciben entregas')
await rpc(host, 'set_gradebook_closed', [subj.id, false, 'Prueba automática de reapertura'])

console.log('▶ Exportar datos')
const ex = await rpc(host, 'student_data_export', [st[0].id])
check(ex.entregas.length === 2, 'la exportación incluye sus entregas')

await Promise.all([admin.end(), host.end(), anon.end()])
console.log(failures ? `✖ ${failures} fallas` : '✓ Tareas y rúbricas: todo correcto')
process.exit(failures ? 1 : 0)
