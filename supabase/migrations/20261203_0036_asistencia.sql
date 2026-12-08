-- =====================================================================
-- Yaguar UAP · 0036 · Fase 2: asistencia y licencias
--   · attendance_classes: cada clase dictada (fecha y hora; sale del horario o se agrega a mano)
--   · attendance_records: estado de cada estudiante en cada clase (presente, falta, atraso, licencia)
--   · leave_requests: licencias (el estudiante las pide desde «Mi aula» o el docente las registra);
--     al aprobarlas, las faltas de esos días quedan como «licencia» y no cuentan en contra.
-- La nota del rubro de asistencia de cada parcial = (presentes + atrasos) ÷ clases tomadas × 100;
-- una clase con licencia no se cuenta (ni a favor ni en contra).
-- Idempotente.
-- =====================================================================

create table if not exists public.attendance_classes (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  class_date  date not null,
  starts_at   time,
  ends_at     time,
  topic       text,
  created_at  timestamptz not null default now()
);
create unique index if not exists attendance_classes_unique on public.attendance_classes (subject_id, class_date, coalesce(starts_at, '00:00'::time));

create table if not exists public.attendance_records (
  teacher_id  uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  class_id    uuid not null references public.attendance_classes (id) on delete cascade,
  student_id  uuid not null references public.students (id) on delete cascade,
  status      text not null check (status in ('present', 'absent', 'late', 'excused')),
  updated_at  timestamptz not null default now(),
  primary key (class_id, student_id)
);

create table if not exists public.leave_requests (
  id           uuid primary key default gen_random_uuid(),
  teacher_id   uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  subject_id   uuid not null references public.subjects (id) on delete cascade,
  student_id   uuid not null references public.students (id) on delete cascade,
  starts_on    date not null,
  ends_on      date,
  kind         text not null default 'otro' check (kind in ('salud', 'familiar', 'trabajo', 'estudio', 'otro')),
  reason       text not null check (btrim(reason) <> ''),
  evidence_url text,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  answer       text,
  created_by   text not null default 'teacher' check (created_by in ('teacher', 'student')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  check (ends_on is null or ends_on >= starts_on)
);

create index if not exists idx_att_classes_subject on public.attendance_classes (subject_id, class_date);
create index if not exists idx_att_records_student on public.attendance_records (student_id);
create index if not exists idx_leave_subject on public.leave_requests (subject_id, status, starts_on);

do $$
declare t text;
begin
  foreach t in array array['attendance_classes', 'attendance_records', 'leave_requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists owner_select on public.%I', t);
    execute format('drop policy if exists owner_insert on public.%I', t);
    execute format('drop policy if exists owner_update on public.%I', t);
    execute format('drop policy if exists owner_delete on public.%I', t);
    execute format($p$create policy owner_select on public.%I for select to authenticated
                     using (teacher_id = (select auth.uid()) and (select public.is_teacher()))$p$, t);
    execute format($p$create policy owner_update on public.%I for update to authenticated
                     using (teacher_id = (select auth.uid()) and (select public.is_teacher()))
                     with check (teacher_id = (select auth.uid()))$p$, t);
    execute format($p$create policy owner_delete on public.%I for delete to authenticated
                     using (teacher_id = (select auth.uid()) and (select public.is_teacher()))$p$, t);
  end loop;
end $$;
create policy owner_insert on public.attendance_classes for insert to authenticated
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher()) and public.owns('subjects', subject_id));
create policy owner_insert on public.attendance_records for insert to authenticated
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher())
              and public.owns('attendance_classes', class_id) and public.owns('students', student_id));
create policy owner_insert on public.leave_requests for insert to authenticated
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher())
              and public.owns('subjects', subject_id) and public.owns('students', student_id));

-- ¿El estudiante tiene una licencia aprobada ese día?
create or replace function public._on_leave(p_subject uuid, p_student uuid, p_date date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.leave_requests l
                  where l.subject_id = p_subject and l.student_id = p_student and l.status = 'approved'
                    and p_date between l.starts_on and coalesce(l.ends_on, l.starts_on));
$$;

-- ---------------------------------------------------------------------
-- Tomar asistencia de una clase (la crea si no existe).
-- p_rows: [{ student_id, status }]  · status: present | absent | late | excused
-- Una falta en un día con licencia aprobada se guarda como «licencia».
-- ---------------------------------------------------------------------
create or replace function public.save_attendance(p_subject uuid, p_date date, p_starts time, p_ends time, p_rows jsonb, p_topic text default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_class uuid; it jsonb; v_status text;
begin
  if not public.is_teacher() or not public.owns('subjects', p_subject) then raise exception 'La asignatura no existe o no es tuya'; end if;
  select id into v_class from public.attendance_classes
   where subject_id = p_subject and class_date = p_date and coalesce(starts_at, '00:00'::time) = coalesce(p_starts, '00:00'::time);
  if v_class is null then
    insert into public.attendance_classes (subject_id, class_date, starts_at, ends_at, topic)
    values (p_subject, p_date, p_starts, p_ends, nullif(btrim(p_topic), '')) returning id into v_class;
  elsif p_topic is not null then
    update public.attendance_classes set topic = nullif(btrim(p_topic), '') where id = v_class;
  end if;
  for it in select * from jsonb_array_elements(p_rows) loop
    v_status := coalesce(it ->> 'status', 'present');
    if v_status = 'absent' and public._on_leave(p_subject, (it ->> 'student_id')::uuid, p_date) then v_status := 'excused'; end if;
    insert into public.attendance_records (class_id, student_id, status)
    values (v_class, (it ->> 'student_id')::uuid, v_status)
    on conflict (class_id, student_id) do update set status = excluded.status, updated_at = now();
  end loop;
  return v_class;
end $$;
revoke all on function public.save_attendance(uuid, date, time, time, jsonb, text) from public, anon;
grant execute on function public.save_attendance(uuid, date, time, time, jsonb, text) to authenticated;

-- Aprobar o rechazar una licencia: al aprobar, las faltas de esos días pasan a «licencia»; al quitarla, vuelven a falta.
create or replace function public.decide_leave(p_id uuid, p_status text, p_answer text default null)
returns int language plpgsql security invoker set search_path = '' as $$
declare l public.leave_requests; n int := 0;
begin
  if p_status not in ('pending', 'approved', 'rejected') then raise exception 'Estado no válido'; end if;
  select * into l from public.leave_requests where id = p_id and teacher_id = auth.uid();
  if l.id is null then raise exception 'La licencia no existe o no es tuya'; end if;
  update public.leave_requests set status = p_status, answer = coalesce(nullif(btrim(p_answer), ''), answer),
         decided_at = case when p_status = 'pending' then null else now() end where id = l.id;
  if p_status = 'approved' then
    update public.attendance_records r set status = 'excused', updated_at = now()
      from public.attendance_classes c
     where c.id = r.class_id and c.subject_id = l.subject_id and r.student_id = l.student_id and r.status = 'absent'
       and c.class_date between l.starts_on and coalesce(l.ends_on, l.starts_on);
    get diagnostics n = row_count;
  elsif l.status = 'approved' then
    update public.attendance_records r set status = 'absent', updated_at = now()
      from public.attendance_classes c
     where c.id = r.class_id and c.subject_id = l.subject_id and r.student_id = l.student_id and r.status = 'excused'
       and c.class_date between l.starts_on and coalesce(l.ends_on, l.starts_on)
       and not public._on_leave(l.subject_id, l.student_id, c.class_date);
    get diagnostics n = row_count;
  end if;
  return n;
end $$;
revoke all on function public.decide_leave(uuid, text, text) from public, anon;
grant execute on function public.decide_leave(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Resumen de asistencia por parcial (para la libreta y «Mis notas»):
-- [{ term, student_id, held, attended }]  · held = clases tomadas en las fechas del parcial (sin las de licencia)
-- ---------------------------------------------------------------------
create or replace function public._attendance_summary(p_subject uuid, p_student uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('term', x.term, 'student_id', x.student_id, 'held', x.held, 'attended', x.attended)), '[]'::jsonb)
    from (
      select t.term, r.student_id, count(*) filter (where r.status <> 'excused')::int held,
             count(*) filter (where r.status in ('present', 'late'))::int attended
        from public.grading_terms t
        join public.attendance_classes c on c.subject_id = t.subject_id and c.class_date between t.starts_on and t.ends_on
        join public.attendance_records r on r.class_id = c.id
       where t.subject_id = p_subject and t.starts_on is not null and t.ends_on is not null
         and (p_student is null or r.student_id = p_student)
       group by t.term, r.student_id
    ) x;
$$;
revoke all on function public._attendance_summary(uuid, uuid) from public, anon, authenticated;

-- La libreta y «Mis notas» incluyen el resumen de asistencia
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
                                where gp.subject_id = p_subject and (p_student is null or s.student_id = p_student)), '[]'::jsonb),
    'attendance', public._attendance_summary(p_subject, p_student));
$$;
revoke all on function public._gradebook_extra(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- «Mi aula»: el estudiante ve su asistencia y pide licencias
-- ---------------------------------------------------------------------
create or replace function public._portal_student(p_code text, p_ru text, p_ci text, out sj public.subjects, out st public.students, out err text)
language plpgsql stable security definer set search_path = '' as $$
declare v_ci text;
begin
  select * into sj from public.subjects where upper(portal_code) = upper(btrim(coalesce(p_code, '')));
  if sj.id is null then err := 'code'; return; end if;
  select s.* into st from public.students s join public.enrollments e on e.student_id = s.id and e.subject_id = sj.id and e.active
   where s.teacher_id = sj.teacher_id and s.university_code = btrim(coalesce(p_ru, '')) and s.active;
  if st.id is null then err := 'ru'; return; end if;
  v_ci := regexp_replace(coalesce(st.ci, ''), '\D', '', 'g');
  if length(v_ci) >= 3 and right(v_ci, 3) <> regexp_replace(coalesce(p_ci, ''), '\D', '', 'g') then err := 'ci'; end if;
end $$;
revoke all on function public._portal_student(text, text, text) from public, anon, authenticated;

create or replace function public.portal_attendance(p_code text, p_ru text, p_ci text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
revoke all on function public.portal_attendance(text, text, text) from public;
grant execute on function public.portal_attendance(text, text, text) to anon, authenticated;

-- El estudiante pide una licencia (queda «por validar»; máximo 5 pendientes para evitar abusos)
create or replace function public.portal_request_leave(p_code text, p_ru text, p_ci text, p_starts date, p_ends date, p_kind text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record; v_id uuid;
begin
  select * into p from public._portal_student(p_code, p_ru, p_ci);
  if p.err is not null then return jsonb_build_object('ok', false, 'error', p.err); end if;
  if coalesce(btrim(p_reason), '') = '' or length(btrim(p_reason)) < 10 then return jsonb_build_object('ok', false, 'error', 'reason'); end if;
  if p_starts is null or (p_ends is not null and p_ends < p_starts) or p_starts < current_date - 30 or p_starts > current_date + 60 then
    return jsonb_build_object('ok', false, 'error', 'dates');
  end if;
  if (select count(*) from public.leave_requests where student_id = (p.st).id and subject_id = (p.sj).id and status = 'pending') >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  insert into public.leave_requests (teacher_id, subject_id, student_id, starts_on, ends_on, kind, reason, created_by)
  values ((p.sj).teacher_id, (p.sj).id, (p.st).id, p_starts, nullif(p_ends, p_starts),
          case when p_kind in ('salud', 'familiar', 'trabajo', 'estudio', 'otro') then p_kind else 'otro' end, left(btrim(p_reason), 500), 'student')
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
revoke all on function public.portal_request_leave(text, text, text, date, date, text, text) from public;
grant execute on function public.portal_request_leave(text, text, text, date, date, text, text) to anon, authenticated;
