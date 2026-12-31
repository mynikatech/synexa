-- Application SQL entry points. Explicit schema qualification; no triggers,
-- no dynamic SQL, and no elevation to migration privileges. The existing
-- application DML policy remains intact. Default PUBLIC EXECUTE is revoked.

CREATE FUNCTION "${schemaName}".fn_health()
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
SELECT true;
$function$;

CREATE FUNCTION "${schemaName}".fn_council_documents(p_slug text, p_include_promotional boolean)
RETURNS TABLE(document jsonb)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
SELECT jsonb_strip_nulls(jsonb_build_object(
    'slug', c.slug, 'title', p.title, 'question', p.question,
    'category', cat.label, 'language', p.language,
    'publishedAt', to_char(c.published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'participantCount', p.participant_count, 'roundCount', p.round_count,
    'summary', p.summary, 'assessment', p.assessment, 'caveats', p.caveats,
    'artwork', p.artwork, 'featured', p.featured,
    'coverUrl', (SELECT m.url FROM "${schemaName}".council_media m WHERE m.council_slug=c.slug AND m.revision=c.revision AND m.media_type='cover'),
    'positions', COALESCE((SELECT jsonb_agg(jsonb_build_object('alias',a.alias,'perspective',a.perspective) ORDER BY a.ordinal)
      FROM "${schemaName}".council_participants a WHERE a.council_slug=c.slug AND a.revision=c.revision),'[]'::jsonb),
    'media', COALESCE((SELECT jsonb_object_agg(m.media_type,m.url) FROM "${schemaName}".council_media m
      WHERE m.council_slug=c.slug AND m.revision=c.revision AND (m.media_type='debate' OR (p_include_promotional AND m.media_type<>'cover'))),'{}'::jsonb)
  )) AS document
  FROM "${schemaName}".public_councils c
  JOIN "${schemaName}".council_publications p ON p.council_slug=c.slug AND p.revision=c.revision
  JOIN "${schemaName}".council_categories cat ON cat.code=p.category_code
  WHERE c.unpublished_at IS NULL AND c.published_at<=now()
  AND (p_slug IS NULL OR c.slug=p_slug)
  ORDER BY c.published_at DESC,c.slug LIMIT 1000;
$function$;

CREATE FUNCTION "${schemaName}".fn_get_public_councils()
RETURNS TABLE(document jsonb)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
SELECT d.document FROM "${schemaName}".fn_council_documents(NULL,false) d;
$function$;

CREATE FUNCTION "${schemaName}".fn_get_public_council(p_slug text)
RETURNS TABLE(document jsonb)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
SELECT d.document FROM "${schemaName}".fn_council_documents(p_slug,false) d;
$function$;

CREATE FUNCTION "${schemaName}".fn_get_admin_publication(p_slug text)
RETURNS TABLE(document jsonb)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
SELECT d.document FROM "${schemaName}".fn_council_documents(p_slug,true) d;
$function$;

CREATE FUNCTION "${schemaName}".fn_publish_council(p_document jsonb)
RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
WITH input AS (SELECT p_document AS doc),
  root AS (
    INSERT INTO "${schemaName}".public_councils (slug,published_at)
    SELECT doc->>'slug',(doc->>'publishedAt')::timestamptz FROM input
    ON CONFLICT(slug) DO UPDATE SET published_at=EXCLUDED.published_at,
      unpublished_at=NULL, revision=public_councils.revision+1, updated_at=now()
    RETURNING slug,revision
  ), publication AS (
    INSERT INTO "${schemaName}".council_publications
      (council_slug,revision,title,question,category_code,language,participant_count,round_count,summary,assessment,caveats,artwork,featured)
    SELECT root.slug,root.revision,doc->>'title',doc->>'question',cat.code,doc->>'language',
      (doc->>'participantCount')::int,(doc->>'roundCount')::int,doc->>'summary',doc->>'assessment',doc->>'caveats',doc->>'artwork',(doc->>'featured')::boolean
    FROM root CROSS JOIN input JOIN "${schemaName}".council_categories cat ON cat.label=doc->>'category'
    RETURNING council_slug,revision
  ), participants AS (
    INSERT INTO "${schemaName}".council_participants (council_slug,revision,ordinal,alias,perspective)
    SELECT p.council_slug,p.revision,a.ordinality::int,a.value->>'alias',a.value->>'perspective'
    FROM publication p CROSS JOIN input CROSS JOIN LATERAL jsonb_array_elements(doc->'positions') WITH ORDINALITY a(value,ordinality)
    RETURNING council_slug,revision,ordinal,alias
  ), media AS (
    INSERT INTO "${schemaName}".council_media(council_slug,revision,media_type,url)
    SELECT p.council_slug,p.revision,m.key,m.value
    FROM publication p CROSS JOIN input CROSS JOIN LATERAL
      jsonb_each_text(jsonb_strip_nulls((doc->'media') || jsonb_build_object('cover',doc->>'coverUrl'))) m
    RETURNING council_slug
  ), ballot_options AS (
    INSERT INTO "${schemaName}".council_vote_options(council_slug,revision,ballot_type,option_key,label,sort_order)
    SELECT p.council_slug,p.revision,'assessment',v.key,v.label,v.ordinal
    FROM publication p CROSS JOIN (VALUES ('agree','Agree',1),('disagree','Disagree',2),('unsure','Not sure',3)) v(key,label,ordinal)
    UNION ALL
    SELECT a.council_slug,a.revision,'participant','participant-'||a.ordinal,a.alias,a.ordinal
    FROM participants a WHERE (SELECT count(*) FROM participants)>=2
    RETURNING council_slug
  )
  SELECT count(*)=1 FROM publication;
$function$;

CREATE FUNCTION "${schemaName}".fn_unpublish_council(p_slug text)
RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
WITH changed AS (UPDATE "${schemaName}".public_councils SET unpublished_at=now(),updated_at=now() WHERE slug=p_slug AND unpublished_at IS NULL RETURNING slug) SELECT EXISTS(SELECT 1 FROM changed);
$function$;

CREATE FUNCTION "${schemaName}".fn_get_council_polls(p_slug text, p_voter_digest text)
RETURNS TABLE(revision integer, ballot_type text, option_key text, label text, votes bigint, selected text)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
WITH current_publication AS (
  SELECT slug,revision FROM "${schemaName}".public_councils WHERE slug=p_slug AND unpublished_at IS NULL AND published_at<=now()
 ), totals AS (
  SELECT v.ballot_type,v.option_key,count(*) AS votes FROM "${schemaName}".council_votes v
  JOIN current_publication cp ON cp.slug=v.council_slug AND cp.revision=v.revision GROUP BY v.ballot_type,v.option_key
 )
 SELECT p.revision,o.ballot_type,o.option_key,o.label,CASE WHEN EXISTS (SELECT 1 FROM "${schemaName}".council_votes g WHERE g.council_slug=p.slug AND g.revision=p.revision AND g.ballot_type=o.ballot_type AND g.voter_digest=p_voter_digest) THEN COALESCE(t.votes,0) ELSE NULL END AS votes,
   (SELECT v.option_key FROM "${schemaName}".council_votes v WHERE v.council_slug=p.slug AND v.revision=p.revision AND v.ballot_type=o.ballot_type AND v.voter_digest=p_voter_digest) AS selected
 FROM current_publication p
 LEFT JOIN "${schemaName}".council_vote_options o ON o.council_slug=p.slug AND o.revision=p.revision
 LEFT JOIN totals t ON t.ballot_type=o.ballot_type AND t.option_key=o.option_key
 ORDER BY o.ballot_type,o.sort_order;
$function$;

CREATE FUNCTION "${schemaName}".fn_cast_guest_vote(p_slug text, p_revision integer, p_voter_digest text, p_ballot_type text, p_option_key text)
RETURNS boolean
LANGUAGE sql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
WITH current_publication AS (
  SELECT slug,revision FROM "${schemaName}".public_councils WHERE slug=p_slug AND revision=p_revision AND unpublished_at IS NULL AND published_at<=now() FOR SHARE
 )
 , written AS (
 INSERT INTO "${schemaName}".council_votes(council_slug,revision,ballot_type,voter_digest,option_key)
 SELECT p.slug,p.revision,o.ballot_type,p_voter_digest,o.option_key FROM current_publication p
 JOIN "${schemaName}".council_vote_options o ON o.council_slug=p.slug AND o.revision=p.revision AND o.ballot_type=p_ballot_type AND o.option_key=p_option_key
 ON CONFLICT(council_slug,revision,ballot_type,voter_digest) WHERE voter_digest IS NOT NULL
 DO UPDATE SET option_key=EXCLUDED.option_key,updated_at=now()
 RETURNING option_key
 ) SELECT EXISTS(SELECT 1 FROM written);
$function$;

REVOKE ALL ON FUNCTION "${schemaName}".fn_health() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_health() TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_council_documents(text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_council_documents(text, boolean) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_get_public_councils() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_get_public_councils() TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_get_public_council(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_get_public_council(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_get_admin_publication(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_get_admin_publication(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_publish_council(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_publish_council(jsonb) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_unpublish_council(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_unpublish_council(text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_get_council_polls(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_get_council_polls(text, text) TO "${appRole}";
REVOKE ALL ON FUNCTION "${schemaName}".fn_cast_guest_vote(text, integer, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "${schemaName}".fn_cast_guest_vote(text, integer, text, text, text) TO "${appRole}";
