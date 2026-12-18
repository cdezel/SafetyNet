-- Upgrade an existing SafetyNet database without resetting its records.
-- Adds the hazard table, indexes, and derived exposure view. Safe to rerun.
-- This script does not add sample hazard geometries.
BEGIN;
SET LOCAL search_path = safetynet_dataad, public, extensions;
DO $$ BEGIN
    IF to_regclass('safetynet_dataad.household') IS NULL THEN
        RAISE EXCEPTION 'Initialize the SafetyNet base schema before this migration';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS hazard_zone (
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

CREATE INDEX IF NOT EXISTS hazard_zone_geom_gist ON hazard_zone USING GIST(geom);
CREATE INDEX IF NOT EXISTS hazard_zone_psgc_idx ON hazard_zone(psgc_code);

CREATE OR REPLACE VIEW v_household_hazard_risk AS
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

COMMIT;
