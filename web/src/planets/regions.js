/* PlanetRegionField R2-BU1 — bottom-up planetary geography.
 * Chain: P0 planet limits → L0 geological macro-regions (partition of the sphere)
 *        → L1 provinces (explicit landform structures inside their parent region)
 *        → L2 landscape zones (read from the parent structure: core → flank → foothills → foreland)
 *        → mineral biomes (substrate + climate + hydrology; no flora without a biosphere model).
 * Pure and deterministic: identical in the viewer thread and the appearance worker.
 * Relief limits are physical: crustal strength / (density · gravity), Pike crater scaling,
 * shield-volcano flank slopes, gravity-scaled rift geometry. */
(function (root) {
  'use strict';
  const PI = Math.PI,
    clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v),
    mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => {
    const m = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / m, a[1] / m, a[2] / m];
  };
  const ang = (a, b) => Math.acos(clamp(dot(a, b), -1, 1));
  function hash32() {
    let h = 2166136261 >>> 0;
    for (let k = 0; k < arguments.length; k++) {
      const s = String(arguments[k]);
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      h ^= h >>> 13;
      h = Math.imul(h, 2246822507);
    }
    return h >>> 0;
  }
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function ihash(x, y, z, s) {
    let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ s) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return h >>> 0;
  }
  const lat = (x, y, z, s) => (ihash(x, y, z, s) / 4294967295) * 2 - 1,
    fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function noise(x, y, z, s) {
    const ix = Math.floor(x),
      iy = Math.floor(y),
      iz = Math.floor(z),
      u = fade(x - ix),
      v = fade(y - iy),
      w = fade(z - iz);
    const a = mix(
        mix(lat(ix, iy, iz, s), lat(ix + 1, iy, iz, s), u),
        mix(lat(ix, iy + 1, iz, s), lat(ix + 1, iy + 1, iz, s), u),
        v,
      ),
      b = mix(
        mix(lat(ix, iy, iz + 1, s), lat(ix + 1, iy, iz + 1, s), u),
        mix(lat(ix, iy + 1, iz + 1, s), lat(ix + 1, iy + 1, iz + 1, s), u),
        v,
      );
    return mix(a, b, w);
  }
  // 3-D gradient noise in [-1,1] (L3 landforms): ridges built from it follow no lattice axis
  const GX = [1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0],
    GY = [1, 1, -1, -1, 0, 0, 0, 0, 1, -1, 1, -1],
    GZ = [0, 0, 0, 0, 1, 1, -1, -1, 1, 1, -1, -1];
  function gnoise(x, y, z, s) {
    const ix = Math.floor(x),
      iy = Math.floor(y),
      iz = Math.floor(z),
      fx = x - ix,
      fy = y - iy,
      fz = z - iz,
      u = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
      v = fy * fy * fy * (fy * (fy * 6 - 15) + 10),
      w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    let h = ihash(ix, iy, iz, s) % 12;
    const n000 = GX[h] * fx + GY[h] * fy + GZ[h] * fz;
    h = ihash(ix + 1, iy, iz, s) % 12;
    const n100 = GX[h] * (fx - 1) + GY[h] * fy + GZ[h] * fz;
    h = ihash(ix, iy + 1, iz, s) % 12;
    const n010 = GX[h] * fx + GY[h] * (fy - 1) + GZ[h] * fz;
    h = ihash(ix + 1, iy + 1, iz, s) % 12;
    const n110 = GX[h] * (fx - 1) + GY[h] * (fy - 1) + GZ[h] * fz;
    h = ihash(ix, iy, iz + 1, s) % 12;
    const n001 = GX[h] * fx + GY[h] * fy + GZ[h] * (fz - 1);
    h = ihash(ix + 1, iy, iz + 1, s) % 12;
    const n101 = GX[h] * (fx - 1) + GY[h] * fy + GZ[h] * (fz - 1);
    h = ihash(ix, iy + 1, iz + 1, s) % 12;
    const n011 = GX[h] * fx + GY[h] * (fy - 1) + GZ[h] * (fz - 1);
    h = ihash(ix + 1, iy + 1, iz + 1, s) % 12;
    const n111 = GX[h] * (fx - 1) + GY[h] * (fy - 1) + GZ[h] * (fz - 1);
    const a = n000 + (n100 - n000) * u,
      b = n010 + (n110 - n010) * u,
      c = n001 + (n101 - n001) * u,
      e = n011 + (n111 - n011) * u,
      ab = a + (b - a) * v,
      ce = c + (e - c) * v;
    return (ab + (ce - ab) * w) * 1.15;
  }
  // gradient fbm in [-1,1] with a precomputed warp (wx,wy,wz in metres/R units): f cycles per radius
  function gfbmW(d, f, oct, s, wx, wy, wz, gain = 0.5) {
    let a = 1,
      t = 0,
      n = 0,
      F = f;
    for (let i = 0; i < oct; i++) {
      t += a * gnoise((d[0] + wx) * F, (d[1] + wy) * F, (d[2] + wz) * F, s + i * 97);
      n += a;
      a *= gain;
      F *= 2.03;
    }
    return t / n;
  }
  // f is cycles per planet radius (wavelength λ = R/f metres).
  function fbm(d, f, oct, s, g = 0.5) {
    let a = 1,
      t = 0,
      n = 0;
    for (let i = 0; i < oct; i++) {
      t += a * noise(d[0] * f + 31.7 * i, d[1] * f - 17.3 * i, d[2] * f + 5.1 * i, s + i * 1013);
      n += a;
      a *= g;
      f *= 2.03;
    }
    return t / n;
  }
  function ridged(d, f, oct, s) {
    let a = 1,
      t = 0,
      n = 0,
      w = 1;
    for (let i = 0; i < oct; i++) {
      let v = 1 - Math.abs(noise(d[0] * f + 11.3 * i, d[1] * f + 7.9 * i, d[2] * f - 3.7 * i, s + i * 733));
      v *= v;
      v *= w;
      w = clamp(v * 1.7);
      t += a * v;
      n += a;
      a *= 0.5;
      f *= 2.07;
    }
    return t / n;
  }
  const FAMILY = (x) => {
    const f = String(x?.family || x?.archetypeId || '').toLowerCase();
    for (const k of ['orogen', 'extens', 'impact', 'volcan', 'sediment', 'cryo', 'volatile', 'stable'])
      if (f.includes(k))
        return {
          orogen: 'orogenic',
          extens: 'extensional',
          impact: 'impact',
          volcan: 'volcanic',
          sediment: 'sedimentary',
          cryo: 'cryogeologic',
          volatile: 'volatile',
          stable: 'stable',
        }[k];
    if (f.includes('ice')) return 'cryogeologic';
    return 'stable';
  };
  // Isostatic base level (fraction of the crustal contrast) and background landscape per macro-region family.
  const L0LIB = {
    stable: {
      base: 0.16,
      und: 0.05,
      crater: 0.75,
      bg: 'craton-plain',
      bgName: 'Kratonische Tafel',
      rug: 0.25,
    },
    orogenic: {
      base: 0.22,
      und: 0.07,
      crater: 0.35,
      bg: 'piedmont-plain',
      bgName: 'Vorlandebene',
      rug: 0.45,
    },
    extensional: {
      base: -0.1,
      und: 0.06,
      crater: 0.4,
      bg: 'fault-block-plain',
      bgName: 'Bruchschollenebene',
      rug: 0.45,
    },
    volcanic: { base: 0.05, und: 0.04, crater: 0.12, bg: 'lava-plain', bgName: 'Lavaebene', rug: 0.3 },
    impact: { base: 0.02, und: 0.06, crater: 1, bg: 'cratered-highland', bgName: 'Kraterhochland', rug: 0.4 },
    sedimentary: {
      base: -0.26,
      und: 0.025,
      crater: 0.15,
      bg: 'depositional-plain',
      bgName: 'Ablagerungsebene',
      rug: 0.12,
    },
    cryogeologic: { base: 0, und: 0.04, crater: 0.3, bg: 'ridged-ice-plain', bgName: 'Eisebene', rug: 0.3 },
    volatile: {
      base: -0.18,
      und: 0.02,
      crater: 0.1,
      bg: 'volatile-plain',
      bgName: 'Volatilebene',
      rug: 0.12,
    },
  };
  // L2 zone vocabulary (ids match GeologicalArchetypeLibrary where it exists).
  const ZN = {
    'high-mountain-core': ['Hochgebirgskern', 1, 'mountain'],
    'mid-mountain-belt': ['Mittelgebirgsgürtel', 0.8, 'mountain'],
    foothills: ['Vorgebirgszone', 0.5, 'slope'],
    'intermontane-valley': ['Intermontanes Tal', 0.35, 'valley'],
    'foreland-basin': ['Vorlandbecken', 0.15, 'plain'],
    'erosional-upland': ['Erosionshochland', 0.45, 'upland'],
    'denudational-lowland': ['Denudationsniederung', 0.2, 'plain'],
    'rift-axis': ['Riftachse', 0.6, 'rift'],
    'graben-floor': ['Grabenboden', 0.3, 'valley'],
    'faulted-shoulder': ['Verwerfungsbegrenzte Riftschulter', 0.75, 'scarp'],
    'faulted-rift-terrain': ['Verwerfungsgeprägtes Riftterrain', 0.6, 'fault'],
    'volcanic-edifice': ['Vulkanbau', 0.6, 'volcanic'],
    'volcanic-flank': ['Vulkanflanke', 0.4, 'volcanic'],
    'volcanic-upland': ['Vulkanisches Hochland', 0.45, 'volcanic'],
    'lava-plain': ['Lavadecke / Lavaebene', 0.15, 'lava'],
    caldera: ['Caldera', 0.5, 'volcanic'],
    'central-uplift': ['Zentraler Aufbruch', 0.8, 'impact'],
    'crater-floor': ['Becken- / Kraterboden', 0.2, 'impact'],
    'rim-zone': ['Beckenrandzone', 0.8, 'impact'],
    'ejecta-blanket': ['Auswurfdecke', 0.45, 'impact'],
    'mare-fill': ['Lavagefülltes Becken', 0.1, 'lava'],
    'basin-floor': ['Sedimentbeckenboden', 0.08, 'plain'],
    'depositional-plain': ['Ablagerungsebene', 0.1, 'plain'],
    'sediment-margin': ['Sedimentbeckenrand', 0.3, 'slope'],
    'ice-ridge-zone': ['Eisrückenzone', 0.55, 'ice'],
    'ice-trough-zone': ['Eisgrabenzone', 0.45, 'ice'],
    'chaos-ice-terrain': ['Stark gestörtes Eisterrain', 0.75, 'ice'],
    'fractured-ice-terrain': ['Aufgebrochene Eiskruste', 0.5, 'ice'],
    'craton-plain': ['Kratonische Tafel', 0.2, 'plain'],
    'piedmont-plain': ['Vorlandebene', 0.25, 'plain'],
    'fault-block-plain': ['Bruchschollenebene', 0.4, 'fault'],
    'cratered-highland': ['Kraterhochland', 0.4, 'impact'],
    'ridged-ice-plain': ['Eisebene', 0.3, 'ice'],
    'volatile-plain': ['Volatilebene', 0.1, 'plain'],
    'abyssal-plain': ['Tiefseeebene', 0.08, 'seafloor'],
    'mid-ocean-ridge': ['Mittelozeanischer Rücken', 0.55, 'seafloor'],
    'ocean-trench': ['Tiefseerinne', 0.4, 'seafloor'],
    'continental-shelf': ['Kontinentalschelf', 0.05, 'shelf'],
    'continental-slope': ['Kontinentalhang', 0.3, 'slope'],
    'ice-sheet': ['Eisschild', 0.08, 'icesheet'],
    'dune-field': ['Dünenfeld', 0.15, 'dune'],
    'lowland-hemisphere': ['Tiefland-Hemisphäre', 0.12, 'plain'],
    'plateau-surface': ['Plateauoberfläche', 0.3, 'plateau'],
    'canyon-wall': ['Canyonwand', 0.9, 'cliff'],
    'canyon-floor': ['Canyonboden', 0.25, 'valley'],
    escarpment: ['Schichtstufe', 0.8, 'cliff'],
    'mesa-butte': ['Tafel- / Zeugenberg', 0.7, 'cliff'],
    glacier: ['Gletscher', 0.2, 'icesheet'],
    snowfield: ['Firnfeld', 0.15, 'icesheet'],
    'cinder-cone-field': ['Schlackenkegelfeld', 0.5, 'volcanic'],
    inselberg: ['Inselberg', 0.6, 'upland'],
    'alluvial-plain': ['Schwemmlandebene', 0.06, 'plain'],
    'chasma-floor': ['Grabenbruch-Boden', 0.3, 'valley'],
    'chasma-wall': ['Grabenbruch-Wand', 0.9, 'cliff'],
    'polar-layered-deposit': ['Polare Schichtablagerung', 0.2, 'icesheet'],
  };
  const zoneName = (id) => ZN[id]?.[0] || id,
    zoneRug = (id) => ZN[id]?.[1] ?? 0.3,
    zoneKind = (id) => ZN[id]?.[2] || 'plain';

  function build(auth) {
    if (!auth || !Array.isArray(auth.domains) || !auth.domains.length)
      throw Error('PlanetRegionField: L0-Großregionen fehlen');
    const R = Math.max(1e4, +auth.radiusM || 6371000),
      g = Math.max(0.05, +auth.gravityMs2 || 9.81),
      ice = auth.material === 'waterIce',
      seed = hash32(auth.seed | 0, 'R2-BU1');
    const P = auth.potential || {},
      pot = (k, f = 0) => clamp(Number(P[k] ?? f)),
      tect = pot('tectonics', 0.2),
      comp = pot('compression', tect),
      ext = pot('extension', tect),
      volc = pot('volcanism'),
      impactPres = pot('impactPreservation', 0.5),
      cryo = pot('cryovolcanism'),
      sedProd = pot('sedimentProduction', 0.2);
    const pressure = Math.max(0, +auth.pressurePa || 0),
      Tm = +auth.meanTemperatureK || 250,
      heat = clamp((+auth.heatFluxWm2 || 0) / 0.25),
      age = Math.max(1, +auth.ageMa || 4500);
    const liquid = String(auth.liquid || 'none'),
      gel = Math.max(0, +auth.gelM || 0),
      liquidSurface = liquid !== 'none' && gel > 0;
    // ---- P0: what the planet allows -------------------------------------------------------
    const mafic = clamp(+auth.mafic || 0.3),
      rhoC = ice ? 930 : 2700 + 400 * mafic,
      sigma = ice ? 4e6 : 2.6e8,
      Te = Math.max(2000, +auth.shellThicknessM || 40000);
    const strengthLimitM = sigma / (rhoC * g),
      teFactor = clamp(Math.pow(Te / 40000, 0.3), 0.45, 1.15),
      relax = ice ? clamp(heat * 0.6) : clamp(heat * 0.15);
    const Hmax = Math.max(150, Math.min(strengthLimitM * teFactor * (1 - 0.45 * relax), 0.06 * R, 30000));
    const atmN = clamp(Math.log10(pressure + 1) / 5),
      fluvial =
        liquidSurface && liquid === 'water' ? atmN * clamp((Tm - 245) / 40) : liquidSurface ? atmN * 0.7 : 0,
      glacial = clamp((ice ? 0.6 : 0) + (+auth.iceFraction || 0)) * clamp((275 - Tm) / 60) * atmN,
      aeolian = atmN * (liquidSurface ? 0.4 : 1);
    const sharp = clamp(0.22 + 0.78 * Math.max(fluvial, glacial * 0.9)),
      craterMinM = pressure > 100 ? 25 * Math.pow(pressure / 100, 0.45) : 0;
    const crustContrast = Hmax * 0.38 * (0.3 + 0.7 * Math.max(tect, volc * 0.6)),
      dsc = ice ? Math.min(15000, 3000 * (1.3 / g)) : Math.min(30000, 3000 * (9.81 / g)),
      seaHint = liquidSurface;
    const limits = {
      strengthLimitM,
      teFactor,
      Hmax,
      depthMax: Hmax * 1.15,
      crustContrastM: crustContrast,
      craterSimpleComplexM: dsc,
      craterMinDiameterM: craterMinM,
      erosionSharpness: sharp,
      fluvial,
      glacial,
      aeolian,
      crustDensityKgM3: rhoC,
      crustStrengthPa: sigma,
    };
    const molarAtm = +auth.molarMassKgMol || 0.029,
      lapse = pressure > 100 ? ((g * molarAtm) / (3.5 * 8.314)) * (liquid === 'water' ? 0.66 : 1) : 0;
    const regime = auth.regime || (tect > 0.5 ? 'plate' : 'stagnant'),
      plate = regime === 'plate',
      contrastK = Math.max(0, +auth.contrastK || 40),
      surfaceIceM = Math.max(0, +auth.surfaceIceM || 0);
    // ---- P0 gate: the planet decides which macro-regions and structures may exist ----------------
    const repairs = [],
      iceInv = clamp(+auth.iceFraction || 0),
      transport = pressure >= 100 || liquidSurface;
    function allowFamily(fam, id) {
      let to = fam,
        why = null;
      if ((regime === 'episodic' || (Tm > 600 && !liquidSurface)) && fam === 'impact') {
        to = volc > 0.03 || heat > 0.2 ? 'volcanic' : 'stable';
        why = 'episodische globale Erneuerung: alte Impaktkruste überdeckt';
      } else if ((fam === 'sedimentary' || fam === 'volatile') && Tm > 500 && !liquidSurface) {
        to = volc > 0.03 || regime === 'episodic' ? 'volcanic' : 'stable';
        why = 'heiße, trockene Oberfläche (' + Math.round(Tm) + ' K): keine Sedimentbecken';
      } else if ((fam === 'sedimentary' || fam === 'volatile') && !transport) {
        to = ice ? 'cryogeologic' : 'impact';
        why = 'kein Transportmedium (Druck < 100 Pa, keine Oberflächenflüssigkeit)';
      } else if (fam === 'volcanic' && ice && cryo < 0.08) {
        to = 'cryogeologic';
        why = 'Eiskruste ohne kryovulkanische Aktivität';
      } else if (fam === 'volcanic' && !ice && volc < 0.06 && regime !== 'episodic') {
        to = 'stable';
        why = 'zu geringe thermische Aktivität für Vulkanismus';
      } else if (fam === 'orogenic' && tect < 0.08 && comp < 0.1 && !plate) {
        to = 'stable';
        why = 'keine aktive kompressive Krustendeformation';
      } else if (fam === 'impact' && plate && age > 800) {
        to = 'stable';
        why = 'Plattentektonik recycelt alte Kruste: keine impaktdominierte Großregion';
      } else if (fam === 'extensional' && tect < 0.06 && ext < 0.08) {
        to = 'stable';
        why = 'keine aktive Krustendehnung';
      } else if (fam === 'cryogeologic' && !ice && iceInv < 0.12) {
        to = 'stable';
        why = 'kein ausreichendes Eisinventar';
      } else if (fam === 'cryogeologic' && Tm > 255) {
        to = transport ? 'sedimentary' : 'stable';
        why = 'Oberflächentemperatur ' + Math.round(Tm) + ' K: Wassereis an der Oberfläche nicht stabil';
      } else if (fam === 'impact' && fluvial > 0.45 && age > 500) {
        to = 'stable';
        why = 'starke fluviale Erosion: alte Impaktstrukturen nicht als Großregion erhalten';
      }
      if (why) repairs.push({ level: 'L0', id, from: fam, to, reason: why });
      return to;
    }
    function allowKind(kind, id) {
      let to = kind,
        why = null;
      if (kind === 'sedbasin' && !transport) {
        to = 'basin';
        why = 'Sedimentbecken ohne Transportmedium → Impaktbecken mit Regolithfüllung';
      } else if (kind === 'shield' && ice && cryo < 0.08) {
        to = 'basin';
        why = 'Schildvulkan auf inaktiver Eiskruste unzulässig';
      } else if (
        kind === 'shield' &&
        !ice &&
        volc < 0.06 &&
        regime !== 'episodic' &&
        !(Tm > 500 && !liquidSurface)
      ) {
        to = 'basin';
        why = 'Schildvulkan ohne Mantelschmelze unzulässig';
      } else if (kind === 'basin' && regime === 'episodic') {
        to = 'shield';
        why = 'episodische Erneuerung: Großbecken überdeckt, vulkanische Aufwölbung (Korona-Typ)';
      } else if (kind === 'sedbasin' && Tm > 500 && !liquidSurface) {
        to = 'shield';
        why = 'heiße, trockene Oberfläche: vulkanische Aufwölbung statt Sedimentbecken';
      } else if (kind === 'basin' && plate && age > 800) {
        to = transport ? 'sedbasin' : 'oldbelt';
        why = 'Plattentektonik und Erosion: alte Großbecken nicht erhalten';
      } else if (
        kind === 'belt' &&
        ((comp < 0.1 && tect < 0.08 && !plate) || (regime === 'stagnant' && comp < 0.35))
      ) {
        to = 'oldbelt';
        why = 'Faltengebirge ohne Kompression → altes, abgetragenes Orogen';
      } else if (kind === 'rift' && ext < 0.06 && tect < 0.06) {
        to = 'oldbelt';
        why = 'Rift ohne Dehnung → fossile Bruchzone';
      } else if (kind === 'icefract' && ((!ice && iceInv < 0.12) || Tm > 255)) {
        to = 'rift';
        why = 'Eisbruchzone ohne stabile Eiskruste → Bruchzone im Gestein';
      }
      if (why) repairs.push({ level: 'L1', id, from: kind, to, reason: why });
      return to;
    }
    // ---- L0: macro-region partition -----------------------------------------------------------
    const tau0 = clamp(260e3 / R, 0.035, 0.16);
    const domains = auth.domains.map((x, i) => {
      const fam = allowFamily(FAMILY(x), x.id),
        lib = L0LIB[fam] || L0LIB.stable;
      return {
        id: String(x.id),
        archetypeId: x.archetypeId,
        name: x.name || x.archetypeId || x.id,
        family: fam,
        lib,
        c: norm(x.centerDirection || [1, 0, 0]),
        r: clamp((+x.scale || 0.3) * PI * 0.55, 0.25, 1.5),
        w: clamp(+x.weight || 1, 0.2, 3),
        seed: hash32(seed, x.id, i),
      };
    });
    // ---- plate worlds: continental vs oceanic crust (bimodal hypsometry) -----------------------------
    const contFrac = plate ? 0.24 + 0.2 * ((hash32(seed, 'cont') % 1000) / 1000) : 0;
    if (plate) {
      const order = domains
          .map((x) => ({
            x,
            k:
              (x.family === 'orogenic' ? 0 : x.family === 'stable' ? 1 : 2) +
              (hash32(seed, x.id) % 1000) / 1000,
          }))
          .sort((a, b) => a.k - b.k),
        tot = domains.reduce((a, x) => a + x.r * x.r, 0);
      let acc = 0;
      for (const o of order) {
        o.x.continental = acc / tot < contFrac;
        if (o.x.continental) acc += o.x.r * o.x.r;
      }
    }
    let abyss = plate ? 3600 + 1400 * ((hash32(seed, 'abyss') % 1000) / 1000) : 0;
    const shelfD = 130,
      contBase = Math.min(Hmax * 0.08, 600) + 200;
    if (plate) limits.depthMax = Math.max(limits.depthMax, abyss * 1.6);
    const dich =
      !plate && R > 1.2e6 && hash32(seed, 'dich') % 3 === 0
        ? { axis: norm([Math.sin(seed % 97), Math.cos(seed % 89), Math.sin(seed % 83)]), depth: Hmax * 0.2 }
        : null;
    function contAt(d) {
      const dc = norm([
          d[0] + 0.42 * fbm(d, R / 2600e3, 4, seed + 61) + 0.12 * fbm(d, R / 700e3, 3, seed + 64),
          d[1] + 0.42 * fbm(d, R / 2600e3, 4, seed + 62) + 0.12 * fbm(d, R / 700e3, 3, seed + 65),
          d[2] + 0.42 * fbm(d, R / 2600e3, 4, seed + 63) + 0.12 * fbm(d, R / 700e3, 3, seed + 66),
        ]),
        wc = L0(dc).weights;
      let c = 0;
      for (let i = 0; i < domains.length; i++) if (domains[i].continental) c += wc[i];
      return clamp(c + 0.05 * fbm(d, R / 250e3, 3, seed + 52) + 0.02 * fbm(d, R / 50e3, 2, seed + 54));
    }
    // continental freeboard: ocean-basin depth balances the water inventory so continents stand a few hundred metres above sea level
    if (plate && liquidSurface) {
      let of = 0;
      const N = 600;
      for (let k = 0; k < N; k++) {
        const la = Math.asin(1 - (2 * (k + 0.5)) / N),
          lo = k * 2.399963;
        of +=
          1 -
          smooth(0.3, 0.6, contAt([Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)]));
      }
      of /= N;
      abyss = clamp((gel / Math.max(0.15, of)) * 1.15 + 350, 2500, 7500);
      limits.depthMax = Math.max(limits.depthMax, abyss * 1.6);
      repairs.push({
        level: 'P0',
        id: 'freeboard',
        from: 'ocean',
        to: Math.round(abyss) + ' m',
        reason:
          'Beckentiefe aus Wasserinventar und Ozeanfläche (' +
          Math.round(of * 100) +
          ' %) – Kontinente bleiben über dem Meeresspiegel',
      });
    }
    const provSrc = (auth.provinces || []).slice();
    if (false)
      for (const dm of domains) {
        if (!dm.continental) continue;
        if (provSrc.some((p) => String(p.parentDomainId) === dm.id && /fold-mountain/.test(p.archetypeId)))
          continue;
        const rr = rng(hash32(seed, 'syn', dm.id)),
          tg = norm(cross(dm.c, [rr() - 0.5, rr() - 0.5, rr() - 0.5]));
        provSrc.push({
          id: 'L1-' + dm.id + '-collision',
          archetypeId: 'fold-mountain-province',
          name: 'Kollisionsgebirge',
          family: 'orogenic',
          parentDomainId: dm.id,
          centerDirection: norm([
            dm.c[0] + tg[0] * dm.r * 0.15,
            dm.c[1] + tg[1] * dm.r * 0.15,
            dm.c[2] + tg[2] * dm.r * 0.15,
          ]),
          axisDirection: [rr() - 0.5, rr() - 0.5, rr() - 0.5],
          scale: 0.12 + 0.08 * rr(),
          weight: 1,
        });
      }
    if (transport && age > 300 && !ice)
      for (const dm of domains) {
        if (!(dm.family === 'stable' || dm.family === 'sedimentary')) continue;
        if (plate && !dm.continental) continue;
        const rr = rng(hash32(seed, 'plat', dm.id));
        if (rr() > 0.7) continue;
        const tg = norm(cross(dm.c, [rr() - 0.5, rr() - 0.5, rr() - 0.5]));
        provSrc.push({
          id: 'L1-' + dm.id + '-plateau',
          archetypeId: 'stratified-plateau-province',
          name: 'Schichtstufen-Plateau',
          family: 'sedimentary',
          parentDomainId: dm.id,
          centerDirection: norm([
            dm.c[0] + tg[0] * dm.r * 0.3,
            dm.c[1] + tg[1] * dm.r * 0.3,
            dm.c[2] + tg[2] * dm.r * 0.3,
          ]),
          axisDirection: [rr() - 0.5, rr() - 0.5, rr() - 0.5],
          scale: 0.09 + 0.07 * rr(),
          weight: 1,
        });
      }
    if (!plate && !ice && (volc > 0.08 || regime === 'episodic')) {
      const sh = provSrc.find((p) => /shield-volcano/.test(p.archetypeId));
      if (sh) {
        const rr = rng(hash32(seed, 'chasma')),
          c0 = norm(sh.centerDirection),
          tg = norm(cross(c0, [rr() - 0.5, rr() - 0.5, rr() - 0.5])),
          off = (+sh.scale || 0.15) * PI * 0.75 * 1.1,
          cc = norm([c0[0] + tg[0] * off, c0[1] + tg[1] * off, c0[2] + tg[2] * off]);
        provSrc.push({
          id: 'L1-chasma',
          archetypeId: 'chasma-province',
          name: 'Tektonischer Grabenbruch',
          family: 'extensional',
          parentDomainId: sh.parentDomainId,
          centerDirection: cc,
          axisDirection: tg,
          scale: 0.16 + 0.06 * rr(),
          weight: 1,
        });
      }
    }
    // ---- L1: explicit structures per province ---------------------------------------------------
    const byId = new Map(domains.map((d) => [d.id, d])),
      provinces = [],
      beltRef = new Map();
    for (const [i, x] of provSrc.entries()) {
      const parent = byId.get(String(x.parentDomainId));
      if (!parent) continue;
      const r = rng(hash32(seed, x.id, i)),
        c = norm(x.centerDirection || parent.c),
        aRaw = norm(x.axisDirection || [0, 1, 0]);
      let t = norm([
        aRaw[0] - dot(aRaw, c) * c[0],
        aRaw[1] - dot(aRaw, c) * c[1],
        aRaw[2] - dot(aRaw, c) * c[2],
      ]);
      if (!Number.isFinite(t[0]) || Math.abs(dot(t, c)) > 0.9) t = norm(cross(c, [0.31, 0.94, 0.12]));
      const n = cross(c, t),
        Ra = clamp((+x.scale || 0.15) * PI * 0.75, 0.05, 0.9),
        arch = String(x.archetypeId || ''),
        fam = FAMILY(x),
        q = {
          id: String(x.id),
          archetypeId: arch,
          name: x.name || arch,
          family: fam,
          parentDomainId: parent.id,
          parentArchetypeId: parent.archetypeId,
          c,
          t,
          n,
          Ra,
          seed: hash32(seed, 'prov', x.id),
          bend: (r() - 0.5) * 1.6,
          jit: r(),
        };
      if (plate && !parent.continental && /rift|fold-mountain|ancient-eroded|ice-shell/.test(arch)) {
        repairs.push({
          level: 'L1',
          id: x.id,
          from: arch,
          to: 'mid-ocean-ridge',
          reason: 'Ozeankruste: Dehnung/Deformation über mittelozeanische Rücken und Rinnen abgebildet',
        });
        continue;
      }
      const kind0 = /stratified-plateau/.test(arch)
          ? 'plateau'
          : /chasma/.test(arch)
            ? 'rift'
            : /fold-mountain/.test(arch)
              ? 'belt'
              : /ancient-eroded-orogen/.test(arch)
                ? 'oldbelt'
                : /rift/.test(arch)
                  ? 'rift'
                  : /shield-volcano/.test(arch)
                    ? 'shield'
                    : /impact-basin/.test(arch)
                      ? 'basin'
                      : /sedimentary-basin/.test(arch)
                        ? 'sedbasin'
                        : /ice-shell-fracture/.test(arch)
                          ? 'icefract'
                          : 'generic',
        kind = allowKind(kind0, x.id);
      q.kind = kind;
      q.kind0 = kind0;
      if ((kind === 'belt' || kind === 'oldbelt') && beltRef.has(parent.id)) {
        const f = beltRef.get(parent.id),
          k = f.count++,
          side = (k % 2 ? 1 : -1) * Math.ceil(k / 2),
          off = side * f.Wh * 2.6,
          c2 = norm([f.c[0] + f.n[0] * off, f.c[1] + f.n[1] * off, f.c[2] + f.n[2] * off]),
          tt = norm([
            f.t[0] - dot(f.t, c2) * c2[0],
            f.t[1] - dot(f.t, c2) * c2[1],
            f.t[2] - dot(f.t, c2) * c2[2],
          ]);
        q.c = c2;
        q.t = tt;
        q.n = cross(c2, tt);
      }
      if (kind === 'belt') {
        q.H = Hmax * (0.45 + 0.45 * comp) * (0.82 + 0.3 * r());
        q.Wh = clamp(parent.r * R * (0.16 + 0.1 * r()) * Math.pow(9.81 / g, 0.25), 150e3, 1400e3) / R;
        q.Lh = Math.min(Math.max(Ra * 1.4, parent.r * (0.6 + 0.3 * r())), parent.r * 0.85);
        q.ridgeSpacing = clamp((28e3 * (0.8 + 0.6 * r()) * Math.sqrt(9.81 / g)) / R, q.Wh / 14, q.Wh / 3);
        q.zones = [
          'high-mountain-core',
          'mid-mountain-belt',
          'foothills',
          'intermontane-valley',
          'foreland-basin',
        ];
      } else if (kind === 'oldbelt') {
        q.H = Hmax * (0.1 + 0.12 * r()) * (1 - 0.5 * clamp(age / 9000));
        q.Wh = clamp(parent.r * R * (0.15 + 0.1 * r()) * Math.pow(9.81 / g, 0.25), 200e3, 1400e3) / R;
        q.Lh = Math.max(Ra * 1.3, parent.r * (0.6 + 0.3 * r()));
        q.ridgeSpacing = clamp((45e3 * (0.8 + 0.6 * r()) * Math.sqrt(9.81 / g)) / R, q.Wh / 10, q.Wh / 2.5);
      } else if (kind === 'rift') {
        q.D =
          Math.min(Hmax * 0.38, 2600 * Math.pow(9.81 / g, 0.55)) * (0.55 + 0.65 * ext) * (0.8 + 0.35 * r());
        q.Wh = clamp((38e3 * Math.sqrt(9.81 / g) * (0.8 + 0.5 * r())) / R, 0.004, 0.15 * Ra);
        q.Lh = Ra * (1.1 + 0.4 * r());
        q.blocks = 3 + Math.floor(r() * 3);
        if (/chasma/.test(arch)) {
          q.chasma = true;
          q.D = Math.min(Hmax * 0.35, 8000) * (0.7 + 0.3 * r());
          q.Wh = clamp((55e3 * Math.sqrt(9.81 / g) * (0.8 + 0.6 * r())) / R, 0.008, 0.25 * Ra);
          q.Lh = Ra * (1.6 + 0.6 * r());
          q.layers = 5 + Math.floor(r() * 4);
        }
      } else if (kind === 'plateau') {
        q.H = Math.min(Hmax * 0.24, 2600) * (0.6 + 0.5 * r());
        q.Rb = Ra * (0.8 + 0.3 * r());
        q.layers = 4 + Math.floor(r() * 4);
        q.cs = q.Rb / (3.5 + 2.5 * r());
        q.canyonDepth = q.H * (0.8 + 0.35 * r());
      } else if (kind === 'shield') {
        q.H = Math.min(
          Hmax *
            (0.35 + 0.6 * (ice ? cryo * 0.5 : Math.max(volc, regime === 'episodic' ? 0.35 : 0))) *
            (0.7 + 0.4 * r()),
          Hmax * 0.95,
        );
        q.rise = Ra * (0.7 + 0.25 * r());
        q.riseH = q.H * (0.18 + 0.14 * r());
        q.vents = [];
        const nv = 1 + Math.floor(r() * 3.2);
        for (let k = 0; k < nv; k++) {
          const H = q.H * (k ? 0.35 + 0.45 * r() : 1),
            slope = ((3.5 + 2.5 * r()) * PI) / 180,
            off = k ? q.rise * (0.25 + 0.4 * r()) : 0,
            a = r() * 2 * PI,
            dir = norm([
              c[0] + off * (Math.cos(a) * t[0] + Math.sin(a) * n[0]),
              c[1] + off * (Math.cos(a) * t[1] + Math.sin(a) * n[1]),
              c[2] + off * (Math.cos(a) * t[2] + Math.sin(a) * n[2]),
            ]);
          q.vents.push({
            c: dir,
            H,
            Rv: clamp(H / Math.tan(slope) / R, 0.003, 0.6 * Ra),
            calderaR: 0.07 + 0.05 * r(),
            calderaD: H * (0.04 + 0.05 * r()),
            seed: hash32(q.seed, k),
          });
        }
      } else if (kind === 'basin') {
        q.Rr = clamp(Ra * (0.45 + 0.3 * r()), Math.max(0.01, 40e3 / R), 0.55);
        const Dk = (2 * q.Rr * R) / 1000;
        q.D =
          Math.min(1044 * Math.pow(Dk, 0.301) * Math.pow(1.62 / g, 0.25), Hmax * 0.85) *
          (1 - 0.55 * relax) *
          (0.75 + 0.35 * r());
        q.D *= 1 - 0.6 * fluvial - 0.3 * glacial;
        q.rim = q.D * 0.28 * (1 - 0.6 * fluvial);
        q.mare = !ice && volc > 0.18 && r() < 0.35 + volc;
        q.ring = Dk > 300;
      } else if (kind === 'sedbasin') {
        q.Rb = Ra * (0.6 + 0.35 * r());
        q.D = Math.max(crustContrast * 0.5, Hmax * 0.12) * (0.6 + 0.8 * sedProd) * (0.75 + 0.3 * r());
      } else if (kind === 'icefract') {
        q.Rb = Ra * (0.7 + 0.3 * r());
        q.H = Math.min(Hmax * 0.35, 350 * Math.sqrt(1.3 / g)) * (0.7 + 0.6 * r());
        q.spacing = clamp((18e3 * (0.7 + 0.8 * r())) / R, 0.002, 0.06);
        q.chaos = cryo > 0.15;
      } else {
        q.H = Hmax * 0.08;
      }
      if ((kind === 'belt' || kind === 'oldbelt') && !beltRef.has(parent.id))
        beltRef.set(parent.id, { c: q.c, t: q.t, n: q.n, Wh: q.Wh, count: 1 });
      provinces.push(q);
    }
    {
      const sb = provinces.filter((p) => p.kind === 'sedbasin'),
        maxS = plate ? 3 : 5;
      for (const p of sb.slice(maxS)) {
        provinces.splice(provinces.indexOf(p), 1);
        repairs.push({
          level: 'L1',
          id: p.id,
          from: 'sedbasin',
          to: '—',
          reason: 'mehr als ' + maxS + ' Großsedimentbecken: zu dicht für eine Kruste dieser Größe',
        });
      }
    }
    {
      const bs = provinces.filter((p) => p.kind === 'basin').sort((a, b) => b.Rr - a.Rr),
        maxB = Math.round(2 + 5 * impactPres);
      for (const p of bs.slice(maxB)) {
        provinces.splice(provinces.indexOf(p), 1);
        repairs.push({
          level: 'L1',
          id: p.id,
          from: 'basin',
          to: 'craters',
          reason: 'mehr als ' + maxB + ' Großbecken: kleinere Becken gehen in die Kraterpopulation über',
        });
      }
    }
    const provByDomain = new Map(
      domains.map((d) => [d.id, provinces.filter((p) => p.parentDomainId === d.id)]),
    );
    // Crater population: retained density from impact preservation, age and erosion; atmosphere removes small bolides.
    const craterRetention = clamp(
      impactPres *
        (0.35 + 0.65 * clamp(age / 4000)) *
        (1 - 0.95 * fluvial) *
        (1 - 0.5 * glacial) *
        (plate ? 0.25 : regime === 'episodic' ? 0.12 : 1),
    );
    const cs0 = clamp(420e3 / R, 0.012, 0.22),
      craterLevels = [];
    for (let k = 0, cs = cs0; k < 9; k++, cs /= 3) {
      const Dmax = cs * 0.62 * R;
      if (Dmax < Math.max(80, craterMinM * 1.6)) break;
      craterLevels.push({ k, cs, p: craterRetention * (k === 0 ? 0.5 : 0.62) });
    }
    // ---- sampling ----------------------------------------------------------------------------------
    const warp = (d) =>
      norm([
        d[0] + 0.16 * fbm(d, 2.1, 3, seed + 11) + 0.05 * fbm(d, 7.3, 2, seed + 21),
        d[1] + 0.16 * fbm(d, 2.1, 3, seed + 12) + 0.05 * fbm(d, 7.3, 2, seed + 22),
        d[2] + 0.16 * fbm(d, 2.1, 3, seed + 13) + 0.05 * fbm(d, 7.3, 2, seed + 23),
      ]);
    function L0(dw) {
      const a = domains.map((x) => ang(dw, x.c) - (0.32 * x.r * x.w) / (1 + x.w * 0.3));
      let m = Infinity,
        m2 = Infinity;
      for (const v of a) {
        if (v < m) {
          m2 = m;
          m = v;
        } else if (v < m2) m2 = v;
      }
      const ws = a.map((v) => Math.exp((-(v - m) / tau0) * 1.15)),
        s = ws.reduce((q, v) => q + v, 0);
      let i1 = 0,
        i2 = 0,
        m3 = Infinity;
      for (let i = 0; i < a.length; i++) {
        if (a[i] === m) i1 = i;
      }
      for (let i = 0, b = Infinity; i < a.length; i++) {
        if (i !== i1 && a[i] < b) {
          b = a[i];
          i2 = i;
        }
      }
      for (let i = 0; i < a.length; i++) if (i !== i1 && i !== i2 && a[i] < m3) m3 = a[i];
      return { weights: ws.map((v) => v / s), boundary: (m2 - m) / 2, i1, i2, gap23: (m3 - m2) / 2 };
    }
    const stepL = (t, n) => {
      t = clamp(t) * n;
      const k = Math.floor(t);
      return Math.min(1, (k + smooth(0.35, 1, t - k)) / n);
    };
    function structure(q, d, dw) {
      // returns explicit L1 envelope (h1), L2 internal structure (h2), influence and zone weights
      const x = dot(d, q.n),
        yy = dot(d, q.t),
        zz = dot(d, q.c),
        along = Math.atan2(yy, zz),
        cr = Math.asin(clamp(x, -1, 1));
      if (q.kind === 'belt' || q.kind === 'oldbelt') {
        const s = along / q.Lh,
          wob = 0.35 * q.Wh * fbm(dw, 9 / q.Lh, 3, q.seed),
          c2 = cr - q.bend * q.Wh * s * s * 2.2 - wob,
          u = Math.abs(c2) / q.Wh,
          v = Math.abs(s);
        const taper = 1 - smooth(0.55, 1.05, v),
          env = Math.pow(1 - smooth(0.05, 1.05, u), 1.35) * taper;
        const moat =
          q.kind === 'belt' ? -0.07 * q.H * smooth(0.95, 1.25, u) * (1 - smooth(1.25, 2.3, u)) * taper : 0;
        // fold-thrust ridges parallel to strike; valleys between them are the intermontane valleys
        const ph =
            c2 / q.ridgeSpacing +
            fbm(dw, 4 / q.Wh, 2, q.seed + 5) * 1.6 +
            fbm(dw, 0.4 / q.ridgeSpacing, 2, q.seed + 7) * 0.9,
          seg = 0.3 + 0.7 * smooth(-0.25, 0.3, fbm(dw, 0.22 / q.ridgeSpacing, 3, q.seed + 6)),
          ridge = (1 - Math.pow(Math.abs(Math.sin(ph * PI)), 1.6)) * seg,
          valley = Math.pow(1 - ridge, 2.2);
        const rph = (c2 / (q.Wh * 0.95)) * PI * 2 + q.jit * 6.283 + fbm(dw, 2 / q.Wh, 2, q.seed + 8) * 1.2,
          range = 0.5 + 0.5 * Math.cos(rph),
          rangeMod = q.kind === 'belt' ? 0.66 + 0.34 * range : 0.85 + 0.15 * range,
          basinInRange = (1 - range) * smooth(0.25, 0.5, env);
        const h1 = q.H * env * rangeMod + moat,
          h2 = q.H * env * (0.08 * (ridge - 0.5) - 0.08 * valley * smooth(0.15, 0.6, env));
        const infl = clamp(env * 1.4 + smooth(2.3, 1.0, u) * 0.25 * taper);
        let z;
        if (q.kind === 'belt') {
          const val =
            Math.max(valley * 0.6, basinInRange) *
            smooth(0.3, 0.55, env) *
            (1 - smooth(0.9, 1, env * rangeMod));
          z = {
            'high-mountain-core': smooth(0.62, 0.82, env),
            'mid-mountain-belt': smooth(0.3, 0.5, env) * (1 - smooth(0.62, 0.82, env)),
            foothills: smooth(0.03, 0.14, env) * (1 - smooth(0.3, 0.5, env)),
            'intermontane-valley': val * 1.2,
            'foreland-basin': (1 - smooth(0.03, 0.14, env)) * taper,
          };
        } else
          z = {
            'erosional-upland': smooth(0.35, 0.6, env),
            foothills: smooth(0.05, 0.2, env) * (1 - smooth(0.35, 0.6, env)),
            'denudational-lowland': valley * smooth(0.2, 0.5, env) * 0.8 + (1 - smooth(0.05, 0.2, env)) * 0.4,
          };
        return { h1, h2, infl, z, coord: { u, v, ridge } };
      }
      if (q.kind === 'rift') {
        const s = along / q.Lh,
          wob = 0.5 * q.Wh * fbm(dw, 7 / q.Lh, 3, q.seed),
          c2 = cr - q.bend * q.Wh * s * s * 3 - wob,
          u = Math.abs(c2) / q.Wh,
          v = Math.abs(s),
          taper = 1 - smooth(0.6, 1.05, v);
        const fl0 = 1 - smooth(0.75, 1.05, u),
          floor = -q.D * (q.chasma ? stepL(fl0, q.layers) : fl0),
          shoulder = q.D * (q.chasma ? 0.08 : 0.32) * smooth(0.9, 1.25, u) * (1 - smooth(1.6, 3.2, u));
        const bu = u * q.blocks,
          bf = bu - Math.floor(bu),
          bsc = 0.22,
          tri = bf < 1 - bsc ? bf / (1 - bsc) : (1 - bf) / bsc,
          blockTilt = smooth(0, 1, tri) * q.D * 0.08 * smooth(1.0, 1.2, u) * (1 - smooth(1.5, 2.6, u));
        const bk = u * q.blocks * 0.9,
          k = Math.floor(bk),
          kt = smooth(0.75, 1, bk - k),
          rk = (n) => (ihash(n, 0, 0, q.seed) & 255) / 255 - 0.5,
          steps = q.D * 0.06 * (rk(k) * (1 - kt) + rk(k + 1) * kt) * (1 - smooth(0.95, 1.1, u));
        const h1 = (floor + shoulder) * taper,
          h2 = (blockTilt + steps) * taper,
          infl = clamp((1 - smooth(1.2, 3, u)) * taper * 1.2);
        const z = {
          'rift-axis': (1 - smooth(0.25, 0.45, u)) * taper,
          'graben-floor': smooth(0.2, 0.4, u) * (1 - smooth(0.8, 1, u)) * taper,
          'faulted-shoulder': smooth(0.85, 1.05, u) * (1 - smooth(1.4, 1.9, u)) * taper,
          'faulted-rift-terrain': smooth(1.5, 1.9, u) * (1 - smooth(2.4, 3.2, u)) * taper,
        };
        if (q.chasma)
          return {
            h1,
            h2,
            infl,
            z: {
              'chasma-floor': smooth(0.2, 0.4, 1 - u) * taper + (z['rift-axis'] || 0),
              'chasma-wall': smooth(0.7, 0.85, u) * (1 - smooth(1.05, 1.3, u)) * taper,
              'faulted-rift-terrain': z['faulted-rift-terrain'] || 0,
            },
            coord: { u, v },
          };
        return { h1, h2, infl, z, coord: { u, v } };
      }
      if (q.kind === 'shield') {
        // volcanic rise (Tharsis-type bulge) carrying one main edifice and satellite vents
        const rr0 = ang(dw, q.c) / q.rise,
          rise = q.riseH * Math.pow(1 - smooth(0, 1, rr0), 1.4);
        let cone = 0,
          best = null,
          cald = 0,
          flows = 0;
        for (const v of q.vents) {
          const rr = ang(dw, v.c) / v.Rv;
          if (rr >= 1.2) continue;
          const cn = rr < 1 ? Math.pow(1 - rr, 1.55) : 0,
            h = v.H * cn;
          if (!best || h > best.h) best = { v, rr, h };
          cald = Math.min(cald, -v.calderaD * (1 - smooth(v.calderaR * 0.8, v.calderaR * 1.15, rr)));
          flows += v.H * 0.04 * cn * (ridged(dw, 14 / v.Rv, 3, v.seed + 3) - 0.4) * smooth(0.15, 0.5, rr);
          cone = Math.max(cone, h);
        }
        const apron = q.H * 0.02 * (1 - smooth(0.9, 1.25, rr0));
        const h1 = rise + cone + apron,
          h2 = cald + flows,
          rv = best ? best.rr : 9,
          cr = best ? best.v.calderaR : 0.1,
          infl = clamp((1 - smooth(0.85, 1.2, rr0)) * 1.1 + (best ? 1.5 * (1 - smooth(0, 1, rv)) : 0));
        const onCone = best ? 1 - smooth(0.85, 1.02, rv) : 0;
        const z = {
          caldera: best ? 1 - smooth(cr * 0.9, cr * 1.3, rv) : 0,
          'volcanic-edifice': best ? smooth(cr * 0.9, cr * 1.3, rv) * (1 - smooth(0.3, 0.45, rv)) : 0,
          'volcanic-flank': best ? smooth(0.3, 0.45, rv) * onCone : 0,
          'volcanic-upland': (1 - onCone) * (1 - smooth(0.45, 0.75, rr0)),
          'lava-plain': (1 - onCone) * smooth(0.45, 0.75, rr0) * (1 - smooth(1, 1.25, rr0)),
        };
        return { h1, h2, infl, z, coord: { r: rr0 } };
      }
      if (q.kind === 'plateau') {
        // stratified plateau: resistant caprock layers give stepped escarpments and canyon walls; remnant mesas/buttes beyond the rim
        const rr = (ang(dw, q.c) / q.Rb) * (1 + 0.18 * fbm(dw, 4 / q.Rb, 3, q.seed)),
          env = 1 - smooth(0.84, 1, rr),
          envS = stepL(env, q.layers),
          cv = 1 - Math.abs(fbm(dw, 1 / q.cs, 3, q.seed + 2)),
          cv2 = 1 - Math.abs(fbm(dw, 2.7 / q.cs, 2, q.seed + 3)),
          canyon = Math.max(smooth(0.72, 0.94, cv), smooth(0.84, 0.98, cv2) * 0.75) * smooth(0.1, 0.5, env);
        const dep = Math.min(1, canyon * 1.15) * (0.6 + 0.4 * smooth(0.2, 0.95, rr)),
          depS = stepL(dep, q.layers),
          butte =
            rr > 0.95 && rr < 1.45
              ? smooth(0.55, 0.71, fbm(dw, 5 / q.Rb, 3, q.seed + 4)) * (1 - smooth(1.2, 1.45, rr))
              : 0;
        const h1 = q.H * Math.max(envS, stepL(butte * 0.9, q.layers)),
          h2 = -q.canyonDepth * depS * envS;
        const z = {
          'plateau-surface': smooth(0.8, 0.95, env) * (1 - smooth(0.15, 0.35, canyon)),
          'canyon-wall': smooth(0.15, 0.35, canyon) * (1 - smooth(0.82, 0.95, canyon)),
          'canyon-floor': smooth(0.82, 0.95, canyon),
          escarpment: smooth(0.05, 0.25, env) * (1 - smooth(0.75, 0.92, env)),
          'mesa-butte': butte > 0.35 ? butte : 0,
        };
        return { h1, h2, infl: clamp(Math.max(env, butte) * 1.3), z, coord: { r: rr } };
      }
      if (q.kind === 'basin') {
        const rr = (ang(dw, q.c) / q.Rr) * (1 + 0.06 * fbm(dw, 5 / q.Rr, 2, q.seed));
        let h = 0;
        if (rr < 0.62) h = -q.D;
        else if (rr < 1) h = -q.D + (q.D + q.rim) * Math.pow(smooth(0.62, 1, rr), 1.4);
        else h = q.rim * Math.pow(rr, -3) * (1 - smooth(2.2, 3.2, rr));
        let h2 = 0;
        if (q.ring) {
          h2 +=
            q.rim * 0.55 * Math.exp(-Math.pow((rr - 0.48) / 0.05, 2)) +
            q.rim * 0.35 * Math.exp(-Math.pow((rr - 1.45) / 0.08, 2));
        } else h2 += q.D * 0.3 * (1 - smooth(0, 0.14, rr));
        let mareZ = 0;
        if (q.mare) {
          const fill = -q.D * 0.55;
          if (h + h2 < fill && rr < 0.95) {
            mareZ = 1;
            h2 = fill - h;
          }
        }
        const infl = clamp((1 - smooth(1.8, 3, rr)) * 1.3);
        const z = {
          'central-uplift':
            (q.ring ? Math.exp(-Math.pow((rr - 0.48) / 0.07, 2)) : 1 - smooth(0.1, 0.18, rr)) * (1 - mareZ),
          'crater-floor': (1 - smooth(0.55, 0.7, rr)) * (1 - mareZ),
          'mare-fill': mareZ,
          'rim-zone': smooth(0.6, 0.75, rr) * (1 - smooth(1.08, 1.3, rr)),
          'ejecta-blanket': smooth(1.08, 1.3, rr) * (1 - smooth(2.2, 3, rr)),
        };
        return { h1: h, h2, infl, z, coord: { r: rr } };
      }
      if (q.kind === 'sedbasin') {
        const rr = (ang(dw, q.c) / q.Rb) * (1 + 0.12 * fbm(dw, 3 / q.Rb, 3, q.seed)),
          bowl = -q.D * (1 - smooth(0, 1.05, rr) * smooth(0, 1.05, rr)),
          fill = Math.max(bowl, -q.D * 0.6);
        const z = {
          'basin-floor': 1 - smooth(0.45, 0.7, rr),
          'depositional-plain': smooth(0.45, 0.7, rr) * (1 - smooth(0.8, 0.95, rr)),
          'sediment-margin': smooth(0.8, 0.95, rr) * (1 - smooth(1.05, 1.25, rr)),
        };
        return {
          h1: bowl,
          h2: fill - bowl,
          infl: clamp((1 - smooth(0.95, 1.3, rr)) * 1.2),
          z,
          coord: { r: rr },
        };
      }
      if (q.kind === 'icefract') {
        const rr = ang(dw, q.c) / q.Rb,
          m = 1 - smooth(0.75, 1.05, rr),
          ph = cr / q.spacing + fbm(dw, 3 / q.Rb, 3, q.seed) * 3,
          band = Math.abs(Math.sin(ph * PI)),
          ridge = Math.pow(1 - band, 6),
          trough = Math.pow(band, 8);
        const chaos = q.chaos ? smooth(0.25, 0.45, fbm(dw, 6 / q.Rb, 3, q.seed + 9)) : 0,
          blocks = chaos * q.H * 0.5 * (ridged(dw, 40 / q.Rb, 2, q.seed + 4) - 0.5);
        const z = {
          'ice-ridge-zone': ridge * m * (1 - chaos),
          'ice-trough-zone': trough * m * (1 - chaos),
          'chaos-ice-terrain': chaos * m,
          'fractured-ice-terrain': (1 - ridge - trough) * m * (1 - chaos),
        };
        return {
          h1: -q.H * 0.15 * m,
          h2: (q.H * ridge - q.H * 0.5 * trough) * m * (1 - chaos) + blocks * m,
          infl: clamp(m * 1.2),
          z,
          coord: { r: rr },
        };
      }
      const rr = ang(dw, q.c) / q.Ra;
      return {
        h1: q.H * (1 - smooth(0, 1, rr)),
        h2: 0,
        infl: 1 - smooth(0.5, 1, rr),
        z: {},
        coord: { r: rr },
      };
    }
    function craters(d, famW) {
      let h = 0,
        rim = 0,
        ej = 0,
        floor = 0,
        best = null;
      if (!craterLevels.length) return { h, rim, ej, floor, best };
      for (const L of craterLevels) {
        const p = L.p * famW;
        if (p < 0.01) continue;
        const cs = L.cs,
          ix = Math.floor(d[0] / cs),
          iy = Math.floor(d[1] / cs),
          iz = Math.floor(d[2] / cs);
        for (let a = -1; a <= 1; a++)
          for (let b = -1; b <= 1; b++)
            for (let e = -1; e <= 1; e++) {
              const X = ix + a,
                Y = iy + b,
                Z = iz + e,
                hh = ihash(X, Y, Z, seed + L.k * 7919);
              if ((hh & 1023) / 1023 > p) continue;
              const r2 = rng(hh),
                pc = [(X + r2()) * cs, (Y + r2()) * cs, (Z + r2()) * cs],
                len = Math.hypot(pc[0], pc[1], pc[2]);
              if (Math.abs(len - 1) > cs * 0.55) continue;
              const c = [pc[0] / len, pc[1] / len, pc[2] / len],
                Rc = cs * (0.1 + 0.21 * Math.pow(r2(), 1.6)),
                q = dot(d, c);
              if (q < Math.cos(Rc * 3.2)) continue;
              const r = Math.acos(clamp(q, -1, 1)) / Rc,
                Dm = 2 * Rc * R;
              if (Dm < craterMinM) continue;
              const degr = Math.pow(r2(), 1.3) * (0.35 + 0.65 * clamp(age / 4000)),
                simple = Dm < dsc,
                depth =
                  (simple ? 0.2 * Dm : 0.2 * dsc * Math.pow(Dm / dsc, 0.3)) *
                  (1 - 0.65 * degr) *
                  (1 - 0.5 * relax),
                rimH = (simple ? 0.036 * Dm : 0.036 * dsc * Math.pow(Dm / dsc, 0.4)) * (1 - 0.7 * degr);
              // irregular, slightly polygonal outline (structural control of the target), less for small craters
              const rr =
                r *
                (1 +
                  (Dm > 2e3 ? 0.07 : 0.035) *
                    gnoise((d[0] / Rc) * 1.6, (d[1] / Rc) * 1.6, (d[2] / Rc) * 1.6, hh & 65535));
              let v;
              if (rr < 1) {
                if (simple) {
                  v = -depth + (depth + rimH) * Math.pow(rr, 2.15);
                } else {
                  const rf = 0.42 + 0.12 * clamp(Math.log10(Dm / dsc) / 1.2);
                  let t = smooth(rf, 1, rr);
                  // slumped wall terraces (more and better kept in fresh, large craters)
                  const nT = Math.min(5, 1 + Math.floor(Math.log2(Dm / dsc) * 1.3)),
                    tw = 1 - degr * 0.8;
                  if (nT > 1) {
                    const k = Math.floor(t * nT),
                      f = t * nT - k;
                    t = mix(t, (k + smooth(0.45, 0.95, f)) / nT, 0.75 * tw);
                  }
                  v = -depth + (depth + rimH) * Math.pow(t, 1.35);
                  // central peak (jagged massif) for complex craters; peak ring when the crater is ~10x the transition diameter
                  if (Dm < dsc * 10) {
                    const cp = 1 - smooth(0, 0.2, rr);
                    if (cp > 0) {
                      let jag = 0,
                        ja = 1,
                        jn = 0;
                      for (let o = 0; o < 4; o++) {
                        const f = 7 * Math.pow(2.1, o),
                          n =
                            1 -
                            Math.abs(
                              gnoise(
                                (d[0] / Rc) * f,
                                (d[1] / Rc) * f,
                                (d[2] / Rc) * f,
                                ((hh >>> 4) & 65535) + o * 13,
                              ),
                            );
                        jag += ja * n * n;
                        jn += ja;
                        ja *= 0.5;
                      }
                      jag /= jn;
                      v += depth * 0.85 * (1 - degr * 0.6) * Math.pow(cp, 1.1) * (0.25 + 1.1 * jag);
                    }
                  } else {
                    const pr = 1 - smooth(0, 0.07, Math.abs(rr - 0.45));
                    if (pr > 0)
                      v +=
                        depth *
                        0.3 *
                        (1 - degr * 0.6) *
                        pr *
                        (0.7 +
                          0.3 *
                            gnoise((d[0] / Rc) * 7, (d[1] / Rc) * 7, (d[2] / Rc) * 7, (hh >>> 5) & 65535));
                  }
                }
              }
              // continuous ejecta blanket with hummocky texture, thinning outward
              else {
                const eb = rimH * Math.pow(rr, -3) * (1 - smooth(2.4, 3.2, rr));
                v =
                  eb *
                  (1 +
                    0.45 *
                      (1 - degr) *
                      gnoise((d[0] / Rc) * 5, (d[1] / Rc) * 5, (d[2] / Rc) * 5, (hh >>> 6) & 65535));
              }
              h += v;
              if (r < 1.15 && r > 0.8) rim = Math.max(rim, 1 - degr);
              if (r >= 1 && r < 2.6) ej = Math.max(ej, (1 - degr) * (1 - smooth(1.2, 2.6, r)));
              if (r < 0.8) floor = Math.max(floor, 1);
              if (r < 1 && (!best || Dm > best.diameterM)) best = { diameterM: Dm, depthM: depth, simple, r };
            }
      }
      return { h, rim, ej, floor, best };
    }
    let seaCache = null;
    function seaLevel() {
      if (seaCache != null) return seaCache;
      if (!liquidSurface) {
        seaCache = -1e9;
        return seaCache;
      }
      seaCache = 0;
      const hs = [];
      for (let i = 0; i < 900; i++) {
        const la = Math.asin(1 - (2 * (i + 0.5)) / 900),
          lo = i * 2.399963229728653;
        hs.push(
          sample([Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)], false).heightM,
        );
      }
      let lo = Math.min(...hs),
        hi = Math.max(...hs) + gel;
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2,
          dep = hs.reduce((a, h) => a + Math.max(0, mid - h), 0) / hs.length;
        if (dep > gel) hi = mid;
        else lo = mid;
      }
      seaCache = (lo + hi) / 2;
      return seaCache;
    }
    // ---- macro field: L0 partition + L1/L2 structures (shared by sampling and slope estimation) ----------
    function core(d) {
      const dw = warp(d),
        l0 = L0(dw),
        w0 = l0.weights;
      let l0M = 0,
        famCrater = 0,
        bgRug = 0;
      const und = fbm(d, R / 900e3, 4, seed + 41);
      let cont = 0,
        seaZones = null;
      for (let i = 0; i < domains.length; i++) {
        const q = w0[i];
        if (q < 1e-4) continue;
        const x = domains[i];
        l0M +=
          q *
          ((plate ? 0 : x.lib.base * crustContrast) +
            x.lib.und * Hmax * und * 1.6 * (plate && !x.continental ? 0.35 : 1));
        famCrater += q * x.lib.crater;
        bgRug += q * x.lib.rug;
        if (x.continental) cont += q;
      }
      if (plate) {
        cont = contAt(d);
        l0M +=
          smooth(0.55, 0.8, cont) *
          (Hmax * 0.11 * fbm(dw, R / 1800e3, 4, seed + 71) +
            Hmax * 0.05 * Math.max(0, fbm(dw, R / 500e3, 3, seed + 72)) +
            Hmax * 0.04);
        l0M +=
          -abyss + (abyss - shelfD) * smooth(0.3, 0.47, cont) + (shelfD + contBase) * smooth(0.58, 0.8, cont);
        const A = domains[l0.i1],
          B = domains[l0.i2],
          b = l0.boundary;
        let ridge = 0,
          trench = 0;
        if (!A.continental && !B.continental) {
          ridge =
            abyss * 0.55 * Math.exp(-Math.pow(b / (tau0 * 1.1), 2)) -
            abyss * 0.06 * Math.exp(-Math.pow(b / (tau0 * 0.12), 2));
          l0M += ridge + abyss * 0.03 * fbm(d, R / 25e3, 3, seed + 53) * (1 - cont);
        }
        if (A.continental !== B.continental && (A.family === 'orogenic' || B.family === 'orogenic')) {
          trench = -abyss * 0.6 * Math.exp(-Math.pow((cont - 0.27) / 0.06, 2));
          l0M += trench;
        }
        seaZones = {
          'continental-shelf': smooth(0.44, 0.5, cont) * (1 - smooth(0.6, 0.66, cont)),
          'continental-slope': smooth(0.28, 0.34, cont) * (1 - smooth(0.44, 0.5, cont)),
          'mid-ocean-ridge': ridge > abyss * 0.15 ? 1 - smooth(0.3, 0.55, cont) : 0,
          'ocean-trench': trench < -abyss * 0.15 ? 1 : 0,
          'abyssal-plain':
            (1 - smooth(0.28, 0.34, cont)) * (ridge > abyss * 0.15 || trench < -abyss * 0.15 ? 0 : 1),
        };
      } else if (dich) {
        const t = dot(dw, dich.axis);
        l0M += -dich.depth * smooth(-0.22, 0.22, t);
        if (t > 0.25) seaZones = { 'lowland-hemisphere': smooth(0.25, 0.4, t) * 0.6 };
      }
      let l1Pos = 0,
        l1Neg = 0,
        l1NegSum = 0,
        l2M = 0;
      const rows = [],
        zoneW = new Map(),
        addZ = (id, w) => {
          if (w > 1e-4) zoneW.set(id, (zoneW.get(id) || 0) + w);
        };
      for (let i = 0; i < domains.length; i++) {
        const q0 = w0[i];
        if (q0 < 0.004) continue;
        const dom = domains[i],
          list = provByDomain.get(dom.id);
        let bgShare = 1;
        const terr = list.map((p) => Math.exp(-Math.max(0, ang(dw, p.c) - p.Ra * 0.35) / (tau0 * 0.8))),
          ts = terr.reduce((a, v) => a + v, 0) || 1;
        for (let j = 0; j < list.length; j++) {
          const p = list[j],
            st = structure(p, d, dw),
            gate = smooth(0.02, 0.32, q0),
            v1 = gate * st.h1;
          if (v1 >= 0) l1Pos += v1;
          else {
            l1Neg = Math.min(l1Neg, v1);
            l1NegSum += v1;
          }
          l2M += gate * st.h2;
          const share = q0 * ((0.18 * terr[j]) / ts + st.infl);
          rows.push({ p, w: share, st });
          const zsum = Object.values(st.z).reduce((a, v) => a + v, 0),
            zs = zsum || 1,
            eff = st.infl * Math.min(1, zsum * 1.5) * gate;
          for (const [id, w] of Object.entries(st.z)) addZ(id, (q0 * eff * w) / zs);
          bgShare -= Math.min(bgShare, eff);
        }
        if (plate && seaZones) {
          const land = smooth(0.5, 0.6, cont),
            bs = q0 * Math.max(0, bgShare);
          for (const [id, w] of Object.entries(seaZones)) addZ(id, bs * w * (1 - land));
          addZ(dom.lib.bg, bs * land);
        } else addZ(dom.lib.bg, q0 * Math.max(0, bgShare));
      }
      if (!zoneW.size) addZ(domains[l0.i1].lib.bg, 1);
      if (seaZones && seaZones['lowland-hemisphere'])
        addZ('lowland-hemisphere', seaZones['lowland-hemisphere']);
      if (plate) {
        const bo = boundaryOrogen(d, dw, l0, cont);
        if (bo && bo.env > 0.002) {
          l1Pos += bo.h1;
          l2M += bo.h2;
          const zt = Object.values(bo.z).reduce((a, v) => a + v, 0);
          if (zt > 0) {
            const tot = [...zoneW.values()].reduce((a, v) => a + v, 0) || 1,
              share = clamp(bo.env * 1.6);
            for (const [k, v] of zoneW) zoneW.set(k, v * (1 - share));
            for (const [id, w] of Object.entries(bo.z)) addZ(id, (tot * share * w) / zt);
          }
        }
      }
      const l1M = l1Pos + l1Neg + 0.25 * (l1NegSum - l1Neg);
      return { dw, l0, w0, l0M, l1M, l2M, cont, zoneW, rows, famCrater };
    }
    // Plate-boundary orogens: continent–continent collision belts and active continental margins (Andean type).
    const pairKind = (A, B) => {
      const h = (hash32(seed, A.id < B.id ? A.id + B.id : B.id + A.id) % 1000) / 1000;
      if (A.continental && B.continental) return h < 0.7 ? 'collision' : 'suture';
      if (A.continental !== B.continental) return h < 0.55 ? 'active' : 'passive';
      return 'ridge';
    };
    function boundaryOrogen(d, dw, l0, cont) {
      const A = domains[l0.i1],
        B = domains[l0.i2],
        kind = pairKind(A, B),
        b = l0.boundary;
      if (kind === 'ridge' || kind === 'passive') return null;
      const sp = hash32(seed, 'orog', A.id < B.id ? A.id : B.id, A.id < B.id ? B.id : A.id),
        rr = (sp % 1000) / 1000,
        collision = kind === 'collision',
        suture = kind === 'suture';
      // cross-strike coordinate: distance from the plate boundary; cordilleras sit on the continental side
      let x;
      if (collision || suture) x = b / (tau0 * (collision ? 3.2 + 1.6 * rr : 2.2));
      else {
        const sd = A.continental ? b : -b;
        x = Math.abs(sd - tau0 * 1.4) / (tau0 * (1.6 + 0.8 * rr));
      }
      const H = suture ? Hmax * (0.1 + 0.08 * rr) : Hmax * (collision ? 0.62 + 0.25 * rr : 0.5 + 0.22 * rr),
        along = fbm(dw, R / 900e3, 2, sp & 65535),
        seg = smooth(-0.35, 0.15, along),
        env =
          Math.pow(1 - smooth(0.02, 1, x), 1.3) *
          seg *
          smooth(0.45, 0.62, cont) *
          smooth(0, tau0 * 1.2, l0.gap23);
      if (env < 0.002) return { h1: 0, h2: 0, z: {}, env: 0 };
      const spacing = tau0 * (0.22 + 0.1 * rr),
        ph = b / spacing + fbm(dw, 1 / (spacing * 5), 2, sp + 5) * 1.6,
        ridge = 1 - Math.pow(Math.abs(Math.sin(ph * PI)), 1.6),
        range = 0.5 + 0.5 * Math.cos((b / (tau0 * 1.1)) * PI * 2 + rr * 6),
        rangeMod = 0.68 + 0.32 * range,
        valley = Math.pow(1 - ridge, 2.2);
      const h1 = H * env * rangeMod,
        h2 = H * env * (0.18 * (ridge - 0.5) - 0.07 * valley * smooth(0.15, 0.6, env));
      const z = suture
        ? {
            'erosional-upland': smooth(0.3, 0.6, env),
            foothills: smooth(0.05, 0.2, env) * (1 - smooth(0.3, 0.6, env)),
          }
        : {
            'high-mountain-core': smooth(0.62, 0.82, (env * rangeMod) / 0.84),
            'mid-mountain-belt': smooth(0.3, 0.5, env) * (1 - smooth(0.62, 0.82, (env * rangeMod) / 0.84)),
            foothills: smooth(0.04, 0.15, env) * (1 - smooth(0.3, 0.5, env)),
            'intermontane-valley':
              Math.max(valley * 0.6, (1 - range) * smooth(0.25, 0.5, env)) *
              smooth(0.3, 0.55, env) *
              (1 - smooth(0.9, 1, env * rangeMod)),
          };
      return { h1, h2, z, env };
    }
    const macroH = (d) => {
      const c = core(d);
      return c.l0M + c.l1M + c.l2M;
    };
    // Worley-type sparse feature cells on the sphere (cell size R/f metres); returns nearest feature distance in cell units.
    function cell(d, f, s, prob) {
      const x = d[0] * f,
        y = d[1] * f,
        z = d[2] * f,
        ix = Math.floor(x),
        iy = Math.floor(y),
        iz = Math.floor(z);
      let best = 9,
        id = 0;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (let c = -1; c <= 1; c++) {
            const h = ihash(ix + a, iy + b, iz + c, s);
            if ((h & 1023) / 1023 > prob) continue;
            const r = rng(h),
              px = ix + a + r(),
              py = iy + b + r(),
              pz = iz + c + r(),
              dd = Math.hypot(x - px, y - py, z - pz);
            if (dd < best) {
              best = dd;
              id = h;
            }
          }
      return { dist: best, id };
    }
    // Slope-aligned erosion filter: gullies run down the local gradient, octave by octave; each octave bends the
    // gradient for the next one, which produces branching (dendritic) valley/ridge networks. LOD-independent.
    function erosion(d, east, north, gE, gN, amp0, f0, oct, shape, s0) {
      let h = 0,
        amp = amp0,
        f = f0,
        gx = gE,
        gy = gN;
      // gullies follow the local fall line; where the slope is too weak for a stable direction the pattern blends into fixed per-corner
      // directions (no crease where the gradient passes through zero)
      for (let o = 0; o < oct; o++) {
        const x = d[0] * f,
          y = d[1] * f,
          z = d[2] * f,
          ix = Math.floor(x),
          iy = Math.floor(y),
          iz = Math.floor(z),
          fx = fade(x - ix),
          fy = fade(y - iy),
          fz = fade(z - iz),
          gl = Math.hypot(gx, gy) + 1e-9,
          px = -gy / gl,
          py = gx / gl,
          gw = gl / (gl + amp * f * 2.5);
        let acc = 0,
          ax = 0,
          ay = 0;
        for (let c = 0; c < 8; c++) {
          const a = c & 1,
            b = (c >> 1) & 1,
            e = (c >> 2) & 1,
            w = (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (e ? fz : 1 - fz);
          if (w < 1e-5) continue;
          const hh = ihash(ix + a, iy + b, iz + e, s0 + o),
            th = (((hh >>> 10) & 1023) / 1023) * 2 * PI,
            qx = px * gw + Math.cos(th) * (1 - gw),
            qy = py * gw + Math.sin(th) * (1 - gw),
            ql = Math.hypot(qx, qy) || 1,
            ux = qx / ql,
            uy = qy / ql;
          const ox = x - ix - a,
            oy = y - iy - b,
            oz = z - iz - e,
            tx = ox * east[0] + oy * east[1] + oz * east[2],
            ty = ox * north[0] + oy * north[1] + oz * north[2],
            ph = 2 * PI * ((tx * ux + ty * uy) * 1.35 + (hh & 1023) / 1023),
            cs = Math.cos(ph),
            sn = Math.sin(ph);
          acc += w * cs;
          ax -= w * sn * ux * 2 * PI * 1.35;
          ay -= w * sn * uy * 2 * PI * 1.35;
        }
        const v = shape === 'u' ? Math.tanh(2.4 * acc) : shape === 'soft' ? acc * 0.6 : acc;
        h += amp * v;
        gx += amp * f * ax * 0.4;
        gy += amp * f * ay * 0.4;
        amp *= 0.48;
        f *= 2.05;
      }
      return h;
    }
    function sample(direction, detail = true) {
      const d = norm(direction),
        C = core(d),
        { dw, l0, w0, l0M, l1M, l2M, cont, zoneW, rows, famCrater } = C,
        addZ = (id, w) => {
          if (w > 1e-4) zoneW.set(id, (zoneW.get(id) || 0) + w);
        };
      const cr = craters(d, famCrater),
        macro = l0M + l1M + l2M;
      let detailM = 0;
      const zl = [...zoneW.entries()],
        zs = zl.reduce((a, x) => a + x[1], 0) || 1;
      let rug = 0,
        mountain = 0,
        valley = 0,
        upland = 0,
        lavaShare = 0,
        plainShare = 0,
        plateauShare = 0,
        cliffShare = 0,
        slopeShare = 0,
        volcShare = 0;
      for (const [id, w] of zl) {
        const q = w / zs;
        rug += q * zoneRug(id);
        const k = zoneKind(id);
        if (k === 'mountain' || k === 'scarp') mountain += q;
        if (k === 'valley' || k === 'rift') valley += q;
        if (k === 'upland' || k === 'volcanic' || k === 'fault') upland += q;
        if (k === 'lava') lavaShare += q;
        if (k === 'plain') plainShare += q;
        if (k === 'plateau') plateauShare += q;
        if (k === 'cliff') cliffShare += q;
        if (k === 'slope') slopeShare += q;
        if (k === 'volcanic') volcShare += q;
      }
      const reliefHere = Math.max(0, l1M + l2M);
      let erosionM = 0,
        procM = 0,
        iceCapM = 0,
        glacierM = 0,
        duneShare = 0,
        slope = 0,
        glacierF = 0,
        gradE = 0,
        gradN = 0,
        channelW = 0;
      if (detail) {
        const sl = liquidSurface ? seaLevel() : dich || plate ? 0 : -1e9,
          lon = Math.atan2(d[2], d[0]),
          east = [-Math.sin(lon), 0, Math.cos(lon)],
          north = cross(east, d);
        // local climate at this point: latitude + lapse rate above the reference level → snowline and glaciers
        const Tpt = Tm + contrastK * (0.5 - Math.abs(d[1])) - lapse * Math.max(0, macro - Math.max(sl, 0)),
          wetIce = (liquidSurface && liquid === 'water') || surfaceIceM > 1 || glacial > 0.05;
        glacierF =
          !ice && wetIce && pressure > 100
            ? smooth(265, 252, Tpt) *
              smooth(Hmax * 0.04, Hmax * 0.12, reliefHere + Math.max(0, macro - Math.max(sl, 0)) * 0.5)
            : 0;
        // slope-dependent erosion (only where there is relief to erode)
        if (reliefHere > Hmax * 0.015 || mountain + upland + cliffShare > 0.08) {
          const e = 1500 / R,
            hE = macroH(norm([d[0] + east[0] * e, d[1] + east[1] * e, d[2] + east[2] * e])),
            hN = macroH(norm([d[0] + north[0] * e, d[1] + north[1] * e, d[2] + north[2] * e])),
            gE = (hE - macro) / e,
            gN = (hN - macro) / e;
          slope = Math.hypot(gE, gN) / R;
          gradE = gE / R;
          gradN = gN / R;
          const airless = pressure < 100 && !liquidSurface,
            gl = Math.max(glacial, glacierF),
            fl = fluvial * (1 - gl * 0.7),
            str = airless ? 0.22 : clamp(0.3 + 0.9 * fl + 0.7 * gl),
            shape = airless ? 'soft' : gl > fl ? 'u' : 'v',
            reliefE = Math.min(reliefHere, Hmax * 0.6) + Hmax * 0.04,
            amp0 = reliefE * 0.2 * str * smooth(0.002, 0.03, slope) * (1 - 0.6 * plateauShare);
          if (amp0 > 1)
            erosionM = erosion(
              d,
              east,
              north,
              gE,
              gN,
              amp0,
              R / (gl > fl ? 38e3 : 24e3),
              airless ? 2 : 5,
              shape,
              seed + 701,
            );
        }
        const amp = (Hmax * 0.016 * (0.35 + rug) + reliefHere * 0.12 * rug) * (1 - 0.5 * plateauShare),
          f0 = R / 42e3,
          mid = mix(
            fbm(d, f0, 5, seed + 77),
            ridged(d, f0, 5, seed + 78) * 1.4 - 0.55,
            sharp * clamp(mountain * 1.3 + 0.2) * (1 - glacierF * 0.6),
          ),
          fine = fbm(d, R / 2.6e3, 4, seed + 91);
        detailM = amp * mid + Hmax * 0.004 * (0.4 + rug) * fine;
        // ---- L3 high mountains: branched ridge network (ridged multifractal on warped gradient noise), concave valley floors, sharp
        // crests. Local relief scales with the height the L1/L2 structure gives this place; ridge spacing ~8 km at 1 g (real scale).
        {
          const gs0 = Math.sqrt(9.81 / g),
            wf = R / (15e3 * gs0),
            wa = (2.2e3 * gs0) / R,
            WX = noise(d[0] * wf + 5.2, d[1] * wf, d[2] * wf, seed + 71) * wa,
            WY = noise(d[0] * wf, d[1] * wf + 3.7, d[2] * wf, seed + 72) * wa,
            WZ = noise(d[0] * wf, d[1] * wf, d[2] * wf + 9.1, seed + 73) * wa;
          const above = Math.max(0, macro - Math.max(sl, 0)),
            mtn = clamp(mountain * 1.5) * smooth(Hmax * 0.03, Hmax * 0.15, reliefHere + above * 0.35);
          if (mtn > 0.01 && !ice) {
            const relLoc = Math.min(Hmax * 0.6, above * 0.42 + reliefHere * 0.25 + Hmax * 0.04),
              f0 = R / (8e3 * Math.sqrt(9.81 / g));
            let sum = 0,
              nrm = 0,
              a = 1,
              wgt = 1,
              f = f0;
            for (let o = 0; o < 6; o++) {
              const n =
                1 - Math.abs(gnoise((d[0] + WX) * f, (d[1] + WY) * f, (d[2] + WZ) * f, seed + 910 + o * 31));
              let v = n * n;
              v *= wgt;
              wgt = clamp(v * 1.6);
              sum += v * a;
              nrm += a;
              a *= 0.52;
              f *= 2.11;
            }
            const m = sum / nrm,
              shape = Math.pow(clamp(m * 1.25), 1.65);
            detailM = mix(detailM, relLoc * (shape - 0.32), mtn);
          }
          if (!ice) {
            const gs = Math.sqrt(9.81 / g);
            let L3 = 0,
              wsum = 0;
            // hill country (foothills, uplands, fault-block land): rounded hills ~3.5 km apart, saddles, concave valley floors
            const wH = clamp((slopeShare + upland * 0.8) * 1.6) * (1 - mtn);
            if (wH > 0.04) {
              const rel = Math.min(Hmax * 0.2, above * 0.32 + 150 * gs),
                hv = gfbmW(d, R / (3.2e3 * gs), 6, seed + 931, WX, WY, WZ, 0.53),
                ri = 1 - Math.abs(gfbmW(d, R / (6e3 * gs), 3, seed + 933, WX, WY, WZ)),
                m = clamp(0.5 + 0.7 * hv + 0.4 * (ri - 0.5));
              L3 += wH * rel * (Math.pow(m, 1.5) - 0.36);
              wsum += wH;
            }
            // plains and cratonic platform: gentle swells and dells of a few tens of metres (no flat sheets)
            const wP = clamp(plainShare * 1.4) * (1 - mtn) * (1 - clamp(wH));
            if (wP > 0.04) {
              const rel = clamp(above * 0.06, 8, Hmax * 0.02) + 12 * gs,
                pv = gfbmW(d, R / (9e3 * gs), 6, seed + 941, WX, WY, WZ, 0.42);
              L3 += wP * rel * pv;
              wsum += wP;
            }
            // plateaus, escarpments, mesas: resistant beds give terraced relief (risers over ~30 % of each step)
            const wT = clamp((plateauShare + cliffShare * 0.7) * 1.5) * (1 - mtn);
            if (wT > 0.04) {
              const rel = Math.min(Hmax * 0.08, 140 * gs + above * 0.05),
                bed = Math.max(25, rel / 4),
                tv = (gfbmW(d, R / (6e3 * gs), 4, seed + 951, WX, WY, WZ) * 0.5 + 0.5) * rel,
                k = Math.floor(tv / bed),
                fr = tv / bed - k,
                terr = (k + smooth(0.62, 0.92, fr)) * bed;
              L3 += wT * (terr - rel * 0.5);
              wsum += wT;
            }
            // volcanic plains and flanks: lobate flow fronts and pressure ridges, a few tens of metres
            const wV = clamp((lavaShare + volcShare) * 1.4) * (1 - mtn);
            if (wV > 0.04) {
              const fl = gfbmW(d, R / (2.5e3 * gs), 4, seed + 961, WX * 1.6, WY * 1.6, WZ * 1.6, 0.55),
                lobe = smooth(-0.08, 0.12, fl) * 0.7 + Math.pow(1 - Math.abs(fl), 6) * 0.3;
              L3 += wV * (18 + 30 * volc) * gs * (lobe - 0.45);
              wsum += wV;
            }
            if (wsum > 0.001) detailM = mix(detailM, L3 / wsum, Math.min(1, wsum));
          }
        }
        const base0 = macro + cr.h + detailM + erosionM;
        // fluvial valley networks in lowlands and plains (wide, shallow; floodplains near sea level)
        if (fluvial > 0.05) {
          const up = Math.max(0, base0 - sl),
            dw2 = warp([d[0] * 1.7 + 0.1, d[1] * 1.7 + 0.2, d[2] * 1.7 + 0.3]),
            v1 = Math.pow(1 - Math.abs(fbm(dw2, R / 110e3, 3, seed + 201)), 9),
            v2 = Math.pow(1 - Math.abs(fbm(dw, R / 26e3, 3, seed + 202)), 12),
            v3 = Math.pow(1 - Math.abs(fbm(d, R / 7e3, 2, seed + 203)), 14);
          procM -=
            fluvial *
            Math.min(up * 0.3, Hmax * 0.07) *
            (v1 * 0.65 + v2 * 0.45 + v3 * 0.25) *
            (1 - 0.5 * mountain);
          channelW = clamp(v1 * 0.5 + v2 * 0.6 + v3 * 0.4) * (up > 0 ? 1 : 0);
          if (up < Hmax * 0.03 && up > 0 && plainShare > 0.3)
            addZ('alluvial-plain', zs * plainShare * fluvial * (1 - smooth(Hmax * 0.01, Hmax * 0.03, up)));
        }
        // aeolian dune fields in dry, wind-swept plains: transverse crests with abundant sand, barchans with little sand
        if (aeolian > 0.35 && fluvial < 0.15 && pressure > 50 && plainShare > 0.2) {
          const sand =
            smooth(0.05, 0.35, fbm(d, R / 350e3, 2, seed + 301) + 0.15) *
            plainShare *
            (1 - smooth(0.75, 0.95, Math.abs(d[1])));
          if (sand > 0.02) {
            const lam =
                (R / (1200 + (1400 * ((seed >>> 5) % 100)) / 100)) *
                Math.pow(Math.max(0.01, pressure / 1e5), -0.12),
              ph = Math.atan2(d[2], d[0]) * lam + fbm(d, R / 18e3, 2, seed + 302) * 5,
              crest = Math.pow(1 - Math.abs(Math.sin(ph * PI)), 1.6),
              supply = smooth(0.2, 0.6, sand * (0.4 + sedProd));
            let duneH = (20 + 110 * sedProd) * crest * sand * supply;
            if (supply < 0.6) {
              const c = cell(d, lam * 1.3, seed + 303, 0.5 * sand);
              if (c.dist < 0.45) {
                const t = 1 - c.dist / 0.45;
                duneH += (15 + 40 * sedProd) * t * t * sand;
              }
            }
            procM += duneH;
            duneShare = sand;
          }
        }
        // volcanic small forms: lava-flow lobes, wrinkle ridges, cinder-cone fields
        if (lavaShare + upland * 0.5 > 0.1 && !ice) {
          const lv = lavaShare + upland * 0.4;
          procM +=
            22 * smooth(-0.03, 0.03, fbm(dw, R / 40e3, 3, seed + 521)) * lv +
            Hmax * 0.012 * Math.pow(1 - Math.abs(fbm(dw, R / 120e3, 3, seed + 401)), 14) * lavaShare;
          if (volc > 0.08) {
            const c = cell(d, R / 7e3, seed + 511, 0.35 * clamp(lv) * clamp(volc * 2)),
              rc = 0.22;
            if (c.dist < rc) {
              const r = c.dist / rc,
                Hc = Math.min(400, (110 + (120 * ((c.id >>> 4) % 100)) / 100) * Math.sqrt(9.81 / g));
              procM += Hc * (1 - r) * (1 - r * 0.15) - Hc * 0.35 * Math.max(0, 1 - r / 0.28);
              addZ('cinder-cone-field', zs * (1 - r) * 0.9);
            }
          }
        }
        // inselbergs / bornhardts rising from old plains (resistant cores left by long erosion)
        if (plainShare > 0.35 && age > 500 && !ice) {
          const c = cell(d, R / 38e3, seed + 541, 0.13),
            rc = 0.32;
          if (c.dist < rc) {
            const r = c.dist / rc,
              Hi = Math.min(600, Hmax * 0.045) * (0.5 + (0.5 * ((c.id >>> 3) % 100)) / 100);
            procM += Hi * Math.pow(1 - r * r, 1.7) * plainShare;
            if (r < 0.7) addZ('inselberg', zs * (1 - r) * plainShare);
          }
        }
        // beaches: wave action flattens the band just above sea level on gentle coasts
        if (liquidSurface && sl > -1e8) {
          const hs = base0 + procM - sl;
          if (hs > -25 && hs < 35)
            procM -= hs * 0.45 * (1 - smooth(0.01, 0.05, slope)) * (1 - Math.abs(hs) / 35);
        }
        procM +=
          Hmax *
          0.0012 *
          (1 - 0.6 * plateauShare) *
          (fbm(d, R / 650, 2, seed + 93) * 0.6 + (ridged(d, R / 900, 2, seed + 94) - 0.45) * 0.6);
        // glaciers above the snowline: ice cover smooths and thickens the valley floors
        if (glacierF > 0.02) {
          glacierM = glacierF * Math.min(400, 60 + reliefHere * 0.06);
          addZ(glacierF > 0.65 ? 'glacier' : 'snowfield', zs * glacierF * glacierF * 0.9);
        }
      }
      // polar ice from the surface ice inventory (rocky bodies only): thickest where the climate is coldest
      if (!ice) {
        const inv = surfaceIceM + (liquidSurface && liquid === 'water' ? gel * 0.022 : 0);
        if (inv > 0.5) {
          const y0 = clamp(0.5 - (271 - Tm) / Math.max(1, contrastK)),
            yc = Math.max(y0, 1 - Math.min(1 - y0, 0.16)),
            ay = Math.abs(d[1]);
          if (yc < 1 && ay > yc) {
            iceCapM =
              Math.min(3500, inv / (1 - yc)) *
              smooth(yc, Math.min(0.999, yc + 0.05), ay) *
              (plate ? smooth(0.45, 0.6, cont) : 1);
            // spiral troughs in thick caps without liquid (Mars polar layered deposits: katabatic winds + insolation)
            if (detail && iceCapM > 500 && !liquidSurface) {
              const th = Math.atan2(d[2], d[0]),
                rp = (1 - ay) / (1 - yc),
                tr = Math.pow(
                  Math.max(
                    0,
                    Math.sin(th * 2.2 + rp * 14 * Math.sign(d[1]) + fbm(d, R / 200e3, 2, seed + 601) * 2),
                  ),
                  6,
                );
              iceCapM -= Math.min(600, iceCapM * 0.25) * tr * smooth(0.1, 0.4, rp);
              addZ('polar-layered-deposit', zs * 0.6);
            }
          }
        }
      }
      if (iceCapM > 30) zoneW.set('ice-sheet', (zoneW.get('ice-sheet') || 0) + zs * clamp(iceCapM / 300));
      if (duneShare > 0.15) zoneW.set('dune-field', (zoneW.get('dune-field') || 0) + zs * duneShare);
      const raw = macro + cr.h + detailM + erosionM + procM + iceCapM + glacierM,
        heightM =
          raw >= 0 ? Hmax * Math.tanh(raw / Hmax) : -limits.depthMax * Math.tanh(-raw / limits.depthMax);
      // hierarchy weights
      const l0Weights = domains
        .map((x, i) => ({
          id: x.id,
          archetypeId: x.archetypeId,
          name: x.name,
          family: x.family,
          weight: w0[i],
        }))
        .filter((x) => x.weight > 0.002)
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 4);
      const rs = rows.reduce((a, x) => a + x.w, 0) || 1,
        l1Weights = rows
          .map((x) => ({
            id: x.p.id,
            archetypeId: x.p.archetypeId,
            name: x.p.name,
            parentDomainId: x.p.parentDomainId,
            kind: x.p.kind,
            weight: x.w / rs,
          }))
          .filter((x) => x.weight > 0.002)
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 5);
      const zl2 = [...zoneW.entries()],
        zs2 = zl2.reduce((a, x) => a + x[1], 0) || 1,
        l2Weights = zl2
          .map(([id, w]) => ({ id, name: zoneName(id), kind: zoneKind(id), weight: w / zs2 }))
          .filter((x) => x.weight > 0.003)
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 6);
      if (cr.best && cr.best.diameterM > Math.max(5000, R * 0.004)) {
        const k = clamp(1.15 - cr.best.r);
        l2Weights.unshift({
          id: cr.best.r < 0.6 ? 'crater-floor' : 'rim-zone',
          name: cr.best.r < 0.6 ? 'Kraterboden' : 'Kraterrand',
          kind: 'impact',
          weight: k,
        });
        const s2 = l2Weights.reduce((a, x) => a + x.weight, 0);
        l2Weights.forEach((x) => (x.weight /= s2));
        l2Weights.sort((a, b) => b.weight - a.weight);
      }
      if (!l1Weights.length)
        l1Weights.push({
          id: l0Weights[0].id + ':interior',
          archetypeId: l0Weights[0].archetypeId,
          name: l0Weights[0].name,
          parentDomainId: l0Weights[0].id,
          kind: 'interior',
          weight: 1,
        });
      return {
        heightM,
        l0M,
        l1M,
        l2M: l2M + cr.h + procM + erosionM,
        erosionM,
        glacierM,
        iceCapM,
        slope,
        gradE,
        gradN,
        channelW,
        continentality: plate ? cont : null,
        detailM,
        craterM: cr.h,
        l0Weights,
        l1Weights,
        l2Weights,
        boundaryRad: l0.boundary,
        ruggedness: rug,
        mountainShare: mountain,
        valleyShare: valley,
        crater: cr,
        limits,
      };
    }
    // ---- Biome authority (R5): B0 climate zone → B1 biome (child of the L2 zone) → B2 micro-habitats --------------------------
    // A biome is the near-surface expression of a geological region under its climate and water; mineral only here
    // (no flora without a biosphere model). Climate: analytic estimate (latitude, lapse rate, Hadley cells, continentality)
    // until the WetterSim climatology arrives in ctx.env.clim; drainage, basins and wetness from ctx.env.hydro.
    // Every class: slot mix [rock, fines, gravel, ice] for the surface shader, a German name and a colour rule.
    const BIOMES = {
      ExposedBedrock: [0.85, 0.05, 0.1, 0],
      FracturedRock: [0.65, 0.05, 0.3, 0],
      TalusSlope: [0.35, 0.1, 0.55, 0],
      RegolithPlain: [0.15, 0.7, 0.15, 0],
      MineralSedimentPlain: [0.05, 0.85, 0.1, 0],
      OrganicSedimentPlain: [0.05, 0.9, 0.05, 0],
      DuneField: [0, 0.97, 0.03, 0],
      ChannelBed: [0.15, 0.35, 0.5, 0],
      ShoreDeposit: [0.05, 0.6, 0.35, 0],
      SubmergedFloor: [0.05, 0.85, 0.1, 0],
      FreshLava: [0.9, 0, 0.1, 0],
      WeatheredBasalt: [0.55, 0.3, 0.15, 0],
      CraterEjecta: [0.3, 0.3, 0.4, 0],
      ImpactBasinFloor: [0.25, 0.6, 0.15, 0],
      FrostedGround: [0.15, 0.4, 0.15, 0.3],
      IceSheet: [0, 0.05, 0, 0.95],
      BrokenIce: [0.05, 0.05, 0.15, 0.75],
      VolatileIcePlain: [0, 0.15, 0, 0.85],
      DryCanyonFloor: [0.2, 0.45, 0.35, 0],
      WetValleyFloor: [0.05, 0.7, 0.25, 0],
      AridCliff: [0.9, 0, 0.1, 0],
      ColdShadowSlope: [0.6, 0.05, 0.15, 0.2],
      AlpineRock: [0.75, 0.05, 0.2, 0],
      HydrothermalSurface: [0.4, 0.45, 0.15, 0],
      DesertPavement: [0.2, 0.35, 0.45, 0],
      SaltPan: [0, 0.95, 0.05, 0],
      LakeBed: [0, 0.9, 0.1, 0],
      FloodPlain: [0, 0.8, 0.2, 0],
      AlluvialFan: [0.15, 0.35, 0.5, 0],
      WeatheredSoil: [0.04, 0.86, 0.1, 0],
      Laterite: [0.04, 0.88, 0.08, 0],
      SemiAridSoil: [0.1, 0.7, 0.2, 0],
      LoessPlain: [0, 0.95, 0.05, 0],
      PatternedGround: [0.1, 0.45, 0.35, 0.1],
      Moraine: [0.3, 0.25, 0.45, 0],
      SnowField: [0, 0, 0.05, 0.95],
      BlockField: [0.6, 0.05, 0.35, 0],
      MudFlat: [0, 0.95, 0.05, 0],
      AshPlain: [0.05, 0.75, 0.2, 0],
      BakedPlain: [0.35, 0.45, 0.2, 0],
    };
    const BNAME = {
      ExposedBedrock: 'Anstehender Fels',
      FracturedRock: 'Zerklüfteter Fels',
      TalusSlope: 'Schutthalde',
      RegolithPlain: 'Regolithebene',
      MineralSedimentPlain: 'Mineralische Sedimentebene',
      OrganicSedimentPlain: 'Organische Sedimentebene',
      DuneField: 'Dünenfeld',
      ChannelBed: 'Gerinnebett / Kiesbank',
      ShoreDeposit: 'Küstensediment',
      SubmergedFloor: 'Meeresboden',
      FreshLava: 'Frische Lava',
      WeatheredBasalt: 'Verwitterter Basalt',
      CraterEjecta: 'Kraterauswurf',
      ImpactBasinFloor: 'Impaktbeckenboden',
      FrostedGround: 'Bereifter Boden',
      IceSheet: 'Eisschild',
      BrokenIce: 'Bruchschollen-Eis',
      VolatileIcePlain: 'Flüchtiges Eis',
      DryCanyonFloor: 'Trockener Canyonboden',
      WetValleyFloor: 'Feuchter Talboden',
      AridCliff: 'Trockene Felswand',
      ColdShadowSlope: 'Kalter Schattenhang',
      AlpineRock: 'Hochgebirgsfels',
      HydrothermalSurface: 'Hydrothermalfeld',
      DesertPavement: 'Wüstenpflaster',
      SaltPan: 'Salzpfanne',
      LakeBed: 'Seebecken',
      FloodPlain: 'Schwemmebene',
      AlluvialFan: 'Schwemmfächer',
      WeatheredSoil: 'Verwitterungsboden',
      Laterite: 'Laterit (rote Verwitterung)',
      SemiAridSoil: 'Trockenboden',
      LoessPlain: 'Lössebene',
      PatternedGround: 'Frostmusterboden',
      Moraine: 'Moräne',
      SnowField: 'Schneefeld / Firn',
      BlockField: 'Blockfeld',
      MudFlat: 'Watt / Schlickfläche',
      AshPlain: 'Ascheboden',
      BakedPlain: 'Hitzeebene',
    };
    // Linear reflectance analogues (Bond-albedo scale) per biome; substrate chemistry tints them.
    const oxid = clamp(auth.oxidation != null ? +auth.oxidation : 0.2),
      mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
      scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
    const rust = (c) => mixc(c, [0.34, 0.18, 0.09], oxid * 0.8);
    const bedrock = rust(mixc([0.31, 0.29, 0.26], [0.085, 0.085, 0.09], mafic)),
      regolith = rust(
        pressure < 100
          ? mixc([0.17, 0.16, 0.15], [0.075, 0.072, 0.07], mafic)
          : mixc([0.24, 0.21, 0.17], [0.11, 0.1, 0.09], mafic),
      ),
      sand = rust(mixc([0.46, 0.38, 0.26], [0.11, 0.1, 0.095], Math.max(0, mafic - 0.3) * 1.4));
    const oldIce = clamp(age / 4500) * (ice ? 0.6 : 0.3),
      iceC = mixc([0.82, 0.86, 0.9], [0.42, 0.38, 0.33], oldIce);
    const BCOL = {
      ExposedBedrock: bedrock,
      FracturedRock: scl(bedrock, 0.9),
      TalusSlope: scl(bedrock, 1.08),
      RegolithPlain: regolith,
      MineralSedimentPlain: rust([0.34, 0.29, 0.22]),
      OrganicSedimentPlain: [0.11, 0.075, 0.045],
      DuneField: sand,
      ChannelBed: rust([0.25, 0.22, 0.18]),
      ShoreDeposit: mixc(sand, [0.6, 0.55, 0.45], 0.4),
      SubmergedFloor: [0.2, 0.18, 0.15],
      FreshLava: [0.04, 0.04, 0.045],
      WeatheredBasalt: rust([0.11, 0.1, 0.095]),
      CraterEjecta: scl(ice ? iceC : regolith, 1.45),
      ImpactBasinFloor: ice ? scl(iceC, 0.85) : mixc(regolith, [0.07, 0.07, 0.07], volc),
      FrostedGround: [0.62, 0.64, 0.67],
      IceSheet: ice ? iceC : [0.8, 0.84, 0.88],
      BrokenIce: ice ? scl(iceC, 0.8) : [0.55, 0.62, 0.66],
      VolatileIcePlain: [0.74, 0.7, 0.62],
      DryCanyonFloor: rust([0.3, 0.25, 0.19]),
      WetValleyFloor: [0.16, 0.14, 0.105],
      AridCliff: bedrock,
      ColdShadowSlope: mixc(bedrock, [0.6, 0.63, 0.66], 0.35),
      AlpineRock: scl(bedrock, 1.05),
      HydrothermalSurface: [0.46, 0.39, 0.24],
      DesertPavement: rust(mixc(scl(bedrock, 0.8), [0.19, 0.13, 0.08], 0.45)),
      SaltPan: [0.78, 0.76, 0.72],
      LakeBed: [0.17, 0.16, 0.135],
      FloodPlain: [0.22, 0.19, 0.15],
      AlluvialFan: rust(mixc(bedrock, [0.4, 0.34, 0.26], 0.5)),
      WeatheredSoil: rust([0.24, 0.19, 0.14]),
      Laterite: [0.4, 0.19, 0.1],
      SemiAridSoil: rust([0.4, 0.34, 0.25]),
      LoessPlain: [0.5, 0.43, 0.31],
      PatternedGround: mixc(bedrock, [0.34, 0.33, 0.31], 0.6),
      Moraine: scl(mixc(bedrock, [0.4, 0.4, 0.39], 0.4), 1.1),
      SnowField: [0.86, 0.88, 0.92],
      BlockField: scl(bedrock, 0.95),
      MudFlat: [0.16, 0.145, 0.12],
      AshPlain: [0.12, 0.11, 0.1],
      BakedPlain: rust([0.36, 0.28, 0.21]),
    };
    // phase reference of the surface liquid (or of water frost on dry worlds) and the planet's thermal inertia
    const Tf = liquid === 'methane' ? 90.7 : 273.15,
      inertia = pressure < 100 ? 3 : clamp(Math.pow(1e5 / pressure, 0.3), 0.4, 2.5);
    const ZT = [
        ['Dauerfrost', 'frost'],
        ['Kalt (saisonaler Frost)', 'cold'],
        ['Kühl', 'cool'],
        ['Gemäßigt', 'temperate'],
        ['Warm', 'warm'],
        ['Heiß', 'hot'],
        ['Glutheiß', 'hothouse'],
      ],
      ZM = {
        hyperarid: 'hyperarid',
        arid: 'arid',
        semiarid: 'semiarid',
        subhumid: 'subhumid',
        humid: 'humid',
        dry: 'ohne Flüssigkeit',
      };
    const envTmp = [0, 0, 0, 0],
      envTmp2 = [0, 0, 0, 0],
      envTmp3 = [0, 0, 0, 0],
      envH = [0, 0, 0, 0];
    // climate at a point: annual mean / cold / warm-season temperature, precipitation and evaporation demand (mm/day)
    function climateAt(d, s, ctx) {
      const env = ctx.env,
        lat = Math.asin(clamp(d[1], -1, 1)),
        al = Math.abs(lat),
        pl = ctx.planet || {},
        tilt = (Math.abs(+pl.tilt || 0) * PI) / 180,
        rot = Math.max(3600, +pl.rot || 86400);
      const E = globalThis.PlanetEnvironment;
      let T = Number(s.temperatureK) || Tm,
        P = 0,
        snow = 0,
        frost = 0,
        wind = [0, 0],
        dT = 5 * inertia,
        src = 'Schätzung',
        cont = liquidSurface ? 0.5 : 1,
        hy = null;
      if (env && env.hydro && E) {
        E.at(env.hydro, d, envH);
        hy = {
          acc: envH[0],
          basin: envH[1],
          wet: envH[2],
          distKm: envH[3],
          river: envH[0] >= (env.hydro.riverThreshold || 9),
        };
        cont = clamp(envH[3] / 1500);
      }
      if (env && env.clim && E) {
        const A = E.at(env.clim.a, d, envTmp),
          B = E.at(env.clim.b, d, envTmp2),
          Cc = E.at(env.clim.c, d, envTmp3);
        // model surface temperature at the model's smooth terrain, moved to the true height with the planet's lapse rate
        T = A[0] - lapse * ((Number(s.heightM) || 0) - Cc[1] * 1000);
        dT = Math.max(1, (A[2] - A[1]) * 0.5);
        P = Math.max(0, A[3]);
        snow = B[0];
        frost = B[1];
        wind = [B[2], B[3]];
        src = 'WetterSim-Klimatologie';
        // orographic enhancement where the fine terrain rises above the model grid
        P *= clamp(1 + ((Number(s.heightM) || 0) - Cc[1] * 1000) / 2500, 0.5, 2.5);
      } else if (liquidSurface && pressure >= 100) {
        const phiH = clamp(0.52 * Math.pow(rot / 86400, 0.35), 0.25, 1.45),
          band =
            1.6 * Math.exp(-Math.pow(al / 0.17, 2)) +
            0.25 -
            0.95 * Math.exp(-Math.pow((al - phiH) / 0.16, 2)) +
            0.75 * Math.exp(-Math.pow((al - phiH - 0.45) / 0.28, 2)) -
            0.3 * smooth(1.1, 1.4, al);
        const cc = liquid === 'water' ? Math.exp(0.06 * (T - 288)) : 1;
        P =
          Math.max(0.04, band) *
          2.6 *
          cc *
          atmN *
          (hy ? 0.35 + 0.65 * Math.exp(-hy.distKm / 1400) : 1) *
          clamp(gel / 300, 0.2, 1);
      }
      const tiltF = clamp(Math.sin(tilt) / 0.397, 0, 3),
        As = tiltF * (2 + 18 * Math.abs(Math.sin(lat))) * (0.35 + 0.65 * cont) * inertia;
      const Tcold = T - As,
        Twarm = T + As,
        PET = Math.max(0.03, (T - Tf + 4) * 0.15 * (liquid === 'methane' ? 0.35 : 1)),
        AI = liquidSurface ? P / PET : 0;
      if (src === 'Schätzung') {
        snow = liquidSurface ? smooth(Tf + 2, Tf - 6, T - As * 0.5) : 0;
        frost = Twarm < Tf ? 1 : Tcold > Tf ? 0 : Math.acos(clamp((T - Tf) / Math.max(0.1, As), -1, 1)) / PI;
      } else
        frost = Math.max(
          frost,
          Twarm < Tf ? 1 : Tcold > Tf ? 0 : Math.acos(clamp((T - Tf) / Math.max(0.1, As), -1, 1)) / PI,
        );
      return { T, Tcold, Twarm, dT, P, PET, AI, snow, frost, wind, cont, hy, src };
    }
    function zoneOf(c) {
      const t =
        c.Twarm < Tf
          ? 0
          : c.T < Tf
            ? 1
            : c.T < Tf + 10
              ? 2
              : c.T < Tf + 20
                ? 3
                : c.T < Tf + 32
                  ? 4
                  : c.T < Tf + 120
                    ? 5
                    : 6;
      const m = !liquidSurface
        ? 'dry'
        : c.AI < 0.05
          ? 'hyperarid'
          : c.AI < 0.2
            ? 'arid'
            : c.AI < 0.5
              ? 'semiarid'
              : c.AI < 1
                ? 'subhumid'
                : 'humid';
      return {
        id: pressure < 100 ? 'airless' : ZT[t][1] + '-' + m,
        name: pressure < 100 ? 'Luftlos' : ZT[t][0] + ' · ' + ZM[m],
        thermal: ZT[t][1],
        moisture: m,
      };
    }
    // ---- Biosphere (R5 BS4): life only where the planet allows it. Liquid surface water, a breathable-pressure range and a temperate
    // climate are required; the biosphere's complexity grows with the age of the planet (microbial mats -> moss/lichen -> grass/shrubs
    // -> forests). A builder lock (biosphere.level) overrides the automatic level. Plant pigment follows the stellar spectrum:
    // G stars green, K stars olive, M dwarfs near black (absorbing the whole visible band), F stars yellow-green.
    const biosphere = (() => {
      const lock = auth.biosphere && Number.isFinite(+auth.biosphere.level) ? +auth.biosphere.level : null;
      const water = liquid === 'water' && liquidSurface,
        hab = water
          ? smooth(232, 262, Tm) *
            (1 - smooth(318, 342, Tm)) *
            smooth(1500, 15000, pressure) *
            (1 - smooth(2e6, 8e6, pressure))
          : 0;
      const ageL = age > 3500 ? 4 : age > 2000 ? 3 : age > 1000 ? 2 : age > 400 ? 1 : 0,
        jit = (hash32(seed, 'biosphere') % 1000) / 1000;
      let level =
        lock != null
          ? Math.max(0, Math.min(4, Math.round(lock)))
          : hab < 0.05
            ? 0
            : Math.max(0, Math.min(ageL, Math.floor(hab * 4.6 + jit * 0.8)));
      return {
        level,
        habitability: +hab.toFixed(2),
        locked: lock != null,
        name: [
          'keine Biosphäre',
          'mikrobielle Krusten',
          'Moos- und Flechtendecken',
          'Gräser und Sträucher',
          'Wälder',
        ][level],
      };
    })();
    function pigmentFor(teff) {
      const t = clamp((teff - 3000) / 3800),
        G = [0.07, 0.15, 0.045],
        K = [0.075, 0.1, 0.04],
        M = [0.045, 0.03, 0.035],
        F = [0.11, 0.15, 0.06];
      return t < 0.4
        ? mixc(M, K, t / 0.4)
        : t < 0.72
          ? mixc(K, G, (t - 0.4) / 0.32)
          : mixc(G, F, (t - 0.72) / 0.28);
    }
    const env_riverT = (ctx) => ctx && ctx.env && ctx.env.hydro && ctx.env.hydro.riverThreshold;
    function biome(s, ctx = {}) {
      const d = ctx.dir ? norm(ctx.dir) : null,
        cl = d
          ? climateAt(d, s, ctx)
          : {
              T: Number(s.temperatureK) || Tm,
              Tcold: Tm,
              Twarm: Tm,
              P: 0,
              PET: 1,
              AI: 0,
              snow: 0,
              frost: 0,
              wind: [0, 0],
              cont: 1,
              hy: null,
              src: 'Schätzung',
            };
      const T = cl.T,
        sub = Math.max(0, Number(ctx.liquidDepthM) || 0),
        hs = (Number(s.heightM) || 0) - (Number(ctx.seaLevelM) || 0),
        frozen = cl.Twarm < Tf - 1,
        permafrost = T < Tf - 2,
        iceWorld = ice,
        z = s.regionL2 || [],
        W = {},
        add = (k, v) => {
          if (v > 0) W[k] = (W[k] || 0) + v;
        };
      const slope = clamp(Number(s.regionSlope) || Number(ctx.slope) || 0, 0, 3),
        steep = clamp(slope / 0.9),
        hy = cl.hy,
        zone = zoneOf(cl),
        m = zone.moisture,
        hot = T > Tf + 20,
        cold = T < Tf + 4;
      const humid = m === 'humid' || m === 'subhumid',
        arid = m === 'arid' || m === 'hyperarid',
        water = liquid === 'water',
        reasons = [];
      if (sub > 0) {
        add('SubmergedFloor', 1);
        if (sub < 40) add('ShoreDeposit', 1 - sub / 40);
      } else {
        if (liquidSurface && ctx.seaLevelM != null && hs >= 0 && hs < 35) {
          const q = 1 - hs / 35;
          if (water && humid && slope < 0.02 && hs < 6)
            (add('MudFlat', q * 0.6), add('ShoreDeposit', q * 0.4));
          else add('ShoreDeposit', q);
        }
        // the generic lowland surface of this climate (used by plains and as cover on gentle relief)
        const plainMix = (q) => {
          if (pressure < 100) return add('RegolithPlain', q);
          if (!liquidSurface) {
            if (T > Tf + 120) return add('BakedPlain', q);
            if (aeolian > 0.5 && (s.sedimentM || 0) > 2) (add('DuneField', q * 0.5), (q *= 0.5));
            return (add('DesertPavement', q * 0.4), add('MineralSedimentPlain', q * 0.6));
          }
          if (liquid === 'methane') return add('OrganicSedimentPlain', q);
          if (permafrost)
            return arid
              ? (add('DesertPavement', q * 0.5), add('LoessPlain', q * 0.5))
              : add('PatternedGround', q);
          if (m === 'hyperarid') {
            if (aeolian > 0.3 && (s.sedimentM || 0) > 1) (add('DuneField', q * 0.45), (q *= 0.55));
            return add('DesertPavement', q);
          }
          if (m === 'arid')
            return (
              add('DesertPavement', q * 0.45),
              add('SemiAridSoil', q * 0.3),
              add('MineralSedimentPlain', q * 0.25)
            );
          if (m === 'semiarid')
            return (add('SemiAridSoil', q * 0.7), add(cold ? 'LoessPlain' : 'MineralSedimentPlain', q * 0.3));
          return add(hot ? 'Laterite' : 'WeatheredSoil', q);
        };
        for (const x of z) {
          const q = x.weight,
            k = x.kind,
            id = x.id;
          if (iceWorld) {
            if (id === 'chaos-ice-terrain') add('BrokenIce', q);
            else if (k === 'ice' || k === 'plain')
              add(auth.material === 'nitrogenIce' ? 'VolatileIcePlain' : 'IceSheet', q);
            else if (k === 'impact')
              add(id === 'ejecta-blanket' || id === 'rim-zone' ? 'CraterEjecta' : 'IceSheet', q);
            else (add('BrokenIce', q * 0.5), add('IceSheet', q * 0.5));
            continue;
          }
          if (k === 'icesheet') {
            add('IceSheet', q);
            continue;
          }
          if (k === 'seafloor' || k === 'shelf') {
            add('MineralSedimentPlain', q);
            continue;
          }
          if (k === 'dune') {
            add('DuneField', q);
            continue;
          }
          if (k === 'plateau') {
            if (pressure < 100) (add('RegolithPlain', q * 0.6), add('ExposedBedrock', q * 0.4));
            else if (permafrost) (add('BlockField', q * 0.5), add('ExposedBedrock', q * 0.5));
            else (add('ExposedBedrock', q * 0.55), plainMix(q * 0.45));
            continue;
          }
          if (k === 'cliff') {
            add(arid || !liquidSurface ? 'AridCliff' : 'ExposedBedrock', q * 0.7);
            add('TalusSlope', q * 0.3);
            continue;
          }
          if (k === 'upland') {
            add(permafrost ? 'BlockField' : 'ExposedBedrock', q * 0.45);
            add('TalusSlope', q * 0.2);
            plainMix(q * 0.35);
            continue;
          }
          if (k === 'mountain') {
            const alpine = pressure > 500 && (frozen || cl.Twarm < Tf + 8);
            add(alpine ? 'AlpineRock' : arid ? 'AridCliff' : 'ExposedBedrock', q * (1 - steep * 0.4));
            if (alpine && cl.P > 0.3 && ((s.regionGlacierM || 0) > 0 || cl.Twarm < Tf + 4))
              add('Moraine', q * 0.25);
            add(
              Math.abs(Math.asin(clamp(d ? d[1] : 0, -1, 1))) > 0.9 && T < 250
                ? 'ColdShadowSlope'
                : 'TalusSlope',
              q * steep * 0.4,
            );
          } else if (k === 'slope') {
            add('TalusSlope', q * 0.45);
            if (arid && liquidSurface) (add('AlluvialFan', q * 0.35), plainMix(q * 0.2));
            else plainMix(q * 0.55);
          } else if (k === 'scarp' || k === 'fault')
            (add('FracturedRock', q * 0.75), add('TalusSlope', q * 0.25));
          else if (k === 'rift' || k === 'valley') {
            const wetV = liquidSurface && (fluvial > 0.15 || cl.AI > 0.5 || (hy && hy.wet > 0.6));
            add(
              wetV ? (hy && hy.river && slope < 0.05 ? 'FloodPlain' : 'WetValleyFloor') : 'DryCanyonFloor',
              q,
            );
          } else if (k === 'volcanic' || k === 'lava') {
            const fresh = volc > 0.35 && s.ageMa < 800;
            add(fresh ? 'FreshLava' : humid && liquidSurface ? 'AshPlain' : 'WeatheredBasalt', q);
            if (id === 'caldera' && liquidSurface && water) add('HydrothermalSurface', q * 0.6);
          } else if (k === 'impact')
            add(id === 'crater-floor' || id === 'mare-fill' ? 'ImpactBasinFloor' : 'CraterEjecta', q);
          else plainMix(q);
        }
        // water: rivers, flood plains and closed basins (salt pans where evaporation wins, lake beds where inflow wins)
        if (hy && liquidSurface && pressure >= 100) {
          if (hy.basin > 15 && slope < 0.08) {
            const b = smooth(15, 120, hy.basin);
            add(cl.AI < 0.35 ? 'SaltPan' : 'LakeBed', b * 1.5);
            reasons.push('geschlossenes Becken ' + Math.round(hy.basin) + ' m');
          }
          if (hy.river && slope < 0.06 && !permafrost) {
            add(arid ? 'ChannelBed' : 'FloodPlain', 0.6);
            reasons.push('Hauptabfluss');
          }
        }
        if (frozen && !iceWorld && (+auth.iceFraction > 0.02 || liquidSurface) && pressure > 1) {
          const f = clamp((Tf - 1 - cl.Twarm) / 20 + 0.25);
          for (const k of Object.keys(W)) W[k] *= 1 - f * 0.7;
          add(liquidSurface && cl.Twarm < Tf - 15 && cl.P > 0.05 ? 'IceSheet' : 'FrostedGround', f);
          reasons.push('Dauerfrost');
        }
        if (s.domain === 'channel') add('ChannelBed', 0.8);
        if ((s.craterEjectaWeight || 0) > 0.2) add('CraterEjecta', s.craterEjectaWeight * 0.6);
      }
      let b1 = Object.entries(W).map(([id, w]) => ({ id, weight: w }));
      if (!b1.length) b1 = [{ id: 'RegolithPlain', weight: 1 }];
      {
        const t = b1.reduce((a, x) => a + x.weight, 0);
        b1.forEach((x) => (x.weight /= t));
        b1.sort((a, b) => b.weight - a.weight);
        b1 = b1.slice(0, 5);
      }
      // ---- B2 micro-habitats: local position inside the biome (slope, sun exposure, cold air, water, wind) ----------------------
      const b2 = [];
      if (sub <= 0 && !iceWorld) {
        const g = s.regionGrad || [0, 0],
          gm = Math.hypot(g[0], g[1]),
          lat = d ? Math.asin(clamp(d[1], -1, 1)) : 0;
        // slopes facing the equator are warmer, poleward slopes keep snow and frost (downhill direction = -gradient)
        const facing = gm > 1e-6 ? (g[1] / gm) * Math.sign(lat || 1) : 0,
          sunK = 7 * Math.min(1, slope) * facing,
          rockish = clamp(
            (s.regionMountainShare || 0) * 1.3 +
              z.reduce(
                (a, x) =>
                  a +
                  (x.kind === 'cliff' || x.kind === 'plateau' || x.kind === 'upland' || x.kind === 'scarp'
                    ? x.weight
                    : 0),
                0,
              ),
          );
        const mic = (id, w) => {
          if (w > 0.02) b2.push({ id, weight: w });
        };
        if (liquidSurface && pressure >= 100 && cl.P > 0.05)
          mic('SnowField', smooth(Tf + 1.5, Tf - 3, cl.Twarm - sunK) * (1 - smooth(0.55, 0.95, slope)) * 0.9);
        mic('AridCliff', smooth(0.65, 1.1, slope) * 0.9);
        mic('TalusSlope', smooth(0.22, 0.42, slope) * (1 - smooth(0.7, 1, slope)) * rockish * 0.7);
        if (pressure >= 100 && liquidSurface)
          mic(
            'BlockField',
            (1 - Math.abs(cl.frost - 0.45) * 2.2) * (1 - smooth(0.1, 0.3, slope)) * rockish * 0.6,
          );
        if (hy && liquidSurface && humid)
          mic('WetValleyFloor', smooth(0.6, 0.85, hy.wet) * (1 - smooth(0.04, 0.12, slope)) * 0.6);
        const ch = Number(s.regionChannel) || 0,
          flow = hy
            ? smooth((env_riverT(ctx) || 5) - 2, (env_riverT(ctx) || 5) - 0.5, hy.acc)
            : smooth(0.4, 1, fluvial);
        if (ch > 0 && liquidSurface)
          mic(
            arid ? 'ChannelBed' : 'FloodPlain',
            smooth(0.6, 0.92, ch) * flow * (1 - smooth(0.06, 0.15, slope)) * 0.6,
          );
        if (aeolian > 0.3 && arid && (s.sedimentM || 0) > 1)
          mic('DuneField', (1 - smooth(0.03, 0.1, slope)) * smooth(0.3, 0.8, aeolian) * 0.35);
        b2.sort((a, b) => b.weight - a.weight);
        b2.length = Math.min(b2.length, 3);
        const sm2 = b2.reduce((a, x) => a + x.weight, 0);
        if (sm2 > 0.85) b2.forEach((x) => (x.weight *= 0.85 / sm2));
      }
      const keep = 1 - b2.reduce((a, x) => a + x.weight, 0);
      let list = b1.map((x) => ({ id: x.id, weight: x.weight * keep }));
      for (const x of b2) {
        const e = list.find((y) => y.id === x.id);
        if (e) e.weight += x.weight;
        else list.push({ id: x.id, weight: x.weight });
      }
      list.sort((a, b) => b.weight - a.weight);
      list = list.slice(0, 4);
      {
        const t = list.reduce((a, x) => a + x.weight, 0) || 1;
        list.forEach((x) => (x.weight /= t));
      }
      if ((s.iceCapM || 0) > 30 && sub <= 0) {
        list.unshift({ id: 'IceSheet', weight: clamp(s.iceCapM / 200) });
        const t2 = list.reduce((a, x) => a + x.weight, 0);
        list.forEach((x) => (x.weight /= t2));
        list = list.slice(0, 4);
      }
      const slots = [0, 0, 0, 0];
      for (const x of list) {
        const mm = BIOMES[x.id] || BIOMES.RegolithPlain;
        for (let i = 0; i < 4; i++) slots[i] += x.weight * mm[i];
      }
      const color = [0, 0, 0];
      for (const x of list) {
        const c = BCOL[x.id] || regolith;
        for (let i = 0; i < 3; i++) color[i] += x.weight * c[i];
      }
      // moisture darkens fines, aridity bleaches and reddens exposed fines (weathering rind, not a new mineral inventory)
      if (liquidSurface && pressure >= 100 && sub <= 0) {
        const f = slots[1] + slots[2] * 0.5,
          wetD = clamp(cl.AI / 2) * 0.22 * f,
          dry = arid ? 0.1 * f : 0;
        for (let i = 0; i < 3; i++) color[i] *= 1 - wetD + dry * [0.9, 0.45, 0.1][i];
      }
      const cliffW = z.reduce((a, x) => a + (x.kind === 'cliff' || x.kind === 'plateau' ? x.weight : 0), 0);
      if (cliffW > 0.05 && !ice) {
        const band =
            0.5 +
            0.5 *
              Math.sin(
                ((Number(s.heightM) || 0) / (55 + (45 * ((seed >>> 7) % 10)) / 10)) * 2 * PI +
                  Math.sin((Number(s.heightM) || 0) / 23),
              ),
          tint = [1.18, 0.96, 0.78];
        for (let i = 0; i < 3; i++)
          color[i] *= 1 + (tint[i] - 1) * band * cliffW * 0.7 - 0.12 * (1 - band) * cliffW;
      }
      // ---- Surface layer model (R6): bedrock lithology -> weathering rind -> loose material by grain class -> cover ------------------
      // Bedrock belongs to the geology, not to the biome: mafic crust and lava zones -> basalt, sedimentary lowlands/plateaus/cliffs ->
      // layered rock, orogenic cores -> crystalline, airless or impact-gardened ground -> breccia/regolith. Loose material and cover come
      // from the biome mix; gravel and talus are made of the local bedrock (shader tints them with the rock colour).
      const kinds = {};
      for (const x of z) kinds[x.kind] = (kinds[x.kind] || 0) + x.weight;
      const lavaS = (kinds.lava || 0) + (kinds.volcanic || 0),
        sedS =
          (kinds.plain || 0) +
          (kinds.plateau || 0) +
          (kinds.cliff || 0) +
          (kinds.valley || 0) +
          (kinds.seafloor || 0) +
          (kinds.shelf || 0) +
          (kinds.slope || 0) * 0.5,
        orS =
          (kinds.mountain || 0) + (kinds.scarp || 0) + (kinds.upland || 0) * 0.5 + (kinds.fault || 0) * 0.5,
        impS = kinds.impact || 0;
      const lith = [
        (1 - mafic) * 0.45 + orS * 1.3,
        sedS * (0.25 + 1.6 * sedProd) * (pressure >= 100 ? 1 : 0.25),
        clamp(mafic * 1.5 - 0.45) + lavaS * 1.6 + ((s.lavaM || 0) > 1 ? 1 : 0),
        pressure < 100 ? 1 + impS : impS * 0.7,
      ];
      {
        const t = lith.reduce((a, v) => a + v, 0) || 1;
        for (let i = 0; i < 4; i++) lith[i] /= t;
      }
      // grain classes per biome: [boulders/talus, gravel, sand, fines (silt, clay, soil)]
      const LOOSE = {
        TalusSlope: [0.85, 0.15, 0, 0],
        Moraine: [0.45, 0.4, 0.1, 0.05],
        BlockField: [1, 0, 0, 0],
        ExposedBedrock: [0.55, 0.3, 0.1, 0.05],
        AlpineRock: [0.65, 0.3, 0.05, 0],
        AridCliff: [0.65, 0.25, 0.1, 0],
        FracturedRock: [0.75, 0.25, 0, 0],
        ColdShadowSlope: [0.6, 0.3, 0, 0.1],
        CraterEjecta: [0.5, 0.35, 0.15, 0],
        ImpactBasinFloor: [0.05, 0.15, 0.3, 0.5],
        ChannelBed: [0.1, 0.8, 0.1, 0],
        AlluvialFan: [0.25, 0.55, 0.15, 0.05],
        DesertPavement: [0.05, 0.85, 0.1, 0],
        FloodPlain: [0, 0.2, 0.25, 0.55],
        DuneField: [0, 0, 1, 0],
        ShoreDeposit: [0, 0.3, 0.7, 0],
        MudFlat: [0, 0, 0.15, 0.85],
        LakeBed: [0, 0.05, 0.15, 0.8],
        SaltPan: [0, 0, 0.15, 0.85],
        LoessPlain: [0, 0, 0.15, 0.85],
        WeatheredSoil: [0, 0.1, 0.15, 0.75],
        Laterite: [0, 0.1, 0.1, 0.8],
        SemiAridSoil: [0.03, 0.25, 0.3, 0.42],
        PatternedGround: [0.15, 0.45, 0.1, 0.3],
        RegolithPlain: [0.08, 0.22, 0.3, 0.4],
        MineralSedimentPlain: [0, 0.1, 0.4, 0.5],
        OrganicSedimentPlain: [0, 0.05, 0.35, 0.6],
        WetValleyFloor: [0, 0.2, 0.2, 0.6],
        DryCanyonFloor: [0.15, 0.4, 0.35, 0.1],
        FreshLava: [0.6, 0.3, 0.1, 0],
        WeatheredBasalt: [0.3, 0.35, 0.15, 0.2],
        AshPlain: [0, 0.15, 0.35, 0.5],
        SubmergedFloor: [0, 0.05, 0.35, 0.6],
        HydrothermalSurface: [0.1, 0.3, 0.2, 0.4],
        BakedPlain: [0.2, 0.4, 0.25, 0.15],
      };
      const grain = [0, 0, 0, 0];
      for (const x of list) {
        const g = LOOSE[x.id] || [0.1, 0.2, 0.25, 0.45];
        for (let i = 0; i < 4; i++) grain[i] += x.weight * g[i];
      }
      const wOf = (id) => list.reduce((a, x) => a + (x.id === id ? x.weight : 0), 0),
        iceW = slots[3];
      const snowF =
        iceW > 0.01
          ? clamp(
              (wOf('SnowField') +
                wOf('FrostedGround') * 0.6 +
                (liquidSurface && cl.Twarm > Tf - 25 && !iceWorld ? wOf('IceSheet') * 0.5 : 0)) /
                iceW,
            )
          : 0;
      const salt = clamp(wOf('SaltPan') + (m === 'hyperarid' ? wOf('ShoreDeposit') * 0.25 : 0)),
        wetS =
          sub > 0
            ? 1
            : liquidSurface && pressure >= 100
              ? clamp(
                  (hy ? hy.wet : 0.3) * (humid ? 1 : arid ? 0.15 : 0.5) +
                    wOf('MudFlat') +
                    wOf('LakeBed') * 0.6,
                )
              : 0;
      const weath = clamp(
        pressure < 100
          ? 0.2 + 0.6 * clamp(age / 4000)
          : 0.2 + 0.25 * clamp(age / 4500) + (hot && humid ? 0.4 : 0) + (arid ? 0.2 : 0) + (cold ? 0.05 : 0),
      );
      // bedrock colours (linear albedo) per lithology, then the weathering rind: oxidation in warm humid climates, dark varnish in deserts
      const LC = iceWorld
        ? [iceC, scl(iceC, 0.9), [0.3, 0.35, 0.38], scl(iceC, 0.65)]
        : [
            rust(mixc([0.46, 0.42, 0.39], [0.17, 0.17, 0.18], mafic * 0.7)),
            rust(mixc([0.55, 0.46, 0.34], [0.4, 0.36, 0.3], oxid)),
            [0.075, 0.075, 0.08],
            regolith,
          ];
      let rockC = [0, 0, 0];
      for (let i = 0; i < 4; i++) for (let c = 0; c < 3; c++) rockC[c] += lith[i] * LC[i][c];
      if (!iceWorld && pressure >= 100)
        rockC = arid
          ? mixc(rockC, mixc(rockC, [0.17, 0.1, 0.06], 0.55), weath * 0.6)
          : humid
            ? mixc(rockC, rust(scl(rockC, 1.05)), weath * 0.5)
            : rockC;
      else if (!iceWorld) rockC = mixc(rockC, scl(rockC, 0.7), weath * 0.5);
      const surface = {
        lith,
        grain,
        cover: [snowF, salt, wetS, weath],
        rockColor: rockC,
        looseColor: color.slice(),
      };
      // ---- life on this spot: productivity from the growing season (warm-season temperature) and water balance; bare rock, ice, salt
      // and steep ground carry little; the biosphere level decides which plant forms exist at all
      let life = null;
      if (biosphere.level > 0 && sub <= 0 && !iceWorld) {
        const L = biosphere.level,
          warm = smooth(Tf - 1, Tf + 13, cl.Twarm),
          wetL = smooth(0.06, 0.7, cl.AI),
          hotKill = 1 - smooth(Tf + 40, Tf + 58, T);
        const bare = clamp(
          slots[0] * 0.75 +
            slots[3] +
            wOf('SaltPan') +
            wOf('FreshLava') +
            wOf('DuneField') * 0.7 +
            steep * 0.5,
        );
        const npp = warm * wetL * hotKill * (1 - bare) * Math.min(1, L / 2.6);
        if (npp > 0.01) {
          let moss = L >= 2 ? (cold ? 0.7 : 0.25) + (1 - warm) * 0.3 : 0,
            crust = L === 1 ? 1 : 0.15 * (1 - wetL),
            grass = L >= 3 ? smooth(0.12, 0.45, cl.AI) * (1 - 0.5 * smooth(1.3, 2.6, cl.AI)) * warm : 0,
            shrub = L >= 3 ? (arid ? 0.55 : 0.25) * warm : 0,
            tree =
              L >= 4 ? smooth(0.55, 1.1, cl.AI) * smooth(Tf + 7, Tf + 16, cl.Twarm) * (1 - steep * 0.6) : 0;
          if (tree > 0.4) grass *= 0.5;
          const ft = moss + crust + grass + shrub + tree || 1;
          life = {
            cover: clamp(npp * (L === 1 ? 0.35 : 1)),
            moss: (moss + crust) / ft,
            grass: grass / ft,
            shrub: shrub / ft,
            tree: tree / ft,
            pigment: pigmentFor(+(ctx.planet && ctx.planet.teff) || 5772),
          };
        }
      }
      if (life) {
        const veg = scl(life.pigment, 1 + 0.35 * life.tree + 0.2 * life.shrub),
          c = life.cover * (0.55 + 0.4 * (life.grass + life.tree + life.shrub));
        for (let i = 0; i < 3; i++) color[i] = color[i] * (1 - c) + veg[i] * c;
        surface.life = [life.cover, life.grass, life.shrub + life.tree, life.moss];
        surface.pigment = life.pigment;
        surface.looseColor = color.slice();
      } else surface.life = [0, 0, 0, 0];
      const mineral = BNAME[list[0].id] || list[0].id;
      const lifeName =
        life && life.cover > 0.25
          ? life.tree > 0.4
            ? 'Wald'
            : life.grass > 0.4
              ? 'Grasland'
              : life.shrub > 0.4
                ? 'Buschland'
                : life.moss > 0.5
                  ? cold
                    ? 'Tundra (Moos/Flechten)'
                    : 'Moos- und Krustendecke'
                  : 'Pflanzendecke'
          : null;
      const name = lifeName ? lifeName + ' · ' + mineral : mineral;
      return {
        id: list[0].id,
        name,
        weights: list,
        slots,
        color,
        parentRegionId: z[0]?.id || null,
        biological: !!life,
        life,
        surface,
        b0: { ...zone, source: cl.src },
        b1,
        b2,
        climate: {
          T: +T.toFixed(1),
          Tcold: +cl.Tcold.toFixed(1),
          Twarm: +cl.Twarm.toFixed(1),
          P: +cl.P.toFixed(2),
          PET: +cl.PET.toFixed(2),
          AI: +cl.AI.toFixed(2),
          snow: +cl.snow.toFixed(2),
          frost: +cl.frost.toFixed(2),
          source: cl.src,
        },
        hydro: hy,
        reasons,
      };
    }
    const biomeNames = () => ({ ...BNAME });

    const _debug = (dd) => {
      const d = norm(dd),
        dw = warp(d),
        l0 = L0(dw);
      return provinces
        .map((p) => {
          const i = domains.findIndex((x) => x.id === p.parentDomainId),
            st = structure(p, d, dw);
          return {
            kind: p.kind,
            H: p.H,
            parentFam: domains[i].family,
            cont: domains[i].continental,
            q0: +l0.weights[i].toFixed(3),
            h1: Math.round(st.h1),
            h2: Math.round(st.h2),
            infl: +st.infl.toFixed(2),
          };
        })
        .filter((x) => x.infl > 0.05);
    };
    return Object.freeze({
      _debug,
      version: 'R2-BU3',
      seed,
      limits,
      repairs: Object.freeze(repairs.slice()),
      domains: domains.map((x) => ({ id: x.id, archetypeId: x.archetypeId, family: x.family, name: x.name })),
      provinces: provinces.map((p) => ({
        id: p.id,
        archetypeId: p.archetypeId,
        kind: p.kind,
        parentDomainId: p.parentDomainId,
        heightM: p.H ?? null,
        depthM: p.D ?? null,
        halfWidthM: p.Wh ? p.Wh * R : null,
        radiusM: (p.rise || p.Rr || p.Rb || p.Ra) * R,
        vents: p.vents ? p.vents.length : undefined,
      })),
      craterLevels: craterLevels.map((x) => ({ cellM: x.cs * R, probability: x.p })),
      sample,
      biome,
      biomeNames,
      biosphere,
    });
  }
  // Builds the transferable authority from a ScientificPlanetState + Planet Builder hierarchy.
  function authorityFrom(scientific, runtime, profile) {
    const sp = scientific || {},
      b = sp.body || {},
      c = sp.composition || {},
      i = sp.interior || {},
      sh = sp.shell || {},
      at = sp.atmosphere || {},
      v = sp.volatiles || {},
      th = sp.thermal || {},
      pot = runtime?.contract?.potential || {},
      g = profile?.__scientific?.bodyAuthority?.gravityMs2 || sp.derived?.gravityMs2;
    const strip = (x) => ({
      id: x.id,
      archetypeId: x.archetypeId,
      family: x.family,
      name: x.name,
      parentDomainId: x.parentDomainId,
      centerDirection: x.centerDirection,
      axisDirection: x.axisDirection,
      scale: x.scale,
      weight: x.weight,
      shape: x.shape,
    });
    return {
      version: 'R2-BU3',
      seed: profile?.seed ?? sp.generator?.seed ?? 0,
      radiusM: b.radiusM,
      gravityMs2: g,
      material:
        profile?.material ||
        ((c.iceFraction || 0) > (c.silicateFraction || 0) + (c.metalFraction || 0) ? 'waterIce' : 'silicate'),
      mafic: sh.maficFraction,
      shellThicknessM: sh.mechanicalThicknessM,
      heatFluxWm2: i.surfaceHeatFluxWm2,
      ageMa: b.ageMa,
      pressurePa: at.surfacePressurePa || 0,
      meanTemperatureK: th.meanSurfaceTemperatureK,
      thermalContrastK: th.latitudinalContrastK,
      iceFraction: c.iceFraction,
      volatileFraction: c.volatileFraction,
      liquid: v.dominantLiquidClass || 'none',
      gelM: v.globalEquivalentLayerM || 0,
      molarMassKgMol: at.meanMolarMassKgMol,
      regime: i.tectonicRegime || null,
      surfaceIceM: v.surfaceIceEquivalentM || 0,
      contrastK: th.latitudinalContrastK,
      oxidation: sh.oxidationState,
      biosphere: sp.biosphere || null,
      potential: {
        tectonics: pot.tectonics?.overallActivity,
        compression: pot.tectonics?.compressionPotential,
        extension: pot.tectonics?.extensionPotential,
        volcanism: pot.volcanism?.overallActivity,
        impactPreservation: pot.impacts?.preservationPotential,
        cryovolcanism: pot.cryology?.cryovolcanicPotential ?? pot.volcanism?.cryovolcanicPotential,
        sedimentProduction: pot.transport?.sedimentProduction,
      },
      domains: (runtime?.domains?.instances || []).map(strip),
      provinces: (runtime?.provinces?.instances || []).map(strip),
    };
  }
  // Worker source marker (exact text required): root.PlanetRegionField=
  root.PlanetRegionField = Object.freeze({ version: 'R2-BU3', build, authorityFrom, zoneName });
})(typeof globalThis !== 'undefined' ? globalThis : this);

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
    field('radiusM', 'Referenzradius', 'Körper', 'km', 100000, 20000000, 1, 1000),
    field('densityKgM3', 'Mittlere Körperdichte', 'Körper', 'kg/m³', 500, 10000, 10),
    {
      key: 'material',
      label: 'Oberflächenmaterial',
      group: 'Material',
      options: Object.fromEntries(Object.entries(materials).map(([k, v]) => [k, v.name])),
    },
    field('basaltFraction', 'Mafischer Anteil der Silikatkruste', 'Material', 'Anteil', 0, 1, 0.01),
    field('oxideFraction', 'Oxidierter Anteil · vorgegebener Bestand', 'Material', 'Anteil', 0, 1, 0.01),
    field('crustThicknessM', 'Mechanische Schalendicke', 'Material', 'km', 1000, 2400000, 1, 1000),
    field('regolithM', 'Lockermaterial · mittlerer Vorrat', 'Material', 'm', 0, 200, 1),
    field(
      'meanTemperatureK',
      'Mittlere Oberflächentemperatur',
      'Randbedingungen',
      'K',
      18,
      1250,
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
      150,
      1,
      1,
      'Statisches vereinfachtes Temperaturfeld.',
    ),
    field('pressurePa', 'Oberflächendruck', 'Randbedingungen', 'Pa', 0, 60000000, 1),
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
    field('surfaceAgeMa', 'Alter der Grundkruste', 'Statische Ereignisse', 'Ma', 1, 13200, 1),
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
      } else if (!Number.isFinite(v) || (!p.scientificBodyAuthority && (v < f.min || v > f.max)))
        throw Error(f.label + ': außerhalb des unterstützten Modellbereichs');
    }
    if (!Number.isInteger(p.seed) || !Number.isInteger(p.impactCount))
      throw Error('Seed und Ereigniszahl müssen ganzzahlig sein');
    if (p.renewalAgeMa > p.surfaceAgeMa) throw Error('Überprägung muss jünger als die Grundkruste sein');
    if (p.crustThicknessM > p.radiusM * 0.15)
      throw Error('Schalendicke: maximal 15 % des Radius im unterstützten Modell');
    if (p.regime === 'stable' && p.strain !== 0) throw Error('Stabiles Rezept verlangt Deformation = 0');
    if (
      p.material !== 'silicate' &&
      (p.basaltFraction !== 0 || p.oxideFraction !== 0 || p.lavaThicknessM !== 0)
    )
      throw Error('Eisoberflächen erlauben hier keine Silikat-Lava oder Silikatanteile');
    if (!p.scientificBodyAuthority && p.material === 'silicate' && p.densityKgM3 < 2500)
      throw Error('Silikatkörper: unterstützte Dichte ≥ 2500 kg/m³');
    if (!p.scientificBodyAuthority && p.material !== 'silicate' && p.densityKgM3 > 3600)
      throw Error('Eisreiche Körper: unterstützte mittlere Dichte ≤ 3600 kg/m³');
    const cold = p.meanTemperatureK - p.thermalContrastK / 2,
      hot = p.meanTemperatureK + p.thermalContrastK / 2;
    if (!p.scientificBodyAuthority && p.material === 'waterIce' && hot > 240)
      throw Error('Wassereisschale: maximal 240 K im unterstützten Modell');
    if (p.material === 'nitrogenIce' && (cold < 30 || hot > 55 || p.pressurePa > 100))
      throw Error('Stickstoffeis-Rezept unterstützt 30–55 K und ≤ 100 Pa');
    if (p.lavaThicknessM > 0 && p.heatFluxWm2 < 0.02)
      throw Error('Vulkanisches Rezept benötigt hier ≥ 0,02 W/m² Wärme-Randbedingung');
    if (p.liquid === 'none' && p.volatileDepthM !== 0)
      throw Error('Flüssigkeitsvorrat verlangt eine ausgewählte Flüssigkeit');
    if (p.liquid !== 'none' && p.volatileDepthM <= 0)
      throw Error('Flüssigkeit verlangt einen positiven Vorrat');
    const tbW = (P) => 1 / (1 / 373.15 - (8.314 / 40650) * Math.log(Math.max(1, P) / 101325)),
      tbCH4 = (P) => 1 / (1 / 111.7 - (8.314 / 8190) * Math.log(Math.max(1, P) / 101325));
    if (
      p.scientificBodyAuthority &&
      p.liquid === 'water' &&
      (p.pressurePa < 611.657 || p.meanTemperatureK < 270 || p.meanTemperatureK >= tbW(p.pressurePa))
    )
      throw Error('Wasser: Druck/Temperatur außerhalb des Flüssigkeitsfeldes (Tripelpunkt/Siedepunkt)');
    if (
      p.scientificBodyAuthority &&
      p.liquid === 'methane' &&
      (p.pressurePa < 11700 || p.meanTemperatureK < 90.7 || p.meanTemperatureK >= tbCH4(p.pressurePa))
    )
      throw Error('Methan: Druck/Temperatur außerhalb des Flüssigkeitsfeldes');
    if (
      !p.scientificBodyAuthority &&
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
      !p.scientificBodyAuthority &&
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
      gravityMs2 = (6.6743e-11 * massKg) / p.radiusM ** 2;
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
      reliefM,
      airDensity,
      shearPa,
      thresholdPa,
      water: p.liquid !== 'none',
      atmosphere: p.pressurePa > 1,
      pressureBar: p.pressurePa / 1e5,
      seaLevelM: 0,
      daySeconds: 86400,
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
  globalThis.forgeSetGeologyDefinitions = function (defs) {
    globalThis.__ForgeGeologyDefinitions = Array.isArray(defs)
      ? defs.filter((x) => x && x.enabled !== false && x.macro)
      : [];
    return globalThis.__ForgeGeologyDefinitions.length;
  };
  function forgeRegionHash(id) {
    let h = 2166136261 >>> 0;
    for (const c of String(id || '')) {
      h ^= c.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function forgeBuildGeoContext(p, s, d) {
    const c = (v) => clamp(Number(v) || 0, 0, 1),
      rel = Math.max(1, p.reliefM || 1),
      age = Math.max(1, p.surfaceAgeMa || 1),
      tempSpan = Math.max(1, p.thermalContrastK || 1),
      latitude = Math.asin(clamp(d[1], -1, 1)),
      polarProximity = Math.abs(d[1]);
    const elevation = c(0.5 + 0.5 * Math.tanh((s.heightM || 0) / rel)),
      ruggedness = c(
        (Math.abs(s.mountainM || 0) + Math.abs(s.valleyM || 0) + Math.abs(s.landformReliefM || 0)) /
          (rel * 0.72),
      ),
      valley = c(Math.max(0, -(s.valleyM || 0)) / (rel * 0.22)),
      maturity = c((s.ageMa || p.surfaceAgeMa || 0) / age),
      tectonic = c(
        Math.max(
          s.structureWeight || 0,
          s.convergenceWeight || 0,
          s.extensionWeight || 0,
          Math.abs(s.orogenyM || 0) / rel,
          Math.abs(s.riftM || 0) / rel,
          p.strain / 0.18,
        ),
      ),
      volcanic = c(
        Math.max(
          (s.lavaM || 0) / Math.max(1, p.lavaThicknessM || 1),
          p.lavaThicknessM / 5000,
          p.heatFluxWm2 / 2.5,
        ),
      ),
      impact = c(
        Math.max(
          s.craterRimWeight || 0,
          s.craterEjectaWeight || 0,
          Math.abs(s.craterReliefM || 0) / (rel * 0.2),
          p.impactCount / 96,
        ),
      ),
      sediment = c(
        Math.max(
          (s.sedimentM || 0) / Math.max(1, p.sedimentM || 1),
          (s.coverM || 0) / Math.max(1, (p.sedimentM || 0) + (p.regolithM || 0)),
          p.sedimentM / 200,
        ),
      ),
      windTransport = c(p.pressurePa > 0 ? (p.windSpeedMs || 0) / 80 : 0),
      hydrology = c(
        Math.max(
          (p.volatileDepthM || 0) / Math.max(1, rel * 0.4),
          p.liquid && p.liquid !== 'none' ? 1 : 0,
          (p.channelDepthM || 0) / 300,
        ),
      ),
      iceAvailability = c(
        Math.max(
          p.material === 'waterIce' || p.material === 'nitrogenIce' ? 1 : 0,
          (s.volatileIceM || 0) / Math.max(1, p.volatileDepthM || 1),
        ),
      ),
      temperatureSuitability = c(
        1 - Math.abs((s.temperatureK ?? p.meanTemperatureK) - p.meanTemperatureK) / (tempSpan * 2),
      ),
      lowSlope = c(1 - ruggedness),
      basin = c(Math.max(0, -(s.plainM || 0)) / (rel * 0.08));
    return Object.freeze({
      latitude,
      longitude: Math.atan2(d[2], d[0]),
      polarProximity,
      temperatureK: s.temperatureK ?? p.meanTemperatureK,
      pressurePa: p.pressurePa,
      gravityMs2: p.gravityMs2 || 0,
      radiusM: p.radiusM,
      densityKgM3: p.densityKgM3,
      material: p.material,
      liquid: p.liquid,
      sedimentMaterial: p.sedimentMaterial,
      elevation,
      ruggedness,
      valley,
      maturity,
      tectonic,
      compression: c(s.convergenceWeight || 0),
      extension: c(s.extensionWeight || 0),
      volcanic,
      impact,
      sediment,
      windTransport,
      hydrology,
      iceAvailability,
      temperatureSuitability,
      lowSlope,
      basin,
      mafic: c(s.mafic || 0),
      nativeDomain: s.domain,
    });
  }
  const ForgeGeoProvinces = Object.freeze([
    { id: 'stableCrust', name: 'Stabile Krustenprovinz', color: '#8C7358' },
    { id: 'orogenic', name: 'Orogene Provinz', color: '#C65B45' },
    { id: 'extensional', name: 'Extensions- / Riftprovinz', color: '#9C55B8' },
    { id: 'impact', name: 'Impaktprovinz', color: '#B69A54' },
    { id: 'volcanic', name: 'Vulkanische Provinz', color: '#D94C32' },
    { id: 'sedimentary', name: 'Sedimentäre Provinz', color: '#D0A85A' },
    { id: 'cryosphere', name: 'Kryosphärenprovinz', color: '#78B9D6' },
    { id: 'lowlandBasin', name: 'Becken- / Tieflandprovinz', color: '#557E91' },
  ]);
  function forgeResolveGeoProvince(ctx, d, n) {
    const c = (v) => clamp(Number(v) || 0, 0, 1),
      broad = (salt, scale = 1.05) => (n(d, scale, salt) + 1) * 0.5,
      old = c(ctx.maturity),
      quiet = c(1 - ctx.tectonic),
      iceGate =
        c(ctx.iceAvailability) *
        c(1 - smooth(268, 288, ctx.temperatureK)) *
        c(
          ctx.material === 'waterIce' || ctx.material === 'nitrogenIce'
            ? 1
            : Math.max(ctx.hydrology * 0.45, ctx.polarProximity * 0.35),
        ),
      scores = {
        stableCrust: (0.16 + 0.84 * quiet) * (0.25 + 0.75 * old) * mix(0.9, 1.1, broad(6217, 0.78)),
        orogenic:
          c(ctx.compression) *
          (0.28 + 0.72 * c(ctx.tectonic)) *
          (0.35 + 0.65 * c(ctx.elevation)) *
          mix(0.9, 1.1, broad(8123, 1.05)),
        extensional: c(ctx.extension) * (0.3 + 0.7 * c(ctx.tectonic)) * mix(0.9, 1.1, broad(9137, 1.0)),
        impact: c(ctx.impact) * (0.3 + 0.7 * old) * mix(0.92, 1.08, broad(10211, 0.9)),
        volcanic:
          c(ctx.volcanic) *
          (0.35 + 0.65 * (1 - old)) *
          (0.3 + 0.7 * c(ctx.mafic + 0.25)) *
          mix(0.92, 1.08, broad(11131, 0.92)),
        sedimentary:
          c(ctx.sediment) *
          (0.25 + 0.75 * c(ctx.lowSlope)) *
          (0.25 + 0.75 * Math.max(c(ctx.basin), c(ctx.hydrology), c(ctx.windTransport))) *
          mix(0.92, 1.08, broad(12143, 0.82)),
        cryosphere:
          iceGate *
          (0.35 + 0.65 * Math.max(c(ctx.polarProximity), c(ctx.lowSlope))) *
          mix(0.94, 1.06, broad(13217, 0.72)),
        lowlandBasin:
          Math.max(c(ctx.basin), c(1 - ctx.elevation) * c(ctx.lowSlope)) *
          (0.28 + 0.72 * (1 - c(ctx.ruggedness))) *
          mix(0.92, 1.08, broad(14153, 0.86)),
      };
    const ranked = ForgeGeoProvinces.map((def) => ({ def, score: Math.max(0, scores[def.id] || 0) })).sort(
        (a, b) => b.score - a.score,
      ),
      top = ranked.slice(0, 3),
      sum = top.reduce((a, x) => a + x.score, 0) || 1;
    top.forEach((x) => (x.weight = x.score / sum));
    return Object.freeze({
      id: top[0].def.id,
      name: top[0].def.name,
      color: top[0].def.color,
      score: top[0].score,
      weights: top.map((x) => ({
        id: x.def.id,
        name: x.def.name,
        color: x.def.color,
        weight: x.weight,
        score: x.score,
      })),
    });
  }
  function forgeContextValue(ctx, key) {
    const v = ctx?.[key];
    return Number.isFinite(Number(v)) ? Number(v) : 0;
  }
  function forgeDeclarativeGate(def, ctx) {
    const req = def?.advanced?.requirements || {},
      exc = def?.advanced?.exclusions || {};
    let gate = 1;
    for (const [key, range] of Object.entries(req)) {
      const v = forgeContextValue(ctx, key),
        min = Number(range?.min ?? 0),
        max = Number(range?.max ?? 1),
        feather = Math.max(0.001, Number(range?.feather ?? 0.08));
      gate *= smooth(min - feather, min, v) * (1 - smooth(max, max + feather, v));
    }
    for (const [key, range] of Object.entries(exc)) {
      const v = forgeContextValue(ctx, key),
        min = Number(range?.min ?? 0),
        max = Number(range?.max ?? 1),
        feather = Math.max(0.001, Number(range?.feather ?? 0.08)),
        inside = smooth(min - feather, min, v) * (1 - smooth(max, max + feather, v));
      gate *= 1 - inside;
    }
    return clamp(gate, 0, 1);
  }
  function forgeAutomaticProvinceAffinity(def) {
    const m = def?.macro || {},
      c = (v) => clamp(Number(v ?? 0.5), 0, 1),
      low = (v) => 1 - c(v),
      high = (v) => c(v);
    return {
      stableCrust: (0.25 + 0.75 * c(m.maturity)) * (0.25 + 0.75 * low(m.tectonicActivity)),
      orogenic:
        high(m.tectonicActivity) * (0.35 + 0.65 * Math.max(high(m.ruggedness), high(m.valleyCharacter))),
      extensional:
        high(m.tectonicActivity) * (0.35 + 0.65 * high(m.valleyCharacter)) * (0.45 + 0.55 * low(m.maturity)),
      impact: high(m.impactCharacter) * (0.35 + 0.65 * c(m.maturity)),
      volcanic: high(m.volcanicActivity) * (0.35 + 0.65 * low(m.maturity)),
      sedimentary: high(m.sedimentMobility) * (0.35 + 0.65 * Math.max(high(m.hydrology), low(m.ruggedness))),
      cryosphere: Math.max(
        0,
        high(m.hydrology) * low(m.volcanicActivity) * (0.35 + 0.65 * low(m.tectonicActivity)),
      ),
      lowlandBasin:
        low(m.heightCharacter) *
        (0.35 + 0.65 * low(m.ruggedness)) *
        (0.35 + 0.65 * Math.max(high(m.sedimentMobility), high(m.hydrology))),
    };
  }
  function forgeProvinceCompatibility(def, province) {
    if (!province) return 1;
    const explicit = def?.advanced?.provinceAffinity,
      aff = explicit && Object.keys(explicit).length ? explicit : forgeAutomaticProvinceAffinity(def),
      weights = Array.isArray(province.weights) ? province.weights : [{ id: province.id, weight: 1 }];
    let score = 0,
      total = 0;
    for (const p of weights) {
      const w = Math.max(0, Number(p.weight) || 0);
      score += w * clamp(Number(aff[p.id]) || 0, 0, 1);
      total += w;
    }
    return total ? clamp(score / total, 0, 1) : 0;
  }
  function forgeRegionSuitability(def, ctx, d, n, province) {
    const m = def.macro || {},
      c = (v) => clamp(Number(v ?? 0.5), 0, 1),
      fit = (wanted, actual, sharp = 1.8) =>
        Math.pow(Math.max(0.001, 1 - Math.abs(c(wanted) - c(actual))), sharp),
      pairs = [
        ['heightCharacter', 'elevation'],
        ['ruggedness', 'ruggedness'],
        ['valleyCharacter', 'valley'],
        ['maturity', 'maturity'],
        ['tectonicActivity', 'tectonic'],
        ['volcanicActivity', 'volcanic'],
        ['impactCharacter', 'impact'],
        ['sedimentMobility', 'sediment'],
        ['hydrology', 'hydrology'],
      ];
    let logScore = 0,
      weight = 0;
    for (const [mk, ck] of pairs) {
      const wanted = c(m[mk]),
        importance = 0.35 + Math.abs(wanted - 0.5) * 1.3;
      logScore += Math.log(fit(wanted, ctx[ck])) * importance;
      weight += importance;
    }
    let physical = Math.exp(logScore / Math.max(0.001, weight));
    // Existing native reservoirs/processes are gates only when a definition asks strongly for them.
    physical *= mix(1, ctx.volcanic, c(m.volcanicActivity) * c(m.volcanicActivity));
    physical *= mix(1, ctx.impact, c(m.impactCharacter) * c(m.impactCharacter));
    physical *= mix(
      1,
      Math.max(ctx.sediment, ctx.windTransport),
      c(m.sedimentMobility) * c(m.sedimentMobility),
    );
    physical *= mix(1, Math.max(ctx.hydrology, ctx.iceAvailability), c(m.hydrology) * c(m.hydrology));
    physical *= mix(1, ctx.tectonic, c(m.tectonicActivity) * c(m.tectonicActivity));
    physical *= forgeDeclarativeGate(def, ctx);
    const provinceCompatibility = forgeProvinceCompatibility(def, province);
    physical *= provinceCompatibility * provinceCompatibility;
    // Noise is deliberately subordinate: coherent block shape and soft boundary variation only.
    const scale = 0.65 + c(m.regionScale) * 5.35,
      shape = (n(d, scale, forgeRegionHash(def.id) % 100000) + 1) * 0.5,
      shapeBias = mix(0.82, 1.18, shape),
      densityBias = mix(0.72, 1.28, c(m.density)),
      transition = mix(0.72, 1.18, 1 - c(m.transitionWidth));
    return Math.max(1e-9, physical * shapeBias * densityBias * transition);
  }
  function forgeResolveGeologyRegion(d, p, n, ctx, province) {
    const defs = globalThis.__ForgeGeologyDefinitions || [];
    if (!defs.length) return null;
    const scored = defs
        .map((def) => ({ def, score: forgeRegionSuitability(def, ctx, d, n, province) }))
        .sort((a, b) => b.score - a.score),
      top = scored.slice(0, 3),
      sum = top.reduce((a, x) => a + x.score, 0) || 1;
    top.forEach((x) => (x.weight = x.score / sum));
    const blend = (key, f = 0.5) =>
        top.reduce((a, x) => a + (Number(x.def.macro?.[key] ?? f) || 0) * x.weight, 0),
      macro = {
        heightCharacter: blend('heightCharacter'),
        ruggedness: blend('ruggedness'),
        valleyCharacter: blend('valleyCharacter'),
        maturity: blend('maturity'),
        sedimentMobility: blend('sedimentMobility'),
        tectonicActivity: blend('tectonicActivity'),
        volcanicActivity: blend('volcanicActivity'),
        impactCharacter: blend('impactCharacter'),
        hydrology: blend('hydrology'),
        regionScale: blend('regionScale'),
        density: blend('density'),
        transitionWidth: blend('transitionWidth'),
      };
    return {
      dominant: top[0].def,
      weights: top.map((x) => ({
        id: x.def.id,
        name: x.def.name,
        color: x.def.color,
        weight: x.weight,
        suitability: x.score,
        provinceCompatibility: forgeProvinceCompatibility(x.def, province),
      })),
      macro,
      context: ctx,
      province,
    };
  }
  function forgeRegionalProfile(base, region) {
    const m = region?.macro || region?.dominant?.macro;
    if (!m || !Number.isFinite(Number(m.heightCharacter))) return base;
    const c = (v) => clamp(Number(v) || 0, 0, 1),
      height = c(m.heightCharacter),
      rug = c(m.ruggedness),
      valley = c(m.valleyCharacter),
      maturity = c(m.maturity),
      sed = c(m.sedimentMobility),
      tect = c(m.tectonicActivity),
      volc = c(m.volcanicActivity),
      hydro = c(m.hydrology),
      impact = c(m.impactCharacter);
    return Object.freeze({
      ...base,
      strain: mix(base.strain, 0.002 + tect * 0.18, 0.72),
      crustThicknessM: base.crustThicknessM * mix(0.72, 1.28, height),
      roughnessM: mix(base.roughnessM, 0.1 + rug * 12, 0.68),
      reliefM: base.reliefM * mix(0.74, 1.3, height),
      surfaceAgeMa: mix(base.surfaceAgeMa, 1 + maturity * 4499, 0.55),
      renewalAgeMa: mix(base.renewalAgeMa, (1 - Math.max(volc, impact * (1 - maturity))) * 4500, 0.55),
      heatFluxWm2: mix(base.heatFluxWm2, 0.01 + Math.max(tect * 0.35, volc) * 2.49, 0.55),
      lavaThicknessM: base.lavaThicknessM * mix(0.45, 1.55, volc),
      regolithM: base.regolithM * mix(0.55, 1.45, maturity),
      sedimentM: base.sedimentM * mix(0.45, 1.55, sed),
      channelDepthM: base.channelDepthM * mix(0.45, 1.55, valley * hydro),
    });
  }

  function createPlanet(input) {
    let p = profile(input);
    const processState = p.__scientific?.processState || null,
      ps = processState || {
        body: {
          reliefPotential: 1,
          mountainHeightLimitM: p.reliefM,
          basinDepthLimitM: p.reliefM,
          featureScaleM: p.radiusM * 0.1,
        },
        tectonics: { activity: p.strain / 0.2, fractureDensity: p.strain / 0.2, provinceScale: 0.5 },
        volcanism: {
          activity: p.lavaThicknessM > 0 ? 0.4 : 0,
          centerCount: p.lavaThicknessM > 0 ? 8 : 0,
          lavaScale: 1,
          resurfacingFraction: 0,
        },
        impacts: {
          retainedCraterDensity: p.impactCount / 96,
          largeBasinCount: 3,
          craterDepthScale: 1,
          erosionSurvival: 1,
        },
        erosion: {
          sedimentMobility: p.sedimentM / 200,
          smoothingStrength: 0,
          channelProbability: p.channelDepthM / 300,
        },
        cryology: {
          iceShellFraction: p.material === 'waterIce' ? 1 : 0,
          viscousRelaxation: 0,
          fractureActivity: 0,
        },
        materials: {
          metal: 0,
          silicate: 1,
          ice: 0,
          volatile: 0,
          mafic: p.basaltFraction,
          oxidation: p.oxideFraction,
          maturity: p.surfaceAgeMa / 4500,
          wetness: 0,
          frost: 0,
        },
      },
      rng = random(p.seed),
      unit = () => {
        const y = 2 * rng() - 1,
          l = 2 * Math.PI * rng();
        return [Math.sqrt(1 - y * y) * Math.cos(l), y, Math.sqrt(1 - y * y) * Math.sin(l)];
      };
    const n = (d, f, s) => noise(d[0] * f + 13.71, d[1] * f - 9.23, d[2] * f + 4.17, p.seed + s);
    let environment = null;
    const starTeff = (() => {
      const S = p.__scientific || {},
        ch = (S.atmosphere && S.atmosphere.chemistry) || {};
      return (
        +((S.formationState && S.formationState.starTeffK) || ch.stellarTeffK) ||
        { M: 3300, K: 4600, G: 5772, F: 6500 }[S.formationState && S.formationState.starType] ||
        5772
      );
    })();
    const regionField = (() => {
      const a = p.__scientific?.regionAuthority;
      if (!a || !globalThis.PlanetRegionField) return null;
      try {
        return globalThis.PlanetRegionField.build(a);
      } catch (e) {
        if (typeof console !== 'undefined') console.warn('PlanetRegionField', e);
        return null;
      }
    })();
    // Provinces describe crustal provenance and broad elevation only. Their borders
    // must not become the visible landscape by themselves: real landforms develop
    // within a province from its deformation, age, cover and material history.
    const provinces = Array.from(
      { length: Math.max(6, Math.round(8 + 24 * ps.tectonics.provinceScale)) },
      (_, id) => ({
        id,
        dir: unit(),
        spin: unit().map((v) => v * (rng() - 0.5) * 0.9),
        uplift: (rng() - 0.5) * p.reliefM * 0.34,
        mafic: clamp(p.basaltFraction + (rng() - 0.5) * 0.3, 0, 1),
        ageMa: p.surfaceAgeMa * (0.7 + 0.3 * rng()),
      }),
    );
    // Limit global-scale impact disks while preserving several rare large basins.
    const effectiveImpactCount = Math.max(
        0,
        Math.min(96, Math.round(p.impactCount * (0.2 + 0.8 * ps.impacts.retainedCraterDensity))),
      ),
      craters = Array.from({ length: effectiveImpactCount }, (_, i) => {
        const angle =
          i < ps.impacts.largeBasinCount ? 0.025 + rng() * 0.055 : 0.003 + Math.pow(rng(), 2) * 0.052;
        return {
          id: i,
          dir: unit(),
          angle,
          cos: Math.cos(angle * 1.6),
          depth:
            Math.min(ps.body.mountainHeightLimitM * 0.68, p.radiusM * angle * 0.11) *
            ps.impacts.craterDepthScale *
            ps.impacts.erosionSurvival,
          ageMa: p.surfaceAgeMa * (0.03 + 0.63 * rng()),
        };
      }).sort((a, b) => b.ageMa - a.ageMa);
    const volcanoes = Array.from({ length: ps.volcanism.centerCount }, () => ({
      dir: unit(),
      angle: 0.03 + rng() * 0.12,
    }));
    const craterMaturity = effectiveImpactCount
      ? clamp(0.12 + 0.88 * smooth(25, 1800, p.surfaceAgeMa - p.renewalAgeMa), 0.12, 1)
      : 0;
    const featureBase = Math.max(800, Math.min(80000, ps.body.featureScaleM * 0.018)),
      craterScales = [featureBase, featureBase * 0.11, Math.max(18, featureBase * 0.012)].map(
        (spacing, i) => ({
          spacing,
          frequency: p.radiusM / spacing,
          seed: 4100 + i,
          maturity: craterMaturity * [1, 0.78, 0.48][i],
          occupancy: clamp(
            ps.impacts.retainedCraterDensity * [0.34, 0.16, 0.055][i],
            0.002,
            [0.28, 0.13, 0.045][i],
          ),
        }),
      );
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
    // Sparse deterministic impact field: empty cells are normal; avoids recursive-looking crater tiling at 20 km / 2 km / 220 m scales.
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
                gz = iz + oz;
              if (cellRandom(gx, gy, gz, field.seed + 89) > field.occupancy) continue;
              const rx = cellRandom(gx, gy, gz, field.seed),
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
              const preservation = clamp(field.maturity, 0, 1),
                wear = 0.72 + 0.28 * cellRandom(gx, gy, gz, field.seed + 63);
              // Negative-only excavation. The outside terrain remains untouched and no
              // circumferential wall is added above its pre-impact height.
              const floorDepth = depth * preservation * wear,
                flatFloor = 1 - smooth(0.46, 0.8, r);
              const wallBowl = (1 - smooth(0.68, 1.28, r)) * smooth(0.4, 0.76, r);
              reliefM += -(floorDepth * (0.72 * flatFloor + 0.28 * wallBowl));
              rimWeight = 0;
              ejectaWeight = 0;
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
          (n(d, 2, 1142) * p.reliefM * 0.055 + n(d, 7, 45) * p.reliefM * 0.045) * 0.25 +
          tect.reliefM +
          landforms.reliefM * 0.25,
        ...tect,
        ...landforms,
      };
    }
    function initialHeight(d) {
      return baseHeight(d).height;
    }
    function craterShapeM(c, r) {
      // True excavation profile: zero at the untouched exterior, continuously negative
      // through the wall and deepest across the broad crater floor.
      if (r >= 1.34) return 0;
      const age01 = clamp(c.ageMa / Math.max(1, p.surfaceAgeMa), 0, 1),
        preservation = mix(1, 0.62, smooth(0.12, 0.88, age01));
      const floorDepth = c.depth * preservation,
        flatFloor = 1 - smooth(0.48, 0.82, r);
      const wallBowl = (1 - smooth(0.7, 1.28, r)) * smooth(0.42, 0.78, r);
      const excavation = -(floorDepth * (0.72 * flatFloor + 0.28 * wallBowl));
      return excavation;
    }
    function impactHeight(h, c, r) {
      // Subtract from the terrain already present at this exact point instead of
      // replacing it with a raised radial disk around the impact centre.
      return h + craterShapeM(c, r);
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
    function terrainNative(d, detail = true) {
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
          ejecta = 0;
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
          const amp = p.roughnessM * Math.pow(clamp(wavelength, 35, 500) / 100, 0.42) * damping;
          h += n(d, p.radiusM / wavelength, 1200 + i * 101) * amp;
          wavelength *= 0.47;
          i++;
        }
      }
      return {
        heightM: h,
        basementM: basement,
        domain,
        ageMa,
        material,
        landform: landforms.landform,
        provinceId: z.a.id,
        structureWeight: clamp(fault * clamp(p.strain / 0.06, 0, 1), 0, 1),
        orogenyM: structure.foldReliefM,
        riftM: structure.riftReliefM,
        landformReliefM: landforms.reliefM,
        mountainM: landforms.mountainM,
        valleyM: landforms.valleyM,
        plainM: landforms.plainM,
        craterReliefM: proceduralCrater.reliefM,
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
    }
    function applyScientificProcesses(s, d) {
      if (!processState) return s;
      const lim = Math.max(250, ps.body.mountainHeightLimitM),
        basin = Math.max(180, ps.body.basinDepthLimitM),
        sat = (x, k) => Math.tanh(x / Math.max(1, k)) * k,
        reliefGain = 0.72 + Math.min(0.38, ps.body.reliefPotential * 0.22),
        tectGain = 0.78 + ps.tectonics.activity * 0.28,
        volcGain = 0.75 + ps.volcanism.activity * 0.35,
        sedGain = 0.85 + ps.erosion.sedimentMobility * 0.22,
        lat = Math.abs(d?.[1] || 0),
        seasonal = (d?.[1] || 0) * ps.climate.polarAsymmetry,
        polarIce = Math.pow(lat, 1.5) * ps.climate.iceLatitudeBias * ps.cryology.polarConcentration,
        sublimation = ps.cryology.sublimationStrength * (1 - lat),
        brittleIce = ps.cryology.brittleIceStrength,
        polarConcentration = ps.cryology.polarConcentration;
      const rawHeight = Number(s.heightM) || 0;
      const height = sat(rawHeight * reliefGain, rawHeight >= 0 ? lim : basin);
      const mountainM = sat((s.mountainM || 0) * tectGain, lim * 0.72),
        valleyM = sat((s.valleyM || 0) * (1 + ps.erosion.channelProbability * 0.18), basin * 0.72),
        orogenyM = sat((s.orogenyM || 0) * (1 + ps.tectonics.compressionBias * 0.18), lim * 0.42),
        riftM = sat(
          (s.riftM || 0) *
            (1 + ps.tectonics.extensionBias * 0.18 + brittleIce * 0.08 * ps.cryology.iceShellFraction),
          basin * 0.38,
        ),
        lavaM = Math.max(0, (s.lavaM || 0) * volcGain),
        sedimentM = Math.max(0, (s.sedimentM || 0) * sedGain),
        volatileIceM = Math.max(0, (s.volatileIceM || 0) * (1 + polarIce * 0.22 - sublimation * 0.12)),
        temperatureK = (s.temperatureK || 0) - seasonal * 10 - polarIce * 7;
      const pm = ps.materials,
        blockiness = Math.max(
          0,
          Math.min(1, pm.metal * 0.3 + pm.silicate * 0.24 + ps.tectonics.fractureDensity * 0.18),
        ),
        finesPotential = Math.max(
          0,
          Math.min(1, pm.volatile * 0.3 + pm.maturity * 0.24 + ps.erosion.sedimentMobility * 0.34),
        ),
        frostPotential = Math.max(
          0,
          Math.min(1, pm.ice * 0.48 + pm.frost * 0.35 + polarIce * (0.18 + 0.3 * polarConcentration)),
        );
      return {
        ...s,
        heightM: height,
        mountainM,
        valleyM,
        orogenyM,
        riftM,
        lavaM,
        sedimentM,
        volatileIceM,
        temperatureK,
        scientificBlockiness: blockiness,
        scientificFinesPotential: finesPotential,
        scientificFrostPotential: frostPotential,
        scientificBrittleIce: brittleIce,
        scientificPolarConcentration: polarConcentration,
        scientificProcessVersion: 'P4.6B-3.1',
        terrainRecovery: {
          singlePass: true,
          additiveHeightTerms: false,
          softSaturation: true,
          rawHeightM: rawHeight,
          finalHeightM: height,
        },
        scientificProcessState: processState,
      };
    }

    const ForgeBuilderGeometryContracts = Object.freeze({
      domain: Object.freeze({
        stable: { elevation: 0.02, depression: 0.02, ruggedness: 0.2 },
        orogenic: { elevation: 0.56, depression: 0.05, ruggedness: 0.72 },
        extensional: { elevation: -0.22, depression: 0.46, ruggedness: 0.62 },
        impact: { elevation: -0.12, depression: 0.38, ruggedness: 0.44 },
        volcanic: { elevation: 0.28, depression: 0.04, ruggedness: 0.58 },
        sedimentary: { elevation: -0.18, depression: 0.3, ruggedness: 0.18 },
        cryogeologic: { elevation: 0.04, depression: 0.1, ruggedness: 0.34 },
        volatile: { elevation: -0.06, depression: 0.18, ruggedness: 0.22 },
        default: { elevation: 0, depression: 0.08, ruggedness: 0.3 },
      }),
      province: Object.freeze({
        mountain: { elevation: 0.62, depression: 0.04, axis: 0.65 },
        rift: { elevation: -0.2, depression: 0.62, axis: 0.78 },
        basin: { elevation: -0.18, depression: 0.55, axis: 0.28 },
        volcanic: { elevation: 0.34, depression: 0.04, axis: 0.3 },
        impact: { elevation: -0.12, depression: 0.48, axis: 0.25 },
        ice: { elevation: 0.08, depression: 0.2, axis: 0.52 },
        plain: { elevation: 0, depression: 0.1, axis: 0.2 },
      }),
      local: Object.freeze({
        highland: { height: 0.55, valley: 0.05, ruggedness: 0.62 },
        slope: { height: 0.22, valley: 0.14, ruggedness: 0.45 },
        basin: { height: -0.18, valley: 0.62, ruggedness: 0.18 },
        rift: { height: -0.16, valley: 0.7, ruggedness: 0.66 },
        fault: { height: 0.08, valley: 0.28, ruggedness: 0.72 },
        lava: { height: 0.2, valley: 0.04, ruggedness: 0.34 },
        ejecta: { height: 0.14, valley: 0.05, ruggedness: 0.42 },
        ice: { height: 0.05, valley: 0.16, ruggedness: 0.42 },
        plain: { height: 0, valley: 0.12, ruggedness: 0.18 },
      }),
    });
    function builderDomainFamily(x) {
      const f = String(x?.family || x?.archetypeId || '').toLowerCase();
      if (f.includes('orogen')) return 'orogenic';
      if (f.includes('extens')) return 'extensional';
      if (f.includes('impact')) return 'impact';
      if (f.includes('volcan')) return 'volcanic';
      if (f.includes('sediment')) return 'sedimentary';
      if (f.includes('cryo') || f.includes('ice')) return 'cryogeologic';
      if (f.includes('volatile')) return 'volatile';
      if (f.includes('stable')) return 'stable';
      return 'default';
    }
    function builderProvinceFamily(x) {
      const f = String(x?.family || x?.archetypeId || '').toLowerCase();
      if (f.includes('mount') || f.includes('orogen') || f.includes('highland')) return 'mountain';
      if (f.includes('rift') || f.includes('extens') || f.includes('fault')) return 'rift';
      if (f.includes('basin') || f.includes('sediment')) return 'basin';
      if (f.includes('volcan')) return 'volcanic';
      if (f.includes('impact') || f.includes('crater')) return 'impact';
      if (f.includes('ice') || f.includes('cryo')) return 'ice';
      return 'plain';
    }
    function builderLocalFamily(x) {
      const f = String(x?.id || '').toLowerCase();
      if (f.includes('high') || f.includes('mount') || f.includes('rim') || f.includes('shoulder'))
        return 'highland';
      if (f.includes('slope') || f.includes('flank') || f.includes('foothill') || f.includes('margin'))
        return 'slope';
      if (f.includes('basin') || f.includes('floor') || f.includes('lowland') || f.includes('trough'))
        return 'basin';
      if (f.includes('rift') || f.includes('axis')) return 'rift';
      if (f.includes('fault') || f.includes('fracture') || f.includes('block')) return 'fault';
      if (f.includes('lava') || f.includes('vent') || f.includes('volcan')) return 'lava';
      if (f.includes('ejecta')) return 'ejecta';
      if (f.includes('ice') || f.includes('sublim')) return 'ice';
      return 'plain';
    }
    function terrainFromBuilderGeology(d, detail = true) {
      const h = globalThis.__ForgeNativeL2Resolve ? globalThis.__ForgeNativeL2Resolve(d) : null;
      if (
        !h?.domain?.weights?.length ||
        !h?.majorProvince?.weights?.length ||
        !h?.localRegion?.weights?.length
      )
        throw Error('P4.6D-2.1: Builder-Geometriehierarchie unvollständig');
      const cl = (v) => Math.max(0, Math.min(1, Number(v) || 0)),
        mix = (a, b, t) => a + (b - a) * t,
        dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
        ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot3(a, b)))) / Math.PI,
        globalReliefBudgetM = Math.max(
          250,
          Number(processState?.body?.mountainHeightLimitM) || Number(p.reliefM) || 3000,
        ),
        bud = {
          l0: globalReliefBudgetM * 0.55,
          l1: globalReliefBudgetM * 0.3,
          l2: globalReliefBudgetM * 0.12,
          detail: globalReliefBudgetM * 0.03,
        },
        field = (freq, salt) => n(d, Math.max(0.35, freq), salt),
        ridge = (x) => 1 - Math.abs(x);
      let l0Raw = 0,
        l0Rug = 0;
      for (const dw of h.domain.weights) {
        const x = dw.region || {},
          q = dw.weight,
          cfg0 =
            ForgeBuilderGeometryContracts.domain[builderDomainFamily(x)] ||
            ForgeBuilderGeometryContracts.domain.default,
          dyn = x.dynamicClass || dw.dynamicClass || dynamicGeologicalClassState(x, 0),
          cfg = {
            elevation: cfg0.elevation * dyn.reliefScale,
            depression: cfg0.depression * dyn.depressionScale,
            ruggedness: cl(cfg0.ruggedness * (0.55 + 0.75 * dyn.ruggedness)),
          },
          sc = Math.max(0.06, (Number(x.scale) || 0.22) * dyn.widthScale),
          dist = cl(ang(d, x.centerDirection) / sc),
          mask = 1 - smooth(0.52, 1.12, dist),
          phase = ((Number(x.seed) || p.seed) % 99991) * 0.000063,
          lobe = 0.75 + 0.25 * Math.sin(d[0] * 2.1 + d[1] * 1.7 + d[2] * 2.4 + phase);
        l0Raw += q * mask * lobe * (cfg.elevation - cfg.depression);
        l0Rug += q * cfg.ruggedness;
      }
      let l1Raw = 0,
        l1Rug = 0;
      for (const pw of h.majorProvince.weights) {
        const x = pw.region || {},
          q = pw.weight,
          cfg0 =
            ForgeBuilderGeometryContracts.province[builderProvinceFamily(x)] ||
            ForgeBuilderGeometryContracts.province.plain,
          dyn = x.dynamicClass || pw.dynamicClass || dynamicGeologicalClassState(x, 1),
          cfg = {
            elevation: cfg0.elevation * dyn.reliefScale,
            depression: cfg0.depression * dyn.depressionScale,
            axis: cl(cfg0.axis * (0.65 + 0.55 * dyn.ruggedness)),
          },
          sc = Math.max(0.045, (Number(x.scale) || 0.16) * dyn.widthScale),
          dist = cl(ang(d, x.centerDirection) / sc),
          mask = 1 - smooth(0.54, 1.08, dist),
          axis = Math.abs(dot3(d, x.axisDirection || [1, 0, 0])),
          band =
            x.shape === 'belt' || x.shape === 'linear' || x.shape === 'branching' ? ridge(axis * 2 - 1) : 1,
          profile = mask * mix(1, band, cfg.axis);
        l1Raw += q * profile * (cfg.elevation - cfg.depression);
        l1Rug += q * Math.abs(cfg.elevation - cfg.depression);
      }
      let l2Raw = 0,
        l2Rug = 0,
        sedimentSignal = 0,
        lavaSignal = 0,
        riftSignal = 0,
        orogenSignal = 0,
        impactSignal = 0,
        iceSignal = 0;
      for (const lw of h.localRegion.weights) {
        const q = lw.weight,
          fam = builderLocalFamily(lw),
          cfg0 = ForgeBuilderGeometryContracts.local[fam] || ForgeBuilderGeometryContracts.local.plain,
          ctx = lw.localContext || {},
          dyn = lw.dynamicClass || dynamicGeologicalClassState(lw, 2, null, ctx),
          cfg = {
            height: cfg0.height * dyn.reliefScale,
            valley: cfg0.valley * dyn.depressionScale,
            ruggedness: cl(cfg0.ruggedness * (0.5 + 0.85 * dyn.ruggedness)),
          },
          mask = (0.45 + 0.55 * cl(ctx.interiorWeight ?? 0.5)) * (0.65 + 0.35 * dyn.widthScale),
          localWave =
            field((3.4 + q * 5.2) / Math.max(0.35, dyn.widthScale), 7100 + String(lw.id).length * 37) *
            cfg.ruggedness *
            0.12;
        l2Raw += q * mask * (cfg.height - cfg.valley + localWave);
        l2Rug += q * cfg.ruggedness;
        sedimentSignal += q * cl(cfg.valley);
        lavaSignal += q * (fam === 'lava' ? dyn.volcanicScale : 0);
        riftSignal += q * (fam === 'rift' || fam === 'fault' ? dyn.extensionScale : 0);
        orogenSignal += q * (fam === 'highland' || fam === 'slope' ? dyn.compressionScale : 0);
        impactSignal += q * (fam === 'ejecta' || fam === 'basin' ? 1 : 0);
        iceSignal += q * (fam === 'ice' ? dyn.cryogenicScale : 0);
      }
      const l0 = Math.tanh(l0Raw) * bud.l0,
        l1 = Math.tanh(l1Raw) * bud.l1,
        l2 = Math.tanh(l2Raw) * bud.l2;
      let fine = 0;
      if (detail) {
        fine =
          (field(Math.max(14, p.radiusM / 2600), 7401) * 0.66 +
            field(Math.max(32, p.radiusM / 900), 7402) * 0.24 +
            field(Math.max(75, p.radiusM / 300), 7403) * 0.1) *
          bud.detail *
          mix(0.45, 1, cl((l0Rug + l1Rug + l2Rug) / 3));
      }
      let heightM = l0 + l1 + l2 + fine;
      heightM = Math.tanh(heightM / globalReliefBudgetM) * globalReliefBudgetM;
      const domain = h.domain.dominant,
        province = h.majorProvince.dominant,
        local = h.localRegion,
        dominant = local.dominant?.id || 'BuilderLocal',
        domainFamily = builderDomainFamily(domain),
        legacyDomain =
          domainFamily === 'orogenic'
            ? 'compression'
            : domainFamily === 'extensional'
              ? 'rift'
              : domainFamily === 'impact'
                ? 'ejecta'
                : domainFamily === 'volcanic'
                  ? 'lava'
                  : domainFamily === 'sedimentary'
                    ? 'sediment'
                    : domainFamily === 'cryogeologic'
                      ? 'iceRidge'
                      : 'highland',
        lavaM = Math.max(0, bud.l2 * lavaSignal * 0.3),
        sedimentM = Math.max(
          0,
          bud.l2 * sedimentSignal * Math.max(0.08, -heightM / globalReliefBudgetM + 0.12),
        ),
        volatileIceM = Math.max(0, bud.l2 * iceSignal * 0.24),
        mountainM = Math.max(0, l0 + l1 + l2),
        valleyM = Math.min(0, l0 + l1 + l2);
      return {
        heightM,
        basementM: l0 + l1,
        domain: legacyDomain,
        builderDomainId: domain.id || null,
        builderDomainArchetype: domain.archetypeId || null,
        builderDomainName: domain.name || domain.archetypeId || domain.id || 'Builder Domain',
        ageMa: p.surfaceAgeMa,
        material: p.material === 'waterIce' ? 'Wassereis' : 'Planet-Builder-Gestein',
        landform: local.dominant?.name || dominant,
        provinceId: province.id,
        structureWeight: cl((l0Rug + l1Rug + l2Rug) / 3),
        convergenceWeight: cl(orogenSignal),
        extensionWeight: cl(riftSignal),
        mountainM,
        valleyM,
        plainM: -Math.abs(l2) * 0.2,
        orogenyM: mountainM * cl(orogenSignal),
        riftM: valleyM * cl(riftSignal),
        lavaM,
        sedimentM,
        regolithM: Math.max(0, p.regolithM),
        coverM: sedimentM + volatileIceM,
        ejectaM: bud.l2 * impactSignal * 0.16,
        volatileIceM,
        temperatureK: p.meanTemperatureK + p.thermalContrastK * (0.5 - Math.abs(d[1])),
        mafic: cl(p.basaltFraction),
        craterReliefM: 0,
        craterRimWeight: cl(impactSignal * 0.18),
        craterEjectaWeight: cl(impactSignal * 0.16),
        province: {
          id: province.id || 'BuilderProvince',
          name: province.name || province.archetypeId || province.id || 'Builder Province',
        },
        builderTerrain: {
          version: 'P4.6D-2.4',
          source: 'PlanetBuilderGeometryAuthority',
          dynamicGeologicalClasses: true,
          parentInheritance: 'L0→L1→L2',
          bridgeRepair: true,
          localAuthority: 'weightedHierarchyOnly',
          globalBudgetSource: 'ScientificBodyReliefLimit',
          budgets: bud,
          l0M: l0,
          l1M: l1,
          l2M: l2,
          detailM: fine,
          domainWeights: h.domain.weights.map((x) => ({ id: x.id, weight: x.weight })),
          provinceWeights: h.majorProvince.weights.map((x) => ({ id: x.id, weight: x.weight })),
          localWeights: local.weights.map((x) => ({ id: x.id, weight: x.weight })),
          signals: {
            sediment: sedimentSignal,
            lava: lavaSignal,
            rift: riftSignal,
            orogeny: orogenSignal,
            impact: impactSignal,
            ice: iceSignal,
          },
        },
        dynamicGeology: {
          version: 'P4.6D-2.4',
          l0: h.domain.weights.map((x) => ({
            id: x.id,
            weight: x.weight,
            dynamicClass: x.dynamicClass || x.region?.dynamicClass,
          })),
          l1: h.majorProvince.weights.map((x) => ({
            id: x.id,
            parentDomainId: x.parentDomainId,
            weight: x.weight,
            dynamicClass: x.dynamicClass || x.region?.dynamicClass,
          })),
          l2: h.localRegion.weights.map((x) => ({
            id: x.id,
            parentProvinceId: x.parentProvinceId,
            weight: x.weight,
            dynamicClass: x.dynamicClass,
          })),
        },
        nativeL0Id: domain.id,
        nativeL0Weights: h.domain.weights.map((x) => ({ id: x.id, weight: x.weight })),
        nativeL1Id: province.id,
        nativeL1Weights: h.majorProvince.weights.map((x) => ({ id: x.id, weight: x.weight })),
        nativeL2Id: dominant,
        nativeL2Weights: local.weights.map((x) => ({ id: x.id, weight: x.weight })),
        geologyAuthority: 'P0 budget→weighted L0→weighted L1→weighted L2→GeometryContract',
        terrainSource: 'PlanetBuilderGeometryAuthority',
      };
    }

    // R2-BU1: scientific terrain from the bottom-up region field (P0 limits → L0 → L1 → L2).
    function terrainFromRegionField(d, detail = true) {
      const q = regionField.sample(d, detail),
        L = q.limits,
        cl = (v) => Math.max(0, Math.min(1, Number(v) || 0)),
        dom = q.l0Weights[0] || { id: 'L0', name: 'L0', family: 'stable' },
        prov = q.l1Weights[0] || { id: 'L1', name: 'L1' },
        loc = q.l2Weights[0] || { id: 'plain', name: 'Ebene', kind: 'plain' },
        share = {};
      for (const z of q.l2Weights) share[z.kind] = (share[z.kind] || 0) + z.weight;
      const k = loc.kind,
        legacyDomain =
          k === 'mountain' || k === 'scarp' || k === 'upland'
            ? 'compression'
            : k === 'rift' || k === 'fault'
              ? 'rift'
              : k === 'lava' || k === 'volcanic'
                ? 'lava'
                : k === 'impact'
                  ? loc.id === 'crater-floor' || loc.id === 'mare-fill'
                    ? 'basin'
                    : 'ejecta'
                  : k === 'ice'
                    ? p.material === 'nitrogenIce'
                      ? 'volatilePlain'
                      : 'iceRidge'
                    : k === 'valley'
                      ? 'sediment'
                      : dom.family === 'sedimentary'
                        ? 'sediment'
                        : p.pressurePa < 100
                          ? 'regolith'
                          : 'highland';
      const relief = q.l1M + q.l2M,
        atm = p.pressurePa > 100,
        lapse = atm
          ? ((p.gravityMs2 * Math.max(0.002, p.gasMolarMass)) / (3.5 * 8.314)) *
            (p.liquid === 'water' ? 0.66 : 1)
          : 0;
      const temperatureK =
        p.meanTemperatureK + p.thermalContrastK * (0.5 - Math.abs(d[1])) - lapse * Math.max(0, q.heightM);
      const lavaShare = cl((share.lava || 0) + (share.volcanic || 0) * 0.6),
        lavaM = p.material === 'silicate' ? lavaShare * Math.max(5, p.lavaThicknessM * 0.08 + 20) : 0;
      const plainShare = cl((share.plain || 0) + (share.valley || 0)),
        sedimentM = atm ? plainShare * Math.max(0, p.sedimentM) * (q.heightM < 0 ? 1 : 0.5) : 0;
      const volatileIceM = p.material === 'nitrogenIce' ? cl(share.ice || 0) * 20 : 0,
        regolithM = Math.max(0, p.regolithM) * (1 - 0.7 * lavaShare) * (1 - 0.5 * cl(share.mountain || 0));
      return {
        heightM: q.heightM,
        basementM: q.l0M + q.l1M,
        domain: legacyDomain,
        builderDomainId: dom.id,
        builderDomainArchetype: dom.archetypeId || null,
        builderDomainName: dom.name,
        ageMa: lavaShare > 0.5 ? p.renewalAgeMa : p.surfaceAgeMa,
        material:
          p.material === 'waterIce'
            ? 'Wassereis'
            : p.material === 'nitrogenIce'
              ? 'Stickstoffeis'
              : p.basaltFraction > 0.55 || lavaShare > 0.5
                ? 'Basaltische Kruste'
                : 'Silikatische Kruste',
        landform: loc.name,
        provinceId: prov.id,
        structureWeight: cl(q.ruggedness),
        convergenceWeight: cl(q.mountainShare),
        extensionWeight: cl((share.rift || 0) + (share.fault || 0) + (share.scarp || 0) * 0.5),
        mountainM: Math.max(0, relief),
        valleyM: Math.min(0, relief),
        plainM: -Math.abs(q.detailM) * 0.2 * (share.plain || 0),
        orogenyM: Math.max(0, relief) * cl(q.mountainShare),
        riftM: Math.min(0, relief) * cl(share.rift || 0),
        lavaM,
        sedimentM,
        regolithM,
        coverM: sedimentM + regolithM + volatileIceM,
        ejectaM: Math.max(0, q.crater.ej) * 20,
        volatileIceM,
        temperatureK,
        latitude: d[1],
        mafic: cl(p.basaltFraction + lavaShare * 0.3),
        craterReliefM: 0,
        craterRimWeight: cl(q.crater.rim),
        craterEjectaWeight: cl(q.crater.ej),
        province: { id: prov.id, name: prov.name },
        regionL2: q.l2Weights,
        regionSlope: q.slope,
        regionGrad: [q.gradE, q.gradN],
        regionChannel: q.channelW,
        regionGlacierM: q.glacierM,
        regionMountainShare: q.mountainShare,
        regionLimits: L,
        builderTerrain: {
          version: 'R2-BU1',
          source: 'PlanetRegionField',
          bottomUp: 'P0→L0→L1→L2→Biome',
          budgets: {
            l0: Math.max(1, L.crustContrastM),
            l1: L.Hmax * 0.6,
            l2: L.Hmax * 0.2,
            detail: L.Hmax * 0.04,
          },
          l0M: q.l0M,
          l1M: q.l1M,
          l2M: q.l2M,
          detailM: q.detailM,
          craterM: q.craterM,
          domainWeights: q.l0Weights.map((x) => ({ id: x.id, weight: x.weight })),
          provinceWeights: q.l1Weights.map((x) => ({ id: x.id, weight: x.weight })),
          localWeights: q.l2Weights.map((x) => ({ id: x.id, weight: x.weight })),
          signals: {
            orogeny: q.mountainShare,
            valley: q.valleyShare,
            lava: lavaShare,
            impact: cl(share.impact || 0),
            ice: cl(share.ice || 0),
          },
        },
        nativeL0Id: dom.id,
        nativeL0Weights: q.l0Weights.map((x) => ({ id: x.id, weight: x.weight })),
        nativeL1Id: prov.id,
        nativeL1Weights: q.l1Weights.map((x) => ({ id: x.id, weight: x.weight })),
        nativeL2Id: loc.id,
        nativeL2Weights: q.l2Weights.map((x) => ({ id: x.id, weight: x.weight })),
        geologyAuthority: 'R2-BU1 P0 limits→L0 partition→L1 structures→L2 zones',
        terrainSource: 'PlanetRegionField',
      };
    }

    function terrain(d, detail = true) {
      const scientific = !!(p.nativeScientific || p.scientificBodyAuthority || p.__scientific),
        hierarchy = globalThis.PlanetBuilderRuntime?.geologyAuthority === 'hierarchy';
      if (scientific && regionField) return terrainFromRegionField(d, detail);
      if (scientific) {
        if (!hierarchy)
          throw Error('P4.6D-2: Scientific Terrain benötigt vollständige Planet-Builder-Geologie');
        return terrainFromBuilderGeology(d, detail);
      }
      const legacy = applyScientificProcesses(terrainNative(d, detail), d),
        geoContext = forgeBuildGeoContext(p, legacy, d),
        geoProvince = forgeResolveGeoProvince(geoContext, d, n),
        forgeRegion = forgeResolveGeologyRegion(d, p, n, geoContext, geoProvince);
      return {
        ...legacy,
        forgeRegion: forgeRegion?.dominant?.id || null,
        forgeRegionName: forgeRegion?.dominant?.name || null,
        forgeRegionWeights: forgeRegion?.weights || [],
        geoContext,
        geoProvince,
        geologyAuthority: 'legacyNonScientific',
        terrainSource: 'legacyNonScientific',
      };
    }

    const integration = Array.from({ length: 768 }, (_, i) =>
      geographic(Math.asin(1 - (2 * (i + 0.5)) / 768), i * 2.399963229728653),
    );
    const geometryInfluenceSamples = integration.map((d) => terrain(d, false)),
      heights = geometryInfluenceSamples.map((s) => s.heightM);
    let sea = -1e9;
    const geometryInfluenceAudit = (() => {
      const keys = ['l0M', 'l1M', 'l2M', 'detailM'],
        stats = {};
      for (const k of keys) {
        const a = geometryInfluenceSamples.map((s) => Number(s.builderTerrain?.[k]) || 0),
          abs = a.map(Math.abs);
        stats[k] = {
          minM: Math.min(...a),
          maxM: Math.max(...a),
          meanAbsM: abs.reduce((q, v) => q + v, 0) / abs.length,
          rmsM: Math.sqrt(a.reduce((q, v) => q + v * v, 0) / a.length),
          nonTrivialFraction: a.filter((v) => Math.abs(v) > 0.01).length / a.length,
        };
      }
      const final = geometryInfluenceSamples.map((s) => Number(s.heightM) || 0),
        absSum = geometryInfluenceSamples.map(
          (s) =>
            Math.abs(s.builderTerrain?.l0M || 0) +
            Math.abs(s.builderTerrain?.l1M || 0) +
            Math.abs(s.builderTerrain?.l2M || 0) +
            Math.abs(s.builderTerrain?.detailM || 0),
        );
      return Object.freeze({
        version: 'P4.6D-2.3',
        samples: geometryInfluenceSamples.length,
        stats,
        final: {
          minM: Math.min(...final),
          maxM: Math.max(...final),
          meanAbsM: final.reduce((q, v) => q + Math.abs(v), 0) / final.length,
        },
        meanAbsoluteComponentSumM: absSum.reduce((q, v) => q + v, 0) / absSum.length,
        authority: 'PlanetBuilder dynamic L0→L1→L2 inheritance → Geometry Contracts → heightM',
        dynamicClasses: true,
      });
    })();
    globalThis.ForgeGeometryInfluenceAudit = geometryInfluenceAudit;
    if (typeof parent !== 'undefined')
      parent.postMessage(
        { source: 'ForgePlanetSim', type: 'geometryInfluence:audit', data: geometryInfluenceAudit },
        '*',
      );
    const rankedHeights = heights.slice().sort((a, b) => a - b),
      heightAt = (q) => rankedHeights[Math.floor((rankedHeights.length - 1) * q)];
    const colorLowM = heightAt(0.04),
      colorHighM = Math.max(colorLowM + 1, heightAt(0.96));
    const scientificVolatiles = p.__scientific?.volatiles || globalThis.PlanetBuilderRuntime?.volatiles || {},
      liquidClass = String(scientificVolatiles.dominantLiquidClass || p.liquid || 'none'),
      gelM = Math.max(0, Number(scientificVolatiles.globalEquivalentLayerM ?? p.volatileDepthM) || 0),
      hydrosphereActive = liquidClass !== 'none' && gelM > 0;
    if (hydrosphereActive) {
      let lo = Math.min(...heights),
        hi = Math.max(...heights) + gelM;
      for (let i = 0; i < 42; i++) {
        const mid = (lo + hi) / 2,
          depth = heights.reduce((a, h) => a + Math.max(0, mid - h), 0) / heights.length;
        if (depth > gelM) hi = mid;
        else lo = mid;
      }
      sea = (lo + hi) / 2;
    }
    const liquidCoverage = hydrosphereActive ? heights.filter((h) => h < sea).length / heights.length : 0,
      hydroState = Object.freeze({
        version: 'P4.6E-2',
        authority: 'ScientificHydrosphere',
        liquidClass,
        globalEquivalentLayerM: gelM,
        active: hydrosphereActive,
        seaLevelM: hydrosphereActive ? sea : 0,
        estimatedLiquidCoverage: liquidCoverage,
        samples: heights.length,
      });
    p = Object.freeze({
      ...p,
      liquid: liquidClass,
      volatileDepthM: gelM,
      water: hydrosphereActive,
      seaLevelM: hydroState.seaLevelM,
      estimatedLiquidCoverage: liquidCoverage,
      hydrosphereAuthority: 'P4.6E-2',
      hydrosphereState: hydroState,
    });
    if (typeof ForgeEnvironmentVisibilityAudit !== 'undefined')
      ForgeEnvironmentVisibilityAudit.update({
        stage: 'profile-built',
        seed: p.seed,
        material: p.material,
        iceFraction: Number(p.iceFraction) || 0,
        liquidClass,
        globalEquivalentLayerM: gelM,
        hydrosphereActive,
        seaLevelM: p.seaLevelM,
        estimatedLiquidCoverage: p.estimatedLiquidCoverage,
        terrainSource: 'PlanetBuilderGeometryAuthority',
        geologyBridge: 'P4.6D-2.1',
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
      const liquidDepthHere = p.water ? Math.max(0, sea - s.heightM) : 0,
        regionBiome = regionField
          ? regionField.biome(s, {
              liquidDepthM: liquidDepthHere,
              seaLevelM: p.water ? sea : 0,
              dir: direction,
              env: environment,
              planet: { tilt: p.axialTiltDeg, rot: p.rotationPeriodS, teff: starTeff },
            })
          : null;
      return {
        ...s,
        regionBiome,
        biome: regionBiome ? regionBiome.id : (domains[s.domain] || domains.highland).name,
        color,
        surfaceDetail,
        emission: 0,
        layers,
        processes: [...(s.lavaM > 1 ? ['lava'] : []), ...(s.coverM > 0 ? ['regolith'] : []), s.domain],
        liquidClass: p.liquid,
        liquidDepthM: p.water ? Math.max(0, sea - s.heightM) : 0,
        hydrosphereAuthority: p.hydrosphereAuthority || null,
        seaLevelM: p.seaLevelM,
        estimatedLiquidCoverage: p.estimatedLiquidCoverage,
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
      setEnvironment(e) {
        environment = e || null;
      },
      environment: () => environment,
      biomeNames: regionField ? regionField.biomeNames : () => ({}),
      biosphere: () => (regionField ? regionField.biosphere : null),
      regionField: regionField
        ? Object.freeze({
            version: regionField.version,
            limits: regionField.limits,
            domains: regionField.domains,
            provinces: regionField.provinces,
            craterLevels: regionField.craterLevels,
            sample: regionField.sample,
          })
        : null,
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
  const api = Object.freeze({
    ...U,
    version: '3.2.35-dev.1',
    fields,
    materials,
    domains,
    types,
    sources,
    generateProfile,
    profile,
    createPlanet,
  });
  // Worker source marker (exact text required): root.PlanetSim3Core=
  root.PlanetSim3Core = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
