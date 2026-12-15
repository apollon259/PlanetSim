(function () {
  function state() {
    const tess = document.getElementById('tessellationEnabled'),
      wire = document.getElementById('wire'),
      lod = document.getElementById('lod'),
      quality = document.getElementById('quality');
    let snap = null;
    try {
      snap = window.PlanetSim3?.snapshot?.() || null;
    } catch {}
    return {
      tessellationEnabled: !!tess?.checked,
      wireframe: !!wire?.checked,
      lodColors: !!lod?.checked,
      quality: quality?.value || 'balanced',
      tiles: snap?.tiles ?? 0,
      visibleTiles: snap?.visibleTiles ?? 0,
      maxLevel: snap?.maxLevel ?? 0,
      minSpacingM: snap?.minSpacingM ?? 0,
      maxVisibleErrorPx: snap?.maxVisibleErrorPx ?? 0,
      tileBudget: snap?.tileBudget ?? 0,
      triangles: snap?.triangles ?? 0,
      drawCalls: snap?.drawCalls ?? 0,
      pendingTiles: snap?.pendingTiles ?? 0,
    };
  }
  function trigger(id, value) {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.type === 'checkbox') el.checked = !!value;
    else el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function send() {
    parent.postMessage({ source: 'ForgePlanetSim', type: 'terrain:state', data: state() }, '*');
  }
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    if (m.type === 'terrain:get') {
      send();
      return;
    }
    if (
      m.type === 'visualization:setMode' &&
      [
        'natural',
        'province',
        'geodomains',
        'geoprovinces',
        'georegions',
        'geoweights',
        'geo-l0M',
        'geo-l1M',
        'geo-l2M',
        'geo-detailM',
        'geo-finalM',
        'l0-deformationPotential',
        'l0-compressionPotential',
        'l0-extensionPotential',
        'l0-thermalActivityPotential',
        'l0-surfaceRenewalPotential',
        'l0-surfacePreservationPotential',
        'l0-impactPreservationPotential',
        'l0-materialMobilityPotential',
        'biome',
        'materialassign',
      ].includes(m.value)
    )
      trigger('mapMode', m.value);
    else if (m.type === 'terrain:setTessellation') trigger('tessellationEnabled', m.value);
    else if (m.type === 'terrain:setWire') trigger('wire', m.value);
    else if (m.type === 'terrain:setLodColors') trigger('lod', m.value);
    else if (m.type === 'terrain:setQuality' && ['eco', 'balanced', 'high'].includes(m.value))
      trigger('quality', m.value);
    else return;
    send();
  });
  setInterval(() => send(), 750);
  parent.postMessage({ source: 'ForgePlanetSim', type: 'terrain:ready', data: true }, '*');
})();
