# SafetyNet PostgreSQL Database Study Guide

This guide prepares you to explain and demonstrate the simplified nine-table SafetyNet database for Database Administration. Study the purpose of each table first, then follow one household through safety reporting and evacuation. After that, learn how the SQL enforces rules and produces reports.

The project is **SafetyNet: Mobile-Based Household Safety Tracking and Evacuation Management System for Barangay Batasan Hills, Quezon City**. This DataAd implementation is the supporting database prototype. The mobile application and broader Capstone features are later development work.

## Study order and files

| Order | File | What to learn |
|---|---|---|
| 1 | [Database structure](safetynet_dataad_postgres.sql) | The nine tables, keys, constraints, indexes, and views. |
| 2 | [Demonstration](safetynet_dataad_demo.sql) | How sample records connect and how the reports behave. |
| 3 | [Setup and administration notes](SAFETYNET_DATAAD_POSTGRES.md) | How to run the scripts, back up the database, and explain current limits. |
| 4 | [Verification](safetynet_dataad_verify.sql) | How valid behavior and rejected operations are checked. This file uses a `psql` command on its first line. |

Use these suggested study sessions. The times are a starting point; repeat any session you cannot yet explain aloud.

| Session | Time | Goal |
|---|---|---|
| 1 | 20 minutes | Explain the scope and all nine tables without reading the SQL. |
| 2 | 25 minutes | Trace the relationships and explain the column types and keys. |
| 3 | 25 minutes | Explain the constraints and three partial unique indexes. |
| 4 | 30 minutes | Understand the views and spatial queries. |
| 5 | 30 minutes | Predict demo results and answer the practice questions. |

If you have only 30 minutes, focus on the table map, the three partial unique indexes, the expected demo results, and the presentation answers near the end.

## The problem the database solves

The database answers three central questions:

1. Which households and residents are registered?
2. What is each household's latest reported safety status for a particular disaster?
3. Who is checked into each activated evacuation center, and how much capacity remains?

These questions explain why the design keeps household records, disaster events, status reports, and individual evacuation admissions separate.

The DataAd scope includes household profiling, event-specific safety reports, evacuation records, PSGC references, and PostGIS location queries. Hazard polygons, offline QR synchronization, household accounts, family-level relief distribution, and a complete mobile interface are deferred. Inventory management was removed from the broader proposal.

**Explain it aloud:** “Our DataAd project implements the core database of SafetyNet. It registers households and residents, preserves household safety reports per disaster, and tracks individual evacuation admissions and shelter occupancy.”

## The nine tables

| Table | One row represents | Main relationships | Why it exists |
|---|---|---|---|
| `barangay` | One barangay reference record. | Its `psgc_code` is referenced by households, officials, events, and centers. | Gives records a consistent administrative reference. |
| `household` | One registered physical household. | Belongs to a barangay; has residents and safety reports. | Stores the address, zone, dwelling materials, and location once. |
| `resident` | One individual household member. | Belongs directly to a household; can have many admissions over time. | Stores personal and vulnerability information. |
| `barangay_official` | One personnel record. | Belongs to the barangay; is referenced by reports and admissions. | Identifies the official attributed to an encoded record. |
| `disaster_event` | One disaster or drill. | Has household reports and center activations. | Separates the history of different events. |
| `household_status_report` | One household status report for an event at a particular time. | References a household, event, and official. | Preserves successive reported statuses. |
| `evacuation_center` | One permanent shelter facility. | Belongs to the barangay; can have many activations over time. | Stores the facility name, address, capacity, and location. |
| `center_activation` | One opening of a shelter for an event. | References a center and event; receives admissions. | Separates the facility from its use during a disaster. |
| `evacuee_checkin` | One admission episode for one resident. | References an activation, resident, and official. | Records arrival and departure without deleting the admission history. |

### Household and resident

A household contains individual residents. The resident's `household_id` identifies which household they belong to.

Dwelling materials belong in `household.housing_materials` because residents share the dwelling. Medical needs belong in `resident` because household members can have different needs. Several distinct family units may share a dwelling; this simplified database does not yet represent those family groupings.

### Disaster and safety report

A household's safety status can change during a disaster and differ between disasters. It therefore belongs in `household_status_report`, together with `event_id` and `reported_at`.

For example, household 1 has a `NEEDS_RESCUE` report at 08:10 and a `SAFE` report at 08:30 for event 1. Both rows remain stored. The reporting view chooses the later report. Event 2 starts with no report for that household, so it appears as `UNACCOUNTED_FOR` for that event.

### Center and activation

`evacuation_center` answers “Which facility is this?” `center_activation` answers “When was this facility opened, and for which event?”

One center can serve different disasters over time. It can also close and reopen during the same event, producing a new activation. The partial unique index allows only one activation without a closing time per center.

### Resident and check-in

Admissions are per resident because some household members may evacuate while others stay elsewhere. One member's admission does not automatically mark the whole household safe.

Each admission episode has its own `checkin_id`. Checkout fills in `checked_out_at`. A later admission creates another row, preserving the earlier episode.

**Check your understanding:** Trace an admission back through `evacuee_checkin → center_activation → disaster_event`. Then trace the admitted person through `evacuee_checkin → resident → household`.

## Reading a table definition

Consider this part of the actual script:

```sql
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
```

| SQL part | Meaning in this database |
|---|---|
| `CREATE TABLE resident` | Creates a table named `resident`. |
| `BIGINT` | A large whole-number type used for record identifiers. |
| `GENERATED ALWAYS AS IDENTITY` | PostgreSQL generates the identifier when an insert omits it. Do not normally supply your own ID. |
| `PRIMARY KEY` | Uniquely identifies a row and disallows a null key. |
| `REFERENCES household(household_id)` | Requires a non-null household reference to match an existing household. |
| `NOT NULL` | Requires a value; for text, it does not by itself reject an empty string. |
| `VARCHAR(150)` | Text with a maximum of 150 characters. |
| `DATE` | A calendar date without a time. |
| `BOOLEAN` | A true or false value; these flags also use `NOT NULL` to exclude an unknown value. |
| `DEFAULT FALSE` | Supplies false when the insert omits the column. |
| `TEXT` | Text without a declared character limit. |

`NULL` means a missing or unknown value. Use `IS NULL` to test for it. In this design, a null `checked_out_at` specifically means that no checkout has been recorded.

Other types to recognize:

- `CHAR(10)` stores the fixed-length PSGC identifier as text. Codes are identifiers, not quantities to add or average.
- `TIMESTAMPTZ` stores a time instant. The session timezone controls how it is displayed; the demo uses `Asia/Manila`.
- `GEOGRAPHY(Point, 4326)` stores a geographic point using the WGS 84 reference system.

### Primary key and foreign key

`resident.resident_id` identifies the resident. `resident.household_id` links the resident to a household. Multiple residents may share the same household ID; their resident IDs remain distinct.

A foreign key checks that the referenced row exists. It does not prove that two different resident rows are not the same real person. The present design has no comprehensive resident deduplication process.

PostgreSQL documents the behavior of primary keys, foreign keys, nulls, and checks in its [constraints guide](https://www.postgresql.org/docs/current/ddl-constraints.html).

## Setup statements and transactions

The setup begins with:

```sql
BEGIN;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA safetynet_dataad;
SET LOCAL search_path = safetynet_dataad, public, extensions;
SET LOCAL TIME ZONE 'Asia/Manila';
REVOKE ALL ON SCHEMA safetynet_dataad FROM PUBLIC;
```

`BEGIN` starts a transaction. `COMMIT` saves its changes; `ROLLBACK` discards transactional changes. The setup groups its definitions into one transaction so that an error can be rolled back rather than leaving a partially created schema.

PostGIS adds spatial types and functions to PostgreSQL. It must be installed on the server before `CREATE EXTENSION` can enable it in the database.

A database is the database you connect to. A schema is a namespace inside it. In this project, both are named `safetynet_dataad`, but they are different objects. The qualified name `safetynet_dataad.resident` means the `resident` table inside that schema.

`search_path` lets SQL find tables and functions without repeating their schema names. `SET LOCAL` lasts until the transaction ends. In a new Query Tool session, either qualify table names or set the path again:

```sql
SET search_path = safetynet_dataad, public, extensions;
SET TIME ZONE 'Asia/Manila';
```

`PUBLIC` means every database role. Revoking schema access from `PUBLIC` is a starting restriction; it does not implement the planned administrator and encoder roles. The official table's `position` column also does not grant database privileges.

## Rules enforced by the database

### Checks and required relationships

| Rule | SQL mechanism | Example of a rejected operation |
|---|---|---|
| Coverage is limited to Batasan Hills. | `CHECK (psgc_code = '1381300139')` on `barangay`. | Inserting another barangay code. |
| References must exist. | Foreign keys, combined with `NOT NULL` for required links. | Adding a resident to household 999 when that household does not exist. |
| Capacity must be positive. | `CHECK (capacity > 0)` and `NOT NULL`. | Setting capacity to 0. |
| End times cannot precede their corresponding start times. | Checks comparing two columns in the same row. | Setting checkout before check-in. |
| Reports use a controlled status list. | `CHECK (safety_status IN (...))`. | Inserting `UNKNOWN` as a stored safety status. |

The allowed stored statuses are `SAFE`, `NEEDS_ASSISTANCE`, `NEEDS_RESCUE`, and `EVACUATED`. `UNACCOUNTED_FOR` is produced by the view when no report exists for that household and event.

This date rule permits an ongoing admission or a valid completed admission:

```sql
CHECK (
    checked_out_at IS NULL
    OR checked_out_at >= checked_in_at
)
```

It compares timestamps in the admission row. It does not compare the admission with the activation's opening and closing times in another table.

### The three partial unique indexes

A normal index helps PostgreSQL locate rows. A unique index also rejects duplicate indexed keys. A **partial** index includes only rows matching its `WHERE` condition. [PostgreSQL partial indexes](https://www.postgresql.org/docs/current/indexes-partial.html)

| Index | Rows it includes | Rule it enforces |
|---|---|---|
| `resident_one_head_per_household` | Residents whose `is_household_head` is true. | At most one designated head per household. |
| `center_one_open_activation` | Activations whose `closed_at` is null. | At most one open activation per center. |
| `resident_one_active_admission` | Admissions whose `checked_out_at` is null. | At most one active admission per resident across all centers. |

Study the last one carefully:

```sql
CREATE UNIQUE INDEX resident_one_active_admission
    ON evacuee_checkin(resident_id)
    WHERE checked_out_at IS NULL;
```

A resident with one active admission cannot receive another. Once checkout is recorded, that row no longer satisfies the index condition, so a new active admission is allowed. The completed row remains in the table.

This restriction applies even if two users attempt simultaneous active admissions. It does not reject overlapping historical intervals when both rows already have checkout times.

The household-head rule means **at most one**, not exactly one. Zero designated heads is allowed.

### Other indexes

The composite status index starts with `household_id` and `event_id`, then orders by reporting time and report ID. It supports finding a household's latest report for an event.

Foreign-key columns have additional ordinary indexes to support lookups. PostgreSQL automatically indexes primary keys, but does not automatically add an index to every referencing foreign-key column.

GiST indexes on the two location columns support compatible spatial searches. An index can help a query; PostgreSQL may still choose a sequential scan when the table is small.

## Understanding the reporting views

A regular view stores a query definition. Selecting from it calculates results from the underlying tables. These three views do not add three business tables to the design.

### Household member count

Start with the simplest view:

```sql
SELECT h.household_id, h.address, COUNT(r.resident_id) AS member_count
FROM household AS h
LEFT JOIN resident AS r ON r.household_id = h.household_id
GROUP BY h.household_id;
```

`h` and `r` are short table aliases. The join connects residents to their household. `LEFT JOIN` retains households that have no residents. `GROUP BY` collects each household's joined rows, and `COUNT(r.resident_id)` counts actual residents.

For an empty household, `COUNT(r.resident_id)` returns zero because it ignores nulls. `COUNT(*)` would count the unmatched placeholder row and incorrectly return one in this query.

Calculating the member count avoids maintaining a second total every time residents are added or removed.

### Latest household status for an event

The status view first joins each household to events with the same PSGC code. For each household/event pair, it looks up the latest matching report:

```sql
LEFT JOIN LATERAL (
    SELECT sr.safety_status, sr.reported_at, sr.official_id, sr.remarks
    FROM household_status_report AS sr
    WHERE sr.household_id = h.household_id
      AND sr.event_id = e.event_id
    ORDER BY sr.reported_at DESC, sr.report_id DESC
    LIMIT 1
) AS latest ON TRUE
```

Read this in order:

1. `LATERAL` lets the inner query refer to the current outer household `h` and event `e`.
2. The two conditions find reports for exactly that household and event.
3. `DESC` puts the most recent reporting time first.
4. If times tie, the larger report ID comes first.
5. `LIMIT 1` returns the chosen report.
6. `LEFT JOIN` retains the household/event pair even when the inner query returns no row. `ON TRUE` adds no further matching condition.

The outer query then uses:

```sql
COALESCE(latest.safety_status, 'UNACCOUNTED_FOR')
```

`COALESCE` returns the first non-null argument. A missing report therefore displays `UNACCOUNTED_FOR`. It does not mean the household is confirmed unsafe.

The view uses the current household registry. It does not reconstruct which households existed at a past date. PostgreSQL explains joins and `LATERAL` in its [table expressions guide](https://www.postgresql.org/docs/current/queries-table-expressions.html).

### Shelter occupancy

The occupancy view joins each activation to its center and admissions. This expression counts admissions without a recorded checkout:

```sql
COUNT(ci.checkin_id) FILTER (WHERE ci.checked_out_at IS NULL)
```

`FILTER` restricts which rows enter the aggregate. Counting `checkin_id` keeps a center with no admissions at zero even though the `LEFT JOIN` produces an unmatched row.

**Remaining capacity = center capacity − current occupancy.**

The `CASE` expression labels an activation `CLOSED` if it has a closing time, otherwise `FULL` when occupancy reaches or exceeds capacity, otherwise `OPEN`.

This view reports occupancy per activation. It does not automatically reject an admission when capacity is reached. Negative remaining capacity exposes an overcapacity condition.

## PostGIS and PSGC

PSGC identifies the administrative area. PostGIS stores and queries geographic locations. A PSGC code does not tell the database where a particular dwelling is located.

The demonstration constructs a point this way:

```sql
ST_SetSRID(ST_MakePoint(121.0950, 14.6950), 4326)::geography
```

| Part | Meaning |
|---|---|
| `ST_MakePoint(121.0950, 14.6950)` | Constructs a point with longitude first and latitude second. |
| `ST_SetSRID(..., 4326)` | Labels those coordinates with the WGS 84 reference system; it does not transform them from another system. |
| `::geography` | Casts the point to the geographic type used by the location column. |

For two geography values, `ST_DWithin(h.location, c.location, 2000)` asks whether they are within 2,000 meters. `ST_Distance` calculates their geographic distance. [PostGIS distance documentation](https://postgis.net/docs/ST_DWithin.html)

The demo's nearby-shelter query also filters for the selected event, an open activation, and positive remaining capacity. It then orders results by distance.

The sample points and shelters are fictional. Geographic proximity does not determine a safe walking or driving route. The current design has no hazard polygons or route analysis.

## Walk through the demonstration

Run the structure script once in a new database, then run the demo once. The demo expects fresh identity sequences. Do not repeatedly run all its inserts against the same populated database.

The demo creates two households, three residents, one official, two events, two reports, two centers, two activations, and two admissions. The setup has already inserted the barangay.

| Stage | What happens | What you should predict |
|---|---|---|
| Registration | Residents A and B belong to household 1; C belongs to household 2. | Member counts are 2 and 1. |
| Safety reporting | Household 1 receives `NEEDS_RESCUE`, then `SAFE`, for event 1. | Latest event 1 status is `SAFE`; both reports remain. |
| Missing report | Household 2 receives no reports. | Its status is `UNACCOUNTED_FOR` for both events. |
| Separate event | Event 2 has no reports at all. | Both households are `UNACCOUNTED_FOR` for event 2. |
| Admission | Residents A and B enter Shelter A, whose capacity is 2. | Occupancy is 2, remaining capacity 0, status `FULL`. |
| Empty center | Shelter B has an activation but no admissions. | Occupancy is 0, remaining capacity 10, status `OPEN`. |
| Checkout | Resident A receives a checkout time. | Shelter A becomes occupancy 1, remaining capacity 1, status `OPEN`. |

**Important when repeating queries:** the last part of the demo performs checkout. After the entire file finishes, Shelter A has **one active occupant**. The earlier two-occupant result describes the state before that update.

The nearby-shelter query runs before checkout, so it returns only Shelter B, approximately 617.6 meters from household 1. Run it again after the whole demo and both centers have available space.

### Read-only practice queries

These queries assume the demo has finished. They do not change records.

```sql
SET search_path = safetynet_dataad, public, extensions;

-- 1. List each resident with their household address.
SELECT r.full_name, h.address
FROM resident AS r
JOIN household AS h ON h.household_id = r.household_id
ORDER BY r.resident_id;

-- 2. Read the complete status-report history for household 1 in event 1.
SELECT safety_status, reported_at, remarks
FROM household_status_report
WHERE household_id = 1 AND event_id = 1
ORDER BY reported_at, report_id;

-- 3. Find households without a report for event 1.
SELECT household_id, address
FROM v_household_event_status
WHERE event_id = 1 AND safety_status = 'UNACCOUNTED_FOR';

-- 4. List residents who have no recorded checkout.
SELECT r.full_name, c.name AS center_name, ci.checked_in_at
FROM evacuee_checkin AS ci
JOIN resident AS r ON r.resident_id = ci.resident_id
JOIN center_activation AS a ON a.activation_id = ci.activation_id
JOIN evacuation_center AS c ON c.center_id = a.center_id
WHERE ci.checked_out_at IS NULL;

-- 5. Find open activations with available capacity for event 1.
SELECT center_name, current_occupancy, remaining_capacity
FROM v_center_occupancy
WHERE event_id = 1 AND closed_at IS NULL AND remaining_capacity > 0
ORDER BY center_id;
```

Expected results: query 1 returns three residents; query 2 returns two reports; query 3 returns household 2; query 4 returns Demo Resident B in Demo Shelter A; query 5 returns both shelters with remaining capacities 1 and 10.

### Practice a rejected duplicate admission

Run these steps in a practice database after the demo. Resident 2 still has an active admission in Shelter A, so the attempted admission to activation 2 should fail.

```sql
BEGIN;

INSERT INTO safetynet_dataad.evacuee_checkin
    (activation_id, resident_id, official_id)
VALUES (2, 2, 1);
```

After observing the unique-index error, execute this **as a separate command** to clear the failed transaction:

```sql
ROLLBACK;
```

Explain which index rejected the insert and why the existing admission remains. The verification file automates checks like this and rolls back its test-row changes. Generated identity values may still advance, so gaps in IDs are normal.

## Database administration and current limits

The design reduces repeated data: residents reference a household; activations reference a center and event; reports reference a household and event. Derived counts avoid maintaining duplicate totals. These choices help avoid update inconsistencies, but a formal normal-form claim still requires examining the attributes and functional dependencies.

Distinguish what exists from what still needs implementation:

| Topic | Current behavior |
|---|---|
| Referential integrity | Required foreign keys reject missing referenced records. Referenced records cannot be deleted while those references remain. |
| Report history | Inserting new reports preserves history by workflow convention. The script does not prohibit an authorized owner from updating or deleting reports. |
| Admission uniqueness | A partial unique index prevents multiple admissions without checkout for the same resident. |
| Capacity | Views calculate availability; strict admission limits are not enforced. |
| Opening and closing | Same-row time sequences are checked; admission into a closed activation is not yet blocked. Closing does not automatically check everyone out. |
| Access control | Public schema access is revoked. Named user roles, grants, and application authentication remain to be implemented. |
| Accountability | `official_id` identifies the attributed personnel record. It does not authenticate the person executing SQL or provide a full audit log. |
| Backup and recovery | Backup and restoration were exercised during initial verification. Ongoing scheduling, retention, and access management are separate tasks. |

The core backup commands are:

```sh
pg_dump -Fc -d safetynet_dataad -f safetynet_dataad.backup
createdb safetynet_dataad_restored
pg_restore --no-owner --no-privileges \
  -d safetynet_dataad_restored safetynet_dataad.backup
```

`pg_dump` exports a custom-format backup. `pg_restore` loads it into the new database. The destination server needs PostGIS installed. The shown restore omits original ownership and privileges, so role setup is handled separately.

A backup should be checked by restoring it and verifying its records and reports. Restoring is how you demonstrate that the backup can actually be used.

## Presentation questions and model answers

Try answering aloud before reading the suggested wording.

| Question | Suggested answer |
|---|---|
| Why nine tables? | They cover the registry, event-specific household safety reporting, and evacuation history while deferring the larger Capstone modules. |
| Why not store safety status directly in `household`? | A household's status changes over time and between events. Separate report rows preserve that history. |
| Why separate a center from its activation? | The center is the permanent facility; an activation records its use for a particular disaster and opening period. |
| Why record admissions per resident? | Household members may evacuate separately. Individual records support accurate occupancy. |
| How do you prevent two simultaneous active admissions? | A unique index covers `resident_id` only for admissions with no checkout time. |
| Why calculate occupancy instead of storing it? | Counting active admissions avoids a separate total becoming inconsistent after an arrival or departure. |
| Does `UNACCOUNTED_FOR` mean confirmed danger? | No. It means no safety report is recorded for the household in that event. |
| Why keep `birthdate` instead of a stored senior flag? | Age changes over time. We can calculate age as of the relevant date from birthdate. |
| What is the difference between PSGC and PostGIS? | PSGC identifies the administrative area; PostGIS supports storing and querying locations. |
| Does the database prevent shelter overcrowding? | It reports occupancy and available capacity. Rejecting admissions at capacity still needs a controlled transaction or admission workflow. |
| Are the official records login accounts? | No. They are personnel records. Authentication and database privileges are separate. |
| Is the full Capstone implemented? | This version implements the core database. The interface, hazard mapping, offline QR workflows, and family relief ledger remain broader Capstone work. |

### A short opening for your demonstration

“SafetyNet supports household safety tracking and evacuation management in Barangay Batasan Hills. For Database Administration, we narrowed the implementation to nine tables. I will demonstrate household registration, safety reports for separate disaster events, individual shelter admissions and checkout, and queries that calculate occupancy and nearby available shelters. I will also explain the constraints, indexes, and backup and recovery procedures.”

## Practice questions

1. Which table stores structural dwelling materials?
2. Which foreign key connects a resident to a household?
3. Which three records must exist before inserting a household safety report?
4. Household 1 is `SAFE` for event 1 but has no report for event 2. What appears for event 2?
5. Two reports have the same `reported_at`. How does the view select one?
6. A household currently has no designated head. Does its partial unique index reject that state?
7. A resident has a completed admission. Can the resident receive a new active admission?
8. A center has capacity 50 and 18 admissions without checkout. What is its remaining capacity?
9. What happens if an authorized user directly inserts a 51st active admission into a center with capacity 50?
10. Which two tables have location columns, and which coordinate comes first when constructing a point?
11. After the entire demo runs, how many residents are still admitted to Shelter A?
12. Why does the member-count view use `COUNT(r.resident_id)` instead of `COUNT(*)`?
13. Does a foreign key ensure that no two resident rows describe the same real person?
14. Does checking the checkout/check-in time order also prove the activation was open?
15. Why should a backup be restored during evaluation?

## Answer key

1. `household`, in `housing_materials`.
2. `resident.household_id` references `household.household_id`.
3. The referenced household, disaster event, and barangay official.
4. `UNACCOUNTED_FOR`; statuses do not carry between events.
5. It selects the larger `report_id` as the timestamp tie-breaker.
6. No. The rule permits zero or one head, but rejects two heads for the same household.
7. Yes. Only rows without checkout participate in the active-admission unique index.
8. 32 places.
9. The current schema permits it if the other constraints pass. The view shows occupancy 51, remaining capacity −1, and status `FULL`.
10. `household` and `evacuation_center`; longitude comes before latitude.
11. One: Demo Resident B. Demo Resident A has checked out.
12. It counts actual residents and returns zero for an empty household after the left join.
13. No. It checks the reference, not real-person uniqueness.
14. No. That is a separate cross-table rule still to be implemented.
15. To verify that the saved database can be recovered and that its records and reports remain correct.

## Final review checklist

- [ ] I can explain the narrowed DataAd scope in under one minute.
- [ ] I can name all nine tables and explain what one row in each represents.
- [ ] I can trace an admission to its resident, household, center, and disaster event.
- [ ] I can explain primary keys, foreign keys, `NOT NULL`, defaults, and checks.
- [ ] I can explain all three partial unique indexes.
- [ ] I can explain why safety reports are event-specific and why history is retained.
- [ ] I can explain all three views, including zero-member and zero-admission cases.
- [ ] I know that the final demo state has one active occupant in Shelter A.
- [ ] I can explain the difference between PSGC, geographic distance, and route safety.
- [ ] I can distinguish implemented constraints from planned admission and access controls.
- [ ] I can describe a backup, restoration, and verification sequence.
