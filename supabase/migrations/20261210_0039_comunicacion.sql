-- =====================================================================
-- Yaguar UAP · 0039 · Comunicación
--   1. Avisos del curso (tablón): el docente publica; los estudiantes lo ven en Mi aula y, si quiere, por correo.
--   2. Consultas: conversación privada estudiante ↔ docente por curso (Mi aula y panel), con «no leídos».
--   3. Novedades: lo nuevo para el estudiante (avisos, tareas, notas publicadas, licencias, respuestas)
--      y para el docente (entregas, licencias por validar, consultas, accesos bloqueados).
--   4. Correos automáticos nuevos (salen por el Gmail del docente, como los de YaguarQuiz): aviso, tarea nueva,
--      recordatorio un día antes del vencimiento, nota publicada, licencia respondida y respuesta a una consulta.
-- Idempotente.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Avisos
-- ---------------------------------------------------------------------
create table if not exists public.announcements (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  title       text not null check (btrim(title) <> '' and length(title) <= 160),
  body        text not null check (length(body) <= 4000),
  pinned      boolean not null default false,
  email       boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_announcements_subject on public.announcements (subject_id, created_at desc);
alter table public.announcements enable row level security;
revoke all on public.announcements from anon;
grant select, insert, update, delete on public.announcements to authenticated;
drop policy if exists owner_all on public.announcements;
create policy owner_all on public.announcements for all to authenticated
  using (teacher_id = (select auth.uid()) and (select public.is_teacher()))
  with check (teacher_id = (select auth.uid()) and (select public.is_teacher()) and public.owns('subjects', subject_id));

-- ---------------------------------------------------------------------
-- 2. Consultas (mensajes privados)
-- ---------------------------------------------------------------------
create table if not exists public.messages (
  id            uuid primary key default gen_random_uuid(),
  teacher_id    uuid not null references public.teachers (id) on delete cascade,
  subject_id    uuid not null references public.subjects (id) on delete cascade,
  student_id    uuid not null references public.students (id) on delete cascade,
  from_teacher  boolean not null,
  body          text not null check (btrim(body) <> '' and length(body) <= 2000),
  created_at    timestamptz not null default now(),
  read_at       timestamptz
);
create index if not exists idx_messages_thread on public.messages (subject_id, student_id, created_at);
create index if not exists idx_messages_unread on public.messages (teacher_id, from_teacher, read_at) where read_at is null;
alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
drop policy if exists owner_select on public.messages;
create policy owner_select on public.messages for select to authenticated
  using (teacher_id = (select auth.uid()) and (select public.is_teacher()));

-- Bandeja del docente: una fila por conversación (la más reciente primero)
create or replace function public.inbox(p_subject uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x.last_at desc), '[]'::jsonb) from (
    select m.subject_id, m.student_id, sj.code subject_code, sj.parallel,
           st.last_names || ', ' || st.first_names as name, st.university_code code,
           max(m.created_at) last_at,
           (array_agg(m.body order by m.created_at desc))[1] last_body,
           (array_agg(m.from_teacher order by m.created_at desc))[1] last_from_teacher,
           count(*) filter (where not m.from_teacher and m.read_at is null)::int unread
      from public.messages m join public.students st on st.id = m.student_id join public.subjects sj on sj.id = m.subject_id
     where m.teacher_id = auth.uid() and public.is_teacher() and (p_subject is null or m.subject_id = p_subject)
     group by m.subject_id, m.student_id, sj.code, sj.parallel, st.last_names, st.first_names, st.university_code
  ) x;
$$;
revoke all on function public.inbox(uuid) from public, anon;
grant execute on function public.inbox(uuid) to authenticated;

-- Abrir una conversación (marca como leídos los mensajes del estudiante)
create or replace function public.thread(p_subject uuid, p_student uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_teacher() or not exists (select 1 from public.subjects where id = p_subject and teacher_id = auth.uid()) then
    raise exception 'La asignatura no existe o no es tuya';
  end if;
  update public.messages set read_at = now()
   where subject_id = p_subject and student_id = p_student and not from_teacher and read_at is null;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'from_teacher', from_teacher, 'body', body, 'created_at', created_at, 'read_at', read_at) order by created_at)
                     from public.messages where subject_id = p_subject and student_id = p_student), '[]'::jsonb);
end $$;
revoke all on function public.thread(uuid, uuid) from public, anon;
grant execute on function public.thread(uuid, uuid) to authenticated;

create or replace function public.reply_message(p_subject uuid, p_student uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_teacher() or not exists (select 1 from public.subjects where id = p_subject and teacher_id = auth.uid()) then
    raise exception 'La asignatura no existe o no es tuya';
  end if;
  if not exists (select 1 from public.enrollments where subject_id = p_subject and student_id = p_student) then
    raise exception 'El estudiante no está inscrito en esta asignatura';
  end if;
  if length(btrim(coalesce(p_body, ''))) = 0 then raise exception 'Escribe el mensaje'; end if;
  insert into public.messages (teacher_id, subject_id, student_id, from_teacher, body)
  values (auth.uid(), p_subject, p_student, true, left(btrim(p_body), 2000)) returning id into v_id;
  -- lo del estudiante queda leído al responder
  update public.messages set read_at = now() where subject_id = p_subject and student_id = p_student and not from_teacher and read_at is null;
  return v_id;
end $$;
revoke all on function public.reply_message(uuid, uuid, text) from public, anon;
grant execute on function public.reply_message(uuid, uuid, text) to authenticated;

-- Estudiante: ver su conversación (marca leídas las respuestas del docente) y escribir
create or replace function public.portal_messages(p_code text, p_ru text, p_ci text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  select * into p from public._portal_student(p_code, p_ru, p_ci);
  if p.err is not null then return jsonb_build_object('ok', false, 'error', p.err); end if;
  update public.messages set read_at = now()
   where subject_id = (p.sj).id and student_id = (p.st).id and from_teacher and read_at is null;
  return jsonb_build_object('ok', true, 'messages',
    coalesce((select jsonb_agg(jsonb_build_object('id', id, 'from_teacher', from_teacher, 'body', body, 'created_at', created_at, 'read_at', read_at) order by created_at)
                from public.messages where subject_id = (p.sj).id and student_id = (p.st).id), '[]'::jsonb));
end $$;
revoke all on function public.portal_messages(text, text, text) from public;
grant execute on function public.portal_messages(text, text, text) to anon, authenticated;

create or replace function public.portal_send_message(p_code text, p_ru text, p_ci text, p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record; v_body text := btrim(coalesce(p_body, ''));
begin
  select * into p from public._portal_student(p_code, p_ru, p_ci);
  if p.err is not null then return jsonb_build_object('ok', false, 'error', p.err); end if;
  if length(v_body) < 2 then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  if length(v_body) > 2000 then return jsonb_build_object('ok', false, 'error', 'long'); end if;
  -- como máximo 15 mensajes por hora
  if (select count(*) from public.messages where student_id = (p.st).id and not from_teacher and created_at > now() - interval '1 hour') >= 15 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  insert into public.messages (teacher_id, subject_id, student_id, from_teacher, body)
  values ((p.sj).teacher_id, (p.sj).id, (p.st).id, false, v_body);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.portal_send_message(text, text, text, text) from public;
grant execute on function public.portal_send_message(text, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Novedades
-- ---------------------------------------------------------------------
alter table public.grading_details add column if not exists published_at timestamptz;
create or replace function public._detail_published_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.published and (tg_op = 'INSERT' or not old.published) then new.published_at := now(); end if;
  if not new.published then new.published_at := null; end if;
  return new;
end $$;
drop trigger if exists detail_published_at on public.grading_details;
create trigger detail_published_at before insert or update of published on public.grading_details
  for each row execute function public._detail_published_at();

-- Mi aula: avisos y novedades de los últimos 60 días (el navegador recuerda qué ya vio)
create or replace function public.portal_feed(p_code text, p_ru text, p_ci text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record; v_sj uuid; v_st uuid;
begin
  select * into p from public._portal_student(p_code, p_ru, p_ci);
  if p.err is not null then return jsonb_build_object('ok', false, 'error', p.err); end if;
  v_sj := (p.sj).id;
  v_st := (p.st).id;
  return jsonb_build_object('ok', true,
    'announcements', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'pinned', a.pinned, 'created_at', a.created_at)
                                                order by a.pinned desc, a.created_at desc)
                                 from public.announcements a where a.subject_id = v_sj), '[]'::jsonb),
    'unread_messages', (select count(*) from public.messages where subject_id = v_sj and student_id = v_st and from_teacher and read_at is null),
    'events', coalesce((select jsonb_agg(e order by e.at desc) from (
        select 'announcement' as type, a.id::text as ref, a.title, null::text as detail, a.created_at as at
          from public.announcements a where a.subject_id = v_sj and a.created_at > now() - interval '60 days'
        union all
        select 'task', d.id::text, d.title, case when d.due_at is not null then public._bo(d.due_at) end, d.created_at
          from public.grading_details d join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id
         where gp.subject_id = v_sj and d.allow_submission and d.created_at > now() - interval '60 days'
        union all
        select 'grade', d.id::text, d.title,
               case x.status when 'excused' then 'justificado' when 'missing' then 'no presentó'
                    else trim(to_char(x.points, 'FM990.##')) || ' / ' || trim(to_char(d.max_points, 'FM990.##')) end,
               greatest(d.published_at, x.updated_at)
          from public.detail_scores x join public.grading_details d on d.id = x.detail_id
          join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id
         where gp.subject_id = v_sj and x.student_id = v_st and d.published and greatest(d.published_at, x.updated_at) > now() - interval '60 days'
        union all
        select 'leave', l.id::text, case l.status when 'approved' then 'Licencia validada' else 'Licencia rechazada' end, l.answer, l.decided_at
          from public.leave_requests l where l.subject_id = v_sj and l.student_id = v_st and l.status <> 'pending' and l.decided_at > now() - interval '60 days'
        union all
        select 'message', m.id::text, 'Respuesta del docente', left(m.body, 140), m.created_at
          from public.messages m where m.subject_id = v_sj and m.student_id = v_st and m.from_teacher and m.created_at > now() - interval '60 days'
      ) e), '[]'::jsonb));
end $$;
revoke all on function public.portal_feed(text, text, text) from public;
grant execute on function public.portal_feed(text, text, text) to anon, authenticated;

-- Panel: lo que pide atención del docente (últimos p_days días)
create or replace function public.teacher_feed(p_days int default 14)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(e order by e.at desc), '[]'::jsonb) from (
    select 'submission' as type, s.detail_id::text as ref, sj.id as subject_id, sj.code subject_code,
           st.last_names || ', ' || st.first_names as who, d.title, s.submitted_at as at
      from public.submissions s join public.grading_details d on d.id = s.detail_id
      join public.students st on st.id = s.student_id
      join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id join public.subjects sj on sj.id = gp.subject_id
     where s.teacher_id = auth.uid() and s.submitted_at > now() - make_interval(days => greatest(1, least(p_days, 60)))
       and not exists (select 1 from public.detail_scores x where x.detail_id = s.detail_id and x.student_id = s.student_id)
    union all
    select 'leave', l.id::text, sj.id, sj.code, st.last_names || ', ' || st.first_names, l.reason, l.created_at
      from public.leave_requests l join public.students st on st.id = l.student_id join public.subjects sj on sj.id = l.subject_id
     where l.teacher_id = auth.uid() and l.status = 'pending'
    union all
    select 'message', m.student_id::text, sj.id, sj.code, st.last_names || ', ' || st.first_names,
           case when count(*) > 1 then count(*) || ' mensajes · ' else '' end || left((array_agg(m.body order by m.created_at desc))[1], 120),
           max(m.created_at)
      from public.messages m join public.students st on st.id = m.student_id join public.subjects sj on sj.id = m.subject_id
     where m.teacher_id = auth.uid() and not m.from_teacher and m.read_at is null
     group by m.student_id, sj.id, sj.code, st.last_names, st.first_names
    union all
    select 'locked', f.student_id::text, null, null, st.last_names || ', ' || st.first_names, 'Acceso pausado por intentos con el CI equivocado', max(f.created_at)
      from public.access_failures f join public.students st on st.id = f.student_id
     where f.teacher_id = auth.uid() and f.created_at > now() - interval '15 minutes'
     group by f.student_id, st.last_names, st.first_names
    having count(*) >= 5
  ) e where public.is_teacher();
$$;
revoke all on function public.teacher_feed(int) from public, anon;
grant execute on function public.teacher_feed(int) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Correos automáticos nuevos
-- ---------------------------------------------------------------------
alter table public.mail_outbox drop constraint if exists mail_outbox_kind_check;
alter table public.mail_outbox add constraint mail_outbox_kind_check
  check (kind in ('assignment', 'grade', 'welcome', 'notice', 'task', 'reminder', 'detail_grade', 'leave', 'message'));

create or replace function public._mail_enabled(p_teacher uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select mail_enabled from public.teacher_settings where teacher_id = p_teacher), false);
$$;

-- A cada estudiante activo e inscrito (con correo) de una asignatura
create or replace function public._mail_queue_subject(p_teacher uuid, p_subject uuid, p_kind text, p_ref uuid, p_not_before timestamptz default now())
returns void language sql security definer set search_path = '' as $$
  insert into public.mail_outbox (teacher_id, student_id, kind, ref_id, not_before)
  select p_teacher, st.id, p_kind, p_ref, greatest(now(), p_not_before)
    from public.enrollments e join public.students st on st.id = e.student_id
   where e.subject_id = p_subject and e.active and st.active and st.email is not null and public._mail_enabled(p_teacher)
  on conflict do nothing;
$$;
create or replace function public._mail_queue_one(p_teacher uuid, p_student uuid, p_kind text, p_ref uuid, p_not_before timestamptz default now())
returns void language sql security definer set search_path = '' as $$
  insert into public.mail_outbox (teacher_id, student_id, kind, ref_id, not_before)
  select p_teacher, st.id, p_kind, p_ref, greatest(now(), p_not_before)
    from public.students st where st.id = p_student and st.active and st.email is not null and public._mail_enabled(p_teacher)
  on conflict do nothing;
$$;
revoke all on function public._mail_queue_subject(uuid, uuid, text, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public._mail_queue_one(uuid, uuid, text, uuid, timestamptz) from public, anon, authenticated;

-- ¿A qué asignatura pertenece un correo en cola?
create or replace function public._mail_subject_id(p_kind text, p_ref uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case
    when p_kind = 'welcome' then p_ref
    when p_kind = 'assignment' then (select subject_id from public.sessions where id = p_ref)
    when p_kind = 'grade' then (select s.subject_id from public.attempts a join public.sessions s on s.id = a.session_id where a.id = p_ref)
    when p_kind = 'notice' then (select subject_id from public.announcements where id = p_ref)
    when p_kind in ('task', 'reminder', 'detail_grade') then
      (select gp.subject_id from public.grading_details d join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id where d.id = p_ref)
    when p_kind = 'leave' then (select subject_id from public.leave_requests where id = p_ref)
    when p_kind = 'message' then (select subject_id from public.messages where id = p_ref)
  end;
$$;

-- Aviso con «enviar por correo»
create or replace function public._mail_on_announcement() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email and (tg_op = 'INSERT' or not old.email) then
    perform public._mail_queue_subject(new.teacher_id, new.subject_id, 'notice', new.id);
  end if;
  return new;
end $$;
drop trigger if exists mail_on_announcement on public.announcements;
create trigger mail_on_announcement after insert or update of email on public.announcements for each row execute function public._mail_on_announcement();

-- Tarea con entrega: aviso al crearla y recordatorio un día antes de vencer
create or replace function public._mail_on_detail() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_subject uuid;
begin
  select gp.subject_id into v_subject from public.grading_items gi join public.grading_plans gp on gp.id = gi.plan_id where gi.id = new.item_id;
  if new.allow_submission and not new.closed and (tg_op = 'INSERT' or not old.allow_submission) then
    perform public._mail_queue_subject(new.teacher_id, v_subject, 'task', new.id);
  end if;
  if new.allow_submission and new.due_at is not null and new.due_at > now() + interval '26 hours' then
    if tg_op = 'UPDATE' and old.due_at is distinct from new.due_at then
      update public.mail_outbox set not_before = new.due_at - interval '24 hours'
       where kind = 'reminder' and ref_id = new.id and sent_at is null;
    end if;
    perform public._mail_queue_subject(new.teacher_id, v_subject, 'reminder', new.id, new.due_at - interval '24 hours');
  end if;
  -- notas publicadas: a quien ya tiene nota en este detalle
  if new.published and tg_op = 'UPDATE' and not old.published and public._mail_enabled(new.teacher_id) then
    insert into public.mail_outbox (teacher_id, student_id, kind, ref_id, not_before)
    select new.teacher_id, x.student_id, 'detail_grade', new.id, now() + interval '10 minutes'
      from public.detail_scores x join public.students st on st.id = x.student_id
     where x.detail_id = new.id and st.active and st.email is not null
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists mail_on_detail on public.grading_details;
create trigger mail_on_detail after insert or update of allow_submission, due_at, published on public.grading_details
  for each row execute function public._mail_on_detail();

-- Nota puesta en un detalle ya publicado (se espera 10 minutos por si el docente la corrige)
create or replace function public._mail_on_detail_score() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d public.grading_details;
begin
  select * into d from public.grading_details where id = new.detail_id;
  if d.published then perform public._mail_queue_one(d.teacher_id, new.student_id, 'detail_grade', d.id, now() + interval '10 minutes'); end if;
  return new;
end $$;
drop trigger if exists mail_on_detail_score on public.detail_scores;
create trigger mail_on_detail_score after insert or update of points, status on public.detail_scores
  for each row execute function public._mail_on_detail_score();

-- Licencia respondida
create or replace function public._mail_on_leave() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'pending' and old.status is distinct from new.status then
    delete from public.mail_outbox where kind = 'leave' and ref_id = new.id and sent_at is null;
    perform public._mail_queue_one(new.teacher_id, new.student_id, 'leave', new.id);
  end if;
  return new;
end $$;
drop trigger if exists mail_on_leave on public.leave_requests;
create trigger mail_on_leave after update of status on public.leave_requests for each row execute function public._mail_on_leave();

-- Respuesta del docente a una consulta (espera 15 minutos: si el estudiante la lee antes en Mi aula, no se envía)
create or replace function public._mail_on_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.from_teacher then perform public._mail_queue_one(new.teacher_id, new.student_id, 'message', new.id, now() + interval '15 minutes'); end if;
  return new;
end $$;
drop trigger if exists mail_on_message on public.messages;
create trigger mail_on_message after insert on public.messages for each row execute function public._mail_on_message();

-- El correo diario reúne todo lo pendiente de cada estudiante (ahora con avisos, tareas, recordatorios,
-- notas de detalles, licencias y respuestas), con la marca Yaguar UAP
create or replace function public.mail_pull(p_token text, p_max int default 50)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_teacher uuid;
  v_teacher_name text;
  v_site text := 'https://jllv26.github.io/yaguarquiz/';
  v_out jsonb := '[]'::jsonb;
  r record;
  v_items text;
  v_welcome text;
  v_ids bigint[];
  v_n_welcome int;
  v_n_assign int;
  v_n_grade int;
  v_subject text;
  v_title text;
  v_extra text;
  v_n_extra int;
  v_parts text[];
  v_portal text;
begin
  select ts.teacher_id, coalesce(nullif(t.full_name, ''), 'su docente') into v_teacher, v_teacher_name
    from public.teacher_settings ts join public.teachers t on t.id = ts.teacher_id
   where ts.sheets_token is not null and ts.sheets_token = p_token;
  if v_teacher is null then return jsonb_build_object('ok', false, 'error', 'token'); end if;
  if not coalesce((select mail_enabled from public.teacher_settings where teacher_id = v_teacher), false) then
    return jsonb_build_object('ok', true, 'enabled', false, 'messages', '[]'::jsonb);
  end if;

  for r in
    select m.student_id, st.email, st.first_names, st.last_names, st.university_code, st.ci
      from public.mail_outbox m join public.students st on st.id = m.student_id
     where m.teacher_id = v_teacher and m.sent_at is null and m.not_before <= now() and m.tries < 5
       and (m.claimed_at is null or m.claimed_at < now() - interval '15 minutes') and st.email is not null
     group by m.student_id, st.email, st.first_names, st.last_names, st.university_code, st.ci
     order by min(m.created_at)
     limit greatest(0, least(coalesce(p_max, 50), 100))
  loop
    v_ids := array(select id from public.mail_outbox m where m.teacher_id = v_teacher and m.student_id = r.student_id and m.sent_at is null
                     and m.not_before <= now() and m.tries < 5 and (m.claimed_at is null or m.claimed_at < now() - interval '15 minutes'));
    update public.mail_outbox set claimed_at = now(), tries = tries + 1 where id = any (v_ids);

    -- acceso al sistema (credenciales y enlace)
    select count(*), string_agg(format(
             '<div style="background:#f3f6fb;border:1px solid #d6e0f0;border-radius:12px;padding:14px 16px;margin-bottom:14px">'
             '<div style="font-weight:900;color:#1F3864;font-size:16px;margin-bottom:6px">Tu acceso a YaguarQuiz · %s</div>'
             '<ol style="margin:0;padding-left:20px;line-height:1.7">'
             '<li>Entra a tu aula: <a href="%s#/aula/%s" style="color:#1d5fd6;font-weight:bold">%s#/aula/%s</a> (código del aula: <b>%s</b>). Ahí ves <b>todas tus actividades</b> y tus notas.</li>'
             '<li>Tu usuario es tu <b>RU: <span style="font-size:18px;letter-spacing:1px">%s</span></b></li>'
             '%s'
             '<li>En clase, para un juego en vivo, escribe el <b>PIN de 6 dígitos</b> que muestra el docente en el proyector.</li>'
             '</ol>'
             '<a href="%s#/aula/%s" style="display:inline-block;margin-top:10px;background:#1B7339;color:#fff;text-decoration:none;padding:9px 16px;border-radius:10px;font-weight:bold">Entrar a mis actividades</a>'
             '<div style="font-size:12px;color:#4D4D4D;margin-top:8px">No necesitas contraseña ni crear una cuenta. No compartas tu RU ni tu CI: cada uno entra solo con lo suyo.</div></div>',
             public._esc(sj.code || ' – ' || sj.name), v_site, sj.portal_code, v_site, sj.portal_code, sj.portal_code, public._esc(r.university_code),
             case when length(regexp_replace(coalesce(r.ci, ''), '\D', '', 'g')) >= 3
                  then format('<li>Tu clave: los <b>últimos 3 dígitos de tu CI: %s</b></li>', right(regexp_replace(r.ci, '\D', '', 'g'), 3))
                  else '' end, v_site, sj.portal_code), '')
      into v_n_welcome, v_welcome
      from public.mail_outbox m join public.subjects sj on sj.id = m.ref_id
     where m.id = any (v_ids) and m.kind = 'welcome';
    v_welcome := coalesce(v_welcome, '');

    -- avisos de tareas
    select count(*), string_agg(format(
             '<tr><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb"><b style="color:#1F3864">%s</b><br>'
             '<span style="color:#4D4D4D;font-size:13px">%s · %s</span><br>'
             '<span style="font-size:13px">Disponible desde el <b>%s</b> hasta el <b>%s</b>%s</span><br>'
             '<a href="%s#/aula/%s" style="display:inline-block;margin-top:8px;background:#1B7339;color:#fff;text-decoration:none;padding:8px 14px;border-radius:10px;font-weight:bold">Hacerla en mi aula</a></td></tr>',
             public._esc(q.title), public._esc(sj.code || ' – ' || sj.name),
             case when q.settings ? 'activity' then 'Actividad' else 'Tarea' end,
             public._bo(coalesce(s.scheduled_start, s.created_at)), coalesce(public._bo(s.scheduled_end), 'sin fecha de cierre'),
             case when s.max_attempts > 1 then format(' · %s intentos', s.max_attempts) else '' end,
             v_site, sj.portal_code), '' order by s.scheduled_end nulls last)
      into v_n_assign, v_items
      from public.mail_outbox m join public.sessions s on s.id = m.ref_id join public.quizzes q on q.id = s.quiz_id join public.subjects sj on sj.id = s.subject_id
     where m.id = any (v_ids) and m.kind = 'assignment' and s.status <> 'finished' and (s.scheduled_end is null or s.scheduled_end > now())
       and not exists (select 1 from public.participants p join public.attempts a2 on a2.participant_id = p.id
                        where p.session_id = s.id and p.student_id = m.student_id and a2.submitted_at is not null);
    v_items := coalesce(v_items, '');
    -- notas
    select count(*), v_items || coalesce(string_agg(format(
             '<tr><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb"><b style="color:#1F3864">%s</b><br>'
             '<span style="color:#4D4D4D;font-size:13px">%s · intento %s · entregado el %s</span><br>'
             '<span style="font-size:22px;font-weight:900;color:%s">%s / 100</span>%s</td></tr>',
             public._esc(q.title), public._esc(sj.code || ' – ' || sj.name), a.number, public._bo(a.submitted_at),
             case when a.grade >= 51 then '#1B7339' else '#8B1A1A' end, trim(to_char(a.grade, 'FM990.##')),
             case when a.number < s.max_attempts and (s.scheduled_end is null or s.scheduled_end > now())
                  then format('<br><span style="font-size:13px">Te quedan %s intento(s) hasta el %s.</span>', s.max_attempts - a.number, coalesce(public._bo(s.scheduled_end), 'cierre'))
                  else '' end), '' order by a.submitted_at), '')
      into v_n_grade, v_items
      from public.mail_outbox m join public.attempts a on a.id = m.ref_id join public.sessions s on s.id = a.session_id
      join public.quizzes q on q.id = s.quiz_id join public.subjects sj on sj.id = s.subject_id
     where m.id = any (v_ids) and m.kind = 'grade' and a.grade is not null;

    -- Yaguar UAP (0039): avisos, tareas, recordatorios, notas de detalles, licencias y respuestas
    v_parts := '{}';
    v_n_extra := 0;
    select count(*), string_agg(format(
             '<tr><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb"><span style="font-size:12px;color:#8B1A1A;font-weight:bold">AVISO · %s</span><br>'
             '<b style="color:#1F3864;font-size:15px">%s</b><div style="margin-top:6px;white-space:pre-line">%s</div></td></tr>',
             public._esc(sj.code), public._esc(a.title), public._esc(a.body)), '' order by a.created_at)
      into v_n_extra, v_extra
      from public.mail_outbox m join public.announcements a on a.id = m.ref_id join public.subjects sj on sj.id = a.subject_id
     where m.id = any (v_ids) and m.kind = 'notice';
    if v_n_extra > 0 then v_parts := v_parts || 'Aviso'::text; v_items := coalesce(v_extra, '') || v_items; v_n_assign := v_n_assign + v_n_extra; end if;

    select count(*), string_agg(format(
             '<tr><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb"><span style="font-size:12px;color:%s;font-weight:bold">%s · %s</span><br>'
             '<b style="color:#1F3864;font-size:15px">%s</b>%s<br>'
             '<span style="font-size:13px">%s · vale %s pts%s</span><br>'
             '<a href="%s#/aula/%s" style="display:inline-block;margin-top:8px;background:#1B7339;color:#fff;text-decoration:none;padding:8px 14px;border-radius:10px;font-weight:bold">Entregar en Mi aula</a></td></tr>',
             case when m.kind = 'reminder' then '#8B1A1A' else '#1F3864' end,
             case when m.kind = 'reminder' then 'VENCE MAÑANA' else 'TAREA NUEVA' end, public._esc(sj.code), public._esc(d.title),
             case when d.description is not null and m.kind = 'task' then '<div style="margin-top:4px;font-size:13px;white-space:pre-line">' || public._esc(left(d.description, 600)) || '</div>' else '' end,
             case when d.due_at is not null then 'Hasta el <b>' || public._bo(d.due_at) || '</b>' else 'Sin fecha límite' end,
             trim(to_char(d.max_points, 'FM990.##')),
             case d.late_policy when 'reject' then ' · no se recibe fuera de plazo'
                                when 'penalty' then format(' · atraso: −%s %% por día', trim(to_char(d.late_penalty, 'FM990.##'))) else '' end,
             v_site, sj.portal_code), '' order by d.due_at nulls last)
      into v_n_extra, v_extra
      from public.mail_outbox m join public.grading_details d on d.id = m.ref_id
      join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id join public.subjects sj on sj.id = gp.subject_id
     where m.id = any (v_ids) and m.kind in ('task', 'reminder') and d.allow_submission and not d.closed
       and (d.due_at is null or d.due_at > now() or (m.kind = 'task' and d.late_policy <> 'reject'))
       and not exists (select 1 from public.submissions s where s.detail_id = d.id and s.student_id = m.student_id)
       and not exists (select 1 from public.detail_scores x where x.detail_id = d.id and x.student_id = m.student_id);
    if v_n_extra > 0 then v_items := v_items || coalesce(v_extra, ''); v_n_assign := v_n_assign + v_n_extra; end if;

    select count(*), string_agg(format(
             '<tr><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb"><b style="color:#1F3864">%s</b><br>'
             '<span style="color:#4D4D4D;font-size:13px">%s · %s</span><br>'
             '<span style="font-size:22px;font-weight:900;color:%s">%s</span>%s</td></tr>',
             public._esc(d.title), public._esc(sj.code || ' – ' || sj.name), public._esc(gi.category),
             case when x.status = 'graded' and x.points >= d.max_points * 0.51 then '#1B7339' when x.status = 'excused' then '#0f766e' else '#8B1A1A' end,
             case x.status when 'excused' then 'Justificado' when 'missing' then '0 · no presentaste'
                  else trim(to_char(x.points, 'FM990.##')) || ' / ' || trim(to_char(d.max_points, 'FM990.##')) end,
             case when x.feedback is not null then '<div style="margin-top:6px;font-size:13px;color:#374151"><i>«' || public._esc(x.feedback) || '»</i></div>' else '' end),
             '' order by d.published_at)
      into v_n_extra, v_extra
      from public.mail_outbox m join public.grading_details d on d.id = m.ref_id
      join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id join public.subjects sj on sj.id = gp.subject_id
      join public.detail_scores x on x.detail_id = d.id and x.student_id = m.student_id
     where m.id = any (v_ids) and m.kind = 'detail_grade' and d.published;
    if v_n_extra > 0 then v_items := v_items || coalesce(v_extra, ''); v_n_grade := v_n_grade + v_n_extra; end if;

    select count(*), string_agg(format(
             '<tr><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb"><b style="color:#1F3864">Tu licencia del %s%s</b><br>'
             '<span style="font-size:18px;font-weight:900;color:%s">%s</span>%s</td></tr>',
             to_char(l.starts_on, 'DD/MM/YYYY'), case when l.ends_on is not null and l.ends_on <> l.starts_on then ' al ' || to_char(l.ends_on, 'DD/MM/YYYY') else '' end,
             case when l.status = 'approved' then '#1B7339' else '#8B1A1A' end,
             case when l.status = 'approved' then 'Validada: esas clases no cuentan como falta' else 'No fue validada' end,
             case when l.answer is not null then '<div style="margin-top:6px;font-size:13px"><i>«' || public._esc(l.answer) || '»</i></div>' else '' end), '')
      into v_n_extra, v_extra
      from public.mail_outbox m join public.leave_requests l on l.id = m.ref_id
     where m.id = any (v_ids) and m.kind = 'leave' and l.status <> 'pending';
    if v_n_extra > 0 then v_parts := v_parts || 'Licencia'::text; v_items := v_items || coalesce(v_extra, ''); v_n_assign := v_n_assign + v_n_extra; end if;

    select count(*), string_agg(format(
             '<tr><td style="padding:10px 12px;border-bottom:1px solid #e5e7eb"><b style="color:#1F3864">Tu docente respondió tu consulta (%s)</b>'
             '<div style="margin-top:6px;white-space:pre-line">%s</div>'
             '<a href="%s#/aula/%s" style="display:inline-block;margin-top:8px;color:#1d5fd6;font-weight:bold">Responder en Mi aula</a></td></tr>',
             public._esc(sj.code), public._esc(left(ms.body, 800)), v_site, sj.portal_code), '' order by ms.created_at)
      into v_n_extra, v_extra
      from public.mail_outbox m join public.messages ms on ms.id = m.ref_id join public.subjects sj on sj.id = ms.subject_id
     where m.id = any (v_ids) and m.kind = 'message' and ms.read_at is null;
    if v_n_extra > 0 then v_parts := v_parts || 'Respuesta a tu consulta'::text; v_items := v_items || coalesce(v_extra, ''); v_n_assign := v_n_assign + v_n_extra; end if;

    if v_n_welcome + v_n_assign + v_n_grade = 0 then
      update public.mail_outbox set sent_at = now(), error = 'vencido' where id = any (v_ids);
      continue;
    end if;
    select string_agg(distinct sj.code, ', '), min(sj.portal_code) into v_subject, v_portal
      from public.mail_outbox m join public.subjects sj on sj.id = public._mail_subject_id(m.kind, m.ref_id)
     where m.id = any (v_ids);

    v_title := concat_ws(' · ',
      case when v_n_welcome > 0 then 'Tu acceso a Yaguar UAP' end,
      nullif(array_to_string(v_parts, ' · '), ''),
      case when v_n_assign - coalesce(array_length(v_parts, 1), 0) = 1 then 'Nueva tarea' when v_n_assign - coalesce(array_length(v_parts, 1), 0) > 1 then 'Tareas' end,
      case when v_n_grade = 1 then 'Tu nota' when v_n_grade > 1 then 'Tus notas' end,
      coalesce(v_subject, 'Yaguar UAP'));

    v_out := v_out || jsonb_build_object(
      'ids', to_jsonb(v_ids),
      'to', r.email,
      'subject', v_title,
      'html', format(
        '<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;color:#1f2937">'
        '<div style="background:#1F3864;color:#fff;padding:16px 20px;border-radius:14px 14px 0 0">'
        '<div style="font-size:20px;font-weight:900">Yaguar <span style="color:#C9A23A">UAP</span></div>'
        '<div style="font-size:12px;opacity:.85">Universidad Amazónica de Pando · Cobija</div></div>'
        '<div style="border:1px solid #e5e7eb;border-top:0;border-radius:0 0 14px 14px;padding:16px 20px">'
        '<p>Hola, <b>%s</b>:</p>%s%s'
        '<p style="font-size:12px;color:#6b7280;margin-top:16px">Tus actividades y notas: %s · Mensaje automático de Yaguar UAP enviado por %s. Si tienes dudas, consulta en clase.</p></div></div>',
        public._esc(initcap(lower(split_part(r.first_names, ' ', 1)))), v_welcome,
        case when v_items <> '' then '<table style="width:100%;border-collapse:collapse">' || v_items || '</table>' else '' end,
        coalesce(v_site || '#/aula/' || v_portal, v_site), public._esc(v_teacher_name)));
  end loop;
  return jsonb_build_object('ok', true, 'enabled', true, 'messages', v_out);
end $$;
revoke all on function public.mail_pull(text, int) from public;
grant execute on function public.mail_pull(text, int) to anon, authenticated;

notify pgrst, 'reload schema';
