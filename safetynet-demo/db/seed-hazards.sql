-- Synthetic classroom hazards only; never official hazard boundaries.
-- Demo-mode supplement for older saved databases. Existing hazards are preserved.
BEGIN;
SET LOCAL search_path = safetynet_dataad, public, extensions;

INSERT INTO hazard_zone(psgc_code,zone_name,hazard_type,risk_level,buffer_meters,source_note,geom)
SELECT '1381300139','Simulated West Valley Fault Trace (50m Buffer)','FAULT_LINE','CRITICAL',50,'Synthetic demo geometry illustrating PHIVOLCS fault buffer querying',ST_SetSRID(ST_GeomFromText('LINESTRING(121.0946 14.6935, 121.0948 14.6952, 121.0952 14.6972)'),4326)::geography
WHERE NOT EXISTS (SELECT 1 FROM hazard_zone WHERE psgc_code='1381300139' AND zone_name='Simulated West Valley Fault Trace (50m Buffer)' AND hazard_type='FAULT_LINE');

INSERT INTO hazard_zone(psgc_code,zone_name,hazard_type,risk_level,buffer_meters,source_note,geom)
SELECT '1381300139','Simulated Low-Lying Flood Contour Zone','FLOOD_CONTOUR','HIGH',0,'Synthetic demo geometry illustrating Project NOAH/MGB flood polygon intersection',ST_SetSRID(ST_GeomFromText('POLYGON((121.0954 14.6954, 121.0966 14.6954, 121.0966 14.6966, 121.0954 14.6966, 121.0954 14.6954))'),4326)::geography
WHERE NOT EXISTS (SELECT 1 FROM hazard_zone WHERE psgc_code='1381300139' AND zone_name='Simulated Low-Lying Flood Contour Zone' AND hazard_type='FLOOD_CONTOUR');

COMMIT;
