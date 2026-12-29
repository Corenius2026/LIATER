-- ========================================================================================
-- MIGRACIÓN: SISTEMA DE BIBLIOTECA / REPOSITORIO DE PREGUNTAS - LIATER
-- ========================================================================================
-- Permite a cada profesor gestionar bancos/carpetas personales (reutilizables entre
-- múltiples cursos y diplomados) y acceder a Mesas Compartidas (scope = 'shared').
-- El administrador tiene acceso total y puede crear bancos compartidos o asignar/copiar
-- preguntas a profesores específicos.
-- Los estudiantes NO tienen acceso alguno a estas tablas (RLS estricto).
-- ========================================================================================

-- 1. Tabla de carpetas / bancos de preguntas
CREATE TABLE IF NOT EXISTS public.question_bank_folders (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  owner_id uuid NOT NULL,
  created_by uuid,
  name character varying(160) NOT NULL,
  description text,
  scope character varying(20) NOT NULL DEFAULT 'personal'::character varying
    CHECK (scope::text = ANY (ARRAY['personal'::character varying, 'shared'::character varying]::text[])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT question_bank_folders_pkey PRIMARY KEY (id),
  CONSTRAINT question_bank_folders_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users_profile(id) ON DELETE CASCADE,
  CONSTRAINT question_bank_folders_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users_profile(id) ON DELETE SET NULL
);

-- 2. Tabla de preguntas reutilizables (biblioteca maestra)
CREATE TABLE IF NOT EXISTS public.question_bank_items (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  owner_id uuid NOT NULL,
  created_by uuid,
  folder_id uuid,
  scope character varying(20) NOT NULL DEFAULT 'personal'::character varying
    CHECK (scope::text = ANY (ARRAY['personal'::character varying, 'shared'::character varying]::text[])),
  question_type character varying(30) NOT NULL DEFAULT 'single_choice'::character varying
    CHECK (question_type::text = ANY (ARRAY['single_choice'::character varying, 'true_false'::character varying]::text[])),
  text text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  explanation text,
  difficulty character varying(20) NOT NULL DEFAULT 'intermediate'::character varying
    CHECK (difficulty::text = ANY (ARRAY['basic'::character varying, 'intermediate'::character varying, 'advanced'::character varying]::text[])),
  tags text[] NOT NULL DEFAULT '{}'::text[],
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT question_bank_items_pkey PRIMARY KEY (id),
  CONSTRAINT question_bank_items_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users_profile(id) ON DELETE CASCADE,
  CONSTRAINT question_bank_items_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users_profile(id) ON DELETE SET NULL,
  CONSTRAINT question_bank_items_folder_id_fkey FOREIGN KEY (folder_id) REFERENCES public.question_bank_folders(id) ON DELETE SET NULL
);

-- 3. Trazabilidad y explicaciones en activity_questions (patrón Snapshot con referencia opcional)
ALTER TABLE public.activity_questions
  ADD COLUMN IF NOT EXISTS explanation text;

ALTER TABLE public.activity_questions
  ADD COLUMN IF NOT EXISTS source_bank_question_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'activity_questions_source_bank_question_id_fkey'
  ) THEN
    ALTER TABLE public.activity_questions
      ADD CONSTRAINT activity_questions_source_bank_question_id_fkey
      FOREIGN KEY (source_bank_question_id)
      REFERENCES public.question_bank_items(id)
      ON DELETE SET NULL;
  END IF;
END
$$;

-- 4. Índices para rendimiento en búsquedas y filtros
CREATE INDEX IF NOT EXISTS idx_qbf_owner_id ON public.question_bank_folders(owner_id);
CREATE INDEX IF NOT EXISTS idx_qbf_scope ON public.question_bank_folders(scope);
CREATE INDEX IF NOT EXISTS idx_qbi_owner_id ON public.question_bank_items(owner_id);
CREATE INDEX IF NOT EXISTS idx_qbi_folder_id ON public.question_bank_items(folder_id);
CREATE INDEX IF NOT EXISTS idx_qbi_scope ON public.question_bank_items(scope);
CREATE INDEX IF NOT EXISTS idx_aq_source_bank_id ON public.activity_questions(source_bank_question_id);

-- 5. Seguridad RLS (Row Level Security)
ALTER TABLE public.question_bank_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_bank_items ENABLE ROW LEVEL SECURITY;

-- 5.1 Políticas para question_bank_folders
DROP POLICY IF EXISTS "qbf_admin_all" ON public.question_bank_folders;
CREATE POLICY "qbf_admin_all"
  ON public.question_bank_folders FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "qbf_teacher_select" ON public.question_bank_folders;
CREATE POLICY "qbf_teacher_select"
  ON public.question_bank_folders FOR SELECT
  USING (
    public.get_auth_user_role() = 'teacher'
    AND (owner_id = public.get_auth_profile_id() OR scope = 'shared')
  );

DROP POLICY IF EXISTS "qbf_teacher_insert" ON public.question_bank_folders;
CREATE POLICY "qbf_teacher_insert"
  ON public.question_bank_folders FOR INSERT
  WITH CHECK (
    public.get_auth_user_role() = 'teacher'
    AND owner_id = public.get_auth_profile_id()
  );

DROP POLICY IF EXISTS "qbf_teacher_update" ON public.question_bank_folders;
CREATE POLICY "qbf_teacher_update"
  ON public.question_bank_folders FOR UPDATE
  USING (
    public.get_auth_user_role() = 'teacher'
    AND owner_id = public.get_auth_profile_id()
  )
  WITH CHECK (
    public.get_auth_user_role() = 'teacher'
    AND owner_id = public.get_auth_profile_id()
  );

DROP POLICY IF EXISTS "qbf_teacher_delete" ON public.question_bank_folders;
CREATE POLICY "qbf_teacher_delete"
  ON public.question_bank_folders FOR DELETE
  USING (
    public.get_auth_user_role() = 'teacher'
    AND owner_id = public.get_auth_profile_id()
  );

-- 5.2 Políticas para question_bank_items
DROP POLICY IF EXISTS "qbi_admin_all" ON public.question_bank_items;
CREATE POLICY "qbi_admin_all"
  ON public.question_bank_items FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "qbi_teacher_select" ON public.question_bank_items;
CREATE POLICY "qbi_teacher_select"
  ON public.question_bank_items FOR SELECT
  USING (
    public.get_auth_user_role() = 'teacher'
    AND (owner_id = public.get_auth_profile_id() OR scope = 'shared')
  );

DROP POLICY IF EXISTS "qbi_teacher_insert" ON public.question_bank_items;
CREATE POLICY "qbi_teacher_insert"
  ON public.question_bank_items FOR INSERT
  WITH CHECK (
    public.get_auth_user_role() = 'teacher'
    AND owner_id = public.get_auth_profile_id()
  );

DROP POLICY IF EXISTS "qbi_teacher_update" ON public.question_bank_items;
CREATE POLICY "qbi_teacher_update"
  ON public.question_bank_items FOR UPDATE
  USING (
    public.get_auth_user_role() = 'teacher'
    AND owner_id = public.get_auth_profile_id()
  )
  WITH CHECK (
    public.get_auth_user_role() = 'teacher'
    AND owner_id = public.get_auth_profile_id()
  );

DROP POLICY IF EXISTS "qbi_teacher_delete" ON public.question_bank_items;
CREATE POLICY "qbi_teacher_delete"
  ON public.question_bank_items FOR DELETE
  USING (
    public.get_auth_user_role() = 'teacher'
    AND owner_id = public.get_auth_profile_id()
  );
