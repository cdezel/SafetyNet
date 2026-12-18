-- Upgrade an existing SafetyNet database to the 12-table normalized auth schema
-- without resetting saved records. Safe to rerun.
-- Handles upgrades from both:
--   - original 10-table schema (barangay_official without auth columns)
--   - transitional inline-auth schema (migrates existing logins into user_account
--     and removes inline auth columns from barangay_official)
BEGIN;
SET LOCAL search_path = safetynet_dataad, public, extensions;

DO $$ BEGIN
    IF to_regclass('safetynet_dataad.barangay_official') IS NULL THEN
        RAISE EXCEPTION 'Initialize the SafetyNet base schema before this migration';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS user_account (
    account_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    official_id BIGINT NOT NULL UNIQUE REFERENCES barangay_official(official_id),
    username VARCHAR(60) NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'RESPONDER',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login_at TIMESTAMPTZ,
    CONSTRAINT user_account_role_allowed CHECK (
        role IN ('ADMIN', 'RESPONDER')
    ),
    CONSTRAINT user_account_username_format CHECK (
        username ~ '^[a-z0-9._-]{3,60}$'
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS user_account_username_unique
    ON user_account(LOWER(username));

CREATE TABLE IF NOT EXISTS user_session (
    session_hash CHAR(64) PRIMARY KEY,
    account_id BIGINT NOT NULL REFERENCES user_account(account_id),
    csrf_token CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    CONSTRAINT user_session_expiry_order CHECK (
        expires_at > created_at
    ),
    CONSTRAINT user_session_revoke_order CHECK (
        revoked_at IS NULL OR revoked_at >= created_at
    )
);

CREATE INDEX IF NOT EXISTS user_session_account_idx ON user_session(account_id);
CREATE INDEX IF NOT EXISTS user_session_active_idx
    ON user_session(expires_at) WHERE revoked_at IS NULL;

-- Migrate any transitional inline auth columns from barangay_official into user_account.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'safetynet_dataad'
          AND table_name = 'barangay_official'
          AND column_name = 'password_hash'
    ) THEN
        EXECUTE $migrate$
            INSERT INTO safetynet_dataad.user_account
                (official_id, username, password_hash, role, is_active, last_login_at)
            SELECT official_id,
                   LOWER(username),
                   password_hash,
                   CASE WHEN role = 'ADMIN' THEN 'ADMIN' ELSE 'RESPONDER' END,
                   COALESCE(is_active, TRUE),
                   last_login_at
            FROM safetynet_dataad.barangay_official
            WHERE username IS NOT NULL AND password_hash IS NOT NULL
            ON CONFLICT DO NOTHING
        $migrate$;

        DROP INDEX IF EXISTS safetynet_dataad.barangay_official_username_unique;

        ALTER TABLE safetynet_dataad.barangay_official
            DROP COLUMN IF EXISTS username,
            DROP COLUMN IF EXISTS password_hash,
            DROP COLUMN IF EXISTS role,
            DROP COLUMN IF EXISTS is_active,
            DROP COLUMN IF EXISTS last_login_at;
    END IF;
END;
$$;

COMMIT;
