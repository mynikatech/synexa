-- One author per submission; never create a fake registered customer.
ALTER TABLE "${schemaName}".council_comments
 ALTER COLUMN user_id DROP NOT NULL,
 ADD COLUMN guest_digest text,
 ADD COLUMN guest_display_name text,
 ADD COLUMN parent_comment_id bigint,
 ADD CONSTRAINT council_comments_author_check CHECK (
  (user_id IS NOT NULL AND guest_digest IS NULL AND guest_display_name IS NULL) OR
  (user_id IS NULL AND guest_digest IS NOT NULL AND guest_digest ~ '^[0-9a-f]{64}$' AND guest_display_name IS NOT NULL AND char_length(btrim(guest_display_name)) BETWEEN 1 AND 80)
 ),
 ADD CONSTRAINT council_comments_parent_fk FOREIGN KEY (council_slug,parent_comment_id) REFERENCES "${schemaName}".council_comments(council_slug,id),
 ADD CONSTRAINT council_comments_no_self_reply CHECK (parent_comment_id IS NULL OR parent_comment_id<>id);
CREATE INDEX council_comments_guest_rate_idx ON "${schemaName}".council_comments(guest_digest,created_at DESC) WHERE guest_digest IS NOT NULL;
CREATE INDEX council_comments_thread_idx ON "${schemaName}".council_comments(council_slug,parent_comment_id,id DESC) WHERE status='visible';

ALTER TABLE "${schemaName}".council_topic_suggestions
 ALTER COLUMN user_id DROP NOT NULL,
 ADD COLUMN guest_digest text,
 ADD CONSTRAINT council_topic_suggestions_author_check CHECK (
  (user_id IS NOT NULL AND guest_digest IS NULL) OR
  (user_id IS NULL AND guest_digest IS NOT NULL AND guest_digest ~ '^[0-9a-f]{64}$')
 );
CREATE INDEX council_topic_suggestions_guest_rate_idx ON "${schemaName}".council_topic_suggestions(guest_digest,created_at DESC) WHERE guest_digest IS NOT NULL;

-- Keep registered and browser votes in the same table with disjoint unique keys.
ALTER TABLE "${schemaName}".council_topic_votes
 DROP CONSTRAINT council_topic_votes_pkey,
 ALTER COLUMN user_id DROP NOT NULL,
 ADD COLUMN guest_digest text,
 ADD COLUMN vote_id bigint GENERATED ALWAYS AS IDENTITY,
 ADD CONSTRAINT council_topic_votes_pkey PRIMARY KEY(vote_id),
 ADD CONSTRAINT council_topic_votes_author_check CHECK (
  (user_id IS NOT NULL AND guest_digest IS NULL) OR
  (user_id IS NULL AND guest_digest IS NOT NULL AND guest_digest ~ '^[0-9a-f]{64}$')
 );
CREATE UNIQUE INDEX council_topic_votes_user_uidx ON "${schemaName}".council_topic_votes(topic_id,user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX council_topic_votes_guest_uidx ON "${schemaName}".council_topic_votes(topic_id,guest_digest) WHERE guest_digest IS NOT NULL;
CREATE INDEX council_topic_votes_guest_idx ON "${schemaName}".council_topic_votes(guest_digest) WHERE guest_digest IS NOT NULL;
GRANT USAGE, SELECT ON SEQUENCE "${schemaName}".council_topic_votes_vote_id_seq TO "${appRole}";

-- Same moderation queue for guest and verified-account submissions.
-- A reply is one level deep; it must target an approved root on the same council.
-- Keep historical comments available after republishing a council, unless
-- the council is unpublished. Its revision remains intact for provenance.
CREATE FUNCTION "${schemaName}".fn_submit_thread_comment(p_session text,p_guest text,p_name text,p_slug text,p_body text,p_parent bigint)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
DECLARE uid bigint;
BEGIN
 SELECT s.user_id::bigint INTO uid FROM "${schemaName}".fn_customer_session(p_session) s;
 IF p_session IS NOT NULL AND uid IS NULL THEN RETURN false; END IF;
 IF uid IS NULL THEN
  IF p_guest IS NULL OR p_guest !~ '^[0-9a-f]{64}$' OR p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 80 THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('guest-comment:'||p_guest,0));
  IF (SELECT count(*) FROM "${schemaName}".council_comments WHERE guest_digest=p_guest AND created_at>now()-interval '1 hour')>=5 THEN RETURN false; END IF;
 ELSE
  PERFORM pg_advisory_xact_lock(hashtextextended('comment:'||uid::text,0));
  IF (SELECT count(*) FROM "${schemaName}".council_comments WHERE user_id=uid AND created_at>now()-interval '1 hour')>=10 THEN RETURN false; END IF;
 END IF;
 IF p_parent IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM "${schemaName}".council_comments m LEFT JOIN "${schemaName}".users u ON u.id=m.user_id
  WHERE m.council_slug=p_slug AND m.id=p_parent AND m.parent_comment_id IS NULL AND m.status='visible'
   AND (m.user_id IS NULL OR u.status='active')
 ) THEN RETURN false; END IF;
 INSERT INTO "${schemaName}".council_comments(council_slug,revision,user_id,guest_digest,guest_display_name,body,parent_comment_id)
 SELECT c.slug,c.revision,uid,CASE WHEN uid IS NULL THEN p_guest END,CASE WHEN uid IS NULL THEN btrim(p_name) END,p_body,p_parent
 FROM "${schemaName}".public_councils c WHERE c.slug=p_slug AND c.unpublished_at IS NULL AND c.published_at<=now();
 RETURN FOUND;
END
$fn$;

-- Cursor paging: newest roots first; each thread is independently pageable.
-- Never expose browser digests, email addresses, pending or hidden messages.
CREATE FUNCTION "${schemaName}".fn_read_comment_thread(p_slug text,p_parent bigint,p_before bigint)
RETURNS TABLE(id text,display_name text,body text,created_at timestamptz,guest boolean,current_revision boolean,reply_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT m.id::text,COALESCE(p.display_name,m.guest_display_name,'Reader'),m.body,m.created_at,m.user_id IS NULL,m.revision=c.revision,
 CASE WHEN m.parent_comment_id IS NULL THEN (
  SELECT count(*) FROM "${schemaName}".council_comments r LEFT JOIN "${schemaName}".users ru ON ru.id=r.user_id
  WHERE r.council_slug=c.slug AND r.parent_comment_id=m.id AND r.status='visible' AND (r.user_id IS NULL OR ru.status='active')
 ) ELSE 0::bigint END
FROM "${schemaName}".public_councils c
JOIN "${schemaName}".council_comments m ON m.council_slug=c.slug AND m.status='visible'
LEFT JOIN "${schemaName}".user_profiles p ON p.user_id=m.user_id
LEFT JOIN "${schemaName}".users u ON u.id=m.user_id
WHERE c.slug=p_slug AND c.unpublished_at IS NULL AND c.published_at<=now()
 AND (m.user_id IS NULL OR u.status='active')
 AND m.parent_comment_id IS NOT DISTINCT FROM p_parent
 AND (p_before IS NULL OR m.id<p_before)
 AND (p_parent IS NULL OR EXISTS(
  SELECT 1 FROM "${schemaName}".council_comments root LEFT JOIN "${schemaName}".users ru ON ru.id=root.user_id
  WHERE root.id=p_parent AND root.council_slug=c.slug AND root.parent_comment_id IS NULL AND root.status='visible'
   AND (root.user_id IS NULL OR ru.status='active')
 ))
ORDER BY m.id DESC LIMIT 51;
$fn$;

CREATE FUNCTION "${schemaName}".fn_guest_suggest_topic(p_guest text,p_category text,p_question text,p_context text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_guest IS NULL OR p_guest !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('guest-suggest:'||p_guest,0));
 IF (SELECT count(*) FROM "${schemaName}".council_topic_suggestions WHERE guest_digest=p_guest AND created_at>now()-interval '1 day')>=3 THEN RETURN false; END IF;
 INSERT INTO "${schemaName}".council_topic_suggestions(guest_digest,category_code,question,context)
 SELECT p_guest,c.code,p_question,p_context FROM "${schemaName}".council_categories c WHERE c.code=p_category;
 RETURN FOUND;
END
$fn$;

CREATE FUNCTION "${schemaName}".fn_guest_vote_topic(p_guest text,p_id bigint,p_voted boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_guest IS NULL OR p_guest !~ '^[0-9a-f]{64}$' OR NOT EXISTS(
  SELECT 1 FROM "${schemaName}".council_topic_suggestions WHERE id=p_id AND status='approved'
 ) THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('guest-topic-vote:'||p_guest,0));
 IF p_voted THEN INSERT INTO "${schemaName}".council_topic_votes(topic_id,guest_digest) VALUES(p_id,p_guest) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM "${schemaName}".council_topic_votes WHERE topic_id=p_id AND guest_digest=p_guest; END IF;
 RETURN true;
END
$fn$;

CREATE FUNCTION "${schemaName}".fn_list_public_topics(p_session text,p_guest text)
RETURNS TABLE(id text,question text,category text,votes bigint,voted boolean,followed boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
WITH identity AS (SELECT (SELECT user_id::bigint FROM "${schemaName}".fn_customer_session(p_session)) AS uid)
SELECT t.id::text,t.question,c.label,count(v.vote_id),COALESCE(bool_or(
 (i.uid IS NOT NULL AND v.user_id=i.uid) OR (i.uid IS NULL AND v.guest_digest=p_guest)
),false),
 EXISTS(SELECT 1 FROM "${schemaName}".council_topic_follows f WHERE f.user_id=i.uid AND f.topic_id=t.id)
FROM "${schemaName}".council_topic_suggestions t JOIN "${schemaName}".council_categories c ON c.code=t.category_code
CROSS JOIN identity i LEFT JOIN "${schemaName}".council_topic_votes v ON v.topic_id=t.id
WHERE t.status='approved' GROUP BY t.id,c.label,i.uid ORDER BY count(v.vote_id) DESC,t.created_at DESC LIMIT 100;
$fn$;

-- Maintain backward-compatible function signatures; old clients count all votes.
CREATE OR REPLACE FUNCTION "${schemaName}".fn_list_topics(p_session text)
RETURNS TABLE(id text,question text,category text,votes bigint,voted boolean,followed boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT * FROM "${schemaName}".fn_list_public_topics(p_session,NULL);
$fn$;
CREATE OR REPLACE FUNCTION "${schemaName}".fn_list_comments(p_slug text)
RETURNS TABLE(id text,display_name text,body text,created_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT t.id,t.display_name,t.body,t.created_at FROM "${schemaName}".fn_read_comment_thread(p_slug,NULL,NULL) t;
$fn$;

-- Claim existing council and upcoming-topic votes at account sign-in.
-- Preserve any prior account choices; duplicate topic votes collapse to one.
-- Guest comments/suggestions retain their public guest attribution.
CREATE OR REPLACE FUNCTION "${schemaName}".fn_merge_guest_votes(p_user bigint,p_guest text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
BEGIN
 IF p_guest IS NULL THEN RETURN; END IF;
 INSERT INTO "${schemaName}".council_votes(council_slug,revision,ballot_type,user_id,option_key,created_at,updated_at)
 SELECT council_slug,revision,ballot_type,p_user,option_key,created_at,updated_at FROM "${schemaName}".council_votes WHERE voter_digest=p_guest
 ON CONFLICT(council_slug,revision,ballot_type,user_id) WHERE user_id IS NOT NULL DO NOTHING;
 DELETE FROM "${schemaName}".council_votes WHERE voter_digest=p_guest;
 PERFORM pg_advisory_xact_lock(hashtextextended('guest-topic-vote:'||p_guest,0));
 INSERT INTO "${schemaName}".council_topic_votes(topic_id,user_id,created_at)
 SELECT topic_id,p_user,created_at FROM "${schemaName}".council_topic_votes WHERE guest_digest=p_guest
 ON CONFLICT(topic_id,user_id) WHERE user_id IS NOT NULL DO NOTHING;
 DELETE FROM "${schemaName}".council_topic_votes WHERE guest_digest=p_guest;
END
$fn$;

-- Show moderators the public attribution and the parent context for replies.
CREATE OR REPLACE FUNCTION "${schemaName}".fn_moderation_queue(p_session text)
RETURNS TABLE(kind text,id text,body text,context text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $fn$
SELECT 'topic',t.id::text,t.question,t.context FROM "${schemaName}".council_topic_suggestions t
WHERE t.status='pending' AND "${schemaName}".fn_is_moderator(p_session)
UNION ALL
SELECT 'comment',m.id::text,m.body,m.council_slug||' · '||
 COALESCE(p.display_name,m.guest_display_name,'Guest')||CASE WHEN m.user_id IS NULL THEN ' (guest)' ELSE '' END||
 CASE WHEN m.parent_comment_id IS NOT NULL THEN ' · Reply to: '||left(COALESCE(root.body,''),200) ELSE '' END
FROM "${schemaName}".council_comments m
LEFT JOIN "${schemaName}".user_profiles p ON p.user_id=m.user_id
LEFT JOIN "${schemaName}".council_comments root ON root.council_slug=m.council_slug AND root.id=m.parent_comment_id
WHERE m.status='pending' AND "${schemaName}".fn_is_moderator(p_session)
LIMIT 200;
$fn$;

REVOKE ALL ON FUNCTION "${schemaName}".fn_submit_thread_comment(text,text,text,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_submit_thread_comment(text,text,text,text,text,bigint) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_read_comment_thread(text,bigint,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_read_comment_thread(text,bigint,bigint) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_guest_suggest_topic(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_guest_suggest_topic(text,text,text,text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_guest_vote_topic(text,bigint,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_guest_vote_topic(text,bigint,boolean) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_list_public_topics(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_list_public_topics(text,text) TO "${appRole}";
