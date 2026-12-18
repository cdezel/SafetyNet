-- Fictional classroom demonstration records. Coordinates are illustrative,
-- not verified shelters, safe destinations, or routes. Fresh database only.
BEGIN;
SET LOCAL search_path=safetynet_dataad,public,extensions;
SET LOCAL TIME ZONE 'Asia/Manila';
INSERT INTO household(psgc_code,zone_name,address,housing_materials,location) VALUES
('1381300139','Demo Zone A','Demo Household A','Concrete walls; metal roof',ST_SetSRID(ST_MakePoint(121.0950,14.6950),4326)::geography),
('1381300139','Demo Zone A','Demo Household B','Wood walls; metal roof',ST_SetSRID(ST_MakePoint(121.0960,14.6960),4326)::geography),
('1381300139','Demo Zone B','Demo Household C','Concrete walls',ST_SetSRID(ST_MakePoint(121.0940,14.6940),4326)::geography);
INSERT INTO resident(household_id,full_name,birthdate,is_household_head,is_pwd,is_pregnant,is_bedridden) VALUES
(1,'Demo Resident A','1980-06-15',TRUE,FALSE,FALSE,FALSE),
(1,'Demo Resident B','1950-04-10',FALSE,TRUE,FALSE,FALSE),
(2,'Demo Resident C','1990-01-20',TRUE,FALSE,FALSE,FALSE),
(2,'Demo Resident D','1995-02-12',FALSE,FALSE,TRUE,FALSE),
(3,'Demo Resident E','1970-03-18',TRUE,FALSE,FALSE,TRUE);
INSERT INTO barangay_official(psgc_code,full_name,position) VALUES
('1381300139','Demo Official A','Responder'),
('1381300139','Demo Official B','Administrator');
INSERT INTO user_account(official_id,username,password_hash,role,is_active) VALUES
(1,'responder','scrypt$16384$8$1$580cdc085a6510f6eb781b66b94ea792$a78b06515a699734f32ab68f76972f69b0470836728e1fef224da49bad31383c32645ee2ba0511fd9574b7517f771ee8282ec7a978993fbce32c802ccde30fa4','RESPONDER',TRUE),
(2,'admin','scrypt$16384$8$1$0a8be3137baf4e2d2093c9fa5b214103$f2ce9cd480de0e43029bb62b055f34ae163abb42136ff4ab9ac29c780468b8f448149d81956e7d166e57e4f183d8c66f289fd8a20e9abb724ac65ec1c7c05d86','ADMIN',TRUE);
INSERT INTO disaster_event(psgc_code,event_name,event_type,started_at) VALUES
('1381300139','Scenario A: Earthquake Drill','EARTHQUAKE_DRILL',CURRENT_TIMESTAMP-INTERVAL '2 hours'),
('1381300139','Scenario B: Flood Drill','FLOOD_DRILL',CURRENT_TIMESTAMP-INTERVAL '1 hour');
INSERT INTO household_status_report(household_id,event_id,official_id,safety_status,reported_at,remarks) VALUES
(1,1,1,'NEEDS_RESCUE',CURRENT_TIMESTAMP-INTERVAL '90 minutes','Initial fictional drill report'),
(1,1,2,'SAFE',CURRENT_TIMESTAMP-INTERVAL '60 minutes','Follow-up report; earlier report is preserved'),
(2,1,2,'NEEDS_ASSISTANCE',CURRENT_TIMESTAMP-INTERVAL '45 minutes','Assistance requested during the drill');
INSERT INTO evacuation_center(psgc_code,name,address,capacity,location) VALUES
('1381300139','Demo Shelter A','Demo Shelter Address A',2,ST_SetSRID(ST_MakePoint(121.0970,14.6970),4326)::geography),
('1381300139','Demo Shelter B','Demo Shelter Address B',10,ST_SetSRID(ST_MakePoint(121.0990,14.6990),4326)::geography),
('1381300139','Demo Shelter C','Demo Shelter Address C',5,ST_SetSRID(ST_MakePoint(121.0980,14.6980),4326)::geography);
INSERT INTO center_activation(center_id,event_id,opened_at) VALUES
(1,1,CURRENT_TIMESTAMP-INTERVAL '100 minutes'),(2,1,CURRENT_TIMESTAMP-INTERVAL '100 minutes');
INSERT INTO evacuee_checkin(activation_id,resident_id,official_id,checked_in_at) VALUES
(1,1,1,CURRENT_TIMESTAMP-INTERVAL '80 minutes'),(1,2,1,CURRENT_TIMESTAMP-INTERVAL '80 minutes');
INSERT INTO hazard_zone(psgc_code,zone_name,hazard_type,risk_level,buffer_meters,source_note,geom) VALUES
('1381300139','Simulated West Valley Fault Trace (50m Buffer)','FAULT_LINE','CRITICAL',50,'Synthetic demo geometry illustrating PHIVOLCS fault buffer querying',ST_SetSRID(ST_GeomFromText('LINESTRING(121.0946 14.6935, 121.0948 14.6952, 121.0952 14.6972)'),4326)::geography),
('1381300139','Simulated Low-Lying Flood Contour Zone','FLOOD_CONTOUR','HIGH',0,'Synthetic demo geometry illustrating Project NOAH/MGB flood polygon intersection',ST_SetSRID(ST_GeomFromText('POLYGON((121.0954 14.6954, 121.0966 14.6954, 121.0966 14.6966, 121.0954 14.6966, 121.0954 14.6954))'),4326)::geography);
COMMIT;
