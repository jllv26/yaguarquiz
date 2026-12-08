-- =====================================================================
-- Yaguar UAP · 0037 · Seguridad e integridad
--   1. Límite de intentos con el CI equivocado: 5 fallas en 15 minutos bloquean ese RU 15 minutos
--      (Mi aula, Mis notas, asistencia, exámenes, tareas, en vivo y exposiciones). El docente ve los
--      intentos fallidos y puede desbloquear.
--   2. Cierre de la libreta: al cerrar una asignatura (acta emitida) nadie puede cambiar notas,
--      asistencia ni licencias hasta reabrirla con un motivo; todo queda registrado.
--   3. Registro de errores de la app (para enterarse de fallas que ven los estudiantes).
--   4. Exportar todos los datos de un estudiante (derecho de acceso).
-- Idempotente.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Intentos fallidos de CI
-- ---------------------------------------------------------------------
create table if not exists public.access_failures (
  id          bigint generated always as identity primary key,
  teacher_id  uuid not null references public.teachers (id) on delete cascade,
  student_id  uuid not null references public.students (id) on delete cascade,
  source      text,
  created_at  timestamptz not null default now()
);
create index if not exists idx_access_failures_student on public.access_failures (student_id, created_at desc);
create index if not exists idx_access_failures_teacher on public.access_failures (teacher_id, created_at desc);
alter table public.access_failures enable row level security;
revoke all on public.access_failures from anon;
grant select, delete on public.access_failures to authenticated;
drop policy if exists owner_select on public.access_failures;
create policy owner_select on public.access_failures for select to authenticated
  using (teacher_id = (select auth.uid()) and (select public.is_teacher()));
drop policy if exists owner_delete on public.access_failures;
create policy owner_delete on public.access_failures for delete to authenticated
  using (teacher_id = (select auth.uid()) and (select public.is_teacher()));

-- 'ok' · 'ci' (no coincide) · 'locked' (5 fallas en 15 minutos). Sin CI registrado: siempre 'ok'.
-- p_source = null → solo consulta (no registra otra falla).
create or replace function public._ci_guard(p_student uuid, p_ci text, p_source text)
returns text language plpgsql security definer set search_path = '' as $$
declare st public.students; v_ci text; v_in text; v_fails int;
begin
  select * into st from public.students where id = p_student;
  v_ci := regexp_replace(coalesce(st.ci, ''), '\D', '', 'g');
  if st.id is null or length(v_ci) < 3 then return 'ok'; end if;
  select count(*) into v_fails from public.access_failures where student_id = st.id and created_at > now() - interval '15 minutes';
  if v_fails >= 5 then return 'locked'; end if;
  v_in := regexp_replace(coalesce(p_ci, ''), '\D', '', 'g');
  if length(v_in) >= 3 and right(v_in, 3) = right(v_ci, 3) then return 'ok'; end if;
  if p_source is null then return 'ci'; end if;
  insert into public.access_failures (teacher_id, student_id, source) values (st.teacher_id, st.id, left(p_source, 40));
  return case when v_fails + 1 >= 5 then 'locked' else 'ci' end;
end $$;
revoke all on function public._ci_guard(uuid, text, text) from public, anon, authenticated;

-- Intentos fallidos recientes (para el panel) y desbloqueo
create or replace function public.access_failures_recent(p_hours int default 72)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.last_at desc), '[]'::jsonb) from (
    select s.id student_id, s.university_code code, s.last_names || ', ' || s.first_names as name, count(*)::int fails,
           max(f.created_at) last_at, string_agg(distinct f.source, ', ') sources,
           count(*) filter (where f.created_at > now() - interval '15 minutes') >= 5 as locked
      from public.access_failures f join public.students s on s.id = f.student_id
     where f.teacher_id = auth.uid() and public.is_teacher() and f.created_at > now() - make_interval(hours => greatest(1, least(p_hours, 720)))
     group by s.id
  ) x;
$$;
revoke all on function public.access_failures_recent(int) from public, anon;
grant execute on function public.access_failures_recent(int) to authenticated;

create or replace function public.unlock_student_access(p_student uuid)
returns int language plpgsql security invoker set search_path = '' as $$
declare n int;
begin
  if not public.is_teacher() or not public.owns('students', p_student) then raise exception 'El estudiante no existe o no es tuyo'; end if;
  delete from public.access_failures where student_id = p_student and created_at > now() - interval '15 minutes';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.unlock_student_access(uuid) from public, anon;
grant execute on function public.unlock_student_access(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- Entradas del estudiante con el control de intentos (copias de 0012, 0020, 0035 y 0036 con _ci_guard)
-- ---------------------------------------------------------------------
create or replace function public.join_session(
  p_pin text, p_code text default null, p_ci text default null, p_nickname text default null,
  p_avatar jsonb default '{}'::jsonb, p_device text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.sessions;
  st public.students;
  p public.participants;
  v_nick text;
  v_dup int;
  v_guard text;
begin
  select * into s from public.sessions where pin = btrim(p_pin) and status <> 'finished' order by created_at desc limit 1;
  if s.id is null then return jsonb_build_object('ok', false, 'error', 'pin'); end if;
  if s.mode = 'live' and s.status = 'scheduled' then return jsonb_build_object('ok', false, 'error', 'not_open'); end if;

  if s.identification = 'roster' then
    select st0.* into st from public.students st0
      join public.enrollments e on e.student_id = st0.id and e.subject_id = s.subject_id and e.active
     where st0.teacher_id = s.teacher_id and st0.university_code = public.normalize_code(p_code) and st0.active;
    if st.id is null then return jsonb_build_object('ok', false, 'error', 'not_enrolled'); end if;
    -- Si el estudiante no tiene CI registrado, entra solo con su RU (no se le puede verificar)
    if s.require_ci then
      v_guard := public._ci_guard(st.id, p_ci, case when s.mode = 'exam' then 'examen' when s.mode = 'homework' then 'tarea' else 'en vivo' end);
      if v_guard <> 'ok' then return jsonb_build_object('ok', false, 'error', v_guard); end if;
    end if;
    select * into p from public.participants where session_id = s.id and student_id = st.id for update;
    if p.id is not null then
      if p.kicked then return jsonb_build_object('ok', false, 'error', 'kicked'); end if;
      -- En examen y en vivo el RU queda atado a un dispositivo; en tarea (en casa) se puede cambiar de equipo
      if p.device_id is not null and p_device is not null and p.device_id <> p_device and s.mode <> 'homework' then
        update public.participants set takeover_pending = true where id = p.id;
        return jsonb_build_object('ok', false, 'error', 'other_device');
      end if;
      update public.participants
         set device_id = coalesce(p_device, device_id), connected = true, last_ping = now(), takeover_pending = false,
             avatar = case when p_avatar is not null and p_avatar <> '{}'::jsonb then p_avatar else avatar end
       where id = p.id returning * into p;
      return jsonb_build_object('ok', true, 'token', p.token, 'nickname', p.nickname, 'rejoined', true);
    end if;
    if not s.allow_late_join and s.phase <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'started'); end if;
    if s.mode <> 'live' and public._window(s) = 'closed' then return jsonb_build_object('ok', false, 'error', 'finished'); end if;
    -- Nombre visible: primer nombre + inicial del apellido (con RU si se repite)
    v_nick := split_part(st.first_names, ' ', 1) || ' ' || left(st.last_names, 1) || '.';
    select count(*) into v_dup from public.participants where session_id = s.id and nickname = v_nick;
    if v_dup > 0 then v_nick := v_nick || ' (' || right(st.university_code, 4) || ')'; end if;
    insert into public.participants (teacher_id, session_id, student_id, nickname, avatar, device_id)
    values (s.teacher_id, s.id, st.id, v_nick, coalesce(p_avatar, '{}'::jsonb), p_device)
    returning * into p;
  else
    v_nick := regexp_replace(btrim(coalesce(p_nickname, '')), '\s+', ' ', 'g');
    if length(v_nick) < 2 or length(v_nick) > 20 then return jsonb_build_object('ok', false, 'error', 'nickname_length'); end if;
    if public._bad_nickname(v_nick) then return jsonb_build_object('ok', false, 'error', 'nickname_bad'); end if;
    select * into p from public.participants where session_id = s.id and student_id is null and lower(nickname) = lower(v_nick);
    if p.id is not null then
      if p.kicked then return jsonb_build_object('ok', false, 'error', 'kicked'); end if;
      if p_device is not null and p.device_id = p_device then
        update public.participants set connected = true, last_ping = now() where id = p.id;
        return jsonb_build_object('ok', true, 'token', p.token, 'nickname', p.nickname, 'rejoined', true);
      end if;
      return jsonb_build_object('ok', false, 'error', 'nickname_taken');
    end if;
    if not s.allow_late_join and s.phase <> 'lobby' then return jsonb_build_object('ok', false, 'error', 'started'); end if;
    if s.mode <> 'live' and public._window(s) = 'closed' then return jsonb_build_object('ok', false, 'error', 'finished'); end if;
    insert into public.participants (teacher_id, session_id, nickname, avatar, device_id)
    values (s.teacher_id, s.id, v_nick, coalesce(p_avatar, '{}'::jsonb), p_device)
    returning * into p;
  end if;
  return jsonb_build_object('ok', true, 'token', p.token, 'nickname', p.nickname, 'rejoined', false);
end $$;

create or replace function public.presentation_join(p_pin text, p_code text, p_ci text default null, p_device text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.presentations; st public.students; pa public.presentation_participants; v_guard text;
begin
  select * into r from public.presentations where pin = btrim(p_pin) and status <> 'closed' order by created_at desc limit 1;
  if r.id is null then return jsonb_build_object('ok', false, 'error', 'pin'); end if;
  select s.* into st from public.students s join public.enrollments e on e.student_id = s.id and e.subject_id = r.subject_id and e.active
   where s.teacher_id = r.teacher_id and upper(regexp_replace(s.university_code, '\s+', '', 'g')) = upper(regexp_replace(coalesce(p_code, ''), '\s+', '', 'g'))
   limit 1;
  if st.id is null then return jsonb_build_object('ok', false, 'error', 'not_enrolled'); end if;
  -- Si el estudiante no tiene CI registrado, entra solo con su RU (no se le puede verificar)
  if coalesce((r.settings ->> 'require_ci')::boolean, false) then
    v_guard := public._ci_guard(st.id, p_ci, 'exposición');
    if v_guard = 'ci' then return jsonb_build_object('ok', false, 'error', 'bad_ci'); end if;
    if v_guard <> 'ok' then return jsonb_build_object('ok', false, 'error', v_guard); end if;
  end if;
  select * into pa from public.presentation_participants where presentation_id = r.id and student_id = st.id;
  if pa.id is not null then
    if pa.device_id is not null and p_device is not null and pa.device_id <> p_device then
      return jsonb_build_object('ok', false, 'error', 'other_device');
    end if;
    update public.presentation_participants set device_id = coalesce(device_id, p_device), last_ping = now() where id = pa.id;
    return jsonb_build_object('ok', true, 'token', pa.token, 'rejoined', true);
  end if;
  insert into public.presentation_participants (teacher_id, presentation_id, student_id, device_id)
  values (r.teacher_id, r.id, st.id, p_device)
  on conflict (presentation_id, student_id) do nothing
  returning * into pa;
  if pa.id is null then select * into pa from public.presentation_participants where presentation_id = r.id and student_id = st.id; end if;
  return jsonb_build_object('ok', true, 'token', pa.token, 'rejoined', false);
end $$;

create or replace function public.portal_lookup(p_code text, p_ru text, p_ci text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare sj public.subjects; st public.students; v_ci text; v_items jsonb; v_guard text;
begin
  select * into sj from public.subjects where upper(portal_code) = upper(btrim(coalesce(p_code, '')));
  if sj.id is null then return jsonb_build_object('ok', false, 'error', 'code'); end if;
  if coalesce(btrim(p_ru), '') = '' then
    return jsonb_build_object('ok', true, 'step', 'ru', 'subject', sj.code || ' – ' || sj.name, 'parallel', sj.parallel);
  end if;
  select s.* into st from public.students s join public.enrollments e on e.student_id = s.id and e.subject_id = sj.id and e.active
   where s.teacher_id = sj.teacher_id and s.university_code = btrim(p_ru) and s.active;
  if st.id is null then return jsonb_build_object('ok', false, 'error', 'ru'); end if;
  v_ci := regexp_replace(coalesce(st.ci, ''), '\D', '', 'g');
  if length(v_ci) >= 3 then
    if coalesce(btrim(p_ci), '') = '' then
      return jsonb_build_object('ok', true, 'step', 'ci', 'subject', sj.code || ' – ' || sj.name, 'name', initcap(lower(split_part(st.first_names, ' ', 1))));
    end if;
    v_guard := public._ci_guard(st.id, p_ci, 'mi aula');
    if v_guard <> 'ok' then return jsonb_build_object('ok', false, 'error', v_guard); end if;
  end if;

  select coalesce(jsonb_agg(x order by x.ord, x.closes nulls last, x.title), '[]'::jsonb) into v_items from (
    select s.id, s.pin, s.mode, q.title, q.settings -> 'activity' ->> 'type' as activity,
           s.scheduled_start as opens, s.scheduled_end as closes, s.max_attempts, s.time_limit_sec,
           public._window(s) as win, gi.category,
           coalesce(st2.done, 0) as done, st2.best, coalesce(st2.in_progress, false) as in_progress,
           case public._window(s) when 'open' then 0 when 'not_open' then 1 else 2 end as ord
      from public.sessions s
      join public.quizzes q on q.id = s.quiz_id
      left join public.grading_items gi on gi.id = s.grading_item_id
      left join lateral (
        select count(*) filter (where a.submitted_at is not null) as done,
               max(a.grade) filter (where a.submitted_at is not null) as best,
               bool_or(a.submitted_at is null) as in_progress
          from public.participants p join public.attempts a on a.participant_id = p.id
         where p.session_id = s.id and p.student_id = st.id) st2 on true
     where s.subject_id = sj.id and s.mode in ('homework', 'exam')
       and (public._window(s) <> 'closed' or st2.done > 0 or coalesce(s.scheduled_end, s.created_at) > now() - interval '21 days')
  ) x;

  return jsonb_build_object('ok', true, 'step', 'list',
    'subject', sj.code || ' – ' || sj.name, 'parallel', sj.parallel, 'code', sj.portal_code,
    'student', jsonb_build_object('name', initcap(lower(st.first_names)) || ' ' || initcap(lower(st.last_names)), 'ru', st.university_code),
    'items', v_items);
end $$;

create or replace function public.portal_grades(p_code text, p_ru text, p_ci text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare sj public.subjects; st public.students; v_ci text; v_sessions jsonb := '[]'::jsonb; v_grades jsonb := '[]'::jsonb; r public.sessions; v_guard text;
begin
  select * into sj from public.subjects where upper(portal_code) = upper(btrim(coalesce(p_code, '')));
  if sj.id is null then return jsonb_build_object('ok', false, 'error', 'code'); end if;
  select s.* into st from public.students s join public.enrollments e on e.student_id = s.id and e.subject_id = sj.id and e.active
   where s.teacher_id = sj.teacher_id and s.university_code = btrim(coalesce(p_ru, '')) and s.active;
  if st.id is null then return jsonb_build_object('ok', false, 'error', 'ru'); end if;
  v_ci := regexp_replace(coalesce(st.ci, ''), '\D', '', 'g');
  v_guard := public._ci_guard(st.id, p_ci, 'mis notas');
  if v_guard <> 'ok' then return jsonb_build_object('ok', false, 'error', v_guard); end if;

  -- mismas sesiones que la libreta del docente: con lista oficial (tareas/exámenes aunque nadie las haya abierto todavía)
  for r in select s.* from public.sessions s
            where s.subject_id = sj.id and s.identification = 'roster'
              and (s.mode in ('homework', 'exam') or exists (select 1 from public.participants p where p.session_id = s.id))
            order by coalesce(s.scheduled_start, s.created_at)
  loop
    if r.mode <> 'live' then perform public._finalize_expired(r.id); end if;
    v_sessions := v_sessions || jsonb_build_object(
      'id', r.id, 'mode', r.mode, 'title', (select title from public.quizzes where id = r.quiz_id),
      'date', coalesce(r.scheduled_start, r.created_at), 'grading_item_id', r.grading_item_id,
      'done', public._session_done(r), 'show_grade', r.show_grade);
    -- si el docente ocultó la nota, no se entrega hasta que la actividad cierre (tampoco por el promedio de la categoría)
    continue when not r.show_grade and not public._session_done(r);
    v_grades := v_grades || coalesce((
      select jsonb_agg(jsonb_build_object('session_id', r.id, 'student_id', g.student_id, 'grade', g.grade))
        from public._session_grades(r.id) g where g.student_id = st.id and not g.kicked), '[]'::jsonb);
  end loop;

  return jsonb_build_object('ok', true,
    'subject', jsonb_build_object('id', sj.id, 'code', sj.code, 'parallel', sj.parallel, 'name', sj.name, 'career', sj.career,
                                  'period', (select name from public.periods where id = sj.period_id)),
    'plan', (select jsonb_build_object('id', gp.id, 'pass_mark', gp.pass_mark, 'max_score', gp.max_score,
                                       'items', coalesce((select jsonb_agg(jsonb_build_object('id', gi.id, 'term', gi.term, 'category', gi.category,
                                                                                              'weight', gi.weight, 'source', gi.source)
                                                                           order by gi.term, gi.sort_order, gi.category)
                                                            from public.grading_items gi where gi.plan_id = gp.id), '[]'::jsonb))
               from public.grading_plans gp where gp.subject_id = sj.id),
    'students', jsonb_build_array(jsonb_build_object('id', st.id, 'code', st.university_code, 'name', st.last_names || ', ' || st.first_names)),
    'sessions', v_sessions,
    'grades', v_grades,
    'manual', coalesce((select jsonb_agg(jsonb_build_object('item_id', m.grading_item_id, 'student_id', m.student_id, 'score', m.score))
                          from public.manual_scores m join public.grading_items gi on gi.id = m.grading_item_id
                          join public.grading_plans gp on gp.id = gi.plan_id
                         where gp.subject_id = sj.id and m.student_id = st.id), '[]'::jsonb))
    || public._gradebook_extra(sj.id, st.id);
end $$;

create or replace function public._portal_student(p_code text, p_ru text, p_ci text, out sj public.subjects, out st public.students, out err text)
language plpgsql security definer set search_path = '' as $$
declare v_ci text; v_guard text;
begin
  select * into sj from public.subjects where upper(portal_code) = upper(btrim(coalesce(p_code, '')));
  if sj.id is null then err := 'code'; return; end if;
  select s.* into st from public.students s join public.enrollments e on e.student_id = s.id and e.subject_id = sj.id and e.active
   where s.teacher_id = sj.teacher_id and s.university_code = btrim(coalesce(p_ru, '')) and s.active;
  if st.id is null then err := 'ru'; return; end if;
  v_ci := regexp_replace(coalesce(st.ci, ''), '\D', '', 'g');
  v_guard := public._ci_guard(st.id, p_ci, 'mi aula');
  if v_guard <> 'ok' then err := v_guard; end if;
end $$;

create or replace function public.portal_attendance(p_code text, p_ru text, p_ci text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  select * into p from public._portal_student(p_code, p_ru, p_ci);
  if p.err is not null then return jsonb_build_object('ok', false, 'error', p.err); end if;
  return jsonb_build_object('ok', true,
    'classes', coalesce((select jsonb_agg(jsonb_build_object('date', c.class_date, 'starts_at', c.starts_at, 'ends_at', c.ends_at,
                                                             'status', r.status) order by c.class_date desc, c.starts_at desc)
                           from public.attendance_classes c join public.attendance_records r on r.class_id = c.id and r.student_id = (p.st).id
                          where c.subject_id = (p.sj).id), '[]'::jsonb),
    'leaves', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'starts_on', l.starts_on, 'ends_on', l.ends_on, 'kind', l.kind,
                                                            'reason', l.reason, 'status', l.status, 'answer', l.answer, 'created_at', l.created_at)
                                         order by l.created_at desc)
                          from public.leave_requests l where l.subject_id = (p.sj).id and l.student_id = (p.st).id), '[]'::jsonb),
    'schedule', coalesce((select jsonb_agg(jsonb_build_object('weekday', s.weekday, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'room', s.room)
                                           order by s.weekday, s.starts_at)
                            from public.class_schedules s where s.subject_id = (p.sj).id), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------
-- 2. Cierre de la libreta (acta emitida)
-- ---------------------------------------------------------------------
alter table public.grading_plans add column if not exists closed_at timestamptz;

create table if not exists public.gradebook_closures (
  id          bigint generated always as identity primary key,
  teacher_id  uuid not null references public.teachers (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  action      text not null check (action in ('close', 'reopen')),
  reason      text,
  created_at  timestamptz not null default now()
);
alter table public.gradebook_closures enable row level security;
revoke all on public.gradebook_closures from anon;
grant select on public.gradebook_closures to authenticated;
drop policy if exists owner_select on public.gradebook_closures;
create policy owner_select on public.gradebook_closures for select to authenticated
  using (teacher_id = (select auth.uid()) and (select public.is_teacher()));

-- Cerrar (p_closed = true) o reabrir con motivo (mínimo 10 letras)
create or replace function public.set_gradebook_closed(p_subject uuid, p_closed boolean, p_reason text default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_plan uuid; v_at timestamptz;
begin
  if not public.is_teacher() or not public.owns('subjects', p_subject) then raise exception 'La asignatura no existe o no es tuya'; end if;
  select id into v_plan from public.grading_plans where subject_id = p_subject;
  if v_plan is null then raise exception 'La asignatura no tiene plan de calificación'; end if;
  if not p_closed and length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception 'Para reabrir la libreta escribe el motivo (al menos 10 letras)';
  end if;
  update public.grading_plans set closed_at = case when p_closed then now() else null end where id = v_plan returning closed_at into v_at;
  insert into public.gradebook_closures (teacher_id, subject_id, action, reason)
  values (auth.uid(), p_subject, case when p_closed then 'close' else 'reopen' end, nullif(btrim(coalesce(p_reason, '')), ''));
  return v_at;
end $$;
revoke all on function public.set_gradebook_closed(uuid, boolean, text) from public, anon;
grant execute on function public.set_gradebook_closed(uuid, boolean, text) to authenticated;

-- ¿Está cerrada la libreta de esta asignatura? (la importación o un arreglo del administrador puede saltarlo
-- con: select set_config('yaguar.allow_closed', 'on', true);)
create or replace function public._assert_gradebook_open(p_subject uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(current_setting('yaguar.allow_closed', true), '') = 'on' then return; end if;
  if exists (select 1 from public.grading_plans where subject_id = p_subject and closed_at is not null) then
    raise exception 'La libreta de esta asignatura está cerrada (acta emitida). Reábrela con un motivo para hacer cambios.';
  end if;
end $$;
revoke all on function public._assert_gradebook_open(uuid) from public, anon, authenticated;

create or replace function public._guard_closed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_subject uuid; r record;
begin
  r := coalesce(new, old);
  if tg_table_name = 'detail_scores' then
    select gp.subject_id into v_subject from public.grading_details d join public.grading_items gi on gi.id = d.item_id
      join public.grading_plans gp on gp.id = gi.plan_id where d.id = r.detail_id;
  elsif tg_table_name = 'manual_scores' then
    select gp.subject_id into v_subject from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gi.id = r.grading_item_id;
  elsif tg_table_name = 'attendance_records' then
    select c.subject_id into v_subject from public.attendance_classes c where c.id = r.class_id;
  elsif tg_table_name = 'leave_requests' then
    v_subject := r.subject_id;
  elsif tg_table_name = 'grade_adjustments' then
    select s.subject_id into v_subject from public.participants p join public.sessions s on s.id = p.session_id where p.id = r.participant_id;
  end if;
  if v_subject is not null then perform public._assert_gradebook_open(v_subject); end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['detail_scores', 'manual_scores', 'attendance_records', 'leave_requests', 'grade_adjustments'] loop
    execute format('drop trigger if exists guard_closed on public.%I', t);
    execute format('create trigger guard_closed before insert or update or delete on public.%I for each row execute function public._guard_closed()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. Errores de la app (los envía el navegador; solo el administrador los lee)
-- ---------------------------------------------------------------------
create table if not exists public.client_errors (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  path        text,
  message     text not null,
  detail      text,
  agent       text
);
create index if not exists idx_client_errors_at on public.client_errors (created_at desc);
alter table public.client_errors enable row level security;
revoke all on public.client_errors from anon, authenticated;

create or replace function public.log_client_error(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- como máximo 300 por hora, para que un error repetido no llene la base
  if (select count(*) from public.client_errors where created_at > now() - interval '1 hour') >= 300 then return; end if;
  insert into public.client_errors (path, message, detail, agent)
  values (left(p ->> 'path', 300), left(coalesce(nullif(p ->> 'message', ''), 'Error'), 500), left(p ->> 'detail', 3000), left(p ->> 'agent', 300));
  delete from public.client_errors where created_at < now() - interval '60 days';
end $$;
revoke all on function public.log_client_error(jsonb) from public;
grant execute on function public.log_client_error(jsonb) to anon, authenticated;

create or replace function public.client_errors_recent(p_days int default 7)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.last_at desc), '[]'::jsonb) from (
    select message, path, count(*)::int times, max(created_at) last_at, min(created_at) first_at, (array_agg(detail order by created_at desc))[1] detail
      from public.client_errors
     where public.is_admin() and created_at > now() - make_interval(days => greatest(1, least(p_days, 60)))
     group by message, path
     limit 100
  ) x;
$$;
revoke all on function public.client_errors_recent(int) from public, anon;
grant execute on function public.client_errors_recent(int) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Todos los datos de un estudiante (para entregárselos si los pide)
-- ---------------------------------------------------------------------
create or replace function public.student_data_export(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare st public.students;
begin
  select * into st from public.students where id = p_student and teacher_id = auth.uid();
  if st.id is null or not public.is_teacher() then raise exception 'El estudiante no existe o no es tuyo'; end if;
  return jsonb_build_object(
    'generado', now(),
    'estudiante', to_jsonb(st) - 'teacher_id',
    'asignaturas', coalesce((select jsonb_agg(jsonb_build_object('codigo', s.code, 'nombre', s.name, 'paralelo', s.parallel, 'activo', e.active))
                               from public.enrollments e join public.subjects s on s.id = e.subject_id where e.student_id = st.id), '[]'::jsonb),
    'notas_detalles', coalesce((select jsonb_agg(jsonb_build_object('rubro', gi.category, 'parcial', gi.term, 'detalle', d.title, 'puntos', x.points,
                                                                    'maximo', d.max_points, 'estado', x.status, 'comentario', x.feedback))
                                  from public.detail_scores x join public.grading_details d on d.id = x.detail_id
                                  join public.grading_items gi on gi.id = d.item_id where x.student_id = st.id), '[]'::jsonb),
    'notas_directas', coalesce((select jsonb_agg(jsonb_build_object('rubro', gi.category, 'parcial', gi.term, 'nota', m.score))
                                  from public.manual_scores m join public.grading_items gi on gi.id = m.grading_item_id where m.student_id = st.id), '[]'::jsonb),
    'actividades', coalesce((select jsonb_agg(jsonb_build_object('actividad', q.title, 'fecha', s.created_at, 'apodo', p.nickname))
                               from public.participants p join public.sessions s on s.id = p.session_id join public.quizzes q on q.id = s.quiz_id
                              where p.student_id = st.id), '[]'::jsonb),
    'asistencia', coalesce((select jsonb_agg(jsonb_build_object('fecha', c.class_date, 'hora', c.starts_at, 'estado', r.status) order by c.class_date)
                              from public.attendance_records r join public.attendance_classes c on c.id = r.class_id where r.student_id = st.id), '[]'::jsonb),
    'licencias', coalesce((select jsonb_agg(jsonb_build_object('desde', l.starts_on, 'hasta', l.ends_on, 'tipo', l.kind, 'motivo', l.reason, 'estado', l.status))
                             from public.leave_requests l where l.student_id = st.id), '[]'::jsonb),
    'intentos_fallidos', (select count(*) from public.access_failures f where f.student_id = st.id));
end $$;
revoke all on function public.student_data_export(uuid) from public, anon;
grant execute on function public.student_data_export(uuid) to authenticated;

-- La libreta sabe si está cerrada
create or replace function public.gradebook_status(p_subject uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('closed_at', gp.closed_at,
    'log', coalesce((select jsonb_agg(jsonb_build_object('action', c.action, 'reason', c.reason, 'at', c.created_at) order by c.created_at desc)
                       from public.gradebook_closures c where c.subject_id = p_subject), '[]'::jsonb))
    from public.grading_plans gp where gp.subject_id = p_subject and gp.teacher_id = auth.uid();
$$;
revoke all on function public.gradebook_status(uuid) from public, anon;
grant execute on function public.gradebook_status(uuid) to authenticated;
