// A read-only view of coordinates already returned by /api/state.
// This file never sends a request to the application API.
(() => {
  const statusNames = {
    SAFE: 'Safe', NEEDS_ASSISTANCE: 'Needs assistance', NEEDS_RESCUE: 'Needs rescue',
    EVACUATED: 'Evacuated', UNACCOUNTED_FOR: 'Unaccounted for',
    OPEN: 'Open', FULL: 'Full', CLOSED: 'Closed',
    NOT_ACTIVE: 'Not activated for this event', SCHEDULED: 'Not yet open', NO_EVENT: 'No event selected'
  };
  const riskNames = {
    CRITICAL: 'Critical hazard exposure', HIGH: 'High hazard exposure',
    MODERATE: 'Moderate hazard exposure', LOW: 'Low hazard exposure', NONE: 'Outside mapped hazard zones'
  };
  function validLocation(row) {
    return row.latitude != null && row.latitude !== '' && row.longitude != null && row.longitude !== '' &&
      Number.isFinite(Number(row.latitude)) && Number.isFinite(Number(row.longitude)) &&
      Number(row.latitude) >= -90 && Number(row.latitude) <= 90 &&
      Number(row.longitude) >= -180 && Number(row.longitude) <= 180;
  }
  function prepare(state, eventId, { households = true, centers = true, hazards = true, status = '' } = {}) {
    const points = [];
    let missing = 0;
    const selected = state.events.find(e => e.event_id === eventId);
    const statuses = new Map(state.statuses.filter(s => s.event_id === eventId).map(s => [s.household_id, s.safety_status]));
    if (households) for (const h of state.households) {
      const safety = eventId ? (statuses.get(h.household_id) || 'UNACCOUNTED_FOR') : 'NO_EVENT';
      if (status && safety !== status) continue;
      if (!validLocation(h)) { missing++; continue; }
      const riskLevel = h.highest_risk_level || 'NONE';
      const riskSummary = h.matched_hazards
        ? `${riskNames[riskLevel] || riskLevel}: ${h.matched_hazards}`
        : (riskNames[riskLevel] || '');
      points.push({ key: `household-${h.household_id}`, kind: 'household', type: 'Household',
        name: h.address, id: h.household_id, address: h.zone_name || '',
        latitude: Number(h.latitude), longitude: Number(h.longitude),
        status: safety, statusLabel: statusNames[safety] || safety,
        riskLevel, riskSummary,
        detail: `${h.member_count ?? 0} registered members` });
    }
    if (centers) for (const c of state.centers) {
      if (!validLocation(c)) { missing++; continue; }
      const activations = state.activations.filter(a => a.center_id === c.center_id && a.event_id === eventId)
        .sort((a,b) => BigInt(a.activation_id) > BigInt(b.activation_id) ? -1 : BigInt(a.activation_id) < BigInt(b.activation_id) ? 1 : 0);
      const activation = activations.find(a => !a.closed_at) || activations[0];
      let centerStatus = activation?.center_status || 'NOT_ACTIVE';
      if (activation && (activation.closed_at || selected?.ended_at)) centerStatus = 'CLOSED';
      else if (activation && (new Date(activation.opened_at) > new Date() || new Date(selected?.started_at) > new Date())) centerStatus = 'SCHEDULED';
      points.push({ key: `center-${c.center_id}`, kind: 'center', type: 'Evacuation center',
        name: c.name, id: c.center_id, address: c.address,
        latitude: Number(c.latitude), longitude: Number(c.longitude),
        status: centerStatus, statusLabel: statusNames[centerStatus] || centerStatus,
        riskLevel: null, riskSummary: '',
        detail: activation ? `${activation.current_occupancy} / ${c.capacity} occupants · ${activation.remaining_capacity} places remaining`
          : `Capacity: ${c.capacity} people` });
    }
    const hazardLayers = hazards && Array.isArray(state.hazards)
      ? state.hazards.filter(z => z && z.geojson)
      : [];
    return { points, hazards: hazardLayers, missing };
  }
  function popup(point, document) {
    const container = document.createElement('div');
    container.className = 'map-popup';
    const heading = document.createElement('strong');
    heading.textContent = point.name;
    container.append(heading);
    for (const text of [`${point.type} #${point.id}`, point.statusLabel, point.riskSummary, point.detail, point.address,
      `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`]) {
      if (!text) continue;
      const p = document.createElement('p'); p.textContent = text; container.append(p);
    }
    return container;
  }
  function hazardPopup(zone, document) {
    const container = document.createElement('div');
    container.className = 'map-popup';
    const heading = document.createElement('strong');
    heading.textContent = zone.zone_name;
    container.append(heading);
    const kindLabel = zone.hazard_type === 'FAULT_LINE'
      ? `Fault trace · ${zone.buffer_meters} m buffer`
      : 'Flood contour polygon';
    for (const text of [kindLabel, `Risk level: ${zone.risk_level}`, zone.source_note]) {
      if (!text) continue;
      const p = document.createElement('p'); p.textContent = text; container.append(p);
    }
    return container;
  }
  function mount(element, points, statusElement, hazards = []) {
    const L = window.L;
    if (!L) {
      statusElement.textContent = 'The map library could not load. The location list below is still available. Restart the server after installing dependencies.';
      element.hidden = true;
      return { destroy() {}, fit() {}, focus() { return false; } };
    }
    const map = L.map(element, { scrollWheelZoom: false, keyboard: true,
      zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false,
      minZoom: 2, maxZoom: 19 }).setView([14.6965, 121.0975], 15);
    const markers = new Map();
    const layers = [];
    let tileFailed = false;
    // Browser requests use normal caching and an origin-only Referer.
    // Attribution remains visible. No prefetch, geolocation, or record data is sent.
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, maxNativeZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
    });
    tiles.on('tileerror', () => {
      tileFailed = true;
      statusElement.textContent = 'Street background unavailable. Check your internet connection. Stored markers and the location list still work.';
    });
    tiles.on('load', () => {
      if (!tileFailed) statusElement.textContent = 'Map ready. Select a marker or use “Locate” in the list below.';
    });
    tiles.addTo(map);
    L.control.scale({ imperial: false }).addTo(map);
    const hazardGroup = [];
    for (const zone of hazards) {
      if (zone.hazard_type === 'FAULT_LINE') {
        if (zone.buffer_geojson) {
          const buf = L.geoJSON(zone.buffer_geojson, {
            style: { color: '#dc2626', weight: 1.5, dashArray: '6 4', fillColor: '#ef4444', fillOpacity: 0.14 }
          });
          buf.bindPopup(hazardPopup(zone, element.ownerDocument), { maxWidth: 290 });
          buf.addTo(map);
          hazardGroup.push(buf);
        }
        const trace = L.geoJSON(zone.geojson, {
          style: { color: '#991b1b', weight: 3, opacity: 0.9 }
        });
        trace.bindPopup(hazardPopup(zone, element.ownerDocument), { maxWidth: 290 });
        trace.addTo(map);
        hazardGroup.push(trace);
      } else if (zone.hazard_type === 'FLOOD_CONTOUR') {
        const poly = L.geoJSON(zone.geojson, {
          style: { color: '#2563eb', weight: 2, fillColor: '#3b82f6', fillOpacity: 0.18 }
        });
        poly.bindPopup(hazardPopup(zone, element.ownerDocument), { maxWidth: 290 });
        poly.addTo(map);
        hazardGroup.push(poly);
      }
    }
    for (const point of points) {
      const icon = L.divIcon({ className: `map-pin map-pin--${point.kind} map-pin--${point.status.toLowerCase()}`,
        html: `<span aria-hidden="true">${point.kind === 'household' ? 'H' : 'C'}</span>`,
        iconSize: [36,36], iconAnchor: [18,18], popupAnchor: [0,-20] });
      const marker = L.marker([point.latitude, point.longitude], { icon,
        keyboard: true, title: `${point.name} · ${point.type} · ${point.statusLabel}`,
        alt: `${point.name} · ${point.type} · ${point.statusLabel}`, riseOnHover: true });
      marker.bindPopup(popup(point, element.ownerDocument), { maxWidth: 290 });
      marker.addTo(map);
      markers.set(point.key, marker); layers.push(marker);
    }
    const group = L.featureGroup(layers.length ? layers : hazardGroup);
    function fit() {
      if (layers.length || hazardGroup.length) map.fitBounds(group.getBounds(), { padding: [36,36], maxZoom: 17, animate: false });
      else map.setView([14.6965,121.0975],15,{animate:false});
    }
    fit();
    if (!points.length && !hazardGroup.length) statusElement.textContent = 'No locations match these filters. Change the layers or household status filter.';
    return {
      destroy() { map.remove(); },
      fit,
      focus(key) {
        const marker = markers.get(key);
        if (!marker) return false;
        map.setView(marker.getLatLng(),18,{animate:false}); marker.openPopup();
        element.focus({ preventScroll: false });
        return true;
      }
    };
  }
  window.SafetyNetSpatial = Object.freeze({ prepare, mount });
})();
