-- Read-only acceptance check; expected one row per installed Synexa schema, all true.
SELECT n.nspname AS schema_name,
       (SELECT count(*) = 18 FROM information_schema.tables
         WHERE table_schema=n.nspname AND table_type='BASE TABLE' AND table_name IN
         ('users','user_profiles','roles','user_roles','user_sessions','auth_challenges','user_consents',
          'council_categories','public_councils','council_publications','council_participants','council_media',
          'council_vote_options','council_votes','council_comments','council_bookmarks','council_daily_views','content_reports')) AS has_launch_tables,
       EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname=n.nspname
         AND tablename='public_councils' AND indexname='public_councils_publication_idx') AS has_publication_index,
       EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_schema=n.nspname
         AND table_name='public_councils' AND constraint_name='public_councils_current_revision_fk') AS has_revision_fk,
       EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_schema=n.nspname
         AND table_name='council_votes' AND constraint_name='council_votes_option_fk') AS has_vote_option_fk,
       EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_schema=n.nspname
         AND table_name='council_publications' AND constraint_name='council_publications_participant_check') AS has_validation_constraints
FROM pg_namespace n
WHERE n.nspname IN ('synexadev','synexa')
ORDER BY n.nspname;
