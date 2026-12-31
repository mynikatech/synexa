-- Synexa prod bootstrap; run as the authorized PostgreSQL administrator on postgres.
\set ON_ERROR_STOP on
\set environment prod
\ir ../../scripts/bootstrap-environment.sql
