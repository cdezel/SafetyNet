-- SafetyNet DataAd: Least-Privilege PostgreSQL Roles & Grants (12-Table DBA Layer).
-- Run AFTER safetynet_dataad_postgres.sql (or 002_add_auth_tables.sql on older databases)
-- as a PostgreSQL superuser or role creator. Safe to rerun.
--
-- Defines three NOLOGIN group roles aligned with the two-role application RBAC model:
--   1. safetynet_responder : Field & shelter operations; ZERO access to user_account / user_session.
--   2. safetynet_admin     : Full operational DML without DELETE on append-only audit/history tables.
--   3. safetynet_app       : Runtime pool role for the Node.js web server (no DDL / DROP / TRUNCATE).
--
-- Example runtime login user:
--   CREATE ROLE safetynet_web LOGIN PASSWORD 'choose-a-strong-password';
--   GRANT safetynet_app TO safetynet_web;

BEGIN;

DO $$
DECLARE
    role_name TEXT;
BEGIN
    FOREACH role_name IN ARRAY ARRAY['safetynet_responder', 'safetynet_admin', 'safetynet_app'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
            EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', role_name);
        END IF;
    END LOOP;
END;
$$;

-- Enforce private schema baseline.
REVOKE ALL ON SCHEMA safetynet_dataad FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA safetynet_dataad FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA safetynet_dataad FROM PUBLIC;

-- Reset role privileges in this schema before applying clean least-privilege grants.
REVOKE ALL ON SCHEMA safetynet_dataad FROM safetynet_responder, safetynet_admin, safetynet_app;
REVOKE ALL ON ALL TABLES IN SCHEMA safetynet_dataad FROM safetynet_responder, safetynet_admin, safetynet_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA safetynet_dataad FROM safetynet_responder, safetynet_admin, safetynet_app;

-- Allow schema traversal for all three roles.
GRANT USAGE ON SCHEMA safetynet_dataad TO safetynet_responder, safetynet_admin, safetynet_app;

-- =============================================================================
-- 1. safetynet_responder: Field & shelter operations; table-level isolation
--    blocks all access to user_account and user_session.
-- =============================================================================
GRANT SELECT ON
    safetynet_dataad.barangay,
    safetynet_dataad.household,
    safetynet_dataad.resident,
    safetynet_dataad.barangay_official,
    safetynet_dataad.disaster_event,
    safetynet_dataad.household_status_report,
    safetynet_dataad.evacuation_center,
    safetynet_dataad.center_activation,
    safetynet_dataad.evacuee_checkin,
    safetynet_dataad.hazard_zone,
    safetynet_dataad.v_household_event_status,
    safetynet_dataad.v_center_occupancy,
    safetynet_dataad.v_household_member_count,
    safetynet_dataad.v_household_hazard_risk
TO safetynet_responder;

GRANT INSERT, UPDATE ON safetynet_dataad.household, safetynet_dataad.resident TO safetynet_responder;
GRANT INSERT ON safetynet_dataad.household_status_report TO safetynet_responder;
GRANT INSERT ON safetynet_dataad.evacuee_checkin TO safetynet_responder;
GRANT UPDATE (checked_out_at) ON safetynet_dataad.evacuee_checkin TO safetynet_responder;

GRANT USAGE, SELECT ON SEQUENCE
    safetynet_dataad.household_household_id_seq,
    safetynet_dataad.resident_resident_id_seq,
    safetynet_dataad.household_status_report_report_id_seq,
    safetynet_dataad.evacuee_checkin_checkin_id_seq
TO safetynet_responder;

-- =============================================================================
-- 2. safetynet_admin: Full operational DML; preserves append-only history tables.
-- =============================================================================
GRANT SELECT ON ALL TABLES IN SCHEMA safetynet_dataad TO safetynet_admin;
GRANT INSERT, UPDATE ON
    safetynet_dataad.household,
    safetynet_dataad.resident,
    safetynet_dataad.barangay_official,
    safetynet_dataad.disaster_event,
    safetynet_dataad.evacuation_center,
    safetynet_dataad.center_activation,
    safetynet_dataad.hazard_zone,
    safetynet_dataad.user_account,
    safetynet_dataad.user_session
TO safetynet_admin;

-- Append-only history tables: reports cannot be updated/deleted; checkins only record checkout.
GRANT INSERT ON safetynet_dataad.household_status_report TO safetynet_admin;
GRANT INSERT ON safetynet_dataad.evacuee_checkin TO safetynet_admin;
GRANT UPDATE (checked_out_at) ON safetynet_dataad.evacuee_checkin TO safetynet_admin;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA safetynet_dataad TO safetynet_admin;

-- =============================================================================
-- 3. safetynet_app: Runtime application pool role (enforces app RBAC + auth).
-- =============================================================================
GRANT SELECT ON ALL TABLES IN SCHEMA safetynet_dataad TO safetynet_app;
GRANT INSERT, UPDATE ON
    safetynet_dataad.household,
    safetynet_dataad.resident,
    safetynet_dataad.barangay_official,
    safetynet_dataad.disaster_event,
    safetynet_dataad.evacuation_center,
    safetynet_dataad.center_activation,
    safetynet_dataad.user_account,
    safetynet_dataad.user_session
TO safetynet_app;
GRANT INSERT ON safetynet_dataad.household_status_report TO safetynet_app;
GRANT INSERT ON safetynet_dataad.evacuee_checkin TO safetynet_app;
GRANT UPDATE (checked_out_at) ON safetynet_dataad.evacuee_checkin TO safetynet_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA safetynet_dataad TO safetynet_app;

COMMIT;
