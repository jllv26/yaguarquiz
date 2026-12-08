// Prueba de 0037: límite de intentos de CI, cierre de la libreta, errores de la app y exportar datos.
// Uso: node tests/load/security-test.mjs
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
  `select s.id, s.university_code code from public.students s join public.enrollments e on e.student_id = s.id where e.subject_id = $1 and e.active order by s.university_code limit 2`, [subj.id])
await admin.query(`update public.students set ci = '4202641' where id = $1`, [st[0].id])

console.log('▶ Límite de intentos con el CI')
check((await rpc(anon, 'portal_lookup', [subj.portal_code, st[0].code, '641'])).step === 'list', 'con el CI correcto entra')
for (let i = 1; i <= 4; i++) await rpc(anon, 'portal_lookup', [subj.portal_code, st[0].code, '000'])
check((await rpc(anon, 'portal_lookup', [subj.portal_code, st[0].code, '111'])).error === 'locked', 'a la 5.ª falla queda bloqueado')
check((await rpc(anon, 'portal_lookup', [subj.portal_code, st[0].code, '641'])).error === 'locked', 'bloqueado, ni con el CI correcto entra')
check((await rpc(anon, 'portal_grades', [subj.portal_code, st[0].code, '641'])).error === 'locked', '«Mis notas» también respeta el bloqueo')
const rec = await rpc(host, 'access_failures_recent', [72])
check(rec.length === 1 && rec[0].fails === 5 && rec[0].locked, 'el docente ve los 5 intentos y el bloqueo')
check((await rpc(host, 'unlock_student_access', [st[0].id])) === 5, 'el docente lo desbloquea')
check((await rpc(anon, 'portal_lookup', [subj.portal_code, st[0].code, '641'])).step === 'list', 'después de desbloquear, entra')
check((await rpc(anon, 'portal_lookup', [subj.portal_code, st[1].code, null])).step !== undefined, 'un estudiante sin CI registrado sigue entrando con su RU')

console.log('▶ Cierre de la libreta')
await rpc(host, 'save_grading_plan', [subj.id, 51, JSON.stringify([{ term: 1, category: 'Prácticas', weight: 100, source: 'manual' }])])
const { rows: [it] } = await admin.query(`select gi.id from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = $1`, [subj.id])
const { rows: [d] } = await host.query(`insert into public.grading_details (item_id, title, max_points) values ($1, 'Prác. 1', 5) returning id`, [it.id])
await rpc(host, 'save_detail_scores', [d.id, JSON.stringify([{ student_id: st[0].id, points: 4 }])])
check(!!(await rpc(host, 'set_gradebook_closed', [subj.id, true, null])), 'cierra la libreta')
check((await err(host, 'save_detail_scores', [d.id, JSON.stringify([{ student_id: st[0].id, points: 5 }])])).includes('cerrada'), 'cerrada: no se cambian notas de detalles')
check((await err(host, 'save_manual_score', [it.id, st[0].id, 80])).includes('cerrada'), 'cerrada: no se cambian notas directas')
check((await err(host, 'save_attendance', [subj.id, '2026-07-22', '21:30', '23:00', JSON.stringify([{ student_id: st[0].id, status: 'absent' }]), null])).includes('cerrada'), 'cerrada: no se cambia la asistencia')
check((await err(host, 'set_gradebook_closed', [subj.id, false, 'corto'])).includes('motivo'), 'reabrir exige un motivo')
check((await rpc(host, 'set_gradebook_closed', [subj.id, false, 'Corrección de nota por reclamo del estudiante'])) === null, 'reabre con motivo')
check((await rpc(host, 'save_detail_scores', [d.id, JSON.stringify([{ student_id: st[0].id, points: 5 }])])) === 1, 'reabierta: se puede corregir')
const stt = await rpc(host, 'gradebook_status', [subj.id])
check(stt.log.length === 2 && stt.log[0].action === 'reopen', 'el cierre y la reapertura quedan registrados')

console.log('▶ Errores de la app')
await rpc(anon, 'log_client_error', [JSON.stringify({ path: '/aula', message: 'TypeError: x is undefined', detail: 'stack…' })])
await rpc(anon, 'log_client_error', [JSON.stringify({ path: '/aula', message: 'TypeError: x is undefined' })])
let denied = ''
try {
  await anon.query(`select * from public.client_errors`)
} catch (e) {
  denied = e.message
}
check(denied !== '', 'un visitante no puede leer los errores')
const errs = await rpc(host, 'client_errors_recent', [7])
check(Array.isArray(errs), 'el docente consulta los errores (solo el administrador los ve)')

console.log('▶ Exportar datos de un estudiante')
const ex = await rpc(host, 'student_data_export', [st[0].id])
check(ex.estudiante.university_code === st[0].code && ex.notas_detalles.length >= 1 && ex.intentos_fallidos >= 0, 'exporta sus datos, notas y asistencia')
check(!('teacher_id' in ex.estudiante), 'no incluye datos internos')

console.log('▶ Funciones internas (Security Advisor)')
const { rows: exposed } = await admin.query(
  `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.proname like '\\_%'
      and (has_function_privilege('anon', p.oid, 'execute') or (p.proname <> '_on_leave' and has_function_privilege('authenticated', p.oid, 'execute')))`)
check(exposed.length === 0, `ninguna función interna SECURITY DEFINER se puede llamar desde la API${exposed.length ? ': ' + exposed.map((r) => r.proname).join(', ') : ''}`)
const { rows: mutable } = await admin.query(
  `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`)
check(mutable.length === 0, `todas las funciones tienen search_path fijo${mutable.length ? ': ' + mutable.map((r) => r.proname).join(', ') : ''}`)

await Promise.all([admin.end(), host.end(), anon.end()])
console.log(failures ? `✖ ${failures} fallas` : '✓ Seguridad: todo correcto')
process.exit(failures ? 1 : 0)
