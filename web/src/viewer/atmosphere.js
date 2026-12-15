(function () {
  const model = (window.ForgePlanetSimAtmosphereModel = window.ForgePlanetSimAtmosphereModel || {
    density: 1,
    rayleigh: 1,
    mie: 1,
    haze: 1,
    absorption: 1,
    scaleHeight: 1,
    rayleighR: 1,
    rayleighG: 1,
    rayleighB: 1,
    absorbR: 1,
    absorbG: 1,
    absorbB: 1,
    aerosolR: 1,
    aerosolG: 1,
    aerosolB: 1,
  });
  function state() {
    const enabled = document.getElementById('atmoEnabled');
    return {
      enabled: !!enabled?.checked,
      density: model.density,
      rayleigh: model.rayleigh,
      mie: model.mie,
      haze: model.haze,
      absorption: model.absorption,
      scaleHeight: model.scaleHeight,
      rayleighR: model.rayleighR,
      rayleighG: model.rayleighG,
      rayleighB: model.rayleighB,
      absorbR: model.absorbR,
      absorbG: model.absorbG,
      absorbB: model.absorbB,
      aerosolR: model.aerosolR,
      aerosolG: model.aerosolG,
      aerosolB: model.aerosolB,
    };
  }
  function send() {
    parent.postMessage({ source: 'ForgePlanetSim', type: 'atmosphere:state', data: state() }, '*');
  }
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    if (m.type === 'atmosphere:get') {
      send();
      return;
    }
    if (
      window.PlanetBuilderRuntime?.nativeProfile?.scientificBodyAuthority &&
      String(m.type || '').startsWith('atmosphere:set')
    ) {
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'atmosphere:writeBlocked',
          data: { ok: false, reason: 'A8.3 Scientific Atmosphere Authority', requested: m.type },
        },
        '*',
      );
      send();
      return;
    }
    if (m.type === 'atmosphere:setEnabled') {
      const el = document.getElementById('atmoEnabled');
      if (el) {
        el.checked = !!m.value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (m.type === 'atmosphere:setDensity')
      model.density = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setRayleigh')
      model.rayleigh = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setMie') model.mie = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setHaze') model.haze = Math.max(0.1, Math.min(4, Number(m.value) || 0.1));
    else if (m.type === 'atmosphere:setAbsorption')
      model.absorption = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setScaleHeight')
      model.scaleHeight = Math.max(0.1, Math.min(4, Number(m.value) || 0.1));
    else if (m.type === 'atmosphere:setRayleighR')
      model.rayleighR = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setRayleighG')
      model.rayleighG = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setRayleighB')
      model.rayleighB = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setAbsorbR')
      model.absorbR = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setAbsorbG')
      model.absorbG = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setAbsorbB')
      model.absorbB = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setAerosolR')
      model.aerosolR = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setAerosolG')
      model.aerosolG = Math.max(0, Math.min(4, Number(m.value) || 0));
    else if (m.type === 'atmosphere:setAerosolB')
      model.aerosolB = Math.max(0, Math.min(4, Number(m.value) || 0));
    else return;
    send();
  });
  parent.postMessage({ source: 'ForgePlanetSim', type: 'atmosphere:ready', data: true }, '*');
})();
