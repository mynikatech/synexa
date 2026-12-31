-- Only a verified OTP can disclose whether profile completion is required.
-- Preserve existing challenge lifetime/attempt caps, account creation, consent,
-- session issuance and guest-vote conversion. A correct code awaiting profile
-- completion is not consumed; it must be supplied again within its lifetime.
CREATE FUNCTION "${schemaName}".fn_complete_email_login(p_key text,p_digest text,p_name text,p_consent boolean,p_session text,p_guest text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE challenge "${schemaName}".auth_challenges%ROWTYPE; uid bigint; account_status text;
 full_profile boolean; profile_name text;
BEGIN
 SELECT * INTO challenge FROM "${schemaName}".auth_challenges WHERE challenge_key=p_key AND purpose='login' FOR UPDATE;
 IF NOT FOUND OR challenge.consumed_at IS NOT NULL OR challenge.expires_at<=now() OR challenge.failed_attempts>=5 THEN RETURN 'invalid'; END IF;
 IF challenge.secret_digest<>p_digest THEN
  UPDATE "${schemaName}".auth_challenges SET failed_attempts=failed_attempts+1 WHERE id=challenge.id;
  RETURN 'invalid';
 END IF;
 -- Use the same account lock as fn_customer_account, including when an email
 -- and a Google login race to create the account.
 PERFORM pg_advisory_xact_lock(hashtextextended('account:'||challenge.email,0));
 SELECT u.id,u.status,p.display_name INTO uid,account_status,profile_name
 FROM "${schemaName}".users u LEFT JOIN "${schemaName}".user_profiles p ON p.user_id=u.id
 WHERE lower(u.email)=challenge.email;
 IF uid IS NOT NULL AND account_status<>'active' THEN
  UPDATE "${schemaName}".auth_challenges SET consumed_at=now() WHERE id=challenge.id;
  RETURN 'invalid';
 END IF;
 full_profile:=uid IS NOT NULL AND profile_name IS NOT NULL AND
  EXISTS(SELECT 1 FROM "${schemaName}".user_consents WHERE user_id=uid AND consent_type='terms' AND policy_version='v1' AND granted) AND
  EXISTS(SELECT 1 FROM "${schemaName}".user_consents WHERE user_id=uid AND consent_type='privacy' AND policy_version='v1' AND granted);
 IF NOT full_profile AND (p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 80 OR p_consent IS DISTINCT FROM true) THEN
  RETURN 'profile_required';
 END IF;
 IF "${schemaName}".fn_finish_email_login(p_key,p_digest,
  CASE WHEN full_profile THEN profile_name ELSE btrim(p_name) END,
  CASE WHEN full_profile THEN false ELSE p_consent END,p_session,p_guest) THEN
  RETURN 'signed_in';
 END IF;
 RETURN 'invalid';
END
$fn$;
REVOKE ALL ON FUNCTION "${schemaName}".fn_complete_email_login(text,text,text,boolean,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_complete_email_login(text,text,text,boolean,text,text) TO "${appRole}";
