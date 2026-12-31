-- Synexa dev bootstrap; run as the authorized PostgreSQL administrator on postgres.
\set ON_ERROR_STOP on
\set environment dev
\ir ../../scripts/bootstrap-environment.sql
