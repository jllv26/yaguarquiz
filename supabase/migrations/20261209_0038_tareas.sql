-- =====================================================================
-- Yaguar UAP · 0038 · Tareas con entrega, atrasos, rúbricas y publicación de notas
--   1. Cada detalle puede pedir entrega desde «Mi aula» (enlace de Drive, YouTube, Canva… y un comentario).
--   2. Política de atraso por detalle: aceptar, descontar un % por día de atraso, o no recibir fuera de plazo.
--   3. Rúbricas reutilizables (criterios con niveles); al calificar se eligen los niveles y la nota se calcula sola.
--   4. Las notas de un detalle se publican cuando el docente decide (los detalles nuevos empiezan sin publicar).
-- Idempotente.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Rúbricas
-- ---------------------------------------------------------------------
create table if not exists public.rubrics (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  title       text not null check (btrim(title) <> ''),
  -- [{ "name": "Contenido", "levels": [{ "label": "Excelente", "points": 4 }, …] }, …]
  criteria    jsonb not null default '[]'::jsonb check (jsonb_typeof(criteria) = 'array'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.rubrics enable row level security;
revoke all on public.rubrics from anon;
grant select, insert, update, delete on public.rubrics to authenticated;
drop policy if exists owner_all on public.rubrics;
create policy owner_all on public.rubrics for all to authenticated
  using (teacher_id = (select auth.uid()) and (select public.is_teacher()))
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher()));

-- ---------------------------------------------------------------------
-- 2. Detalles: entrega, atraso, rúbrica y publicación
-- ---------------------------------------------------------------------
alter table public.grading_details add column if not exists late_policy text not null default 'accept';
alter table public.grading_details add column if not exists late_penalty numeric not null default 0;
alter table public.grading_details add column if not exists rubric_id uuid references public.rubrics (id) on delete set null;
-- los detalles que ya existen quedan publicados; los nuevos empiezan sin publicar
alter table public.grading_details add column if not exists published boolean not null default true;
alter table public.grading_details alter column published set default false;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'grading_details_late_policy_check') then
    alter table public.grading_details add constraint grading_details_late_policy_check check (late_policy in ('accept', 'penalty', 'reject'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'grading_details_late_penalty_check') then
    alter table public.grading_details add constraint grading_details_late_penalty_check check (late_penalty between 0 and 100);
  end if;
end $$;

alter table public.detail_scores add column if not exists rubric jsonb;

-- ---------------------------------------------------------------------
-- 3. Entregas de los estudiantes
-- ---------------------------------------------------------------------
create table if not exists public.submissions (
  id            uuid primary key default gen_random_uuid(),
  teacher_id    uuid not null references public.teachers (id) on delete cascade,
  detail_id     uuid not null references public.grading_details (id) on delete cascade,
  student_id    uuid not null references public.students (id) on delete cascade,
  link          text not null,
  note          text,
  attempts      int not null default 1,
  submitted_at  timestamptz not null default now(),
  unique (detail_id, student_id)
);
create index if not exists idx_submissions_detail on public.submissions (detail_id);
alter table public.submissions enable row level security;
revoke all on public.submissions from anon;
grant select, delete on public.submissions to authenticated;
drop policy if exists owner_select on public.submissions;
create policy owner_select on public.submissions for select to authenticated
  using (teacher_id = (select auth.uid()) and (select public.is_teacher()));
drop policy if exists owner_delete on public.submissions;
create policy owner_delete on public.submissions for delete to authenticated
  using (teacher_id = (select auth.uid()) and (select public.is_teacher()));

-- La libreta cerrada tampoco recibe entregas
create or replace function public._guard_closed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_subject uuid; r record;
begin
  r := coalesce(new, old);
  if tg_table_name in ('detail_scores', 'submissions') then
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
drop trigger if exists guard_closed on public.submissions;
create trigger guard_closed before insert or update or delete on public.submissions for each row execute function public._guard_closed();

-- ---------------------------------------------------------------------
-- 4. Calificar: guarda también los niveles elegidos de la rúbrica
-- ---------------------------------------------------------------------
create or replace function public.save_detail_scores(p_detail uuid, p_rows jsonb)
returns int language plpgsql security invoker set search_path = '' as $$
declare d public.grading_details; it jsonb; n int := 0; v_status text;
begin
  select * into d from public.grading_details where id = p_detail and teacher_id = auth.uid();
  if d.id is null then raise exception 'El detalle no existe o no es tuyo'; end if;
  if d.closed then raise exception 'La revisión de «%» está finalizada: habilítala para volver a calificar', d.title; end if;
  for it in select * from jsonb_array_elements(p_rows) loop
    v_status := coalesce(nullif(it ->> 'status', ''), 'graded');
    if v_status = 'clear' then
      delete from public.detail_scores where detail_id = d.id and student_id = (it ->> 'student_id')::uuid;
    else
      if v_status = 'graded' and (it ->> 'points')::numeric > d.max_points then
        raise exception 'La nota no puede pasar del puntaje máximo (%) en «%»', d.max_points, d.title;
      end if;
      insert into public.detail_scores (detail_id, student_id, points, status, feedback, rubric)
      values (d.id, (it ->> 'student_id')::uuid, nullif(it ->> 'points', '')::numeric, v_status, nullif(btrim(it ->> 'feedback'), ''),
              case when jsonb_typeof(it -> 'rubric') = 'object' then it -> 'rubric' end)
      on conflict (detail_id, student_id) do update set points = excluded.points, status = excluded.status,
        feedback = coalesce(excluded.feedback, public.detail_scores.feedback),
        rubric = case when it ? 'rubric' then excluded.rubric else public.detail_scores.rubric end;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.save_detail_scores(uuid, jsonb) from public, anon;
grant execute on function public.save_detail_scores(uuid, jsonb) to authenticated;

-- Finalizar la revisión: no se puede si hay entregas sin calificar (no deben quedar en 0 por error)
create or replace function public.close_detail(p_detail uuid, p_closed boolean)
returns int language plpgsql security invoker set search_path = '' as $$
declare d public.grading_details; n int := 0; v_pending int;
begin
  select * into d from public.grading_details where id = p_detail and teacher_id = auth.uid();
  if d.id is null then raise exception 'El detalle no existe o no es tuyo'; end if;
  if p_closed then
    select count(*) into v_pending from public.submissions s
     where s.detail_id = d.id and not exists (select 1 from public.detail_scores x where x.detail_id = d.id and x.student_id = s.student_id);
    if v_pending > 0 then
      raise exception 'Hay % % sin calificar en «%». Califícalas antes de finalizar la revisión.', v_pending, case when v_pending = 1 then 'entrega' else 'entregas' end, d.title;
    end if;
    insert into public.detail_scores (detail_id, student_id, points, status)
    select d.id, e.student_id, 0, 'missing'
      from public.enrollments e
      join public.grading_items gi on gi.id = d.item_id
      join public.grading_plans gp on gp.id = gi.plan_id and gp.subject_id = e.subject_id
     where e.active and not exists (select 1 from public.detail_scores x where x.detail_id = d.id and x.student_id = e.student_id);
    get diagnostics n = row_count;
  end if;
  update public.grading_details set closed = p_closed where id = d.id;
  return n;
end $$;
revoke all on function public.close_detail(uuid, boolean) from public, anon;
grant execute on function public.close_detail(uuid, boolean) to authenticated;

-- Publicar u ocultar las notas de uno o varios detalles
create or replace function public.publish_details(p_ids uuid[], p_published boolean)
returns int language plpgsql security invoker set search_path = '' as $$
declare n int;
begin
  update public.grading_details set published = p_published where id = any (p_ids) and teacher_id = auth.uid() and published <> p_published;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.publish_details(uuid[], boolean) from public, anon;
grant execute on function public.publish_details(uuid[], boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Datos extra de la libreta. Para el estudiante (p_student) solo van los detalles publicados.
-- ---------------------------------------------------------------------
create or replace function public._gradebook_extra(p_subject uuid, p_student uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with det as (
    select d.*, gi.term, gi.sort_order as item_order
      from public.grading_details d join public.grading_items gi on gi.id = d.item_id
      join public.grading_plans gp on gp.id = gi.plan_id
     where gp.subject_id = p_subject and (p_student is null or d.published)
  )
  select jsonb_build_object(
    'item_meta', coalesce((select jsonb_agg(jsonb_build_object('id', gi.id, 'kind', gi.kind, 'description', gi.description))
                             from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id
                            where gp.subject_id = p_subject), '[]'::jsonb),
    'terms', coalesce((select jsonb_agg(jsonb_build_object('term', t.term, 'name', t.name, 'starts_on', t.starts_on, 'ends_on', t.ends_on) order by t.term)
                         from public.grading_terms t where t.subject_id = p_subject), '[]'::jsonb),
    'details', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'item_id', d.item_id, 'title', d.title, 'max_points', d.max_points,
                                                             'due_at', d.due_at, 'closed', d.closed, 'allow_submission', d.allow_submission,
                                                             'description', d.description, 'sort_order', d.sort_order, 'published', d.published,
                                                             'late_policy', d.late_policy, 'late_penalty', d.late_penalty, 'rubric_id', d.rubric_id)
                                          order by d.term, d.item_order, d.sort_order, d.created_at)
                           from det d), '[]'::jsonb),
    'detail_scores', coalesce((select jsonb_agg(jsonb_build_object('detail_id', s.detail_id, 'student_id', s.student_id, 'points', s.points,
                                                                   'status', s.status, 'feedback', s.feedback))
                                 from public.detail_scores s join det d on d.id = s.detail_id
                                where p_student is null or s.student_id = p_student), '[]'::jsonb),
    'submissions', coalesce((select jsonb_agg(jsonb_build_object('detail_id', s.detail_id, 'student_id', s.student_id, 'submitted_at', s.submitted_at))
                               from public.submissions s join det d on d.id = s.detail_id
                              where p_student is null or s.student_id = p_student), '[]'::jsonb),
    'attendance', public._attendance_summary(p_subject, p_student));
$$;
revoke all on function public._gradebook_extra(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. «Mi aula · Tareas»: lo que el estudiante debe entregar, su entrega y su nota (si está publicada)
-- ---------------------------------------------------------------------
create or replace function public.portal_tasks(p_code text, p_ru text, p_ci text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  select * into p from public._portal_student(p_code, p_ru, p_ci);
  if p.err is not null then return jsonb_build_object('ok', false, 'error', p.err); end if;
  return jsonb_build_object('ok', true,
    'gradebook_closed', exists (select 1 from public.grading_plans where subject_id = (p.sj).id and closed_at is not null),
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'title', d.title, 'description', d.description, 'category', gi.category, 'term', gi.term,
               'max_points', d.max_points, 'due_at', d.due_at, 'closed', d.closed,
               'late_policy', d.late_policy, 'late_penalty', d.late_penalty,
               'submission', (select jsonb_build_object('link', s.link, 'note', s.note, 'submitted_at', s.submitted_at, 'attempts', s.attempts)
                                from public.submissions s where s.detail_id = d.id and s.student_id = (p.st).id),
               'score', case when d.published then
                          (select jsonb_build_object('points', x.points, 'status', x.status, 'feedback', x.feedback)
                             from public.detail_scores x where x.detail_id = d.id and x.student_id = (p.st).id) end)
             order by d.closed, d.due_at nulls last, gi.term, d.sort_order)
        from public.grading_details d join public.grading_items gi on gi.id = d.item_id
        join public.grading_plans gp on gp.id = gi.plan_id
       where gp.subject_id = (p.sj).id and d.allow_submission), '[]'::jsonb));
end $$;
revoke all on function public.portal_tasks(text, text, text) from public;
grant execute on function public.portal_tasks(text, text, text) to anon, authenticated;

-- Entregar (o reemplazar la entrega antes de que la califiquen)
create or replace function public.portal_submit(p_code text, p_ru text, p_ci text, p_detail uuid, p_link text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record; d public.grading_details; v_subject uuid; v_link text := btrim(coalesce(p_link, '')); v_late boolean; s public.submissions;
begin
  select * into p from public._portal_student(p_code, p_ru, p_ci);
  if p.err is not null then return jsonb_build_object('ok', false, 'error', p.err); end if;
  select * into d from public.grading_details where id = p_detail;
  select gp.subject_id into v_subject from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gi.id = d.item_id;
  if d.id is null or v_subject <> (p.sj).id or not d.allow_submission then return jsonb_build_object('ok', false, 'error', 'task'); end if;
  if d.closed or exists (select 1 from public.grading_plans where subject_id = v_subject and closed_at is not null) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  v_late := d.due_at is not null and now() > d.due_at;
  if v_late and d.late_policy = 'reject' then return jsonb_build_object('ok', false, 'error', 'late'); end if;
  if exists (select 1 from public.detail_scores x where x.detail_id = d.id and x.student_id = (p.st).id) then
    return jsonb_build_object('ok', false, 'error', 'graded');
  end if;
  if v_link !~* '^https?://[^\s/$.?#][^\s]*$' or length(v_link) > 500 then return jsonb_build_object('ok', false, 'error', 'link'); end if;
  insert into public.submissions (teacher_id, detail_id, student_id, link, note)
  values ((p.sj).teacher_id, d.id, (p.st).id, v_link, nullif(left(btrim(coalesce(p_note, '')), 1000), ''))
  on conflict (detail_id, student_id) do update
    set link = excluded.link, note = excluded.note, submitted_at = now(), attempts = public.submissions.attempts + 1
  returning * into s;
  return jsonb_build_object('ok', true, 'submitted_at', s.submitted_at, 'late', v_late, 'attempts', s.attempts);
end $$;
revoke all on function public.portal_submit(text, text, text, uuid, text, text) from public;
grant execute on function public.portal_submit(text, text, text, uuid, text, text) to anon, authenticated;

-- Exportar los datos de un estudiante: ahora incluye sus entregas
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
    'entregas', coalesce((select jsonb_agg(jsonb_build_object('detalle', d.title, 'enlace', s.link, 'comentario', s.note, 'fecha', s.submitted_at))
                            from public.submissions s join public.grading_details d on d.id = s.detail_id where s.student_id = st.id), '[]'::jsonb),
    'intentos_fallidos', (select count(*) from public.access_failures f where f.student_id = st.id));
end $$;
revoke all on function public.student_data_export(uuid) from public, anon;
grant execute on function public.student_data_export(uuid) to authenticated;

-- Copiar estructura: los detalles copiados conservan entrega, política de atraso y rúbrica (empiezan sin publicar)
create or replace function public.copy_subject_structure(p_from uuid, p_to uuid, p_options jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_from_plan public.grading_plans; v_to_plan uuid; it public.grading_items; v_new uuid;
  n_items int := 0; n_details int := 0; n_topics int := 0; n_schedule int := 0;
  v_dates boolean := coalesce((p_options ->> 'dates')::boolean, false);
  v_details boolean := coalesce((p_options ->> 'details')::boolean, true);
  v_topics boolean := coalesce((p_options ->> 'topics')::boolean, false);
  v_schedule boolean := coalesce((p_options ->> 'schedule')::boolean, false);
begin
  if p_from = p_to then raise exception 'Elige otra asignatura de destino'; end if;
  if not public.is_teacher() or not public.owns('subjects', p_from) or not public.owns('subjects', p_to) then
    raise exception 'Alguna de las asignaturas no existe o no es tuya';
  end if;
  select * into v_from_plan from public.grading_plans where subject_id = p_from;
  if v_from_plan.id is null then raise exception 'La asignatura de origen no tiene plan de calificación'; end if;

  select id into v_to_plan from public.grading_plans where subject_id = p_to;
  if v_to_plan is not null then
    if exists (select 1 from public.sessions where grading_item_id in (select id from public.grading_items where plan_id = v_to_plan))
       or exists (select 1 from public.manual_scores where grading_item_id in (select id from public.grading_items where plan_id = v_to_plan))
       or exists (select 1 from public.detail_scores ds join public.grading_details d on d.id = ds.detail_id
                   where d.item_id in (select id from public.grading_items where plan_id = v_to_plan)) then
      raise exception 'La asignatura de destino ya tiene notas: no se reemplaza su estructura';
    end if;
    delete from public.grading_items where plan_id = v_to_plan;
    update public.grading_plans set pass_mark = v_from_plan.pass_mark, max_score = v_from_plan.max_score where id = v_to_plan;
  else
    insert into public.grading_plans (subject_id, name, pass_mark, max_score)
    values (p_to, v_from_plan.name, v_from_plan.pass_mark, v_from_plan.max_score) returning id into v_to_plan;
  end if;

  for it in select * from public.grading_items where plan_id = v_from_plan.id order by term, sort_order loop
    insert into public.grading_items (plan_id, term, category, weight, source, kind, description, sort_order)
    values (v_to_plan, it.term, it.category, it.weight, it.source, it.kind, it.description, it.sort_order) returning id into v_new;
    n_items := n_items + 1;
    if v_details then
      insert into public.grading_details (item_id, title, description, max_points, allow_submission, sort_order, late_policy, late_penalty, rubric_id)
      select v_new, d.title, d.description, d.max_points, d.allow_submission, d.sort_order, d.late_policy, d.late_penalty, d.rubric_id
        from public.grading_details d where d.item_id = it.id order by d.sort_order;
      n_details := n_details + (select count(*) from public.grading_details where item_id = v_new);
    end if;
  end loop;

  delete from public.grading_terms where subject_id = p_to;
  insert into public.grading_terms (subject_id, term, name, starts_on, ends_on)
  select p_to, t.term, t.name, case when v_dates then t.starts_on end, case when v_dates then t.ends_on end
    from public.grading_terms t where t.subject_id = p_from;

  if v_topics then
    insert into public.topics (subject_id, name, unit, description, sort_order)
    select p_to, t.name, t.unit, t.description, t.sort_order from public.topics t where t.subject_id = p_from
       and not exists (select 1 from public.topics x where x.subject_id = p_to and lower(x.name) = lower(t.name));
    get diagnostics n_topics = row_count;
  end if;
  if v_schedule then
    delete from public.class_schedules where subject_id = p_to;
    insert into public.class_schedules (subject_id, weekday, starts_at, ends_at, room)
    select p_to, c.weekday, c.starts_at, c.ends_at, c.room from public.class_schedules c where c.subject_id = p_from;
    get diagnostics n_schedule = row_count;
  end if;
  return jsonb_build_object('items', n_items, 'details', n_details, 'topics', n_topics, 'schedule', n_schedule);
end $$;
revoke all on function public.copy_subject_structure(uuid, uuid, jsonb) from public, anon;
grant execute on function public.copy_subject_structure(uuid, uuid, jsonb) to authenticated;
