# SafetyNet DataAd — Schema Visualization (12 Tables + 4 Views)

Updated schema visualization for [`safetynet_dataad_postgres.sql`](safetynet_dataad_postgres.sql) (`safetynet_dataad` PostgreSQL + PostGIS schema, scoped to Barangay Batasan Hills, PSGC `1381300139`).

---

## 1. Entity–Relationship Diagram (12 Tables)

```mermaid
erDiagram
    barangay {
        CHAR_10 psgc_code PK "CHECK = '1381300139'"
        VARCHAR_100 name "NOT NULL"
        VARCHAR_100 city_municipality "NOT NULL"
    }

    household {
        BIGINT household_id PK "IDENTITY"
        CHAR_10 psgc_code FK "NOT NULL"
        VARCHAR_100 zone_name
        TEXT address "NOT NULL"
        VARCHAR_200 housing_materials
        GEOGRAPHY location "Point SRID 4326, GiST"
    }

    resident {
        BIGINT resident_id PK "IDENTITY"
        BIGINT household_id FK "NOT NULL"
        VARCHAR_150 full_name "NOT NULL"
        DATE birthdate "Senior status derived"
        VARCHAR_30 contact_number
        BOOLEAN is_household_head "Partial UNIQUE per household"
        BOOLEAN is_pwd "DEFAULT FALSE"
        BOOLEAN is_pregnant "DEFAULT FALSE"
        BOOLEAN is_bedridden "DEFAULT FALSE"
        TEXT medical_notes
    }

    barangay_official {
        BIGINT official_id PK "IDENTITY"
        CHAR_10 psgc_code FK "NOT NULL"
        VARCHAR_150 full_name "NOT NULL"
        VARCHAR_100 position "NOT NULL"
    }

    disaster_event {
        BIGINT event_id PK "IDENTITY"
        CHAR_10 psgc_code FK "NOT NULL"
        VARCHAR_150 event_name "NOT NULL"
        VARCHAR_50 event_type "NOT NULL"
        TIMESTAMPTZ started_at "NOT NULL"
        TIMESTAMPTZ ended_at "CHECK >= started_at"
    }

    household_status_report {
        BIGINT report_id PK "IDENTITY"
        BIGINT household_id FK "NOT NULL"
        BIGINT event_id FK "NOT NULL"
        BIGINT official_id FK "NOT NULL"
        VARCHAR_30 safety_status "SAFE|NEEDS_ASSISTANCE|NEEDS_RESCUE|EVACUATED"
        TIMESTAMPTZ reported_at "NOT NULL, latest-report composite idx"
        TEXT remarks
    }

    evacuation_center {
        BIGINT center_id PK "IDENTITY"
        CHAR_10 psgc_code FK "NOT NULL"
        VARCHAR_150 name "NOT NULL"
        TEXT address "NOT NULL"
        INTEGER capacity "NOT NULL, CHECK > 0"
        GEOGRAPHY location "Point SRID 4326, GiST"
    }

    center_activation {
        BIGINT activation_id PK "IDENTITY"
        BIGINT center_id FK "NOT NULL, Partial UNIQUE open"
        BIGINT event_id FK "NOT NULL"
        TIMESTAMPTZ opened_at "NOT NULL"
        TIMESTAMPTZ closed_at "CHECK >= opened_at"
    }

    evacuee_checkin {
        BIGINT checkin_id PK "IDENTITY"
        BIGINT activation_id FK "NOT NULL"
        BIGINT resident_id FK "NOT NULL, Partial UNIQUE active"
        BIGINT official_id FK "NOT NULL"
        TIMESTAMPTZ checked_in_at "NOT NULL"
        TIMESTAMPTZ checked_out_at "CHECK >= checked_in_at"
    }

    hazard_zone {
        BIGINT hazard_id PK "IDENTITY"
        CHAR_10 psgc_code FK "NOT NULL"
        VARCHAR_150 zone_name "NOT NULL"
        VARCHAR_30 hazard_type "FAULT_LINE|FLOOD_CONTOUR"
        VARCHAR_20 risk_level "LOW|MODERATE|HIGH|CRITICAL"
        INTEGER buffer_meters "DEFAULT 0, >0 for FAULT_LINE"
        VARCHAR_200 source_note
        GEOGRAPHY geom "Geometry SRID 4326, NOT NULL, GiST"
    }

    user_account {
        BIGINT account_id PK "IDENTITY"
        BIGINT official_id FK "UNIQUE, NOT NULL (1-to-1)"
        VARCHAR_60 username "UNIQUE LOWER, 3-60 chars"
        TEXT password_hash "Salted scrypt, NOT NULL"
        VARCHAR_20 role "ADMIN|RESPONDER"
        BOOLEAN is_active "DEFAULT TRUE"
        TIMESTAMPTZ created_at "NOT NULL"
        TIMESTAMPTZ last_login_at
    }

    user_session {
        CHAR_64 session_hash PK "SHA-256 of HttpOnly cookie"
        BIGINT account_id FK "NOT NULL"
        CHAR_64 csrf_token "Per-session CSRF, NOT NULL"
        TIMESTAMPTZ created_at "NOT NULL"
        TIMESTAMPTZ expires_at "CHECK > created_at"
        TIMESTAMPTZ revoked_at "CHECK >= created_at"
    }

    barangay ||--o{ household : "contains"
    barangay ||--o{ barangay_official : "employs"
    barangay ||--o{ disaster_event : "experiences"
    barangay ||--o{ evacuation_center : "operates"
    barangay ||--o{ hazard_zone : "maps"

    household ||--o{ resident : "houses"
    household ||--o{ household_status_report : "tracked by"
    disaster_event ||--o{ household_status_report : "scopes"
    barangay_official ||--o{ household_status_report : "encodes"

    evacuation_center ||--o{ center_activation : "opens as"
    disaster_event ||--o{ center_activation : "triggers"

    center_activation ||--o{ evacuee_checkin : "admits"
    resident ||--o{ evacuee_checkin : "checks into"
    barangay_official ||--o{ evacuee_checkin : "records"
    barangay_official ||--o| user_account : "authenticates via"
    user_account ||--o{ user_session : "holds"
```

---

## 2. Derived Views & Spatial Queries (4 Views)

Views are saved queries and do not add to the ten business tables.

```mermaid
flowchart LR
    subgraph Tables["Base Tables (10)"]
        H["household"]
        R["resident"]
        DE["disaster_event"]
        SR["household_status_report"]
        EC["evacuation_center"]
        CA["center_activation"]
        CI["evacuee_checkin"]
        HZ["hazard_zone"]
    end

    subgraph Views["Derived Views (4)"]
        V1["v_household_member_count (member_count per household)"]
        V2["v_household_event_status (latest status or UNACCOUNTED_FOR)"]
        V3["v_center_occupancy (current_occupancy, remaining_capacity, OPEN/FULL/CLOSED)"]
        V4["v_household_hazard_risk (in_fault_buffer, in_flood_zone, highest_risk_level, matched_hazards)"]
    end

    H --> V1
    R --> V1

    H --> V2
    DE --> V2
    SR -->|"LATERAL latest reported_at, report_id"| V2

    CA --> V3
    EC --> V3
    CI -->|"WHERE checked_out_at IS NULL"| V3

    H -->|"location (Point)"| V4
    HZ -->|"ST_DWithin (FAULT_LINE) / ST_Intersects (FLOOD_CONTOUR)"| V4
```

---

## 3. Terminal-Friendly Overview (ASCII)

```text
                             ┌──────────────────────┐
                             │       barangay       │
                             │  PK: psgc_code       │
                             │  ('1381300139' only) │
                             └──────────┬───────────┘
         ┌───────────────────┬──────────┼──────────┬────────────────────┐
         ▼                   ▼          ▼          ▼                    ▼
┌─────────────────┐ ┌──────────────┐ ┌────────┐ ┌────────────────┐ ┌───────────────┐
│   hazard_zone   │ │  household   │ │disaster│ │   barangay_    │ │  evacuation_  │
│ PK: hazard_id   │ │PK: household │ │ _event │ │    official    │ │    center     │
│ geom (GiST)     │ │location(GiST)│ │PK:event│ │PK: official_id │ │location (GiST)│
│ FAULT / FLOOD   │ └──────┬───────┘ └───┬────┘ └───────┬────────┘ └───────┬───────┘
└────────┬────────┘        │             │              │                  │
         │          ┌──────┴──────┐      │     ┌────────┴────────┐         │
         │          ▼             │      │     │                 │         │
         │  ┌──────────────┐      │      │     │                 │         │
         │  │   resident   │      │      │     │                 │         │
         │  │PK:resident_id│      │      │     │                 │         │
         │  │[1 head/hh]*  │      │      │     │                 │         │
         │  └──────┬───────┘      │      │     │                 │         │
         │         │              ▼      ▼     ▼                 │         │
         │         │    ┌────────────────────────┐               │         │
         │         │    │ household_status_report│               │         │
         │         │    │ PK: report_id          │               │         │
         │         │    │ (append-only history)  │               │         │
         │         │    └────────────────────────┘               │         │
         │         │                     │                       │         │
         │         │                     └──────────────┐        │         │
         │         │                                    ▼        │         ▼
         │         │                          ┌──────────────────┴──────────────┐
         │         │                          │        center_activation        │
         │         │                          │  PK: activation_id              │
         │         │                          │  [1 open activation/center]*    │
         │         │                          └────────────────┬────────────────┘
         │         │                                           │
         │         └──────────────────────────┐                │
         │                                    ▼                ▼
         │                          ┌───────────────────────────────────┐
         │                          │          evacuee_checkin          │
         │                          │  PK: checkin_id                   │◄── official_id
         │                          │  [1 active admission/resident]*   │
         │                          └───────────────────────────────────┘
         │
         └─► Spatial join with household.location ──► v_household_hazard_risk

* Enforced by PostgreSQL partial unique indexes.
```

---

## 4. Key Indexes & Integrity Rules

| Category | Object | Table(s) | Purpose |
| --- | --- | --- | --- |
| **Partial Unique** | `resident_one_head_per_household` | `resident` | At most one `is_household_head = TRUE` per household |
| **Partial Unique** | `center_one_open_activation` | `center_activation` | At most one open activation (`closed_at IS NULL`) per center |
| **Partial Unique** | `resident_one_active_admission` | `evacuee_checkin` | At most one active check-in (`checked_out_at IS NULL`) per resident |
| **GiST Spatial** | `household_location_gist` | `household` | Fast distance/containment queries on `location` (`GEOGRAPHY(Point, 4326)`) |
| **GiST Spatial** | `evacuation_center_location_gist` | `evacuation_center` | Fast nearby-shelter distance queries on `location` |
| **GiST Spatial** | `hazard_zone_geom_gist` | `hazard_zone` | Fast `ST_DWithin` / `ST_Intersects` queries on `geom` (`GEOGRAPHY(Geometry, 4326)`) |
| **Composite B-Tree** | `household_status_latest_idx` | `household_status_report` | Accelerates `(household_id, event_id, reported_at DESC, report_id DESC)` latest-status lookup |
