# SafetyNet DataAd / DBA Prototype

This repository contains the standalone SafetyNet prototype for the Database Administration paper. It uses PostgreSQL with PostGIS and twelve tables (ten operational tables plus `user_account` and `user_session`), separate from the broader MySQL Capstone system design.

## Scope

The prototype registers households and residents, preserves household safety reports for each disaster event, records individual evacuation admissions and checkout history, and stores synthetic hazard zones (West Valley Fault trace with buffer and flood-contour polygons). Views derive member counts, latest reported statuses, shelter occupancy, remaining capacity, and household hazard exposure. PostGIS supports location, nearby-shelter distance, fault-buffer (`ST_DWithin`), and flood-contour (`ST_Intersects`) queries.

The twelve tables are `barangay`, `household`, `resident`, `barangay_official`, `disaster_event`, `household_status_report`, `evacuation_center`, `center_activation`, `evacuee_checkin`, `hazard_zone`, `user_account`, and `user_session`.

Family grouping, household accounts, official PHIVOLCS/NOAH GIS shapefiles, offline QR synchronization, and family-level relief tracking remain in the broader Capstone design. Role-based Barangay Official authentication (`Administrator` / `Responder`) and companion least-privilege PostgreSQL roles ([safetynet_dataad_roles.sql](safetynet_dataad_roles.sql)) are included in this prototype.

## Files

| File or folder | Purpose |
| --- | --- |
| [LOCAL_HOSTING_GUIDE.md](LOCAL_HOSTING_GUIDE.md) | Step-by-step local hosting guide for Windows, macOS, and Linux (also available as [LOCAL_HOSTING_GUIDE.pdf](LOCAL_HOSTING_GUIDE.pdf)). |
| [SCHEMA_DIAGRAM.md](SCHEMA_DIAGRAM.md) | Entity–relationship diagram (12 tables), 4-view dependency diagram, ASCII map, and index summary. |
| [SAFETYNET_DATAAD_POSTGRES.md](SAFETYNET_DATAAD_POSTGRES.md) | Setup, schema behavior, limitations, backup, and restore instructions. |
| [SAFETYNET_DATAAD_STUDY_GUIDE.md](SAFETYNET_DATAAD_STUDY_GUIDE.md) | Table relationships, SQL explanations, demonstration steps, and presentation preparation. |
| [CHANGELOG.md](CHANGELOG.md) | Version history of schema, spatial map, and authentication updates. |
| [safetynet_dataad_postgres.sql](safetynet_dataad_postgres.sql) | Creates the twelve-table schema, constraints, indexes, and views in a new PostgreSQL database. |
| [safetynet_dataad_roles.sql](safetynet_dataad_roles.sql) | Configures least-privilege PostgreSQL roles (`safetynet_admin`, `safetynet_responder`, `safetynet_app`). |
| [safetynet_dataad_demo.sql](safetynet_dataad_demo.sql) | Loads fictional sample records and demonstrates queries. |
| [safetynet_dataad_verify.sql](safetynet_dataad_verify.sql) | Checks structure, reporting, auth constraints, spatial queries, and integrity using `psql`. |
| [Hazard upgrade](safetynet-demo/db/migrations/001_add_hazard_zones.sql) | Adds the hazard table and exposure view to an existing nine-table database while preserving records. |
| [Auth upgrade](safetynet-demo/db/migrations/002_add_auth_tables.sql) | Adds `user_account` and `user_session` (upgrading to 12 tables) while preserving records. |
| [safetynet-demo/](safetynet-demo/README.md) | Local demonstration app, copied schema, its own seed records, and an isolated demo database. |

## Getting started

For a step-by-step walkthrough (Windows, macOS, or Linux), see [LOCAL_HOSTING_GUIDE.md](LOCAL_HOSTING_GUIDE.md) or [LOCAL_HOSTING_GUIDE.pdf](LOCAL_HOSTING_GUIDE.pdf).

For a database-only demonstration, follow [the setup notes](SAFETYNET_DATAAD_POSTGRES.md) from this repository root.

For the web demonstration, follow [the app README](safetynet-demo/README.md). From the repository root:

```sh
cd safetynet-demo
npm install
npm run demo
```

The app's isolated mode manages its own sample database and seed records. Do not also load the standalone sample-data script into that database. Its saved records remain in `safetynet-demo/.local-db/`, with launcher metadata in `safetynet-demo/.runtime/`; both directories are ignored by Git.
