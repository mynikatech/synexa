-- Private notification, report and account-request records: app access is
-- through session-scoped functions only. Existing migrations remain immutable.
CREATE TABLE "${schemaName}".customer_preferences (
 user_id bigint PRIMARY KEY REFERENCES "${schemaName}".users(id),
 reply_notifications boolean NOT NULL DEFAULT true,
 topic_notifications boolean NOT NULL DEFAULT true
);
CREATE TABLE "${schemaName}".customer_notifications (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id bigint NOT NULL REFERENCES "${schemaName}".users(id),
 kind text NOT NULL CHECK(kind IN ('reply','topic_approved','topic_rejected','topic_completed')),
 source_id bigint NOT NULL,
 council_slug text REFERENCES "${schemaName}".public_councils(slug),
 created_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz,
 UNIQUE(user_id,kind,source_id)
);
CREATE INDEX customer_notifications_inbox_idx ON "${schemaName}".customer_notifications(user_id,id DESC);
CREATE TABLE "${schemaName}".account_deletion_requests (
 user_id bigint PRIMARY KEY REFERENCES "${schemaName}".users(id),
 requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE "${schemaName}".comment_reports (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 comment_id bigint NOT NULL REFERENCES "${schemaName}".council_comments(id),
 reporter_user bigint REFERENCES "${schemaName}".users(id),
 reporter_guest text,
 reason text NOT NULL CHECK(reason IN ('spam','abuse','misinformation','other')),
 created_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz,
 resolved_by bigint REFERENCES "${schemaName}".users(id),
 decision text CHECK(decision IN ('dismiss','hide')),
 CHECK((reporter_user IS NULL) <> (reporter_guest IS NULL))
);
CREATE UNIQUE INDEX comment_reports_account_unique ON "${schemaName}".comment_reports(comment_id,reporter_user) WHERE reporter_user IS NOT NULL AND resolved_at IS NULL;
CREATE UNIQUE INDEX comment_reports_guest_unique ON "${schemaName}".comment_reports(comment_id,reporter_guest) WHERE reporter_guest IS NOT NULL AND resolved_at IS NULL;
CREATE INDEX comment_reports_open_idx ON "${schemaName}".comment_reports(id) WHERE resolved_at IS NULL;
CREATE TABLE "${schemaName}".moderation_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor bigint NOT NULL REFERENCES "${schemaName}".users(id),
 kind text NOT NULL,
 target_id bigint NOT NULL,
 action text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON "${schemaName}".customer_preferences,"${schemaName}".customer_notifications,"${schemaName}".account_deletion_requests,"${schemaName}".comment_reports,"${schemaName}".moderation_audit FROM PUBLIC,"${appRole}";

CREATE FUNCTION "${schemaName}".fn_account_settings(p_session text)
RETURNS TABLE(reply_notifications boolean,topic_notifications boolean,deletion_requested boolean,active_sessions bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
SELECT COALESCE(p.reply_notifications,true),COALESCE(p.topic_notifications,true),d.user_id IS NOT NULL,
 (SELECT count(*) FROM "${schemaName}".user_sessions us WHERE us.user_id=s.user_id::bigint AND us.revoked_at IS NULL AND us.expires_at>now())
FROM "${schemaName}".fn_customer_session(p_session) s
LEFT JOIN "${schemaName}".customer_preferences p ON p.user_id=s.user_id::bigint
LEFT JOIN "${schemaName}".account_deletion_requests d ON d.user_id=s.user_id::bigint;
$fn$;
CREATE FUNCTION "${schemaName}".fn_save_notification_preferences(p_session text,p_reply boolean,p_topic boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session);
 IF uid IS NULL OR p_reply IS NULL OR p_topic IS NULL THEN RETURN false; END IF;
 INSERT INTO "${schemaName}".customer_preferences VALUES(uid,p_reply,p_topic)
 ON CONFLICT(user_id) DO UPDATE SET reply_notifications=EXCLUDED.reply_notifications,topic_notifications=EXCLUDED.topic_notifications;
 RETURN true;
END $fn$;
CREATE FUNCTION "${schemaName}".fn_revoke_other_sessions(p_session text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session);
 IF uid IS NULL THEN RETURN false; END IF;
 UPDATE "${schemaName}".user_sessions SET revoked_at=now() WHERE user_id=uid AND token_digest<>p_session AND revoked_at IS NULL;
 RETURN true;
END $fn$;
-- This creates/cancels a privacy request, not an immediate destructive action.
-- Only the migration owner handles verified deletion requests outside the app.
CREATE FUNCTION "${schemaName}".fn_request_account_deletion(p_session text,p_requested boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session);
 IF uid IS NULL OR p_requested IS NULL THEN RETURN false; END IF;
 IF p_requested THEN
  INSERT INTO "${schemaName}".account_deletion_requests(user_id) VALUES(uid) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM "${schemaName}".account_deletion_requests WHERE user_id=uid; END IF;
 RETURN true;
END $fn$;
CREATE FUNCTION "${schemaName}".fn_notify_reply()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF NEW.status='visible' AND NEW.parent_comment_id IS NOT NULL THEN
  INSERT INTO "${schemaName}".customer_notifications(user_id,kind,source_id,council_slug)
  SELECT root.user_id,'reply',NEW.id,NEW.council_slug
  FROM "${schemaName}".council_comments root
  JOIN "${schemaName}".users u ON u.id=root.user_id AND u.status='active'
  LEFT JOIN "${schemaName}".customer_preferences p ON p.user_id=root.user_id
  WHERE root.id=NEW.parent_comment_id AND root.council_slug=NEW.council_slug AND root.status='visible'
   AND root.user_id IS DISTINCT FROM NEW.user_id AND COALESCE(p.reply_notifications,true)
  ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER notify_reply AFTER INSERT OR UPDATE OF status ON "${schemaName}".council_comments
 FOR EACH ROW EXECUTE FUNCTION "${schemaName}".fn_notify_reply();
CREATE FUNCTION "${schemaName}".fn_notify_topic()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
BEGIN
 IF NEW.status<>OLD.status AND NEW.status IN ('approved','rejected','completed') THEN
  INSERT INTO "${schemaName}".customer_notifications(user_id,kind,source_id,council_slug)
  SELECT u.id,'topic_'||NEW.status,NEW.id,CASE WHEN NEW.status='completed' THEN NEW.council_slug END
  FROM "${schemaName}".users u LEFT JOIN "${schemaName}".customer_preferences p ON p.user_id=u.id
  WHERE u.status='active' AND COALESCE(p.topic_notifications,true) AND
   (u.id=NEW.user_id OR (NEW.status='completed' AND EXISTS(
    SELECT 1 FROM "${schemaName}".council_topic_follows f WHERE f.topic_id=NEW.id AND f.user_id=u.id)))
  ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER notify_topic AFTER UPDATE OF status ON "${schemaName}".council_topic_suggestions
 FOR EACH ROW EXECUTE FUNCTION "${schemaName}".fn_notify_topic();
CREATE FUNCTION "${schemaName}".fn_list_notifications(p_session text,p_before bigint)
RETURNS TABLE(id text,kind text,council_slug text,created_at timestamptz,read boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
SELECT n.id::text,n.kind,CASE WHEN c.slug IS NOT NULL AND c.unpublished_at IS NULL AND c.published_at<=now() THEN n.council_slug END,n.created_at,n.read_at IS NOT NULL
FROM "${schemaName}".customer_notifications n
JOIN "${schemaName}".fn_customer_session(p_session) s ON n.user_id=s.user_id::bigint
LEFT JOIN "${schemaName}".public_councils c ON c.slug=n.council_slug
WHERE (p_before IS NULL OR n.id<p_before)
 AND (n.kind<>'reply' OR (c.unpublished_at IS NULL AND c.published_at<=now() AND EXISTS(
  SELECT 1 FROM "${schemaName}".council_comments r JOIN "${schemaName}".council_comments root ON root.id=r.parent_comment_id
  LEFT JOIN "${schemaName}".users u ON u.id=r.user_id
  WHERE r.id=n.source_id AND r.status='visible' AND root.status='visible' AND (r.user_id IS NULL OR u.status='active'))))
ORDER BY n.id DESC LIMIT 51;
$fn$;
CREATE FUNCTION "${schemaName}".fn_read_notifications(p_session text,p_id bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session);
 IF uid IS NULL THEN RETURN false; END IF;
 UPDATE "${schemaName}".customer_notifications SET read_at=COALESCE(read_at,now()) WHERE user_id=uid AND (p_id IS NULL OR id=p_id);
 RETURN true;
END $fn$;
CREATE FUNCTION "${schemaName}".fn_report_comment(p_session text,p_guest text,p_id bigint,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session);
 IF p_session IS NOT NULL AND uid IS NULL THEN RETURN false; END IF;
 IF uid IS NULL AND (p_guest IS NULL OR p_guest !~ '^[0-9a-f]{64}$') THEN RETURN false; END IF;
 IF p_reason IS NULL OR p_reason NOT IN ('spam','abuse','misinformation','other') THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('report:'||COALESCE(uid::text,p_guest),0));
 IF (SELECT count(*) FROM "${schemaName}".comment_reports r WHERE (r.reporter_user=uid OR (uid IS NULL AND r.reporter_guest=p_guest)) AND r.created_at>now()-interval '1 day')>=10 THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM "${schemaName}".council_comments m JOIN "${schemaName}".public_councils c ON c.slug=m.council_slug
  LEFT JOIN "${schemaName}".council_comments root ON root.id=m.parent_comment_id
  LEFT JOIN "${schemaName}".users u ON u.id=m.user_id LEFT JOIN "${schemaName}".users ru ON ru.id=root.user_id
  WHERE m.id=p_id AND m.status='visible' AND c.unpublished_at IS NULL AND c.published_at<=now()
   AND (m.user_id IS NULL OR u.status='active') AND (m.parent_comment_id IS NULL OR (root.status='visible' AND (root.user_id IS NULL OR ru.status='active')))) THEN RETURN false; END IF;
 INSERT INTO "${schemaName}".comment_reports(comment_id,reporter_user,reporter_guest,reason)
 VALUES(p_id,uid,CASE WHEN uid IS NULL THEN p_guest END,p_reason) ON CONFLICT DO NOTHING;
 RETURN true;
END $fn$;
CREATE FUNCTION "${schemaName}".fn_list_reports(p_session text)
RETURNS TABLE(id text,comment_id text,body text,council_slug text,reason text,status text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
SELECT r.id::text,m.id::text,m.body,m.council_slug,r.reason,m.status,r.created_at
FROM "${schemaName}".comment_reports r JOIN "${schemaName}".council_comments m ON m.id=r.comment_id
WHERE r.resolved_at IS NULL AND "${schemaName}".fn_is_moderator(p_session)
ORDER BY r.id LIMIT 100;
$fn$;
CREATE FUNCTION "${schemaName}".fn_resolve_report(p_session text,p_id bigint,p_decision text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint; cid bigint;
BEGIN
 IF NOT "${schemaName}".fn_is_moderator(p_session) OR p_decision IS NULL OR p_decision NOT IN ('dismiss','hide') THEN RETURN false; END IF;
 SELECT user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session);
 UPDATE "${schemaName}".comment_reports SET resolved_at=now(),resolved_by=uid,decision=p_decision WHERE id=p_id AND resolved_at IS NULL RETURNING comment_id INTO cid;
 IF cid IS NULL THEN RETURN false; END IF;
 IF p_decision='hide' THEN
  PERFORM "${schemaName}".fn_set_comment_visibility(p_session,cid,false);
 END IF;
 INSERT INTO "${schemaName}".moderation_audit(actor,kind,target_id,action) VALUES(uid,'report',p_id,p_decision);
 RETURN true;
END $fn$;
-- Keep existing moderation routes compatible while recording actor and outcome.
CREATE OR REPLACE FUNCTION "${schemaName}".fn_moderate_item(p_session text,p_kind text,p_id bigint,p_approve boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint; changed boolean;
BEGIN
 IF NOT "${schemaName}".fn_is_moderator(p_session) OR p_approve IS NULL THEN RETURN false; END IF;
 SELECT user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session);
 IF p_kind='topic' THEN
  UPDATE "${schemaName}".council_topic_suggestions SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END WHERE id=p_id AND status='pending';
 ELSIF p_kind='comment' THEN
  UPDATE "${schemaName}".council_comments SET status=CASE WHEN p_approve THEN 'visible' ELSE 'hidden' END,moderated_by=uid,moderated_at=now() WHERE id=p_id AND status='pending';
 ELSE RETURN false; END IF;
 changed:=FOUND;
 IF changed THEN INSERT INTO "${schemaName}".moderation_audit(actor,kind,target_id,action) VALUES(uid,p_kind,p_id,CASE WHEN p_approve THEN 'approve' ELSE 'reject' END); END IF;
 RETURN changed;
END $fn$;
CREATE OR REPLACE FUNCTION "${schemaName}".fn_set_comment_visibility(p_session text,p_id bigint,p_visible boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint; changed boolean;
BEGIN
 IF NOT "${schemaName}".fn_is_moderator(p_session) OR p_visible IS NULL THEN RETURN false; END IF;
 SELECT user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session);
 UPDATE "${schemaName}".council_comments SET status=CASE WHEN p_visible THEN 'visible' ELSE 'hidden' END,moderated_by=uid,moderated_at=now(),updated_at=now()
 WHERE id=p_id AND status=CASE WHEN p_visible THEN 'hidden' ELSE 'visible' END;
 changed:=FOUND;
 IF changed THEN INSERT INTO "${schemaName}".moderation_audit(actor,kind,target_id,action) VALUES(uid,'comment',p_id,CASE WHEN p_visible THEN 'restore' ELSE 'hide' END); END IF;
 RETURN changed;
END $fn$;
CREATE FUNCTION "${schemaName}".fn_list_moderation_audit(p_session text)
RETURNS TABLE(id text,kind text,target_id text,action text,actor_name text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
SELECT a.id::text,a.kind,a.target_id::text,a.action,COALESCE(p.display_name,'Moderator'),a.created_at
FROM "${schemaName}".moderation_audit a LEFT JOIN "${schemaName}".user_profiles p ON p.user_id=a.actor
WHERE "${schemaName}".fn_is_moderator(p_session) ORDER BY a.id DESC LIMIT 100;
$fn$;
REVOKE ALL ON FUNCTION "${schemaName}".fn_notify_reply(),"${schemaName}".fn_notify_topic() FROM PUBLIC,"${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_account_settings(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_account_settings(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_save_notification_preferences(text,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_save_notification_preferences(text,boolean,boolean) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_revoke_other_sessions(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_revoke_other_sessions(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_request_account_deletion(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_request_account_deletion(text,boolean) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_notifications(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_notifications(text,bigint) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_read_notifications(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_read_notifications(text,bigint) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_report_comment(text,text,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_report_comment(text,text,bigint,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_reports(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_reports(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_resolve_report(text,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_resolve_report(text,bigint,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_moderation_audit(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_moderation_audit(text) TO "${appRole}";
-- Link an approved suggestion to an already-published council. No moderation
-- action can publish a draft or expose a private council.
CREATE FUNCTION "${schemaName}".fn_list_approved_topics(p_session text)
RETURNS TABLE(id text,question text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
SELECT t.id::text,t.question FROM "${schemaName}".council_topic_suggestions t
WHERE t.status='approved' AND "${schemaName}".fn_is_moderator(p_session) ORDER BY t.id LIMIT 100;
$fn$;
CREATE FUNCTION "${schemaName}".fn_complete_topic(p_session text,p_id bigint,p_slug text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 IF NOT "${schemaName}".fn_is_moderator(p_session) THEN RETURN false; END IF;
 SELECT user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session);
 UPDATE "${schemaName}".council_topic_suggestions SET status='completed',council_slug=p_slug
 WHERE id=p_id AND status='approved' AND EXISTS(SELECT 1 FROM "${schemaName}".public_councils c WHERE c.slug=p_slug AND c.unpublished_at IS NULL AND c.published_at<=now());
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO "${schemaName}".moderation_audit(actor,kind,target_id,action) VALUES(uid,'topic',p_id,'complete');
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_approved_topics(text),"${schemaName}".fn_complete_topic(text,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_approved_topics(text),"${schemaName}".fn_complete_topic(text,bigint,text) TO "${appRole}";
