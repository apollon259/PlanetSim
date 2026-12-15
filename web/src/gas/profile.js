/* GasPlanetSim v1: static, metrically scaled upper-atmosphere model.
 * 1 bar is the radius reference. The deep interior is a separate conceptual
 * model; the exponential pressure law is not extended to the core. */
(function (root) {
  'use strict';
  const R = 8.314462618,
    GRAV = 6.6743e-11,
    EARTH_MASS = 5.9722e24;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    PHYS = GasPhysics3Factory();
  const sources = Object.freeze({
    jupiter: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/jupiterfact.html',
    saturn: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/saturnfact.html',
    uranus: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/uranusfact.html',
    neptune: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/neptunefact.html',
    interiors: 'https://science.nasa.gov/jupiter/jupiter-facts/',
    neptunian: 'https://science.nasa.gov/exoplanets/neptune-like/',
  });
  const families = Object.freeze({
    jupiter: {
      name: 'Jupiter-ähnlicher Gasriese',
      kind: 'gasGiant',
      description: 'Wasserstoff und Helium · ausgeprägte Ammoniak-Wolkenbänder',
      source: 'jupiter',
      palette: [
        [0.571125, 0.473531, 0.3564],
        [0.287441, 0.174647, 0.111932],
        [0.783538, 0.715694, 0.584078],
        [0.57758, 0.552011, 0.48515],
        [0.887923, 0.854993, 0.768151],
        [0.55834, 0.3564, 0.155926],
        [0.47932, 0.184475, 0.097587],
        [0.198069, 0.291771, 0.346704],
      ],
      colourNote: 'Cremeweiße Höhenwolken, Ocker und Braun; örtlich Rostrot und Blaugrau.',
      colourSource: 'https://ntrs.nasa.gov/citations/19820028849',
      values: {
        jetSpeedMs: 170,
        radiusM: 71492000,
        massKg: 1.89813e27,
        temperature1BarK: 165,
        molarMassKgMol: 0.00222,
        rotationHours: 9.93,
        methaneFraction: 0.003,
        cloudOpacity: 1.25,
        haze: 0.38,
        bandCount: 14,
        storminess: 0.8,
        coreKind: 'diffuse',
        coreRadiusFraction: 0.23,
      },
    },
    saturn: {
      name: 'Saturn-ähnlicher Gasriese',
      kind: 'gasGiant',
      description: 'Wasserstoff und Helium · helle, gedämpfte Bänder',
      source: 'saturn',
      palette: [
        [0.679542, 0.564712, 0.332452],
        [0.456411, 0.351533, 0.198069],
        [0.814847, 0.723055, 0.491021],
        [0.693872, 0.651406, 0.502886],
        [0.887923, 0.854993, 0.715694],
        [0.597202, 0.496933, 0.238398],
        [0.381326, 0.318547, 0.201556],
        [0.318547, 0.445201, 0.502886],
      ],
      colourNote:
        'Gedämpftes Elfenbein und Gold, weiße Wolken und örtliches Blaugrau; saisonal veränderlich.',
      colourSource: 'https://apod.nasa.gov/apod/ap170829.html',
      values: {
        jetSpeedMs: 450,
        radiusM: 60268000,
        massKg: 5.6832e26,
        temperature1BarK: 134,
        molarMassKgMol: 0.00207,
        rotationHours: 10.656,
        methaneFraction: 0.0045,
        cloudOpacity: 1.02,
        haze: 0.48,
        bandCount: 11,
        storminess: 0.42,
        coreKind: 'compact',
        coreRadiusFraction: 0.2,
      },
    },
    uranus: {
      name: 'Uranus-ähnlicher Eisriese',
      kind: 'iceGiant',
      description: 'Wasserstoff, Helium und Methan · ausgedehnter Dunst',
      source: 'uranus',
      palette: [
        [0.381326, 0.597202, 0.630757],
        [0.300544, 0.520996, 0.571125],
        [0.467784, 0.665387, 0.672443],
        [0.508881, 0.693872, 0.693872],
        [0.715694, 0.814847, 0.775822],
        [0.434154, 0.62396, 0.590619],
        [0.212231, 0.386429, 0.450786],
        [0.274677, 0.47932, 0.571125],
      ],
      colourNote: 'Blasses Grünblau mit geringen Kontrasten und helleren Dunstregionen.',
      colourSource:
        'https://www.ox.ac.uk/news/2024-01-05-new-images-reveal-what-neptune-and-uranus-really-look-0',
      values: {
        jetSpeedMs: 250,
        radiusM: 25559000,
        massKg: 8.6811e25,
        temperature1BarK: 76,
        molarMassKgMol: 0.00264,
        rotationHours: 17.24,
        methaneFraction: 0.023,
        cloudOpacity: 0.72,
        haze: 0.72,
        bandCount: 5,
        storminess: 0.22,
        coreKind: 'compact',
        coreRadiusFraction: 0.3,
      },
    },
    neptune: {
      name: 'Neptun-ähnlicher Eisriese',
      kind: 'iceGiant',
      description: 'Methanreiche Hülle · helle Wolken und dunkle Wirbel',
      source: 'neptune',
      palette: [
        [0.327778, 0.545724, 0.62396],
        [0.234551, 0.417885, 0.520996],
        [0.434154, 0.630757, 0.693872],
        [0.42869, 0.62396, 0.679542],
        [0.768151, 0.822786, 0.806952],
        [0.3564, 0.552011, 0.584078],
        [0.122139, 0.242281, 0.341914],
        [0.226966, 0.423268, 0.514918],
      ],
      colourNote: 'Ähnlich grünblau wie Uranus, etwas blauer; helle Wolken und dunkle Wirbel.',
      colourSource:
        'https://www.ox.ac.uk/news/2024-01-05-new-images-reveal-what-neptune-and-uranus-really-look-0',
      values: {
        jetSpeedMs: 400,
        radiusM: 24764000,
        massKg: 1.02409e26,
        temperature1BarK: 72,
        molarMassKgMol: 0.00261,
        rotationHours: 16.11,
        methaneFraction: 0.015,
        cloudOpacity: 0.95,
        haze: 0.36,
        bandCount: 7,
        storminess: 0.7,
        coreKind: 'compact',
        coreRadiusFraction: 0.32,
      },
    },
    warmNeptune: {
      name: 'Warmer Exo-Neptun',
      kind: 'iceGiant',
      description: 'Modellfamilie für warme neptunähnliche Exoplaneten',
      source: 'neptunian',
      palette: [
        [0.456411, 0.47932, 0.412543],
        [0.234551, 0.270498, 0.283149],
        [0.672443, 0.665387, 0.533276],
        [0.527115, 0.552011, 0.491021],
        [0.783538, 0.775822, 0.665387],
        [0.514918, 0.450786, 0.274677],
        [0.274677, 0.219526, 0.177888],
        [0.226966, 0.337164, 0.381326],
      ],
      colourNote:
        'Illustrative Modellpalette. Für diese allgemeine Exoplanetenfamilie ist keine feste sichtbare Farbe bekannt.',
      colourSource:
        'https://www.nasa.gov/universe/nasas-james-webb-space-telescope-primed-to-lift-the-haze-surrounding-sub-neptunes/',
      values: {
        jetSpeedMs: 300,
        radiusM: 29000000,
        massKg: 1.6e26,
        temperature1BarK: 420,
        molarMassKgMol: 0.0025,
        rotationHours: 20,
        methaneFraction: 0.001,
        cloudOpacity: 0.86,
        haze: 0.56,
        bandCount: 7,
        storminess: 0.55,
        coreKind: 'compact',
        coreRadiusFraction: 0.3,
      },
    },
    hotJupiter: {
      name: 'Heißer Exo-Jupiter',
      kind: 'gasGiant',
      description: 'Aufgeheizte und aufgeblähte Wasserstoffhülle · Modellfamilie',
      source: 'jupiter',
      palette: [
        [0.386429, 0.332452, 0.296138],
        [0.184475, 0.158961, 0.162029],
        [0.584078, 0.545724, 0.473531],
        [0.434154, 0.473531, 0.508881],
        [0.708376, 0.730461, 0.715694],
        [0.450786, 0.327778, 0.226966],
        [0.254152, 0.187821, 0.215861],
        [0.219526, 0.337164, 0.417885],
      ],
      colourNote:
        'Illustrative Modellpalette. Heiße Jupiter haben keine einheitliche Farbe; HD 189733 b erscheint beispielsweise blau.',
      colourSource: 'https://science.nasa.gov/missions/hubble/nasa-hubble-finds-a-true-blue-planet/',
      values: {
        jetSpeedMs: 2500,
        radiusM: 105000000,
        massKg: 1.5e27,
        temperature1BarK: 1450,
        molarMassKgMol: 0.0023,
        rotationHours: 35,
        methaneFraction: 0,
        cloudOpacity: 0.35,
        haze: 0.68,
        bandCount: 8,
        storminess: 0.7,
        coreKind: 'diffuse',
        coreRadiusFraction: 0.2,
      },
    },
  });
  const field = (key, label, group, unit, min, max, factor = 1) => ({
    key,
    label,
    group,
    unit,
    min,
    max,
    factor,
  });
  const fields = Object.freeze([
    field('seed', 'Seed', 'Identität', 'Ganzzahl', 0, 2147483647),
    field('radiusM', 'Radius bei 1 bar', 'Körper', 'km', 1.2e7, 1.5e8, 1000),
    field('massKg', 'Masse', 'Körper', 'Erdmassen', 2 * EARTH_MASS, 4000 * EARTH_MASS, EARTH_MASS),
    field('temperature1BarK', 'Temperatur bei 1 bar', 'Atmosphäre', 'K', 50, 2500),
    field('molarMassKgMol', 'Mittlere molare Gasmasse', 'Atmosphäre', 'g/mol', 0.0018, 0.006, 0.001),
    field('rotationHours', 'Rotationsdauer', 'Dynamik', 'h', 5, 250),
    field('methaneFraction', 'Methananteil', 'Atmosphäre', 'Anteil', 0, 0.05),
    field('cloudOpacity', 'Wolkenoptik', 'Darstellung', 'relativ', 0.1, 2.5),
    field('haze', 'Dunst', 'Darstellung', 'relativ', 0, 1),
    field('jetSpeedMs', 'Maximale Jetgeschwindigkeit', 'Dynamik', 'm/s', 20, 5000),
    field('storminess', 'Wirbelstärke', 'Dynamik', 'relativ', 0, 1),
    {
      key: 'coreKind',
      label: 'Innerer Kernbereich',
      group: 'Inneres',
      options: { compact: 'Kompakt · idealisiert', diffuse: 'Diffus · ohne scharfe Grenze' },
    },
    field('coreRadiusFraction', 'Kernbereich / 1-bar-Radius', 'Inneres', 'Anteil', 0.05, 0.45),
  ]);
  function profile(input = {}) {
    const type = input.type || 'jupiter',
      family = families[type];
    if (!family) throw Error('Unbekannte Gasplanetenfamilie');
    const p = { ...family.values, ...input, type, modelVersion: 1 };
    if (p.seed === undefined) p.seed = 240923;
    for (const f of fields) {
      const v = p[f.key];
      if (f.options) {
        if (!Object.hasOwn(f.options, v)) throw Error(f.label + ': unbekannter Wert');
      } else if (!Number.isFinite(v) || v < f.min || v > f.max || (f.key === 'seed' && !Number.isInteger(v)))
        throw Error(f.label + ': außerhalb des unterstützten Modellbereichs');
    }
    if (p.methaneFraction > 0.01 && p.temperature1BarK > 450)
      throw Error('Hoher Methananteil bei dieser Temperatur wird nicht unterstützt');
    const meanDensity = p.massKg / ((4 * Math.PI * p.radiusM ** 3) / 3),
      gravityMs2 = (GRAV * p.massKg) / p.radiusM ** 2;
    if (meanDensity < 70 || meanDensity > 6500 || gravityMs2 < 2 || gravityMs2 > 180)
      throw Error('Masse und Radius ergeben keinen unterstützten Gasplaneten');
    const scaleHeightM = (R * p.temperature1BarK) / (p.molarMassKgMol * gravityMs2);
    if (scaleHeightM < 1000 || scaleHeightM > 1.5e6)
      throw Error('Atmosphärische Skalenhöhe außerhalb des Modells');
    // GasPlanetSim 3: temperature profile, cloud layers and jets follow from the physics; the band count is a result
    const atm = PHYS.setup({ ...p, kind: family.kind });
    return Object.freeze({
      ...p,
      kind: family.kind,
      meanDensityKgM3: meanDensity,
      gravityMs2,
      scaleHeightM,
      minAltitudeM: -8 * scaleHeightM,
      maxAltitudeM: 30 * p.radiusM,
      palette: family.palette.map((c) => [...c]),
      bandCount: Math.max(2, 2 * atm.jets.count),
      jetCount: atm.jets.count,
      metallicity: atm.Z,
      cloudLayers: atm.visible.map((c) => ({ id: c.id, name: c.name, baseBar: c.baseBar, baseM: c.baseM })),
    });
  }
  function makeNoise(seed) {
    const k = (seed % 1000003) * 0.000017;
    return (lat, lon, h) => {
      const a = Math.sin(lon * 9.17 + lat * 11.63 + h * 0.000038 + k * 17),
        b = Math.sin(lon * 23.71 - lat * 7.91 + h * 0.00013 + k * 31),
        c = Math.sin(lon * 55.23 + lat * 42.17 - h * 0.00047 + k * 13);
      return a * 0.5 + b * 0.32 + c * 0.18;
    };
  }
  function createPlanet(input) {
    const p = profile(input),
      noise = makeNoise(p.seed),
      family = families[p.type];
    const atm = PHYS.setup(p);
    function sample({ latitudeRad, longitudeRad, altitudeM }) {
      if (
        ![latitudeRad, longitudeRad, altitudeM].every(Number.isFinite) ||
        latitudeRad < -Math.PI / 2 ||
        latitudeRad > Math.PI / 2
      )
        throw Error('Atmosphärenabfrage benötigt gültige Koordinaten');
      const pressureBar = atm.pAt(altitudeM),
        temperatureK = atm.T(pressureBar),
        H = atm.H(altitudeM);
      const densityKgM3 = (pressureBar * 1e5 * p.molarMassKgMol) / (R * temperatureK);
      // static equilibrium column (the live 3-D weather runs in the view); upwelling zones are cloudier
      const zone = atm.upAt(latitudeRad);
      let cloudDensity = 0,
        layerCloud = null;
      for (const cl of atm.visible) {
        if (altitudeM < cl.baseM) continue;
        const d =
          Math.exp((-cl.fsed * (altitudeM - cl.baseM)) / H) * clamp(0.6 + 0.5 * zone, 0.1, 1.2) * cl.opt;
        if (d > cloudDensity) {
          cloudDensity = d;
          layerCloud = cl;
        }
      }
      cloudDensity = clamp(cloudDensity * p.cloudOpacity, 0, 2.5);
      const hazeDensity = clamp(p.haze * Math.exp(-Math.max(0, altitudeM) / (H * 3)), 0, 1);
      const visibilityM = clamp((H * 3) / (0.12 + cloudDensity * 3 + hazeDensity), 80, 3e6);
      const windMs = atm.windAt(latitudeRad, altitudeM);
      const layer =
        pressureBar > atm.shell.pBot
          ? 'Tiefe Atmosphäre unter den Wolken'
          : layerCloud && cloudDensity > 0.05
            ? 'Wolkenschicht: ' + layerCloud.name
            : altitudeM > atm.shell.tropopauseM
              ? 'Stratosphäre / obere Dunstschicht'
              : 'Klare Troposphäre';
      return {
        latitudeRad,
        longitudeRad,
        altitudeM,
        pressureBar,
        temperatureK,
        densityKgM3,
        cloudDensity,
        hazeDensity,
        visibilityM,
        windMs,
        layer,
        cloudLayer: layerCloud ? layerCloud.id : null,
        pressureApproximate: pressureBar > atm.shell.pBot * 1.5 || pressureBar < 0.001,
      };
    }
    function createAnchor({ latitudeRad, longitudeRad, pressureBar = 1 }) {
      if (!Number.isFinite(pressureBar) || pressureBar < 0.01 || pressureBar > 30)
        throw Error('Stationsbezug unterstützt 0,01–30 bar');
      const altitudeM = atm.zAt(pressureBar),
        cl = Math.cos(latitudeRad),
        radius = p.radiusM + altitudeM;
      const bodyFixedM = [
        radius * cl * Math.cos(longitudeRad),
        radius * Math.sin(latitudeRad),
        radius * cl * Math.sin(longitudeRad),
      ];
      return {
        bodyFixedM,
        latitudeRad,
        longitudeRad,
        altitudeM,
        pressureBar,
        reference: '1 bar',
        environment: sample({ latitudeRad, longitudeRad, altitudeM }),
      };
    }
    return Object.freeze({
      profile: p,
      family,
      atmosphere: atm,
      sample,
      createAnchor,
      interior: Object.freeze({
        kind: p.coreKind,
        characteristicRadiusM: p.coreRadiusFraction * p.radiusM,
        accessible: false,
        description:
          p.coreKind === 'diffuse'
            ? 'Diffuse schwere innere Region; keine scharfe Oberfläche.'
            : 'Idealisiert kompakter dichter Kern unter tiefer Fluidhülle.',
      }),
    });
  }
  function generateProfile(seed, type = 'random') {
    if (type === 'random') {
      const ids = Object.keys(families);
      type = ids[Math.abs(seed) % ids.length];
    }
    if (!families[type]) throw Error('Unbekannte Gasplanetenfamilie');
    const base = families[type].values;
    // Preserve the reference catalogue seed, including Solar System scale.
    // Other seeds vary coupled physical quantities within a modest family
    // envelope; no independent extreme sliders are sampled here.
    if (seed === 240923) return profile({ ...base, type, seed });
    let state = (seed ^ 0x9e3779b9) >>> 0;
    const random = () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
    const factor = (span) => 1 + (random() * 2 - 1) * span;
    return profile({
      ...base,
      type,
      seed,
      radiusM: Math.round(base.radiusM * factor(0.09)),
      massKg: base.massKg * factor(0.22),
      temperature1BarK: Math.round(base.temperature1BarK * factor(0.12)),
      rotationHours: Number((base.rotationHours * factor(0.18)).toFixed(2)),
      cloudOpacity: Number(clamp(base.cloudOpacity * factor(0.22), 0.1, 2.5).toFixed(2)),
      haze: Number(clamp(base.haze * factor(0.24), 0, 1).toFixed(2)),
      storminess: Number(clamp(base.storminess * factor(0.25), 0, 1).toFixed(2)),
      jetSpeedMs: Math.round(base.jetSpeedMs * factor(0.2)),
    });
  }
  const api = Object.freeze({
    version: '3.0.0',
    sources,
    families,
    fields,
    profile,
    createPlanet,
    generateProfile,
    EARTH_MASS,
    physics: PHYS,
  });
  root.GasPlanetSim1Core = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
