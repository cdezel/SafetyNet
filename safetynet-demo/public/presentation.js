// Presentation aliases for the isolated sample database only.
// No database values, IDs, coordinates, or submitted form values are changed.
(() => {
  const names = new Map(Object.entries({
    'Demo Household A': 'Reyes household',
    'Demo Household B': 'Santos household',
    'Demo Household C': 'Cruz household',
    'Demo Zone A': 'Purok 1',
    'Demo Zone B': 'Purok 2',
    'Demo Resident A': 'Elena Reyes',
    'Demo Resident B': 'Ramon Reyes',
    'Demo Resident C': 'Miguel Santos',
    'Demo Resident D': 'Ana Santos',
    'Demo Resident E': 'Luis Cruz',
    'Demo Official': 'Maria Navarro',
    'Demo Official A': 'Maria Navarro',
    'Demo Official B': 'Jose Rivera',
    'Demo Official C': 'Carla Mendoza',
    'Demo Shelter A': 'East Community Hall',
    'Demo Shelter B': 'North Covered Court',
    'Demo Shelter C': 'West Learning Center',
    'Demo Shelter Address A': 'East community grounds, Batasan Hills',
    'Demo Shelter Address B': 'North community grounds, Batasan Hills',
    'Demo Shelter Address C': 'West community grounds, Batasan Hills',
    'Scenario A: Earthquake Drill': 'Earthquake response exercise',
    'Scenario B: Flood Drill': 'Flood response exercise',
    'Scenario B: Separate Flood Drill': 'Flood response exercise',
    'Initial fictional drill report': 'Initial assessment received',
    'Initial drill report': 'Initial assessment received',
    'Follow-up report; earlier report is preserved': 'Follow-up assessment: household confirmed safe',
    'Follow-up drill report': 'Follow-up assessment: household confirmed safe',
    'Assistance requested during the drill': 'Household requested assistance'
  }));
  const fields = ['address', 'zone_name', 'full_name', 'name', 'center_name', 'official_name', 'event_name', 'remarks'];
  function name(value, sampleMode) {
    return sampleMode === true ? (names.get(value) ?? value) : value;
  }
  function aliasRow(row) {
    const copy = { ...row };
    for (const field of fields) if (typeof copy[field] === 'string') copy[field] = name(copy[field], true);
    return copy;
  }
  function state(data) {
    if (data.demo !== true) return data;
    return Object.fromEntries(Object.entries(data).map(([key, rows]) => [key,
      Array.isArray(rows)
        ? rows.map(aliasRow)
        : (key === 'user' && rows && typeof rows === 'object' ? aliasRow(rows) : rows)
    ]));
  }
  window.SafetyNetPresentation = Object.freeze({ name, state });
})();
