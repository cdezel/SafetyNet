import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { createApp } from '../server.mjs';

function extractCookie(res) {
  const raw = res.headers.get('set-cookie');
  return raw ? raw.split(';')[0] : '';
}

// Opt-in only. The database must be empty and named safetynet_test_*.
// Never initialize or clear the user's configured application database.
test('Real PostgreSQL: 12-table auth, persistent sessions, 2-role RBAC, attribution, constraints, capacity, and spatial search',
  { skip: !process.env.SAFETYNET_TEST_URL }, async t => {
  const url = new URL(process.env.SAFETYNET_TEST_URL);
  assert.match(url.pathname, /^\/safetynet_test_[a-z0-9_]+$/, 'Use a new, disposable safetynet_test_* database.');
  const pool = new pg.Pool({ connectionString: url.toString(), max: 5 });
  const server = createApp(pool, { demo: true });
  try {
    assert.equal((await pool.query("SELECT 1 FROM pg_namespace WHERE nspname='safetynet_dataad'")).rowCount, 0, 'Test database must have no SafetyNet schema.');
    await pool.query(await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../db/seed.sql', import.meta.url), 'utf8'));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    async function signIn(username, password) {
      const res = await fetch(base + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      const cookie = extractCookie(res);
      return {
        status: res.status,
        data,
        cookie,
        csrfToken: data.csrfToken,
        async get(path) {
          const r = await fetch(base + path, { headers: { Cookie: cookie } });
          return { status: r.status, data: await r.json() };
        },
        async post(path, body, extraHeaders = {}) {
          const r = await fetch(base + path, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: cookie,
              'X-CSRF-Token': data.csrfToken,
              ...extraHeaders
            },
            body: JSON.stringify(body)
          });
          return { status: r.status, data: await r.json() };
        }
      };
    }

    await t.test('Unauthenticated requests are rejected with 401 and bad passwords fail cleanly', async () => {
      assert.equal((await fetch(base + '/', { method: 'HEAD' })).status, 200);
      assert.equal((await fetch(base + '/.env')).status, 404);
      const me = await (await fetch(base + '/api/auth/me')).json();
      assert.equal(me.authenticated, false);
      assert.equal(me.needsBootstrap, false);
      assert.equal((await fetch(base + '/api/state')).status, 401);
      assert.equal((await fetch(base + '/api/nearby?household_id=1&event_id=1')).status, 401);
      assert.equal((await fetch(base + '/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
      const bad = await signIn('admin', 'WrongPassword!');
      assert.equal(bad.status, 401);
    });

    const admin = await signIn('admin', 'Admin123!');
    const responder = await signIn('responder', 'Responder123!');
    assert.equal(admin.status, 200);
    assert.equal(responder.status, 200);

    await t.test('PostgreSQL user_session persists across server restarts', async () => {
      const restarted = createApp(pool, { demo: true });
      await new Promise(resolve => restarted.listen(0, '127.0.0.1', resolve));
      try {
        const restartedBase = `http://127.0.0.1:${restarted.address().port}`;
        const me = await fetch(restartedBase + '/api/auth/me', { headers: { Cookie: admin.cookie } });
        assert.equal(me.status, 200);
        const body = await me.json();
        assert.equal(body.authenticated, true);
        assert.equal(body.user.username, 'admin');
      } finally {
        restarted.closeAllConnections();
        await new Promise(resolve => restarted.close(resolve));
      }
    });

    let state = (await admin.get('/api/state')).data;

    await t.test('State reads the four views, hazard overlays, separates events, and never leaks password_hash', () => {
      assert.equal(state.households.length, 3);
      assert.equal(state.households[0].member_count, '2');
      assert.equal(state.households[0].in_fault_buffer, true);
      assert.equal(state.households[0].highest_risk_level, 'CRITICAL');
      assert.equal(state.households[1].in_flood_zone, true);
      assert.equal(state.households[1].highest_risk_level, 'HIGH');
      assert.equal(state.households[2].highest_risk_level, 'NONE');
      assert.equal(state.hazards.length, 2);
      assert.ok(state.hazards[0].buffer_geojson);
      assert.equal(state.statuses.find(s => s.household_id === '1' && s.event_id === '1').safety_status, 'SAFE');
      assert.equal(state.statuses.find(s => s.household_id === '1' && s.event_id === '2').safety_status, 'UNACCOUNTED_FOR');
      assert.equal(state.activations.find(a => a.activation_id === '1').center_status, 'FULL');
      assert.ok(state.officials.every(o => !('password_hash' in o)), 'password_hash must never appear in /api/state');
    });

    await t.test('Mutations reject missing/foreign CSRF tokens and enforce Administrator vs. Responder RBAC', async () => {
      const missingCsrf = await fetch(base + '/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: '{}'
      });
      assert.equal(missingCsrf.status, 403);
      const foreignOrigin = await admin.post('/api/events', {}, { Origin: 'https://example.com' });
      assert.equal(foreignOrigin.status, 403);

      // Responder cannot manage events, centers, activations, or officials.
      assert.equal((await responder.post('/api/events', { event_name: 'Denied', event_type: 'DRILL' })).status, 403);
      assert.equal((await responder.post('/api/centers', { name: 'Denied', address: 'X', capacity: 5 })).status, 403);
      assert.equal((await responder.post('/api/officials', { full_name: 'Denied', position: 'Responder' })).status, 403);
      assert.equal((await responder.post('/api/activations', { center_id: '3', event_id: '1' })).status, 403);
      assert.equal((await responder.post('/api/activations/2/close', {})).status, 403);
    });

    await t.test('Creates households, residents, officials, events, and centers; Admin attaches credentials & revokes DB sessions', async () => {
      const h = await responder.post('/api/households', { address: "Demo O'Brien <script>alert(1)</script>", longitude: '121.095', latitude: '14.695' });
      assert.equal(h.status, 201);
      const resident = await responder.post('/api/residents', { household_id: h.data.household_id, full_name: 'Demo Test Resident', is_household_head: true });
      assert.equal(resident.status, 201);

      // Admin creates directory-only Responder official, then attaches credentials in user_account.
      const dirOfficial = await admin.post('/api/officials', { full_name: 'Demo Test Official', position: 'Responder' });
      assert.equal(dirOfficial.status, 201);
      const attached = await admin.post(`/api/officials/${dirOfficial.data.official_id}/credentials`, {
        username: 'field.test',
        password: 'FieldPass123!',
        role: 'RESPONDER'
      });
      assert.equal(attached.status, 201);
      const newUser = await signIn('field.test', 'FieldPass123!');
      assert.equal(newUser.status, 200);

      // Deactivating sets is_active = FALSE and revokes active user_session rows immediately.
      const deactivated = await admin.post(`/api/officials/${dirOfficial.data.official_id}/status`, { is_active: false });
      assert.equal(deactivated.status, 201);
      assert.equal((await newUser.get('/api/state')).status, 401);
      assert.equal((await signIn('field.test', 'FieldPass123!')).status, 403);
      const revokedCount = (await pool.query(
        'SELECT count(*)::int AS count FROM safetynet_dataad.user_session s JOIN safetynet_dataad.user_account a USING(account_id) WHERE a.username=$1 AND s.revoked_at IS NOT NULL',
        ['field.test']
      )).rows[0].count;
      assert.equal(revokedCount, 1);

      assert.equal((await admin.post('/api/events', { event_name: 'Demo Test Event', event_type: 'DRILL' })).status, 201);
      assert.equal((await admin.post('/api/centers', { name: 'Demo Test Center', address: 'Demo Address', capacity: 1 })).status, 201);
      assert.equal((await responder.post('/api/households', { address: 'Invalid coordinate', longitude: 200, latitude: 14 })).status, 400);
    });

    await t.test('Duplicate heads are rejected; reports preserve history and auto-attribute to the signed-in official', async () => {
      const duplicate = await responder.post('/api/residents', { household_id: '1', full_name: 'Duplicate Head', is_household_head: true });
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.data.field, 'is_household_head');

      // Attempt to spoof official_id='2' while signed in as responder (official_id='1').
      const rep = await responder.post('/api/reports', { household_id: '1', event_id: '1', official_id: '2', safety_status: 'NEEDS_ASSISTANCE', remarks: 'Integration update' });
      assert.equal(rep.status, 201);
      const saved = (await pool.query('SELECT official_id FROM safetynet_dataad.household_status_report WHERE report_id=$1', [rep.data.report_id])).rows[0];
      assert.equal(String(saved.official_id), '1', 'Server must attribute report to authenticated session official');

      state = (await admin.get('/api/state')).data;
      assert.equal(state.reports.filter(r => r.household_id === '1' && r.event_id === '1').length, 3);
      assert.equal(state.statuses.find(r => r.household_id === '1' && r.event_id === '1').safety_status, 'NEEDS_ASSISTANCE');
    });

    await t.test('Full center, duplicate admission, occupied closure, and active-event closure are rejected', async () => {
      assert.equal((await responder.post('/api/checkins', { activation_id: '1', resident_id: '3' })).status, 409);
      assert.equal((await responder.post('/api/checkins', { activation_id: '2', resident_id: '1' })).status, 409);
      assert.equal((await admin.post('/api/activations/1/close', {})).status, 409);
      assert.equal((await admin.post('/api/events/1/end', {})).status, 409);
      assert.equal((await admin.post('/api/activations', { center_id: '1', event_id: '2' })).status, 409);
    });

    await t.test('Checkout frees space; admission history survives', async () => {
      assert.equal((await responder.post('/api/checkins/1/checkout', {})).status, 201);
      const admitted = await responder.post('/api/checkins', { activation_id: '1', resident_id: '3', official_id: '2' });
      assert.equal(admitted.status, 201);
      const admittedRow = (await pool.query('SELECT official_id FROM safetynet_dataad.evacuee_checkin WHERE checkin_id=$1', [admitted.data.checkin_id])).rows[0];
      assert.equal(String(admittedRow.official_id), '1', 'Server must attribute check-in to authenticated session official');
      const row = (await pool.query('SELECT checked_out_at FROM safetynet_dataad.evacuee_checkin WHERE checkin_id=1')).rows[0];
      assert.ok(row.checked_out_at);
    });

    await t.test('Concurrent requests cannot take the same final place', async () => {
      const center = await admin.post('/api/centers', { name: 'Concurrency Demo', address: 'Fictional Test Address', capacity: 1 });
      const activation = await admin.post('/api/activations', { center_id: center.data.center_id, event_id: '1' });
      const outcomes = await Promise.all([1, 4].map(resident_id => responder.post('/api/checkins', { activation_id: activation.data.activation_id, resident_id: String(resident_id) })));
      assert.deepEqual(outcomes.map(r => r.status).sort(), [201, 409]);
      const occupied = await pool.query('SELECT count(*) FROM safetynet_dataad.evacuee_checkin WHERE activation_id=$1 AND checked_out_at IS NULL', [activation.data.activation_id]);
      assert.equal(occupied.rows[0].count, '1');
    });

    await t.test('PostGIS search returns only available, open centers for authenticated users', async () => {
      const res = await responder.get('/api/nearby?household_id=1&event_id=1');
      assert.equal(res.status, 200);
      assert.ok(res.data.some(r => r.name === 'Demo Shelter B'));
      assert.ok(!res.data.some(r => r.name === 'Demo Shelter A'));
      assert.ok(res.data.every(r => Number(r.distance_meters) <= 5000 && Number(r.remaining_capacity) > 0));
    });

    await t.test('Closed activations and ended events reject writes', async () => {
      assert.equal((await admin.post('/api/activations/2/close', {})).status, 201);
      assert.equal((await responder.post('/api/checkins', { activation_id: '2', resident_id: '5' })).status, 409);
      assert.equal((await admin.post('/api/events/2/end', {})).status, 201);
      assert.equal((await responder.post('/api/reports', { household_id: '1', event_id: '2', safety_status: 'SAFE' })).status, 409);
      assert.equal((await admin.post('/api/activations', { center_id: '2', event_id: '2' })).status, 409);
    });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
});
