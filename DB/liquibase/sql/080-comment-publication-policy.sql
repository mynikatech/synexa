-- New comments/replies are published immediately unless the migration owner
-- explicitly re-enables pre-approval. Do not release old pending comments.
CREATE TABLE "${schemaName}".council_engagement_settings (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 require_comment_approval boolean NOT NULL
);
INSERT INTO "${schemaName}".council_engagement_settings(singleton,require_comment_approval) VALUES(true,false);
GRANT SELECT ON "${schemaName}".council_engagement_settings TO "${appRole}";
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "${schemaName}".council_engagement_settings FROM "${appRole}", PUBLIC;

CREATE FUNCTION "${schemaName}".fn_comment_approval_required()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT COALESCE((SELECT require_comment_approval FROM "${schemaName}".council_engagement_settings WHERE singleton),true);
$fn$;
-- Owner-only policy change; no public or application API can flip this setting.
CREATE FUNCTION "${schemaName}".fn_set_comment_approval_required(p_required boolean)
RETURNS void LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
UPDATE "${schemaName}".council_engagement_settings SET require_comment_approval=p_required WHERE singleton;
$fn$;

CREATE FUNCTION "${schemaName}".fn_post_thread_comment(p_session text,p_guest text,p_name text,p_slug text,p_body text,p_parent bigint)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint; result_status text;
BEGIN
 SELECT s.user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session) s;
 IF p_session IS NOT NULL AND uid IS NULL THEN RETURN NULL; END IF;
 IF uid IS NULL THEN
  IF p_guest IS NULL OR p_guest !~ '^[0-9a-f]{64}$' OR p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 80 THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('guest-comment:'||p_guest,0));
  IF (SELECT count(*) FROM "${schemaName}".council_comments WHERE guest_digest=p_guest AND created_at>now()-interval '1 hour')>=5 THEN RETURN NULL; END IF;
 ELSE
  PERFORM pg_advisory_xact_lock(hashtextextended('comment:'||uid::text,0));
  IF (SELECT count(*) FROM "${schemaName}".council_comments WHERE user_id=uid AND created_at>now()-interval '1 hour')>=10 THEN RETURN NULL; END IF;
 END IF;
 IF p_parent IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM "${schemaName}".council_comments m LEFT JOIN "${schemaName}".users u ON u.id=m.user_id
  WHERE m.council_slug=p_slug AND m.id=p_parent AND m.parent_comment_id IS NULL AND m.status='visible'
   AND (m.user_id IS NULL OR u.status='active')
 ) THEN RETURN NULL; END IF;
 INSERT INTO "${schemaName}".council_comments(council_slug,revision,user_id,guest_digest,guest_display_name,body,parent_comment_id,status)
 SELECT c.slug,c.revision,uid,CASE WHEN uid IS NULL THEN p_guest END,CASE WHEN uid IS NULL THEN btrim(p_name) END,p_body,p_parent,
 CASE WHEN "${schemaName}".fn_comment_approval_required() THEN 'pending' ELSE 'visible' END
 FROM "${schemaName}".public_councils c WHERE c.slug=p_slug AND c.unpublished_at IS NULL AND c.published_at<=now() RETURNING status INTO result_status;
 RETURN result_status;
END
$fn$;


-- Keep previously deployed callers compatible. The result indicates successful
-- submission, regardless of whether current policy makes it pending or visible.
CREATE OR REPLACE FUNCTION "${schemaName}".fn_submit_thread_comment(p_session text,p_guest text,p_name text,p_slug text,p_body text,p_parent bigint)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT "${schemaName}".fn_post_thread_comment(p_session,p_guest,p_name,p_slug,p_body,p_parent) IS NOT NULL;
$fn$;
CREATE OR REPLACE FUNCTION "${schemaName}".fn_submit_comment(p_session text,p_slug text,p_body text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT "${schemaName}".fn_post_thread_comment(p_session,NULL,NULL,p_slug,p_body,NULL) IS NOT NULL;
$fn$;

-- Post-publication moderation. Hidden roots hide their entire thread in the
-- existing public reader. Restoring a root does not restore hidden replies.
CREATE FUNCTION "${schemaName}".fn_list_comment_moderation(p_session text,p_before bigint)
RETURNS TABLE(id text,body text,context text,status text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT m.id::text,m.body,m.council_slug||' · '||
 COALESCE(p.display_name,m.guest_display_name,'Guest')||CASE WHEN m.user_id IS NULL THEN ' (guest)' ELSE '' END||
 CASE WHEN m.parent_comment_id IS NOT NULL THEN ' · Reply to: '||left(COALESCE(root.body,''),200) ELSE '' END,
 m.status
FROM "${schemaName}".council_comments m
LEFT JOIN "${schemaName}".user_profiles p ON p.user_id=m.user_id
LEFT JOIN "${schemaName}".council_comments root ON root.council_slug=m.council_slug AND root.id=m.parent_comment_id
WHERE m.status IN ('visible','hidden') AND "${schemaName}".fn_is_moderator(p_session)
 AND (p_before IS NULL OR m.id<p_before)
ORDER BY m.id DESC LIMIT 51;
$fn$;
CREATE FUNCTION "${schemaName}".fn_set_comment_visibility(p_session text,p_id bigint,p_visible boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 IF NOT "${schemaName}".fn_is_moderator(p_session) THEN RETURN false; END IF;
 SELECT s.user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session) s;
 UPDATE "${schemaName}".council_comments SET status=CASE WHEN p_visible THEN 'visible' ELSE 'hidden' END,
  moderated_by=uid,moderated_at=now(),updated_at=now()
 WHERE id=p_id AND status=CASE WHEN p_visible THEN 'hidden' ELSE 'visible' END;
 RETURN FOUND;
END
$fn$;

REVOKE ALL ON FUNCTION "${schemaName}".fn_comment_approval_required() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_comment_approval_required() TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_set_comment_approval_required(boolean) FROM PUBLIC,"${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_post_thread_comment(text,text,text,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_post_thread_comment(text,text,text,text,text,bigint) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_comment_moderation(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_comment_moderation(text,bigint) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_set_comment_visibility(text,bigint,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_set_comment_visibility(text,bigint,boolean) TO "${appRole}";
