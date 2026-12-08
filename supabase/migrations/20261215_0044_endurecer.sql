-- =====================================================================
-- Yaguar UAP · 0044 · Endurecimiento (avisos del Security Advisor de Supabase)
--   1. Las funciones internas (nombre que empieza con «_»: disparadores y ayudantes del correo) que son
--      SECURITY DEFINER no se pueden llamar desde la API: se quita EXECUTE a public, anon y authenticated.
--      Los disparadores siguen funcionando (PostgreSQL no pide EXECUTE al dispararlos) y las funciones
--      SECURITY DEFINER que las usan tampoco cambian (corren como su dueño). Excepción: _on_leave queda solo
--      para docentes con sesión, porque la usa save_attendance.
--   2. search_path fijo en las funciones auxiliares que no lo tenían.
--   3. Política del buzón de correo con (select auth.uid()) (Performance Advisor).
--   Idempotente.
-- =====================================================================

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosecdef and p.proname like '\_%'
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    -- _on_leave la usa save_attendance (SECURITY INVOKER, como el docente): sigue disponible solo para docentes
    if f.proname = '_on_leave' then
      execute format('grant execute on function %s to authenticated', f.sig);
    else
      execute format('revoke all on function %s from authenticated', f.sig);
    end if;
  end loop;
end $$;

alter function public.set_updated_at() set search_path = '';
alter function public.server_time() set search_path = '';
alter function public.normalize_code(text) set search_path = '';
alter function public.normalize_answer(text) set search_path = '';
alter function public._bad_nickname(text) set search_path = '';
alter function public._esc(text) set search_path = '';
alter function public._bo(timestamptz) set search_path = '';

-- 3. Performance Advisor: la política del buzón de correo evalúa auth.uid() una sola vez por consulta
drop policy if exists mail_outbox_owner on public.mail_outbox;
create policy mail_outbox_owner on public.mail_outbox for select to authenticated using (teacher_id = (select auth.uid()));
