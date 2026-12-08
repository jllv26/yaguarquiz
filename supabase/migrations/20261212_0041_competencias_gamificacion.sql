-- =====================================================================
-- Yaguar UAP · 0041 · Competencias y gamificación
--   1. Competencias (resultados de aprendizaje) por asignatura, con sus evidencias: rubros, detalles o
--      actividades de YaguarQuiz. El logro de cada estudiante se calcula con sus notas en esas evidencias.
--   2. Monedas, insignias y canjes (como en Londra): las monedas se ganan solas (asistir, entregar a tiempo,
--      nota completa) o las da el docente; el estudiante las canjea por premios del catálogo y el docente
--      valida el canje. Ranking opcional. Se traen las monedas y premios guardados de Londra.
-- Idempotente.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Competencias
-- ---------------------------------------------------------------------
create table if not exists public.competencies (
  id           uuid primary key default gen_random_uuid(),
  teacher_id   uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  subject_id   uuid not null references public.subjects (id) on delete cascade,
  code         text not null check (btrim(code) <> '' and length(code) <= 20),
  description  text not null check (btrim(description) <> '' and length(description) <= 600),
  sort_order   int not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists idx_competencies_subject on public.competencies (subject_id, sort_order);

create table if not exists public.competency_links (
  id             uuid primary key default gen_random_uuid(),
  teacher_id     uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  competency_id  uuid not null references public.competencies (id) on delete cascade,
  item_id        uuid references public.grading_items (id) on delete cascade,
  detail_id      uuid references public.grading_details (id) on delete cascade,
  session_id     uuid references public.sessions (id) on delete cascade,
  check (num_nonnulls(item_id, detail_id, session_id) = 1)
);
create unique index if not exists uq_competency_links on public.competency_links (competency_id, coalesce(item_id, detail_id, session_id));

do $$
declare t text;
begin
  foreach t in array array['competencies', 'competency_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (teacher_id = (select auth.uid()) and (select public.is_teacher())) with check (teacher_id = (select auth.uid()) and (select public.is_teacher()))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2. Gamificación
-- ---------------------------------------------------------------------
alter table public.subjects add column if not exists gamification jsonb not null default '{"enabled": false, "ranking": false}'::jsonb;

create table if not exists public.coin_awards (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  student_id  uuid not null references public.students (id) on delete cascade,
  amount      int not null check (amount between -500 and 500 and amount <> 0),
  reason      text not null check (btrim(reason) <> '' and length(reason) <= 200),
  created_at  timestamptz not null default now()
);
create index if not exists idx_coin_awards on public.coin_awards (subject_id, student_id);

create table if not exists public.rewards (
  id           uuid primary key default gen_random_uuid(),
  teacher_id   uuid not null default auth.uid() references public.teachers (id) on delete cascade,
  subject_id   uuid not null references public.subjects (id) on delete cascade,
  name         text not null check (btrim(name) <> '' and length(name) <= 120),
  description  text check (length(description) <= 500),
  cost         int not null check (cost between 1 and 10000),
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.redemptions (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.teachers (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  student_id  uuid not null references public.students (id) on delete cascade,
  reward_id   uuid references public.rewards (id) on delete set null,
  reward_name text not null,
  cost        int not null,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  answer      text,
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);
create index if not exists idx_redemptions on public.redemptions (subject_id, status);

do $$
declare t text;
begin
  foreach t in array array['coin_awards', 'rewards'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (teacher_id = (select auth.uid()) and (select public.is_teacher())) with check (teacher_id = (select auth.uid()) and (select public.is_teacher()) and public.owns(''subjects'', subject_id))', t);
  end loop;
end $$;
alter table public.redemptions enable row level security;
revoke all on public.redemptions from anon, authenticated;
grant select on public.redemptions to authenticated;
drop policy if exists owner_select on public.redemptions;
create policy owner_select on public.redemptions for select to authenticated using (teacher_id = (select auth.uid()) and (select public.is_teacher()));

-- Monedas e insignias de cada estudiante de una asignatura (p_student = uno solo).
--   Automáticas: 2 por clase asistida (presente o atraso), 10 por entrega a tiempo, 5 por nota completa en un detalle.
--   Insignias: asistencia perfecta (5+ clases), siempre puntual (3+ entregas, todas a tiempo), nota perfecta.
create or replace function public._coins(p_subject uuid, p_student uuid default null)
returns table (student_id uuid, attended int, on_time int, full_marks int, auto int, manual int, spent int, total int, badges text[])
language sql stable security definer set search_path = '' as $$
  with st as (
    select e.student_id from public.enrollments e where e.subject_id = p_subject and e.active and (p_student is null or e.student_id = p_student)
  ),
  att as (
    select r.student_id, count(*) filter (where r.status in ('present', 'late'))::int attended,
           count(*) filter (where r.status <> 'excused')::int held
      from public.attendance_records r join public.attendance_classes c on c.id = r.class_id
     where c.subject_id = p_subject group by r.student_id
  ),
  det as (
    select d.* from public.grading_details d join public.grading_items gi on gi.id = d.item_id
      join public.grading_plans gp on gp.id = gi.plan_id where gp.subject_id = p_subject
  ),
  sub as (
    select s.student_id, count(*)::int n, count(*) filter (where d.due_at is null or s.submitted_at <= d.due_at)::int on_time
      from public.submissions s join det d on d.id = s.detail_id group by s.student_id
  ),
  full_m as (
    select x.student_id, count(*)::int n from public.detail_scores x join det d on d.id = x.detail_id
     where d.published and x.status = 'graded' and x.points >= d.max_points group by x.student_id
  ),
  man as (select a.student_id, sum(a.amount)::int n from public.coin_awards a where a.subject_id = p_subject group by a.student_id),
  sp as (select r.student_id, sum(r.cost)::int n from public.redemptions r where r.subject_id = p_subject and r.status <> 'rejected' group by r.student_id)
  select st.student_id,
         coalesce(att.attended, 0), coalesce(sub.on_time, 0), coalesce(full_m.n, 0),
         2 * coalesce(att.attended, 0) + 10 * coalesce(sub.on_time, 0) + 5 * coalesce(full_m.n, 0),
         coalesce(man.n, 0), coalesce(sp.n, 0),
         2 * coalesce(att.attended, 0) + 10 * coalesce(sub.on_time, 0) + 5 * coalesce(full_m.n, 0) + coalesce(man.n, 0) - coalesce(sp.n, 0),
         array_remove(array[
           case when coalesce(att.held, 0) >= 5 and att.attended = att.held then 'attendance' end,
           case when coalesce(sub.n, 0) >= 3 and sub.on_time = sub.n then 'punctual' end,
           case when coalesce(full_m.n, 0) >= 1 then 'perfect' end,
           case when 2 * coalesce(att.attended, 0) + 10 * coalesce(sub.on_time, 0) + 5 * coalesce(full_m.n, 0) + coalesce(man.n, 0) >= 100 then 'hundred' end
         ], null)
    from st left join att on att.student_id = st.student_id left join sub on sub.student_id = st.student_id
    left join full_m on full_m.student_id = st.student_id left join man on man.student_id = st.student_id left join sp on sp.student_id = st.student_id;
$$;
revoke all on function public._coins(uuid, uuid) from public, anon, authenticated;

-- Panel: tablero de monedas del curso
create or replace function public.coins_board(p_subject uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_teacher() or not exists (select 1 from public.subjects where id = p_subject and teacher_id = auth.uid()) then
    raise exception 'La asignatura no existe o no es tuya';
  end if;
  return jsonb_build_object(
    'settings', (select gamification from public.subjects where id = p_subject),
    'students', coalesce((select jsonb_agg(jsonb_build_object('student_id', c.student_id, 'code', s.university_code, 'name', s.last_names || ', ' || s.first_names,
                                                              'attended', c.attended, 'on_time', c.on_time, 'full_marks', c.full_marks, 'auto', c.auto,
                                                              'manual', c.manual, 'spent', c.spent, 'total', c.total, 'badges', to_jsonb(c.badges)) order by c.total desc, s.last_names)
                            from public._coins(p_subject) c join public.students s on s.id = c.student_id), '[]'::jsonb),
    'redemptions', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'student_id', r.student_id, 'name', s.last_names || ', ' || s.first_names,
                                                                 'reward', r.reward_name, 'cost', r.cost, 'status', r.status, 'answer', r.answer, 'created_at', r.created_at)
                                              order by (r.status = 'pending') desc, r.created_at desc)
                               from public.redemptions r join public.students s on s.id = r.student_id where r.subject_id = p_subject), '[]'::jsonb));
end $$;
revoke all on function public.coins_board(uuid) from public, anon;
grant execute on function public.coins_board(uuid) to authenticated;

create or replace function public.set_gamification(p_subject uuid, p_enabled boolean, p_ranking boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v jsonb := jsonb_build_object('enabled', coalesce(p_enabled, false), 'ranking', coalesce(p_ranking, false));
begin
  update public.subjects set gamification = v where id = p_subject and teacher_id = auth.uid();
  if not found then raise exception 'La asignatura no existe o no es tuya'; end if;
  return v;
end $$;
revoke all on function public.set_gamification(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_gamification(uuid, boolean, boolean) to authenticated;

create or replace function public.decide_redemption(p_id uuid, p_status text, p_answer text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('approved', 'rejected') then raise exception 'Estado no válido'; end if;
  update public.redemptions set status = p_status, answer = nullif(btrim(coalesce(p_answer, '')), ''), decided_at = now()
   where id = p_id and teacher_id = auth.uid() and public.is_teacher();
  if not found then raise exception 'El canje no existe o no es tuyo'; end if;
end $$;
revoke all on function public.decide_redemption(uuid, text, text) from public, anon;
grant execute on function public.decide_redemption(uuid, text, text) to authenticated;

-- Mi aula: mis monedas, insignias, premios, canjes y (si el docente lo activa) el ranking del curso
create or replace function public.portal_coins(p_code text, p_ru text, p_ci text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record; g jsonb; me record;
begin
  select * into p from public._portal_student(p_code, p_ru, p_ci);
  if p.err is not null then return jsonb_build_object('ok', false, 'error', p.err); end if;
  g := (p.sj).gamification;
  if not coalesce((g ->> 'enabled')::boolean, false) then return jsonb_build_object('ok', true, 'enabled', false); end if;
  select * into me from public._coins((p.sj).id, (p.st).id);
  return jsonb_build_object('ok', true, 'enabled', true,
    'me', jsonb_build_object('attended', coalesce(me.attended, 0), 'on_time', coalesce(me.on_time, 0), 'full_marks', coalesce(me.full_marks, 0),
                             'auto', coalesce(me.auto, 0), 'manual', coalesce(me.manual, 0), 'spent', coalesce(me.spent, 0), 'total', coalesce(me.total, 0),
                             'badges', to_jsonb(coalesce(me.badges, '{}'::text[]))),
    'awards', coalesce((select jsonb_agg(jsonb_build_object('amount', a.amount, 'reason', a.reason, 'at', a.created_at) order by a.created_at desc)
                          from public.coin_awards a where a.subject_id = (p.sj).id and a.student_id = (p.st).id), '[]'::jsonb),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'description', r.description, 'cost', r.cost) order by r.cost)
                           from public.rewards r where r.subject_id = (p.sj).id and r.active), '[]'::jsonb),
    'redemptions', coalesce((select jsonb_agg(jsonb_build_object('reward', r.reward_name, 'cost', r.cost, 'status', r.status, 'answer', r.answer, 'at', r.created_at) order by r.created_at desc)
                               from public.redemptions r where r.subject_id = (p.sj).id and r.student_id = (p.st).id), '[]'::jsonb),
    'ranking', case when coalesce((g ->> 'ranking')::boolean, false) then
      (select jsonb_agg(x order by x.pos) from (
         select row_number() over (order by c.total desc, s.last_names) pos,
                split_part(s.first_names, ' ', 1) || ' ' || left(s.last_names, 1) || '.' as name, c.total, c.student_id = (p.st).id as me
           from public._coins((p.sj).id) c join public.students s on s.id = c.student_id) x
        where x.pos <= 10 or x.me) end);
end $$;
revoke all on function public.portal_coins(text, text, text) from public;
grant execute on function public.portal_coins(text, text, text) to anon, authenticated;

create or replace function public.portal_redeem(p_code text, p_ru text, p_ci text, p_reward uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p record; rw public.rewards; v_total int;
begin
  select * into p from public._portal_student(p_code, p_ru, p_ci);
  if p.err is not null then return jsonb_build_object('ok', false, 'error', p.err); end if;
  if not coalesce(((p.sj).gamification ->> 'enabled')::boolean, false) then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  select * into rw from public.rewards where id = p_reward and subject_id = (p.sj).id and active;
  if rw.id is null then return jsonb_build_object('ok', false, 'error', 'reward'); end if;
  if (select count(*) from public.redemptions where student_id = (p.st).id and subject_id = (p.sj).id and status = 'pending') >= 3 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  -- evita dos canjes a la vez con el mismo saldo
  perform pg_advisory_xact_lock(hashtext((p.st).id::text));
  select total into v_total from public._coins((p.sj).id, (p.st).id);
  if coalesce(v_total, 0) < rw.cost then return jsonb_build_object('ok', false, 'error', 'coins'); end if;
  insert into public.redemptions (teacher_id, subject_id, student_id, reward_id, reward_name, cost)
  values ((p.sj).teacher_id, (p.sj).id, (p.st).id, rw.id, rw.name, rw.cost);
  return jsonb_build_object('ok', true, 'left', v_total - rw.cost);
end $$;
revoke all on function public.portal_redeem(text, text, text, uuid) from public;
grant execute on function public.portal_redeem(text, text, text, uuid) to anon, authenticated;

-- Monedas y premios guardados al importar Londra (una sola vez)
do $$
declare r record; k text; v_t uuid;
begin
  if to_regclass('public.import_backup_londra') is null then return; end if;
  for r in select data from public.import_backup_londra where kind = 'gamification' loop
    select teacher_id into v_t from public.subjects where id = (r.data ->> 'subject')::uuid;
    continue when v_t is null;
    for k in select jsonb_object_keys(coalesce(r.data -> 'coins', '{}'::jsonb)) loop
      insert into public.coin_awards (teacher_id, subject_id, student_id, amount, reason)
      select v_t, (r.data ->> 'subject')::uuid, s.id, (r.data -> 'coins' ->> k)::int, 'Monedas de Londra'
        from public.students s
       where s.teacher_id = v_t and s.university_code = k and (r.data -> 'coins' ->> k)::int <> 0
         and not exists (select 1 from public.coin_awards a where a.student_id = s.id and a.subject_id = (r.data ->> 'subject')::uuid and a.reason = 'Monedas de Londra');
    end loop;
    insert into public.rewards (teacher_id, subject_id, name, cost, description)
    select v_t, (r.data ->> 'subject')::uuid, x ->> 'name', (x ->> 'cost')::int,
           case when (x ->> 'points') is not null then 'Vale ' || (x ->> 'points') || ' punto(s) en la nota (lo aplica el docente)' end
      from jsonb_array_elements(coalesce(r.data -> 'rewards', '[]'::jsonb)) x
     where not exists (select 1 from public.rewards w where w.subject_id = (r.data ->> 'subject')::uuid and w.name = x ->> 'name');
    update public.subjects set gamification = '{"enabled": true, "ranking": false}'::jsonb
     where id = (r.data ->> 'subject')::uuid and gamification = '{"enabled": false, "ranking": false}'::jsonb;
  end loop;
end $$;

-- La libreta trae también las competencias y sus evidencias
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
    'attendance', public._attendance_summary(p_subject, p_student),
    'alert_rules', (select gp.alert_rules from public.grading_plans gp where gp.subject_id = p_subject),
    'competencies', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'description', c.description,
                                 'links', coalesce((select jsonb_agg(jsonb_build_object('item_id', l.item_id, 'detail_id', l.detail_id, 'session_id', l.session_id))
                                                      from public.competency_links l where l.competency_id = c.id), '[]'::jsonb)) order by c.sort_order, c.code)
                                from public.competencies c where c.subject_id = p_subject), '[]'::jsonb));
$$;
revoke all on function public._gradebook_extra(uuid, uuid) from public, anon, authenticated;

-- Notificaciones del docente: también los canjes por validar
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
    select 'redemption', r.id::text, sj.id, sj.code, st.last_names || ', ' || st.first_names, 'Canje: ' || r.reward_name || ' (' || r.cost || ' monedas)', r.created_at
      from public.redemptions r join public.students st on st.id = r.student_id join public.subjects sj on sj.id = r.subject_id
     where r.teacher_id = auth.uid() and r.status = 'pending'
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

notify pgrst, 'reload schema';
