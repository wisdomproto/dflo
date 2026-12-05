BEGIN;

CREATE TABLE IF NOT EXISTS public.intake_patient_workflows (
  submission_id uuid PRIMARY KEY REFERENCES public.intake_submissions(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('conversation', 'survey', 'consultation_booked', 'consultation_done', 'treatment_started')),
  patient_status text NOT NULL CHECK (patient_status IN ('new', 'consulting', 'in_treatment', 'completed', 'dropped')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (patient_status NOT IN ('in_treatment', 'completed') OR stage = 'treatment_started')
);

CREATE TABLE IF NOT EXISTS public.intake_remote_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES public.intake_patient_workflows(submission_id) ON DELETE CASCADE,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  confirmed boolean NOT NULL DEFAULT false,
  reminder_sent boolean NOT NULL DEFAULT false,
  measurements_received boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS intake_remote_visits_one_next
  ON public.intake_remote_visits (submission_id) WHERE status = 'scheduled';
CREATE INDEX IF NOT EXISTS intake_remote_visits_by_submission
  ON public.intake_remote_visits (submission_id, scheduled_at DESC);

CREATE TABLE IF NOT EXISTS public.intake_workflow_alerts (
  alert_date date NOT NULL,
  recipient text NOT NULL,
  claimed_at timestamptz,
  sent_at timestamptz,
  PRIMARY KEY (alert_date, recipient)
);

ALTER TABLE public.intake_patient_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intake_remote_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intake_workflow_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.intake_patient_workflows, public.intake_remote_visits, public.intake_workflow_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.intake_patient_workflows, public.intake_remote_visits, public.intake_workflow_alerts TO service_role;

DROP POLICY IF EXISTS intake_patient_workflows_server ON public.intake_patient_workflows;
CREATE POLICY intake_patient_workflows_server ON public.intake_patient_workflows TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS intake_remote_visits_server ON public.intake_remote_visits;
CREATE POLICY intake_remote_visits_server ON public.intake_remote_visits TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS intake_workflow_alerts_server ON public.intake_workflow_alerts;
CREATE POLICY intake_workflow_alerts_server ON public.intake_workflow_alerts TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.create_intake_conversation(patient_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE new_id uuid;
BEGIN
  INSERT INTO public.intake_submissions (token, lang, name)
  VALUES (replace(gen_random_uuid()::text, '-', ''), 'ko', btrim(patient_name))
  RETURNING id INTO new_id;
  INSERT INTO public.intake_patient_workflows (submission_id, stage, patient_status)
  VALUES (new_id, 'conversation', 'new');
  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_intake_workflow(
  target_id uuid, new_stage text, new_status text, expected_updated_at timestamptz
)
RETURNS public.intake_patient_workflows
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  child uuid;
  existing public.intake_patient_workflows;
BEGIN
  SELECT child_id INTO child FROM public.intake_submissions
  WHERE id = target_id AND status <> 'rejected' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'submission unavailable' USING ERRCODE = 'P0002'; END IF;
  IF new_stage = 'treatment_started' AND child IS NULL THEN
    RAISE EXCEPTION 'treatment approval required' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO existing FROM public.intake_patient_workflows WHERE submission_id = target_id FOR UPDATE;
  IF existing.updated_at IS DISTINCT FROM expected_updated_at THEN
    RAISE EXCEPTION 'workflow changed' USING ERRCODE = '40001';
  END IF;
  INSERT INTO public.intake_patient_workflows (submission_id, stage, patient_status)
  VALUES (target_id, new_stage, new_status)
  ON CONFLICT (submission_id) DO UPDATE
  SET stage = excluded.stage, patient_status = excluded.patient_status, updated_at = clock_timestamp()
  RETURNING * INTO existing;
  IF new_stage <> 'treatment_started' OR new_status <> 'in_treatment' THEN
    UPDATE public.intake_remote_visits SET status = 'cancelled', updated_at = clock_timestamp()
    WHERE submission_id = target_id AND status = 'scheduled';
  END IF;
  RETURN existing;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_intake_remote_visit(
  target_id uuid, expected_visit_id uuid, expected_updated_at timestamptz, action text, new_time timestamptz
)
RETURNS public.intake_remote_visits
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  current_visit public.intake_remote_visits;
BEGIN
  PERFORM 1 FROM public.intake_patient_workflows
  WHERE submission_id = target_id AND patient_status = 'in_treatment' AND stage = 'treatment_started'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'active treatment required' USING ERRCODE = '22023'; END IF;
  SELECT * INTO current_visit FROM public.intake_remote_visits
  WHERE submission_id = target_id AND status = 'scheduled' FOR UPDATE;
  IF current_visit.id IS DISTINCT FROM expected_visit_id OR current_visit.updated_at IS DISTINCT FROM expected_updated_at THEN
    RAISE EXCEPTION 'appointment changed' USING ERRCODE = '40001';
  END IF;

  IF action = 'schedule' THEN
    IF new_time IS NULL OR new_time <= now() THEN
      RAISE EXCEPTION 'future appointment required' USING ERRCODE = '22023';
    END IF;
    IF current_visit.scheduled_at = new_time THEN RETURN current_visit; END IF;
    UPDATE public.intake_remote_visits SET status = 'cancelled', updated_at = clock_timestamp()
    WHERE id = current_visit.id;
    INSERT INTO public.intake_remote_visits (submission_id, scheduled_at)
    VALUES (target_id, new_time) RETURNING * INTO current_visit;
  ELSE
    IF current_visit.id IS NULL OR action NOT IN ('confirm', 'remind', 'measure', 'complete', 'cancel') THEN
      RAISE EXCEPTION 'scheduled appointment required' USING ERRCODE = '22023';
    END IF;
    IF action = 'complete' AND current_visit.scheduled_at > now() THEN
      RAISE EXCEPTION 'appointment is in the future' USING ERRCODE = '22023';
    END IF;
    UPDATE public.intake_remote_visits AS v SET
      confirmed = v.confirmed OR action = 'confirm',
      reminder_sent = v.reminder_sent OR action = 'remind',
      measurements_received = v.measurements_received OR action = 'measure',
      status = CASE action WHEN 'complete' THEN 'completed' WHEN 'cancel' THEN 'cancelled' ELSE v.status END,
      updated_at = clock_timestamp()
    WHERE v.id = current_visit.id RETURNING * INTO current_visit;
  END IF;
  RETURN current_visit;
END;
$$;

CREATE OR REPLACE FUNCTION public.intake_workflow_tasks()
RETURNS TABLE (submission_id uuid, kind text, scheduled_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $$
  WITH active AS (
    SELECT w.submission_id, v.id, v.scheduled_at,
      (v.scheduled_at AT TIME ZONE 'Asia/Seoul')::date AS visit_day,
      (now() AT TIME ZONE 'Asia/Seoul')::date AS today,
      v.confirmed, v.reminder_sent, v.measurements_received
    FROM public.intake_patient_workflows w
    JOIN public.intake_submissions s ON s.id = w.submission_id
    LEFT JOIN public.intake_remote_visits v ON v.submission_id = w.submission_id AND v.status = 'scheduled'
    WHERE w.stage = 'treatment_started' AND w.patient_status = 'in_treatment' AND s.child_id IS NOT NULL AND s.status = 'approved'
  )
  SELECT a.submission_id, task.kind, a.scheduled_at
  FROM active a
  CROSS JOIN LATERAL (VALUES
    ('schedule', a.id IS NULL),
    ('overdue', a.visit_day < a.today),
    ('remind', a.visit_day BETWEEN a.today AND a.today + 3 AND NOT a.reminder_sent),
    ('confirm', a.visit_day BETWEEN a.today AND a.today + 1 AND NOT a.confirmed),
    ('measure', a.visit_day = a.today AND NOT a.measurements_received),
    ('visit', a.visit_day = a.today)
  ) AS task(kind, due)
  WHERE task.due;
$$;

CREATE OR REPLACE FUNCTION public.claim_intake_alert(target_date date, target_recipient text)
RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.intake_workflow_alerts AS alerts (alert_date, recipient, claimed_at)
  VALUES (target_date, target_recipient, now())
  ON CONFLICT (alert_date, recipient) DO UPDATE SET claimed_at = now()
  WHERE alerts.sent_at IS NULL AND (alerts.claimed_at IS NULL OR alerts.claimed_at < now() - interval '10 minutes');
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.create_intake_conversation(text),
  public.save_intake_workflow(uuid, text, text, timestamptz),
  public.save_intake_remote_visit(uuid, uuid, timestamptz, text, timestamptz),
  public.intake_workflow_tasks(), public.claim_intake_alert(date, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_intake_conversation(text),
  public.save_intake_workflow(uuid, text, text, timestamptz),
  public.save_intake_remote_visit(uuid, uuid, timestamptz, text, timestamptz),
  public.intake_workflow_tasks(), public.claim_intake_alert(date, text)
  TO service_role;

COMMIT;
