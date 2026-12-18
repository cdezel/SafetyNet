# SafetyNet DataAd PostgreSQL prototype

This is the twelve-table database prototype discussed for Database Administration (10 operational tables + `user_account` and `user_session`), separate from the broader MySQL Capstone design.
See the [file guide](README.md) for the files in this repository and the [demo app README](safetynet-demo/README.md) for the local interface.

## Upgrade an existing database

Back up your database before applying additive migrations from `safetynet-demo/db/migrations/`:

1. [001_add_hazard_zones.sql](safetynet-demo/db/migrations/001_add_hazard_zones.sql) — upgrades a nine-table database by adding `hazard_zone`, its indexes, and `v_household_hazard_risk`.
2. [002_add_auth_tables.sql](safetynet-demo/db/migrations/002_add_auth_tables.sql) — upgrades a ten-table (or transitional inline-auth) database to twelve tables by adding `user_account` and `user_session` while preserving existing records.

In isolated demo mode, restarting `npm run demo` applies both migrations and sample demo records automatically. See the [app README](safetynet-demo/README.md) for commands.

## Least-privilege PostgreSQL roles (DBA layer)

Run [safetynet_dataad_roles.sql](safetynet_dataad_roles.sql) after `safetynet_dataad_postgres.sql` to configure three PostgreSQL roles aligned with the two-role application RBAC model:
- `safetynet_responder` — field/shelter DML (`household`, `resident`, `household_status_report`, `evacuee_checkin` insert + `checked_out_at` update only), with **zero** privileges on `user_account` and `user_session`.
- `safetynet_admin` — full operational DML without `DELETE` on append-only reporting/admission history.
- `safetynet_app` — runtime role for the Node.js application pool without DDL privileges.

## Run in pgAdmin

1. Create a new database named `safetynet_dataad` using pgAdmin's Create Database dialog.
2. Open its Query Tool and execute `safetynet_dataad_postgres.sql` once.
3. Execute `safetynet_dataad_demo.sql` once to load fictional records and see reports.
4. Refresh Schemas > safetynet_dataad > Tables to see the twelve business tables.

After the demo, `safetynet_dataad_verify.sql` checks reports, spatial distances,
constraints, and re-admission after checkout. Its test-row changes roll back;
identity sequences may advance, so gaps in IDs after verification are normal.

PostGIS must be installed on the PostgreSQL server. The setup script enables the
extension in the selected database; the executing account needs permission to do so.
The script uses an existing PostGIS installation in either `public` or `extensions`.

The table names are lowercase and unquoted, as is conventional in PostgreSQL.
PostgreSQL uses identity columns instead of MySQL's `AUTO_INCREMENT`, and a
database connection instead of MySQL's `USE database` statement.

For `psql`, run from the repository root:

```sh
createdb safetynet_dataad
psql -X -v ON_ERROR_STOP=1 -d safetynet_dataad -f safetynet_dataad_postgres.sql
psql -X -v ON_ERROR_STOP=1 -d safetynet_dataad -f safetynet_dataad_demo.sql
```

The setup deliberately fails if its schema already exists. It does not drop or
replace an existing database. The demo expects untouched identity sequences in a
fresh prototype database; after a failed demo, use a fresh database for a rerun.

## Tables and behavior

`barangay`, `household`, `resident`, `barangay_official`, `disaster_event`,
`household_status_report`, `evacuation_center`, `center_activation`,
`evacuee_checkin`, `hazard_zone`, `user_account`, and `user_session` correspond to the ERD. Views are saved queries, not extra tables.

- Only Batasan Hills (`1381300139`) is allowed by the pilot-scope constraint.
  Source: [PSA PSGC directory](https://psa.gov.ph/classification/psgc/brgydetail/1381300139).
- Coordinates are `geography(Point,4326)` with GiST indexes. `ST_MakePoint` takes
  **longitude first, latitude second**. Geography distance queries use meters.
  Source: [PostGIS ST_DWithin](https://postgis.net/docs/ST_DWithin.html).
- Status updates are new report rows. The latest reporting time wins, with the
  report ID breaking timestamp ties. Missing reports become `UNACCOUNTED_FOR` in
  the reporting view, not fabricated status-report rows.
- A household can have at most one designated head. A resident can have at most
  one admission without a checkout, across all centers and disaster events.
- A center can have at most one open activation. Reopening creates a new
  activation after closing the earlier one.
- Member counts, occupancy, and remaining capacity are derived. Overcapacity is
  visible as a negative remaining capacity rather than silently hidden.
- Foreign keys preserve referenced history by rejecting deletion of referenced
  rows. Same-row checks enforce positive capacity and valid time sequences.
- `TIMESTAMPTZ` records instants; the example session displays Asia/Manila time.

## Limits of this initial schema

This version enforces the table and index constraints above. It does not yet
enforce cross-table scheduling rules: an admitting workflow must validate that
the event and activation are open and that admission times fall within them.
Closing an activation must handle remaining evacuees. Strict capacity enforcement
requires a transaction that locks the center before checking available places.
Direct SQL writes currently can exceed capacity or admit into a closed activation.

The status view applies events to the current household registry; it does not
reconstruct which households existed at a past date. Partial unique indexes
prevent concurrent active admissions but do not reject overlapping historical
admission intervals. In the web application (`safetynet-demo/`), `official_id`
on reports and check-ins is derived from the authenticated official session, and
`safetynet_dataad_roles.sql` provides least-privilege PostgreSQL roles and
column-level grants. Direct superuser SQL writes still bypass application
session checks. Routine backup scheduling and retention remain separate
administration tasks. The schema is private to its creator by default, with no
permissions granted to `PUBLIC`.

Official PHIVOLCS/NOAH GIS shapefiles, household accounts, offline QR synchronization, family grouping,
and relief tracking remain deferred to the broader Capstone implementation. The `hazard_zone` table in this
prototype uses synthetic geometries for reproducible PostGIS `ST_DWithin` (fault buffer) and `ST_Intersects`
(flood contour) verification.

## Backup and restore commands

These include the complete prototype database, including spatial metadata and
extension declarations. Restore to a new database on a server with PostGIS
installed; owner/privilege setup is a separate administration step.

```sh
pg_dump -Fc -d safetynet_dataad -f safetynet_dataad.backup
createdb safetynet_dataad_restored
pg_restore --no-owner --no-privileges -d safetynet_dataad_restored safetynet_dataad.backup
```

Check restored row counts and views before accepting a backup as recoverable.

## Validation performed

The setup and demonstration were executed in an isolated local PostgreSQL 19
cluster with PostGIS. Verification passed for nine-table structure, latest
statuses (including timestamp ties), missing/event-specific reports, derived
member counts and occupancy, spatial distances, uniqueness, foreign keys,
capacity/date checks, and re-admission after checkout. A custom-format backup
was restored to a second database and passed the same verification script.
The temporary test server was stopped after verification.
