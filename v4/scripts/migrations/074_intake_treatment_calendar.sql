BEGIN;

-- Existing approved submissions already have a patient and retain their status.
CREATE OR REPLACE FUNCTION public.approve_intake_for_treatment(submission_id uuid, patient_chart_number text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  submission public.intake_submissions%ROWTYPE;
  guardian_id uuid;
  patient_id uuid;
  intake_visit_id uuid;
  measured_on date;
BEGIN
  SELECT * INTO submission FROM public.intake_submissions
  WHERE id = submission_id FOR UPDATE;

  IF submission.status = 'approved' AND submission.child_id IS NOT NULL THEN
    RETURN submission.child_id;
  END IF;
  IF submission.status IS DISTINCT FROM 'consultation_approved' THEN
    RAISE EXCEPTION 'consultation approval required' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(btrim(patient_chart_number), '') IS NULL THEN
    RAISE EXCEPTION 'chart number required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.users (email, name, role, password, is_active)
  VALUES ('cases@187growth.com', '치료 사례 보호자', 'parent', 'change-me', true)
  ON CONFLICT (email) DO NOTHING;
  SELECT id INTO guardian_id FROM public.users WHERE email = 'cases@187growth.com';

  INSERT INTO public.children (
    parent_id, chart_number, name, gender, birth_date, father_height, mother_height,
    desired_height, country, name_en, phone, email, address, grade, class_height_rank, intake_survey, is_active
  ) VALUES (
    guardian_id, btrim(patient_chart_number), coalesce(submission.name, '(미입력)'),
    coalesce(submission.gender, 'male'), coalesce(submission.birth_date, DATE '2010-01-01'),
    submission.father_height, submission.mother_height, submission.desired_height, submission.country,
    submission.name_en, submission.phone, submission.email, submission.address, submission.grade,
    submission.class_height_rank, submission.intake_survey, true
  ) RETURNING id INTO patient_id;

  IF submission.current_height IS NOT NULL OR submission.current_weight IS NOT NULL THEN
    measured_on := (submission.created_at AT TIME ZONE 'UTC')::date;
    INSERT INTO public.visits (child_id, visit_date, chief_complaint, is_intake)
    VALUES (patient_id, measured_on, '초진 문진', true)
    RETURNING id INTO intake_visit_id;

    BEGIN
      INSERT INTO public.hospital_measurements (visit_id, child_id, measured_date, height, weight)
      VALUES (intake_visit_id, patient_id, measured_on, submission.current_height, submission.current_weight);
    EXCEPTION WHEN not_null_violation THEN
      -- Older schemas require height. Keep a weight-only answer on its original submission.
      IF submission.current_height IS NOT NULL THEN RAISE; END IF;
    END;
  END IF;

  UPDATE public.intake_submissions
  SET status = 'approved', child_id = patient_id, reviewed_at = now(), reject_reason = NULL
  WHERE id = submission_id;

  RETURN patient_id;
END;
$$;

CREATE TABLE IF NOT EXISTS public.intake_calendar_notes (
  child_id uuid NOT NULL REFERENCES public.children(id) ON DELETE CASCADE,
  note_date date NOT NULL,
  note text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 4000),
  PRIMARY KEY (child_id, note_date)
);

ALTER TABLE public.intake_calendar_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.intake_calendar_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.intake_calendar_notes TO service_role;

COMMIT;
