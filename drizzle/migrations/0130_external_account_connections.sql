CREATE TABLE IF NOT EXISTS public.external_account_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT public.app_uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('ziprecruiter', 'indeed', 'linkedin', 'monster')),
  status text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('disconnected', 'awaiting_approval', 'connected', 'expired', 'error', 'revoked')),
  account_label text,
  access_token text,
  refresh_token text,
  token_expires_at timestamptz,
  scopes text[] NOT NULL DEFAULT '{}'::text[],
  search_enabled boolean NOT NULL DEFAULT false,
  apply_enabled boolean NOT NULL DEFAULT false,
  respect_autopilot boolean NOT NULL DEFAULT true,
  last_validated_at timestamptz,
  last_error text,
  connected_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_external_account_connections_user
  ON public.external_account_connections (user_id, provider);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.external_account_connections TO authenticated;
GRANT ALL ON public.external_account_connections TO service_role;

ALTER TABLE public.external_account_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own_rows" ON public.external_account_connections;
CREATE POLICY "own_rows"
  ON public.external_account_connections
  FOR ALL
  TO authenticated
  USING (((user_id = (SELECT public.app_uid())) AND (SELECT public.is_active_member())))
  WITH CHECK (((user_id = (SELECT public.app_uid())) AND (SELECT public.is_active_member())));