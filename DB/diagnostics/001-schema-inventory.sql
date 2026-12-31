-- Read-only Synexa schema inventory. Safe to run on the approved target.
SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_schema IN ('synexadev', 'synexa')
  AND table_type = 'BASE TABLE'
ORDER BY table_schema, table_name;

SELECT schemaname, tablename, indexname
FROM pg_indexes
WHERE schemaname IN ('synexadev', 'synexa')
ORDER BY schemaname, tablename, indexname;
