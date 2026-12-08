-- =====================================================================
-- Yaguar UAP · 0042 · «Mi UAP»: un solo acceso para todas las materias del estudiante
--   El estudiante entra con su RU (y los 3 últimos dígitos de su CI, si está registrado) y ve todas
--   las asignaturas en las que está inscrito, con lo que tiene pendiente en cada una.
--   Respeta el límite de intentos con el CI (0037).
-- Idempotente.
-- =====================================================================

create or replace function public.portal_my_courses(p_ru text, p_ci text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ru text := btrim(coalesce(p_ru, '')); st record; v_guard text; v_needs_ci boolean := false; v_name text;
begin
  if v_ru = '' then return jsonb_build_object('ok', false, 'error', 'ru'); end if;
  -- todas las fichas de ese RU con al menos una inscripción activa en un aula abierta
  for st in
    select distinct s.id, s.ci, s.first_names from public.students s
      join public.enrollments e on e.student_id = s.id and e.active
      join public.subjects sj on sj.id = e.subject_id and sj.portal_code is not null
     where s.university_code = v_ru and s.active
  loop
    v_name := coalesce(v_name, initcap(lower(split_part(st.first_names, ' ', 1))));
    if length(regexp_replace(coalesce(st.ci, ''), '\D', '', 'g')) >= 3 then
      v_needs_ci := true;
      if coalesce(btrim(p_ci), '') <> '' then
        v_guard := public._ci_guard(st.id, p_ci, 'mi uap');
        if v_guard <> 'ok' then return jsonb_build_object('ok', false, 'error', v_guard); end if;
      end if;
    end if;
  end loop;
  if v_name is null then return jsonb_build_object('ok', false, 'error', 'ru'); end if;
  if v_needs_ci and coalesce(btrim(p_ci), '') = '' then return jsonb_build_object('ok', true, 'step', 'ci', 'name', v_name); end if;

  return jsonb_build_object('ok', true, 'step', 'list', 'name', v_name, 'courses', coalesce((
    select jsonb_agg(jsonb_build_object(
             'code', sj.portal_code, 'subject', sj.code, 'name', sj.name, 'parallel', sj.parallel, 'color', sj.theme_color,
             'period', coalesce(pe.name, ''),
             -- tareas con entrega vigentes que todavía no entregó
             'tasks', (select count(*) from public.grading_details d join public.grading_items gi on gi.id = d.item_id
                         join public.grading_plans gp on gp.id = gi.plan_id
                        where gp.subject_id = sj.id and d.allow_submission and not d.closed and (d.due_at is null or d.due_at > now())
                          and not exists (select 1 from public.submissions x where x.detail_id = d.id and x.student_id = s.id)),
             -- actividades de YaguarQuiz abiertas que todavía no hizo
             'activities', (select count(*) from public.sessions ss where ss.subject_id = sj.id and ss.mode in ('homework', 'exam') and public._window(ss) = 'open'
                              and not exists (select 1 from public.participants p join public.attempts a on a.participant_id = p.id
                                               where p.session_id = ss.id and p.student_id = s.id and a.submitted_at is not null)),
             'messages', (select count(*) from public.messages m where m.subject_id = sj.id and m.student_id = s.id and m.from_teacher and m.read_at is null))
           order by pe.starts_on desc nulls last, sj.code)
      from public.students s
      join public.enrollments e on e.student_id = s.id and e.active
      join public.subjects sj on sj.id = e.subject_id and sj.portal_code is not null
      left join public.periods pe on pe.id = sj.period_id
     where s.university_code = v_ru and s.active), '[]'::jsonb));
end $$;
revoke all on function public.portal_my_courses(text, text) from public;
grant execute on function public.portal_my_courses(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
