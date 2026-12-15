(function () {
  function clean(v) {
    if (v == null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (Array.isArray(v)) return v.map(clean);
    if (typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v)) {
        const x = v[k];
        if (typeof x !== 'function') o[k] = clean(x);
      }
      return o;
    }
    return null;
  }
  function current() {
    try {
      if (typeof isGas === 'function' && isGas()) return { available: false, reason: 'gas-planet' };
      if (!planet || typeof surfaceSample !== 'function')
        return { available: false, reason: 'surface-unavailable' };
      const d = C.geographic(lat, lon),
        sample = surfaceSample(d),
        ground = typeof landscapeGround === 'function' ? landscapeGround(d) : null;
      const slope = ground && Number.isFinite(ground.slope) ? ground.slope : 0,
        habitat =
          window.PlanetSimLandscape && typeof PlanetSimLandscape.habitat === 'function'
            ? PlanetSimLandscape.habitat(planet.profile, sample, slope)
            : null,
        materials = window.PlanetSimMaterials
          ? {
              version: PlanetSimMaterials.version || null,
              palette:
                typeof PlanetSimMaterials.palette === 'function'
                  ? PlanetSimMaterials.palette(planet.profile)
                  : null,
              color:
                typeof PlanetSimMaterials.color === 'function'
                  ? PlanetSimMaterials.color(planet.profile, sample)
                  : null,
              water:
                typeof PlanetSimMaterials.water === 'function'
                  ? PlanetSimMaterials.water(planet.profile, sample)
                  : null,
            }
          : null;
      return {
        available: true,
        latitudeRad: lat,
        longitudeRad: lon,
        slope,
        habitat: clean(habitat),
        materials: clean(materials),
        appearance: clean(
          planet && typeof planet.sampleAppearance === 'function' ? planet.sampleAppearance(d, 0) : null,
        ),
        sample: clean(sample),
      };
    } catch (err) {
      return { available: false, reason: String((err && err.message) || err) };
    }
  }
  function renderSnapshot(state) {
    if (!state || !state.available)
      return Object.freeze({ available: false, reason: (state && state.reason) || 'surface-unavailable' });
    return Object.freeze({
      version: 'P2.7a',
      position: Object.freeze({ latitudeRad: state.latitudeRad, longitudeRad: state.longitudeRad }),
      geometry: Object.freeze({
        heightM: state.sample && state.sample.heightM != null ? state.sample.heightM : null,
        slope: state.slope,
        landform: (state.sample && state.sample.landform) || null,
      }),
      surface: Object.freeze({ sample: state.sample || null }),
      habitat: Object.freeze({ data: state.habitat || null }),
      materials: Object.freeze({ data: state.materials || null }),
      appearance: Object.freeze({ data: state.appearance || null }),
    });
  }
  function send() {
    const state = current(),
      snapshot = renderSnapshot(state);
    parent.postMessage({ source: 'ForgePlanetSim', type: 'surface:state', data: state }, '*');
    parent.postMessage({ source: 'ForgePlanetSim', type: 'renderer:snapshot', data: snapshot }, '*');
  }
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    if (m.type === 'surface:get') {
      if (typeof syncForgeSurfaceColor === 'function') syncForgeSurfaceColor();
      if (typeof syncForgeAppearance === 'function') syncForgeAppearance();
      if (typeof syncForgeWaterColor === 'function') syncForgeWaterColor();
      send();
    } else if (m.type === 'surface:style') {
      const v = m.value || {};
      if (Number.isFinite(+v.surfaceStrength))
        forgeInspectorStyle.surfaceStrength = Math.max(0, Math.min(2, +v.surfaceStrength));
      if (Number.isFinite(+v.appearanceStrength))
        forgeInspectorStyle.appearanceStrength = Math.max(0, Math.min(2, +v.appearanceStrength));
      if (Number.isFinite(+v.waterStrength))
        forgeInspectorStyle.waterStrength = Math.max(0, Math.min(2, +v.waterStrength));
      if (Array.isArray(v.surfaceTint) && v.surfaceTint.length >= 3)
        forgeInspectorStyle.surfaceTint = v.surfaceTint
          .slice(0, 3)
          .map((x) => Math.max(0, Math.min(2, +x || 0)));
      if (Array.isArray(v.waterTint) && v.waterTint.length >= 3)
        forgeInspectorStyle.waterTint = v.waterTint.slice(0, 3).map((x) => Math.max(0, Math.min(2, +x || 0)));
      syncForgeSurfaceColor();
      syncForgeAppearance();
      syncForgeWaterColor();
      send();
    }
  });
  setTimeout(() => parent.postMessage({ source: 'ForgePlanetSim', type: 'surface:ready' }, '*'), 0);
})();
