# Local Hosting Guide — SafetyNet (Windows)

Run the **SafetyNet** web app locally with PostgreSQL + PostGIS. No code editor (like VS Code) needed.

---

## Step 1: Extract the Project (ZIP File)

1. Locate the submitted `SafetyNet` `.zip` file.
2. Right-click the `.zip` file → **Extract All…** → choose a regular folder (such as `Documents` or `Desktop`) and click **Extract**.
   *(Do **not** open or run commands from inside the `.zip` preview window — always use the extracted `SafetyNet` folder.)*

> **Optional — Getting the project from GitHub instead:** Open [github.com/cdezel/SafetyNet](https://github.com/cdezel/SafetyNet) and click **Code → Download ZIP** (then extract it as above), **or** if Git is installed, open PowerShell where you want the folder and run:
> ```powershell
> git clone https://github.com/cdezel/SafetyNet.git
> ```

---

## Step 2: Install Two Programs (One-Time)

1. **Node.js (v22.21 or newer)**
   - Download the **LTS** installer from [nodejs.org](https://nodejs.org/) and install with default settings.
2. **PostgreSQL + PostGIS** *(the database and map engine)*
   1. Go to [postgresql.org/download/windows](https://www.postgresql.org/download/windows/) → click **Download the installer** → pick the latest Windows version.
   2. Run the installer with default settings. When asked, set a **password** you will remember (this is your `postgres` password).
   3. On the last screen, keep **Launch Stack Builder** checked → click **Finish**.
   4. In Stack Builder: select your PostgreSQL server → **Next** → expand **Spatial Extensions** → check **PostGIS Bundle** (matching your PostgreSQL version) → **Next** → install with defaults.

---

## Step 3: Open PowerShell in the App Folder

1. Open **File Explorer** and go into the extracted `SafetyNet` folder → `safetynet-demo`.
2. Click the **address bar** at the top, type `powershell`, and press **Enter** *(or right-click an empty spot → **Open in Terminal**)*.

> **Important:** Do **not** open PowerShell as Administrator (PostgreSQL blocks running from an Admin window).

---

## Option 1: Quick Start — Built-in Demo Mode (Recommended)

Easiest way to start. Automatically sets up a private sample database with demo records and logins — no pgAdmin setup needed.

1. Open **PowerShell** inside `safetynet-demo` (see above) and run:
   ```powershell
   npm install
   npm run demo
   ```
   *(You only need `npm install` once. Next time, just run `npm run demo`.)*
2. Keep PowerShell open and open **http://127.0.0.1:3000** in your browser (Map: **http://127.0.0.1:3000/#map**).
3. Sign in with a demo account:

   | Role | Username | Password |
   | --- | --- | --- |
   | Administrator (full access) | `admin` | `Admin123!` |
   | Responder (field & shelter ops) | `responder` | `Responder123!` |

- **Stop:** Press `Ctrl + C` in PowerShell. Your changes stay saved.
- **Reset sample data:** Stop the app, delete the `.local-db` and `.runtime` folders inside `safetynet-demo`, then run `npm run demo` again.

---

## Option 2: Use Your Own Database in pgAdmin (For SQL & DBA Tasks)

Use this if you want to inspect tables, run SQL queries, or make backups in **pgAdmin 4** (installed automatically with PostgreSQL).

### 1. Create and load the database in pgAdmin 4
1. Open **pgAdmin 4** from the Windows Start Menu.
2. In the left panel, expand **Servers → PostgreSQL** and enter your `postgres` password.
3. Right-click **Databases → Create → Database…**, type `safetynet_dataad`, and click **Save**.
4. Right-click `safetynet_dataad` → **Query Tool**.
5. Click the **Open File** (folder icon), open `safetynet_dataad_postgres.sql` (in the project root), and click **Execute (▶ / F5)**.
6. Repeat with `safetynet_dataad_demo.sql` and click **Execute (▶ / F5)**.

### 2. Add your password to `.env`
Open **PowerShell** inside `safetynet-demo` and run:
```powershell
copy .env.example .env
notepad .env
```
In Notepad, type your PostgreSQL password after `PGPASSWORD=`, press `Ctrl + S` to save, and close Notepad.

### 3. Start the app
In the same PowerShell window, run:
```powershell
npm install
npm start
```
Open **http://127.0.0.1:3000** and create your first Administrator account on the setup screen.

---

## Optional Checks

- **Run app tests:** In PowerShell inside `safetynet-demo`, run `npm test`.
- **Backup / Restore (pgAdmin 4):** Right-click `safetynet_dataad` → **Backup…** (Format: Custom) to save a `.backup` file. To restore, create a new database, right-click it → **Restore…**, and pick that file.
- **Verify database (`psql`):** Open **SQL Shell (psql)** from the Start Menu, press Enter for defaults until `Database` (type `safetynet_dataad`), enter your password, then run:
  ```sql
  \i 'C:/path/to/SafetyNet/safetynet_dataad_verify.sql'
  ```
  *(Use forward slashes `/` in the path. Expect `PASS: ...` at the end.)*

---

## Troubleshooting

- **`npm` is not recognized:** Close PowerShell and open a new one after installing Node.js.
- **"Cannot run as Administrator":** Close the Admin window and open a normal PowerShell window.
- **PostgreSQL binaries not found:** Run `$env:POSTGRES_BIN="C:\Program Files\PostgreSQL\17\bin"; npm run demo` *(change `17` to your installed version)*.
- **Port `3000` already in use:** Run `$env:PORT=3001; npm run demo` *(or `npm start`)*, then open `http://127.0.0.1:3001`.
- **Can't connect in Option 2:** Check `PGPASSWORD` and `PGPORT` (usually `5432`) in `.env`, and make sure PostgreSQL is running.
- **Map background is blank:** Street tiles need internet; markers, hazard zones, and tables still work offline.

---

## macOS / Linux Notes
- **Extract:** Double-click the `.zip` file on macOS (or run `unzip SafetyNet*.zip` on Linux), or clone via `git clone https://github.com/cdezel/SafetyNet.git`.
- **Install:** Node.js 22.21+ and [Postgres.app](https://postgresapp.com/) (macOS, includes PostGIS) or `sudo apt install postgresql postgis` (Ubuntu/Debian).
- **Quick Start:** Open Terminal in `safetynet-demo` and run `npm install && npm run demo`.
- **Option 2:** Run `cp .env.example .env`, set `PGUSER` (your Mac username for Postgres.app, blank `PGPASSWORD`), load the two `.sql` files in pgAdmin or `psql`, then run `npm start`.
