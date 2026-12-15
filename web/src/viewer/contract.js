(function () {
  const contract = Object.freeze({
    version: 'P2.6R-R5',
    mode: 'read-before-write',
    owners: Object.freeze({
      planetAndSurface: 'PlanetSim3Core',
      habitat: 'PlanetSimLandscape',
      surfaceMaterials: 'PlanetSimMaterials',
      nearGeometry: 'PlanetTerrainDetail',
      atmosphere: 'PlanetAtmoSim',
      weather: 'WetterSim1Core',
    }),
  });
  Object.defineProperty(window, 'ForgePlanetSimSourceOfTruth', {
    value: contract,
    writable: false,
    configurable: false,
  });
  parent.postMessage({ source: 'ForgePlanetSim', type: 'architecture:sourceOfTruth', data: contract }, '*');
})();
