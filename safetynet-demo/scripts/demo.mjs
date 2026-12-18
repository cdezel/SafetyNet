import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { userInfo } from 'node:os';

const isWin = process.platform === 'win32';
const exe = (name) => (isWin ? `${name}.exe` : name);
const root = fileURLToPath(new URL('../',import.meta.url));
const runtime = path.join(root,'.runtime');
const data = path.join(root,'.local-db');
mkdirSync(runtime,{recursive:true});
const winCandidates = [];
if (isWin) {
  const pgRoot = path.join(process.env.ProgramFiles || 'C:\\Program Files','PostgreSQL');
  if (existsSync(pgRoot)) {
    for (const entry of readdirSync(pgRoot).sort((a,b)=>(parseInt(b,10)||0)-(parseInt(a,10)||0))) {
      winCandidates.push(path.join(pgRoot,entry,'bin'));
    }
  }
}
const candidates = [process.env.POSTGRES_BIN?.trim(),...winCandidates,'/Applications/Postgres.app/Contents/Versions/latest/bin','/opt/homebrew/opt/postgresql@17/bin','/opt/homebrew/opt/postgresql@18/bin','/usr/lib/postgresql/17/bin','/usr/lib/postgresql/16/bin'];
const probe = spawnSync(exe('pg_config'),['--bindir'],{encoding:'utf8'});
if (probe.status === 0) candidates.push(probe.stdout.trim());
const bin = candidates.find(dir=>dir && existsSync(path.join(dir,exe('pg_ctl'))));
if (!bin) {console.error('PostgreSQL binaries were not found. Install PostgreSQL with PostGIS or set POSTGRES_BIN. See README.md.');process.exit(1);}
const run = (name,args) => {
  const result = spawnSync(path.join(bin,exe(name)),args,{encoding:'utf8',env:{...process.env,PGPASSWORD:'',PGPASSFILE:path.join(runtime,'unused-pgpass')}});
  if (result.status !== 0) throw new Error(`${name} failed:\n${result.stderr || result.stdout || result.error?.message}`);
  return result.stdout;
};
const portFile = path.join(runtime,'database-port');
const ownerFile = path.join(runtime,'database-owner');
let startedHere = false, child, stopping = false;
let databasePort, owner;
function stop() {
  if (stopping) return;
  stopping = true;
  if (child && child.exitCode === null) child.kill('SIGTERM');
  if (startedHere) {
    try {run('pg_ctl',['-D',data,'-m','fast','-w','stop']);console.log('Demo PostgreSQL stopped. Demo records are saved in .local-db/.');}
    catch(error){console.error(error.message);process.exitCode=1;}
  }
}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
try {
  if (!existsSync(path.join(data,'PG_VERSION'))) {
    databasePort = process.env.DEMO_PGPORT || '55439';
    if (!/^\d{4,5}$/.test(databasePort) || Number(databasePort)>65535) throw new Error('DEMO_PGPORT must be a valid port.');
    owner = userInfo().username;
    console.log('Preparing an isolated PostgreSQL database inside safetynet-demo/.local-db/…');
    run('initdb',['-D',data,'-U',owner,'-A','trust','--encoding=UTF8','--no-locale']);
    writeFileSync(portFile,databasePort);writeFileSync(ownerFile,owner);
  } else {
    if (!existsSync(portFile) || !existsSync(ownerFile)) throw new Error('Demo database metadata is missing. See README.md; no existing database was modified.');
    databasePort = readFileSync(portFile,'utf8').trim();owner=readFileSync(ownerFile,'utf8').trim();
  }
  // Never adopt another running instance: another demo window owns its lifecycle.
  const status = spawnSync(path.join(bin,exe('pg_ctl')),['-D',data,'status']);
  if (status.status === 0) throw new Error('This demo database is already running. Use its existing app window or stop that demo first.');
  const pgOpts = isWin
    ? `-h 127.0.0.1 -p ${databasePort}`
    : `-h 127.0.0.1 -p ${databasePort} -k ${JSON.stringify(runtime)}`;
  run('pg_ctl',['-D',data,'-l',path.join(runtime,'postgres.log'),'-o',pgOpts,'-w','start']);
  startedHere = true;
  const base = ['-h','127.0.0.1','-p',databasePort,'-U',owner];
  const ready = path.join(runtime,'seeded');
  if (!existsSync(ready)) {
    const exists = run('psql',[...base,'-d','postgres','-X','-w','-Atc',"SELECT 1 FROM pg_database WHERE datname='safetynet_demo'"]).trim();
    if (!exists) run('createdb',[...base,'safetynet_demo']);
    const initialized = run('psql',[...base,'-d','safetynet_demo','-X','-w','-Atc',"SELECT 1 FROM pg_namespace WHERE nspname='safetynet_dataad'"]).trim();
    if (!initialized) run('psql',[...base,'-d','safetynet_demo','-X','-w','-v','ON_ERROR_STOP=1','-f',path.join(root,'db/schema.sql')]);
    const populated = run('psql',[...base,'-d','safetynet_demo','-X','-w','-Atc','SELECT count(*) FROM safetynet_dataad.household']).trim();
    if (populated === '0') run('psql',[...base,'-d','safetynet_demo','-X','-w','-v','ON_ERROR_STOP=1','-f',path.join(root,'db/seed.sql')]);
    writeFileSync(ready,'Fictional demonstration data loaded.\n');
  }
  const needsHazards = run('psql',[...base,'-d','safetynet_demo','-X','-w','-Atc',
    "SELECT to_regclass('safetynet_dataad.hazard_zone') IS NULL OR to_regclass('safetynet_dataad.v_household_hazard_risk') IS NULL"]).trim() === 't';
  if (needsHazards) {
    console.log('Upgrading the saved demo database with hazard zones; existing records are preserved.');
    run('psql',[...base,'-d','safetynet_demo','-X','-w','-v','ON_ERROR_STOP=1','-f',path.join(root,'db/migrations/001_add_hazard_zones.sql')]);
  }
  run('psql',[...base,'-d','safetynet_demo','-X','-w','-v','ON_ERROR_STOP=1','-f',path.join(root,'db/seed-hazards.sql')]);
  const needsAuth = run('psql',[...base,'-d','safetynet_demo','-X','-w','-Atc',
    "SELECT to_regclass('safetynet_dataad.user_account') IS NULL OR to_regclass('safetynet_dataad.user_session') IS NULL OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='safetynet_dataad' AND table_name='barangay_official' AND column_name='password_hash')"]).trim() === 't';
  if (needsAuth) {
    console.log('Upgrading the saved demo database to the 12-table auth schema; existing records are preserved.');
    run('psql',[...base,'-d','safetynet_demo','-X','-w','-v','ON_ERROR_STOP=1','-f',path.join(root,'db/migrations/002_add_auth_tables.sql')]);
  }
  run('psql',[...base,'-d','safetynet_demo','-X','-w','-v','ON_ERROR_STOP=1','-f',path.join(root,'db/seed-auth.sql')]);
  console.log(`Demo database ready on 127.0.0.1:${databasePort}. Your other databases are unchanged.`);
  console.log('Demo accounts: admin / Admin123! (Administrator) · responder / Responder123! (Responder)');
  child=spawn(process.execPath,[path.join(root,'server.mjs')],{stdio:'inherit',env:{...process.env,
    DATABASE_URL:'',PGHOST:'127.0.0.1',PGPORT:databasePort,PGUSER:owner,PGDATABASE:'safetynet_demo',PGPASSWORD:'',
    SAFETYNET_DEMO:'1',PGPASSFILE:path.join(runtime,'unused-pgpass')}});
  child.on('exit',code=>{stop();process.exitCode=code || process.exitCode || 0;});
  child.on('error',error=>{console.error(error.message);stop();process.exitCode=1;});
} catch(error){console.error(error.message);stop();process.exitCode=1;}
