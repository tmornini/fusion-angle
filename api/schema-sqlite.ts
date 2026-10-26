// SQLite ledger DDL. exec receives this text
// whole. Never concatenate a request value
// into it.
import { BODY_INDEXED_PATH } from
    './schema-postgres.ts';

// fa_message_body_json is registered later.
// The trigger names it and does not call it
// at creation.
export const SQLITE_SCHEMA =
    String.raw`CREATE TABLE IF NOT EXISTS fa_message_pairs (
    id BLOB NOT NULL,
    operation_id BLOB NOT NULL,
    path TEXT NOT NULL
        CONSTRAINT fa_message_pairs_path_chk
        CHECK (substr(path, 1, 1) = '/'
           AND substr(path, -1, 1) = '/'),
    name TEXT NOT NULL,
    supersedes BLOB NOT NULL,
    requester_identity_id TEXT NOT NULL,
    method TEXT NOT NULL
        CONSTRAINT fa_message_pairs_method_chk
        CHECK (length(method) > 0
           AND method NOT GLOB '*[^A-Z]*'),
    response_at TEXT NOT NULL,
    request BLOB NOT NULL,
    request_salt BLOB NOT NULL
        CONSTRAINT fa_message_pairs_request_salt_chk
        CHECK (length(request_salt) = 16),
    request_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_request_hash_chk
        CHECK (length(request_hash) = 32),
    request_secrets BLOB NOT NULL,
    request_secrets_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_request_secrets_hash_chk
        CHECK (length(request_secrets_hash) = 32),
    response BLOB NOT NULL,
    response_salt BLOB NOT NULL
        CONSTRAINT fa_message_pairs_response_salt_chk
        CHECK (length(response_salt) = 16),
    response_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_response_hash_chk
        CHECK (length(response_hash) = 32),
    response_secrets BLOB NOT NULL,
    response_secrets_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_response_secrets_hash_chk
        CHECK (length(response_secrets_hash) = 32),
    pair_hash BLOB NOT NULL
        CONSTRAINT fa_message_pairs_pair_hash_chk
        CHECK (length(pair_hash) = 32),
    CONSTRAINT fa_message_pairs_pkey PRIMARY KEY (id)
) STRICT;

CREATE TABLE IF NOT EXISTS fa_message_pairs_body_entry (
    pair_id BLOB NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (key, value, pair_id)
) STRICT;

CREATE TABLE IF NOT EXISTS schema_marker (
    "only" INTEGER PRIMARY KEY CHECK ("only" = 1)
) STRICT;

CREATE INDEX IF NOT EXISTS fa_message_pairs_document
    ON fa_message_pairs (path, name, response_at, id);
CREATE INDEX IF NOT EXISTS fa_message_pairs_collection
    ON fa_message_pairs (path, response_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS fa_message_pairs_succession
    ON fa_message_pairs (path, name, supersedes)
    WHERE method IN ('PUT', 'DELETE');

CREATE TRIGGER IF NOT EXISTS fa_message_pairs_body_entry_insert
AFTER INSERT ON fa_message_pairs
WHEN NEW.path = '${BODY_INDEXED_PATH}'
BEGIN
    INSERT INTO fa_message_pairs_body_entry (
        pair_id, key, value
    )
    SELECT NEW.id, je.key, je.value
    FROM json_each(fa_message_body_json(NEW.response)) AS je
    WHERE je.type = 'text';
END;
`;

export const SQLITE_DROP_SCHEMA =
    String.raw`DROP TABLE IF EXISTS fa_message_pairs_body_entry;
DROP TABLE IF EXISTS fa_message_pairs;
DROP TABLE IF EXISTS schema_marker;
`;
