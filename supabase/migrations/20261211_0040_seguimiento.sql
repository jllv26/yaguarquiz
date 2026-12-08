-- =====================================================================
-- Yaguar UAP · 0040 · Seguimiento temprano
--   Reglas de alerta por asignatura (las define el docente): asistencia mínima (%), cuántos trabajos
--   vencidos sin entregar encienden la alerta y nota mínima con lo evaluado (sobre 100).
--   El panel las usa para «Seguimiento» y el estudiante ve en Mi aula cómo va y cuánto le falta.
-- Idempotente.
-- =====================================================================

alter table public.grading_plans add column if not exists alert_rules jsonb not null default '{"attendance": 75, "missing": 2, "grade": 51}'::jsonb;

create or replace function public.save_alert_rules(p_subject uuid, p_rules jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v jsonb; a numeric; m numeric; g numeric;
begin
  if not public.is_teacher() or not public.owns('subjects', p_subject) then raise exception 'La asignatura no existe o no es tuya'; end if;
  a := coalesce((p_rules ->> 'attendance')::numeric, 75);
  m := coalesce((p_rules ->> 'missing')::numeric, 2);
  g := coalesce((p_rules ->> 'grade')::numeric, 51);
  if a < 0 or a > 100 or g < 0 or g > 100 or m < 1 or m > 20 then
    raise exception 'Revise los valores: asistencia y nota entre 0 y 100; trabajos sin entregar entre 1 y 20';
  end if;
  v := jsonb_build_object('attendance', a, 'missing', round(m), 'grade', g);
  update public.grading_plans set alert_rules = v where subject_id = p_subject;
  if not found then raise exception 'Primero defina el plan de calificación'; end if;
  return v;
end $$;
revoke all on function public.save_alert_rules(uuid, jsonb) from public, anon;
grant execute on function public.save_alert_rules(uuid, jsonb) to authenticated;

-- La libreta (docente y estudiante) trae también las reglas de alerta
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
    'alert_rules', (select gp.alert_rules from public.grading_plans gp where gp.subject_id = p_subject));
$$;
revoke all on function public._gradebook_extra(uuid, uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
