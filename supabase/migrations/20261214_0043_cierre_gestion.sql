-- =====================================================================
-- Yaguar UAP · 0043 · Cierre de gestión y limpieza de privacidad
--   1. closing_overview: lo pendiente antes de cerrar (entregas sin calificar, detalles sin cerrar o sin
--      publicar, licencias, canjes y consultas sin responder) y cuántos datos personales se podrían borrar.
--   2. privacy_cleanup: con la libreta CERRADA (acta emitida) y escribiendo la sigla, borra solo lo que
--      no es registro académico. Notas, asistencia, licencias (fechas y estado), monedas y el acta se conservan.
--   3. privacy_cleanups: registro de cada limpieza (qué y cuánto, sin datos personales).
--   4. Registro de errores y de intentos de acceso: se recortan solos (90 y 30 días).
--   Idempotente.
-- =====================================================================

create table if not exists public.privacy_cleanups (
  id          bigint generated always as identity primary key,
  teacher_id  uuid not null references public.teachers (id) on delete cascade,
  subject_id  uuid not null references public.subjects (id) on delete cascade,
  categories  text[] not null,
  counts      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
alter table public.privacy_cleanups enable row level security;
revoke all on public.privacy_cleanups from anon;
grant select on public.privacy_cleanups to authenticated;
drop policy if exists owner_select on public.privacy_cleanups;
create policy owner_select on public.privacy_cleanups for select to authenticated
  using (teacher_id = (select auth.uid()) and (select public.is_teacher()));

-- Estudiantes de la asignatura que ya no cursan ninguna otra materia con libreta abierta
-- (a ellos se les pueden borrar los datos de contacto sin afectar otra materia)
create or replace function public._cleanup_contact_students(p_subject uuid)
returns table (student_id uuid) language sql stable security definer set search_path = '' as $$
  select e.student_id from public.enrollments e
   where e.subject_id = p_subject
     and not exists (
       select 1 from public.enrollments e2
         join public.subjects s2 on s2.id = e2.subject_id
         left join public.grading_plans gp2 on gp2.subject_id = s2.id
        where e2.student_id = e.student_id and e2.subject_id <> p_subject and e2.active and gp2.closed_at is null)
$$;
revoke all on function public._cleanup_contact_students(uuid) from public, anon, authenticated;

-- Cuántos registros entraría en cada categoría
create or replace function public._cleanup_counts(p_subject uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'messages', (select count(*) from public.messages m where m.subject_id = p_subject),
    'submissions', (select count(*) from public.submissions s
                      join public.grading_details d on d.id = s.detail_id
                      join public.grading_items gi on gi.id = d.item_id
                      join public.grading_plans gp on gp.id = gi.plan_id
                     where gp.subject_id = p_subject and (s.link <> '' or s.note is not null)),
    'leaves', (select count(*) from public.leave_requests l
                where l.subject_id = p_subject and (l.reason <> '(borrado al cerrar la gestión)' or l.evidence_url is not null or coalesce(l.answer, '') <> '')),
    'announcements', (select count(*) from public.announcements a where a.subject_id = p_subject),
    'redemptions', (select count(*) from public.redemptions r where r.subject_id = p_subject and r.status <> 'pending'),
    'logs', (select count(*) from public.access_failures f where f.student_id in (select e.student_id from public.enrollments e where e.subject_id = p_subject))
          + (select count(*) from public.mail_outbox o where o.sent_at is not null and o.student_id in (select e.student_id from public.enrollments e where e.subject_id = p_subject)),
    'contacts', (select count(*) from public.students st
                  where st.id in (select c.student_id from public._cleanup_contact_students(p_subject) c)
                    and (coalesce(st.phone, '') <> '' or coalesce(st.address, '') <> '' or coalesce(st.extra_emails, '') <> ''))
  )
$$;
revoke all on function public._cleanup_counts(uuid) from public, anon, authenticated;

-- Panorama para el asistente «Cierre de gestión»
create or replace function public.closing_overview(p_subject uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_plan public.grading_plans; v jsonb;
begin
  if not public.is_teacher() or not public.owns('subjects', p_subject) then raise exception 'La asignatura no existe o no es tuya'; end if;
  select * into v_plan from public.grading_plans where subject_id = p_subject;
  select jsonb_build_object(
    'closed_at', v_plan.closed_at,
    'has_plan', v_plan.id is not null,
    'students', (select count(*) from public.enrollments e where e.subject_id = p_subject and e.active),
    'pending', jsonb_build_object(
      'ungraded', (select count(*) from public.submissions s
                     join public.grading_details d on d.id = s.detail_id
                     join public.grading_items gi on gi.id = d.item_id
                    where gi.plan_id = v_plan.id
                      and not exists (select 1 from public.detail_scores x where x.detail_id = d.id and x.student_id = s.student_id)),
      'open_details', (select count(*) from public.grading_details d join public.grading_items gi on gi.id = d.item_id
                        where gi.plan_id = v_plan.id and not d.closed),
      'unpublished', (select count(*) from public.grading_details d join public.grading_items gi on gi.id = d.item_id
                       where gi.plan_id = v_plan.id and not d.published),
      'leaves', (select count(*) from public.leave_requests l where l.subject_id = p_subject and l.status = 'pending'),
      'redemptions', (select count(*) from public.redemptions r where r.subject_id = p_subject and r.status = 'pending'),
      'messages', (select count(*) from (
                     select distinct on (m.student_id) m.from_teacher from public.messages m
                      where m.subject_id = p_subject order by m.student_id, m.created_at desc) last where not last.from_teacher)
    ),
    'cleanup', public._cleanup_counts(p_subject),
    'log', coalesce((select jsonb_agg(jsonb_build_object('at', c.created_at, 'categories', c.categories, 'counts', c.counts) order by c.created_at desc)
                       from public.privacy_cleanups c where c.subject_id = p_subject), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function public.closing_overview(uuid) from public, anon;
grant execute on function public.closing_overview(uuid) to authenticated;

-- Limpieza de privacidad. Solo con la libreta cerrada y escribiendo la sigla de la asignatura.
-- Categorías: messages · submissions · leaves · announcements · redemptions · logs · contacts
create or replace function public.privacy_cleanup(p_subject uuid, p_categories text[], p_confirm text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_subject public.subjects; v_closed timestamptz; v_cats text[]; v_counts jsonb := '{}'::jsonb; n int; n2 int;
  v_allowed text[] := array['messages', 'submissions', 'leaves', 'announcements', 'redemptions', 'logs', 'contacts'];
begin
  if not public.is_teacher() or not public.owns('subjects', p_subject) then raise exception 'La asignatura no existe o no es tuya'; end if;
  select * into v_subject from public.subjects where id = p_subject;
  select closed_at into v_closed from public.grading_plans where subject_id = p_subject;
  if v_closed is null then
    raise exception 'Primero cierre la libreta (acta emitida). La limpieza solo se hace al terminar la gestión.';
  end if;
  if upper(btrim(coalesce(p_confirm, ''))) <> upper(btrim(v_subject.code)) then
    raise exception 'Para confirmar escriba la sigla de la asignatura (%).', v_subject.code;
  end if;
  select array_agg(distinct c) into v_cats from unnest(coalesce(p_categories, '{}')) c where c = any (v_allowed);
  if v_cats is null then raise exception 'Elija al menos un tipo de dato para borrar'; end if;

  -- la libreta está cerrada: esta limpieza no cambia notas ni asistencia, pero sí toca licencias
  perform set_config('yaguar.allow_closed', 'on', true);

  if 'messages' = any (v_cats) then
    delete from public.messages where subject_id = p_subject;
    get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('messages', n);
  end if;

  if 'submissions' = any (v_cats) then
    -- se conserva la fila (fecha de entrega: la usa el descuento por atraso); se borra el enlace y la nota
    update public.submissions s set link = '', note = null
      from public.grading_details d join public.grading_items gi on gi.id = d.item_id join public.grading_plans gp on gp.id = gi.plan_id
     where d.id = s.detail_id and gp.subject_id = p_subject and (s.link <> '' or s.note is not null);
    get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('submissions', n);
  end if;

  if 'leaves' = any (v_cats) then
    -- se conservan fechas, tipo y estado (justifican la asistencia); se borra el motivo, la evidencia y la respuesta
    update public.leave_requests set reason = '(borrado al cerrar la gestión)', evidence_url = null, answer = null
     where subject_id = p_subject and (reason <> '(borrado al cerrar la gestión)' or evidence_url is not null or coalesce(answer, '') <> '');
    get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('leaves', n);
  end if;

  if 'announcements' = any (v_cats) then
    delete from public.announcements where subject_id = p_subject;
    get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('announcements', n);
  end if;

  if 'redemptions' = any (v_cats) then
    delete from public.redemptions where subject_id = p_subject and status <> 'pending';
    get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('redemptions', n);
  end if;

  if 'logs' = any (v_cats) then
    delete from public.access_failures where student_id in (select e.student_id from public.enrollments e where e.subject_id = p_subject);
    get diagnostics n = row_count;
    delete from public.mail_outbox where sent_at is not null and student_id in (select e.student_id from public.enrollments e where e.subject_id = p_subject);
    get diagnostics n2 = row_count; v_counts := v_counts || jsonb_build_object('logs', n + n2);
  end if;

  if 'contacts' = any (v_cats) then
    update public.students set phone = null, address = null, extra_emails = null
     where id in (select c.student_id from public._cleanup_contact_students(p_subject) c)
       and (coalesce(phone, '') <> '' or coalesce(address, '') <> '' or coalesce(extra_emails, '') <> '');
    get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('contacts', n);
  end if;

  insert into public.privacy_cleanups (teacher_id, subject_id, categories, counts) values (auth.uid(), p_subject, v_cats, v_counts);
  return v_counts;
end $$;
revoke all on function public.privacy_cleanup(uuid, text[], text) from public, anon;
grant execute on function public.privacy_cleanup(uuid, text[], text) to authenticated;

-- Recorte automático: errores de la app > 90 días e intentos de acceso > 30 días (se ejecuta al registrar uno nuevo)
create or replace function public._trim_logs()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if random() < 0.05 then
    if tg_table_name = 'client_errors' then
      delete from public.client_errors where created_at < now() - interval '90 days';
    else
      delete from public.access_failures where created_at < now() - interval '30 days';
    end if;
  end if;
  return null;
end $$;
revoke all on function public._trim_logs() from public, anon, authenticated;
drop trigger if exists trim_logs on public.client_errors;
create trigger trim_logs after insert on public.client_errors for each statement execute function public._trim_logs();
drop trigger if exists trim_logs on public.access_failures;
create trigger trim_logs after insert on public.access_failures for each statement execute function public._trim_logs();
