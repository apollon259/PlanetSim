/* PlanetSim3 Core 3.2.35-dev.1 - Core only, no PlanetSim UI/renderer. */
/* PlanetSim 3.2 — static geological recipes. All physical fields use SI.
 * Support envelopes below are model limits, not universal laws or probabilities.
 * Independent of Helios and PlanetSim 1/2. */
(function (root) {
  'use strict';
  const U =
    root.PlanetSim3Math ||
    (typeof require === 'function' ? (require('./math.js'), globalThis.PlanetSim3Math) : null);
  const { clamp, mix, smooth, normalize, dot, noise, random, geographic, tangent } = U;
  const sources = Object.freeze({
    mapping: 'https://www.usgs.gov/publications/planetary-geologic-mapping-protocol-2022',
    moon: 'https://science.nasa.gov/moon/composition/',
    dunes: 'https://www.usgs.gov/centers/astrogeology-science-center/science/mars-dunes',
    lava: 'https://pubs.usgs.gov/gip/hawaii/page26.html',
    europa: 'https://science.nasa.gov/jupiter/jupiter-moons/europa/europa-facts/',
    titan: 'https://science.nasa.gov/saturn/moons/titan/facts/',
    pluto: 'https://science.nasa.gov/dwarf-planets/pluto/facts/',
    io: 'https://science.nasa.gov/jupiter/jupiter-moons/io/facts/',
    exoplanets:
      'https://www.esa.int/Science_Exploration/Space_Science/Cheops/How_to_characterise_an_exoplanet',
  });
  const materials = Object.freeze({
    silicate: { name: 'Silikatgestein', color: [0.47, 0.43, 0.37] },
    waterIce: { name: 'Wassereis', color: [0.64, 0.76, 0.8] },
    nitrogenIce: { name: 'Stickstoffeis über Wassereis', color: [0.72, 0.76, 0.72] },
  });
  const domains = Object.freeze(
    Object.fromEntries(
      [
        ['highland', 'Alte Kruste / Hochland', [0.48, 0.42, 0.32], 'mapping'],
        ['basin', 'Einschlagbecken', [0.25, 0.36, 0.61], 'moon'],
        ['ejecta', 'Auswurfdecke / Kraterrand', [0.75, 0.62, 0.27], 'moon'],
        ['lava', 'Erstarrte Lava / Beckenfüllung', [0.72, 0.25, 0.12], 'lava'],
        ['rift', 'Dehnungszone', [0.4, 0.21, 0.63], 'mapping'],
        ['compression', 'Kompressionsgürtel', [0.73, 0.34, 0.56], 'mapping'],
        ['iceRidge', 'Deformierte Eisschale', [0.18, 0.73, 0.8], 'europa'],
        ['volatilePlain', 'Mobile Eisebene · Formnäherung', [0.55, 0.76, 0.45], 'pluto'],
        ['dunes', 'Äolisches Ablagerungsfeld', [0.85, 0.62, 0.25], 'dunes'],
        ['channel', 'Entwässerungsrinne', [0.13, 0.53, 0.71], 'titan'],
        ['sediment', 'Beckensediment / Fächer', [0.68, 0.59, 0.4], 'mapping'],
        ['regolith', 'Regolithdecke', [0.41, 0.46, 0.48], 'moon'],
      ].map(([id, name, color, source]) => [id, { name, color, source }]),
    ),
  );
  const field = (key, label, group, unit, min, max, step, factor = 1, note = '') => ({
    key,
    label,
    group,
    unit,
    min,
    max,
    step,
    factor,
    note,
  });
  const fields = Object.freeze([
    field(
      'roughnessM',
      'Detailamplitude bei 100 m Wellenlänge',
      'Material',
      'm',
      0.1,
      20,
      0.1,
      1,
      'Definierte spektrale Amplitude; keine globale Höhenübertreibung.',
    ),
    {
      key: 'sedimentMaterial',
      label: 'Material des mobilen Kornvorrats',
      group: 'Reservoire & Transport',
      options: {
        mineral: 'Mineralische Körner',
        ice: 'Eiskörner',
        organic: 'Organische Körner · vorgegebener Bestand',
      },
    },
    field('seed', 'Seed', 'Körper', 'Ganzzahl', 0, 2147483647, 1),
    field('radiusM', 'Referenzradius', 'Körper', 'km', 100000, 12000000, 1, 1000),
    field('densityKgM3', 'Mittlere Körperdichte', 'Körper', 'kg/m³', 900, 8000, 10),
    field('bodyAgeMa', 'Körperalter', 'Körper', 'Ma', 1, 14000, 1),
    field('rotationPeriodS', 'Rotationsperiode', 'Körper', 'h', 1800, 10000000, 0.1, 3600),
    field('axialTiltDeg', 'Achsneigung', 'Körper', '°', 0, 180, 0.1),
    field('metalFraction', 'Metallanteil', 'Zusammensetzung', 'Anteil', 0, 1, 0.01),
    field('silicateFraction', 'Silikatanteil', 'Zusammensetzung', 'Anteil', 0, 1, 0.01),
    field('iceFraction', 'Eisanteil', 'Zusammensetzung', 'Anteil', 0, 1, 0.01),
    field('volatileFraction', 'Volatilanteil', 'Zusammensetzung', 'Anteil', 0, 1, 0.01),
    field('differentiation', 'Differenzierung', 'Innerer Aufbau', 'Anteil', 0, 1, 0.01),
    {
      key: 'material',
      label: 'Oberflächenmaterial',
      group: 'Material',
      options: Object.fromEntries(Object.entries(materials).map(([k, v]) => [k, v.name])),
    },
    field('basaltFraction', 'Mafischer Anteil der Silikatkruste', 'Material', 'Anteil', 0, 1, 0.01),
    field('oxideFraction', 'Oxidierter Anteil · vorgegebener Bestand', 'Material', 'Anteil', 0, 1, 0.01),
    field('crustThicknessM', 'Mechanische Schalendicke', 'Material', 'km', 1000, 150000, 1, 1000),
    field('regolithM', 'Lockermaterial · mittlerer Vorrat', 'Material', 'm', 0, 200, 1),
    field(
      'meanTemperatureK',
      'Mittlere Oberflächentemperatur',
      'Randbedingungen',
      'K',
      30,
      850,
      1,
      1,
      'Vorgegeben; keine berechnete Strahlungsbilanz.',
    ),
    field(
      'thermalContrastK',
      'Äquator–Pol-Kontrast',
      'Randbedingungen',
      'K',
      0,
      100,
      1,
      1,
      'Statisches vereinfachtes Temperaturfeld.',
    ),
    field('pressurePa', 'Oberflächendruck', 'Randbedingungen', 'Pa', 0, 10000000, 1),
    field(
      'gasMolarMass',
      'Mittlere molare Gasmasse',
      'Randbedingungen',
      'g/mol',
      0.002,
      0.05,
      0.1,
      0.001,
      'Ideale bodennahe Gasdichte; keine Atmosphärenchemie.',
    ),
    field(
      'heatFluxWm2',
      'Innerer Wärmestrom',
      'Randbedingungen',
      'W/m²',
      0,
      5,
      0.001,
      1,
      'Restwärme + radioaktive Wärme + Gezeiten; Randbedingung.',
    ),
    field('surfaceAgeMa', 'Alter der Grundkruste', 'Statische Ereignisse', 'Ma', 1, 4500, 1),
    {
      key: 'regime',
      label: 'Deformationsrezept',
      group: 'Statische Ereignisse',
      options: {
        stable: 'Weitgehend stabil',
        extension: 'Extension / Rift',
        compression: 'Verkürzung / Schrumpfung',
        mixed: 'Gemischte Deformation',
      },
    },
    field(
      'strain',
      'Kumulierte Dehnung / Verkürzung',
      'Statische Ereignisse',
      'Betrag',
      0,
      0.2,
      0.001,
      1,
      'Kinematische Formnäherung, keine Plattensimulation.',
    ),
    field(
      'impactCount',
      'Explizite Einschlagereignisse',
      'Statische Ereignisse',
      'Anzahl',
      0,
      96,
      1,
      1,
      'Aufgelöste Großformen, keine vollständige Kraterstatistik.',
    ),
    field(
      'lavaThicknessM',
      'Vulkanische Füllmächtigkeit',
      'Statische Ereignisse',
      'm',
      0,
      5000,
      10,
      1,
      'Regionaler Ablagerungsparameter, keine globale Magmabilanz.',
    ),
    field('renewalAgeMa', 'Alter der Überprägung', 'Statische Ereignisse', 'Ma', 0, 4500, 1),
    {
      key: 'liquid',
      label: 'Oberflächenflüssigkeit',
      group: 'Reservoire & Transport',
      options: { none: 'Keine', water: 'Wasser', methane: 'Methan / Ethan · Näherung' },
    },
    field(
      'volatileDepthM',
      'Flüssigkeitsvorrat · globale Äquivalentschicht',
      'Reservoire & Transport',
      'm',
      0,
      6000,
      1,
    ),
    field('sedimentM', 'Mobiler Kornvorrat · lokale Mächtigkeit', 'Reservoire & Transport', 'm', 0, 200, 1),
    field(
      'grainM',
      'Repräsentativer Korndurchmesser',
      'Reservoire & Transport',
      'mm',
      0.00005,
      0.002,
      0.01,
      0.001,
    ),
    field('windSpeedMs', 'Bodennaher Wind', 'Reservoire & Transport', 'm/s', 0, 60, 0.5),
    field(
      'channelDepthM',
      'Fluvialer Einschnitt',
      'Reservoire & Transport',
      'm',
      0,
      300,
      1,
      1,
      'Lokale Entwässerungswege bei vorhandenem Flüssigkeitsvorrat.',
    ),
  ]);
  const baseline = {
    generatorVersion: 3,
    type: 'lunar',
    seed: 240923,
    radiusM: 1737400,
    densityKgM3: 3340,
    material: 'silicate',
    basaltFraction: 0.2,
    oxideFraction: 0.04,
    crustThicknessM: 40000,
    regolithM: 12,
    meanTemperatureK: 220,
    thermalContrastK: 40,
    pressurePa: 0,
    gasMolarMass: 0.028,
    heatFluxWm2: 0.018,
    surfaceAgeMa: 4000,
    regime: 'stable',
    strain: 0,
    impactCount: 64,
    lavaThicknessM: 0,
    renewalAgeMa: 1000,
    liquid: 'none',
    volatileDepthM: 0,
    sedimentM: 0,
    grainM: 0.00025,
    windSpeedMs: 0,
    channelDepthM: 0,
  };
  baseline.sedimentMaterial = 'mineral';
  baseline.roughnessM = 4;
  const ice = {
    material: 'waterIce',
    basaltFraction: 0,
    oxideFraction: 0,
    meanTemperatureK: 110,
    thermalContrastK: 20,
    densityKgM3: 1850,
    sedimentMaterial: 'ice',
  };
  const wet = {
    radiusM: 6371000,
    densityKgM3: 5510,
    meanTemperatureK: 288,
    thermalContrastK: 35,
    pressurePa: 101325,
    heatFluxWm2: 0.09,
    liquid: 'water',
    volatileDepthM: 250,
    impactCount: 8,
  };
  const titan = {
    ...ice,
    radiusM: 2575000,
    densityKgM3: 1880,
    meanTemperatureK: 94,
    thermalContrastK: 3,
    pressurePa: 150000,
    heatFluxWm2: 0.01,
    impactCount: 14,
    sedimentMaterial: 'organic',
  };
  // Boundary-condition presets, not replicas of geography or measured complete planetary interiors.
  const recipes = [
    ['lunar', 'Alte anorthositische Kruste', {}, 'Mondartige Hochländer und Einschlagfolgen'],
    [
      'maria',
      'Basaltgefüllte Einschlagwelt',
      { basaltFraction: 0.5, lavaThicknessM: 1700, heatFluxWm2: 0.03 },
      'Alte Becken → jüngere Lava → Regolith',
    ],
    [
      'mercurian',
      'Dichte Schrumpfungswelt',
      { radiusM: 2440000, densityKgM3: 5430, meanTemperatureK: 400, regime: 'compression', strain: 0.035 },
      'Kompressionsstufen ohne erdähnliche Platten',
    ],
    [
      'arid',
      'Oxidierte dünne Atmosphäre',
      {
        radiusM: 3390000,
        densityKgM3: 3930,
        pressurePa: 650,
        meanTemperatureK: 215,
        oxideFraction: 0.72,
        regime: 'extension',
        strain: 0.03,
        sedimentM: 30,
        windSpeedMs: 24,
        impactCount: 42,
      },
      'Marsartige trockene Fels- und Ablagerungsflächen',
    ],
    [
      'desert',
      'Warme Sand- und Felswelt',
      {
        radiusM: 5900000,
        densityKgM3: 5200,
        pressurePa: 100000,
        meanTemperatureK: 300,
        thermalContrastK: 30,
        sedimentM: 65,
        windSpeedMs: 12,
        impactCount: 12,
        regime: 'compression',
        strain: 0.05,
      },
      'Sedimentgebundene Dünen zwischen Felsprovinzen',
    ],
    [
      'basalt',
      'Trockene Basaltprovinzen',
      {
        radiusM: 4300000,
        densityKgM3: 4700,
        basaltFraction: 0.9,
        lavaThicknessM: 2300,
        heatFluxWm2: 0.09,
        impactCount: 22,
        surfaceAgeMa: 1800,
        renewalAgeMa: 400,
      },
      'Effusive Überprägung älterer Kruste',
    ],
    [
      'io',
      'Gezeitengeheizte Silikatwelt',
      {
        radiusM: 1822000,
        densityKgM3: 3530,
        meanTemperatureK: 120,
        basaltFraction: 0.8,
        heatFluxWm2: 2,
        lavaThicknessM: 3600,
        surfaceAgeMa: 100,
        renewalAgeMa: 1,
        impactCount: 4,
        regime: 'extension',
        strain: 0.07,
      },
      'Kalte Oberfläche mit innerer Aktivität; ohne Schwefelchemie',
    ],
    [
      'venus',
      'Heiße vulkanische Druckwelt',
      {
        radiusM: 6052000,
        densityKgM3: 5240,
        meanTemperatureK: 735,
        thermalContrastK: 5,
        pressurePa: 9200000,
        gasMolarMass: 0.044,
        basaltFraction: 0.8,
        heatFluxWm2: 0.08,
        lavaThicknessM: 2600,
        regime: 'mixed',
        strain: 0.06,
        impactCount: 12,
        surfaceAgeMa: 1000,
        renewalAgeMa: 300,
      },
      'Vulkanische Ebenen und deformierte Provinzen; Venus-Formanalog',
    ],
    [
      'temperate',
      'Wasserreiche Silikatwelt',
      { ...wet, regime: 'mixed', strain: 0.075, channelDepthM: 80, sedimentM: 25, windSpeedMs: 7 },
      'Mineralische Kontinente und Wasser; ohne Biosphäre',
    ],
    [
      'oceanic',
      'Tiefe Wasserwelt',
      {
        ...wet,
        radiusM: 7200000,
        densityKgM3: 5100,
        meanTemperatureK: 292,
        thermalContrastK: 20,
        pressurePa: 200000,
        volatileDepthM: 4500,
        regime: 'extension',
        strain: 0.025,
      },
      'Wasservorrat bestimmt Flüssigkeitsniveau',
    ],
    [
      'archipelago',
      'Vulkanische Inselwelt',
      {
        ...wet,
        radiusM: 5200000,
        densityKgM3: 5200,
        heatFluxWm2: 0.12,
        basaltFraction: 0.8,
        lavaThicknessM: 1800,
        volatileDepthM: 500,
        channelDepthM: 55,
      },
      'Wasser über vulkanisch überprägtem Relief',
    ],
    [
      'rift',
      'Kontinentale Riftwelt',
      {
        ...wet,
        radiusM: 6000000,
        regime: 'extension',
        strain: 0.13,
        volatileDepthM: 450,
        channelDepthM: 130,
        sedimentM: 15,
      },
      'Gerichtete Extension und lokale Entwässerung',
    ],
    [
      'coldrock',
      'Kalte Silikatoberfläche',
      {
        radiusM: 3000000,
        densityKgM3: 3600,
        meanTemperatureK: 150,
        pressurePa: 30,
        impactCount: 55,
        regime: 'compression',
        strain: 0.015,
      },
      'Kalte Gesteinskruste; kein Eis ohne Materialvorrat',
    ],
    [
      'superrock',
      'Massive trockene Gesteinswelt',
      {
        radiusM: 10000000,
        densityKgM3: 6500,
        meanTemperatureK: 450,
        pressurePa: 300000,
        heatFluxWm2: 0.12,
        regime: 'mixed',
        strain: 0.08,
        impactCount: 18,
        crustThicknessM: 65000,
      },
      'Exoplanetare Modellvariante, keine beobachtete Geografie',
    ],
    [
      'hotrock',
      'Heiße atmosphärenarme Welt',
      {
        radiusM: 5100000,
        densityKgM3: 5400,
        meanTemperatureK: 780,
        thermalContrastK: 70,
        basaltFraction: 0.85,
        heatFluxWm2: 0.06,
        impactCount: 28,
      },
      'Festes Silikat im begrenzten Temperaturbereich',
    ],
    [
      'iceOld',
      'Alte Wassereis-Kruste',
      { ...ice, radiusM: 2400000, heatFluxWm2: 0.008, crustThicknessM: 60000, impactCount: 70 },
      'Alte Einschlaglandschaft in kaltem Wassereis',
    ],
    [
      'europa',
      'Deformierte dünne Eisschale',
      {
        ...ice,
        radiusM: 1561000,
        densityKgM3: 3010,
        meanTemperatureK: 105,
        heatFluxWm2: 0.08,
        crustThicknessM: 15000,
        regime: 'mixed',
        strain: 0.09,
        surfaceAgeMa: 100,
        renewalAgeMa: 10,
        impactCount: 9,
        regolithM: 1,
      },
      'Bänder und Rücken als kinematische Formnäherung',
    ],
    [
      'enceladus',
      'Kleiner deformierter Eiskörper',
      {
        ...ice,
        radiusM: 252100,
        densityKgM3: 1610,
        meanTemperatureK: 75,
        thermalContrastK: 15,
        heatFluxWm2: 0.1,
        crustThicknessM: 12000,
        regime: 'extension',
        strain: 0.07,
        surfaceAgeMa: 500,
        renewalAgeMa: 20,
        impactCount: 22,
        regolithM: 2,
      },
      'Frakturen und Kraterprovinzen; keine Plume-Simulation',
    ],
    [
      'iceCompression',
      'Komprimierte Eiskruste',
      {
        ...ice,
        radiusM: 1800000,
        meanTemperatureK: 95,
        regime: 'compression',
        strain: 0.065,
        impactCount: 35,
      },
      'Rücken und Krater in einer starren Eisschale',
    ],
    [
      'iceRift',
      'Eiswelt mit Dehnungsbändern',
      {
        ...ice,
        radiusM: 2100000,
        densityKgM3: 2100,
        meanTemperatureK: 120,
        regime: 'extension',
        strain: 0.1,
        impactCount: 24,
        heatFluxWm2: 0.05,
      },
      'Regionale Deformation ohne silikatische Lava',
    ],
    [
      'pluto',
      'Wassereis mit Stickstoffebenen',
      {
        ...ice,
        material: 'nitrogenIce',
        radiusM: 1188000,
        meanTemperatureK: 40,
        thermalContrastK: 8,
        pressurePa: 1,
        heatFluxWm2: 0.006,
        regime: 'compression',
        strain: 0.02,
        impactCount: 40,
      },
      'Flüchtiges Eis in Becken; keine Konvektionssimulation',
    ],
    [
      'volatileSmall',
      'Kleiner kalter Volatilenkörper',
      {
        ...ice,
        material: 'nitrogenIce',
        radiusM: 550000,
        densityKgM3: 1600,
        meanTemperatureK: 36,
        thermalContrastK: 5,
        pressurePa: 0.05,
        heatFluxWm2: 0.004,
        impactCount: 60,
      },
      'Extrapolierte kalte Oberflächenmischung',
    ],
    [
      'titan',
      'Kohlenwasserstoff-Seenwelt',
      { ...titan, liquid: 'methane', volatileDepthM: 90, channelDepthM: 65, sedimentM: 35, windSpeedMs: 4 },
      'Wassereisuntergrund, organische Körner, Methan/Ethan',
    ],
    [
      'titanDry',
      'Kalte organische Dünenwelt',
      { ...titan, radiusM: 2700000, sedimentM: 70, windSpeedMs: 5, impactCount: 20 },
      'Kalte dichte Atmosphäre und organischer Kornbestand',
    ],
  ];
  const types = Object.freeze(
    Object.fromEntries(
      recipes.map(([id, name, values, description]) => [
        id,
        {
          name,
          description,
          values,
          sky:
            values.liquid === 'methane'
              ? [0.54, 0.33, 0.13]
              : values.material
                ? [0.26, 0.37, 0.51]
                : values.pressurePa > 1e6
                  ? [0.55, 0.37, 0.18]
                  : [0.32, 0.42, 0.54],
        },
      ]),
    ),
  );
  const boilingK = (pa) => 1 / (1 / 373.15 - (8.314 / 40650) * Math.log(Math.max(pa, 1) / 101325));
  function profile(input = {}) {
    if (input.generatorVersion !== undefined && input.generatorVersion !== 3)
      throw Error('Generator 3 erforderlich. Alte Profile bleiben im v3.1-Labor nutzbar.');
    const type = input.type || 'lunar';
    if (!types[type]) throw Error('Unbekannte Referenzfamilie');
    const p = { ...baseline, ...types[type].values, ...input, type, generatorVersion: 3 };
    for (const f of fields) {
      const v = p[f.key];
      if (f.options) {
        if (!Object.hasOwn(f.options, v)) throw Error(f.label + ': unbekannter Wert');
      } else if (!Number.isFinite(v) || v < f.min || v > f.max)
        throw Error(f.label + ': außerhalb des unterstützten Modellbereichs');
    }
    if (!Number.isInteger(p.seed) || !Number.isInteger(p.impactCount))
      throw Error('Seed und Ereigniszahl müssen ganzzahlig sein');
    const compositionSum = p.metalFraction + p.silicateFraction + p.iceFraction + p.volatileFraction;
    if (Math.abs(compositionSum - 1) > 0.015)
      throw Error('Scientific Composition: Metall + Silikat + Eis + Volatile muss 1,0 ergeben');
    if (p.renewalAgeMa > p.surfaceAgeMa) throw Error('Überprägung muss jünger als die Grundkruste sein');
    if (p.crustThicknessM > p.radiusM * 0.15)
      throw Error('Schalendicke: maximal 15 % des Radius im unterstützten Modell');
    if (p.regime === 'stable' && p.strain !== 0) throw Error('Stabiles Rezept verlangt Deformation = 0');
    if (
      p.material !== 'silicate' &&
      (p.basaltFraction !== 0 || p.oxideFraction !== 0 || p.lavaThicknessM !== 0)
    )
      throw Error('Eisoberflächen erlauben hier keine Silikat-Lava oder Silikatanteile');
    if (p.material === 'silicate' && p.densityKgM3 < 2500)
      throw Error('Silikatkörper: unterstützte Dichte ≥ 2500 kg/m³');
    if (p.material !== 'silicate' && p.densityKgM3 > 3600)
      throw Error('Eisreiche Körper: unterstützte mittlere Dichte ≤ 3600 kg/m³');
    const cold = p.meanTemperatureK - p.thermalContrastK / 2,
      hot = p.meanTemperatureK + p.thermalContrastK / 2;
    if (p.material === 'waterIce' && hot > 240)
      throw Error('Wassereisschale: maximal 240 K im unterstützten Modell');
    if (p.material === 'nitrogenIce' && (cold < 30 || hot > 55 || p.pressurePa > 100))
      throw Error('Stickstoffeis-Rezept unterstützt 30–55 K und ≤ 100 Pa');
    if (p.lavaThicknessM > 0 && p.heatFluxWm2 < 0.02)
      throw Error('Vulkanisches Rezept benötigt hier ≥ 0,02 W/m² Wärme-Randbedingung');
    if (p.liquid === 'none' && p.volatileDepthM !== 0)
      throw Error('Flüssigkeitsvorrat verlangt eine ausgewählte Flüssigkeit');
    if (p.liquid !== 'none' && p.volatileDepthM <= 0)
      throw Error('Flüssigkeit verlangt einen positiven Vorrat');
    if (
      p.liquid === 'water' &&
      (p.material !== 'silicate' ||
        p.meanTemperatureK < 278 ||
        p.pressurePa < 10000 ||
        p.pressurePa > 1000000 ||
        hot > Math.min(350, boilingK(p.pressurePa) - 5))
    )
      throw Error(
        'Wasser: Silikat, Mittelwert ≥ 278 K, 10 kPa–1 MPa und Abstand zum Siedepunkt erforderlich',
      );
    if (
      p.liquid === 'methane' &&
      (p.material !== 'waterIce' || cold < 91 || hot > 100 || p.pressurePa < 100000 || p.pressurePa > 200000)
    )
      throw Error('Methan/Ethan-Rezept: 91–100 K, 1–2 bar und Wassereisuntergrund erforderlich');
    if (p.pressurePa === 0 && p.windSpeedMs > 0) throw Error('Windtransport benötigt eine Atmosphäre');
    if (p.sedimentM > 0 && p.sedimentMaterial === 'ice' && hot > 240)
      throw Error('Eiskörner: dieses Modell unterstützt maximal 240 K');
    if (p.sedimentM > 0 && p.sedimentMaterial === 'organic' && hot > 150)
      throw Error('Organische Körner: bisher nur kalte Titan-artige Materialrezepte ≤ 150 K unterstützt');
    if (p.channelDepthM > 0 && p.liquid === 'none')
      throw Error('Entwässerung benötigt Flüssigkeit; fossile Täler sind noch nicht modelliert');
    const massKg = ((4 * Math.PI) / 3) * p.radiusM ** 3 * p.densityKgM3,
      gravityMs2 = (6.6743e-11 * massKg) / p.radiusM ** 2,
      surfaceAreaM2 = 4 * Math.PI * p.radiusM ** 2,
      escapeVelocityMs = Math.sqrt((2 * 6.6743e-11 * massKg) / p.radiusM);
    const reliefM = Math.min(
      p.radiusM * 0.014,
      18000,
      Math.max(900, (p.crustThicknessM * 0.18) / Math.sqrt(Math.max(0.15, gravityMs2))),
    );
    const airDensity = (p.pressurePa * p.gasMolarMass) / (8.314 * p.meanTemperatureK),
      grainDensity = { mineral: 2900, organic: 800, ice: 920 }[p.sedimentMaterial];
    const shearPa = 0.003 * airDensity * p.windSpeedMs ** 2,
      thresholdPa = 0.012 * Math.max(0, grainDensity - airDensity) * gravityMs2 * p.grainM;
    return Object.freeze({
      ...p,
      massKg,
      gravityMs2,
      surfaceAreaM2,
      escapeVelocityMs,
      reliefM,
      airDensity,
      shearPa,
      thresholdPa,
      water: p.liquid !== 'none',
      atmosphere: p.pressurePa > 1,
      pressureBar: p.pressurePa / 1e5,
      seaLevelM: 0,
      daySeconds: p.rotationPeriodS,
      scientificModelVersion: 1,
    });
  }
  function generateProfile(seed, type = 'random') {
    const rng = random(seed ^ 0x315af);
    if (type === 'random') type = Object.keys(types)[Math.floor(rng() * recipes.length)];
    if (!types[type]) throw Error('Unbekannte Familie');
    return profile({ ...baseline, ...types[type].values, type, seed });
  }

  /* P3.1 REGION SYSTEM EXCHANGE
   PlanetBuilder geologyDefinitions are the sole regional control source.
   Existing PlanetSim terrain, tectonics, crater, lava, sediment, surface and LOD
   algorithms remain the native generators. */
  function forgeSetGeologyDefinitions(defs) {
    globalThis.__ForgeGeologyDefinitions = Array.isArray(defs)
      ? defs.filter((x) => x && x.enabled !== false && x.macro)
      : [];
    return globalThis.__ForgeGeologyDefinitions.length;
  }
  function forgeRegionHash(id) {
    let h = 2166136261 >>> 0;
    for (const c of String(id || '')) {
      h ^= c.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function forgeHierarchySample(d) {
    try {
      return globalThis.parent && globalThis.parent.PlanetSim?.sampleGeology
        ? globalThis.parent.PlanetSim.sampleGeology(d)
        : null;
    } catch (e) {
      return null;
    }
  }
  function forgeGeologyMacro(sample) {
    if (!sample) return null;
    const pot = sample.potential || {},
      domain = String(sample.domain?.dominant?.archetypeId || ''),
      province = String(sample.majorProvince?.dominant?.archetypeId || ''),
      local = String(sample.localRegion?.dominant?.id || ''),
      cl = (v) => clamp(Number(v) || 0, 0, 1),
      tect = cl(pot.tectonics?.overallActivity),
      ext = cl(pot.tectonics?.extensionPotential),
      comp = cl(pot.tectonics?.compressionPotential),
      volc = cl(pot.volcanism?.overallActivity),
      impact = cl(pot.impacts?.preservationPotential),
      sed = cl(pot.transport?.sedimentMobility),
      hydro = cl(pot.hydrology?.surfaceFlowPotential),
      cryo = cl(pot.cryology?.iceDominance);
    let height = 0.45,
      rug = 0.45,
      valley = 0.35,
      maturity = cl(pot.interior?.coolingState),
      density = 0.55,
      scale = 0.65;
    if (domain.includes('orogenic')) {
      height = 0.72 + 0.22 * comp;
      rug = 0.68 + 0.22 * tect;
      valley = 0.55 + 0.25 * hydro;
      scale = 0.72;
    }
    if (domain.includes('extensional')) {
      height = 0.48 + 0.15 * ext;
      rug = 0.55 + 0.2 * ext;
      valley = 0.7;
      scale = 0.68;
    }
    if (domain.includes('volcanic')) {
      height = 0.58 + 0.16 * volc;
      rug = 0.48 + 0.18 * volc;
      maturity *= 0.72;
      scale = 0.6;
    }
    if (domain.includes('impact')) {
      rug = 0.45 + 0.3 * impact;
      maturity = 0.72 + 0.25 * impact;
      scale = 0.8;
    }
    if (domain.includes('sedimentary')) {
      height = 0.25;
      rug = 0.2;
      valley = 0.65;
      density = 0.72;
      scale = 0.7;
    }
    if (domain.includes('cryo')) {
      height = 0.5 + 0.15 * cryo;
      rug = 0.5 + 0.22 * cryo;
      valley = 0.3;
      scale = 0.68;
    }
    if (province.includes('fold-mountain')) {
      height = 0.9;
      rug = 0.86;
      valley = 0.72;
    }
    if (province.includes('rift')) {
      height = 0.48;
      rug = 0.68;
      valley = 0.88;
    }
    if (province.includes('shield-volcano')) {
      height = 0.72;
      rug = 0.48;
      valley = 0.3;
      maturity = 0.28;
    }
    if (province.includes('impact-basin')) {
      height = 0.28;
      rug = 0.56;
      valley = 0.72;
    }
    if (province.includes('sedimentary-basin')) {
      height = 0.2;
      rug = 0.16;
      valley = 0.72;
    }
    if (local.includes('high-mountain')) {
      height = 1;
      rug = 0.95;
      valley = 0.58;
    } else if (local.includes('mid-mountain')) {
      height = 0.78;
      rug = 0.72;
      valley = 0.52;
    } else if (local.includes('foothills')) {
      height = 0.55;
      rug = 0.48;
      valley = 0.42;
    } else if (local.includes('intermontane-valley')) {
      height = 0.25;
      rug = 0.3;
      valley = 0.95;
    } else if (local.includes('rift-axis')) {
      height = 0.35;
      rug = 0.72;
      valley = 1;
    } else if (local.includes('graben-floor')) {
      height = 0.18;
      rug = 0.3;
      valley = 0.92;
    } else if (local.includes('faulted-shoulder')) {
      height = 0.68;
      rug = 0.76;
      valley = 0.55;
    } else if (local.includes('central-uplift')) {
      height = 0.88;
      rug = 0.82;
      valley = 0.25;
    } else if (local.includes('crater-floor')) {
      height = 0.2;
      rug = 0.24;
      valley = 0.85;
    } else if (local.includes('rim-zone')) {
      height = 0.82;
      rug = 0.8;
      valley = 0.42;
    } else if (local.includes('basin-floor')) {
      height = 0.16;
      rug = 0.16;
      valley = 0.72;
    } else if (local.includes('denudational-lowland')) {
      height = 0.22;
      rug = 0.24;
      valley = 0.68;
    } else if (local.includes('volcanic-edifice')) {
      height = 0.9;
      rug = 0.64;
      valley = 0.25;
      maturity = 0.2;
    } else if (local.includes('volcanic-flank')) {
      height = 0.62;
      rug = 0.46;
      valley = 0.34;
    } else if (local.includes('lava-plain')) {
      height = 0.28;
      rug = 0.18;
      valley = 0.2;
      maturity = 0.18;
    } else if (local.includes('sediment-margin')) {
      height = 0.34;
      rug = 0.28;
      valley = 0.48;
    } else if (local.includes('depositional-plain')) {
      height = 0.18;
      rug = 0.12;
      valley = 0.62;
    } else if (local.includes('ice-ridge-zone')) {
      height = 0.65;
      rug = 0.7;
      valley = 0.28;
    } else if (local.includes('ice-trough-zone')) {
      height = 0.22;
      rug = 0.42;
      valley = 0.86;
    } else if (local.includes('chaos-ice-terrain')) {
      height = 0.48;
      rug = 0.82;
      valley = 0.55;
    }
    const weights = sample.localRegion?.weights || [];
    return {
      dominant: {
        id: local || province || domain,
        name:
          sample.localRegion?.dominant?.name ||
          sample.majorProvince?.dominant?.name ||
          sample.domain?.dominant?.name ||
          'Geology',
      },
      weights,
      macro: {
        heightCharacter: cl(height),
        ruggedness: cl(rug),
        valleyCharacter: cl(valley),
        maturity: cl(maturity),
        sedimentMobility: sed,
        tectonicActivity: tect,
        volcanicActivity: volc,
        impactCharacter: impact,
        hydrology: hydro,
        regionScale: cl(scale),
        density: cl(density),
        transitionWidth: 0.3,
      },
      hierarchy: sample,
    };
  }
  function forgeResolveGeologyRegion(d, p, n) {
    const hierarchy = forgeHierarchySample(d);
    if (hierarchy) return forgeGeologyMacro(hierarchy);
    return null;
  }
  function forgeRegionalProfile(base, region) {
    if (!region) return base;
    const m = region.macro,
      c = (v) => clamp(Number(v) || 0, 0, 1),
      height = c(m.heightCharacter),
      rug = c(m.ruggedness),
      valley = c(m.valleyCharacter),
      maturity = c(m.maturity),
      sed = c(m.sedimentMobility),
      tect = c(m.tectonicActivity),
      volc = c(m.volcanicActivity),
      hydro = c(m.hydrology),
      impact = c(m.impactCharacter),
      id = String(region.dominant?.archetype || region.dominant?.id || '').toLowerCase();
    let regime = base.regime;
    if (id.includes('rift')) regime = 'extension';
    else if (id.includes('fold') || id.includes('compression')) regime = 'compression';
    else if (tect > 0.55) regime = 'mixed';
    return Object.freeze({
      ...base,
      regime,
      strain: 0.002 + tect * 0.18,
      crustThicknessM: Math.max(1000, base.crustThicknessM * mix(0.55, 1.55, height)),
      roughnessM: 0.1 + rug * 19.9,
      reliefM: base.reliefM * mix(0.52, 1.62, height),
      surfaceAgeMa: 1 + maturity * 4499,
      renewalAgeMa: (1 - Math.max(volc, impact * (1 - maturity))) * 4500,
      heatFluxWm2: 0.01 + Math.max(tect * 0.35, volc) * 2.49,
      lavaThicknessM: base.lavaThicknessM * mix(0.05, 2.2, volc),
      regolithM: base.regolithM * mix(0.15, 2.0, maturity),
      sedimentM: base.sedimentM * mix(0.08, 2.25, sed),
      channelDepthM: base.channelDepthM * mix(0.05, 2.2, valley * hydro),
    });
  }

  function createPlanet(input) {
    let p = profile(input);
    const rng = random(p.seed),
      unit = () => {
        const y = 2 * rng() - 1,
          l = 2 * Math.PI * rng();
        return [Math.sqrt(1 - y * y) * Math.cos(l), y, Math.sqrt(1 - y * y) * Math.sin(l)];
      };
    const n = (d, f, s) => noise(d[0] * f + 13.71, d[1] * f - 9.23, d[2] * f + 4.17, p.seed + s);
    // Provinces describe crustal provenance and broad elevation only. Their borders
    // must not become the visible landscape by themselves: real landforms develop
    // within a province from its deformation, age, cover and material history.
    const provinces = Array.from({ length: 18 }, (_, id) => ({
      id,
      dir: unit(),
      spin: unit().map((v) => v * (rng() - 0.5) * 0.9),
      uplift: (rng() - 0.5) * p.reliefM * 0.34,
      mafic: clamp(p.basaltFraction + (rng() - 0.5) * 0.3, 0, 1),
      ageMa: p.surfaceAgeMa * (0.7 + 0.3 * rng()),
    }));
    // Limit global-scale impact disks while preserving several rare large basins.
    const craters = Array.from({ length: p.impactCount }, (_, i) => {
      const angle = i < 3 ? 0.025 + rng() * 0.055 : 0.003 + Math.pow(rng(), 2) * 0.052;
      return {
        id: i,
        dir: unit(),
        angle,
        cos: Math.cos(angle * 1.6),
        depth: Math.min(p.reliefM * 0.68, p.radiusM * angle * 0.11),
        ageMa: p.surfaceAgeMa * (0.03 + 0.63 * rng()),
      };
    }).sort((a, b) => b.ageMa - a.ageMa);
    const volcanoes = Array.from({ length: p.lavaThicknessM > 0 ? 8 : 0 }, () => ({
      dir: unit(),
      angle: 0.03 + rng() * 0.12,
    }));
    const craterMaturity = p.impactCount
      ? clamp(0.12 + 0.88 * smooth(25, 1800, p.surfaceAgeMa - p.renewalAgeMa), 0.12, 1)
      : 0;
    const craterScales = [20000, 2000, 220].map((spacing, i) => ({
      spacing,
      frequency: p.radiusM / spacing,
      seed: 4100 + i,
      maturity: craterMaturity * [1, 0.78, 0.48][i],
    }));
    const cellRandom = (x, y, z, salt) => {
      let h =
        (Math.imul(x | 0, 374761393) ^
          Math.imul(y | 0, 668265263) ^
          Math.imul(z | 0, 2147483647) ^
          Math.imul(salt | 0, 1597334677) ^
          p.seed) |
        0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967295;
    };
    function proceduralCraterField(d) {
      let reliefM = 0,
        rimWeight = 0,
        ejectaWeight = 0;
      for (const field of craterScales) {
        if (field.maturity < 0.015) continue;
        const x = d[0] * field.frequency,
          y = d[1] * field.frequency,
          z = d[2] * field.frequency,
          ix = Math.floor(x),
          iy = Math.floor(y),
          iz = Math.floor(z);
        for (let oz = -1; oz <= 1; oz++)
          for (let oy = -1; oy <= 1; oy++)
            for (let ox = -1; ox <= 1; ox++) {
              const gx = ix + ox,
                gy = iy + oy,
                gz = iz + oz,
                rx = cellRandom(gx, gy, gz, field.seed),
                ry = cellRandom(gx, gy, gz, field.seed + 17),
                rz = cellRandom(gx, gy, gz, field.seed + 31);
              const center = normalize([gx + 0.2 + rx * 0.6, gy + 0.2 + ry * 0.6, gz + 0.2 + rz * 0.6]),
                q = clamp(dot(d, center), -1, 1),
                distance = Math.acos(q),
                radiusAngle = (0.13 + 0.12 * cellRandom(gx, gy, gz, field.seed + 47)) / field.frequency,
                r = distance / radiusAngle;
              if (r > 1.48) continue;
              const radiusM = radiusAngle * p.radiusM,
                depth = Math.min(p.reliefM * 0.045, radiusM * 0.14) * field.maturity;
              // Flat-ish floor, steep inner wall, raised rim and a faint outer ejecta
              // apron. Smooth envelopes avoid a hard boundary between neighbouring cells.
              const floor = -depth * (0.76 - 0.69 * smooth(0.2, 0.88, r));
              const interior = floor * (1 - smooth(1.02, 1.34, r));
              const rim = depth * 0.26 * Math.exp(-Math.pow((r - 1) / 0.085, 2));
              const ejecta =
                depth *
                0.075 *
                Math.exp(-Math.pow((r - 1.17) / 0.19, 2)) *
                (0.72 + 0.28 * cellRandom(gx, gy, gz, field.seed + 63));
              reliefM += interior + rim + ejecta;
              rimWeight = Math.max(
                rimWeight,
                clamp(Math.exp(-Math.pow((r - 1) / 0.11, 2)) * field.maturity, 0, 1),
              );
              ejectaWeight = Math.max(
                ejectaWeight,
                clamp(Math.exp(-Math.pow((r - 1.16) / 0.23, 2)) * field.maturity, 0, 1),
              );
            }
      }
      return { reliefM, rimWeight, ejectaWeight };
    }
    function provinceAt(d) {
      let a = null,
        b = null,
        da = -2,
        db = -2,
        sum = 0,
        h = 0,
        mafic = 0;
      for (const v of provinces) {
        const q = dot(d, v.dir),
          w = 1 / Math.max(0.003, 1 - q) ** 3;
        sum += w;
        h += w * v.uplift;
        mafic += w * v.mafic;
        if (q > da) {
          db = da;
          b = a;
          da = q;
          a = v;
        } else if (q > db) {
          db = q;
          b = v;
        }
      }
      return { a, b, height: h / sum, boundary: Math.max(0, da - db), da, db, mafic: mafic / sum };
    }
    // Static tectonic morphology. Province boundaries act as candidate plate margins;
    // relative spherical rotations select convergent mountain belts or divergent rifts.
    // Cumulative strain and shell thickness set relief; no arbitrary colour masks are used.
    const beltWidthM = clamp(p.crustThicknessM * 3.6, 30000, 240000);
    const structuralRelief = (d, z) => {
      if (p.strain <= 0 || !z.b)
        return { reliefM: 0, foldReliefM: 0, riftReliefM: 0, convergence: 0, extension: 0, fold: 0, rift: 0 };
      const a = z.a,
        b = z.b;
      const dx = b.dir[0] - a.dir[0],
        dy = b.dir[1] - a.dir[1],
        dz = b.dir[2] - a.dir[2],
        proj = dx * d[0] + dy * d[1] + dz * d[2];
      const nx = dx - proj * d[0],
        ny = dy - proj * d[1],
        nz = dz - proj * d[2],
        nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-8)
        return { reliefM: 0, foldReliefM: 0, riftReliefM: 0, convergence: 0, extension: 0, fold: 0, rift: 0 };
      const ex = nx / nl,
        ey = ny / nl,
        ez = nz / nl,
        distM = (Math.max(0, z.boundary) * p.radiusM) / nl,
        x = distM / beltWidthM;
      // Rigid plate rotations yield a tangent velocity at every point on the sphere.
      const av = [
        a.spin[1] * d[2] - a.spin[2] * d[1],
        a.spin[2] * d[0] - a.spin[0] * d[2],
        a.spin[0] * d[1] - a.spin[1] * d[0],
      ];
      const bv = [
        b.spin[1] * d[2] - b.spin[2] * d[1],
        b.spin[2] * d[0] - b.spin[0] * d[2],
        b.spin[0] * d[1] - b.spin[1] * d[0],
      ];
      const relative = (bv[0] - av[0]) * ex + (bv[1] - av[1]) * ey + (bv[2] - av[2]) * ez;
      const bias = p.regime === 'compression' ? 0.38 : p.regime === 'extension' ? -0.38 : 0;
      const convergence = smooth(-0.18, 0.58, bias - relative),
        extension = smooth(-0.18, 0.58, relative - bias);
      const core = Math.exp(-Math.pow(x / 0.68, 2)),
        flanks = Math.exp(-Math.pow((x - 1.35) / 0.58, 2));
      const fold = convergence * (core + 0.24 * flanks),
        rift = extension * core,
        riftShoulders = extension * flanks;
      // Margins seed the regional stress field. Their relief stays subordinate to
      // distributed mountain, valley and plain landforms so it cannot read as an
      // artificial continuous line across a globe.
      const amplitude = Math.min(p.reliefM * 0.27, p.crustThicknessM * Math.sqrt(p.strain) * 0.55);
      const beltVariation = 0.78 + 0.22 * (n(d, 4, 849) + 1) * 0.5;
      const foldReliefM = amplitude * beltVariation * fold,
        riftReliefM = amplitude * beltVariation * rift,
        shoulderReliefM = amplitude * beltVariation * riftShoulders * 0.16;
      return {
        reliefM: foldReliefM - 0.62 * riftReliefM + shoulderReliefM,
        foldReliefM,
        riftReliefM,
        convergence,
        extension,
        fold,
        rift,
      };
    };
    function landformRelief(d, z, structure) {
      // Continuous, nested fields represent distributed crustal strength and
      // denudation. They are deliberately independent from the nearest-province ID,
      // which prevents a tile or province boundary from becoming a terrain feature.
      const ridge = (f, seed) => Math.pow(Math.max(0, 1 - Math.abs(n(d, f, seed))), 2.2);
      const patch = (f, seed) => clamp((n(d, f, seed) + 1) * 0.5, 0, 1);
      const old = smooth(80, 1600, p.surfaceAgeMa),
        deforming = clamp(p.strain / 0.085, 0, 1);
      const mobile =
        smooth(0, 100, p.regolithM + p.sedimentM) * 0.58 + smooth(0, 3200, p.lavaThicknessM) * 0.42;
      const regional = (patch(8, 3201) - 0.5) * p.reliefM * 0.24;
      const hillMask = smooth(0.38, 0.72, patch(15, 3202));
      const ridgeField = (ridge(24, 3203) * 0.7 + ridge(47, 3204) * 0.3 - 0.46) * hillMask;
      const valleyField = (patch(33, 3205) - 0.5) * (0.35 + 0.65 * ridge(13, 3206));
      // Kilometre-scale massifs and incised troughs bridge the former gap between
      // globe-scale provinces and metre-scale material roughness. Their masks are
      // continuous strength/erosion fields, so a range ends naturally in foothills.
      const mesoMask = smooth(0.32, 0.76, patch(41, 3210));
      const mesoRidges = (ridge(105, 3211) * 0.62 + ridge(190, 3212) * 0.38 - 0.45) * mesoMask;
      const mesoValleys = (patch(138, 3213) - 0.5) * (0.32 + 0.68 * ridge(71, 3214));
      // Foothill-scale fault blocks and eroded spurs make the regional systems
      // legible from a near-surface camera. They remain kilometre-scale landforms,
      // rather than turning the metre-scale material spectrum into visual noise.
      const foothillMask = smooth(0.28, 0.75, patch(154, 3215));
      const foothillRidges = (ridge(360, 3216) * 0.58 + ridge(690, 3217) * 0.42 - 0.44) * foothillMask;
      const foothillValleys = (patch(460, 3218) - 0.5) * (0.3 + 0.7 * ridge(245, 3219));
      let mountains = 0,
        valleys = 0,
        plains = 0,
        landform = 'Verwittertes Hochland';
      if (p.material === 'waterIce') {
        // Cold shells retain broad smooth plains, but deformation creates broken
        // ridge fields and shallow troughs throughout a region, not only at margins.
        const shellActive = clamp(deforming * 0.7 + smooth(0.012, 0.11, p.heatFluxWm2) * 0.55, 0, 1);
        mountains =
          (ridgeField * 0.72 + ridge(74, 3207) * 0.28) * p.reliefM * (0.11 + 0.31 * shellActive) +
          mesoRidges * p.reliefM * (0.045 + 0.095 * shellActive) +
          foothillRidges * p.reliefM * (0.055 + 0.16 * shellActive);
        valleys =
          valleyField * p.reliefM * (0.055 + 0.16 * shellActive) +
          mesoValleys * p.reliefM * (0.031 + 0.066 * shellActive) +
          foothillValleys * p.reliefM * (0.045 + 0.12 * shellActive);
        plains = -patch(10, 3208) * p.reliefM * 0.035 * (1 - shellActive * 0.45);
        landform = shellActive > 0.38 ? 'Deformierte Eisschale' : 'Alte eisige Hochlandebene';
      } else {
        const volcanic = smooth(0, 3000, p.lavaThicknessM),
          tectonic = clamp(deforming * 0.72 + structure.convergence * 0.28 + structure.extension * 0.2, 0, 1);
        // Silicate worlds: old crust gives eroded highlands; accumulated strain
        // raises discontinuous fold-and-fault ranges; lava and mobile cover relax
        // those forms into plains and broad volcanic rises.
        mountains =
          ridgeField * p.reliefM * (0.13 + 0.32 * old + 0.39 * tectonic) * (1 - mobile * 0.48) +
          mesoRidges * p.reliefM * (0.045 + 0.13 * old + 0.17 * tectonic) * (1 - mobile * 0.32) +
          foothillRidges * p.reliefM * (0.08 + 0.24 * old + 0.3 * tectonic) * (1 - mobile * 0.22);
        valleys =
          valleyField * p.reliefM * (0.085 + 0.25 * tectonic + 0.12 * old) * (1 - mobile * 0.35) +
          mesoValleys * p.reliefM * (0.038 + 0.11 * old + 0.15 * tectonic) * (1 - mobile * 0.2) +
          foothillValleys * p.reliefM * (0.06 + 0.2 * old + 0.27 * tectonic) * (1 - mobile * 0.12);
        plains = -patch(9, 3209) * p.reliefM * (0.025 + 0.055 * mobile + 0.035 * volcanic);
        if (volcanic > 0.35) landform = 'Vulkanische Ebenen und Schildrücken';
        else if (tectonic > 0.42)
          landform =
            structure.extension > structure.convergence
              ? 'Zerlegte Riftlandschaft'
              : 'Gefaltete Hochländer und Täler';
        else if (p.sedimentM > 15) landform = 'Erodierte Felsflächen und Sedimentbecken';
      }
      const reliefM = regional + mountains + valleys + plains;
      return {
        reliefM,
        regionalM: regional,
        mountainM: mountains,
        valleyM: valleys,
        plainM: plains,
        landform,
      };
    }
    function baseHeight(d, z = provinceAt(d)) {
      const tect = structuralRelief(d, z),
        landforms = landformRelief(d, z, tect);
      return {
        height:
          z.height +
          n(d, 2, 1142) * p.reliefM * 0.055 +
          n(d, 7, 45) * p.reliefM * 0.045 +
          tect.reliefM +
          landforms.reliefM,
        ...tect,
        ...landforms,
      };
    }
    function initialHeight(d) {
      return baseHeight(d).height;
    }
    function craterShapeM(c, r) {
      const floor = -c.depth * (0.76 - 0.69 * smooth(0.2, 0.88, r)),
        interior = floor * (1 - smooth(1.02, 1.34, r));
      const rim = c.depth * 0.26 * Math.exp(-Math.pow((r - 1) / 0.085, 2)),
        ejecta = c.depth * 0.075 * Math.exp(-Math.pow((r - 1.17) / 0.19, 2));
      return interior + rim + ejecta;
    }
    function impactHeight(h, c, r) {
      const shaped = c.referenceHeightM + craterShapeM(c, r),
        blend = 1 - smooth(1.34, 1.52, r);
      return mix(h, shaped, blend);
    }
    // Each event samples the already modified surface. Ordering therefore affects geometry,
    // not just the age label; younger bowls replace the interior relief of older impacts.
    for (let i = 0; i < craters.length; i++) {
      const c = craters[i];
      let h = initialHeight(c.dir);
      for (let j = 0; j < i; j++) {
        const older = craters[j],
          q = dot(c.dir, older.dir);
        if (q >= older.cos) h = impactHeight(h, older, Math.acos(clamp(q, -1, 1)) / older.angle);
      }
      c.referenceHeightM = h;
    }
    function terrain(d, detail = true) {
      const forgeBaseProfile = p,
        forgeRegion = forgeResolveGeologyRegion(d, p, n);
      if (forgeRegion) p = forgeRegionalProfile(forgeBaseProfile, forgeRegion);
      const z = provinceAt(d),
        structure = structuralRelief(d, z),
        landforms = landformRelief(d, z, structure),
        fault = structure.fold + structure.rift;
      let h =
          z.height +
          n(d, 2, 1142) * p.reliefM * 0.055 +
          n(d, 7, 45) * p.reliefM * 0.045 +
          structure.reliefM +
          landforms.reliefM,
        domain = 'highland',
        ageMa = z.a.ageMa,
        material =
          p.material === 'silicate'
            ? z.a.mafic > 0.55
              ? 'Basaltische Kruste'
              : 'Silikatische Kruste'
            : 'Wassereiskruste';
      let impact = null,
        lava = 0,
        ejecta = 0,
        sediment = 0;
      if (p.strain > 0 && fault > 0.2)
        domain =
          p.material === 'silicate'
            ? structure.convergence > structure.extension
              ? 'compression'
              : 'rift'
            : 'iceRidge';
      for (const c of craters) {
        const q = dot(d, c.dir);
        if (q < c.cos) continue;
        const r = Math.acos(clamp(q, -1, 1)) / c.angle;
        h = impactHeight(h, c, r);
        if (r < 1.45) {
          impact = { ...c, r };
          ageMa = c.ageMa;
          domain = r < 0.87 ? 'basin' : 'ejecta';
          ejecta = Math.max(0, 1 - smooth(1, 1.45, r)) * c.depth * 0.05;
        }
      }
      const proceduralCrater = proceduralCraterField(d);
      h += proceduralCrater.reliefM;
      const basement = h;
      if (p.lavaThicknessM > 0) {
        if (impact && impact.ageMa > p.renewalAgeMa && impact.r < 0.9) {
          const target = impact.referenceHeightM - impact.depth + p.lavaThicknessM;
          lava = Math.max(0, Math.min(p.lavaThicknessM, target - h)) * (1 - smooth(0.72, 0.91, impact.r));
        }
        for (const v of volcanoes) {
          const q = dot(d, v.dir);
          if (q < Math.cos(v.angle)) continue;
          const r = Math.acos(clamp(q, -1, 1)) / v.angle;
          lava = Math.max(lava, p.lavaThicknessM * (1 - r) ** 2);
        }
        if (impact && impact.ageMa <= p.renewalAgeMa) lava *= smooth(1.05, 1.45, impact.r);
        h += lava;
        if (lava > 1) {
          ageMa = p.renewalAgeMa;
          domain = 'lava';
          material = 'Basaltische Lava';
        }
      }
      let volatileIceM = 0;
      if (p.material === 'nitrogenIce' && h < 0) {
        volatileIceM = Math.min(-h * 0.8, p.reliefM * 0.4);
        h += volatileIceM;
        domain = 'volatilePlain';
        material = 'Stickstoffeis';
        ageMa = Math.min(ageMa, p.renewalAgeMa);
      }
      const temperatureK = p.meanTemperatureK + p.thermalContrastK * (0.5 - Math.abs(d[1]));
      const loose =
        p.regolithM * (0.65 + (0.35 * (n(d, 24, 871) + 1)) / 2) * mix(1, 0.3, smooth(0, 200, lava));
      h += loose;
      let cover = loose;
      if (p.sedimentM > 0) {
        sediment =
          p.sedimentM *
          (1 - smooth(-p.reliefM * 0.12, p.reliefM * 0.12, h)) *
          smooth(-0.25, 0.3, n(d, 12, 875));
        h += sediment;
        cover += sediment;
        if (sediment > 1) domain = 'sediment';
        if (p.shearPa > p.thresholdPa && p.pressurePa > 0) {
          const wavelength = clamp(p.sedimentM * 25, 150, 2500),
            wave =
              (Math.sin((((d[0] + d[2] * 0.4) * p.radiusM) / wavelength) * 2 * Math.PI + n(d, 30, 97) * 2) +
                1) /
              2;
          const duneM = wave * sediment * 0.32;
          h += duneM;
          cover += duneM;
          if (sediment > 1) domain = 'dunes';
        }
      }
      if (detail) {
        // Material roughness only occupies 20–1800 m wavelengths. Earlier versions
        // placed large amplitudes into metre and sub-metre octaves, which forced the
        // LOD into a visible grid without making a believable landscape.
        let wavelength = Math.min(1800, p.radiusM * 0.00055),
          i = 0;
        const damping = mix(1, 0.4, smooth(0, 200, lava)) * mix(1, 0.2, smooth(0, 200, volatileIceM));
        while (wavelength >= 18 && i < 8) {
          const amp = p.roughnessM * 0.75 * Math.pow(clamp(wavelength, 35, 500) / 100, 0.42) * damping;
          h += n(d, p.radiusM / wavelength, 1200 + i * 101) * amp;
          wavelength *= 0.47;
          i++;
        }
      }
      const forgeResult = {
        direction: d,
        heightM: h,
        basementM: basement,
        domain,
        ageMa,
        material,
        landform: forgeRegion?.dominant?.name || landforms.landform,
        forgeRegion: forgeRegion?.dominant?.id || null,
        forgeRegionName: forgeRegion?.dominant?.name || null,
        forgeRegionWeights: forgeRegion?.weights || [],
        geoDomainId: forgeRegion?.hierarchy?.domain?.dominant?.id || null,
        geoDomainArchetype: forgeRegion?.hierarchy?.domain?.dominant?.archetypeId || null,
        geoMajorProvinceId: forgeRegion?.hierarchy?.majorProvince?.dominant?.id || null,
        geoMajorProvinceArchetype: forgeRegion?.hierarchy?.majorProvince?.dominant?.archetypeId || null,
        geoLocalRegionId: forgeRegion?.hierarchy?.localRegion?.dominant?.id || null,
        geoLocalWeights: forgeRegion?.hierarchy?.localRegion?.weights || [],
        provinceId: z.a.id,
        structureWeight: clamp(fault * clamp(p.strain / 0.06, 0, 1), 0, 1),
        orogenyM: structure.foldReliefM,
        riftM: structure.riftReliefM,
        landformReliefM: landforms.reliefM,
        mountainM: landforms.mountainM,
        valleyM: landforms.valleyM,
        plainM: landforms.plainM,
        craterReliefM:
          proceduralCrater.reliefM * mix(0.25, 1.75, forgeRegion ? forgeRegion.macro.impactCharacter : 0.5),
        craterRimWeight: proceduralCrater.rimWeight,
        craterEjectaWeight: proceduralCrater.ejectaWeight,
        convergenceWeight: structure.convergence,
        extensionWeight: structure.extension,
        coverM: cover,
        lavaM: lava,
        sedimentM: sediment,
        regolithM: loose,
        ejectaM: ejecta,
        volatileIceM,
        temperatureK,
        mafic: z.mafic,
      };
      p = forgeBaseProfile;
      return forgeResult;
    }
    const integration = Array.from({ length: 768 }, (_, i) =>
      geographic(Math.asin(1 - (2 * (i + 0.5)) / 768), i * 2.399963229728653),
    );
    const heights = integration.map((d) => terrain(d, false).heightM);
    let sea = -1e9;
    const rankedHeights = heights.slice().sort((a, b) => a - b),
      heightAt = (q) => rankedHeights[Math.floor((rankedHeights.length - 1) * q)];
    const colorLowM = heightAt(0.04),
      colorHighM = Math.max(colorLowM + 1, heightAt(0.96));
    if (p.water) {
      let lo = Math.min(...heights),
        hi = Math.max(...heights) + p.volatileDepthM;
      for (let i = 0; i < 34; i++) {
        const mid = (lo + hi) / 2,
          depth = heights.reduce((a, h) => a + Math.max(0, mid - h), 0) / heights.length;
        if (depth > p.volatileDepthM) hi = mid;
        else lo = mid;
      }
      sea = (lo + hi) / 2;
    }
    p = Object.freeze({
      ...p,
      seaLevelM: p.water ? sea : 0,
      estimatedLiquidCoverage: p.water ? heights.filter((h) => h < sea).length / heights.length : 0,
    });
    // Strict downhill paths on pre-incision terrain. No discharge or global sediment solver.
    const channels = [];
    if (p.channelDepthM > 0)
      for (let source = 0; source < 14; source++) {
        let d = integration[(source * 47 + (p.seed % 37)) % integration.length],
          h = terrain(d, false).heightM;
        const points = [];
        for (let step = 0; step < 16 && h > sea; step++) {
          const basis = tangent(d);
          let best = null,
            bh = h;
          for (let k = 0; k < 10; k++) {
            const a = (k * Math.PI) / 5,
              candidate = normalize(
                d.map((v, j) => v + 0.018 * (basis.east[j] * Math.cos(a) + basis.north[j] * Math.sin(a))),
              ),
              ch = terrain(candidate, false).heightM;
            if (ch < bh - 0.01) {
              bh = ch;
              best = candidate;
            }
          }
          if (!best) break;
          points.push({
            a: d,
            b: best,
            heightA: h,
            heightB: bh,
            center: normalize(d.map((v, j) => v + best[j])),
          });
          d = best;
          h = bh;
        }
        if (points.length) channels.push({ points, end: d });
      }
    const segmentDistance = (d, s) => {
      const ab = s.b.map((v, i) => v - s.a[i]),
        ad = d.map((v, i) => v - s.a[i]),
        t = clamp(dot(ad, ab) / dot(ab, ab), 0, 1);
      return Math.hypot(...ad.map((v, i) => v - ab[i] * t));
    };
    function evaluateTerrain(direction) {
      if (
        !direction ||
        direction.length !== 3 ||
        !Array.from(direction).every(Number.isFinite) ||
        Math.hypot(...direction) === 0
      )
        throw Error('Oberflächenabfrage benötigt eine endliche Richtung ungleich Null');
      const d = normalize(direction),
        s = terrain(d, true);
      let cut = 0,
        deposit = 0;
      for (const c of channels) {
        for (const seg of c.points) {
          if (dot(d, seg.center) < 0.999) continue;
          cut = Math.max(cut, p.channelDepthM * Math.exp(-Math.pow(segmentDistance(d, seg) / 0.0018, 2)));
        }
        const q = dot(d, c.end);
        if (q > 0.9996)
          deposit = Math.max(deposit, p.channelDepthM * 0.15 * Math.exp(-Math.pow((1 - q) / 0.000045, 2)));
      }
      const cutBelowCover = Math.max(0, cut - s.coverM);
      s.lavaM = Math.max(0, s.lavaM - cutBelowCover);
      s.volatileIceM = Math.max(0, s.volatileIceM - cutBelowCover);
      s.heightM -= cut;
      s.coverM = Math.max(0, s.coverM - cut);
      deposit *= 1 - smooth(0.5, 1, cut);
      s.heightM += deposit;
      s.coverM += deposit;
      if (cut > 1) s.domain = 'channel';
      else if (deposit > 1) s.domain = 'sediment';
      return s;
    }
    // Linear albedo, deliberately contrasted for Helios. These are material
    // analogues, not measured spectral reflectances or a new terrain generator.
    function surfaceAppearance(s, footprintM = 0) {
      const blend = (a, b, w) => a.map((v, i) => mix(v, b[i], clamp(w, 0, 1)));
      const sediment = smooth(0.2, Math.max(2, p.sedimentM * 0.48), s.sedimentM);
      const regolith = 1 - Math.exp(-s.regolithM / 10);
      const province = smooth(
        Math.max(0, p.basaltFraction - 0.13),
        Math.min(1, p.basaltFraction + 0.13),
        s.mafic,
      );
      const weather = smooth(50, 4000, s.ageMa);
      const fracture = clamp(s.structureWeight * 1.8, 0, 1);
      const resolvedCrater = 1 - smooth(2000, 20000, footprintM);
      let color,
        ice = p.material === 'silicate' ? 0 : 1;
      if (p.material === 'silicate') {
        const mafic = smooth(0.02, 0.58, s.mafic);
        color = blend([0.39, 0.385, 0.37], [0.043, 0.052, 0.063], mafic);
        // Regional composition changes lightness within the actual crustal material.
        color = color.map((v) => v * mix(1.13, 0.76, province));
        const oxide = clamp(p.oxideFraction, 0, 1);
        const dust = blend(
          color.map((v) => v * 0.86),
          [0.38, 0.1, 0.038],
          oxide,
        );
        color = blend(color, dust, regolith * (0.4 + 0.18 * weather));
        const lava = smooth(0, Math.max(20, p.lavaThicknessM * 0.3), s.lavaM);
        color = blend(color, [0.028, 0.033, 0.041], lava * (1 - 0.48 * regolith));
        const ejecta = clamp(
          s.craterEjectaWeight * resolvedCrater + smooth(0, Math.max(1, p.reliefM * 0.045), s.ejectaM) * 0.45,
          0,
          1,
        );
        color = blend(color, [0.52, 0.47, 0.38], ejecta * (1 - smooth(0, 80, s.coverM)) * 0.65);
        // Distinguish fine coatings from coarse grains derived from the local crust.
        // Exposure/retention is an appearance heuristic, not a new erosion solver.
        const exposure = clamp(
          smooth(p.reliefM * 0.015, p.reliefM * 0.18, Math.max(0, s.mountainM)) + fracture * 0.35,
          0,
          1,
        );
        const shelter = smooth(0, p.reliefM * 0.12, Math.max(0, -s.valleyM));
        const wind = p.pressurePa > 0 && p.shearPa > p.thresholdPa ? 1 : 0;
        const coating = clamp(
          0.3 + regolith * 0.38 + shelter * 0.22 - exposure * 0.38 - wind * province * 0.2,
          0.08,
          0.92,
        );
        const coarse = blend([0.245, 0.205, 0.155], [0.052, 0.06, 0.069], mafic);
        const fines = blend([0.54, 0.405, 0.255], [0.61, 0.255, 0.105], oxide);
        const sand = blend(coarse, fines, coating);
        color = blend(
          color,
          p.sedimentMaterial === 'organic'
            ? [0.095, 0.066, 0.041]
            : p.sedimentMaterial === 'ice'
              ? [0.68, 0.74, 0.76]
              : sand,
          sediment * 0.94,
        );
      } else {
        // Mature impact gardened ice is darker; deformation exposes contrasting ice.
        // No unmodelled salt, sulfur, vegetation or mineral inventory is implied.
        color = blend([0.72, 0.79, 0.81], [0.25, 0.32, 0.355], weather * 0.73 + regolith * 0.18);
        color = blend(color, [0.15, 0.225, 0.255], fracture * 0.64);
        const fresh = clamp(s.craterEjectaWeight * resolvedCrater, 0, 1) * (1 - smooth(0, 80, s.coverM));
        color = blend(color, [0.8, 0.85, 0.85], fresh * 0.65);
        if (p.material === 'nitrogenIce') {
          const frost = smooth(0, Math.max(20, p.reliefM * 0.12), s.volatileIceM);
          color = blend(color, [0.79, 0.76, 0.66], frost * 0.95);
        }
        const organic = p.sedimentMaterial === 'organic';
        color = blend(color, organic ? [0.075, 0.048, 0.025] : [0.74, 0.8, 0.81], sediment * 0.97);
        ice *= 1 - (organic ? sediment : 0);
      }
      const loose = clamp(sediment + (1 - sediment) * regolith * 0.4, 0, 1);
      let debugMode = 'natural';
      try {
        debugMode = globalThis.parent?.__P5GeologyDebugMode || 'natural';
      } catch (e) {}
      if (debugMode !== 'natural' && s.direction) {
        const hs = forgeHierarchySample(s.direction);
        if (hs) {
          const pal = [
              [0.84, 0.31, 0.31],
              [0.31, 0.57, 0.84],
              [0.35, 0.73, 0.43],
              [0.84, 0.67, 0.31],
              [0.62, 0.38, 0.78],
              [0.28, 0.72, 0.72],
              [0.82, 0.43, 0.62],
              [0.52, 0.62, 0.32],
              [0.84, 0.48, 0.28],
              [0.42, 0.53, 0.82],
            ],
            hash = (x) => {
              let h = 2166136261;
              for (const c of String(x || '')) {
                h ^= c.charCodeAt(0);
                h = Math.imul(h, 16777619);
              }
              return h >>> 0;
            },
            pick = (id) => pal[hash(id) % pal.length];
          if (debugMode === 'geodomains') color = pick(hs.domain?.dominant?.id);
          else if (debugMode === 'geoprovinces') color = pick(hs.majorProvince?.dominant?.id);
          else if (debugMode === 'georegions') color = pick(hs.localRegion?.dominant?.id);
          else if (debugMode === 'geoweights') {
            const ws = hs.localRegion?.weights || [],
              mx = ws.length ? Math.max(...ws.map((x) => x.weight)) : 1;
            color = blend([0.08, 0.095, 0.14], [0.95, 0.76, 0.18], clamp(1 - mx, 0, 1));
          }
        }
      }
      return { color: color.map((v) => clamp(v, 0.015, 0.92)), surfaceDetail: [loose, ice, sediment] };
    }
    function evaluate(direction) {
      const s = evaluateTerrain(direction);
      // Keep existing material/depth labels stable; appearance is a separate output.
      if (p.sedimentM > 0 && s.sedimentM > 3)
        s.material = {
          mineral: 'Mineralischer Sand / Sediment',
          ice: 'Eiskörner',
          organic: 'Organisches Kornmaterial',
        }[p.sedimentMaterial];
      const { color, surfaceDetail } = surfaceAppearance(s);
      const layers = [
        { material: 'Lockerdecke · ' + s.material, thicknessM: s.coverM, kind: 'cover' },
        ...(s.lavaM > 0
          ? [{ material: 'Basaltische Lava', thicknessM: s.lavaM, ageMa: p.renewalAgeMa, kind: 'deposit' }]
          : []),
        ...(s.volatileIceM > 0
          ? [{ material: 'Stickstoffeis', thicknessM: s.volatileIceM, kind: 'deposit' }]
          : []),
        {
          material: p.material === 'silicate' ? 'Silikatkruste' : 'Wassereiskruste',
          thicknessM: null,
          ageMa: s.ageMa,
          kind: 'substrate',
        },
      ];
      return {
        ...s,
        biome: domains[s.domain].name,
        color,
        surfaceDetail,
        emission: 0,
        layers,
        processes: [...(s.lavaM > 1 ? ['lava'] : []), ...(s.coverM > 0 ? ['regolith'] : []), s.domain],
        liquidDepthM: p.water ? Math.max(0, sea - s.heightM) : 0,
      };
    }
    const height = (d) => evaluateTerrain(d).heightM;
    const sampleAppearance = (d, footprintM = 0) => {
      if (!Number.isFinite(footprintM) || footprintM < 0)
        throw Error('Materialauflösung muss endlich und nichtnegativ sein');
      const s = evaluateTerrain(d);
      return {
        ...surfaceAppearance(s, footprintM),
        heightM: s.heightM - s.craterReliefM * smooth(2000, 20000, footprintM),
      };
    };
    const evidence = {
      status: 'Prozessgestützte Näherung, nicht empirisch kalibriert',
      limitations: [
        'Keine Mantelkonvektion oder Klimaentwicklung',
        'Keine globale Sediment-Massenerhaltung',
        'Dünen-Schwelle ohne Kohäsionsmodell',
        'Flüssigkeitsniveau aus grober Kugelquadratur',
        'Phasenregeln nur im dokumentierten Modellbereich',
      ],
      sources,
    };
    const rules = [
      { name: 'Einschläge', enabled: p.impactCount > 0, reason: p.impactCount + ' geordnete Ereignisse' },
      { name: 'Deformation', enabled: p.strain > 0, reason: p.regime + ' · kinematische Näherung' },
      {
        name: 'Silikat-Lava',
        enabled: p.lavaThicknessM > 0,
        reason: p.material === 'silicate' ? 'Material, Wärme und Alter geprüft' : 'Eiskruste: ausgeschlossen',
      },
      {
        name: 'Äolischer Transport',
        enabled: p.sedimentM > 0 && p.shearPa > p.thresholdPa,
        reason: `Schub ${p.shearPa.toPrecision(3)} Pa / Schwelle ${p.thresholdPa.toPrecision(3)} Pa · Näherung`,
      },
      { name: 'Oberflächenflüssigkeit', enabled: p.water, reason: p.liquid + ' · Phasenbereich geprüft' },
      {
        name: 'Entwässerung',
        enabled: channels.length > 0,
        reason: channels.length + ' lokale absteigende Pfade',
      },
    ];
    function diagnosticColor(s, mode) {
      if (mode === 'domain') return domains[s.domain].color;
      if (mode === 'age') {
        const t = clamp(s.ageMa / 4500, 0, 1);
        return [mix(0.22, 0.76, t), mix(0.73, 0.28, t), mix(0.84, 0.18, t)];
      }
      if (mode === 'cover') {
        const t = clamp(Math.log1p(s.coverM) / Math.log(201), 0, 1);
        return [mix(0.13, 0.9, t), mix(0.18, 0.68, t), mix(0.28, 0.2, t)];
      }
      if (mode === 'province') {
        const k = s.provinceId;
        return [0.25 + ((k * 47) % 100) / 170, 0.25 + ((k * 67) % 100) / 170, 0.25 + ((k * 29) % 100) / 170];
      }
      return s.color;
    }
    function materialAtDepth(d, depthM) {
      if (!Number.isFinite(depthM) || depthM < 0) throw Error('Tiefe muss endlich und nichtnegativ sein');
      let remaining = depthM;
      for (const layer of evaluate(d).layers) {
        if (layer.thicknessM === null || remaining < layer.thicknessM)
          return { ...layer, depthInLayerM: remaining };
        remaining -= layer.thicknessM;
      }
    }
    return Object.freeze({
      profile: p,
      height,
      sample: evaluate,
      sampleAppearance,
      materialAtDepth,
      surfaceRadius: (d) => p.radiusM + Math.max(height(d), p.water ? sea : -Infinity),
      craters,
      volcanoes,
      provinces,
      channels,
      rules,
      evidence,
      diagnosticColor,
      recipe: {
        sequence: [
          'Grundkruste / Deformation',
          'Einschläge (alt → jung)',
          'Alte Becken füllen; junge Krater bewahren',
          'Volatile / Lockermaterial',
          'Lokale Entwässerung',
        ],
        seed: p.seed,
      },
    });
  }
  const ScientificPlanetGenerator = Object.freeze({
    version: 1,
    templates: Object.freeze({
      unconstrained: { name: 'Unconstrained' },
      rocky: { name: 'Rocky' },
      metalRich: { name: 'Metal-rich Rocky' },
      volatileRocky: { name: 'Volatile-rich Rocky' },
      iceRich: { name: 'Ice-rich Body' },
      oceanRocky: { name: 'Ocean-dominated Rocky' },
      coldVolatile: { name: 'Cold Volatile Body' },
    }),
    hash(seed, salt) {
      let h = (Number(seed) | 0) ^ salt;
      h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
      h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
      return (h ^ (h >>> 16)) >>> 0;
    },
    rng(seed, salt) {
      let x = this.hash(seed, salt) || 1;
      return () => {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        return (x >>> 0) / 4294967296;
      };
    },
    range(r, a, b) {
      return a + (b - a) * r();
    },
    composition(seed, tpl, locks = {}) {
      const r = this.rng(seed, 0x101),
        pri = {
          unconstrained: [0.25, 0.55, 0.12, 0.08],
          rocky: [0.28, 0.68, 0.02, 0.02],
          metalRich: [0.52, 0.44, 0.02, 0.02],
          volatileRocky: [0.22, 0.62, 0.06, 0.1],
          iceRich: [0.08, 0.24, 0.58, 0.1],
          oceanRocky: [0.22, 0.62, 0.04, 0.12],
          coldVolatile: [0.1, 0.28, 0.46, 0.16],
        }[tpl] || [0.28, 0.68, 0.02, 0.02],
        keys = ['metalFraction', 'silicateFraction', 'iceFraction', 'volatileFraction'],
        out = {},
        auto = [],
        lockedSum = 0;
      for (let k = 0; k < 4; k++) {
        const key = keys[k],
          L = locks[key];
        if (L?.locked) {
          out[key] = Math.max(0, Math.min(1, Number(L.value)));
          lockedSum += out[key];
        } else auto.push(key);
      }
      if (lockedSum > 1.000001) throw Error('Locked composition exceeds 1.0');
      let budget = 1 - lockedSum;
      if (auto.length) {
        let weights = auto.map((k) => Math.max(0.001, pri[keys.indexOf(k)] * (0.7 + r() * 0.6))),
          sum = weights.reduce((a, b) => a + b, 0);
        auto.forEach((k, j) => (out[k] = (budget * weights[j]) / sum));
      } else if (Math.abs(budget) > 0.015) throw Error('Locked composition must sum to 1.0');
      return out;
    },
    generate(seed = 240923, { template = 'unconstrained', locks = {} } = {}) {
      if (!this.templates[template]) throw Error('Unknown Scientific template');
      const comp = this.composition(seed, template, locks),
        rb = this.rng(seed, 0x202),
        rr = this.rng(seed, 0x303),
        ri = this.rng(seed, 0x404),
        rv = this.rng(seed, 0x505),
        ra = this.rng(seed, 0x606),
        rt = this.rng(seed, 0x707),
        rock = comp.metalFraction + comp.silicateFraction,
        ice = comp.iceFraction,
        vol = comp.volatileFraction;
      const lock = (key, fallback) => (locks[key]?.locked ? Number(locks[key].value) : fallback);
      const radiusM = lock(
        'radiusM',
        template === 'iceRich' || template === 'coldVolatile'
          ? this.range(rb, 4e5, 4.5e6)
          : this.range(rb, 8e5, 9e6),
      );
      const mixDensity =
        7800 * comp.metalFraction +
        3400 * comp.silicateFraction +
        1100 * comp.iceFraction +
        900 * comp.volatileFraction;
      const bulkDensityKgM3 = lock(
        'bulkDensityKgM3',
        Math.max(900, Math.min(8000, mixDensity * this.range(rb, 0.88, 1.08))),
      );
      const ageMa = lock('ageMa', this.range(rb, 500, 9000)),
        rotationPeriodS = lock('rotationPeriodS', 3600 * this.range(rr, 5, 140)),
        axialTiltDeg = lock('axialTiltDeg', this.range(rr, 0, 55));
      const differentiation = lock(
          'differentiation',
          Math.max(0.05, Math.min(1, 0.32 + 0.58 * rock + 0.12 * ri())),
        ),
        surfaceHeatFluxWm2 = lock(
          'surfaceHeatFluxWm2',
          Math.max(
            0.002,
            Math.min(1.2, (0.16 + radiusM / 8e7) * Math.exp(-ageMa / 6500) * (0.65 + 0.7 * ri())),
          ),
        );
      const mechanicalThicknessM = lock(
          'mechanicalThicknessM',
          Math.max(
            1000,
            Math.min(radiusM * 0.12, radiusM * this.range(ri, 0.008, 0.055) * (1 + ageMa / 10000)),
          ),
        ),
        maficFraction = lock(
          'maficFraction',
          Math.max(0, Math.min(1, 0.18 + 0.52 * comp.silicateFraction + 0.18 * ri())),
        ),
        oxidationState = lock('oxidationState', Math.max(0, Math.min(1, 0.08 + 0.45 * vol + 0.25 * ra())));
      const meanSurfaceTemperatureK = lock(
          'meanSurfaceTemperatureK',
          template === 'coldVolatile' || template === 'iceRich'
            ? this.range(rt, 55, 190)
            : template === 'oceanRocky'
              ? this.range(rt, 278, 315)
              : this.range(rt, 160, 430),
        ),
        latitudinalContrastK = lock('latitudinalContrastK', this.range(rt, 5, 65));
      const massKg = ((4 * Math.PI) / 3) * radiusM ** 3 * bulkDensityKgM3,
        g = (6.6743e-11 * massKg) / radiusM ** 2,
        escapeVelocityMs = Math.sqrt((2 * 6.6743e-11 * massKg) / radiusM);
      let dominantLiquidClass = 'none',
        globalEquivalentLayerM = 0;
      if (vol > 0.035) {
        if (meanSurfaceTemperatureK >= 278 && meanSurfaceTemperatureK < 340 && rock > 0.5) {
          dominantLiquidClass = 'water';
          globalEquivalentLayerM = this.range(rv, 20, Math.min(5000, 100 + vol * 18000));
        } else if (meanSurfaceTemperatureK >= 91 && meanSurfaceTemperatureK <= 100 && ice > 0.25) {
          dominantLiquidClass = 'methane';
          globalEquivalentLayerM = this.range(rv, 20, Math.min(3000, 80 + vol * 12000));
        }
      }
      dominantLiquidClass = locks.dominantLiquidClass?.locked
        ? locks.dominantLiquidClass.value
        : dominantLiquidClass;
      globalEquivalentLayerM = lock('globalEquivalentLayerM', globalEquivalentLayerM);
      const retention = Math.max(
        0,
        Math.min(1, (escapeVelocityMs / 9000) * (320 / Math.max(60, meanSurfaceTemperatureK))),
      );
      let surfacePressurePa = lock(
        'surfacePressurePa',
        Math.max(0, Math.min(1e7, vol * 2.2e6 * retention * (0.45 + 0.9 * ra()))),
      );
      if (dominantLiquidClass === 'water')
        surfacePressurePa = Math.max(10000, Math.min(1e6, surfacePressurePa));
      if (dominantLiquidClass === 'methane')
        surfacePressurePa = Math.max(100000, Math.min(200000, surfacePressurePa));
      const meanMolarMassKgMol = lock(
        'meanMolarMassKgMol',
        Math.max(0.004, Math.min(0.05, this.range(ra, 0.018, 0.044))),
      );
      const scientific = {
        modelVersion: 1,
        generator: { version: 1, mode: 'procedural', template, seed },
        body: { radiusM, bulkDensityKgM3, ageMa, rotationPeriodS, axialTiltDeg },
        composition: comp,
        interior: { differentiation, surfaceHeatFluxWm2 },
        shell: { mechanicalThicknessM, maficFraction, oxidationState },
        atmosphere: { surfacePressurePa, meanMolarMassKgMol },
        volatiles: { dominantLiquidClass, globalEquivalentLayerM },
        thermal: { meanSurfaceTemperatureK, latitudinalContrastK },
        provenance: { generated: true, template, seed },
      };
      return Object.freeze(scientific);
    },
  });
  const ScientificPlanetModel = Object.freeze({
    version: 1,
    toNative(scientific, base = {}) {
      const x = scientific || {},
        b = x.body || {},
        c = x.composition || {},
        i = x.interior || {},
        sh = x.shell || {},
        a = x.atmosphere || {},
        v = x.volatiles || {},
        t = x.thermal || {};
      return {
        ...base,
        seed: Number(x.identity?.seed ?? base.seed ?? 240923),
        radiusM: Number(b.radiusM ?? base.radiusM),
        densityKgM3: Number(b.bulkDensityKgM3 ?? base.densityKgM3),
        bodyAgeMa: Number(b.ageMa ?? base.bodyAgeMa ?? 4500),
        rotationPeriodS: Number(b.rotationPeriodS ?? base.rotationPeriodS ?? 86400),
        axialTiltDeg: Number(b.axialTiltDeg ?? base.axialTiltDeg ?? 23.4),
        metalFraction: Number(c.metalFraction ?? base.metalFraction ?? 0.32),
        silicateFraction: Number(c.silicateFraction ?? base.silicateFraction ?? 0.65),
        iceFraction: Number(c.iceFraction ?? base.iceFraction ?? 0.02),
        volatileFraction: Number(c.volatileFraction ?? base.volatileFraction ?? 0.01),
        differentiation: Number(i.differentiation ?? base.differentiation ?? 0.85),
        heatFluxWm2: Number(i.surfaceHeatFluxWm2 ?? base.heatFluxWm2),
        crustThicknessM: Number(sh.mechanicalThicknessM ?? base.crustThicknessM),
        basaltFraction: Number(sh.maficFraction ?? base.basaltFraction),
        oxideFraction: Number(sh.oxidationState ?? base.oxideFraction),
        pressurePa: Number(a.surfacePressurePa ?? base.pressurePa),
        gasMolarMass: Number(a.meanMolarMassKgMol ?? base.gasMolarMass),
        liquid: v.dominantLiquidClass ?? base.liquid,
        volatileDepthM: Number(v.globalEquivalentLayerM ?? base.volatileDepthM),
        meanTemperatureK: Number(t.meanSurfaceTemperatureK ?? base.meanTemperatureK),
        thermalContrastK: Number(t.latitudinalContrastK ?? base.thermalContrastK),
      };
    },
    fromProfile(p) {
      return Object.freeze({
        identity: { seed: p.seed, templateId: p.type, modelVersion: 1 },
        body: {
          radiusM: p.radiusM,
          bulkDensityKgM3: p.densityKgM3,
          ageMa: p.bodyAgeMa,
          rotationPeriodS: p.rotationPeriodS,
          axialTiltDeg: p.axialTiltDeg,
        },
        composition: {
          metalFraction: p.metalFraction,
          silicateFraction: p.silicateFraction,
          iceFraction: p.iceFraction,
          volatileFraction: p.volatileFraction,
        },
        interior: { differentiation: p.differentiation, surfaceHeatFluxWm2: p.heatFluxWm2 },
        shell: {
          mechanicalThicknessM: p.crustThicknessM,
          maficFraction: p.basaltFraction,
          oxidationState: p.oxideFraction,
        },
        atmosphere: { surfacePressurePa: p.pressurePa, meanMolarMassKgMol: p.gasMolarMass },
        volatiles: { dominantLiquidClass: p.liquid, globalEquivalentLayerM: p.volatileDepthM },
        thermal: { meanSurfaceTemperatureK: p.meanTemperatureK, latitudinalContrastK: p.thermalContrastK },
        derived: {
          massKg: p.massKg,
          gravityMs2: p.gravityMs2,
          surfaceAreaM2: p.surfaceAreaM2,
          escapeVelocityMs: p.escapeVelocityMs,
          atmospherePresent: p.atmosphere,
          nearSurfaceAirDensityKgM3: p.airDensity,
          pressureBar: p.pressureBar,
        },
      });
    },
  });
  const api = Object.freeze({
    ...U,
    version: '3.2.35-dev.1',
    fields,
    materials,
    domains,
    types,
    sources,
    ScientificPlanetModel,
    ScientificPlanetGenerator,
    generateProfile,
    profile,
    createPlanet,
  });
  root.PlanetSim3Core = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
