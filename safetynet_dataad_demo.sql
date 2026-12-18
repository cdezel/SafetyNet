-- Run ONCE after safetynet_dataad_postgres.sql, in a fresh prototype database.
-- All people, addresses, centers, and point coordinates below are fictional
-- demonstration data. They are not verified shelter locations or safe routes.

BEGIN;
SET LOCAL search_path = safetynet_dataad, public, extensions;
SET LOCAL TIME ZONE 'Asia/Manila';

-- This demonstration expects empty business tables and initial identity values.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM household)
       OR EXISTS (SELECT 1 FROM barangay_official)
       OR EXISTS (SELECT 1 FROM disaster_event)
       OR EXISTS (SELECT 1 FROM evacuation_center)
       OR EXISTS (SELECT 1 FROM hazard_zone) THEN
        RAISE EXCEPTION 'Load demonstration data only into a fresh prototype database';
    END IF;
END;
$$;

INSERT INTO household(psgc_code, zone_name, address, housing_materials, location)
VALUES
    ('1381300139', 'Demo Zone A', 'Demo Household A', 'Concrete walls; metal roof',
     ST_SetSRID(ST_MakePoint(121.0950, 14.6950), 4326)::geography),
    ('1381300139', 'Demo Zone A', 'Demo Household B', 'Wood walls; metal roof',
     ST_SetSRID(ST_MakePoint(121.0960, 14.6960), 4326)::geography);

INSERT INTO resident(household_id, full_name, birthdate, is_household_head, is_pwd)
VALUES
    (1, 'Demo Resident A', '1980-06-15', TRUE, FALSE),
    (1, 'Demo Resident B', '1950-04-10', FALSE, TRUE),
    (2, 'Demo Resident C', '1990-01-20', TRUE, FALSE);

INSERT INTO barangay_official(psgc_code, full_name, position)
VALUES ('1381300139', 'Demo Official', 'Admitting Officer');

INSERT INTO disaster_event(psgc_code, event_name, event_type, started_at)
VALUES
    ('1381300139', 'Scenario A: Earthquake Drill', 'EARTHQUAKE_DRILL', '2026-12-09 08:00:00+08'),
    ('1381300139', 'Scenario B: Separate Flood Drill', 'FLOOD_DRILL', '2026-12-10 08:00:00+08');

-- Two reports preserve history. Household B has no report for either event.
INSERT INTO household_status_report
    (household_id, event_id, official_id, safety_status, reported_at, remarks)
VALUES
    (1, 1, 1, 'NEEDS_RESCUE', '2026-12-09 08:10:00+08', 'Initial drill report'),
    (1, 1, 1, 'SAFE', '2026-12-09 08:30:00+08', 'Follow-up drill report');

INSERT INTO evacuation_center(psgc_code, name, address, capacity, location)
VALUES
    ('1381300139', 'Demo Shelter A', 'Demo Shelter Address A', 2,
     ST_SetSRID(ST_MakePoint(121.0970, 14.6970), 4326)::geography),
    ('1381300139', 'Demo Shelter B', 'Demo Shelter Address B', 10,
     ST_SetSRID(ST_MakePoint(121.0990, 14.6990), 4326)::geography);

INSERT INTO center_activation(center_id, event_id, opened_at)
VALUES (1, 1, '2026-12-09 08:05:00+08'), (2, 1, '2026-12-09 08:05:00+08');

INSERT INTO evacuee_checkin(activation_id, resident_id, official_id, checked_in_at)
VALUES (1, 1, 1, '2026-12-09 08:20:00+08'), (1, 2, 1, '2026-12-09 08:20:00+08');

-- Synthetic hazard geometries for Batasan Hills demonstration (not official PHIVOLCS/NOAH GIS data).
INSERT INTO hazard_zone(psgc_code, zone_name, hazard_type, risk_level, buffer_meters, source_note, geom)
VALUES
    ('1381300139', 'Simulated West Valley Fault Trace (50m Buffer)', 'FAULT_LINE', 'CRITICAL', 50,
     'Synthetic demo geometry illustrating PHIVOLCS fault buffer querying',
     ST_SetSRID(ST_GeomFromText('LINESTRING(121.0946 14.6935, 121.0948 14.6952, 121.0952 14.6972)'), 4326)::geography),
    ('1381300139', 'Simulated Low-Lying Flood Contour Zone', 'FLOOD_CONTOUR', 'HIGH', 0,
     'Synthetic demo geometry illustrating Project NOAH/MGB flood polygon intersection',
     ST_SetSRID(ST_GeomFromText('POLYGON((121.0954 14.6954, 121.0966 14.6954, 121.0966 14.6966, 121.0954 14.6966, 121.0954 14.6954))'), 4326)::geography);

COMMIT;

SET search_path = safetynet_dataad, public, extensions;
SET TIME ZONE 'Asia/Manila';

-- A. Latest household safety for event 1: SAFE, UNACCOUNTED_FOR.
SELECT * FROM v_household_event_status WHERE event_id = 1 ORDER BY household_id;

-- B. A new event does not inherit the older event's SAFE status.
SELECT * FROM v_household_event_status WHERE event_id = 2 ORDER BY household_id;

-- C. Shelter A: 2 occupants, 0 remaining, FULL. Shelter B: 0, 10, OPEN.
SELECT * FROM v_center_occupancy ORDER BY activation_id;

-- D. Household composition without a manually maintained member_count column.
SELECT * FROM v_household_member_count ORDER BY household_id;

-- E. Vulnerable residents; age is calculated as of the demonstration date.
SELECT resident_id, full_name, is_pwd, is_pregnant, is_bedridden,
       EXTRACT(YEAR FROM AGE(DATE '2026-12-09', birthdate))::INTEGER AS age_years
FROM resident
WHERE is_pwd OR is_pregnant OR is_bedridden
   OR birthdate <= (DATE '2026-12-09' - INTERVAL '60 years')::DATE;

-- F. Open shelters for event 1, within 2 km of household 1, with space available.
-- Geography distance is in meters; proximity does not establish route safety.
SELECT c.center_id, c.name, o.remaining_capacity,
       ROUND(ST_Distance(h.location, c.location)::NUMERIC, 1) AS distance_meters
FROM household AS h
JOIN evacuation_center AS c ON c.psgc_code = h.psgc_code
JOIN v_center_occupancy AS o ON o.center_id = c.center_id
WHERE h.household_id = 1 AND o.event_id = 1
  AND o.closed_at IS NULL AND o.remaining_capacity > 0
  AND ST_DWithin(h.location, c.location, 2000)
ORDER BY ST_Distance(h.location, c.location), c.center_id;

-- G. Checkout frees a place without deleting the admission history.
UPDATE evacuee_checkin
SET checked_out_at = '2026-12-09 09:00:00+08'
WHERE resident_id = 1 AND checked_out_at IS NULL;

SELECT * FROM v_center_occupancy WHERE activation_id = 1;
-- Shelter A now has 1 occupant, 1 remaining place, and status OPEN.

-- H. Derived multi-hazard household risk: Household 1 in fault buffer, Household 2 in flood contour.
SELECT * FROM v_household_hazard_risk ORDER BY household_id;
