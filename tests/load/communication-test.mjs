// Prueba de 0039: avisos, consultas, novedades y correos automáticos nuevos.
// Uso: node tests/load/communication-test.mjs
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
const C = subj.portal_code
await admin.query(`update public.students set ci = null, email = null where teacher_id = $1`, [TEACHER])
await admin.query(`update public.students set email = 'e' || university_code || '@ejemplo.bo' where id = any($1)`, [[st[0].id, st[1].id]])
await admin.query(`insert into public.teacher_settings (teacher_id, sheets_token, sheets_webapp_url) values ($1, 'tok_com', 'https://script.google.com/x')
                   on conflict (teacher_id) do update set sheets_token = 'tok_com', sheets_webapp_url = excluded.sheets_webapp_url`, [TEACHER])
await rpc(host, 'mail_set', [true])
await admin.query(`delete from public.mail_outbox`)
const queued = async (kind) => (await admin.query(`select student_id, not_before from public.mail_outbox where kind = $1 and sent_at is null`, [kind])).rows

console.log('▶ Avisos')
const { rows: [ann] } = await host.query(`insert into public.announcements (subject_id, title, body, pinned, email) values ($1, 'Examen el lunes', 'Traigan calculadora.', true, true) returning id`, [subj.id])
await host.query(`insert into public.announcements (subject_id, title, body) values ($1, 'Material subido', 'Revisen la carpeta.')`, [subj.id])
check((await queued('notice')).length === 2, 'el aviso «por correo» se pone en cola para los 2 estudiantes con correo')
let feed = await rpc(anon, 'portal_feed', [C, st[0].code, null])
check(feed.ok && feed.announcements.length === 2 && feed.announcements[0].pinned, 'Mi aula muestra los avisos, el fijado primero')
check(feed.events.some((e) => e.type === 'announcement' && e.ref === ann.id), 'y aparecen en Novedades')
let denied = ''
try {
  await anon.query(`select * from public.announcements`)
} catch (e) {
  denied = e.message
}
check(denied !== '', 'un visitante no lee los avisos directamente')

console.log('▶ Tareas, recordatorios y notas publicadas')
await rpc(host, 'save_grading_plan', [subj.id, 51, JSON.stringify([{ term: 1, category: 'Trabajos', weight: 100, source: 'manual' }])])
const { rows: [it] } = await admin.query(`select gi.id from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = $1`, [subj.id])
const due = new Date(Date.now() + 3 * 86400e3)
const { rows: [d] } = await host.query(
  `insert into public.grading_details (item_id, title, max_points, allow_submission, due_at) values ($1, 'Ensayo', 10, true, $2) returning id`, [it.id, due.toISOString()])
check((await queued('task')).length === 2, 'tarea nueva con entrega: aviso por correo')
const rem = await queued('reminder')
check(rem.length === 2 && Math.abs(new Date(rem[0].not_before) - (due - 86400e3)) < 5000, 'y recordatorio programado un día antes de vencer')
const due2 = new Date(Date.now() + 5 * 86400e3)
await host.query(`update public.grading_details set due_at = $1 where id = $2`, [due2.toISOString(), d.id])
check(Math.abs(new Date((await queued('reminder'))[0].not_before) - (due2 - 86400e3)) < 5000, 'si cambia la fecha, el recordatorio se mueve')
await rpc(host, 'save_detail_scores', [d.id, JSON.stringify([{ student_id: st[0].id, points: 9, feedback: 'Muy bien' }])])
check((await queued('detail_grade')).length === 0, 'sin publicar: no se avisa la nota')
await rpc(host, 'publish_details', [[d.id], true])
check((await queued('detail_grade')).length === 1, 'al publicar: se avisa la nota a quien la tiene')
feed = await rpc(anon, 'portal_feed', [C, st[0].code, null])
check(feed.events.some((e) => e.type === 'grade' && e.detail === '9 / 10') && feed.events.some((e) => e.type === 'task'), 'Novedades muestra la tarea y la nota publicada')

console.log('▶ Consultas')
check((await rpc(anon, 'portal_send_message', [C, st[0].code, null, 'Profe, ¿el ensayo es en APA?'])).ok, 'el estudiante escribe una consulta')
check((await rpc(anon, 'portal_send_message', [C, st[0].code, null, ' '])).error === 'empty', 'no envía mensajes vacíos')
let inbox = await rpc(host, 'inbox', [null])
check(inbox.length === 1 && inbox[0].unread === 1 && inbox[0].code === st[0].code, 'el docente la ve en su bandeja como no leída')
let tf = await rpc(host, 'teacher_feed', [14])
check(tf.some((e) => e.type === 'message'), 'y en sus notificaciones')
const th = await rpc(host, 'thread', [subj.id, st[0].id])
check(th.length === 1 && (await rpc(host, 'inbox', [null]))[0].unread === 0, 'al abrirla queda leída')
await rpc(host, 'reply_message', [subj.id, st[0].id, 'Sí, normas APA 7.'])
check((await queued('message')).length === 1, 'la respuesta se avisa por correo (si no la lee antes)')
const pm = await rpc(anon, 'portal_messages', [C, st[0].code, null])
check(pm.ok && pm.messages.length === 2 && pm.messages[1].from_teacher, 'el estudiante ve la conversación')
check((await rpc(anon, 'portal_messages', [C, st[1].code, null])).messages.length === 0, 'cada estudiante ve solo la suya')
check((await err(host, 'reply_message', [subj.id, '00000000-0000-0000-0000-000000000000', 'x'])).includes('no está inscrito'), 'no se escribe a alguien que no es del curso')
for (let i = 0; i < 14; i++) await rpc(anon, 'portal_send_message', [C, st[1].code, null, `mensaje ${i}`])
check((await rpc(anon, 'portal_send_message', [C, st[1].code, null, 'uno más'])).ok === true, 'hasta 15 por hora')
check((await rpc(anon, 'portal_send_message', [C, st[1].code, null, 'otro'])).error === 'too_many', 'el mensaje 16 en una hora se rechaza')

console.log('▶ Licencias')
const lv = await rpc(anon, 'portal_request_leave', [C, st[0].code, null, new Date().toISOString().slice(0, 10), null, 'salud', 'Cita médica con el doctor'])
tf = await rpc(host, 'teacher_feed', [14])
check(tf.some((e) => e.type === 'leave'), 'la licencia pendiente aparece en las notificaciones del docente')
await rpc(host, 'decide_leave', [lv.id, 'approved', 'Que te mejores'])
check((await queued('leave')).length === 1, 'la respuesta a la licencia se avisa por correo')

console.log('▶ El correo')
await admin.query(`update public.mail_outbox set not_before = now() - interval '1 minute' where kind <> 'reminder'`)
const pull = await rpc(anon, 'mail_pull', ['tok_com', 50])
const mine = pull.messages.find((m) => m.to.startsWith(`e${st[0].code}`.toLowerCase()) || m.to.startsWith(`e${st[0].code}`))
check(!!mine, 'el estudiante recibe un solo correo con todo lo pendiente')
check(mine && mine.html.includes('AVISO') && mine.html.includes('Examen el lunes'), 'incluye el aviso')
check(mine && !mine.html.includes('TAREA NUEVA'), 'no avisa una tarea que ya tiene nota')
check(mine && mine.html.includes('9 / 10') && mine.html.includes('Muy bien'), 'incluye la nota publicada y el comentario')
check(mine && mine.html.includes('Validada'), 'incluye la licencia validada')
check(mine && !mine.html.includes('APA 7'), 'no envía una respuesta que ya leyó en Mi aula')
check(mine && mine.html.includes('Yaguar') && mine.subject.includes('DEMO 023'), 'lleva la marca y la sigla en el asunto')
const other = pull.messages.find((m) => m !== mine)
check(other && other.html.includes('TAREA NUEVA') && other.html.includes('Ensayo'), 'quien no entregó recibe el aviso de la tarea')
check(!pull.messages.some((m) => m.html.includes('VENCE MAÑANA')), 'el recordatorio espera hasta un día antes')
await admin.query(`update public.mail_outbox set not_before = now() - interval '1 minute' where kind = 'reminder'`)
await rpc(anon, 'portal_submit', [C, st[1].code, null, d.id, 'https://drive.google.com/x', null])
const pull2 = await rpc(anon, 'mail_pull', ['tok_com', 50])
check(!pull2.messages.some((m) => m.html.includes('VENCE MAÑANA')), 'no se recuerda una tarea ya entregada')

await Promise.all([admin.end(), host.end(), anon.end()])
console.log(failures ? `✖ ${failures} fallas` : '✓ Comunicación: todo correcto')
process.exit(failures ? 1 : 0)
