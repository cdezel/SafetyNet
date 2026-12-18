const $ = selector => document.querySelector(selector);
const content = $('#content');
let auth = { authenticated: false, demo: false, needsBootstrap: false, user: null, csrfToken: '' };
let state = null, selectedEvent = '', page = 'overview', busy = false;
let mapView = null;
let mapSettings = { households: true, centers: true, hazards: true, status: '' };
const drafts = new Map();
const labels = {
  SAFE:'Safe',NEEDS_ASSISTANCE:'Needs assistance',NEEDS_RESCUE:'Needs rescue',EVACUATED:'Evacuated',
  UNACCOUNTED_FOR:'Unaccounted for',OPEN:'Open',FULL:'Full',CLOSED:'Closed',NOT_ACTIVE:'Not activated',
  SCHEDULED:'Not yet open',NO_EVENT:'No event selected',CRITICAL:'Critical risk',HIGH:'High risk',
  MODERATE:'Moderate risk',LOW:'Low risk',NONE:'Clear',ACTIVE:'Active',INACTIVE:'Inactive'
};
const roleLabels = { ADMIN: 'Administrator', RESPONDER: 'Responder' };
const roleDescriptions = {
  ADMIN: 'Full administrative and operational access: households, residents, safety updates, evacuee check-ins, disaster events, shelter activations, and official accounts.',
  RESPONDER: 'Field and shelter operations: register households and residents, record household safety updates, and check evacuees in or out.'
};
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const value = v => v == null || v === '' ? '<span class="muted">—</span>' : esc(v);
const badge = status => `<span class="badge ${esc(status.toLowerCase())}">${esc(labels[status] || status)}</span>`;
const roleBadge = r => `<span class="badge role-${esc(String(r || '').toLowerCase())}">${esc(roleLabels[r] || r)}</span>`;
const date = v => v ? esc(new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(v))) : '<span class="muted">—</span>';
const householdName = h => `#${h.household_id} · ${h.address}`;
const currentUser = () => state?.user || auth.user || null;
const currentRole = () => currentUser()?.role || '';
const isAdmin = () => currentRole() === 'ADMIN';
const canOperate = () => ['ADMIN', 'RESPONDER'].includes(currentRole());
const event = () => state.events.find(e=>e.event_id === selectedEvent);
const eventOpen = () => event() && !event().ended_at && new Date(event().started_at) <= new Date();
const eventRows = rows => rows.filter(row=>row.event_id === selectedEvent);

function table(caption, headers, rows, empty = 'No records yet.') {
  if (!rows.length) return `<div class="empty">${esc(empty)}</div>`;
  return `<div class="table-wrap" role="region" aria-label="${esc(caption)}" tabindex="0"><table><caption>${esc(caption)}</caption><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function head(title,description,count) {
  return `<div class="page-head"><div><h1 tabindex="-1">${esc(title)}</h1><p class="subtext">${esc(description)}</p></div>${count ? `<span class="count">${esc(count)}</span>` : ''}</div>`;
}
function input(key,name,label,{type='text',required=false,max=200,min,minlength,step,autocomplete,hint}={}) {
  return `<div class="field"><label for="${key}-${name}">${esc(label)} ${required?'<span class="optional">(required)</span>':'<span class="optional">(optional)</span>'}</label>
    <input id="${key}-${name}" name="${name}" type="${type}" ${required?'required':''} ${max?`maxlength="${max}"`:''} ${min!=null?`min="${min}"`:''} ${minlength!=null?`minlength="${minlength}"`:''} ${step?`step="${step}"`:''} ${autocomplete?`autocomplete="${autocomplete}"`:''} aria-describedby="${key}-${name}-error${hint?` ${key}-${name}-hint`:''}">
    ${hint?`<span class="hint" id="${key}-${name}-hint">${esc(hint)}</span>`:''}<span class="field-error" id="${key}-${name}-error"></span></div>`;
}
function area(key,name,label,{required=false,max=4000}={}) {
  return `<div class="field full-width"><label for="${key}-${name}">${esc(label)} <span class="optional">(${required?'required':'optional'})</span></label><textarea id="${key}-${name}" name="${name}" maxlength="${max}" ${required?'required':''} ${name==='address'?'autocomplete="street-address"':''} aria-describedby="${key}-${name}-error"></textarea><span class="field-error" id="${key}-${name}-error"></span></div>`;
}
function select(key,name,label,options,selected='',{required=true}={}) {
  return `<div class="field"><label for="${key}-${name}">${esc(label)} <span class="optional">(${required?'required':'optional'})</span></label><select id="${key}-${name}" name="${name}" ${required?'required':''} aria-describedby="${key}-${name}-error"><option value="">Choose ${esc(label.toLowerCase())}</option>${options.map(([id,name])=>`<option value="${esc(id)}" ${String(id)===String(selected)?'selected':''}>${esc(name)}</option>`).join('')}</select><span class="field-error" id="${key}-${name}-error"></span></div>`;
}
function check(key,name,label) {
  return `<div><label class="check" for="${key}-${name}"><input type="checkbox" name="${name}" id="${key}-${name}" aria-describedby="${key}-${name}-error">${esc(label)}</label><span class="field-error" id="${key}-${name}-error"></span></div>`;
}
const householdOptions = () => state.households.map(h=>[h.household_id,householdName(h)]);
const officialSelectOptions = () => state.officials.map(o=>[o.official_id,`${o.full_name} (${o.username ? `@${o.username} · ${roleLabels[o.role] || o.role}` : `${o.position} · No login yet`})`]);
const positionOptions = () => [['Responder','Responder — Households, residents, safety updates & check-ins'],['Administrator','Administrator — Full operations, events, shelters & official accounts']];
const roleOptions = () => [['RESPONDER','Responder — Households, residents, safety updates & check-ins'],['ADMIN','Administrator — Full operations, events, shelters & official accounts']];
const eventOptions = () => state.events.filter(e=>!e.ended_at && new Date(e.started_at)<=new Date()).map(e=>[e.event_id,e.event_name]);
const locationFields = key => `${input(key,'longitude','Longitude',{type:'number',max:null,min:-180,step:'any',hint:'From -180 to 180. Enter both coordinates or neither.'})}${input(key,'latitude','Latitude',{type:'number',max:null,min:-90,step:'any',hint:'From -90 to 90.'})}`;
function form(key,title,endpoint,fields,button,description='',collapsed=false,{apiTemplate=''}={}) {
  const apiAttr = apiTemplate ? `data-api-template="${esc(apiTemplate)}"` : `data-api="${esc(endpoint)}"`;
  const inside = `<form id="${key}" action="${esc(endpoint)}" method="post" ${apiAttr} aria-labelledby="${key}-title">
    <h2 id="${key}-title">${esc(title)}</h2>${description?`<p class="subtext">${esc(description)}</p>`:'<p class="hint">Fields marked required must be filled in.</p>'}
    <div class="form-grid">${fields}</div><div class="form-actions"><button type="submit">${esc(button)}</button><p class="form-message" role="status"></p></div></form>`;
  return collapsed ? `<details class="panel" id="${key}-details"><summary>${esc(title)}</summary>${inside}</details>` : `<section class="panel">${inside}</section>`;
}
function eventFilter() {
  return `<section class="panel toolbar"><form id="event-filter" action="/" method="get" aria-label="Filter by disaster event"><div class="field"><label for="event-filter-select">Disaster event</label><select id="event-filter-select" name="event_id"><option value="">Choose an event</option>${state.events.map(e=>`<option value="${esc(e.event_id)}" ${e.event_id===selectedEvent?'selected':''}>${esc(e.event_name)}${e.ended_at?' · Ended':''}</option>`).join('')}</select></div><button type="submit" class="secondary">View event</button></form></section>`;
}
function brandMark() {
  return `<div class="auth-brand"><svg viewBox="0 0 32 36" width="32" height="36" aria-hidden="true"><path d="M16 2 29 7v10c0 8-7 13-13 17C10 30 3 25 3 17V7Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="m9 17 5 5 10-11" fill="none" stroke="currentColor" stroke-width="2"/></svg><div><strong>SafetyNet</strong><span>Batasan Hills · Barangay operations</span></div></div>`;
}
function loginView() {
  const demoBox = auth.demo ? `<section class="demo-accounts" aria-labelledby="demo-accounts-title">
    <h2 id="demo-accounts-title">Demo accounts (isolated sample database)</h2>
    <p class="hint">Choose a role to fill the sign-in form and test role-based permissions.</p>
    <div class="demo-account-list">
      <div class="demo-account-row"><div><strong>${roleBadge('ADMIN')} <code>admin</code> / <code>Admin123!</code></strong><small>Jose Rivera · Full access, events, shelters &amp; officials</small></div><button type="button" class="secondary" data-fill-user="admin" data-fill-pass="Admin123!">Use Administrator</button></div>
      <div class="demo-account-row"><div><strong>${roleBadge('RESPONDER')} <code>responder</code> / <code>Responder123!</code></strong><small>Maria Navarro · Households, residents, reports &amp; check-ins</small></div><button type="button" class="secondary" data-fill-user="responder" data-fill-pass="Responder123!">Use Responder</button></div>
    </div>
  </section>` : '';
  return `<div class="auth-shell"><section class="panel">${brandMark()}
    <form id="login" class="auth-form" action="/api/auth/login" method="post" data-auth-api="/api/auth/login" aria-labelledby="login-title">
      <h1 id="login-title" tabindex="-1">Sign in</h1>
      <p class="subtext">Sign in with your Barangay Official account. Reports and shelter check-ins are automatically attributed to your session.</p>
      <div class="form-grid">
        ${input('login','username','Username',{required:true,max:60,autocomplete:'username'})}
        ${input('login','password','Password',{type:'password',required:true,max:128,autocomplete:'current-password'})}
      </div>
      <div class="form-actions"><button type="submit">Sign in</button><p class="form-message" role="status"></p></div>
    </form>
  </section>${demoBox}</div>`;
}
function bootstrapView() {
  return `<div class="auth-shell"><section class="panel">${brandMark()}
    <form id="bootstrap" class="auth-form" action="/api/auth/bootstrap" method="post" data-auth-api="/api/auth/bootstrap" aria-labelledby="bootstrap-title">
      <h1 id="bootstrap-title" tabindex="-1">Create initial administrator</h1>
      <p class="subtext">No official login accounts exist in this database yet. Create the first Administrator account to unlock SafetyNet.</p>
      <div class="form-grid">
        ${input('bootstrap','full_name','Full name',{required:true,max:150,autocomplete:'name'})}
        ${select('bootstrap','position','Position',[['Administrator','Administrator']],'Administrator')}
        ${input('bootstrap','username','Username',{required:true,max:60,autocomplete:'username',hint:'3–60 lowercase letters, numbers, dots, hyphens, or underscores.'})}
        ${input('bootstrap','password','Password',{type:'password',required:true,max:128,minlength:8,autocomplete:'new-password',hint:'Use at least 8 characters.'})}
      </div>
      <div class="form-actions"><button type="submit">Create administrator account</button><p class="form-message" role="status"></p></div>
    </form>
  </section></div>`;
}

function locationTable(points) {
  if (!points.length) return '<div class="empty">No mapped locations match these filters.</div>';
  return `<div class="table-wrap map-locations" role="region" aria-labelledby="map-location-caption" tabindex="0"><table>
    <caption id="map-location-caption">The same locations and statuses shown on the map</caption>
    <thead><tr><th scope="col">Location</th><th scope="col">Type / Status</th><th scope="col">Details</th><th scope="col">Latitude / Longitude</th><th scope="col">Action</th></tr></thead>
    <tbody>${points.map(p => `<tr><th scope="row">${esc(p.name)}</th><td>${esc(p.type)}<small>${badge(p.status)}</small></td>
      <td>${esc(p.detail)}${p.riskLevel && p.riskLevel !== 'NONE' ? `<small>${badge(p.riskLevel)}</small>` : ''}<small>${esc(p.address)}</small></td><td>${esc(p.latitude.toFixed(5))}, ${esc(p.longitude.toFixed(5))}</td>
      <td><button type="button" class="secondary row-action" data-map-key="${esc(p.key)}" aria-label="Locate ${esc(p.name)} on map">Locate</button></td></tr>`).join('')}</tbody>
    </table></div>`;
}
function spatial() {
  const { points, hazards, missing } = window.SafetyNetSpatial.prepare(state, selectedEvent, mapSettings);
  const safetyOptions = ['SAFE','NEEDS_ASSISTANCE','NEEDS_RESCUE','EVACUATED','UNACCOUNTED_FOR'];
  return head('Spatial map','Explore household safety, synthetic hazard zones, and evacuation center availability for the selected event.',`${points.length} mapped locations · ${hazards.length} hazard overlays`) + eventFilter() +
    `<section class="panel map-panel" aria-labelledby="map-heading"><div class="panel-head"><h2 id="map-heading">Households, hazard zones, and evacuation centers</h2><button type="button" class="secondary" id="map-fit">Show all locations</button></div>
    <form id="map-controls" action="/" method="get" aria-label="Filter map layers" class="map-controls">
      <fieldset><legend>Visible layers</legend><div class="choices">
        <label class="check" for="map-layer-households"><input id="map-layer-households" name="households" type="checkbox" ${mapSettings.households?'checked':''}>Households (H)</label>
        <label class="check" for="map-layer-centers"><input id="map-layer-centers" name="centers" type="checkbox" ${mapSettings.centers?'checked':''}>Evacuation centers (C)</label>
        <label class="check" for="map-layer-hazards"><input id="map-layer-hazards" name="hazards" type="checkbox" ${mapSettings.hazards?'checked':''}>Hazard zones (Fault / Flood)</label>
      </div></fieldset>
      <div class="field"><label for="map-household-status">Household safety filter</label><select name="status" id="map-household-status"><option value="">All statuses</option>${safetyOptions.map(s=>`<option value="${s}" ${s===mapSettings.status?'selected':''}>${esc(labels[s])}</option>`).join('')}</select></div>
      <button type="submit" class="secondary">Apply filters</button>
    </form>
    <div class="map-legend" aria-label="Map legend"><span><b class="legend-household">H</b> Household</span><span><b class="legend-center">C</b> Evacuation center</span><span><b class="legend-fault" aria-hidden="true"></b> Fault buffer (synthetic)</span><span><b class="legend-flood" aria-hidden="true"></b> Flood contour (synthetic)</span>
      ${['SAFE','NEEDS_ASSISTANCE','NEEDS_RESCUE','EVACUATED','UNACCOUNTED_FOR','OPEN','FULL','CLOSED','NOT_ACTIVE','SCHEDULED'].map(s=>badge(s)).join(' ')}</div>
    <p class="hint" id="map-help">Drag to pan; use + / − to zoom. With the map focused, use arrow keys to pan. Tab moves through markers and controls. Map locations cannot be moved or saved.</p>
    <div id="spatial-map" class="spatial-map" role="region" aria-label="Household and evacuation center map" aria-describedby="map-help" tabindex="0"></div>
    <p class="hint map-status" id="map-status" role="status">Loading street background… Internet is needed for streets; markers use the stored coordinates.</p>
    ${missing?`<p class="hint">${missing} matching records have no valid coordinates and cannot be plotted.</p>`:''}
    </section><section class="panel"><h2>Mapped locations</h2><p class="subtext">Browse the same information here, or select Locate to open a marker.</p>${locationTable(points)}</section>`;
}

function overview() {
  const rows = eventRows(state.statuses);
  const centers = eventRows(state.activations).filter(a=>!a.closed_at);
  const count = status => rows.filter(r=>r.safety_status===status).length;
  const urgent = count('NEEDS_RESCUE')+count('NEEDS_ASSISTANCE');
  const me = currentUser();
  let html = head('Household safety overview','Review the latest household reports for one disaster event.') + eventFilter();
  if (!selectedEvent) return html + '<div class="empty">Create a disaster event to start monitoring household safety.</div>';
  html += `<div class="stats"><div class="stat"><strong>${rows.length}</strong><span>Households monitored</span></div><div class="stat urgent"><strong>${urgent}</strong><span>Need assistance or rescue</span></div><div class="stat"><strong>${count('UNACCOUNTED_FOR')}</strong><span>Unaccounted for</span></div><div class="stat"><strong>${centers.reduce((n,a)=>n+Number(a.current_occupancy),0)}</strong><span>Evacuees in open centers</span></div></div>`;
  html += `<section class="panel"><div class="panel-head"><h2>Latest household status</h2>${badge(event().ended_at?'CLOSED':'OPEN')}</div>${table('One latest status per household for the selected event',['Household','Safety status','Last reported','Remarks'],rows.map(r=>[`<strong>#${esc(r.household_id)}</strong><small>${esc(r.address)}</small>`,badge(r.safety_status),date(r.reported_at),value(r.remarks)]),'No households registered yet. Add one in Households.')}</section>`;
  if (eventOpen() && canOperate()) html += form('report','Record a safety update','/api/reports',
    select('report','household_id','Household',householdOptions())+select('report','event_id','Event',eventOptions(),selectedEvent)+
    `<fieldset class="full-width"><legend>Safety status (required)</legend><div class="choices">${Object.entries(labels).filter(([k])=>['SAFE','NEEDS_ASSISTANCE','NEEDS_RESCUE','EVACUATED'].includes(k)).map(([k,v])=>`<label class="check" for="report-status-${k}"><input id="report-status-${k}" type="radio" name="safety_status" value="${k}" required aria-describedby="report-safety_status-error">${esc(v)}</label>`).join('')}</div><span class="field-error" id="report-safety_status-error"></span></fieldset>`+
    area('report','remarks','Remarks'),'Save safety report',`Recording as ${me.full_name} (${roleLabels[me.role] || me.role}). Each update adds a report while preserving earlier history.`);
  else if (!canOperate()) html += '<p class="notice">Sign in as a responder or administrator to record safety updates.</p>';
  else html += '<p class="notice">This event has ended or has not started. Its reports are available for review.</p>';
  html += `<section class="panel"><h2>Report history</h2>${table('All reports for the selected event, newest first',['Household','Status','Reported by','Time','Remarks'],eventRows(state.reports).map(r=>[`#${esc(r.household_id)}`,badge(r.safety_status),esc(r.official_name),date(r.reported_at),value(r.remarks)]),'No reports yet. Households stay unaccounted for until an official records a report.')}</section>`;
  return html;
}
function households() {
  return head('Households','Register household addresses and locations. Member counts and hazard exposure are derived from database views.',`${state.households.length} registered`)+
    `<section class="panel">${table('Household registry',['ID / Address','Zone','Members','Hazard risk','Housing materials','Coordinates'],state.households.map(h=>[`<strong>#${esc(h.household_id)}</strong><small>${esc(h.address)}</small>`,value(h.zone_name),value(h.member_count),`${badge(h.highest_risk_level || 'NONE')}${h.matched_hazards?`<small>${esc(h.matched_hazards)}</small>`:''}`,value(h.housing_materials),h.longitude==null?'Not recorded':`${esc(h.longitude)}, ${esc(h.latitude)}`]))}</section>`+
    (canOperate() ? form('household','Register a household','/api/households',input('household','zone_name','Zone / purok',{max:100})+input('household','housing_materials','Housing materials',{max:200})+area('household','address','Address',{required:true})+locationFields('household'),'Save household','All households belong to the Batasan Hills pilot. Coordinates are optional.') : '')+
    `<section class="panel"><form id="nearby" action="/api/nearby" method="get" aria-labelledby="nearby-title"><h2 id="nearby-title">Find nearby evacuation centers</h2><p class="subtext">Find open centers with available places within 5 km. Distance is geographic, not a travel route.</p><div class="form-grid">${select('nearby','household_id','Household',householdOptions())}${select('nearby','event_id','Event',eventOptions(),selectedEvent)}</div><div class="form-actions"><button type="submit">Find nearby centers</button><p class="form-message" role="status"></p></div><div id="nearby-results"></div></form></section>`;
}
function residentFlags(r) {
  const flags = [r.is_household_head?'Household head':null,r.is_pwd?'PWD':null,r.is_pregnant?'Pregnant':null,r.is_bedridden?'Bedridden':null,r.age_years>=60?'Senior':null].filter(Boolean);
  return flags.length ? flags.map(f=>`<span class="badge">${esc(f)}</span>`).join(' ') : '<span class="muted">None recorded</span>';
}
function residents() {
  return head('Residents','Maintain household membership and identify residents who may need additional support.',`${state.residents.length} registered`)+
    `<section class="panel"><search class="filterline"><div class="field"><label for="resident-search">Search resident name or household address</label><input id="resident-search" type="search" name="q" autocomplete="off"></div><label class="check" for="vulnerable-only"><input id="vulnerable-only" type="checkbox">Show vulnerable residents only</label></search><div id="resident-table">${residentTable(state.residents)}</div></section>`+
    (canOperate() ? form('resident','Register a resident','/api/residents',input('resident','full_name','Full name',{required:true,max:150,autocomplete:'name'})+select('resident','household_id','Household',householdOptions())+
      input('resident','birthdate','Birthdate',{type:'date',max:null})+input('resident','contact_number','Contact number',{type:'tel',max:30,autocomplete:'tel'})+
      `<fieldset class="full-width"><legend>Household role and support needs</legend><div class="choices">${check('resident','is_household_head','Household head')}${check('resident','is_pwd','Person with disability')}${check('resident','is_pregnant','Pregnant')}${check('resident','is_bedridden','Bedridden')}</div></fieldset>`+
      area('resident','medical_notes','Medical notes'),'Save resident','Senior status is derived from birthdate. A household can have at most one designated head.') : '');
}
function residentTable(rows) {
  return table('Residents and recorded support needs',['Resident','Household','Age','Contact','Role / Support needs','Medical notes'],rows.map(r=>[`<strong>${esc(r.full_name)}</strong><small>Resident #${esc(r.resident_id)}</small>`,`#${esc(r.household_id)}<small>${esc(r.address)}</small>`,value(r.age_years),value(r.contact_number),residentFlags(r),value(r.medical_notes)]),'No residents match these filters.');
}
function events() {
  const headers = isAdmin() ? ['Event','Type','Started','Ended','Action'] : ['Event','Type','Started','Ended','Status'];
  return head('Disaster events','Keep safety reports and evacuation activity separate for each disaster or drill.')+
    `<section class="panel">${table('Disaster and drill history',headers,state.events.map(e=>[`<strong>${esc(e.event_name)}</strong><small>Event #${esc(e.event_id)}</small>`,esc(e.event_type),date(e.started_at),date(e.ended_at),!e.ended_at?(isAdmin()?`<button type="button" class="secondary row-action" data-command="/api/events/${esc(e.event_id)}/end" data-confirm="End this event? It will stop accepting new reports and activations.">End event</button>`:badge('OPEN')):badge('CLOSED')]))}</section>`+
    (isAdmin() ? form('event','Create a disaster event','/api/events',input('event','event_name','Event name',{required:true,max:150})+input('event','event_type','Event type',{required:true,max:50,hint:'For example: FLOOD, EARTHQUAKE, or DRILL.'}),'Create event','The start time is recorded when you save. Close all its center activations before ending an event.') : '<p class="notice">Only barangay administrators can create or end disaster events.</p>');
}
function shelters() {
  const activations = eventRows(state.activations);
  const admissions = eventRows(state.checkins);
  const activeResidents = new Set(state.checkins.filter(c=>!c.checked_out_at).map(c=>c.resident_id));
  const me = currentUser();
  let html = head('Evacuation centers','Open centers for an event, admit residents, and monitor available places.')+eventFilter();
  const activationHeaders = isAdmin() ? ['Center / Activation','Occupancy','Available','Status','Action'] : ['Center / Activation','Occupancy','Available','Status','Closed'];
  html += `<section class="panel"><h2>Center activations</h2>${table('Activations for the selected event',activationHeaders,activations.map(a=>[`<strong>${esc(a.center_name)}</strong><small>Activation #${esc(a.activation_id)}</small>`,`${esc(a.current_occupancy)} / ${esc(a.capacity)}`,value(a.remaining_capacity),badge(a.center_status),!a.closed_at?(isAdmin()?`<button type="button" class="secondary row-action" data-command="/api/activations/${esc(a.activation_id)}/close" data-confirm="Close this center activation? All occupants must be checked out first.">Close activation</button>`:'<span class="muted">Active</span>'):date(a.closed_at)]),'No activations for this event.')}<p class="hint">Occupancy counts individual check-ins with no checkout time. Closing requires zero occupants.</p></section>`;
  const options = activations.filter(a=>!a.closed_at && new Date(a.opened_at)<=new Date()).map(a=>[a.activation_id,`${a.center_name} · ${a.remaining_capacity} places available`]);
  if (eventOpen() && canOperate()) html += form('checkin','Check in a resident','/api/checkins',select('checkin','activation_id','Center activation',options)+select('checkin','resident_id','Resident',state.residents.filter(r=>!activeResidents.has(r.resident_id)).map(r=>[r.resident_id,`${r.full_name} · Household #${r.household_id}`])),'Check in resident',`Admitting as ${me.full_name} (${roleLabels[me.role] || me.role}). A resident can have only one active admission. Full centers reject additional check-ins.`);
  const admissionHeaders = canOperate() ? ['Resident','Center','Admitted','Checked out','Official','Action'] : ['Resident','Center','Admitted','Checked out','Official'];
  html += `<section class="panel"><h2>Admission history</h2>${table('Check-ins and checkouts for the selected event',admissionHeaders,admissions.map(c=>{
    const base = [esc(c.full_name),esc(c.center_name),date(c.checked_in_at),date(c.checked_out_at),esc(c.official_name)];
    if (canOperate()) base.push(!c.checked_out_at?`<button type="button" class="secondary row-action" data-command="/api/checkins/${esc(c.checkin_id)}/checkout" data-confirm="Check out this resident? Their place will become available.">Check out</button>`:'Completed');
    return base;
  }),'No admissions for this event.')}</section>`;
  const alreadyOpen = new Set(state.activations.filter(a=>!a.closed_at).map(a=>a.center_id));
  if (isAdmin()) html += form('activation','Open a center for an event','/api/activations',select('activation','center_id','Evacuation center',state.centers.filter(c=>!alreadyOpen.has(c.center_id)).map(c=>[c.center_id,c.name]))+select('activation','event_id','Event',eventOptions(),selectedEvent),'Open center','Each physical center can have only one open activation, including across different events.');
  html += `<section class="panel"><h2>Permanent center directory</h2>${table('All registered centers, including inactive ones',['Center','Address','Capacity','Coordinates'],state.centers.map(c=>[`<strong>${esc(c.name)}</strong><small>Center #${esc(c.center_id)}</small>`,esc(c.address),esc(c.capacity),c.longitude==null?'Not recorded':`${esc(c.longitude)}, ${esc(c.latitude)}`]))}</section>`;
  if (isAdmin()) html += form('center','Register an evacuation center','/api/centers',input('center','name','Center name',{required:true,max:150})+input('center','capacity','Capacity (people)',{required:true,type:'number',min:1,max:null,step:1})+area('center','address','Address',{required:true})+locationFields('center'),'Save center','Registration adds the center to the directory. Open an activation separately to admit residents.',true);
  return html;
}
function officials() {
  const me = currentUser();
  const headers = isAdmin() ? ['ID','Name & Position','Account & Role','Status','Last sign-in','Action'] : ['ID','Name & Position','Account & Role','Status','Last sign-in'];
  const rows = state.officials.map(o => {
    const accountCell = o.username ? `<code>@${esc(o.username)}</code> ${roleBadge(o.role)}` : '<span class="muted">No login yet</span>';
    const statusCell = o.username ? badge(o.is_active ? 'ACTIVE' : 'INACTIVE') : '<span class="muted">Directory only</span>';
    const base = [esc(o.official_id),`<strong>${esc(o.full_name)}</strong><small>${esc(o.position)}</small>`,accountCell,statusCell,date(o.last_login_at)];
    if (isAdmin()) {
      if (String(o.official_id) === String(me.official_id)) {
        base.push('<span class="muted">Current session</span>');
      } else if (!o.username) {
        base.push('<span class="muted">Attach login below</span>');
      } else {
        const nextActive = !o.is_active;
        const label = nextActive ? 'Activate' : 'Deactivate';
        const confirm = nextActive
          ? `Reactivate ${o.full_name}'s account? They will be able to sign in again.`
          : `Deactivate ${o.full_name}'s account? Any active sessions will be signed out immediately.`;
        base.push(`<button type="button" class="secondary row-action" data-command="/api/officials/${esc(o.official_id)}/status" data-payload="${esc(JSON.stringify({is_active:nextActive}))}" data-confirm="${esc(confirm)}">${label}</button>`);
      }
    }
    return base;
  });
  let html = head('Barangay officials','Manage personnel identities, login accounts, and role-based permissions.',`${state.officials.length} personnel`)+
    `<section class="panel">${table('Official directory and access roles',headers,rows)}</section>`;
  if (isAdmin()) {
    html += form('official','Register an official','/api/officials',
      input('official','full_name','Full name',{required:true,max:150,autocomplete:'name'})+
      select('official','position','Position',positionOptions(),'Responder')+
      input('official','username','Username',{max:60,autocomplete:'off',hint:'Optional. Leave username and password blank for a directory-only official.'})+
      input('official','password','Initial password',{type:'password',max:128,minlength:8,autocomplete:'new-password',hint:'Required when setting a username. At least 8 characters.'}),
      'Save official','Create a new Administrator or Responder official with optional SafetyNet login credentials.');
    html += form('official-credentials','Manage official login & role','/api/officials',
      select('official-credentials','official_id','Official',officialSelectOptions())+
      select('official-credentials','role','Position / Role',roleOptions(),'',{required:false})+
      input('official-credentials','username','Username',{max:60,autocomplete:'off',hint:'Required to enable login for an official without one. Leave blank to keep existing username.'})+
      input('official-credentials','password','New password',{type:'password',max:128,minlength:8,autocomplete:'new-password',hint:'Required when enabling login, or enter 8+ characters to reset password.'}),
      'Update credentials & role','Attach login credentials to an existing official, switch between Administrator and Responder, or reset their password.',true,{apiTemplate:'/api/officials/{official_id}/credentials'});
  } else {
    html += '<p class="notice">Only barangay administrators can register officials or modify login credentials.</p>';
  }
  return html;
}
function account() {
  const me = currentUser();
  return head('My account','Review your signed-in official identity, role permissions, and password settings.')+
    `<section class="panel"><h2>Signed-in official</h2>
      <dl class="profile-grid">
        <div class="profile-item"><dt>Full name</dt><dd>${esc(me.full_name)}</dd></div>
        <div class="profile-item"><dt>Position</dt><dd>${esc(me.position)}</dd></div>
        <div class="profile-item"><dt>Username</dt><dd><code>@${esc(me.username)}</code></dd></div>
        <div class="profile-item"><dt>Access role</dt><dd>${roleBadge(me.role)}</dd></div>
        <div class="profile-item"><dt>Last sign-in</dt><dd>${date(me.last_login_at)}</dd></div>
      </dl>
      <p class="hint profile-hint">${esc(roleDescriptions[me.role] || '')}</p>
    </section>`+
    form('change-password','Change password','/api/auth/password',
      input('change-password','current_password','Current password',{type:'password',required:true,max:128,autocomplete:'current-password'})+
      input('change-password','new_password','New password',{type:'password',required:true,max:128,minlength:8,autocomplete:'new-password',hint:'Use at least 8 characters. Other sessions for your account will be signed out.'}),
      'Update password','Password hashes are stored with salted scrypt in PostgreSQL.');
}
function guide() {
  return head('System walkthrough','Use these steps to present the database features through the application.')+
    `<section class="panel"><h2>A short presentation</h2><ol class="guide-list"><li><strong>Demonstrate role-based authentication.</strong><p>Sign in as Administrator and Responder. Managing disaster events, shelter activations, permanent centers, and official accounts requires Administrator, while Responders handle households, residents, safety updates, and shelter check-ins. Safety updates and admissions are automatically attributed to the signed-in official.</p></li><li><strong>Review the household registry.</strong><p>Open Households and Residents. Add a household, then assign a resident to it. The member count updates automatically.</p></li><li><strong>Review the spatial map.</strong><p>Open Spatial map and choose an event. Select household and evacuation center markers to see safety status and occupancy. Filtering, panning, zooming, and locating markers only change the display.</p></li><li><strong>Present household safety reports.</strong><p>Choose the earthquake response exercise in Safety overview. Record a new status for a household. The latest status changes while the earlier reports remain in Report history. Switch to the flood response exercise to show that reports are event-specific.</p></li><li><strong>Present database constraints.</strong><p>Try adding a second household head to Household #1. PostgreSQL rejects the duplicate and the form explains why. The failed insert does not add a resident.</p></li><li><strong>Present occupancy and checkout.</strong><p>The sample earthquake exercise begins with East Community Hall full. Attempt another check-in there to see the capacity check. Check out an occupant, then admit a resident. Occupancy and available places update.</p></li><li><strong>Present spatial queries.</strong><p>In Households, find nearby centers for Household #1 and the earthquake exercise. The query uses PostGIS to return open centers within 5 km that have available space.</p></li><li><strong>Close the response.</strong><p>Check out all occupants before closing an activation. Close all an event’s activations before ending the event. Records remain available for review.</p></li></ol></section>
    <section class="panel"><h2>How the system works</h2><p>Twelve normalized PostgreSQL tables (including <code>user_account</code> and <code>user_session</code>), identity primary keys, foreign keys, partial unique indexes, append-only reporting, four database views, transaction-based capacity checks, PostGIS spatial queries (nearby shelters, fault-line buffers, and flood-contour intersections), and persistent role-based authentication with salted scrypt password hashes and HttpOnly sessions.</p><p>Household safety reports and check-ins are separate records. A check-in does not automatically mark an entire household evacuated.</p><p class="subtext">Sample names, locations, and hazard geometries are synthetic; the map does not establish real shelters, official hazard boundaries, or safe routes. Companion PostgreSQL least-privilege roles are provided in <code>safetynet_dataad_roles.sql</code>.</p></section>`;
}

function saveDrafts() {
  content.querySelectorAll('form[data-api],form[data-api-template]').forEach(form=>{
    drafts.set(form.id,[...form.elements].filter(e=>e.name && e.type !== 'password').map(e=>({name:e.name,value:e.value,checked:e.checked,type:e.type})));
  });
}
function restoreDrafts() {
  content.querySelectorAll('form[data-api],form[data-api-template]').forEach(form=>{
    for (const item of drafts.get(form.id) || []) {
      const candidates = [...form.elements].filter(e=>e.name===item.name && (e.type!=='radio' || e.value===item.value));
      for (const element of candidates) {
        if (['checkbox','radio'].includes(element.type)) element.checked=item.checked;
        else element.value=item.value;
      }
    }
  });
}
function updateHeaderUser() {
  const me = currentUser();
  const badgeEl = $('#user-badge');
  const signOutEl = $('#sign-out');
  if (me) {
    badgeEl.innerHTML = `${esc(me.full_name)} ${roleBadge(me.role)}`;
    badgeEl.hidden = false;
    signOutEl.hidden = false;
  } else {
    badgeEl.innerHTML = '';
    badgeEl.hidden = true;
    signOutEl.hidden = true;
  }
}
function renderAuth(focus=false) {
  document.body.classList.add('auth-locked');
  updateHeaderUser();
  mapView?.destroy(); mapView = null;
  content.innerHTML = auth.needsBootstrap ? bootstrapView() : loginView();
  if (focus) content.querySelector('h1')?.focus();
  document.title = auth.needsBootstrap ? 'Initial setup · SafetyNet' : 'Sign in · SafetyNet';
}
function render(focus=false) {
  if (!auth.authenticated) { renderAuth(focus); return; }
  if (!state) return;
  document.body.classList.remove('auth-locked');
  updateHeaderUser();
  page = location.hash.slice(1) || 'overview';
  const pages = {overview,map:spatial,households,residents,events,shelters,officials,account,guide};
  if (!pages[page]) page='overview';
  document.querySelectorAll('[data-page]').forEach(a=>{if(a.dataset.page===page)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  mapView?.destroy(); mapView=null;
  content.innerHTML=pages[page]();
  if (page === 'map') {
    const { points, hazards } = window.SafetyNetSpatial.prepare(state,selectedEvent,mapSettings);
    mapView=window.SafetyNetSpatial.mount($('#spatial-map'),points,$('#map-status'),hazards);
  }
  restoreDrafts();
  if (focus) content.querySelector('h1')?.focus();
  document.title=`${content.querySelector('h1')?.textContent || 'SafetyNet'} · SafetyNet`;
}
async function request(path,options={}) {
  let response;
  try {response=await fetch(path,options);} catch {throw new Error('The local server is unreachable. Start the app in your terminal, then try again.');}
  const data=await response.json();
  if(!response.ok){const error=new Error(data.error || 'Request failed.');error.field=data.field;error.status=response.status;throw error;}
  return data;
}
function showError(error){$('#error').textContent=error.message;$('#error').hidden=false;}
async function refresh({preserve=true}={}) {
  if(preserve)saveDrafts();
  const data=await request('/api/state');
  state=window.SafetyNetPresentation.state(data);
  auth = { authenticated: true, demo: data.demo, needsBootstrap: false, user: state.user, csrfToken: data.csrfToken };
  if(!data.events.some(e=>e.event_id===selectedEvent)) selectedEvent=(data.events.find(e=>!e.ended_at && data.activations.some(a=>a.event_id===e.event_id && !a.closed_at)) || data.events.find(e=>!e.ended_at) || data.events[0])?.event_id || '';
  $('#connection').textContent='PostgreSQL connected · Batasan Hills';
  $('#mode-notice').textContent=data.demo?'Sample workspace · Names and locations are fictional.':'Connected workspace · Authenticated forms save changes to your configured PostgreSQL database.';
  $('#error').hidden=true;
  render();
}
async function boot({notice='',error=''}={}) {
  const me = await request('/api/auth/me');
  auth = me;
  if (me.authenticated) {
    await refresh({ preserve: false });
  } else {
    state = null;
    drafts.clear();
    renderAuth(true);
  }
  if (notice) $('#notice').textContent = notice;
  if (error) showError(new Error(error));
}
function clearErrors(form) {
  form.querySelectorAll('[aria-invalid]').forEach(e=>e.removeAttribute('aria-invalid'));
  form.querySelectorAll('.field-error').forEach(e=>e.textContent='');
}
content.addEventListener('input',event=>{
  const target=event.target;
  target.removeAttribute('aria-invalid');
  if(target.name){const error=target.form?.querySelector(`#${target.form.id}-${target.name}-error`);if(error)error.textContent='';}
  if(target.id==='resident-search' || target.id==='vulnerable-only'){
    const q=$('#resident-search').value.toLowerCase().trim(),vulnerable=$('#vulnerable-only').checked;
    $('#resident-table').innerHTML=residentTable(state.residents.filter(r=>(!q || `${r.full_name} ${r.address}`.toLowerCase().includes(q)) && (!vulnerable || r.is_pwd || r.is_pregnant || r.is_bedridden || r.age_years>=60)));
  }
});
content.addEventListener('submit',async event=>{
  event.preventDefault();
  const form=event.target;
  if(busy)return;
  if(form.id==='event-filter'){
    saveDrafts();selectedEvent=form.elements.event_id.value;drafts.delete('report');drafts.delete('activation');render();return;
  }
  if (form.id === 'map-controls') {
    mapSettings={households:form.elements.households.checked,centers:form.elements.centers.checked,hazards:form.elements.hazards.checked,status:form.elements.status.value};
    render(); return;
  }
  const button=form.querySelector('button[type=submit]'),message=form.querySelector('.form-message');
  clearErrors(form);
  const data=Object.fromEntries(new FormData(form));
  form.querySelectorAll('input[type=checkbox]').forEach(e=>data[e.name]=e.checked);
  busy=true;button.disabled=true;
  message.textContent=form.id==='nearby'?'Searching…':form.dataset.authApi?'Signing in…':'Saving…';
  $('#notice').textContent='';$('#error').hidden=true;
  try {
    if (form.dataset.authApi) {
      const res = await request(form.dataset.authApi, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      auth = res;
      form.reset();
      await refresh({ preserve: false });
      const me = currentUser();
      $('#notice').textContent = `Signed in as ${me.full_name} (${roleLabels[me.role] || me.role}).`;
    } else if(form.id==='nearby'){
      const rows=await request(`/api/nearby?${new URLSearchParams(data)}`);
      $('#nearby-results').innerHTML=table('Open centers within 5 km with available space',['Center','Available places','Distance (meters)'],rows.map(r=>[esc(window.SafetyNetPresentation.name(r.name,state.demo)),esc(r.remaining_capacity),esc(r.distance_meters)]),'No matching centers. Check event activation, capacity, and recorded coordinates.');
      message.textContent=`${rows.length} matching centers.`;
    } else if (form.id === 'change-password') {
      const res = await request(form.dataset.api, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': state.csrfToken },
        body: JSON.stringify(data)
      });
      state.csrfToken = res.csrfToken;
      auth.csrfToken = res.csrfToken;
      form.reset();
      message.textContent = 'Password updated.';
      $('#notice').textContent = 'Password updated. Your session has been refreshed.';
    } else {
      let endpoint = form.dataset.api;
      if (form.dataset.apiTemplate) {
        const targetId = data.official_id;
        delete data.official_id;
        endpoint = form.dataset.apiTemplate.replace('{official_id}', encodeURIComponent(targetId || ''));
      }
      await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':state.csrfToken},body:JSON.stringify(data)});
      const formId=form.id;
      form.reset();saveDrafts();drafts.delete(formId);
      try {await refresh({preserve:false});$('#notice').textContent='Saved successfully. Records are up to date.';}
      catch(error){$('#notice').textContent='Saved successfully, but the display could not refresh. Use Refresh records.';showError(error);}
    }
  } catch(error){
    if (error.status === 401 && !form.dataset.authApi) {
      await boot({ error: error.message }).catch(showError);
    } else {
      message.textContent=error.message;
      if(error.field){
        const elements=[...form.elements].filter(e=>e.name===error.field);
        elements.forEach(e=>e.setAttribute('aria-invalid','true'));
        const fieldError=form.querySelector(`#${form.id}-${error.field}-error`);
        if(fieldError)fieldError.textContent=error.message;
        elements[0]?.focus();
      }
    }
  } finally {busy=false;button.disabled=false;}
});
content.addEventListener('click',async event=>{
  const fill = event.target.closest('[data-fill-user]');
  if (fill) {
    const userInput = $('#login-username');
    const passInput = $('#login-password');
    if (userInput && passInput) {
      userInput.value = fill.dataset.fillUser;
      passInput.value = fill.dataset.fillPass;
      $('#login button[type=submit]')?.focus();
    }
    return;
  }
  const locate=event.target.closest('[data-map-key]');
  if (locate) {
    if (!mapView?.focus(locate.dataset.mapKey)) $('#map-status').textContent='Map unavailable. The coordinates are listed in the table.';
    return;
  }
  if (event.target.closest('#map-fit')) { mapView?.fit(); return; }
  const button=event.target.closest('[data-command]');
  if(!button || busy || !window.confirm(button.dataset.confirm))return;
  busy=true;button.disabled=true;$('#error').hidden=true;$('#notice').textContent='';
  try {
    await request(button.dataset.command,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':state.csrfToken},body:button.dataset.payload || '{}'});
    try{await refresh();$('#notice').textContent='Action completed. Records are up to date.';}catch(error){$('#notice').textContent='Action completed, but the display could not refresh.';showError(error);}
  } catch(error){
    if (error.status === 401) await boot({ error: error.message }).catch(showError);
    else showError(error);
  } finally{busy=false;button.disabled=false;}
});
window.addEventListener('hashchange',()=>{if(busy || !auth.authenticated)return;saveDrafts();render(true);$('#notice').textContent='';$('#error').hidden=true;});
$('#refresh').addEventListener('click',async()=>{
  if(busy)return;busy=true;$('#refresh').disabled=true;
  try{
    if (auth.authenticated) { await refresh(); $('#notice').textContent='Records refreshed.'; }
    else { await boot(); }
  } catch(error){
    if (error.status === 401) await boot({ error: error.message }).catch(showError);
    else { showError(error); $('#connection').textContent='Database unavailable'; }
  }
  finally{busy=false;$('#refresh').disabled=false;}
});
$('#sign-out').addEventListener('click',async()=>{
  if(busy || !auth.authenticated)return;
  busy=true;$('#sign-out').disabled=true;$('#error').hidden=true;$('#notice').textContent='';
  try {
    await request('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':state?.csrfToken || auth.csrfToken},body:'{}'});
  } catch {}
  try {
    await boot({ notice: 'Signed out.' });
  } catch(error){showError(error);}
  finally{busy=false;$('#sign-out').disabled=false;}
});
boot().catch(error=>{
  document.body.classList.remove('auth-locked');
  $('#connection').textContent='Database unavailable';
  content.innerHTML=head('Connect your database','Use npm run demo for a separate sample database, or configure .env and run npm start.')+'<section class="panel"><h2>Connection help</h2><p>Check that PostgreSQL is running and that your selected database contains the safetynet_dataad schema and PostGIS.</p><p>Setup instructions are in <code>safetynet-demo/README.md</code>. After correcting the settings, restart the server and use Refresh records.</p></section>';
  showError(error);
});
