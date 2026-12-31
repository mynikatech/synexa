-- Extend the existing vote model; 030 has not been executed anywhere.
-- Retain existing account votes, foreign keys and tally index.
ALTER TABLE "${schemaName}".council_votes
    ADD COLUMN vote_id bigint GENERATED ALWAYS AS IDENTITY,
    ADD COLUMN voter_digest text;

ALTER TABLE "${schemaName}".council_votes
    DROP CONSTRAINT council_votes_pkey,
    ALTER COLUMN user_id DROP NOT NULL,
    ADD CONSTRAINT council_votes_pkey PRIMARY KEY (vote_id),
    ADD CONSTRAINT council_votes_identity_check
        CHECK ((user_id IS NOT NULL AND voter_digest IS NULL)
            OR (user_id IS NULL AND voter_digest IS NOT NULL
                AND voter_digest ~ '^[0-9a-f]{64}$'));

CREATE UNIQUE INDEX council_votes_account_uidx
    ON "${schemaName}".council_votes(council_slug, revision, ballot_type, user_id)
    WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX council_votes_guest_uidx
    ON "${schemaName}".council_votes(council_slug, revision, ballot_type, voter_digest)
    WHERE voter_digest IS NOT NULL;

-- Existing DML grants remain; the new identity sequence requires access.
GRANT USAGE, SELECT ON SEQUENCE "${schemaName}".council_votes_vote_id_seq TO "${appRole}";
