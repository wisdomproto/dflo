BEGIN;

CREATE TABLE IF NOT EXISTS public.intake_conversation_summaries (
  submission_id uuid PRIMARY KEY REFERENCES public.intake_submissions(id) ON DELETE CASCADE,
  summary text NOT NULL CHECK (char_length(summary) <= 5000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.intake_conversation_summaries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.intake_conversation_summaries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.intake_conversation_summaries TO service_role;
DROP POLICY IF EXISTS intake_conversation_summaries_server ON public.intake_conversation_summaries;
CREATE POLICY intake_conversation_summaries_server ON public.intake_conversation_summaries
  TO service_role USING (true) WITH CHECK (true);

COMMIT;
