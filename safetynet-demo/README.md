# SafetyNet demonstration web app

A small local operations interface for the twelve-table SafetyNet DataAd PostgreSQL/PostGIS schema. All app files, dependencies, copied schema, sample records, and isolated demo database live in this folder. The standalone SQL scripts and documentation are in the [repository root](../README.md).

## Quick start: isolated sample database

Requires Node.js 22.21+ and PostgreSQL with PostGIS. Your Mac's Postgres.app is detected automatically. Start Postgres.app if needed for your own databases; the demo launcher starts its own separate server.

```sh
# From the repository root:
cd safetynet-demo
npm install
npm run demo
```

Open **http://127.0.0.1:3000**. Use the address printed in the terminal if you change `PORT`.

If the app was already running before the map update, stop it with Ctrl+C and run `npm run demo` again, then open **http://127.0.0.1:3000/#map**. Do not rerun the SQL scripts or reset the database for this update.

On startup, the launcher upgrades older saved demo databases with any missing hazard (`001_add_hazard_zones.sql`) or normalized authentication tables (`002_add_auth_tables.sql`) without changing existing records, and seeds two sample demo accounts (`admin` / `Admin123!` as Administrator, `responder` / `Responder123!` as Responder). You do not need to reset `.local-db/` or reload the full seed.

The launcher creates a separate PostgreSQL cluster in `.local-db/`, using port **55439**, and seeds fictional records once. It never initializes, clears, or seeds your existing databases. It detects Postgres.app, common PostgreSQL install locations, or `pg_config --bindir`. For other installations, set `POSTGRES_BIN` to the directory containing `initdb`, `pg_ctl`, `psql`, and `createdb`. That installation must have PostGIS available.

Press **Ctrl+C** in the terminal to stop both the web app and the owned demo database. Your changes remain in `.local-db/` for the next run. Only one demo launcher may own this database at a time. `.local-db/` uses local trust authentication on loopback; this is intended for a single-user classroom demo on your own machine.

Optional first-run overrides:

```sh
PORT=3001 DEMO_PGPORT=55440 npm run demo
```

The PostgreSQL port is saved in `.runtime/database-port`; `DEMO_PGPORT` applies only when initializing a new demo cluster. Demo mode ignores `.env` database connection settings. Stop the demo before resetting anything. To start fresh, move **both** `.local-db/` and `.runtime/` to backup folders, then run the launcher again. Do not move or delete `.local-db/` while PostgreSQL is running. A failed first seed can be retried: schema and seed transactions roll back and the launcher resumes initialization.

## Use your existing database

Copy `.env.example` to `.env`, then set the PostgreSQL host, port, **database name**, username, and password for the database containing your `safetynet_dataad` schema. Database and schema names are separate; use the database shown in your SQL client's connection settings.

```sh
cp .env.example .env
# Edit .env with your connection settings.
npm start
```

This mode does not create or seed tables. Your selected database must already contain the schema and its four views from `safetynet_dataad_postgres.sql`, with PostGIS in `public` or `extensions`. `db/schema.sql` is an unchanged copy for convenience; run it only in a new database. The connection role needs access to this schema, its tables, sequences, and views. For the classroom prototype, use the role that created it. Database credentials stay on the server and `.env` is ignored by Git.

**Forms in existing-database mode write real records to the selected database.** The banner distinguishes this mode from isolated demo mode. The app binds only to `127.0.0.1` and requires role-based Barangay Official sign-in (`ADMIN` Administrator / `RESPONDER` Responder) backed by PostgreSQL `user_account` and `user_session` tables with salted `scrypt` password hashes, `HttpOnly` sessions, and per-session CSRF tokens. On a fresh database with no accounts yet, open the app to complete the one-time **Create initial administrator** form, or run `npm run create-admin`.

For an older connected database, back it up first, then run the additive migrations from this app folder against your chosen database:

```sh
psql -X -v ON_ERROR_STOP=1 -d YOUR_DATABASE -f db/migrations/001_add_hazard_zones.sql
psql -X -v ON_ERROR_STOP=1 -d YOUR_DATABASE -f db/migrations/002_add_auth_tables.sql
```

Use the same host, port, and user as your app connection. This adds the hazard table, indexes, and exposure view without resetting records; it does not insert synthetic hazards into a connected database. Restart the app and refresh records afterward. Do not rerun the fresh-database schema or full seed against saved records.

## Features to demonstrate

- **Households:** create registry entries with optional coordinates; derived member counts; nearby open centers with available space within 5 km.
- **Residents:** register members, designate a household head, record support needs, search, and filter vulnerable residents. Age and senior status derive from birthdate.
- **Disaster events:** create and end disaster or drill records.
- **Safety overview:** select an event, append household status reports, see latest status and full report history. Missing reports display `UNACCOUNTED_FOR`.
- **Evacuation centers:** register centers, open activations, check residents in/out, and review occupancy/history. Capacity is checked in a transaction with row locks. Closure requires zero occupants; ending an event requires all activations closed.
- **Officials & Account:** Administrator-managed official directory, login credentials (`user_account`), role assignments (`Administrator` / `Responder`), account activation/deactivation with instant PostgreSQL session revocation (`user_session`), and self-service password updates (`#account`). Reports and shelter check-ins are automatically attributed to the signed-in official.
- **Spatial map:** read-only household and evacuation center markers, event-specific safety statuses, occupancy popups, layer/status filters, and an equivalent location table.
- **System walkthrough:** a presentation sequence built into the app.

The initial sample includes three households, five residents, two officials, two drill events, and three fictional centers. The earthquake exercise has a full two-person shelter and an available ten-person shelter; the flood exercise has no reports to show event separation. Timestamps are generated relative to initialization time. All dates/times display in Asia/Manila.

## Spatial map and presentation names

Open **Spatial map** in the sidebar. Household markers are round and labeled H; evacuation centers are square and labeled C. Select a marker for its status and details. Center details include occupancy and remaining places for the selected event. Use the event selector, layer checkboxes, household safety filter, Show all locations, or Locate buttons to explore. Keyboard users can tab through markers/controls, pan with arrow keys, and read the same information in the location table.

**The map does not change database tables, records, names, or coordinates.** It reuses the coordinates and summaries already loaded by `/api/state`; panning, zooming, filtering, and marker selection make no application API writes. The hazard overlays require `hazard_zone` and `v_household_hazard_risk`; the startup upgrade above supplies them for older demo databases. Markers are not draggable, and there is no location-save action. Normal registration and lifecycle forms elsewhere in the app retain their existing save behavior.

In isolated sample mode, `public/presentation.js` gives the known seeded records natural display names: for example, Demo Household A appears as Reyes household and Demo Shelter A as East Community Hall. This is a browser-only presentation layer, applied consistently to lists, selectors, reports, and map popups. IDs, statuses, capacity, timestamps, coordinates, unknown/user-entered values, and stored names remain intact. Connected-database mode displays original names. The brief sample-workspace notice identifies the fictional data; sample locations are not verified real shelters.

The map library, [Leaflet 1.9.4](https://leafletjs.com/reference-1.9.4.html), is served locally from the installed npm dependency. Street tiles come directly from [OpenStreetMap](https://www.openstreetmap.org/copyright) and require internet access. Visible attribution, normal browser caching, and an origin-only cross-site Referer follow the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/). Household/resident names and other record details are not included in tile requests. No geolocation, routing, or offline tile download is implemented. If tiles fail, markers and the location table remain available; if Leaflet cannot load, the table still works.

Safety reports and individual admissions remain separate: checking in one resident does not automatically mark their whole household evacuated. Spatial distance is straight geographic distance, not a verified route or safety recommendation. Direct writes from another SQL client can bypass the application's capacity/scheduling checks; existing database constraints still apply. Records can be added and lifecycle actions completed; editing/deletion of historical records, SMS alerts, and relief inventory are outside this demo's scope.

## File guide

| File | Purpose |
| --- | --- |
| `server.mjs` | Local HTTP server, SQL queries, validation, transactions, auth, RBAC, and CSRF checks |
| `auth.mjs` | Salted `scrypt` password hashing, SHA-256 session token helpers, and login rate limiting |
| `public/index.html` | App shell and navigation |
| `public/app.js` | Login, bootstrap, role-aware screens, forms, search, and API calls |
| `public/spatial-map.js` | Read-only Leaflet markers, popups, and map controls |
| `public/presentation.js` | Browser-only names for known seeded sample records |
| `public/styles.css` | Responsive layout and shared visual styles |
| `db/schema.sql` | Copy of the twelve-table PostgreSQL setup (`user_account` + `user_session`) |
| `db/seed.sql` | Fictional, relative-time demonstration records with demo official accounts |
| `db/migrations/001_add_hazard_zones.sql` | Additive upgrade for the earlier nine-table schema |
| `db/migrations/002_add_auth_tables.sql` | Additive upgrade adding `user_account` and `user_session` (12 tables) |
| `db/seed-hazards.sql` | Repeatable supplement for the two synthetic demo hazards |
| `db/seed-auth.sql` | Repeatable supplement attaching demo credentials to untouched demo officials |
| `scripts/demo.mjs` | Starts, upgrades, and stops the isolated PostgreSQL demo |
| `scripts/create-admin.mjs` | Interactive CLI helper (`npm run create-admin`) for Mode B databases |
| `test/` | Auth, validation, DOM UI, and opt-in PostgreSQL integration checks |

Only explicitly allowlisted public files and Leaflet distribution assets are served to the browser. Queries use parameters for input values. Failed mutations roll back. PostgreSQL IDs remain strings to preserve BIGINT precision. The app reads the full registry for a small demonstration; pagination is not implemented.

## Verification performed

The initial build's API checks passed for creation, latest/event-specific reports, unique-head and admission constraints, capacity enforcement under concurrent requests, checkout history, closure rules, CSRF/origin protection, and nearby-center queries in a separate test database. For the map addition, the writing integration suite was deliberately skipped. DOM checks cover all eight screens, real Leaflet marker creation, popups, event/layer filtering, missing coordinates, fallback tables, display aliases, unchanged source data, and the absence of map mutation requests. Rendered desktop/mobile layout and screen-reader behavior still require visual verification if the browser preview service is unavailable.

Map update verification: all 12 UI/validation checks passed. A separate preview with PostgreSQL sessions forced read-only served all map assets and plotted six existing stored locations in a DOM check. Filtering and locating markers issued only the initial `/api/state` read and zero save requests. Fingerprints of all nine business tables, columns, constraints, indexes, and views matched before and after. The existing app/database were left running; only the temporary verification server was stopped. Browser preview was unavailable, so no screenshot or rendered-layout verification is claimed.

## Checks

```sh
npm test
```

This runs validation and DOM-based interface checks for navigation, form labels, input preservation, error focus, escaping, search, and lifecycle controls. DOM tests do not verify rendered layout or screen-reader behavior. The integration suite is skipped unless `SAFETYNET_TEST_URL` points to a **new empty disposable database** named `safetynet_test_*`. It creates and seeds the schema in that test database, runs API workflows including concurrent capacity checks, and leaves that disposable database for inspection. It refuses a database with an existing SafetyNet schema. It does not use `.env`'s app database automatically.

For example, with `npm run demo` running in another terminal (replace `<pg-user>` with your local OS / PostgreSQL username):

```sh
createdb -h 127.0.0.1 -p 55439 -U <pg-user> safetynet_test_demo
SAFETYNET_TEST_URL='postgresql://<pg-user>@127.0.0.1:55439/safetynet_test_demo' npm test
```

Use a fresh test database name for a rerun. The test database lives in the isolated cluster and contains only fictional records.

## Troubleshooting

- **Port busy:** stop the other app or set `PORT=3001`. For a PostgreSQL port conflict on a new cluster, choose `DEMO_PGPORT`; see the saved-port note above for an existing cluster.
- **PostGIS unavailable:** install PostGIS for the same PostgreSQL installation selected by `POSTGRES_BIN`.
- **Database unavailable:** check `.env`, the PostgreSQL server, schema permissions, and database name. Use `npm run demo` to avoid existing-database configuration.
- **Demo already running after a forced terminal exit:** stop the old app first. If necessary, use `pg_ctl -D .local-db -m fast -w stop` with the same PostgreSQL binaries. Restart the demo only after it stops.
- **PostgreSQL major-version mismatch:** use the binary installation that created `.local-db/`. Do not point a newer major version at that directory; back it up and initialize a new demo cluster instead.
