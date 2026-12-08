-- =====================================================================
-- Yaguar UAP · 0035 · Fase 1: estructura académica completa
-- Trae al sistema lo que antes estaba en el sistema de calificaciones (Londra):
--   · parciales con nombre y fechas (grading_terms)
--   · rubros con tipo: actividad, asistencia o puntos extra (grading_items.kind)
--   · detalles de cada rubro con puntaje máximo y fecha límite (grading_details)
--   · nota de cada estudiante en cada detalle (detail_scores)
--   · horario de clases (class_schedules) y feriados/eventos (calendar_events)
--   · historial de cambios de nota (grade_audit)
--   · copiar la estructura de una asignatura a otra (copy_subject_structure)
-- La libreta y «Mis notas» suman los detalles junto con las actividades de YaguarQuiz.
-- Los puntos extra se suman al parcial, pero la nota final nunca pasa del máximo (100).
-- Idempotente: se puede ejecutar más de una vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Rubros: tipo y descripción
-- ---------------------------------------------------------------------
alter table public.grading_items add column if not exists kind text not null default 'activity';
alter table public.grading_items add column if not exists description text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'grading_items_kind_check') then
    alter table public.grading_items add constraint grading_items_kind_check check (kind in ('activity', 'attendance', 'extra'));
  end if;
end $$;
-- lo que ya existe: «Asistencia…» pasa a ser rubro de asistencia
update public.grading_items set kind = 'attendance' where kind = 'activity' and category ilike 'asistencia%';

-- ---------------------------------------------------------------------
-- Tablas nuevas
-- ---------------------------------------------------------------------
create table if not exists public.grading_terms (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  term        int not null check (term between 1 and 6),
  name        text,
  starts_on   date,
  ends_on     date,
  created_at  timestamptz not null default now(),
  unique (subject_id, term),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create table if not exists public.grading_details (
  id                uuid primary key default gen_random_uuid(),
  teacher_id        uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  item_id           uuid not null references public.grading_items (id) on delete cascade,
  title             text not null check (btrim(title) <> ''),
  description       text,
  max_points        numeric not null default 100 check (max_points > 0),
  due_at            timestamptz,
  closed            boolean not null default false,          -- «revisión finalizada»: ya no se editan notas
  allow_submission  boolean not null default false,          -- el estudiante entrega desde «Mi aula» (Fase 3)
  sort_order        int not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists public.detail_scores (
  teacher_id    uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  detail_id     uuid not null references public.grading_details (id) on delete cascade,
  student_id    uuid not null references public.students (id) on delete cascade,
  points        numeric check (points >= 0),
  status        text not null default 'graded' check (status in ('graded', 'missing', 'excused')),
  feedback      text,
  submitted_at  timestamptz,
  updated_at    timestamptz not null default now(),
  primary key (detail_id, student_id),
  check (status <> 'graded' or points is not null)
);

create table if not exists public.class_schedules (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  weekday     int not null check (weekday between 1 and 7),  -- 1 = lunes … 7 = domingo
  starts_at   time not null,
  ends_at     time not null,
  room        text,
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.calendar_events (
  id             uuid primary key default gen_random_uuid(),
  teacher_id     uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  subject_id     uuid references public.subjects (id) on delete cascade,  -- null = todas mis asignaturas
  starts_on      date not null,
  ends_on        date,
  title          text not null check (btrim(title) <> ''),
  kind           text not null default 'holiday' check (kind in ('holiday', 'event')),
  cancels_class  boolean not null default true,              -- no hay clase: no cuenta como falta
  created_at     timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);

create table if not exists public.grade_audit (
  id           bigint generated always as identity primary key,
  teacher_id   uuid not null references public.teachers (id) on delete cascade,
  subject_id   uuid references public.subjects (id) on delete cascade,
  student_id   uuid references public.students (id) on delete cascade,
  item_id      uuid,
  detail_id    uuid,
  label        text not null,
  old_points   numeric,
  new_points   numeric,
  old_status   text,
  new_status   text,
  created_at   timestamptz not null default now()
);

create index if not exists idx_grading_terms_subject   on public.grading_terms (subject_id, term);
create index if not exists idx_grading_details_item    on public.grading_details (item_id, sort_order);
create index if not exists idx_detail_scores_student   on public.detail_scores (student_id);
create index if not exists idx_class_schedules_subject on public.class_schedules (subject_id, weekday);
create index if not exists idx_calendar_events_date    on public.calendar_events (teacher_id, starts_on);
create index if not exists idx_grade_audit_subject     on public.grade_audit (subject_id, created_at desc);

drop trigger if exists grading_details_updated on public.grading_details;
create trigger grading_details_updated before update on public.grading_details
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Seguridad: cada docente solo ve y cambia lo suyo; los estudiantes nunca acceden directo
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['grading_terms', 'grading_details', 'detail_scores', 'class_schedules', 'calendar_events', 'grade_audit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists owner_select on public.%I', t);
    execute format('drop policy if exists owner_insert on public.%I', t);
    execute format('drop policy if exists owner_update on public.%I', t);
    execute format('drop policy if exists owner_delete on public.%I', t);
    execute format($p$create policy owner_select on public.%I for select to authenticated
                     using (teacher_id = (select auth.uid()) and (select public.is_teacher()))$p$, t);
    if t <> 'grade_audit' then
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
      execute format($p$create policy owner_update on public.%I for update to authenticated
                       using (teacher_id = (select auth.uid()) and (select public.is_teacher()))
                       with check (teacher_id = (select auth.uid()))$p$, t);
      execute format($p$create policy owner_delete on public.%I for delete to authenticated
                       using (teacher_id = (select auth.uid()) and (select public.is_teacher()))$p$, t);
    else
      execute format('grant select on public.%I to authenticated', t);  -- el historial no se edita
    end if;
  end loop;
end $$;

create policy owner_insert on public.grading_terms for insert to authenticated
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher()) and public.owns('subjects', subject_id));
create policy owner_insert on public.grading_details for insert to authenticated
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher()) and public.owns('grading_items', item_id));
create policy owner_insert on public.detail_scores for insert to authenticated
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher())
              and public.owns('grading_details', detail_id) and public.owns('students', student_id));
create policy owner_insert on public.class_schedules for insert to authenticated
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher()) and public.owns('subjects', subject_id));
create policy owner_insert on public.calendar_events for insert to authenticated
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher()) and public.owns('subjects', subject_id));

-- ---------------------------------------------------------------------
-- Notas por detalle: validación + historial de cambios
-- ---------------------------------------------------------------------
create or replace function public._detail_scores_check()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_max numeric;
begin
  select max_points into v_max from public.grading_details where id = new.detail_id;
  if new.status <> 'graded' then new.points := case when new.status = 'missing' then 0 else null end; end if;
  if new.points is not null and new.points > v_max then
    raise exception 'La nota (%) no puede pasar del puntaje máximo del detalle (%)', new.points, v_max;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- El historial se escribe DESPUÉS de guardar (así un «insert … on conflict» cuenta como un solo cambio)
create or replace function public._detail_scores_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare d public.grading_details; v_subject uuid; v_label text;
begin
  select * into d from public.grading_details where id = coalesce(new.detail_id, old.detail_id);
  if d.id is null then return null; end if;  -- el detalle se está borrando (cascada)
  select gp.subject_id, gi.category || ' · ' || d.title into v_subject, v_label
    from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gi.id = d.item_id;
  if tg_op = 'INSERT' then
    insert into public.grade_audit (teacher_id, subject_id, student_id, item_id, detail_id, label, new_points, new_status)
    values (d.teacher_id, v_subject, new.student_id, d.item_id, d.id, v_label, new.points, new.status);
  elsif tg_op = 'UPDATE' then
    if new.points is distinct from old.points or new.status is distinct from old.status then
      insert into public.grade_audit (teacher_id, subject_id, student_id, item_id, detail_id, label, old_points, new_points, old_status, new_status)
      values (d.teacher_id, v_subject, new.student_id, d.item_id, d.id, v_label, old.points, new.points, old.status, new.status);
    end if;
  else
    insert into public.grade_audit (teacher_id, subject_id, student_id, item_id, detail_id, label, old_points, old_status)
    values (d.teacher_id, v_subject, old.student_id, d.item_id, d.id, v_label, old.points, old.status);
  end if;
  return null;
end $$;

drop trigger if exists detail_scores_check on public.detail_scores;
create trigger detail_scores_check before insert or update on public.detail_scores
  for each row execute function public._detail_scores_check();
drop trigger if exists detail_scores_audit_del on public.detail_scores;
drop trigger if exists detail_scores_audit on public.detail_scores;
create trigger detail_scores_audit after insert or update or delete on public.detail_scores
  for each row execute function public._detail_scores_audit();

-- También quedan en el historial las notas directas de un rubro (asistencia, exposiciones, proyecto…)
create or replace function public._manual_scores_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_subject uuid; v_label text; v_teacher uuid; v_item uuid := coalesce(new.grading_item_id, old.grading_item_id);
begin
  select gp.subject_id, gi.category || ' · nota directa', gi.teacher_id into v_subject, v_label, v_teacher
    from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gi.id = v_item;
  if v_teacher is null then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    insert into public.grade_audit (teacher_id, subject_id, student_id, item_id, label, new_points)
    values (v_teacher, v_subject, new.student_id, v_item, v_label, new.score);
  elsif tg_op = 'UPDATE' and new.score is distinct from old.score then
    insert into public.grade_audit (teacher_id, subject_id, student_id, item_id, label, old_points, new_points)
    values (v_teacher, v_subject, new.student_id, v_item, v_label, old.score, new.score);
  elsif tg_op = 'DELETE' then
    insert into public.grade_audit (teacher_id, subject_id, student_id, item_id, label, old_points)
    values (v_teacher, v_subject, old.student_id, v_item, v_label, old.score);
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists manual_scores_audit on public.manual_scores;
create trigger manual_scores_audit after insert or update or delete on public.manual_scores
  for each row execute function public._manual_scores_audit();

-- ---------------------------------------------------------------------
-- Plan de calificación (nueva versión): tipo de rubro, renombrar sin perder notas, extras fuera de la suma
-- p_items: [{ id?, term, category, weight, source, kind?, description? }]
-- La suma de los rubros que no son «extra» debe ser exactamente el máximo (100).
-- ---------------------------------------------------------------------
create or replace function public.save_grading_plan(p_subject_id uuid, p_pass_mark numeric, p_items jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_plan uuid; v_total numeric; v_max numeric := 100; v_keep uuid[] := '{}'; v_id uuid; it jsonb; i int := 0;
  v_kind text; v_given uuid;
begin
  if not public.is_teacher() then raise exception 'Solo un docente aprobado puede guardar el plan'; end if;
  if not public.owns('subjects', p_subject_id) then raise exception 'La asignatura no existe o no es tuya'; end if;

  select coalesce(sum((x ->> 'weight')::numeric), 0) into v_total
    from jsonb_array_elements(p_items) x where coalesce(x ->> 'kind', 'activity') <> 'extra';
  if v_total <> v_max then raise exception 'La suma de los puntos es %, debe ser exactamente %', v_total, v_max; end if;
  if p_pass_mark <= 0 or p_pass_mark > v_max then raise exception 'La nota de aprobación debe estar entre 1 y %', v_max; end if;

  insert into public.grading_plans (subject_id, pass_mark, max_score) values (p_subject_id, p_pass_mark, v_max)
  on conflict (subject_id) do update set pass_mark = excluded.pass_mark
  returning id into v_plan;

  -- primero se apartan los nombres para que renombrar o intercambiar categorías no choque con la clave única
  update public.grading_items set category = '~' || id::text where plan_id = v_plan
     and id in (select (x ->> 'id')::uuid from jsonb_array_elements(p_items) x where nullif(x ->> 'id', '') is not null);

  for it in select * from jsonb_array_elements(p_items) loop
    i := i + 1;
    if coalesce(btrim(it ->> 'category'), '') = '' then raise exception 'Hay una categoría sin nombre'; end if;
    v_kind := coalesce(nullif(it ->> 'kind', ''), case when it ->> 'category' ilike 'asistencia%' then 'attendance' else 'activity' end);
    v_given := nullif(it ->> 'id', '')::uuid;
    v_id := null;
    if v_given is not null then
      update public.grading_items set term = (it ->> 'term')::int, category = btrim(it ->> 'category'), weight = (it ->> 'weight')::numeric,
             source = coalesce(it ->> 'source', 'yaguarquiz'), kind = v_kind, description = nullif(btrim(it ->> 'description'), ''), sort_order = i
       where id = v_given and plan_id = v_plan
      returning id into v_id;
    end if;
    if v_id is null then
      insert into public.grading_items (plan_id, term, category, weight, source, kind, description, sort_order)
      values (v_plan, (it ->> 'term')::int, btrim(it ->> 'category'), (it ->> 'weight')::numeric,
              coalesce(it ->> 'source', 'yaguarquiz'), v_kind, nullif(btrim(it ->> 'description'), ''), i)
      on conflict (plan_id, term, category) do update set
        weight = excluded.weight, source = excluded.source, kind = excluded.kind, description = excluded.description, sort_order = excluded.sort_order
      returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;

  delete from public.grading_items where plan_id = v_plan and not (id = any (v_keep));
  return v_plan;
end $$;
revoke all on function public.save_grading_plan(uuid, numeric, jsonb) from public, anon;
grant execute on function public.save_grading_plan(uuid, numeric, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Parciales con nombre y fechas. p_terms: [{ term, name?, starts_on?, ends_on? }]
-- ---------------------------------------------------------------------
create or replace function public.save_terms(p_subject uuid, p_terms jsonb)
returns int language plpgsql security invoker set search_path = '' as $$
declare it jsonb; n int := 0;
begin
  if not public.is_teacher() or not public.owns('subjects', p_subject) then raise exception 'La asignatura no existe o no es tuya'; end if;
  for it in select * from jsonb_array_elements(p_terms) loop
    insert into public.grading_terms (subject_id, term, name, starts_on, ends_on)
    values (p_subject, (it ->> 'term')::int, nullif(btrim(it ->> 'name'), ''), nullif(it ->> 'starts_on', '')::date, nullif(it ->> 'ends_on', '')::date)
    on conflict (subject_id, term) do update set name = excluded.name, starts_on = excluded.starts_on, ends_on = excluded.ends_on;
    n := n + 1;
  end loop;
  delete from public.grading_terms where subject_id = p_subject
     and term not in (select (x ->> 'term')::int from jsonb_array_elements(p_terms) x);
  return n;
end $$;
revoke all on function public.save_terms(uuid, jsonb) from public, anon;
grant execute on function public.save_terms(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Notas de un detalle (varias a la vez). p_rows: [{ student_id, points?, status?, feedback? }]
-- status: graded (con nota) · missing (no presentó = 0) · excused (justificado: no cuenta) · clear (borrar)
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
      insert into public.detail_scores (detail_id, student_id, points, status, feedback)
      values (d.id, (it ->> 'student_id')::uuid, nullif(it ->> 'points', '')::numeric, v_status, nullif(btrim(it ->> 'feedback'), ''))
      on conflict (detail_id, student_id) do update set points = excluded.points, status = excluded.status,
        feedback = coalesce(excluded.feedback, public.detail_scores.feedback);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.save_detail_scores(uuid, jsonb) from public, anon;
grant execute on function public.save_detail_scores(uuid, jsonb) to authenticated;

-- Al finalizar la revisión, quien no tiene nota queda como «No presentó» (0)
create or replace function public.close_detail(p_detail uuid, p_closed boolean)
returns int language plpgsql security invoker set search_path = '' as $$
declare d public.grading_details; n int := 0;
begin
  select * into d from public.grading_details where id = p_detail and teacher_id = auth.uid();
  if d.id is null then raise exception 'El detalle no existe o no es tuyo'; end if;
  if p_closed then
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

-- ---------------------------------------------------------------------
-- Horario de clases: reemplaza el horario de la asignatura. p_rows: [{ weekday, starts_at, ends_at, room? }]
-- ---------------------------------------------------------------------
create or replace function public.save_schedule(p_subject uuid, p_rows jsonb)
returns int language plpgsql security invoker set search_path = '' as $$
declare n int;
begin
  if not public.is_teacher() or not public.owns('subjects', p_subject) then raise exception 'La asignatura no existe o no es tuya'; end if;
  delete from public.class_schedules where subject_id = p_subject;
  insert into public.class_schedules (subject_id, weekday, starts_at, ends_at, room)
  select p_subject, (x ->> 'weekday')::int, (x ->> 'starts_at')::time, (x ->> 'ends_at')::time, nullif(btrim(x ->> 'room'), '')
    from jsonb_array_elements(p_rows) x;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.save_schedule(uuid, jsonb) from public, anon;
grant execute on function public.save_schedule(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Copiar la estructura de una asignatura a otra (para empezar una materia nueva en un clic):
-- plan de calificación (rubros, pesos, tipos), parciales (nombres; fechas opcionales),
-- detalles (títulos y puntajes, sin fechas ni notas), temas y horario (opcionales).
-- Reemplaza el plan de la asignatura destino solo si todavía no tiene notas.
-- ---------------------------------------------------------------------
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
      insert into public.grading_details (item_id, title, description, max_points, allow_submission, sort_order)
      select v_new, d.title, d.description, d.max_points, d.allow_submission, d.sort_order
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

-- ---------------------------------------------------------------------
-- Datos extra de la libreta: tipos de rubro, parciales, detalles y sus notas.
-- p_student = null → todos (docente); con estudiante → solo los suyos («Mis notas»).
-- ---------------------------------------------------------------------
create or replace function public._gradebook_extra(p_subject uuid, p_student uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'item_meta', coalesce((select jsonb_agg(jsonb_build_object('id', gi.id, 'kind', gi.kind, 'description', gi.description))
                             from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id
                            where gp.subject_id = p_subject), '[]'::jsonb),
    'terms', coalesce((select jsonb_agg(jsonb_build_object('term', t.term, 'name', t.name, 'starts_on', t.starts_on, 'ends_on', t.ends_on) order by t.term)
                         from public.grading_terms t where t.subject_id = p_subject), '[]'::jsonb),
    'details', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'item_id', d.item_id, 'title', d.title, 'max_points', d.max_points,
                                                             'due_at', d.due_at, 'closed', d.closed, 'allow_submission', d.allow_submission,
                                                             'description', d.description, 'sort_order', d.sort_order)
                                          order by gi.term, gi.sort_order, d.sort_order, d.created_at)
                           from public.grading_details d join public.grading_items gi on gi.id = d.item_id
                           join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = p_subject), '[]'::jsonb),
    'detail_scores', coalesce((select jsonb_agg(jsonb_build_object('detail_id', s.detail_id, 'student_id', s.student_id, 'points', s.points,
                                                                   'status', s.status, 'feedback', s.feedback))
                                 from public.detail_scores s join public.grading_details d on d.id = s.detail_id
                                 join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id
                                where gp.subject_id = p_subject and (p_student is null or s.student_id = p_student)), '[]'::jsonb));
$$;
revoke all on function public._gradebook_extra(uuid, uuid) from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- Libreta del docente y «Mis notas»: las mismas de 0030 + datos extra (detalles, parciales, tipos)
-- ---------------------------------------------------------------------
create or replace function public.gradebook(p_subject uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare sb public.subjects; v_sessions jsonb := '[]'::jsonb; v_grades jsonb := '[]'::jsonb; r public.sessions;
begin
  select * into sb from public.subjects where id = p_subject and teacher_id = auth.uid();
  if sb.id is null then raise exception 'La asignatura no existe o no es tuya'; end if;

  for r in select s.* from public.sessions s
            where s.subject_id = sb.id and s.identification = 'roster'
              and (s.mode in ('homework', 'exam') or exists (select 1 from public.participants p where p.session_id = s.id))
            order by coalesce(s.scheduled_start, s.created_at)
  loop
    if r.mode <> 'live' then perform public._finalize_expired(r.id); end if;
    v_sessions := v_sessions || jsonb_build_object(
      'id', r.id, 'mode', r.mode, 'title', (select title from public.quizzes where id = r.quiz_id),
      'date', coalesce(r.scheduled_start, r.created_at), 'grading_item_id', r.grading_item_id, 'done', public._session_done(r));
    v_grades := v_grades || coalesce((
      select jsonb_agg(jsonb_build_object('session_id', r.id, 'student_id', g.student_id, 'grade', g.grade))
        from public._session_grades(r.id) g where g.student_id is not null and not g.kicked), '[]'::jsonb);
  end loop;

  return jsonb_build_object(
    'subject', jsonb_build_object('id', sb.id, 'code', sb.code, 'parallel', sb.parallel, 'name', sb.name, 'career', sb.career,
                                  'period', (select name from public.periods where id = sb.period_id)),
    'plan', (select jsonb_build_object('id', gp.id, 'pass_mark', gp.pass_mark, 'max_score', gp.max_score,
                                       'items', coalesce((select jsonb_agg(jsonb_build_object('id', gi.id, 'term', gi.term, 'category', gi.category,
                                                                                              'weight', gi.weight, 'source', gi.source)
                                                                           order by gi.term, gi.sort_order, gi.category)
                                                            from public.grading_items gi where gi.plan_id = gp.id), '[]'::jsonb))
               from public.grading_plans gp where gp.subject_id = sb.id),
    'students', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'code', x.university_code, 'name', x.last_names || ', ' || x.first_names)
                                           order by x.last_names, x.first_names)
                            from public.enrollments e join public.students x on x.id = e.student_id
                           where e.subject_id = sb.id and e.active and x.active), '[]'::jsonb),
    'sessions', v_sessions,
    'grades', v_grades,
    'manual', coalesce((select jsonb_agg(jsonb_build_object('item_id', m.grading_item_id, 'student_id', m.student_id, 'score', m.score))
                          from public.manual_scores m join public.grading_items gi on gi.id = m.grading_item_id
                          join public.grading_plans gp on gp.id = gi.plan_id
                         where gp.subject_id = sb.id and m.teacher_id = auth.uid()), '[]'::jsonb))
    || public._gradebook_extra(sb.id, null);
end $$;

create or replace function public.portal_grades(p_code text, p_ru text, p_ci text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare sj public.subjects; st public.students; v_ci text; v_sessions jsonb := '[]'::jsonb; v_grades jsonb := '[]'::jsonb; r public.sessions;
begin
  select * into sj from public.subjects where upper(portal_code) = upper(btrim(coalesce(p_code, '')));
  if sj.id is null then return jsonb_build_object('ok', false, 'error', 'code'); end if;
  select s.* into st from public.students s join public.enrollments e on e.student_id = s.id and e.subject_id = sj.id and e.active
   where s.teacher_id = sj.teacher_id and s.university_code = btrim(coalesce(p_ru, '')) and s.active;
  if st.id is null then return jsonb_build_object('ok', false, 'error', 'ru'); end if;
  v_ci := regexp_replace(coalesce(st.ci, ''), '\D', '', 'g');
  if length(v_ci) >= 3 and right(v_ci, 3) <> regexp_replace(coalesce(p_ci, ''), '\D', '', 'g') then
    return jsonb_build_object('ok', false, 'error', 'ci');
  end if;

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
revoke all on function public.portal_grades(text, text, text) from public;
grant execute on function public.portal_grades(text, text, text) to anon, authenticated;
