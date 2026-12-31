-- Suggested topics are private until explicitly approved by a moderator.
CREATE TABLE "${schemaName}".council_topic_suggestions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id bigint NOT NULL REFERENCES "${schemaName}".users(id),
 category_code text NOT NULL REFERENCES "${schemaName}".council_categories(code),
 question text NOT NULL CHECK (char_length(btrim(question)) BETWEEN 10 AND 300),
 context text NOT NULL DEFAULT '' CHECK(char_length(context)<=2000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','completed')),
 council_slug text REFERENCES "${schemaName}".public_councils(slug),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX council_topic_suggestions_status_idx ON "${schemaName}".council_topic_suggestions(status,created_at DESC);
CREATE TABLE "${schemaName}".council_topic_votes (
 topic_id bigint NOT NULL REFERENCES "${schemaName}".council_topic_suggestions(id),
 user_id bigint NOT NULL REFERENCES "${schemaName}".users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(topic_id,user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON "${schemaName}".council_topic_suggestions,"${schemaName}".council_topic_votes TO "${appRole}";
GRANT USAGE, SELECT ON SEQUENCE "${schemaName}".council_topic_suggestions_id_seq TO "${appRole}";


-- Following is private and independent from an audience demand vote.
CREATE TABLE "${schemaName}".council_topic_follows (
 topic_id bigint NOT NULL REFERENCES "${schemaName}".council_topic_suggestions(id),
 user_id bigint NOT NULL REFERENCES "${schemaName}".users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(topic_id,user_id)
);
CREATE INDEX council_topic_follows_user_idx ON "${schemaName}".council_topic_follows(user_id,created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON "${schemaName}".council_topic_follows TO "${appRole}";

CREATE FUNCTION "${schemaName}".fn_get_account_polls(p_slug text,p_session text)
RETURNS TABLE(revision integer,ballot_type text,option_key text,label text,votes bigint,selected text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
WITH current_publication AS (
 SELECT slug,revision FROM "${schemaName}".public_councils WHERE slug=p_slug AND unpublished_at IS NULL AND published_at<=now()
), identity AS (SELECT user_id::bigint AS uid FROM "${schemaName}".fn_customer_session(p_session)),
 totals AS (
 SELECT v.ballot_type,v.option_key,count(*) AS votes FROM "${schemaName}".council_votes v JOIN current_publication cp ON cp.slug=v.council_slug AND cp.revision=v.revision GROUP BY v.ballot_type,v.option_key
 )
SELECT p.revision,o.ballot_type,o.option_key,o.label,CASE WHEN mine.option_key IS NOT NULL THEN COALESCE(t.votes,0) ELSE NULL END,mine.option_key
FROM current_publication p CROSS JOIN identity i
JOIN "${schemaName}".council_vote_options o ON o.council_slug=p.slug AND o.revision=p.revision
LEFT JOIN totals t ON t.ballot_type=o.ballot_type AND t.option_key=o.option_key
LEFT JOIN "${schemaName}".council_votes mine ON mine.council_slug=p.slug AND mine.revision=p.revision AND mine.ballot_type=o.ballot_type AND mine.user_id=i.uid
ORDER BY o.ballot_type,o.sort_order;
$fn$;
CREATE FUNCTION "${schemaName}".fn_cast_account_vote(p_slug text,p_revision integer,p_session text,p_type text,p_option text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
WITH cp AS (SELECT slug,revision FROM "${schemaName}".public_councils WHERE slug=p_slug AND revision=p_revision AND unpublished_at IS NULL AND published_at<=now() FOR SHARE),
 written AS (
 INSERT INTO "${schemaName}".council_votes(council_slug,revision,ballot_type,user_id,option_key)
 SELECT cp.slug,cp.revision,o.ballot_type,s.user_id::bigint,o.option_key
 FROM cp JOIN "${schemaName}".council_vote_options o ON o.council_slug=cp.slug AND o.revision=cp.revision AND o.ballot_type=p_type AND o.option_key=p_option
 CROSS JOIN "${schemaName}".fn_customer_session(p_session) s
 ON CONFLICT(council_slug,revision,ballot_type,user_id) WHERE user_id IS NOT NULL
 DO UPDATE SET option_key=EXCLUDED.option_key,updated_at=now() RETURNING vote_id
 ) SELECT EXISTS(SELECT 1 FROM written);
$fn$;

CREATE FUNCTION "${schemaName}".fn_list_bookmarks(p_session text)
RETURNS TABLE(slug text,title text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT c.slug,p.title FROM "${schemaName}".fn_customer_session(p_session) s
JOIN "${schemaName}".council_bookmarks b ON b.user_id=s.user_id::bigint
JOIN "${schemaName}".public_councils c ON c.slug=b.council_slug AND c.unpublished_at IS NULL AND c.published_at<=now()
JOIN "${schemaName}".council_publications p ON p.council_slug=c.slug AND p.revision=c.revision ORDER BY b.created_at DESC LIMIT 200;
$fn$;
CREATE FUNCTION "${schemaName}".fn_set_bookmark(p_session text,p_slug text,p_saved boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT s.user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session) s;
 IF uid IS NULL THEN RETURN false; END IF;
 IF p_saved THEN
  IF NOT EXISTS(SELECT 1 FROM "${schemaName}".public_councils WHERE slug=p_slug AND unpublished_at IS NULL AND published_at<=now()) THEN RETURN false; END IF;
  INSERT INTO "${schemaName}".council_bookmarks(user_id,council_slug) VALUES(uid,p_slug) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM "${schemaName}".council_bookmarks WHERE user_id=uid AND council_slug=p_slug; END IF;
 RETURN true;
END
$fn$;
CREATE FUNCTION "${schemaName}".fn_suggest_topic(p_session text,p_category text,p_question text,p_context text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT s.user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session) s;
 IF uid IS NULL THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('suggest:'||uid::text,0));
 IF (SELECT count(*) FROM "${schemaName}".council_topic_suggestions WHERE user_id=uid AND created_at>now()-interval '1 day')>=5 THEN RETURN false; END IF;
 INSERT INTO "${schemaName}".council_topic_suggestions(user_id,category_code,question,context)
 SELECT uid,c.code,p_question,p_context FROM "${schemaName}".council_categories c WHERE c.code=p_category;
 RETURN FOUND;
END
$fn$;
CREATE FUNCTION "${schemaName}".fn_list_topics(p_session text)
RETURNS TABLE(id text,question text,category text,votes bigint,voted boolean,followed boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT t.id::text,t.question,c.label,count(v.user_id),COALESCE(bool_or(v.user_id=(SELECT user_id::bigint FROM "${schemaName}".fn_customer_session(p_session))),false),
 EXISTS(SELECT 1 FROM "${schemaName}".council_topic_follows f JOIN "${schemaName}".fn_customer_session(p_session) s ON f.user_id=s.user_id::bigint WHERE f.topic_id=t.id)
FROM "${schemaName}".council_topic_suggestions t JOIN "${schemaName}".council_categories c ON c.code=t.category_code
LEFT JOIN "${schemaName}".council_topic_votes v ON v.topic_id=t.id
WHERE t.status='approved' GROUP BY t.id,c.label ORDER BY count(v.user_id) DESC,t.created_at DESC LIMIT 100;
$fn$;
CREATE FUNCTION "${schemaName}".fn_vote_topic(p_session text,p_id bigint,p_voted boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT s.user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session) s;
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM "${schemaName}".council_topic_suggestions WHERE id=p_id AND status='approved') THEN RETURN false; END IF;
 IF p_voted THEN INSERT INTO "${schemaName}".council_topic_votes(topic_id,user_id) VALUES(p_id,uid) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM "${schemaName}".council_topic_votes WHERE topic_id=p_id AND user_id=uid; END IF;
 RETURN true;
END
$fn$;

CREATE FUNCTION "${schemaName}".fn_set_topic_follow(p_session text,p_id bigint,p_followed boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT s.user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session) s;
 IF uid IS NULL THEN RETURN false; END IF;
 IF p_followed THEN
  IF NOT EXISTS(SELECT 1 FROM "${schemaName}".council_topic_suggestions WHERE id=p_id AND status='approved') THEN RETURN false; END IF;
  INSERT INTO "${schemaName}".council_topic_follows(topic_id,user_id) VALUES(p_id,uid) ON CONFLICT DO NOTHING;
 ELSE
  DELETE FROM "${schemaName}".council_topic_follows WHERE topic_id=p_id AND user_id=uid;
 END IF;
 RETURN true;
END
$fn$;
CREATE FUNCTION "${schemaName}".fn_list_followed_topics(p_session text)
RETURNS TABLE(id text,question text,category text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT t.id::text,t.question,c.label FROM "${schemaName}".fn_customer_session(p_session) s
JOIN "${schemaName}".council_topic_follows f ON f.user_id=s.user_id::bigint
JOIN "${schemaName}".council_topic_suggestions t ON t.id=f.topic_id AND t.status='approved'
JOIN "${schemaName}".council_categories c ON c.code=t.category_code
ORDER BY f.created_at DESC,t.id LIMIT 200;
$fn$;
-- A user sees only their own current choices, preserving the voted revision.
-- Old revisions of still-public councils are labelled as previous versions.
CREATE FUNCTION "${schemaName}".fn_list_customer_votes(p_session text)
RETURNS TABLE(slug text,title text,revision integer,ballot_type text,choice text,current_revision boolean,updated_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT v.council_slug,p.title,v.revision,v.ballot_type,o.label,v.revision=c.revision,v.updated_at
FROM "${schemaName}".fn_customer_session(p_session) s
JOIN "${schemaName}".council_votes v ON v.user_id=s.user_id::bigint
JOIN "${schemaName}".public_councils c ON c.slug=v.council_slug AND c.unpublished_at IS NULL AND c.published_at<=now()
JOIN "${schemaName}".council_publications p ON p.council_slug=v.council_slug AND p.revision=v.revision
JOIN "${schemaName}".council_vote_options o ON o.council_slug=v.council_slug AND o.revision=v.revision AND o.ballot_type=v.ballot_type AND o.option_key=v.option_key
ORDER BY v.updated_at DESC,v.vote_id DESC LIMIT 200;
$fn$;
REVOKE ALL ON FUNCTION "${schemaName}".fn_set_topic_follow(text,bigint,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_set_topic_follow(text,bigint,boolean) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_followed_topics(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_followed_topics(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_customer_votes(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_customer_votes(text) TO "${appRole}";

CREATE FUNCTION "${schemaName}".fn_list_comments(p_slug text)
RETURNS TABLE(id text,display_name text,body text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT m.id::text,p.display_name,m.body,m.created_at FROM "${schemaName}".public_councils c
JOIN "${schemaName}".council_comments m ON m.council_slug=c.slug AND m.revision=c.revision AND m.status='visible'
JOIN "${schemaName}".user_profiles p ON p.user_id=m.user_id JOIN "${schemaName}".users u ON u.id=m.user_id AND u.status='active'
WHERE c.slug=p_slug AND c.unpublished_at IS NULL AND c.published_at<=now() ORDER BY m.created_at DESC LIMIT 100;
$fn$;
CREATE FUNCTION "${schemaName}".fn_submit_comment(p_session text,p_slug text,p_body text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT s.user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session) s;
 IF uid IS NULL THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('comment:'||uid::text,0));
 IF (SELECT count(*) FROM "${schemaName}".council_comments WHERE user_id=uid AND created_at>now()-interval '1 hour')>=10 THEN RETURN false; END IF;
 INSERT INTO "${schemaName}".council_comments(council_slug,revision,user_id,body)
 SELECT c.slug,c.revision,uid,p_body FROM "${schemaName}".public_councils c WHERE c.slug=p_slug AND c.unpublished_at IS NULL AND c.published_at<=now();
 RETURN FOUND;
END
$fn$;
REVOKE ALL ON FUNCTION "${schemaName}".fn_get_account_polls(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_get_account_polls(text,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_cast_account_vote(text,integer,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_cast_account_vote(text,integer,text,text,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_bookmarks(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_bookmarks(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_set_bookmark(text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_set_bookmark(text,text,boolean) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_suggest_topic(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_suggest_topic(text,text,text,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_topics(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_topics(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_vote_topic(text,bigint,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_vote_topic(text,bigint,boolean) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_comments(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_comments(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_submit_comment(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_submit_comment(text,text,text) TO "${appRole}";

-- Moderation is authorised by the database, not by client-supplied flags.
CREATE FUNCTION "${schemaName}".fn_is_moderator(p_session text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT EXISTS(SELECT 1 FROM "${schemaName}".fn_customer_session(p_session) s
 JOIN "${schemaName}".user_roles r ON r.user_id=s.user_id::bigint WHERE r.role_code IN ('moderator','admin'));
$fn$;
CREATE FUNCTION "${schemaName}".fn_moderation_queue(p_session text)
RETURNS TABLE(kind text,id text,body text,context text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT 'topic',t.id::text,t.question,t.context FROM "${schemaName}".council_topic_suggestions t WHERE t.status='pending' AND "${schemaName}".fn_is_moderator(p_session)
UNION ALL
SELECT 'comment',m.id::text,m.body,m.council_slug FROM "${schemaName}".council_comments m WHERE m.status='pending' AND "${schemaName}".fn_is_moderator(p_session)
LIMIT 200;
$fn$;
CREATE FUNCTION "${schemaName}".fn_moderate_item(p_session text,p_kind text,p_id bigint,p_approve boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 IF NOT "${schemaName}".fn_is_moderator(p_session) THEN RETURN false; END IF;
 SELECT s.user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session) s;
 IF p_kind='topic' THEN
  UPDATE "${schemaName}".council_topic_suggestions SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END WHERE id=p_id AND status='pending';
 ELSIF p_kind='comment' THEN
  UPDATE "${schemaName}".council_comments SET status=CASE WHEN p_approve THEN 'visible' ELSE 'hidden' END,moderated_by=uid,moderated_at=now() WHERE id=p_id AND status='pending';
 ELSE RETURN false; END IF;
 RETURN FOUND;
END
$fn$;
-- Explicit owner-only operational bootstrap, not granted to app or PUBLIC.
CREATE FUNCTION "${schemaName}".fn_grant_customer_moderator(p_email text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT id INTO uid FROM "${schemaName}".users WHERE email=lower(btrim(p_email)) AND email_verified_at IS NOT NULL AND status='active';
 IF uid IS NULL THEN RETURN false; END IF;
 INSERT INTO "${schemaName}".user_roles(user_id,role_code) VALUES(uid,'moderator') ON CONFLICT DO NOTHING;
 RETURN true;
END
$fn$;
REVOKE ALL ON FUNCTION "${schemaName}".fn_grant_customer_moderator(text) FROM PUBLIC,"${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_is_moderator(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_is_moderator(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_moderation_queue(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_moderation_queue(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_moderate_item(text,text,bigint,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_moderate_item(text,text,bigint,boolean) TO "${appRole}";
