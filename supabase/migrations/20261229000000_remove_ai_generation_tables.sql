-- Migración: Eliminar infraestructura y tablas de generación de preguntas con IA
-- Conserva intacto el motor de actividades y cuestionarios (class_activities,
-- activity_questions, question_options, question_correct_answers,
-- activity_attempts, attempt_answers).

-- 1. Asegurar que activity_questions almacene explicaciones pedagógicas directamente
--    (antes dependía opcionalmente de activity_drafts como respaldo)
ALTER TABLE public.activity_questions
  ADD COLUMN IF NOT EXISTS explanation text;

-- 2. Respaldar explicaciones desde activity_drafts (si la tabla existe) antes de eliminarla
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'activity_drafts'
  ) THEN
    UPDATE public.activity_questions aq
    SET explanation = dq.explanation
    FROM (
      SELECT DISTINCT ON (ca.id, lower(btrim(q->>'text')))
        ca.id AS activity_id,
        lower(btrim(q->>'text')) AS norm_text,
        NULLIF(btrim(q->>'explanation'), '') AS explanation
      FROM public.activity_drafts ad
      JOIN public.class_activities ca ON ca.class_id = ad.class_id
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(ad.draft_data->'questions', '[]'::jsonb)) AS q
      WHERE NULLIF(btrim(q->>'explanation'), '') IS NOT NULL
        AND NULLIF(btrim(q->>'text'), '') IS NOT NULL
      ORDER BY ca.id, lower(btrim(q->>'text')), ad.created_at DESC
    ) dq
    WHERE aq.activity_id = dq.activity_id
      AND lower(btrim(aq.text)) = dq.norm_text
      AND aq.explanation IS NULL;
  END IF;
END
$$;

-- 3. Eliminar tablas exclusivas de IA y transcripciones (CASCADE limpia sus políticas RLS e índices)
DROP TABLE IF EXISTS public.activity_drafts CASCADE;
DROP TABLE IF EXISTS public.activity_generation_jobs CASCADE;
DROP TABLE IF EXISTS public.drive_transcript_jobs CASCADE;
