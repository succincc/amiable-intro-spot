-- Restrict external_account_connections so members can only read non-secret metadata
-- and can never read access_token/refresh_token or self-grant apply_enabled/scopes/status.

REVOKE ALL ON public.external_account_connections FROM anon, authenticated;

GRANT SELECT (
  id,
  user_id,
  provider,
  status,
  account_label,
  token_expires_at,
  scopes,
  search_enabled,
  apply_enabled,
  respect_autopilot,
  last_validated_at,
  last_error,
  connected_at,
  revoked_at,
  created_at,
  updated_at
) ON public.external_account_connections TO authenticated;

GRANT ALL ON public.external_account_connections TO service_role;

DROP POLICY IF EXISTS "own_rows" ON public.external_account_connections;
DROP POLICY IF EXISTS "own_rows_select" ON public.external_account_connections;

CREATE POLICY "own_rows_select"
  ON public.external_account_connections
  FOR SELECT
  TO authenticated
  USING (((user_id = (SELECT public.app_uid())) AND (SELECT public.is_active_member())));

CREATE OR REPLACE FUNCTION public.external_accounts_trusted_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Direct writes to external_account_connections are not permitted'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.apply_enabled IS TRUE THEN
    RAISE EXCEPTION 'External application submission cannot be enabled without verified provider authorization'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.external_accounts_trusted_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.external_accounts_trusted_guard() TO service_role;

DROP TRIGGER IF EXISTS trg_zz_external_accounts_trusted ON public.external_account_connections;
CREATE TRIGGER trg_zz_external_accounts_trusted
  BEFORE INSERT OR UPDATE ON public.external_account_connections
  FOR EACH ROW
  EXECUTE FUNCTION public.external_accounts_trusted_guard();