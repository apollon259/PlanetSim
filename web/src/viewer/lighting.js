(function () {
  const model = (window.ForgePlanetSimLightingModel = window.ForgePlanetSimLightingModel || {
    sunIntensity: 1,
    sunColor: '#ffffff',
    ambientIntensity: 1,
    mode: 'physical',
  });
  function lighting() {
    const sun = document.getElementById('sun'),
      cycle = document.getElementById('cycle');
    return {
      sunAngleDeg: Number(sun?.value ?? 35),
      cycleEnabled: !!cycle?.checked,
      sunMin: Number(sun?.min ?? -180),
      sunMax: Number(sun?.max ?? 180),
      sunStep: Number(sun?.step || 1),
      sunIntensity: model.sunIntensity,
      sunColor: model.sunColor,
      ambientIntensity: model.ambientIntensity,
      mode: model.mode,
      extendedReady: true,
    };
  }
  function send(type, data) {
    parent.postMessage({ source: 'ForgePlanetSim', type, data }, '*');
  }
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    if (m.type === 'lighting:get') {
      send('lighting:state', lighting());
      return;
    }
    if (m.type === 'lighting:setSun') {
      const sun = document.getElementById('sun');
      if (sun) {
        const n = Math.max(Number(sun.min), Math.min(Number(sun.max), Number(m.value)));
        sun.value = String(n);
        sun.dispatchEvent(new Event('input', { bubbles: true }));
        sun.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (m.type === 'lighting:setCycle') {
      const cycle = document.getElementById('cycle');
      if (cycle) {
        cycle.checked = !!m.value;
        cycle.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (m.type === 'lighting:setIntensity')
      model.sunIntensity = Math.max(0, Math.min(8, Number(m.value) || 0));
    else if (m.type === 'lighting:setAmbient')
      model.ambientIntensity = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'lighting:setColor') {
      model.sunColor = /^#[0-9a-f]{6}$/i.test(m.value) ? m.value : '#ffffff';
      model.mode = 'custom';
    } else if (m.type === 'lighting:setMode') model.mode = m.value === 'custom' ? 'custom' : 'physical';
    send('lighting:state', lighting());
  });
  send('bridge:ready', { lighting: true, lightingModel: 'p2.3b-renderer-hooks' });
})();
addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.source !== 'Forge3D' || m.type !== 'geologyDefinitions:set') return;
  try {
    if (
      PlanetBuilderRuntime?.geologyAuthority === 'hierarchy' ||
      window.PlanetBuilderRuntime?.nativeProfile?.scientificBodyAuthority
    )
      throw Error(
        'A8.4: Native P0→L0→L1→L2 Geology Authority aktiv; geologyDefinitions:set ist kein Autoritätspfad',
      );
    const count = globalThis.forgeSetGeologyDefinitions(m.value || []);
    rebuild({ ...planet.profile }, false);
    parent.postMessage(
      { source: 'ForgePlanetSim', type: 'geologyDefinitions:written', data: { ok: true, count } },
      '*',
    );
  } catch (err) {
    parent.postMessage(
      {
        source: 'ForgePlanetSim',
        type: 'geologyDefinitions:written',
        data: { ok: false, error: String((err && err.message) || err) },
      },
      '*',
    );
  }
});
