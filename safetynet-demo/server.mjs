import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import pg from 'pg';
import {
  AppError,
  POSITION_TO_ROLE,
  ROLE_TO_POSITION,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createRateLimiter,
  formatSessionCookie,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  parseCookies,
  validatePassword,
  validatePosition,
  validateRole,
  validateUsername,
  verifyPassword
} from './auth.mjs';

export { AppError };

const root = new URL('./', import.meta.url);
if (existsSync(new URL('.env', root))) loadEnvFile(fileURLToPath(new URL('.env', root)));
const PSGC = '1381300139';
const statuses = ['SAFE', 'NEEDS_ASSISTANCE', 'NEEDS_RESCUE', 'EVACUATED'];
const DUMMY_HASH = 'scrypt$16384$8$1$00000000000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

export function text(body, key, max, required = false) {
  const value = body[key];
  if (value != null && typeof value !== 'string') throw new AppError('Enter text for this field.', 400, key);
  const clean = value?.trim() || null;
  if (required && !clean) throw new AppError('This field is required.', 400, key);
  if (clean && [...clean].length > max) throw new AppError(`Use ${max} characters or fewer.`, 400, key);
  return clean;
}
export function id(body, key) {
  const value = String(body[key] ?? '');
  if (!/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n)
    throw new AppError('Choose a valid record.', 400, key);
  return value;
}
export function coordinates(body) {
  const lng = body.longitude, lat = body.latitude;
  if ((lng == null || lng === '') && (lat == null || lat === '')) return [null, null];
  if (lng == null || lng === '' || lat == null || lat === '')
    throw new AppError('Enter both longitude and latitude, or leave both empty.', 400, 'longitude');
  const x = Number(lng), y = Number(lat);
  if (!Number.isFinite(x) || x < -180 || x > 180) throw new AppError('Longitude must be between -180 and 180.', 400, 'longitude');
  if (!Number.isFinite(y) || y < -90 || y > 90) throw new AppError('Latitude must be between -90 and 90.', 400, 'latitude');
  return [x, y];
}
function flag(body, key) {
  if (body[key] == null) return false;
  if (typeof body[key] !== 'boolean') throw new AppError('Choose true or false.', 400, key);
  return body[key];
}
async function one(db, query, args, message = 'Record not found.') {
  const { rows } = await db.query(query, args);
  if (!rows.length) throw new AppError(message, 404);
  return rows[0];
}
async function openEvent(db, eventId) {
  const event = await one(db, 'SELECT *, started_at <= clock_timestamp() AS has_started FROM disaster_event WHERE event_id=$1 FOR UPDATE', [eventId]);
  if (event.ended_at || !event.has_started) throw new AppError('Choose an event that has started and has not ended.', 409, 'event_id');
  return event;
}
function safeOfficial(row) {
  return {
    official_id: String(row.official_id),
    account_id: row.account_id != null ? String(row.account_id) : null,
    psgc_code: row.psgc_code,
    full_name: row.full_name,
    position: row.position,
    username: row.username ?? null,
    role: row.role ?? (POSITION_TO_ROLE[row.position] || 'RESPONDER'),
    is_active: row.is_active ?? true,
    last_login_at: row.last_login_at ?? null
  };
}
function requireRole(user, allowed) {
  if (!allowed.includes(user.role)) {
    throw new AppError('Only barangay administrators can perform this action.', 403);
  }
}

async function createDbSession(db, accountId, ttlMs) {
  const { rawToken, sessionHash, csrfToken } = generateSessionToken();
  await db.query(
    `INSERT INTO user_session(session_hash, account_id, csrf_token, created_at, expires_at)
     VALUES ($1, $2, $3, clock_timestamp(), clock_timestamp() + ($4::bigint * INTERVAL '1 millisecond'))`,
    [sessionHash, accountId, csrfToken, Math.max(1000, Math.floor(ttlMs))]
  );
  return { rawToken, sessionHash, csrfToken };
}

async function loadDbSession(db, rawToken) {
  const sessionHash = hashSessionToken(rawToken);
  if (!sessionHash) return null;
  const { rows } = await db.query(
    `SELECT s.session_hash, s.csrf_token,
            ua.account_id, ua.username, ua.password_hash, ua.role, ua.is_active, ua.last_login_at,
            o.official_id, o.psgc_code, o.full_name, o.position
     FROM user_session s
     JOIN user_account ua USING(account_id)
     JOIN barangay_official o USING(official_id)
     WHERE s.session_hash = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > clock_timestamp()`,
    [sessionHash]
  );
  if (!rows.length) return null;
  const row = rows[0];
  return {
    active: Boolean(row.is_active),
    sessionHash: row.session_hash,
    csrfToken: row.csrf_token,
    passwordHash: row.password_hash,
    user: safeOfficial(row)
  };
}

async function revokeDbSession(db, rawToken) {
  const sessionHash = hashSessionToken(rawToken);
  if (!sessionHash) return;
  await db.query(
    `UPDATE user_session SET revoked_at = GREATEST(clock_timestamp(), created_at)
     WHERE session_hash = $1 AND revoked_at IS NULL`,
    [sessionHash]
  );
}

async function revokeAccountSessions(db, accountId) {
  await db.query(
    `UPDATE user_session SET revoked_at = GREATEST(clock_timestamp(), created_at)
     WHERE account_id = $1 AND revoked_at IS NULL`,
    [accountId]
  );
}

const reads = {
  barangay: 'SELECT * FROM barangay ORDER BY psgc_code',
  households: `SELECT h.household_id,h.zone_name,h.address,h.housing_materials,m.member_count,
    ST_X(h.location::geometry) AS longitude,ST_Y(h.location::geometry) AS latitude,
    COALESCE(r.in_fault_buffer,FALSE) AS in_fault_buffer,
    COALESCE(r.in_flood_zone,FALSE) AS in_flood_zone,
    COALESCE(r.highest_risk_level,'NONE') AS highest_risk_level,
    COALESCE(r.matched_hazards,'') AS matched_hazards
    FROM household h JOIN v_household_member_count m USING(household_id)
    LEFT JOIN v_household_hazard_risk r USING(household_id) ORDER BY h.household_id`,
  residents: `SELECT r.resident_id,r.household_id,r.full_name,r.birthdate::text,r.contact_number,
    r.is_household_head,r.is_pwd,r.is_pregnant,r.is_bedridden,r.medical_notes,h.address,
    EXTRACT(YEAR FROM age(CURRENT_DATE,r.birthdate))::int AS age_years
    FROM resident r JOIN household h USING(household_id) ORDER BY r.resident_id`,
  officials: `SELECT o.official_id,o.psgc_code,o.full_name,o.position,
    ua.account_id,ua.username,ua.role,COALESCE(ua.is_active,TRUE) AS is_active,ua.last_login_at
    FROM barangay_official o
    LEFT JOIN user_account ua USING(official_id)
    ORDER BY o.official_id`,
  events: 'SELECT * FROM disaster_event ORDER BY event_id DESC',
  statuses: 'SELECT * FROM v_household_event_status ORDER BY household_id,event_id',
  reports: `SELECT sr.*,h.address,o.full_name AS official_name FROM household_status_report sr
    JOIN household h USING(household_id) JOIN barangay_official o USING(official_id)
    ORDER BY sr.reported_at DESC,sr.report_id DESC`,
  centers: `SELECT center_id,name,address,capacity,ST_X(location::geometry) AS longitude,
    ST_Y(location::geometry) AS latitude FROM evacuation_center ORDER BY center_id`,
  activations: `SELECT v.*,e.event_name FROM v_center_occupancy v JOIN disaster_event e USING(event_id)
    ORDER BY v.activation_id DESC`,
  checkins: `SELECT ci.*,r.full_name,r.household_id,c.name AS center_name,a.event_id,o.full_name AS official_name
    FROM evacuee_checkin ci JOIN resident r USING(resident_id)
    JOIN center_activation a USING(activation_id) JOIN evacuation_center c USING(center_id)
    JOIN barangay_official o USING(official_id) ORDER BY ci.checkin_id DESC`,
  hazards: `SELECT hazard_id,zone_name,hazard_type,risk_level,buffer_meters,source_note,
    ST_AsGeoJSON(geom)::json AS geojson,
    CASE WHEN buffer_meters > 0 THEN ST_AsGeoJSON(ST_Buffer(geom,buffer_meters))::json ELSE NULL END AS buffer_geojson
    FROM hazard_zone ORDER BY hazard_id`
};

async function ensureOtherActiveAdminExists(db, excludeAccountId) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS count FROM user_account
     WHERE role='ADMIN' AND is_active=TRUE AND account_id<>$1`,
    [excludeAccountId]
  );
  if (rows[0].count < 1) {
    throw new AppError('At least one active administrator account must remain.', 409);
  }
}

async function mutate(db, path, body, user) {
  if (path === '/api/households') {
    requireRole(user, ['ADMIN', 'RESPONDER']);
    const [lng, lat] = coordinates(body);
    return one(db, `INSERT INTO household(psgc_code,zone_name,address,housing_materials,location)
      VALUES($1,$2,$3,$4,CASE WHEN $5::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($5,$6),4326)::geography END)
      RETURNING household_id`, [PSGC,text(body,'zone_name',100),text(body,'address',4000,true),text(body,'housing_materials',200),lng,lat]);
  }
  if (path === '/api/residents') {
    requireRole(user, ['ADMIN', 'RESPONDER']);
    const birthdate = text(body,'birthdate',10);
    if (birthdate && (!/^\d{4}-\d{2}-\d{2}$/.test(birthdate) || !Number.isFinite(Date.parse(birthdate))))
      throw new AppError('Enter a valid birthdate.',400,'birthdate');
    if (birthdate) {
      const { rows } = await db.query('SELECT $1::date > CURRENT_DATE AS future', [birthdate]);
      if (rows[0].future) throw new AppError('Birthdate cannot be in the future.',400,'birthdate');
    }
    return one(db, `INSERT INTO resident(household_id,full_name,birthdate,contact_number,is_household_head,is_pwd,is_pregnant,is_bedridden,medical_notes)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING resident_id`,
      [id(body,'household_id'),text(body,'full_name',150,true),birthdate,text(body,'contact_number',30),
        flag(body,'is_household_head'),flag(body,'is_pwd'),flag(body,'is_pregnant'),flag(body,'is_bedridden'),text(body,'medical_notes',4000)]);
  }
  if (path === '/api/officials') {
    requireRole(user, ['ADMIN']);
    const fullName = text(body, 'full_name', 150, true);
    const position = validatePosition(body.position, 'position');
    const role = body.role ? validateRole(body.role, 'role', POSITION_TO_ROLE[position]) : POSITION_TO_ROLE[position];
    const rawUser = body.username == null ? '' : String(body.username).trim();
    const rawPass = body.password == null ? '' : String(body.password);
    if ((rawUser && !rawPass) || (!rawUser && rawPass)) {
      throw new AppError(
        rawUser ? 'Enter an initial password to create a login account.' : 'Enter a username to create a login account.',
        400,
        rawUser ? 'password' : 'username'
      );
    }
    const createdOfficial = await one(db,
      `INSERT INTO barangay_official(psgc_code,full_name,position)
       VALUES($1,$2,$3) RETURNING official_id`,
      [PSGC, fullName, position]);
    if (rawUser && rawPass) {
      const username = validateUsername(rawUser, 'username');
      const passwordHash = await hashPassword(validatePassword(rawPass, 'password'));
      await db.query(
        `INSERT INTO user_account(official_id,username,password_hash,role,is_active)
         VALUES($1,$2,$3,$4,TRUE)`,
        [createdOfficial.official_id, username, passwordHash, role]
      );
    }
    return createdOfficial;
  }
  let match = path.match(/^\/api\/officials\/([1-9]\d*)\/credentials$/);
  if (match) {
    requireRole(user, ['ADMIN']);
    const targetOfficialId = id({ value: match[1] }, 'value');
    const official = await one(db, 'SELECT * FROM barangay_official WHERE official_id=$1 FOR UPDATE', [targetOfficialId]);
    const { rows: accountRows } = await db.query('SELECT * FROM user_account WHERE official_id=$1 FOR UPDATE', [targetOfficialId]);
    const existing = accountRows[0] || null;

    const rawUser = body.username == null ? '' : String(body.username).trim();
    const rawPass = body.password == null ? '' : String(body.password);
    const defaultRole = existing?.role || POSITION_TO_ROLE[official.position] || 'RESPONDER';
    const nextRole = body.role != null && body.role !== '' ? validateRole(body.role, 'role', defaultRole) : defaultRole;
    const nextPosition = ROLE_TO_POSITION[nextRole];

    let account;
    if (!existing) {
      if (!rawUser) throw new AppError('Enter a username to enable login for this official.', 400, 'username');
      if (!rawPass) throw new AppError('Enter an initial password for this official.', 400, 'password');
      const username = validateUsername(rawUser, 'username');
      const passwordHash = await hashPassword(validatePassword(rawPass, 'password'));
      account = await one(db,
        `INSERT INTO user_account(official_id,username,password_hash,role,is_active)
         VALUES($1,$2,$3,$4,TRUE)
         RETURNING account_id,official_id,username,role,is_active,last_login_at`,
        [targetOfficialId, username, passwordHash, nextRole]);
    } else {
      if (existing.role === 'ADMIN' && nextRole !== 'ADMIN' && existing.is_active) {
        await ensureOtherActiveAdminExists(db, existing.account_id);
      }
      const nextUsername = rawUser ? validateUsername(rawUser, 'username') : existing.username;
      let nextHash = existing.password_hash;
      let passwordChanged = false;
      if (rawPass) {
        nextHash = await hashPassword(validatePassword(rawPass, 'password'));
        passwordChanged = true;
      }
      account = await one(db,
        `UPDATE user_account SET username=$2, password_hash=$3, role=$4
         WHERE account_id=$1
         RETURNING account_id,official_id,username,role,is_active,last_login_at`,
        [existing.account_id, nextUsername, nextHash, nextRole]);
      if (passwordChanged && String(existing.account_id) !== String(user.account_id)) {
        await revokeAccountSessions(db, existing.account_id);
      }
    }

    const updatedOfficial = await one(db,
      `UPDATE barangay_official SET position=$2 WHERE official_id=$1
       RETURNING official_id,psgc_code,full_name,position`,
      [targetOfficialId, nextPosition]);

    return safeOfficial({ ...updatedOfficial, ...account });
  }
  match = path.match(/^\/api\/officials\/([1-9]\d*)\/status$/);
  if (match) {
    requireRole(user, ['ADMIN']);
    const targetOfficialId = id({ value: match[1] }, 'value');
    if (typeof body.is_active !== 'boolean') throw new AppError('Choose true or false.', 400, 'is_active');
    const nextActive = body.is_active;
    const official = await one(db, 'SELECT * FROM barangay_official WHERE official_id=$1 FOR UPDATE', [targetOfficialId]);
    const account = await one(db, 'SELECT * FROM user_account WHERE official_id=$1 FOR UPDATE', [targetOfficialId], 'This official does not have a login account yet.');
    if (!nextActive && String(account.account_id) === String(user.account_id)) {
      throw new AppError('You cannot deactivate your own active session account.', 409);
    }
    if (!nextActive && account.role === 'ADMIN' && account.is_active) {
      await ensureOtherActiveAdminExists(db, account.account_id);
    }
    const updated = await one(db,
      `UPDATE user_account SET is_active=$2 WHERE account_id=$1
       RETURNING account_id,official_id,username,role,is_active,last_login_at`,
      [account.account_id, nextActive]);
    if (!nextActive) await revokeAccountSessions(db, account.account_id);
    return safeOfficial({ ...official, ...updated });
  }
  if (path === '/api/events') {
    requireRole(user, ['ADMIN']);
    return one(db,
      'INSERT INTO disaster_event(psgc_code,event_name,event_type) VALUES($1,$2,$3) RETURNING event_id',
      [PSGC,text(body,'event_name',150,true),text(body,'event_type',50,true)]);
  }
  if (path === '/api/reports') {
    requireRole(user, ['ADMIN', 'RESPONDER']);
    const eventId = id(body,'event_id');
    await openEvent(db,eventId);
    const status = text(body,'safety_status',30,true);
    if (!statuses.includes(status)) throw new AppError('Choose a valid safety status.',400,'safety_status');
    return one(db, `INSERT INTO household_status_report(household_id,event_id,official_id,safety_status,remarks,reported_at)
      VALUES($1,$2,$3,$4,$5,clock_timestamp()) RETURNING report_id`,
      [id(body,'household_id'),eventId,user.official_id,status,text(body,'remarks',4000)]);
  }
  if (path === '/api/centers') {
    requireRole(user, ['ADMIN']);
    const capacity = Number(body.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 2147483647) throw new AppError('Enter a positive whole-number capacity.',400,'capacity');
    const [lng,lat] = coordinates(body);
    return one(db, `INSERT INTO evacuation_center(psgc_code,name,address,capacity,location)
      VALUES($1,$2,$3,$4,CASE WHEN $5::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($5,$6),4326)::geography END)
      RETURNING center_id`, [PSGC,text(body,'name',150,true),text(body,'address',4000,true),capacity,lng,lat]);
  }
  if (path === '/api/activations') {
    requireRole(user, ['ADMIN']);
    const eventId = id(body,'event_id');
    await openEvent(db,eventId);
    await one(db,'SELECT center_id FROM evacuation_center WHERE center_id=$1 FOR UPDATE',[id(body,'center_id')]);
    return one(db,'INSERT INTO center_activation(center_id,event_id,opened_at) VALUES($1,$2,clock_timestamp()) RETURNING activation_id',
      [id(body,'center_id'),eventId]);
  }
  if (path === '/api/checkins') {
    requireRole(user, ['ADMIN', 'RESPONDER']);
    const activationId = id(body,'activation_id');
    const found = await one(db,'SELECT event_id FROM center_activation WHERE activation_id=$1',[activationId]);
    await openEvent(db,found.event_id);
    // Serialize admission and closure for this activation before counting available places.
    const activation = await one(db, `SELECT a.*,c.capacity,a.opened_at <= clock_timestamp() AS has_opened
      FROM center_activation a JOIN evacuation_center c USING(center_id)
      WHERE a.activation_id=$1 FOR UPDATE OF a,c`,[activationId]);
    if (activation.closed_at || !activation.has_opened) throw new AppError('This activation is not open. Refresh and choose an open activation.',409,'activation_id');
    const { rows } = await db.query('SELECT count(*)::int AS occupied FROM evacuee_checkin WHERE activation_id=$1 AND checked_out_at IS NULL',[activationId]);
    if (rows[0].occupied >= activation.capacity) throw new AppError('This center is full. Choose another center or check someone out first.',409,'activation_id');
    return one(db,`INSERT INTO evacuee_checkin(activation_id,resident_id,official_id,checked_in_at)
      VALUES($1,$2,$3,clock_timestamp()) RETURNING checkin_id`,[activationId,id(body,'resident_id'),user.official_id]);
  }
  match = path.match(/^\/api\/checkins\/([1-9]\d*)\/checkout$/);
  if (match) {
    requireRole(user, ['ADMIN', 'RESPONDER']);
    return one(db,`UPDATE evacuee_checkin SET checked_out_at=clock_timestamp()
      WHERE checkin_id=$1 AND checked_out_at IS NULL RETURNING checkin_id`,[id({value:match[1]},'value')],'This admission is already checked out or does not exist.');
  }
  match = path.match(/^\/api\/activations\/([1-9]\d*)\/close$/);
  if (match) {
    requireRole(user, ['ADMIN']);
    const activationId = id({value:match[1]},'value');
    const found = await one(db,'SELECT event_id FROM center_activation WHERE activation_id=$1',[activationId]);
    await openEvent(db,found.event_id);
    const activation = await one(db,'SELECT * FROM center_activation WHERE activation_id=$1 FOR UPDATE',[activationId]);
    if (activation.closed_at) throw new AppError('This activation is already closed.',409);
    const { rows } = await db.query('SELECT count(*)::int AS count FROM evacuee_checkin WHERE activation_id=$1 AND checked_out_at IS NULL',[activationId]);
    if (rows[0].count) throw new AppError('Check out all occupants before closing this activation.',409);
    return one(db,'UPDATE center_activation SET closed_at=GREATEST(clock_timestamp(),opened_at) WHERE activation_id=$1 RETURNING activation_id',[activationId]);
  }
  match = path.match(/^\/api\/events\/([1-9]\d*)\/end$/);
  if (match) {
    requireRole(user, ['ADMIN']);
    const eventId = id({value:match[1]},'value');
    await openEvent(db,eventId);
    const { rows } = await db.query('SELECT count(*)::int AS count FROM center_activation WHERE event_id=$1 AND closed_at IS NULL',[eventId]);
    if (rows[0].count) throw new AppError('Close all center activations for this event before ending it.',409);
    return one(db,'UPDATE disaster_event SET ended_at=clock_timestamp() WHERE event_id=$1 RETURNING event_id',[eventId]);
  }
  throw new AppError('Action not found.',404);
}

const constraintErrors = {
  resident_one_head_per_household: ['This household already has a head. Add the resident without selecting household head.','is_household_head'],
  center_one_open_activation: ['This center already has an open activation. Close it before reopening.','center_id'],
  resident_one_active_admission: ['This resident is already checked in. Check them out before admitting again.','resident_id'],
  user_account_username_unique: ['That username is already in use. Choose a different username.','username'],
  user_account_official_id_key: ['This official already has a login account.','official_id'],
  user_account_username_format: ['Username must be 3–60 characters using lowercase letters, numbers, dots, hyphens, or underscores.','username'],
  user_account_role_allowed: ['Choose a valid role: Administrator or Responder.','role']
};
function publicError(error) {
  if (error instanceof AppError) return error;
  if (constraintErrors[error.constraint]) {
    const [message,field] = constraintErrors[error.constraint]; return new AppError(message,409,field);
  }
  if (error.code === '23503') return new AppError('A selected record no longer exists. Refresh and select it again.',409);
  if (['23514','23502','22007','22008','22001','22P02','22003'].includes(error.code)) return new AppError('A value does not meet the database rules. Check the fields and try again.',400);
  if (['42P01','3F000','42883','42703'].includes(error.code)) return new AppError('SafetyNet tables, auth tables, views, or PostGIS are missing. Run the 12-table schema or 002_add_auth_tables.sql migration; see README.md.',503);
  if (['ECONNREFUSED','ENOENT','28P01','28000','3D000','42501','ETIMEDOUT'].includes(error.code) || /timeout/i.test(error.message))
    return new AppError('Cannot access the SafetyNet database. Check PostgreSQL and the settings in .env, or use npm run demo.',503);
  console.error('Request failed:',error.code || error.name);
  return new AppError('The request could not be completed. Check the server terminal and try again.',500);
}
async function readBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new AppError('Send JSON data.',415);
  let body = '';
  for await (const chunk of req) { body += chunk; if (Buffer.byteLength(body) > 32000) throw new AppError('This form is too large.',413); }
  try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch { throw new AppError('Invalid form data.',400); }
}

function checkCsrf(req, expectedToken) {
  const sent = Buffer.from(req.headers['x-csrf-token'] || '');
  const expected = Buffer.from(expectedToken || '');
  if (!expected.length || sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
    throw new AppError('Refresh the page before submitting this form.', 403);
  }
}

export function createApp(pool, { demo = false, sessionTtlMs = SESSION_TTL_MS, secureCookie = process.env.SAFETYNET_SECURE_COOKIE === '1' } = {}) {
  const userLimiter = createRateLimiter({ maxAttempts: 10 });
  const ipLimiter = createRateLimiter({ maxAttempts: 30 });
  const cookieOpts = { secure: secureCookie };
  const assets = {
    '/':['public/index.html','text/html; charset=utf-8'],
    '/app.js':['public/app.js','text/javascript; charset=utf-8'],
    '/presentation.js':['public/presentation.js','text/javascript; charset=utf-8'],
    '/spatial-map.js':['public/spatial-map.js','text/javascript; charset=utf-8'],
    '/styles.css':['public/styles.css','text/css; charset=utf-8'],
    '/vendor/leaflet/leaflet.js':['node_modules/leaflet/dist/leaflet.js','text/javascript; charset=utf-8'],
    '/vendor/leaflet/leaflet.css':['node_modules/leaflet/dist/leaflet.css','text/css; charset=utf-8'],
    '/vendor/leaflet/images/layers.png':['node_modules/leaflet/dist/images/layers.png','image/png'],
    '/vendor/leaflet/images/layers-2x.png':['node_modules/leaflet/dist/images/layers-2x.png','image/png'],
    '/vendor/leaflet/images/marker-icon.png':['node_modules/leaflet/dist/images/marker-icon.png','image/png'],
    '/vendor/leaflet/images/marker-shadow.png':['node_modules/leaflet/dist/images/marker-shadow.png','image/png']
  };
  return http.createServer(async (req,res) => {
    const json = (status,value,extraHeaders={}) => {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...extraHeaders});
      res.end(JSON.stringify(value));
    };
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    let db;
    const responseHeaders = {};
    try {
      const host = req.headers.host || '';
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) throw new AppError('Use the localhost address printed by the server.',403);
      const url = new URL(req.url,`http://${host}`);
      if (['GET','HEAD'].includes(req.method) && assets[url.pathname]) {
        const [file,type] = assets[url.pathname];
        const data = await readFile(new URL(file,root));
        res.writeHead(200,{'Content-Type':type});res.end(req.method === 'HEAD' ? undefined : data);return;
      }
      if (!url.pathname.startsWith('/api/')) throw new AppError('Page not found.',404);
      if (!['GET','POST'].includes(req.method)) throw new AppError('Method not allowed.',405);
      if (req.method === 'POST' && req.headers.origin && req.headers.origin !== `http://${host}`) {
        throw new AppError('Cross-site requests are not allowed.',403);
      }

      const cookies = parseCookies(req.headers.cookie);
      const rawToken = cookies[SESSION_COOKIE] || '';
      const isPublicAuth = (req.method === 'GET' && url.pathname === '/api/auth/me')
        || (req.method === 'POST' && (url.pathname === '/api/auth/login' || url.pathname === '/api/auth/bootstrap'));

      if (!isPublicAuth && !rawToken) {
        throw new AppError('Sign in to access SafetyNet.', 401);
      }

      const body = req.method === 'POST' ? await readBody(req) : null;

      db = await pool.connect();
      const readOnly = req.method === 'GET';
      await db.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
      await db.query("SET LOCAL search_path=safetynet_dataad,public,extensions; SET LOCAL TIME ZONE 'Asia/Manila'; SET LOCAL statement_timeout='8s'; SET LOCAL lock_timeout='5s'");

      let result;
      let statusCode = req.method === 'POST' ? 201 : 200;

      if (req.method === 'GET' && url.pathname === '/api/auth/me') {
        const loaded = rawToken ? await loadDbSession(db, rawToken) : null;
        if (loaded && loaded.active) {
          result = { authenticated: true, demo, needsBootstrap: false, csrfToken: loaded.csrfToken, user: loaded.user };
        } else {
          if (rawToken) responseHeaders['Set-Cookie'] = formatSessionCookie('', 0, cookieOpts);
          const { rows } = await db.query('SELECT EXISTS (SELECT 1 FROM user_account) AS has_accounts');
          result = { authenticated: false, demo, needsBootstrap: !rows[0].has_accounts };
        }
      } else if (req.method === 'POST' && url.pathname === '/api/auth/login') {
        const rawUsername = text(body, 'username', 60, true);
        if (typeof body.password !== 'string' || !body.password) {
          throw new AppError('Enter your password.', 400, 'password');
        }
        const username = rawUsername.toLowerCase();
        const ip = req.socket.remoteAddress || 'local';
        const userKey = `${ip}:${username}`;
        const ipCheck = ipLimiter.check(ip);
        const userCheck = userLimiter.check(userKey);
        if (!ipCheck.allowed || !userCheck.allowed) {
          const wait = Math.max(ipCheck.retryAfterSeconds, userCheck.retryAfterSeconds);
          throw new AppError(`Too many failed sign-in attempts. Wait ${wait} seconds and try again.`, 429);
        }
        const { rows } = await db.query(
          `SELECT ua.account_id, ua.username, ua.password_hash, ua.role, ua.is_active, ua.last_login_at,
                  o.official_id, o.psgc_code, o.full_name, o.position
           FROM user_account ua
           JOIN barangay_official o USING(official_id)
           WHERE LOWER(ua.username) = $1`,
          [username]
        );
        const account = rows[0];
        const valid = await verifyPassword(body.password, account?.password_hash || DUMMY_HASH);
        if (!account || !valid) {
          ipLimiter.recordFailure(ip);
          userLimiter.recordFailure(userKey);
          throw new AppError('Invalid username or password.', 401);
        }
        if (!account.is_active) {
          throw new AppError('This official account is deactivated. Contact an administrator.', 403);
        }
        userLimiter.reset(userKey);
        ipLimiter.reset(ip);
        const updatedAccount = await one(db,
          `UPDATE user_account SET last_login_at=clock_timestamp() WHERE account_id=$1
           RETURNING account_id,official_id,username,role,is_active,last_login_at`,
          [account.account_id]);
        if (rawToken) await revokeDbSession(db, rawToken);
        const created = await createDbSession(db, account.account_id, sessionTtlMs);
        responseHeaders['Set-Cookie'] = formatSessionCookie(created.rawToken, sessionTtlMs / 1000, cookieOpts);
        statusCode = 200;
        result = { authenticated: true, demo, csrfToken: created.csrfToken, user: safeOfficial({ ...account, ...updatedAccount }) };
      } else if (req.method === 'POST' && url.pathname === '/api/auth/bootstrap') {
        await db.query('LOCK TABLE user_account IN SHARE ROW EXCLUSIVE MODE');
        const { rows } = await db.query('SELECT count(*)::int AS count FROM user_account');
        if (rows[0].count > 0) {
          throw new AppError('Initial administrator setup is already complete. Sign in with an existing account.', 403);
        }
        const fullName = text(body, 'full_name', 150, true);
        const position = body.position ? validatePosition(body.position, 'position') : 'Administrator';
        if (position !== 'Administrator') {
          throw new AppError('The initial account must have the Administrator position.', 400, 'position');
        }
        const username = validateUsername(body.username, 'username');
        const passwordHash = await hashPassword(validatePassword(body.password, 'password'));
        const createdOfficial = await one(db,
          `INSERT INTO barangay_official(psgc_code,full_name,position)
           VALUES($1,$2,$3) RETURNING official_id,psgc_code,full_name,position`,
          [PSGC, fullName, position]);
        const createdAccount = await one(db,
          `INSERT INTO user_account(official_id,username,password_hash,role,is_active,last_login_at)
           VALUES($1,$2,$3,'ADMIN',TRUE,clock_timestamp())
           RETURNING account_id,official_id,username,role,is_active,last_login_at`,
          [createdOfficial.official_id, username, passwordHash]);
        const createdSession = await createDbSession(db, createdAccount.account_id, sessionTtlMs);
        responseHeaders['Set-Cookie'] = formatSessionCookie(createdSession.rawToken, sessionTtlMs / 1000, cookieOpts);
        result = { authenticated: true, demo, csrfToken: createdSession.csrfToken, user: safeOfficial({ ...createdOfficial, ...createdAccount }) };
      } else {
        const loaded = await loadDbSession(db, rawToken);
        if (!loaded || !loaded.active) {
          responseHeaders['Set-Cookie'] = formatSessionCookie('', 0, cookieOpts);
          throw new AppError('Your session is no longer active. Sign in again.', 401);
        }
        if (req.method === 'POST') checkCsrf(req, loaded.csrfToken);
        const user = loaded.user;

        if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
          await revokeDbSession(db, rawToken);
          responseHeaders['Set-Cookie'] = formatSessionCookie('', 0, cookieOpts);
          statusCode = 200;
          result = { authenticated: false };
        } else if (req.method === 'POST' && url.pathname === '/api/auth/password') {
          if (typeof body.current_password !== 'string' || !body.current_password) {
            throw new AppError('Enter your current password.', 400, 'current_password');
          }
          const matches = await verifyPassword(body.current_password, loaded.passwordHash);
          if (!matches) throw new AppError('Current password is incorrect.', 400, 'current_password');
          const nextPassword = validatePassword(body.new_password, 'new_password');
          const nextHash = await hashPassword(nextPassword);
          await db.query('UPDATE user_account SET password_hash=$2 WHERE account_id=$1', [user.account_id, nextHash]);
          await revokeAccountSessions(db, user.account_id);
          const rotated = await createDbSession(db, user.account_id, sessionTtlMs);
          responseHeaders['Set-Cookie'] = formatSessionCookie(rotated.rawToken, sessionTtlMs / 1000, cookieOpts);
          statusCode = 200;
          result = { updated: true, csrfToken: rotated.csrfToken };
        } else if (req.method === 'GET' && url.pathname === '/api/state') {
          result = { csrfToken: loaded.csrfToken, demo, user };
          for (const [key, query] of Object.entries(reads)) result[key] = (await db.query(query)).rows;
        } else if (req.method === 'GET' && url.pathname === '/api/nearby') {
          const householdId = id({household_id:url.searchParams.get('household_id')},'household_id');
          const eventId = id({event_id:url.searchParams.get('event_id')},'event_id');
          const household = await one(db,'SELECT location IS NOT NULL AS located FROM household WHERE household_id=$1',[householdId]);
          if (!household.located) throw new AppError('This household has no coordinates. Register a household with longitude and latitude to try the distance search.');
          result = (await db.query(`SELECT c.center_id,c.name,o.remaining_capacity,
            round(ST_Distance(h.location,c.location)::numeric,1) AS distance_meters
            FROM household h JOIN evacuation_center c ON c.psgc_code=h.psgc_code
            JOIN v_center_occupancy o ON o.center_id=c.center_id JOIN disaster_event e ON e.event_id=o.event_id
            WHERE h.household_id=$1 AND o.event_id=$2 AND e.ended_at IS NULL AND e.started_at<=clock_timestamp()
            AND o.closed_at IS NULL AND o.opened_at<=clock_timestamp() AND o.remaining_capacity>0
            AND ST_DWithin(h.location,c.location,5000) ORDER BY ST_Distance(h.location,c.location),c.center_id`,[householdId,eventId])).rows;
        } else if (req.method === 'POST') {
          result = await mutate(db, url.pathname, body, user);
        } else {
          throw new AppError('Endpoint not found.',404);
        }
      }

      await db.query('COMMIT');
      json(statusCode, result, responseHeaders);
    } catch (error) {
      if (db) await db.query('ROLLBACK').catch(()=>{});
      const clean = publicError(error);
      json(clean.status,{error:clean.message,field:clean.field}, responseHeaders);
    } finally { db?.release(); }
  });
}

export function start() {
  const pool = new pg.Pool({
    ...(process.env.DATABASE_URL ? {connectionString:process.env.DATABASE_URL} : {database:process.env.PGDATABASE || 'safetynet_dataad'}),
    connectionTimeoutMillis:4000,max:5
  });
  pool.on('error',error=>console.error('Database connection error:',error.code || error.name));
  const port = Number(process.env.PORT || 3000);
  const server = createApp(pool,{demo:process.env.SAFETYNET_DEMO === '1'});
  server.listen(port,'127.0.0.1',()=>console.log(`SafetyNet: http://127.0.0.1:${server.address().port}\nLocal demonstration app. Press Ctrl+C to stop.`));
  server.on('error',error=>{ console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Set PORT to another number.` : error.message); pool.end();process.exitCode=1; });
  let closing = false;
  const stop = async()=>{if(closing)return;closing=true;server.close();server.closeIdleConnections();await pool.end();};
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
  return {server,pool};
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) start();
