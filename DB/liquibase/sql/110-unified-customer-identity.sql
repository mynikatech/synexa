-- Forward-only change: retain existing users, profiles, consents, roles,
-- sessions, engagement and subject bindings. Account and subject advisory
-- locks plus unique constraints continue to serialize competing logins.
CREATE OR REPLACE FUNCTION "${schemaName}".fn_customer_account(p_email text,p_name text,p_provider text,p_subject text,p_consent boolean)
RETURNS bigint LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint; account_status text; account_verified timestamptz;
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
 SELECT u.id,u.status,u.email_verified_at INTO uid,account_status,account_verified FROM "${schemaName}".users u WHERE lower(u.email)=p_email FOR UPDATE;
 IF uid IS NOT NULL AND account_status<>'active' THEN RETURN NULL; END IF;
 -- The server verifies Google signature, audience, issuer, expiry, nonce
 -- and email_verified before calling this function. Only exact Gmail
 -- addresses can automatically link to an already verified OTP account.
 -- Workspace/non-Gmail accounts need an explicit linking flow (addresses
 -- may be reassigned). Never overwrite or replace a prior Google subject.
 IF uid IS NOT NULL AND p_provider='google' THEN
   IF p_email NOT LIKE '%@gmail.com' OR account_verified IS NULL OR p_consent IS DISTINCT FROM true
    OR EXISTS(SELECT 1 FROM "${schemaName}".user_identities i WHERE i.provider='google' AND i.user_id=uid)
    OR NOT EXISTS(SELECT 1 FROM "${schemaName}".user_profiles p WHERE p.user_id=uid)
    OR NOT EXISTS(SELECT 1 FROM "${schemaName}".user_consents c WHERE c.user_id=uid AND c.consent_type='terms' AND c.policy_version='v1' AND c.granted)
    OR NOT EXISTS(SELECT 1 FROM "${schemaName}".user_consents c WHERE c.user_id=uid AND c.consent_type='privacy' AND c.policy_version='v1' AND c.granted)
    THEN RETURN NULL; END IF;
 END IF;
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
