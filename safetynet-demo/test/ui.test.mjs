import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const adminUser = { official_id: '2', account_id: '2', psgc_code: '1381300139', full_name: 'Demo Official B', position: 'Administrator', username: 'admin', role: 'ADMIN', is_active: true, last_login_at: '2026-12-09T08:00:00Z' };
const responderUser = { official_id: '1', account_id: '1', psgc_code: '1381300139', full_name: 'Demo Official A', position: 'Responder', username: 'responder', role: 'RESPONDER', is_active: true, last_login_at: '2026-12-09T08:00:00Z' };

const baseState = {
  csrfToken: 'test-token',
  demo: true,
  user: adminUser,
  barangay: [{ psgc_code: '1381300139', name: 'Batasan Hills' }],
  households: [{ household_id: '1', address: 'Demo <script>window.injected=true</script>', zone_name: 'Demo A', housing_materials: 'Concrete', member_count: '1', longitude: 121.095, latitude: 14.695, in_fault_buffer: true, in_flood_zone: false, highest_risk_level: 'CRITICAL', matched_hazards: 'Simulated West Valley Fault Trace (50m Buffer)' }],
  residents: [{ resident_id: '1', household_id: '1', full_name: 'Demo Resident', address: 'Demo Address', age_years: 76, is_household_head: true, is_pwd: true, is_pregnant: false, is_bedridden: false, birthdate: '1950-04-10' }],
  officials: [
    responderUser,
    adminUser,
    { official_id: '3', account_id: null, psgc_code: '1381300139', full_name: 'Directory Only Official', position: 'Responder', username: null, role: 'RESPONDER', is_active: true, last_login_at: null }
  ],
  events: [
    { event_id: '1', event_name: 'Demo Drill', event_type: 'DRILL', started_at: '2020-01-01T00:00:00Z', ended_at: null },
    { event_id: '2', event_name: 'Separate Drill', event_type: 'DRILL', started_at: '2020-01-01T00:00:00Z', ended_at: null }
  ],
  statuses: [
    { household_id: '1', event_id: '1', address: 'Demo Address', safety_status: 'SAFE', reported_at: '2020-01-01T00:00:00Z' },
    { household_id: '1', event_id: '2', address: 'Demo Address', safety_status: 'UNACCOUNTED_FOR', reported_at: null }
  ],
  reports: [{ report_id: '1', household_id: '1', event_id: '1', safety_status: 'SAFE', official_name: 'Demo Official A', reported_at: '2020-01-01T00:00:00Z' }],
  centers: [{ center_id: '1', name: 'Demo Center', address: 'Demo Address', capacity: 2, longitude: 121.097, latitude: 14.697 }],
  activations: [{ activation_id: '1', center_id: '1', event_id: '1', center_name: 'Demo Center', event_name: 'Demo Drill', capacity: 2, current_occupancy: '1', remaining_capacity: '1', center_status: 'OPEN', opened_at: '2020-01-01T00:00:00Z', closed_at: null }],
  checkins: [{ checkin_id: '1', activation_id: '1', resident_id: '1', event_id: '1', full_name: 'Demo Resident', center_name: 'Demo Center', official_name: 'Demo Official A', checked_in_at: '2020-01-01T00:00:00Z', checked_out_at: null }],
  hazards: [
    { hazard_id: '1', zone_name: 'Simulated West Valley Fault Trace (50m Buffer)', hazard_type: 'FAULT_LINE', risk_level: 'CRITICAL', buffer_meters: 50, source_note: 'Synthetic demo geometry', geojson: { type: 'LineString', coordinates: [[121.0946, 14.6935], [121.0948, 14.6952], [121.0952, 14.6972]] }, buffer_geojson: { type: 'Polygon', coordinates: [[[121.0942, 14.6935], [121.0954, 14.6935], [121.0956, 14.6972], [121.0944, 14.6972], [121.0942, 14.6935]]] } },
    { hazard_id: '2', zone_name: 'Simulated Low-Lying Flood Contour Zone', hazard_type: 'FLOOD_CONTOUR', risk_level: 'HIGH', buffer_meters: 0, source_note: 'Synthetic demo geometry', geojson: { type: 'Polygon', coordinates: [[[121.0954, 14.6954], [121.0966, 14.6954], [121.0966, 14.6966], [121.0954, 14.6966], [121.0954, 14.6954]]] }, buffer_geojson: null }
  ]
};

const settle = () => new Promise(resolve => setImmediate(resolve));

async function setup({ sample = baseState, withLeaflet = false, authenticated = true, needsBootstrap = false } = {}) {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const dom = new JSDOM(html, { url: 'http://127.0.0.1:3000/', runScripts: 'outside-only' });
  const calls = [];
  let signedIn = authenticated;
  dom.window.fetch = async (path, options) => {
    calls.push({ path, options });
    if (path === '/api/auth/me') {
      return {
        ok: true,
        status: 200,
        json: async () => signedIn
          ? { authenticated: true, demo: sample.demo, needsBootstrap: false, csrfToken: sample.csrfToken, user: structuredClone(sample.user) }
          : { authenticated: false, demo: sample.demo, needsBootstrap }
      };
    }
    if (path === '/api/auth/login' || path === '/api/auth/bootstrap') {
      signedIn = true;
      return {
        ok: true,
        status: path === '/api/auth/bootstrap' ? 201 : 200,
        json: async () => ({ authenticated: true, demo: sample.demo, csrfToken: sample.csrfToken, user: structuredClone(sample.user) })
      };
    }
    if (path === '/api/auth/logout') {
      signedIn = false;
      return { ok: true, status: 200, json: async () => ({ authenticated: false }) };
    }
    if (path === '/api/auth/password') {
      return { ok: true, status: 200, json: async () => ({ updated: true, csrfToken: 'rotated-token' }) };
    }
    if (path === '/api/state') {
      if (!signedIn) return { ok: false, status: 401, json: async () => ({ error: 'Sign in to access SafetyNet.' }) };
      return { ok: true, status: 200, json: async () => structuredClone(sample) };
    }
    if (path.startsWith('/api/nearby')) return { ok: true, status: 200, json: async () => [{ center_id: '1', name: 'Demo Center', remaining_capacity: '1', distance_meters: '150.0' }] };
    if (path === '/api/residents') return { ok: false, status: 409, json: async () => ({ error: 'This household already has a head.', field: 'is_household_head' }) };
    return { ok: true, status: 201, json: async () => ({ household_id: '2' }) };
  };
  dom.window.confirm = () => true;
  if (withLeaflet) dom.window.eval(await readFile(new URL('../node_modules/leaflet/dist/leaflet.js', import.meta.url), 'utf8'));
  dom.window.eval(await readFile(new URL('../public/presentation.js', import.meta.url), 'utf8'));
  dom.window.eval(await readFile(new URL('../public/spatial-map.js', import.meta.url), 'utf8'));
  dom.window.eval(await readFile(new URL('../public/app.js', import.meta.url), 'utf8'));
  await settle();
  await settle();
  return { dom, window: dom.window, document: dom.window.document, calls };
}

function navigate(ctx, page) {
  ctx.window.history.replaceState(null, '', `#${page}`);
  ctx.window.dispatchEvent(new ctx.window.HashChangeEvent('hashchange'));
}
function submit(ctx, id) {
  ctx.document.querySelector(id).dispatchEvent(new ctx.window.Event('submit', { bubbles: true, cancelable: true }));
}

test('Unauthenticated visitors see the sign-in screen with Administrator/Responder quick-fill and can sign in', async () => {
  const ctx = await setup({ authenticated: false });
  try {
    assert.ok(ctx.document.body.classList.contains('auth-locked'));
    assert.ok(ctx.document.querySelector('#login'));
    assert.equal(ctx.calls.some(c => c.path === '/api/state'), false);
    assert.ok(ctx.document.querySelector('[data-fill-user="admin"]'));
    assert.ok(ctx.document.querySelector('[data-fill-user="responder"]'));
    assert.equal(ctx.document.querySelector('[data-fill-user="viewer"]'), null);
    ctx.document.querySelector('[data-fill-user="admin"]').click();
    assert.equal(ctx.document.querySelector('#login-username').value, 'admin');
    assert.equal(ctx.document.querySelector('#login-password').value, 'Admin123!');
    submit(ctx, '#login');
    await settle();
    await settle();
    assert.equal(ctx.document.body.classList.contains('auth-locked'), false);
    assert.ok(ctx.document.querySelector('#user-badge').textContent.includes('Jose Rivera'));
    assert.ok(ctx.document.querySelector('#user-badge').textContent.includes('Administrator'));
    assert.equal(ctx.document.querySelector('#sign-out').hidden, false);
  } finally { ctx.dom.window.close(); }
});

test('Initial administrator setup renders Position as a labeled dropdown defaulting to Administrator', async () => {
  const ctx = await setup({ authenticated: false, needsBootstrap: true });
  try {
    assert.ok(ctx.document.querySelector('#bootstrap'));
    const posSelect = ctx.document.querySelector('select#bootstrap-position');
    assert.ok(posSelect, 'Position must be a <select> dropdown');
    assert.equal(posSelect.value, 'Administrator');
    for (const control of ctx.document.querySelectorAll('#content input,#content select')) {
      assert.ok(ctx.document.querySelector(`label[for="${control.id}"]`));
    }
  } finally { ctx.dom.window.close(); }
});

test('All nine screens render for Administrator with Position dropdown and labeled unique controls', async () => {
  const ctx = await setup();
  try {
    for (const page of ['overview', 'map', 'households', 'residents', 'events', 'shelters', 'officials', 'account', 'guide']) {
      navigate(ctx, page);
      assert.ok(ctx.document.querySelector('#content h1'));
      assert.equal(ctx.document.querySelector('#error').hidden, true);
      for (const input of ctx.document.querySelectorAll('#content input,#content select,#content textarea')) {
        assert.ok(input.id, `${page}: missing control ID`);
        assert.ok(ctx.document.querySelector(`label[for="${input.id}"]`), `${page}: missing label for ${input.id}`);
      }
      const ids = [...ctx.document.querySelectorAll('[id]')].map(e => e.id);
      assert.equal(new Set(ids).size, ids.length, `${page}: duplicate element IDs`);
    }
    navigate(ctx, 'officials');
    const officialPos = ctx.document.querySelector('select#official-position');
    assert.ok(officialPos, 'Official registration position must be a dropdown');
    assert.deepEqual([...officialPos.options].map(o => o.value).filter(Boolean), ['Responder', 'Administrator']);
    navigate(ctx, 'overview');
    assert.equal(ctx.document.querySelector('#report-official_id'), null);
    navigate(ctx, 'shelters');
    assert.equal(ctx.document.querySelector('#checkin-official_id'), null);
  } finally { ctx.dom.window.close(); }
});

test('Responder UI allows field/shelter forms and hides Administrator-only forms', async () => {
  const responderCtx = await setup({ sample: { ...baseState, user: responderUser } });
  try {
    navigate(responderCtx, 'overview');
    assert.ok(responderCtx.document.querySelector('#report'), 'Responder can record safety reports');
    navigate(responderCtx, 'households');
    assert.ok(responderCtx.document.querySelector('#household'), 'Responder can register households');
    navigate(responderCtx, 'residents');
    assert.ok(responderCtx.document.querySelector('#resident'), 'Responder can register residents');
    navigate(responderCtx, 'events');
    assert.equal(responderCtx.document.querySelector('#event'), null, 'Responder cannot create events');
    navigate(responderCtx, 'shelters');
    assert.ok(responderCtx.document.querySelector('#checkin'), 'Responder can check in evacuees');
    assert.equal(responderCtx.document.querySelector('#activation'), null, 'Responder cannot open activations');
    assert.equal(responderCtx.document.querySelector('#center'), null, 'Responder cannot register centers');
    navigate(responderCtx, 'officials');
    assert.equal(responderCtx.document.querySelector('#official'), null, 'Responder cannot register officials');
    assert.equal(responderCtx.document.querySelector('#official-credentials'), null, 'Responder cannot edit credentials');
  } finally { responderCtx.dom.window.close(); }
});

test('Sample presentation aliases are consistent and never mutate the source records', async () => {
  const sample = structuredClone(baseState);
  sample.households[0].address = 'Demo Household A';
  sample.residents[0].full_name = 'Demo Resident A';
  sample.centers[0].name = 'Demo Shelter A';
  sample.activations[0].center_name = 'Demo Shelter A';
  sample.checkins[0].center_name = 'Demo Shelter A';
  sample.checkins[0].full_name = 'Demo Resident A';
  const before = JSON.stringify(sample);
  const ctx = await setup({ sample });
  try {
    navigate(ctx, 'households');
    assert.ok(ctx.document.querySelector('#content').textContent.includes('Reyes household'));
    assert.ok(!ctx.document.querySelector('#content').textContent.includes('Demo Household A'));
    navigate(ctx, 'residents');
    assert.ok(ctx.document.querySelector('#content').textContent.includes('Elena Reyes'));
    navigate(ctx, 'shelters');
    assert.ok(ctx.document.querySelector('#content').textContent.includes('East Community Hall'));
    assert.ok(!ctx.document.querySelector('#content').textContent.includes('Demo Shelter A'));
    assert.equal(JSON.stringify(sample), before);
    const presented = ctx.window.SafetyNetPresentation.state(sample);
    assert.equal(presented.households[0].longitude, sample.households[0].longitude);
    assert.equal(presented.households[0].household_id, sample.households[0].household_id);
    assert.equal(presented.user.full_name, 'Jose Rivera');
    const connected = { ...sample, demo: false };
    assert.equal(ctx.window.SafetyNetPresentation.state(connected), connected);
    assert.equal(ctx.window.SafetyNetPresentation.name('Demo unknown user text', true), 'Demo unknown user text');
    assert.ok(ctx.calls.every(c => !c.options?.method || c.options.method === 'GET'));
  } finally { ctx.dom.window.close(); }
});

test('Map preparation separates event status, skips missing coordinates, and keeps longitude/latitude intact', async () => {
  const ctx = await setup();
  try {
    const sample = structuredClone(baseState);
    sample.households.push({ ...sample.households[0], household_id: '2', latitude: null });
    sample.households.push({ ...sample.households[0], household_id: '3', longitude: 200 });
    const before = JSON.stringify(sample);
    const first = ctx.window.SafetyNetSpatial.prepare(sample, '1');
    assert.equal(first.missing, 2);
    assert.equal(first.points.length, 2);
    assert.equal(first.points[0].status, 'SAFE');
    assert.equal(first.points[0].latitude, 14.695);
    assert.equal(first.points[0].longitude, 121.095);
    assert.equal(first.points[1].status, 'OPEN');
    const other = ctx.window.SafetyNetSpatial.prepare(sample, '2');
    assert.equal(other.points[0].status, 'UNACCOUNTED_FOR');
    assert.equal(other.points[1].status, 'NOT_ACTIVE');
    assert.equal(ctx.window.SafetyNetSpatial.prepare(sample, '1', { households: false, centers: false }).points.length, 0);
    assert.equal(ctx.window.SafetyNetSpatial.prepare(sample, '1', { households: true, centers: false, status: 'NEEDS_RESCUE' }).points.length, 0);
    assert.equal(JSON.stringify(sample), before);
  } finally { ctx.dom.window.close(); }
});

test('Real Leaflet renders markers and controls; map filters, locate, and event switching send no mutations', async () => {
  const ctx = await setup({ withLeaflet: true });
  try {
    navigate(ctx, 'map');
    assert.ok(ctx.document.querySelector('.leaflet-container'));
    assert.equal(ctx.document.querySelectorAll('.leaflet-marker-icon').length, 2);
    assert.ok(ctx.document.querySelectorAll('.leaflet-overlay-pane path').length >= 3, 'Fault trace, fault buffer, and flood contour SVG paths render.');
    assert.ok(ctx.document.querySelector('.leaflet-marker-icon').getAttribute('title').includes('Safe'));
    assert.ok(ctx.document.querySelector('.leaflet-control-attribution').textContent.includes('OpenStreetMap'));
    ctx.document.querySelector('[data-map-key="household-1"]').click();
    assert.ok(ctx.document.querySelector('.leaflet-popup-content').textContent.includes('Safe'));
    assert.ok(ctx.document.querySelector('.leaflet-popup-content').textContent.includes('Critical hazard exposure'));
    ctx.document.querySelector('#map-fit').click();
    ctx.document.querySelector('#map-layer-hazards').checked = false; submit(ctx, '#map-controls');
    assert.equal(ctx.document.querySelectorAll('.leaflet-overlay-pane path').length, 0, 'Unchecking hazard zones hides vector overlays.');
    ctx.document.querySelector('#map-layer-hazards').checked = true; submit(ctx, '#map-controls');
    ctx.document.querySelector('#map-layer-households').checked = false; submit(ctx, '#map-controls');
    assert.equal(ctx.document.querySelectorAll('.leaflet-marker-icon').length, 1);
    ctx.document.querySelector('#map-layer-households').checked = true; submit(ctx, '#map-controls');
    ctx.document.querySelector('#event-filter-select').value = '2'; submit(ctx, '#event-filter');
    assert.ok(ctx.document.querySelector('[title*="Unaccounted for"]'));
    assert.ok(ctx.document.querySelector('[title*="Not activated for this event"]'));
    assert.deepEqual(ctx.calls.map(c => c.path), ['/api/auth/me', '/api/state']);
    navigate(ctx, 'households');
    assert.equal(ctx.document.querySelector('.leaflet-container'), null);
  } finally { ctx.dom.window.close(); }
});

test('Map library failure leaves an accessible table and never sends mutations', async () => {
  const ctx = await setup();
  try {
    navigate(ctx, 'map');
    assert.equal(ctx.document.querySelector('#spatial-map').hidden, true);
    assert.ok(ctx.document.querySelector('#map-status').textContent.includes('could not load'));
    assert.equal(ctx.document.querySelectorAll('.map-locations tbody th[scope="row"]').length, 2);
    ctx.document.querySelector('[data-map-key]').click();
    assert.ok(ctx.document.querySelector('#map-status').textContent.includes('coordinates are listed'));
    assert.deepEqual(ctx.calls.map(c => c.path), ['/api/auth/me', '/api/state']);
  } finally { ctx.dom.window.close(); }
});

test('Database text is escaped; event filtering changes the latest-status results', async () => {
  const ctx = await setup();
  try {
    navigate(ctx, 'households');
    assert.equal(ctx.window.injected, undefined);
    assert.equal(ctx.document.querySelector('#content script'), null);
    assert.ok(ctx.document.querySelector('#content').textContent.includes('<script>window.injected=true</script>'));
    navigate(ctx, 'overview');
    ctx.document.querySelector('#event-filter-select').value = '2'; submit(ctx, '#event-filter');
    assert.ok(ctx.document.querySelector('#content').textContent.includes('Unaccounted for'));
  } finally { ctx.dom.window.close(); }
});

test('Forms send CSRF-protected JSON, preserve non-password drafts, attach credentials, and sign out', async () => {
  const ctx = await setup();
  try {
    navigate(ctx, 'households');
    ctx.document.querySelector('#household-address').value = 'Demo new address';
    navigate(ctx, 'officials');
    ctx.document.querySelector('#official-credentials-official_id').value = '3';
    ctx.document.querySelector('#official-credentials-username').value = 'responder2';
    ctx.document.querySelector('#official-credentials-password').value = 'Responder123!';
    submit(ctx, '#official-credentials');
    await settle();
    await settle();
    const credCall = ctx.calls.find(c => c.path === '/api/officials/3/credentials');
    assert.ok(credCall, 'Attaching credentials posts to /api/officials/:id/credentials');
    assert.equal(JSON.parse(credCall.options.body).username, 'responder2');
    navigate(ctx, 'households');
    assert.equal(ctx.document.querySelector('#household-address').value, 'Demo new address');
    submit(ctx, '#household');
    await settle();
    await settle();
    const call = ctx.calls.find(c => c.path === '/api/households');
    assert.ok(call);
    assert.equal(call.options.headers['X-CSRF-Token'], 'test-token');
    assert.equal(JSON.parse(call.options.body).address, 'Demo new address');
    assert.ok(ctx.document.querySelector('#notice').textContent.includes('Saved successfully'));

    navigate(ctx, 'account');
    ctx.document.querySelector('#change-password-current_password').value = 'Admin123!';
    ctx.document.querySelector('#change-password-new_password').value = 'NewAdmin123!';
    submit(ctx, '#change-password');
    await settle();
    assert.ok(ctx.calls.some(c => c.path === '/api/auth/password'));

    ctx.document.querySelector('#sign-out').click();
    await settle();
    await settle();
    assert.ok(ctx.calls.some(c => c.path === '/api/auth/logout'));
    assert.ok(ctx.document.body.classList.contains('auth-locked'));
    assert.ok(ctx.document.querySelector('#login'));
  } finally { ctx.dom.window.close(); }
});

test('Constraint failures keep the form values, announce the error, and focus the field', async () => {
  const ctx = await setup();
  try {
    navigate(ctx, 'residents');
    ctx.document.querySelector('#resident-full_name').value = 'Duplicate head';
    ctx.document.querySelector('#resident-household_id').value = '1';
    ctx.document.querySelector('#resident-is_household_head').checked = true;
    submit(ctx, '#resident');
    await settle();
    assert.equal(ctx.document.querySelector('#resident-full_name').value, 'Duplicate head');
    assert.equal(ctx.document.querySelector('#resident-is_household_head').getAttribute('aria-invalid'), 'true');
    assert.equal(ctx.document.activeElement.id, 'resident-is_household_head');
    assert.ok(ctx.document.querySelector('#resident .form-message').textContent.includes('already has a head'));
  } finally { ctx.dom.window.close(); }
});

test('Nearby searches, resident filters, and checkout controls work', async () => {
  const ctx = await setup();
  try {
    navigate(ctx, 'households');
    ctx.document.querySelector('#nearby-household_id').value = '1';
    ctx.document.querySelector('#nearby-event_id').value = '1';
    submit(ctx, '#nearby');
    await settle();
    assert.ok(ctx.document.querySelector('#nearby-results').textContent.includes('150.0'));
    navigate(ctx, 'residents');
    const search = ctx.document.querySelector('#resident-search');
    search.value = 'does not exist';
    search.dispatchEvent(new ctx.window.Event('input', { bubbles: true }));
    assert.ok(ctx.document.querySelector('#resident-table').textContent.includes('No residents match'));
    navigate(ctx, 'shelters');
    ctx.document.querySelector('[data-command="/api/checkins/1/checkout"]').click();
    await settle();
    assert.ok(ctx.calls.some(c => c.path === '/api/checkins/1/checkout'));
  } finally { ctx.dom.window.close(); }
});
