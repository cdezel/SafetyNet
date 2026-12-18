-- SafetyNet: twelve-table Database Administration prototype.
-- Run once in a new PostgreSQL database using pgAdmin or psql.
-- Requires PostGIS to be installed on the server. No existing tables are dropped.
-- This is a new implementation, not a migration of improved_barangayDB.sql.

BEGIN;

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA safetynet_dataad;
SET LOCAL search_path = safetynet_dataad, public, extensions;
SET LOCAL TIME ZONE 'Asia/Manila';
REVOKE ALL ON SCHEMA safetynet_dataad FROM PUBLIC;

-- 1. Fixed coverage for this DataAd prototype: Batasan Hills only.
-- PSGC source: https://psa.gov.ph/classification/psgc/brgydetail/1381300139
CREATE TABLE barangay (
    psgc_code CHAR(10) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    city_municipality VARCHAR(100) NOT NULL,
    CONSTRAINT barangay_pilot_scope CHECK (psgc_code = '1381300139')
);

-- 2. One physical household; separate FAMILY grouping is deferred.
CREATE TABLE household (
    household_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    psgc_code CHAR(10) NOT NULL REFERENCES barangay(psgc_code),
    zone_name VARCHAR(100),
    address TEXT NOT NULL,
    housing_materials VARCHAR(200),
    location GEOGRAPHY(Point, 4326)
);

-- 3. Individual household members. Senior status is derived from birthdate.
CREATE TABLE resident (
    resident_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    household_id BIGINT NOT NULL REFERENCES household(household_id),
    full_name VARCHAR(150) NOT NULL,
    birthdate DATE,
    contact_number VARCHAR(30),
    is_household_head BOOLEAN NOT NULL DEFAULT FALSE,
    is_pwd BOOLEAN NOT NULL DEFAULT FALSE,
    is_pregnant BOOLEAN NOT NULL DEFAULT FALSE,
    is_bedridden BOOLEAN NOT NULL DEFAULT FALSE,
    medical_notes TEXT
);

-- At most one designated head; a household may temporarily have none.
CREATE UNIQUE INDEX resident_one_head_per_household
    ON resident(household_id) WHERE is_household_head;
CREATE INDEX resident_household_idx ON resident(household_id);

-- 4. Personnel identities. Login credentials and sessions are normalized in
-- user_account and user_session; PostgreSQL roles are in safetynet_dataad_roles.sql.
CREATE TABLE barangay_official (
    official_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    psgc_code CHAR(10) NOT NULL REFERENCES barangay(psgc_code),
    full_name VARCHAR(150) NOT NULL,
    position VARCHAR(100) NOT NULL
);

-- 5. Each disaster or drill has its own reporting and evacuation history.
CREATE TABLE disaster_event (
    event_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    psgc_code CHAR(10) NOT NULL REFERENCES barangay(psgc_code),
    event_name VARCHAR(150) NOT NULL,
    event_type VARCHAR(50) NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMPTZ,
    CONSTRAINT disaster_event_time_order
        CHECK (ended_at IS NULL OR ended_at >= started_at)
);

-- 6. Append a report for each status update; preserve previous reports.
CREATE TABLE household_status_report (
    report_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    household_id BIGINT NOT NULL REFERENCES household(household_id),
    event_id BIGINT NOT NULL REFERENCES disaster_event(event_id),
    official_id BIGINT NOT NULL REFERENCES barangay_official(official_id),
    safety_status VARCHAR(30) NOT NULL,
    reported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    remarks TEXT,
    CONSTRAINT household_status_allowed CHECK (
        safety_status IN ('SAFE', 'NEEDS_ASSISTANCE', 'NEEDS_RESCUE', 'EVACUATED')
    )
);

CREATE INDEX household_status_latest_idx
    ON household_status_report(household_id, event_id, reported_at DESC, report_id DESC);
CREATE INDEX household_status_event_idx ON household_status_report(event_id);
CREATE INDEX household_status_official_idx ON household_status_report(official_id);

-- 7. Permanent shelter directory. Coordinates use longitude, then latitude.
CREATE TABLE evacuation_center (
    center_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    psgc_code CHAR(10) NOT NULL REFERENCES barangay(psgc_code),
    name VARCHAR(150) NOT NULL,
    address TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    location GEOGRAPHY(Point, 4326),
    CONSTRAINT evacuation_center_positive_capacity CHECK (capacity > 0)
);

CREATE INDEX household_location_gist ON household USING GIST(location);
CREATE INDEX evacuation_center_location_gist ON evacuation_center USING GIST(location);

-- 8. An activation links a permanent center to one disaster event.
-- A center can reopen for the same event after its earlier activation closes.
CREATE TABLE center_activation (
    activation_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    center_id BIGINT NOT NULL REFERENCES evacuation_center(center_id),
    event_id BIGINT NOT NULL REFERENCES disaster_event(event_id),
    opened_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMPTZ,
    CONSTRAINT center_activation_time_order
        CHECK (closed_at IS NULL OR closed_at >= opened_at)
);

CREATE UNIQUE INDEX center_one_open_activation
    ON center_activation(center_id) WHERE closed_at IS NULL;
CREATE INDEX center_activation_center_idx ON center_activation(center_id);
CREATE INDEX center_activation_event_idx ON center_activation(event_id);

-- 9. Admissions are per resident, not per whole household.
CREATE TABLE evacuee_checkin (
    checkin_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    activation_id BIGINT NOT NULL REFERENCES center_activation(activation_id),
    resident_id BIGINT NOT NULL REFERENCES resident(resident_id),
    official_id BIGINT NOT NULL REFERENCES barangay_official(official_id),
    checked_in_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    checked_out_at TIMESTAMPTZ,
    CONSTRAINT evacuee_checkin_time_order
        CHECK (checked_out_at IS NULL OR checked_out_at >= checked_in_at)
);

-- A resident cannot have two active admissions, even at different centers.
CREATE UNIQUE INDEX resident_one_active_admission
    ON evacuee_checkin(resident_id) WHERE checked_out_at IS NULL;
CREATE INDEX evacuee_checkin_activation_idx ON evacuee_checkin(activation_id);
CREATE INDEX evacuee_checkin_resident_idx ON evacuee_checkin(resident_id);
CREATE INDEX evacuee_checkin_official_idx ON evacuee_checkin(official_id);

-- 10. Hazard zones (synthetic West Valley Fault trace and flood contours in the prototype).
-- Fault traces store a LineString with a positive buffer_meters; flood contours store Polygons.
CREATE TABLE hazard_zone (
    hazard_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    psgc_code CHAR(10) NOT NULL REFERENCES barangay(psgc_code),
    zone_name VARCHAR(150) NOT NULL,
    hazard_type VARCHAR(30) NOT NULL,
    risk_level VARCHAR(20) NOT NULL,
    buffer_meters INTEGER NOT NULL DEFAULT 0,
    source_note VARCHAR(200),
    geom GEOGRAPHY(Geometry, 4326) NOT NULL,
    CONSTRAINT hazard_zone_type_allowed CHECK (
        hazard_type IN ('FAULT_LINE', 'FLOOD_CONTOUR')
    ),
    CONSTRAINT hazard_zone_risk_allowed CHECK (
        risk_level IN ('LOW', 'MODERATE', 'HIGH', 'CRITICAL')
    ),
    CONSTRAINT hazard_zone_buffer_valid CHECK (
        (hazard_type = 'FAULT_LINE' AND buffer_meters > 0) OR
        (hazard_type = 'FLOOD_CONTOUR' AND buffer_meters >= 0)
    )
);

CREATE INDEX hazard_zone_geom_gist ON hazard_zone USING GIST(geom);
CREATE INDEX hazard_zone_psgc_idx ON hazard_zone(psgc_code);

-- 11. Application login accounts (1-to-1 with barangay_official).
-- Directory-only officials without login access simply have no row here.
CREATE TABLE user_account (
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

CREATE UNIQUE INDEX user_account_username_unique
    ON user_account(LOWER(username));

-- 12. Server-side authenticated sessions (SHA-256 hash of HttpOnly cookie token).
CREATE TABLE user_session (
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

CREATE INDEX user_session_account_idx ON user_session(account_id);
CREATE INDEX user_session_active_idx
    ON user_session(expires_at) WHERE revoked_at IS NULL;

-- Views are saved queries, so the design has twelve business tables.

-- Current reported status for every household/event pair in the pilot barangay.
-- This uses the current household registry, not a historical membership snapshot.
-- report_id breaks ties when two reports have the same timestamp.
CREATE VIEW v_household_event_status AS
SELECT h.household_id, h.address, e.event_id, e.event_name,
       COALESCE(latest.safety_status, 'UNACCOUNTED_FOR') AS safety_status,
       latest.reported_at, latest.official_id, latest.remarks
FROM household AS h
JOIN disaster_event AS e ON e.psgc_code = h.psgc_code
LEFT JOIN LATERAL (
    SELECT sr.safety_status, sr.reported_at, sr.official_id, sr.remarks
    FROM household_status_report AS sr
    WHERE sr.household_id = h.household_id AND sr.event_id = e.event_id
    ORDER BY sr.reported_at DESC, sr.report_id DESC
    LIMIT 1
) AS latest ON TRUE;

-- Occupancy per activation. Closed activations are marked CLOSED explicitly.
-- Remaining capacity is signed: negative values expose overcapacity.
CREATE VIEW v_center_occupancy AS
SELECT a.activation_id, a.event_id, a.center_id, c.name AS center_name,
       c.capacity, a.opened_at, a.closed_at,
       COUNT(ci.checkin_id) FILTER (WHERE ci.checked_out_at IS NULL) AS current_occupancy,
       c.capacity - COUNT(ci.checkin_id) FILTER (WHERE ci.checked_out_at IS NULL)
           AS remaining_capacity,
       CASE WHEN a.closed_at IS NOT NULL THEN 'CLOSED'
            WHEN COUNT(ci.checkin_id) FILTER (WHERE ci.checked_out_at IS NULL)
                 >= c.capacity THEN 'FULL'
            ELSE 'OPEN' END AS center_status
FROM center_activation AS a
JOIN evacuation_center AS c ON c.center_id = a.center_id
LEFT JOIN evacuee_checkin AS ci ON ci.activation_id = a.activation_id
GROUP BY a.activation_id, c.center_id;

CREATE VIEW v_household_member_count AS
SELECT h.household_id, h.address, COUNT(r.resident_id) AS member_count
FROM household AS h
LEFT JOIN resident AS r ON r.household_id = h.household_id
GROUP BY h.household_id;

-- Derived multi-hazard exposure for every household using PostGIS spatial predicates.
-- FAULT_LINE uses ST_DWithin with buffer_meters; FLOOD_CONTOUR uses ST_Intersects.
CREATE VIEW v_household_hazard_risk AS
SELECT h.household_id, h.address,
       COALESCE(BOOL_OR(z.hazard_type = 'FAULT_LINE'), FALSE) AS in_fault_buffer,
       COALESCE(BOOL_OR(z.hazard_type = 'FLOOD_CONTOUR'), FALSE) AS in_flood_zone,
       CASE COALESCE(MAX(CASE z.risk_level
           WHEN 'CRITICAL' THEN 4
           WHEN 'HIGH' THEN 3
           WHEN 'MODERATE' THEN 2
           WHEN 'LOW' THEN 1
           ELSE 0 END), 0)
           WHEN 4 THEN 'CRITICAL'
           WHEN 3 THEN 'HIGH'
           WHEN 2 THEN 'MODERATE'
           WHEN 1 THEN 'LOW'
           ELSE 'NONE' END AS highest_risk_level,
       COALESCE(STRING_AGG(DISTINCT z.zone_name, '; ' ORDER BY z.zone_name), '') AS matched_hazards
FROM household AS h
LEFT JOIN hazard_zone AS z
  ON z.psgc_code = h.psgc_code
 AND h.location IS NOT NULL
 AND (
     (z.hazard_type = 'FAULT_LINE' AND ST_DWithin(h.location, z.geom, z.buffer_meters))
     OR (z.hazard_type = 'FLOOD_CONTOUR' AND ST_Intersects(h.location, z.geom))
 )
GROUP BY h.household_id, h.address;

INSERT INTO barangay(psgc_code, name, city_municipality)
VALUES ('1381300139', 'Batasan Hills', 'Quezon City');

COMMIT;
