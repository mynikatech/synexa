-- Pending email challenges must not create an account before verification.
ALTER TABLE "${schemaName}".auth_challenges ALTER COLUMN user_id DROP NOT NULL,
 ADD COLUMN email text,
 ADD COLUMN challenge_key text UNIQUE,
 ADD CONSTRAINT auth_challenges_pending_check CHECK (
   user_id IS NOT NULL OR (purpose='login' AND email IS NOT NULL AND challenge_key IS NOT NULL)),
 ADD CONSTRAINT auth_challenges_email_check CHECK (email IS NULL OR (email=lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 254)),
 ADD CONSTRAINT auth_challenges_key_check CHECK (challenge_key IS NULL OR challenge_key ~ '^[0-9a-f]{64}$');
CREATE INDEX auth_challenges_email_created_idx ON "${schemaName}".auth_challenges(email,created_at DESC) WHERE email IS NOT NULL;
CREATE TABLE "${schemaName}".user_identities (
 provider text NOT NULL CHECK (provider IN ('google')),
 subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 255),
 user_id bigint NOT NULL REFERENCES "${schemaName}".users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(provider,subject),
 UNIQUE(provider,user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON "${schemaName}".user_identities TO "${appRole}";

CREATE FUNCTION "${schemaName}".fn_start_email_login(p_email text,p_key text,p_digest text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('otp:'||p_email,0));
 IF EXISTS(SELECT 1 FROM "${schemaName}".auth_challenges WHERE email=p_email AND created_at>now()-interval '60 seconds')
 OR (SELECT count(*) FROM "${schemaName}".auth_challenges WHERE email=p_email AND created_at>now()-interval '1 hour')>=5 THEN RETURN false; END IF;
 UPDATE "${schemaName}".auth_challenges SET consumed_at=now() WHERE email=p_email AND purpose='login' AND consumed_at IS NULL;
 INSERT INTO "${schemaName}".auth_challenges(email,challenge_key,purpose,secret_digest,expires_at)
 VALUES(p_email,p_key,'login',p_digest,now()+interval '5 minutes');
 RETURN true;
END
$fn$;

-- A failed/ambiguous email delivery must not leave a usable challenge.
-- Keep its creation time so delivery failures cannot bypass resend limits.
CREATE FUNCTION "${schemaName}".fn_cancel_email_login(p_key text)
RETURNS void LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
UPDATE "${schemaName}".auth_challenges SET consumed_at=now()
WHERE challenge_key=p_key AND purpose='login' AND consumed_at IS NULL;
$fn$;

-- Only called after an email challenge or provider credential is verified.
CREATE FUNCTION "${schemaName}".fn_customer_account(p_email text,p_name text,p_provider text,p_subject text,p_consent boolean)
RETURNS bigint LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint; account_status text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('account:'||p_email,0));
 IF p_provider='google' THEN
   IF p_subject IS NULL THEN RETURN NULL; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('google:'||p_subject,0));
   SELECT i.user_id INTO uid FROM "${schemaName}".user_identities i WHERE i.provider='google' AND i.subject=p_subject;
   IF uid IS NOT NULL THEN
     SELECT u.status INTO account_status FROM "${schemaName}".users u WHERE u.id=uid;
     IF account_status<>'active' THEN RETURN NULL; END IF;
     RETURN uid;
   END IF;
 END IF;
 SELECT u.id,u.status INTO uid,account_status FROM "${schemaName}".users u WHERE lower(u.email)=p_email FOR UPDATE;
 IF uid IS NOT NULL AND account_status<>'active' THEN RETURN NULL; END IF;
 -- No automatic social-email takeover: existing email accounts must link
 -- via an explicitly authenticated future linking flow.
 IF uid IS NOT NULL AND p_provider='google' THEN RETURN NULL; END IF;
 IF uid IS NULL THEN
   IF NOT p_consent THEN RETURN NULL; END IF;
   INSERT INTO "${schemaName}".users(email,email_verified_at) VALUES(p_email,now()) RETURNING id INTO uid;
 ELSE
   UPDATE "${schemaName}".users SET email_verified_at=COALESCE(email_verified_at,now()),updated_at=now() WHERE id=uid;
 END IF;
 INSERT INTO "${schemaName}".user_profiles(user_id,display_name) VALUES(uid,p_name) ON CONFLICT(user_id) DO NOTHING;
 INSERT INTO "${schemaName}".user_roles(user_id,role_code) VALUES(uid,'customer') ON CONFLICT DO NOTHING;
 IF p_consent THEN
   INSERT INTO "${schemaName}".user_consents(user_id,consent_type,policy_version,granted)
   SELECT uid,t,'v1',true FROM (VALUES('terms'),('privacy')) v(t)
   WHERE NOT EXISTS(SELECT 1 FROM "${schemaName}".user_consents c WHERE c.user_id=uid AND c.consent_type=v.t AND c.policy_version='v1' AND c.granted);
 END IF;
 IF p_provider='google' THEN INSERT INTO "${schemaName}".user_identities(provider,subject,user_id) VALUES('google',p_subject,uid); END IF;
 RETURN uid;
END
$fn$;

CREATE FUNCTION "${schemaName}".fn_merge_guest_votes(p_user bigint,p_guest text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_guest IS NULL THEN RETURN; END IF;
 -- Preserve the prior account choice on collisions.
 INSERT INTO "${schemaName}".council_votes(council_slug,revision,ballot_type,user_id,option_key,created_at,updated_at)
 SELECT council_slug,revision,ballot_type,p_user,option_key,created_at,updated_at FROM "${schemaName}".council_votes WHERE voter_digest=p_guest
 ON CONFLICT(council_slug,revision,ballot_type,user_id) WHERE user_id IS NOT NULL DO NOTHING;
 DELETE FROM "${schemaName}".council_votes WHERE voter_digest=p_guest;
END
$fn$;
CREATE FUNCTION "${schemaName}".fn_create_customer_session(p_user bigint,p_digest text,p_guest text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "${schemaName}".users WHERE id=p_user AND status='active' AND email_verified_at IS NOT NULL) THEN RETURN false; END IF;
 INSERT INTO "${schemaName}".user_sessions(user_id,token_digest,expires_at) VALUES(p_user,p_digest,now()+interval '30 days');
 PERFORM "${schemaName}".fn_merge_guest_votes(p_user,p_guest);
 RETURN true;
END
$fn$;
CREATE FUNCTION "${schemaName}".fn_finish_email_login(p_key text,p_digest text,p_name text,p_consent boolean,p_session text,p_guest text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE challenge "${schemaName}".auth_challenges%ROWTYPE; uid bigint;
BEGIN
 SELECT * INTO challenge FROM "${schemaName}".auth_challenges WHERE challenge_key=p_key AND purpose='login' FOR UPDATE;
 IF NOT FOUND OR challenge.consumed_at IS NOT NULL OR challenge.expires_at<=now() OR challenge.failed_attempts>=5 THEN RETURN false; END IF;
 IF challenge.secret_digest<>p_digest THEN
   UPDATE "${schemaName}".auth_challenges SET failed_attempts=failed_attempts+1 WHERE id=challenge.id;
   RETURN false;
 END IF;
 uid:="${schemaName}".fn_customer_account(challenge.email,p_name,'email',NULL,p_consent);
 UPDATE "${schemaName}".auth_challenges SET consumed_at=now() WHERE id=challenge.id;
 IF uid IS NULL THEN RETURN false; END IF;
 RETURN "${schemaName}".fn_create_customer_session(uid,p_session,p_guest);
END
$fn$;
CREATE FUNCTION "${schemaName}".fn_finish_google_login(p_email text,p_name text,p_subject text,p_consent boolean,p_session text,p_guest text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 uid:="${schemaName}".fn_customer_account(p_email,p_name,'google',p_subject,p_consent);
 IF uid IS NULL THEN RETURN false; END IF;
 RETURN "${schemaName}".fn_create_customer_session(uid,p_session,p_guest);
END
$fn$;
CREATE FUNCTION "${schemaName}".fn_customer_session(p_digest text)
RETURNS TABLE(user_id text,email text,display_name text,preferred_language text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT u.id::text,u.email,p.display_name,p.preferred_language
FROM "${schemaName}".user_sessions s JOIN "${schemaName}".users u ON u.id=s.user_id
JOIN "${schemaName}".user_profiles p ON p.user_id=u.id
WHERE s.token_digest=p_digest AND s.revoked_at IS NULL AND s.expires_at>now() AND u.status='active';
$fn$;
CREATE FUNCTION "${schemaName}".fn_logout_customer(p_digest text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
WITH changed AS (UPDATE "${schemaName}".user_sessions SET revoked_at=now() WHERE token_digest=p_digest AND revoked_at IS NULL RETURNING id)
SELECT EXISTS(SELECT 1 FROM changed);
$fn$;
CREATE FUNCTION "${schemaName}".fn_update_customer_profile(p_digest text,p_name text,p_language text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
WITH changed AS (UPDATE "${schemaName}".user_profiles p SET display_name=p_name,preferred_language=p_language,updated_at=now()
 FROM "${schemaName}".fn_customer_session(p_digest) s WHERE p.user_id=s.user_id::bigint RETURNING p.user_id)
SELECT EXISTS(SELECT 1 FROM changed);
$fn$;
-- Explicitly grant only named entry points and their invoker helpers.
REVOKE ALL ON FUNCTION "${schemaName}".fn_start_email_login(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_start_email_login(text,text,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_cancel_email_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_cancel_email_login(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_customer_account(text,text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_customer_account(text,text,text,text,boolean) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_merge_guest_votes(bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_merge_guest_votes(bigint,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_create_customer_session(bigint,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_create_customer_session(bigint,text,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_finish_email_login(text,text,text,boolean,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_finish_email_login(text,text,text,boolean,text,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_finish_google_login(text,text,text,boolean,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_finish_google_login(text,text,text,boolean,text,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_customer_session(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_customer_session(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_logout_customer(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_logout_customer(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_update_customer_profile(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_update_customer_profile(text,text,text) TO "${appRole}";
