// Compile-time Postgres DDL. The only input to sql.unsafe.
// Never concatenate request identifiers into these strings.

import { VISIBLE_PAIR_COLUMNS } from './db.ts';

export const POSTGRES_MESSAGE_PAIRS_TABLE =
    String.raw`CREATE TABLE IF NOT EXISTS fa_message_pairs (
    id uuid PRIMARY KEY,
    operation_id uuid NOT NULL,
    path text COLLATE "C" NOT NULL
        CONSTRAINT fa_message_pairs_path_chk
        CHECK (left(path, 1) = '/'
           AND right(path, 1) = '/'),
    name text COLLATE "C" NOT NULL,
    supersedes uuid NOT NULL,
    requester_identity_id text COLLATE "C" NOT NULL,
    method text COLLATE "C" NOT NULL
        CONSTRAINT fa_message_pairs_method_chk
        CHECK (method ~ '^[A-Z]+$'),
    response_at timestamptz NOT NULL,
    request bytea NOT NULL,
    request_salt bytea NOT NULL
        CONSTRAINT fa_message_pairs_request_salt_chk
        CHECK (octet_length(request_salt) = 16),
    request_hash bytea NOT NULL
        CONSTRAINT fa_message_pairs_request_hash_chk
        CHECK (octet_length(request_hash) = 32),
    request_secrets bytea NOT NULL,
    request_secrets_hash bytea NOT NULL
        CONSTRAINT fa_message_pairs_request_secrets_hash_chk
        CHECK (octet_length(request_secrets_hash) = 32),
    response bytea NOT NULL,
    response_salt bytea NOT NULL
        CONSTRAINT fa_message_pairs_response_salt_chk
        CHECK (octet_length(response_salt) = 16),
    response_hash bytea NOT NULL
        CONSTRAINT fa_message_pairs_response_hash_chk
        CHECK (octet_length(response_hash) = 32),
    response_secrets bytea NOT NULL,
    response_secrets_hash bytea NOT NULL
        CONSTRAINT fa_message_pairs_response_secrets_hash_chk
        CHECK (octet_length(response_secrets_hash) = 32),
    pair_hash bytea NOT NULL
        CONSTRAINT fa_message_pairs_pair_hash_chk
        CHECK (octet_length(pair_hash) = 32)
);`;

// Weekday and month are fixed English. to_char
// Dy and Mon follow lc_time, so those fields are
// array lookups. The stamp is read in UTC.
export const POSTGRES_FA_IMF_FIXDATE_FUNCTION =
    String.raw`CREATE OR REPLACE FUNCTION fa_imf_fixdate(
    stamp timestamptz
)
RETURNS text
IMMUTABLE PARALLEL SAFE LANGUAGE sql
RETURN (
    SELECT (ARRAY[
            'Sun', 'Mon', 'Tue', 'Wed',
            'Thu', 'Fri', 'Sat'
        ])[
            (EXTRACT(DOW FROM utc)::integer + 1)
        ]
        || ', '
        || to_char(utc, 'DD')
        || ' '
        || (ARRAY[
            'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
            'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
        ])[EXTRACT(MONTH FROM utc)::integer]
        || ' '
        || to_char(utc, 'YYYY')
        || ' '
        || to_char(utc, 'HH24:MI:SS')
        || ' GMT'
    FROM (
        SELECT stamp AT TIME ZONE 'UTC' AS utc
    ) AS zoned
);`;

export const POSTGRES_FA_PAIR_ROOT_FUNCTION =
    String.raw`CREATE OR REPLACE FUNCTION fa_pair_root(
    id uuid,
    operation_id uuid,
    path text,
    name text,
    supersedes uuid,
    requester_identity_id text,
    method text,
    response_at timestamptz,
    request_hash bytea,
    request_secrets_hash bytea,
    response_hash bytea,
    response_secrets_hash bytea
)
RETURNS bytea
IMMUTABLE PARALLEL SAFE LANGUAGE sql
RETURN (
    SELECT sha256(convert_to(
        octet_length(convert_to(
            id_text, 'UTF8'
        ))::text
            || ':' || id_text || ','
        || octet_length(convert_to(
            operation_text, 'UTF8'
        ))::text
            || ':' || operation_text || ','
        || octet_length(convert_to(
            path_text, 'UTF8'
        ))::text
            || ':' || path_text || ','
        || octet_length(convert_to(
            name_text, 'UTF8'
        ))::text
            || ':' || name_text || ','
        || octet_length(convert_to(
            supersedes_text, 'UTF8'
        ))::text
            || ':' || supersedes_text || ','
        || octet_length(convert_to(
            requester_text, 'UTF8'
        ))::text
            || ':' || requester_text || ','
        || octet_length(convert_to(
            method_text, 'UTF8'
        ))::text
            || ':' || method_text || ','
        || octet_length(convert_to(
            stamp_text, 'UTF8'
        ))::text
            || ':' || stamp_text || ','
        || octet_length(convert_to(
            request_text, 'UTF8'
        ))::text
            || ':' || request_text || ','
        || octet_length(convert_to(
            request_secrets_text, 'UTF8'
        ))::text
            || ':' || request_secrets_text || ','
        || octet_length(convert_to(
            response_text, 'UTF8'
        ))::text
            || ':' || response_text || ','
        || octet_length(convert_to(
            response_secrets_text, 'UTF8'
        ))::text
            || ':' || response_secrets_text || ',',
        'UTF8'
    ))
    FROM (
        SELECT
            id::text AS id_text,
            operation_id::text AS operation_text,
            path AS path_text,
            name AS name_text,
            supersedes::text AS supersedes_text,
            requester_identity_id AS requester_text,
            method AS method_text,
            to_char(
                response_at AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
            ) AS stamp_text,
            encode(request_hash, 'hex') AS request_text,
            encode(request_secrets_hash, 'hex')
                AS request_secrets_text,
            encode(response_hash, 'hex')
                AS response_text,
            encode(response_secrets_hash, 'hex')
                AS response_secrets_text
    ) AS texts
);`;

export const POSTGRES_FA_MESSAGE_BODY_BYTES_FUNCTION =
    String.raw`CREATE OR REPLACE FUNCTION fa_message_body_bytes(
    message bytea
)
RETURNS bytea
IMMUTABLE STRICT PARALLEL SAFE LANGUAGE sql
RETURN (
    SELECT CASE
        WHEN split_at = 0 THEN ''::bytea
        ELSE substring(message FROM split_at + 4)
    END
    FROM (
        SELECT position(
            E'\r\n\r\n'::bytea IN message
        ) AS split_at
    ) AS located
);`;

export const BODY_INDEXED_PATH = '/invitations/';

// The body as jsonb when the stored header block says
// application/json, NULL otherwise. It runs inside an
// index expression, so it must never raise: a body that
// is not UTF-8 or not JSON inserts unindexed.
export const POSTGRES_FA_MESSAGE_BODY_JSON_FUNCTION =
    String.raw`CREATE OR REPLACE FUNCTION fa_message_body_json(
    response bytea
)
RETURNS jsonb
IMMUTABLE STRICT PARALLEL SAFE LANGUAGE plpgsql
AS $$
DECLARE
    split_at integer := position(
        E'\r\n\r\n'::bytea IN response
    );
BEGIN
    IF split_at = 0 THEN
        RETURN NULL;
    END IF;
    IF position(
        E'\r\ncontent-type: application/json\r\n'::bytea
        IN E'\r\n'::bytea
            || substring(response FROM 1 FOR split_at - 1)
            || E'\r\n'::bytea
    ) = 0 THEN
        RETURN NULL;
    END IF;
    RETURN convert_from(
        substring(response FROM split_at + 4), 'UTF8'
    )::jsonb;
EXCEPTION WHEN others THEN
    RETURN NULL;
END;
$$;`;

// The header block is the bytes before CRLF CRLF,
// or the whole value when that separator is absent.
// The captured group is the line value, not the
// CRLF that introduces the line.
export const POSTGRES_FA_REQUEST_ID_OF_FUNCTION =
    String.raw`CREATE OR REPLACE FUNCTION fa_request_id_of(
    response bytea
)
RETURNS text
IMMUTABLE PARALLEL SAFE LANGUAGE sql
RETURN (
    SELECT substring(
        E'\r\n' || convert_from(header, 'UTF8')
        FROM E'\r\nrequest-id: ([^\r]*)'
    )
    FROM (
        SELECT CASE
            WHEN split_at = 0 THEN response
            ELSE substring(
                response FROM 1 FOR split_at - 1
            )
        END AS header
        FROM (
            SELECT position(
                E'\r\n\r\n'::bytea IN response
            ) AS split_at
        ) AS located
    ) AS block
);`;

export const POSTGRES_INDEXES =
    String.raw`CREATE INDEX IF NOT EXISTS fa_message_pairs_document
    ON fa_message_pairs (path, name, response_at, id);
CREATE INDEX IF NOT EXISTS fa_message_pairs_collection
    ON fa_message_pairs (path, response_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS fa_message_pairs_succession
    ON fa_message_pairs (path, name, supersedes)
    WHERE method IN ('PUT', 'DELETE');
CREATE INDEX IF NOT EXISTS fa_message_pairs_request_id
    ON fa_message_pairs (fa_request_id_of(response));
CREATE INDEX IF NOT EXISTS fa_message_pairs_body
    ON fa_message_pairs
    USING gin (fa_message_body_json(response)
        jsonb_path_ops)
    WHERE path = '${BODY_INDEXED_PATH}';`;

export const POSTGRES_SCHEMA_STATEMENTS = [
    POSTGRES_MESSAGE_PAIRS_TABLE,
    POSTGRES_FA_IMF_FIXDATE_FUNCTION,
    POSTGRES_FA_PAIR_ROOT_FUNCTION,
    POSTGRES_FA_MESSAGE_BODY_BYTES_FUNCTION,
    POSTGRES_FA_MESSAGE_BODY_JSON_FUNCTION,
    POSTGRES_FA_REQUEST_ID_OF_FUNCTION,
    POSTGRES_INDEXES,
] as const;

export const POSTGRES_SCHEMA =
    POSTGRES_MESSAGE_PAIRS_TABLE
    + '\n\n'
    + POSTGRES_FA_IMF_FIXDATE_FUNCTION
    + '\n\n'
    + POSTGRES_FA_PAIR_ROOT_FUNCTION
    + '\n\n'
    + POSTGRES_FA_MESSAGE_BODY_BYTES_FUNCTION
    + '\n\n'
    + POSTGRES_FA_MESSAGE_BODY_JSON_FUNCTION
    + '\n\n'
    + POSTGRES_FA_REQUEST_ID_OF_FUNCTION
    + '\n\n'
    + POSTGRES_INDEXES;

// The owner verbs' session role, its own statement first in
// every owner transaction: what the transaction creates,
// fa_owner owns, whichever member login connected.
export const POSTGRES_OWNER_ROLE = 'SET LOCAL ROLE fa_owner';

// The cluster roles seed creates, each only when absent,
// so a role is checked by name before its CREATE runs.
// fa_owner is the host step's to create.
export const FA_ROLES: readonly {
    readonly name: string;
    readonly create: string;
}[] = [
    { name: 'fa_api', create: 'CREATE ROLE fa_api NOLOGIN' },
];

// The schema half of what PUBLIC holds: only fa_api, besides
// the owner, resolves a name in public.
export const POSTGRES_SCHEMA_FENCE =
    'REVOKE ALL ON SCHEMA public FROM PUBLIC;\n'
    + 'GRANT USAGE ON SCHEMA public TO fa_api;';

// The organization's genesis row, the lock a flow write
// shares and a roster write takes (spec decision 5). $1 is
// the organization. The path is written in the statement,
// as the body index's is; tests/schema-postgres.test.ts
// pins that it is ORGANIZATIONS_PATH.
const ORGANIZATION_ROW_BODY =
    "SELECT id FROM fa_message_pairs WHERE path = '/organizations/'"
    + ' AND name = $1'
    + " AND supersedes = '00000000-0000-0000-0000-000000000000'::uuid"
    + " AND method = 'PUT'";
export const ORGANIZATION_ROW_FOR_SHARE_BODY =
    ORGANIZATION_ROW_BODY + ' FOR SHARE';
export const ORGANIZATION_ROW_FOR_UPDATE_BODY =
    ORGANIZATION_ROW_BODY + ' FOR UPDATE';

// The ledger root, the lock a write that may mint an
// identity for an address takes first: the one row every
// ledger holds, so two such writes meet whatever they name
// (first-sign-in design, "The uniqueness guard"). The root's
// address is written in the statement, as
// ORGANIZATION_ROW_BODY writes its path;
// tests/schema-postgres.test.ts pins it to ROOT_PATH and
// ROOT_NAME (ledger-root.ts). An imported constant cannot
// stand here: the schema SVG reads a function's body from
// this file alone.
export const IDENTITY_CREATION_HOLD_BODY =
    "SELECT id FROM fa_message_pairs"
    + " WHERE path = '/migrations/' AND name = '0000-root'"
    + ' FOR UPDATE';

// Every function of ours, by signature: PUBLIC runs none of
// them, and fa_api runs each.
const FA_FUNCTIONS = [
    'fa_imf_fixdate(timestamptz)',
    'fa_pair_root(uuid, uuid, text, text, uuid, text, text,'
        + ' timestamptz, bytea, bytea, bytea, bytea)',
    'fa_message_body_bytes(bytea)',
    'fa_message_body_json(bytea)',
    'fa_request_id_of(bytea)',
    'fa_organization_row_for_share(text)',
    'fa_organization_row_for_update(text)',
    'fa_identity_creation_hold()',
    'fa_credential_secrets(text, text)',
].join(',\n    ');

// The fence: what fa_api may read, write, and run (spec
// decisions 2, 4, 5, 6, and 10). Views, policies, and
// grants hold no data, so seed rebuilds it whole. A row
// lock needs UPDATE, so fa_api locks through the owner's
// functions; LANGUAGE sql, because PUBLIC holds no
// plpgsql. Each definer runs with fa_owner's rights, so
// its search_path is fixed when seed creates it (FROM
// CURRENT), and fa_api holds no TEMPORARY, so no pg_temp
// table of its own can shadow a name a body reads; each
// body only reads or locks. A SQL function's bare `path`
// binds to the column, so its parameters are qualified by
// its name. The
// select policy reads fa_erasure_deletes as fa_api, which is
// refused without SELECT on the view (measured: 42501).
export const POSTGRES_FENCE = POSTGRES_SCHEMA_FENCE + '\n'
    + String.raw`ALTER TABLE fa_message_pairs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE VIEW fa_erasure_deletes AS
SELECT path, name, response_at
FROM fa_message_pairs
WHERE method = 'DELETE'
  AND ((name = 'pii' AND left(path, 12) = '/identities/')
    OR (name = 'profile' AND left(path, 13) = '/invitations/')
    OR (name = 'pii' AND left(path, 13) = '/invitations/'));

CREATE OR REPLACE FUNCTION
    fa_organization_row_for_share(organization text)
RETURNS SETOF uuid
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path FROM CURRENT
AS $$ ${ORGANIZATION_ROW_FOR_SHARE_BODY} $$;

CREATE OR REPLACE FUNCTION
    fa_organization_row_for_update(organization text)
RETURNS SETOF uuid
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path FROM CURRENT
AS $$ ${ORGANIZATION_ROW_FOR_UPDATE_BODY} $$;

CREATE OR REPLACE FUNCTION fa_identity_creation_hold()
RETURNS SETOF uuid
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path FROM CURRENT
AS $$ ${IDENTITY_CREATION_HOLD_BODY} $$;

CREATE OR REPLACE FUNCTION
    fa_credential_secrets(path text, name text)
RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path FROM CURRENT
AS $$
SELECT CASE
    WHEN head.method = 'PUT'
        AND fa_credential_secrets.path
            LIKE '/identities/%/credentials/'
    THEN head.response_secrets
END
FROM (
    SELECT method, response_secrets
    FROM fa_message_pairs
    WHERE path = fa_credential_secrets.path
      AND name = fa_credential_secrets.name
      AND method IN ('PUT', 'DELETE')
    ORDER BY response_at DESC, id DESC
    LIMIT 1
) AS head
$$;

DROP POLICY IF EXISTS fa_api_select ON fa_message_pairs;
CREATE POLICY fa_api_select ON fa_message_pairs
    FOR SELECT TO fa_api
    USING (NOT (
        ((name = 'pii' AND left(path, 12) = '/identities/')
          OR (name = 'profile'
              AND left(path, 13) = '/invitations/')
          OR (name = 'pii'
              AND left(path, 13) = '/invitations/'))
        AND EXISTS (
            SELECT 1 FROM fa_erasure_deletes d
            WHERE d.path = fa_message_pairs.path
              AND d.name = fa_message_pairs.name
              AND d.response_at > fa_message_pairs.response_at
        )
    ));
DROP POLICY IF EXISTS fa_api_insert ON fa_message_pairs;
CREATE POLICY fa_api_insert ON fa_message_pairs
    FOR INSERT TO fa_api
    WITH CHECK (true);

REVOKE ALL ON fa_message_pairs, fa_erasure_deletes
    FROM PUBLIC, fa_api;
REVOKE ALL ON FUNCTION
    ${FA_FUNCTIONS}
    FROM PUBLIC, fa_api;

GRANT INSERT ON fa_message_pairs TO fa_api;
GRANT SELECT (${VISIBLE_PAIR_COLUMNS.join(', ')})
    ON fa_message_pairs TO fa_api;
GRANT SELECT ON fa_erasure_deletes TO fa_api;
GRANT EXECUTE ON FUNCTION
    ${FA_FUNCTIONS}
    TO fa_api;`;
