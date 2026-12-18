\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = safetynet_dataad, public, extensions;

CREATE FUNCTION pg_temp.expect_failure(statement TEXT, expected_state TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE caught BOOLEAN := FALSE;
BEGIN
    BEGIN
        EXECUTE statement;
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE <> expected_state THEN RAISE; END IF;
        caught := TRUE;
    END;
    IF NOT caught THEN RAISE EXCEPTION 'Expected failure: %', statement; END IF;
END;
$$;

DO $$
BEGIN
    IF (SELECT COUNT(*) FROM information_schema.tables
        WHERE table_schema = 'safetynet_dataad' AND table_type = 'BASE TABLE') <> 12
    THEN RAISE EXCEPTION 'Expected exactly twelve tables'; END IF;
    IF (SELECT COUNT(*) FROM household_status_report) <> 2
    THEN RAISE EXCEPTION 'Status history missing'; END IF;
    IF (SELECT safety_status FROM v_household_event_status
        WHERE event_id = 1 AND household_id = 1) IS DISTINCT FROM 'SAFE'
    THEN RAISE EXCEPTION 'Latest status incorrect'; END IF;
    IF (SELECT safety_status FROM v_household_event_status
        WHERE event_id = 2 AND household_id = 1) IS DISTINCT FROM 'UNACCOUNTED_FOR'
    THEN RAISE EXCEPTION 'Status leaked across events'; END IF;
    IF NOT EXISTS (SELECT 1 FROM v_center_occupancy
        WHERE activation_id = 1 AND current_occupancy = 1
        AND remaining_capacity = 1 AND center_status = 'OPEN')
    THEN RAISE EXCEPTION 'Checkout did not update derived occupancy'; END IF;
    IF NOT EXISTS (SELECT 1 FROM v_center_occupancy
        WHERE activation_id = 2 AND current_occupancy = 0 AND remaining_capacity = 10)
    THEN RAISE EXCEPTION 'Empty shelter occupancy incorrect'; END IF;
    IF NOT EXISTS (SELECT 1 FROM v_household_member_count
        WHERE household_id = 1 AND member_count = 2)
    THEN RAISE EXCEPTION 'Member count incorrect'; END IF;
    IF NOT EXISTS (SELECT 1 FROM household h, evacuation_center c
        WHERE h.household_id = 1 AND c.center_id = 2
        AND ST_DWithin(h.location, c.location, 2000)
        AND ST_Distance(h.location, c.location) BETWEEN 600 AND 650)
    THEN RAISE EXCEPTION 'PostGIS distance incorrect'; END IF;
    IF NOT EXISTS (SELECT 1 FROM v_household_hazard_risk
        WHERE household_id = 1 AND in_fault_buffer = TRUE AND in_flood_zone = FALSE
        AND highest_risk_level = 'CRITICAL')
    THEN RAISE EXCEPTION 'Fault buffer spatial risk detection incorrect'; END IF;
    IF NOT EXISTS (SELECT 1 FROM v_household_hazard_risk
        WHERE household_id = 2 AND in_fault_buffer = FALSE AND in_flood_zone = TRUE
        AND highest_risk_level = 'HIGH')
    THEN RAISE EXCEPTION 'Flood contour spatial risk detection incorrect'; END IF;
END;
$$;

SELECT pg_temp.expect_failure(
    'INSERT INTO evacuee_checkin(activation_id,resident_id,official_id) VALUES (2,2,1)', '23505');
SELECT pg_temp.expect_failure(
    'INSERT INTO resident(household_id,full_name,is_household_head) VALUES (1,''Second Head'',true)', '23505');
SELECT pg_temp.expect_failure(
    'INSERT INTO center_activation(center_id,event_id) VALUES (1,2)', '23505');
SELECT pg_temp.expect_failure(
    'UPDATE evacuation_center SET capacity = 0 WHERE center_id = 1', '23514');
SELECT pg_temp.expect_failure(
    'UPDATE evacuee_checkin SET checked_out_at = ''2020-01-01'' WHERE checkin_id = 2', '23514');
SELECT pg_temp.expect_failure(
    'UPDATE center_activation SET closed_at = ''2020-01-01'' WHERE activation_id = 1', '23514');
SELECT pg_temp.expect_failure(
    'UPDATE disaster_event SET ended_at = ''2020-01-01'' WHERE event_id = 1', '23514');
SELECT pg_temp.expect_failure(
    'INSERT INTO household_status_report(household_id,event_id,official_id,safety_status) VALUES (1,1,1,''UNKNOWN'')', '23514');
SELECT pg_temp.expect_failure(
    'INSERT INTO resident(household_id,full_name) VALUES (999,''Orphan'')', '23503');
SELECT pg_temp.expect_failure(
    'DELETE FROM resident WHERE resident_id = 2', '23503');
SELECT pg_temp.expect_failure(
    'INSERT INTO barangay VALUES (''0000000000'',''Other'',''Other'')', '23514');
SELECT pg_temp.expect_failure(
    'INSERT INTO hazard_zone(psgc_code,zone_name,hazard_type,risk_level,buffer_meters,geom) VALUES (''1381300139'',''Bad Type'',''VOLCANO'',''HIGH'',0,ST_SetSRID(ST_MakePoint(121.095,14.695),4326)::geography)', '23514');
SELECT pg_temp.expect_failure(
    'INSERT INTO hazard_zone(psgc_code,zone_name,hazard_type,risk_level,buffer_meters,geom) VALUES (''1381300139'',''Zero Fault Buffer'',''FAULT_LINE'',''CRITICAL'',0,ST_SetSRID(ST_GeomFromText(''LINESTRING(121.0946 14.6935, 121.0948 14.6952)''),4326)::geography)', '23514');

-- Normalized user_account and user_session constraints (tables 11 & 12).
SELECT pg_temp.expect_failure(
    'INSERT INTO user_account(official_id,username,password_hash,role) VALUES (1,''bad.role'',''scrypt$16384$8$1$0000000000000000$00000000000000000000000000000000'',''VIEWER'')', '23514');
SELECT pg_temp.expect_failure(
    'INSERT INTO user_account(official_id,username,password_hash,role) VALUES (1,''Bad User!'',''scrypt$16384$8$1$0000000000000000$00000000000000000000000000000000'',''RESPONDER'')', '23514');
SELECT pg_temp.expect_failure(
    'INSERT INTO user_account(official_id,username,password_hash,role) VALUES (999,''orphan.user'',''scrypt$16384$8$1$0000000000000000$00000000000000000000000000000000'',''RESPONDER'')', '23503');

INSERT INTO user_account(official_id,username,password_hash,role)
VALUES (1,'verify.user','scrypt$16384$8$1$0000000000000000$00000000000000000000000000000000','RESPONDER');
-- One account per official (1-to-1) and unique username.
SELECT pg_temp.expect_failure(
    'INSERT INTO user_account(official_id,username,password_hash,role) VALUES (1,''second.user'',''scrypt$16384$8$1$0000000000000000$00000000000000000000000000000000'',''ADMIN'')', '23505');
INSERT INTO barangay_official(psgc_code,full_name,position) VALUES ('1381300139','Verify Second Official','Responder');
SELECT pg_temp.expect_failure(
    'INSERT INTO user_account(official_id,username,password_hash,role) VALUES ((SELECT MAX(official_id) FROM barangay_official),''verify.user'',''scrypt$16384$8$1$0000000000000000$00000000000000000000000000000000'',''RESPONDER'')', '23505');

-- Session expiry and revoke time-order checks.
SELECT pg_temp.expect_failure(
    'INSERT INTO user_session(session_hash,account_id,csrf_token,created_at,expires_at) VALUES (repeat(''a'',64),(SELECT MAX(account_id) FROM user_account),repeat(''b'',64),''2026-12-09 10:00:00+08'',''2026-12-09 09:00:00+08'')', '23514');
SELECT pg_temp.expect_failure(
    'INSERT INTO user_session(session_hash,account_id,csrf_token,created_at,expires_at,revoked_at) VALUES (repeat(''a'',64),(SELECT MAX(account_id) FROM user_account),repeat(''b'',64),''2026-12-09 10:00:00+08'',''2026-12-09 18:00:00+08'',''2026-12-09 09:00:00+08'')', '23514');

-- Re-admission after checkout must succeed; older admissions remain available.
INSERT INTO evacuee_checkin(activation_id,resident_id,official_id,checked_in_at)
VALUES (2,1,1,'2026-12-09 09:05:00+08');

-- Tied timestamps must resolve consistently to the higher report ID.
INSERT INTO household_status_report
    (household_id,event_id,official_id,safety_status,reported_at)
VALUES (1,1,1,'NEEDS_ASSISTANCE','2026-12-09 08:30:00+08');
DO $$
BEGIN
    IF (SELECT safety_status FROM v_household_event_status
        WHERE event_id = 1 AND household_id = 1) IS DISTINCT FROM 'NEEDS_ASSISTANCE'
    THEN RAISE EXCEPTION 'Timestamp tie not resolved consistently'; END IF;
END;
$$;

ROLLBACK;
SELECT 'PASS: twelve tables, auth & session constraints, history, event isolation, occupancy, spatial & hazard queries, integrity, and re-admission' AS result;
