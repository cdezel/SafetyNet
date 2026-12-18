# SafetyNet DataAd Changelog

All notable changes to the **SafetyNet DataAd / DBA** prototype are documented in this file.

---

## Twelve-Table Update — Role-Based Authentication & Least-Privilege Roles

### Added
- **Normalized authentication tables (`safetynet_dataad_postgres.sql`, `safetynet-demo/db/schema.sql`)**
  - Added `user_account` (1-to-1 with `barangay_official`, salted `scrypt` password hashes, `ADMIN` / `RESPONDER` roles) and `user_session` (SHA-256 session hashes, per-session CSRF tokens, revocation/expiration checks), bringing the schema to 12 normalized tables.
  - Added additive migration [`safetynet-demo/db/migrations/002_add_auth_tables.sql`](safetynet-demo/db/migrations/002_add_auth_tables.sql) and repeatable demo credential supplement [`safetynet-demo/db/seed-auth.sql`](safetynet-demo/db/seed-auth.sql).
- **PostgreSQL DBA role layer (`safetynet_dataad_roles.sql`)**
  - Added companion least-privilege database roles (`safetynet_admin`, `safetynet_responder`, `safetynet_app`) aligned with application RBAC.
- **Web demo app & tests (`safetynet-demo/`)**
  - Added `auth.mjs`, `scripts/create-admin.mjs`, login/bootstrap/account screens, session-based official attribution, and automated auth tests (`test/auth.test.mjs`).
- **Documentation**
  - Added [SCHEMA_DIAGRAM.md](SCHEMA_DIAGRAM.md) with the 12-table Mermaid ERD, 4-view dependency diagram, terminal-friendly ASCII map, and summary of partial unique and GiST spatial indexes.
  - Added this `CHANGELOG.md` for the DataAd prototype.

### Changed
- Rewrote [LOCAL_HOSTING_GUIDE.md](LOCAL_HOSTING_GUIDE.md) (and exported [LOCAL_HOSTING_GUIDE.pdf](LOCAL_HOSTING_GUIDE.pdf)) from a first-time user's perspective, removing legacy upgrade steps from the quick-start workflow.
- Extended `safetynet_dataad_verify.sql` to verify all twelve tables, authentication constraints, hazard constraints, and spatial queries.

---

## Ten-Table Update — Hazard Zones & Spatial Map

### Added
- **Database schema (`safetynet_dataad_postgres.sql`, `safetynet-demo/db/schema.sql`)**
  - Added the 10th business table, `hazard_zone`, with PostGIS `GEOGRAPHY(Geometry, 4326)`, GiST spatial index, and constraints for `FAULT_LINE` and `FLOOD_CONTOUR` records.
  - Added the derived `v_household_hazard_risk` view using PostGIS `ST_DWithin` (fault buffer) and `ST_Intersects` (flood contours).
  - Added additive migration [`safetynet-demo/db/migrations/001_add_hazard_zones.sql`](safetynet-demo/db/migrations/001_add_hazard_zones.sql) and repeatable synthetic hazard seed [`safetynet-demo/db/seed-hazards.sql`](safetynet-demo/db/seed-hazards.sql).
- **Web demo app (`safetynet-demo/`)**
  - Added a read-only **Spatial Map** (`/#map`) powered by locally served Leaflet 1.9.4, displaying household markers, evacuation center markers, synthetic West Valley Fault buffer and flood-contour overlays, layer/status filters, and an accessible location table.
  - Added browser-only presentation aliases (`public/presentation.js`) for seeded demo records in isolated demo mode.

### Changed
- Updated `safetynet_dataad_demo.sql` with synthetic West Valley Fault trace and flood-contour sample records.
- Extended `safetynet_dataad_verify.sql` to verify all ten tables, hazard constraints, and spatial hazard-exposure queries.
- Updated `safetynet-demo/scripts/demo.mjs` to initialize and seed hazard zones automatically (and upgrade older nine-table `.local-db/` clusters in place without resetting records).

---

## Initial Nine-Table Core & Local Demo App

### Added
- **PostgreSQL / PostGIS schema**
  - Built the core nine-table prototype (`barangay`, `household`, `resident`, `barangay_official`, `disaster_event`, `household_status_report`, `evacuation_center`, `center_activation`, `evacuee_checkin`) scoped to Barangay Batasan Hills (`1381300139`).
  - Added derived reporting views for household member counts, latest event-specific safety statuses (`UNACCOUNTED_FOR` when unreported), and evacuation center occupancy / remaining capacity.
- **Local demonstration app (`safetynet-demo/`)**
  - Implemented local Node.js server (`server.mjs`) and frontend (`public/`) supporting Isolated Demo Mode (`npm run demo`) and Connected Local Database Mode (`npm start`).
  - Added automated UI/validation tests (`npm test`) and opt-in PostgreSQL/PostGIS integration tests (`SAFETYNET_TEST_URL`).
- **Documentation**
  - Added [README.md](README.md), [SAFETYNET_DATAAD_POSTGRES.md](SAFETYNET_DATAAD_POSTGRES.md), [SAFETYNET_DATAAD_STUDY_GUIDE.md](SAFETYNET_DATAAD_STUDY_GUIDE.md), [safetynet-demo/README.md](safetynet-demo/README.md), and [LOCAL_HOSTING_GUIDE.md](LOCAL_HOSTING_GUIDE.md).
