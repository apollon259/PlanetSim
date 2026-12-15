/* PlanetSim 3 Lab — rendering and tool UI. Standalone; no legacy imports. */
(() => {
  'use strict';
  const C = PlanetSim3Core,
    G = GasPlanetSim1Core,
    T = THREE,
    $ = (id) => document.getElementById(id),
    N = 12;
  const PlanetBuilderRuntime = (window.PlanetBuilderRuntime = {
    version: 'P4.6A-5',
    contract: null,
    p0: null,
    l0: null,
    domains: null,
    provinces: null,
    biomes: [],
    surfaces: [],
    surfaceByBiome: new Map(),
    scientificPlanet: null,
    formationState: null,
    atmosphere: null,
    volatiles: null,
    thermal: null,
    nativeProfile: null,
    revision: 0,
  });
  const ForgeEnvironmentVisibilityAudit = (window.ForgeEnvironmentVisibilityAudit = {
    version: 'P4.6E-2.2',
    last: null,
    update(data) {
      this.last = Object.freeze({ ...data, time: performance.now() });
      parent.postMessage({ source: 'ForgePlanetSim', type: 'environmentAudit:state', data: this.last }, '*');
    },
  });
  function applyPlanetBuilderRuntime(data) {
    const r = PlanetBuilderRuntime;
    r.contract = data || {};
    r.p0 = data?.p0 || null;
    r.l0 = data?.l0 || null;
    r.domains = data?.hierarchy?.domains || null;
    r.provinces = data?.hierarchy?.provinces || null;
    r.biomes = Array.isArray(data?.biomes) ? data.biomes : [];
    r.surfaces = Array.isArray(data?.surfaces) ? data.surfaces : [];
    r.surfaceByBiome = new Map(
      r.surfaces.map((x) => [x.biomeId || String(x.id || '').replace(/^surface\./, ''), x]),
    );
    r.revision++;
    r.geologyAuthority =
      r.p0 && r.l0 && r.domains?.instances?.length && r.provinces?.instances?.length
        ? 'hierarchy'
        : 'legacyDefinitions';
    if (
      r.geologyAuthority === 'legacyDefinitions' &&
      Array.isArray(data?.geologyDefinitions) &&
      C.forgeSetGeologyDefinitions
    )
      C.forgeSetGeologyDefinitions(data.geologyDefinitions);
    else if (r.geologyAuthority === 'hierarchy' && C.forgeSetGeologyDefinitions)
      C.forgeSetGeologyDefinitions([]);
    ForgeBiomeResolver.rules = r.biomes
      .filter((x) => x && x.enabled !== false)
      .map((x, i) => ({
        id: x.id,
        enabled: true,
        domain: 'any',
        source: 'plain',
        min: 0,
        feather: 1,
        strength: Math.max(0, Math.min(1, Number(x.priority ?? 0.5))),
        channel: i % 4,
      }));
    ForgeBiomeResolver.revision++;
    parent.postMessage(
      {
        source: 'ForgePlanetSim',
        type: 'planetBuilder:authorityState',
        data: {
          version: r.version,
          revision: r.revision,
          p0: !!r.p0,
          l0: !!r.l0,
          domains: (r.domains?.instances || []).length,
          provinces: (r.provinces?.instances || []).length,
          biomes: r.biomes.length,
          surfaces: r.surfaces.length,
          templateAuthority: false,
          referenceFamilyAuthority: false,
        },
      },
      '*',
    );
  }
  addEventListener('message', (e) => {
    const q = e.data || {};
    if (q.source === 'Forge3D' && q.type === 'planetBuilder:authority') applyPlanetBuilderRuntime(q.value);
  });
  const ForgeBiomeResolver = (window.ForgeBiomeResolver = {
    rules: [],
    revision: 0,
    resolve(p, s, slope = 0) {
      const base = PlanetSimLandscape.habitat(p, s, slope),
        out = base.weights.slice(),
        rt = PlanetBuilderRuntime;
      if (s && s.regionBiome && Array.isArray(s.regionBiome.slots)) {
        const b = s.regionBiome,
          w = b.slots.slice(),
          st = C.clamp((slope - 0.35) / 0.45, 0, 1);
        w[0] += st * 0.7;
        w[1] *= 1 - st * 0.6;
        const t = w.reduce((a, x) => a + x, 0) || 1;
        return {
          ...base,
          name: b.id,
          weights: w.map((x) => x / t),
          biomeWeights: b.weights,
          parentRegionId: b.parentRegionId,
          biological: false,
          resolverRevision: rt.revision,
        };
      }
      if (rt.biomes.length && rt.surfaces.length) {
        const candidates = rt.biomes.filter(
          (b) =>
            b.enabled !== false &&
            (!Array.isArray(b.allowedGeology) ||
              !b.allowedGeology.length ||
              b.allowedGeology.includes(s.forgeRegion) ||
              b.allowedGeology.includes(s.domain)),
        );
        candidates.sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
        const bio = candidates[0],
          surf =
            bio && (rt.surfaceByBiome.get(bio.id) || rt.surfaces.find((x) => x.id === bio.surfaceTruthId));
        if (surf && Array.isArray(surf.materials)) {
          out.fill(0);
          const slots = ['rock', 'fines', 'gravel', 'ice'];
          for (const m of surf.materials) {
            const name = String(m.materialId || '').toLowerCase();
            let idx = name.includes('ice')
              ? 3
              : name.includes('gravel') || name.includes('clast')
                ? 2
                : name.includes('fine') || name.includes('sediment') || name.includes('dust')
                  ? 1
                  : 0;
            out[idx] += Math.max(0, Number(m.weight) || 0);
          }
          const total = out.reduce((a, b) => a + b, 0) || 1;
          for (let i = 0; i < 4; i++) out[i] /= total;
          return { ...base, name: bio.name || bio.id, weights: out, resolverRevision: rt.revision };
        }
      }
      for (const r of this.rules) {
        if (r.enabled === false) continue;
        let v = 1;
        if (r.domain && r.domain !== 'any') v *= s.domain === r.domain ? 1 : 0;
        let q = 0;
        if (r.source === 'valley') q = Math.max(0, -s.valleyM) / (p.reliefM || 1);
        else if (r.source === 'mountain') q = Math.max(0, s.mountainM) / (p.reliefM || 1);
        else if (r.source === 'plain') q = Math.max(0, -s.plainM) / (p.reliefM || 1);
        else if (r.source === 'slope') q = slope;
        else if (r.source === 'sediment') q = Math.max(0, s.sedimentM) / Math.max(1, p.sedimentM);
        else if (r.source === 'lava') q = Math.max(0, s.lavaM) / Math.max(1, p.lavaThicknessM);
        else if (r.source === 'rift') q = s.extensionWeight || 0;
        else if (r.source === 'convergence') q = s.convergenceWeight || 0;
        v *= C.smooth(r.min, r.min + r.feather, q) * C.clamp(r.strength, 0, 1);
        if (v <= 0) continue;
        const target = [0, 0, 0, 0];
        target[Math.max(0, Math.min(3, r.channel | 0))] = 1;
        for (let i = 0; i < 4; i++) out[i] = C.mix(out[i], target[i], v);
      }
      const sum = out.reduce((a, b) => a + b, 0) || 1;
      return { ...base, weights: out.map((x) => x / sum), resolverRevision: this.revision };
    },
    setRules(rules) {
      this.rules = Array.isArray(rules) ? rules.map((r) => ({ ...r })) : [];
      this.revision++;
      if (typeof terrainDetail !== 'undefined' && terrainDetail && terrainDetail.reset) terrainDetail.reset();
      topologyRevision++;
      return this.rules;
    },
  });
  // Balanced avoids over-refining long near-horizon views; high remains available
  // when the user wants tighter screen-space terrain error.
  const qualities = {
    eco: { tiles: 200, pixels: 4, dpr: 1 },
    balanced: { tiles: 1000, pixels: 7.8, dpr: 1.25 },
    high: { tiles: 1500, pixels: 2.1, dpr: 1.75 },
  };
  let quality = qualities.balanced,
    planet = C.createPlanet(C.generateProfile(240923, 'arid')),
    roots = [],
    disposed = false,
    contextLost = false;
  let gasPlanet = G.createPlanet(G.generateProfile(240923, 'jupiter'));
  let lat = 0.28,
    lon = 0.62,
    altitude = planet.profile.radiusM * 1.8,
    targetAltitude = altitude,
    tilt = 0,
    heading = 0;
  let rockyViewState = null,
    gasViewState = {
      lat: 0.24,
      lon: 0.35,
      altitude: gasPlanet.profile.radiusM * 1.8,
      targetAltitude: gasPlanet.profile.radiusM * 1.8,
      tilt: 0,
      heading: 0,
    },
    currentBodyClass = 'rocky';
  let starMode = false,
    starState = null,
    starView = null;
  const isGas = () => $('bodyClass').value === 'gas',
    activeRadius = () =>
      isGas()
        ? starMode && starState
          ? starState.profile.radiusM
          : gasPlanet.profile.radiusM
        : planet.profile.radiusM;
  let cameraPosition = [0, 0, 0],
    sunAngle = (35 * Math.PI) / 180,
    lastTime = performance.now(),
    frame = 0,
    fps = 0,
    frames = 0,
    fpsAt = lastTime;
  let lastHud = 0,
    tileCount = 0,
    buildCount = 0,
    splitCount = 0,
    mergeCount = 0,
    frameMs = 0,
    terrainBuildMs = 0,
    terrainBuildMaxMs = 0,
    topologyOpsThisFrame = 0,
    topologyOpsMax = 0;
  const phaseMs = { camera: 0, lod: 0, stitch: 0, render: 0 },
    phaseMaxMs = { camera: 0, lod: 0, stitch: 0, render: 0 };
  let topologyRevision = 0,
    stitchedRevision = -1,
    lodCacheRevision = -1,
    lodLeafCache = [],
    lodBranchCache = [],
    lodAllCache = [],
    lodWarmTurn = 0;
  const localWarmRadiusM = 50000,
    localWarmAltitudeM = 1500,
    localRetainRadiusM = 100000,
    localRetainAltitudeM = 5000;
  let localLodAnchorDir = null,
    localLodAnchorStartedMs = 0,
    lodBackgroundNextFrame = 0;
  const localLodAnchorMoveM = 12000,
    localWarmRampMs = 9000;
  const keys = new Set(),
    pointers = new Map(),
    errors = [],
    disposers = [];
  let surfaceCache = new Map();
  const canvas = $('view'),
    stage = $('stage'),
    scene = new T.Scene(),
    camera = new T.PerspectiveCamera(48, 1, 0.1, 1e8);
  let renderer;
  try {
    renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: true,
    });
  } catch (e) {
    $('error').textContent = 'WebGL konnte nicht gestartet werden: ' + e.message;
    $('error').classList.remove('hidden');
    return;
  }
  renderer.setClearColor(0x03070c);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  // Retain stitched geometric normals. Small material relief only affects light.
  const terrainMaterial = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    flatShading: false,
    side: T.FrontSide,
  });
  const forgeInspectorStyle = {
    surfaceStrength: 1,
    appearanceStrength: 1,
    waterStrength: 1,
    surfaceTint: [1, 1, 1],
    waterTint: [1, 1, 1],
  };
  const terrainArtifactDebug = { mode: 'normal', revision: 0 };
  window.__TerrainArtifactDebug = terrainArtifactDebug;
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D' || m.type !== 'terrainArtifact:setMode') return;
    const allowed = [
      'normal',
      'scatterOff',
      'detailOff',
      'shadowsOff',
      'flatColor',
      'atmosphereOff',
      'vertexOnly',
      'textureOnly',
      'masksOff',
      'vertexRgb',
    ];
    terrainArtifactDebug.mode = allowed.includes(m.value) ? m.value : 'normal';
    terrainArtifactDebug.revision++;
    terrainMaterial.vertexColors = !['flatColor', 'textureOnly'].includes(terrainArtifactDebug.mode);
    terrainMaterial.color.set(
      ['flatColor', 'textureOnly'].includes(terrainArtifactDebug.mode) ? 0x8a674f : 0xffffff,
    );
    const u = terrainMaterial.userData.shader?.uniforms;
    if (u) {
      u.artifactVertexOnly.value = terrainArtifactDebug.mode === 'vertexOnly' ? 1 : 0;
      u.artifactTextureOnly.value = terrainArtifactDebug.mode === 'textureOnly' ? 1 : 0;
      u.artifactMasksOff.value = terrainArtifactDebug.mode === 'masksOff' ? 1 : 0;
      u.artifactVertexRgb.value = terrainArtifactDebug.mode === 'vertexRgb' ? 1 : 0;
    }
    terrainMaterial.needsUpdate = true;
    parent.postMessage(
      {
        source: 'ForgePlanetSim',
        type: 'terrainArtifact:state',
        data: { mode: terrainArtifactDebug.mode, revision: terrainArtifactDebug.revision },
      },
      '*',
    );
  });

  window.ForgeDynamicGeologicalClasses = Object.freeze({
    version: 'P4.6D-2.4',
    planetDriven: true,
    parentInheritance: ['L0→L1', 'L1→L2'],
    geometryContracts: 'instance-parameterized',
    auditPreserved: true,
  });
  window.ForgeGeologyLayerBinding = Object.freeze({
    version: 'P5.10R1',
    source: 'planet.sample nativeL0/nativeL1/nativeL2 + PlanetBuilderRuntime.contract.potential',
    recolor: 'canonical mapMode rebuild',
  });
  const ForgePlanetViz = (window.ForgePlanetViz = {
    hashColor(id, salt = 0) {
      let h = 2166136261 ^ salt;
      for (const c of String(id || 'none')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      const hue = ((h >>> 0) % 360) / 360,
        s = 0.72,
        l = 0.55,
        Cc = (1 - Math.abs(2 * l - 1)) * s,
        x = Cc * (1 - Math.abs(((hue * 6) % 2) - 1)),
        m = l - Cc / 2;
      let r = 0,
        g = 0,
        b = 0,
        k = Math.floor(hue * 6) % 6;
      if (k === 0) {
        r = Cc;
        g = x;
      } else if (k === 1) {
        r = x;
        g = Cc;
      } else if (k === 2) {
        g = Cc;
        b = x;
      } else if (k === 3) {
        g = x;
        b = Cc;
      } else if (k === 4) {
        r = x;
        b = Cc;
      } else {
        r = Cc;
        b = x;
      }
      return [r + m, g + m, b + m];
    },
    weightedColor(weights, salt = 0) {
      const a = Array.isArray(weights) ? weights : [];
      if (!a.length) return [0.15, 0.17, 0.2];
      let sum = 0,
        c = [0, 0, 0];
      for (const w of a) {
        const q = Math.max(0, Number(w.weight) || 0),
          col = this.hashColor(w.id || w.archetypeId, salt);
        sum += q;
        c[0] += q * col[0];
        c[1] += q * col[1];
        c[2] += q * col[2];
      }
      return sum ? c.map((v) => v / sum) : [0.15, 0.17, 0.2];
    },
    transitionColor(weights) {
      const a = (Array.isArray(weights) ? weights : [])
          .map((x) => Math.max(0, Number(x.weight) || 0))
          .sort((x, y) => y - x),
        dominant = a[0] || 0,
        second = a[1] || 0,
        mixv = C.clamp(1 - (dominant - second), 0, 1);
      return [C.mix(0.08, 0.96, mixv), C.mix(0.18, 0.72, dominant), C.mix(0.88, 0.12, mixv)];
    },
    signedContribution(value, budget) {
      const x = C.clamp((Number(value) || 0) / Math.max(1, Math.abs(Number(budget) || 1)), -1, 1),
        a = Math.abs(x);
      return x < 0
        ? [C.mix(0.12, 0.04, a), C.mix(0.14, 0.48, a), C.mix(0.18, 0.98, a)]
        : [C.mix(0.18, 0.98, a), C.mix(0.16, 0.3, a), C.mix(0.18, 0.08, a)];
    },
    potentialValue(mode) {
      const q = globalThis.PlanetBuilderRuntime?.contract?.potential || {},
        map = {
          'l0-deformationPotential': q.interior?.deformationPotential ?? q.tectonics?.deformationPotential,
          'l0-compressionPotential': q.tectonics?.compressionPotential,
          'l0-extensionPotential': q.tectonics?.extensionPotential,
          'l0-thermalActivityPotential': q.volcanism?.thermalActivityPotential,
          'l0-surfaceRenewalPotential':
            q.interior?.surfaceRenewalPotential ?? q.volcanism?.surfaceRenewalPotential,
          'l0-surfacePreservationPotential':
            q.interior?.surfacePreservationPotential ?? q.impacts?.surfacePreservationPotential,
          'l0-impactPreservationPotential': q.impacts?.impactPreservationPotential,
          'l0-materialMobilityPotential': q.transport?.materialMobilityPotential,
        };
      return C.clamp(Number(map[mode]) || 0, 0, 1);
    },
    heat(v) {
      v = C.clamp(Number(v) || 0, 0, 1);
      return v < 0.5
        ? [C.mix(0.05, 0.92, v * 2), C.mix(0.18, 0.78, v * 2), C.mix(0.52, 0.12, v * 2)]
        : [0.92, C.mix(0.78, 0.16, (v - 0.5) * 2), 0.08];
    },
    landformColor(p, s) {
      const r = p.reliefM || 1,
        m = C.clamp((Math.max(0, s.mountainM) / r) * 3, 0, 1),
        v = C.clamp((Math.max(0, -s.valleyM) / r) * 3, 0, 1),
        pl = C.clamp((Math.max(0, -s.plainM) / r) * 4, 0, 1),
        ri = C.clamp(s.extensionWeight || 0, 0, 1),
        co = C.clamp(s.convergenceWeight || 0, 0, 1),
        la = C.clamp(Math.max(0, s.lavaM) / Math.max(1, p.lavaThicknessM), 0, 1),
        se = C.clamp(Math.max(0, s.sedimentM) / Math.max(1, p.sedimentM), 0, 1);
      let c = [0.12, 0.16, 0.2],
        best = 0;
      for (const [w, col] of [
        [m, [0.72, 0.25, 0.18]],
        [v, [0.12, 0.42, 0.82]],
        [pl, [0.22, 0.68, 0.32]],
        [ri, [0.72, 0.22, 0.78]],
        [co, [0.95, 0.52, 0.12]],
        [la, [0.92, 0.12, 0.06]],
        [se, [0.75, 0.67, 0.28]],
      ])
        if (w > best) {
          best = w;
          c = col;
        }
      return c.map((x) => C.mix(0.12, x, 0.35 + 0.65 * best));
    },
    zoneColor(b) {
      if (!b || !b.b0) return [0.15, 0.17, 0.2];
      const t = {
          frost: [0.86, 0.9, 0.98],
          cold: [0.55, 0.72, 0.92],
          cool: [0.3, 0.62, 0.68],
          temperate: [0.3, 0.66, 0.3],
          warm: [0.86, 0.78, 0.3],
          hot: [0.9, 0.5, 0.18],
          hothouse: [0.8, 0.15, 0.1],
        }[b.b0.thermal] || [0.5, 0.5, 0.5],
        m =
          { hyperarid: 0.25, arid: 0.45, semiarid: 0.7, subhumid: 0.88, humid: 1, dry: 0.35 }[
            b.b0.moisture
          ] ?? 1,
        g = (t[0] + t[1] + t[2]) / 3,
        tan = [0.78, 0.66, 0.48];
      return t.map((v, i) => C.mix(C.mix(g, tan[i], 0.6), v, m));
    },
    envColor(s, mode) {
      const b = s.regionBiome;
      if (!b) return [0.15, 0.17, 0.2];
      const c = b.climate || {},
        h = b.hydro;
      if (mode === 'bio-zone') return this.zoneColor(b);
      if (mode === 'bio-class') return this.weightedColor(b.weights, 523);
      if (mode === 'bio-micro')
        return b.b2 && b.b2.length
          ? this.weightedColor(b.b2, 523).map((v) =>
              C.mix(0.18, v, Math.min(1, b.b2.reduce((a, x) => a + x.weight, 0) * 1.6)),
            )
          : [0.18, 0.19, 0.21];
      if (mode === 'bio-temp') {
        const v = C.clamp(((c.T || 0) - 200) / 120, 0, 1);
        return this.heat(v);
      }
      if (mode === 'bio-arid') {
        const v = C.clamp(Math.log10((c.AI || 0) + 0.01) / 2.5 + 0.8, 0, 1);
        return v < 0.5
          ? [C.mix(0.62, 0.85, v * 2), C.mix(0.38, 0.75, v * 2), C.mix(0.18, 0.35, v * 2)]
          : [
              C.mix(0.85, 0.12, (v - 0.5) * 2),
              C.mix(0.75, 0.55, (v - 0.5) * 2),
              C.mix(0.35, 0.85, (v - 0.5) * 2),
            ];
      }
      if (mode === 'bio-water') {
        if (!h) return [0.2, 0.2, 0.22];
        if (h.basin > 2) return [0.55, 0.3, 0.75];
        const rt = globalThis.__biomeRiverT || 5,
          r = C.clamp((h.acc - (rt - 2.5)) / 2.5, 0, 1);
        return h.river ? [0.15, 0.55, 1] : [C.mix(0.22, 0.1, r), C.mix(0.2, 0.35, r), C.mix(0.18, 0.7, r)];
      }
      return null;
    },
    biomeColor(p, s, slope) {
      const q = ForgeBiomeResolver.resolve(p, s, slope).weights,
        pal = [
          [0.82, 0.28, 0.18],
          [0.88, 0.72, 0.22],
          [0.46, 0.43, 0.4],
          [0.35, 0.72, 0.92],
        ],
        j = q.indexOf(Math.max(...q));
      return pal[j];
    },
    materialColor(p, s, slope) {
      const q = ForgeBiomeResolver.resolve(p, s, slope).weights,
        pal = [
          [0.33, 0.31, 0.28],
          [0.72, 0.5, 0.25],
          [0.4, 0.37, 0.34],
          [0.63, 0.78, 0.84],
        ];
      return [0, 1, 2].map((k) => q.reduce((a, w, j) => a + w * pal[j][k], 0));
    },
    color(p, s, slope, mode) {
      if (mode === 'geodomains') return this.weightedColor(s.nativeL0Weights, 101);
      if (mode === 'geoprovinces') return this.weightedColor(s.nativeL1Weights, 211);
      if (mode === 'georegions') return this.weightedColor(s.nativeL2Weights, 307);
      if (mode === 'geoweights') return this.transitionColor(s.nativeL2Weights);
      if (mode === 'geo-l0M')
        return this.signedContribution(s.builderTerrain?.l0M, s.builderTerrain?.budgets?.l0);
      if (mode === 'geo-l1M')
        return this.signedContribution(s.builderTerrain?.l1M, s.builderTerrain?.budgets?.l1);
      if (mode === 'geo-l2M')
        return this.signedContribution(s.builderTerrain?.l2M, s.builderTerrain?.budgets?.l2);
      if (mode === 'geo-detailM')
        return this.signedContribution(s.builderTerrain?.detailM, s.builderTerrain?.budgets?.detail);
      if (mode === 'geo-finalM')
        return this.signedContribution(
          s.heightM,
          (s.builderTerrain?.budgets?.l0 || 0) +
            (s.builderTerrain?.budgets?.l1 || 0) +
            (s.builderTerrain?.budgets?.l2 || 0) +
            (s.builderTerrain?.budgets?.detail || 1),
        );
      if (String(mode).startsWith('l0-')) return this.heat(this.potentialValue(mode));
      if (String(mode).startsWith('bio-')) return this.envColor(s, mode);
      if (mode === 'biome') return this.biomeColor(p, s, slope);
      if (mode === 'materialassign') return this.materialColor(p, s, slope);
      if (mode === 'province') return this.weightedColor(s.nativeL1Weights, 211);
      return null;
    },
  });
  let landscapeMaskUniforms = null;
  let shapeMaterialUniform = null,
    terrainTextureStrengthUniform = null,
    terrainMetricOriginUniform = null,
    terrainFineOriginUniform = null,
    terrainRippleUniform = null,
    terrainMapUniforms = null,
    seaMapUniforms = null,
    localMaterialUniforms = null,
    localMaterialPlanet = null,
    surfaceColorUniform = null,
    appearanceColorUniform = null,
    waterColorUniform = null;
  const forgeHabitatAppearance = {
    rockColor: [1, 1, 1],
    finesColor: [1, 1, 1],
    gravelColor: [1, 1, 1],
    iceColor: [1, 1, 1],
    rockWeight: 1,
    finesWeight: 1,
    gravelWeight: 1,
    iceWeight: 1,
    detailStrength: 1,
    slotScale: [1, 1, 1, 1],
    slotContrast: [1, 1, 1, 1],
    slotVariation: [1, 1, 1, 1],
    slotRelief: [1, 1, 1, 1],
    slotRoughness: [1, 1, 1, 1],
    slotDetail: [1, 1, 1, 1],
  };
  let forgeHabitatAppearanceUniforms = null;
  function currentForgeSurfaceColor() {
    try {
      if (!planet || typeof PlanetSimMaterials !== 'object' || typeof PlanetSimMaterials.color !== 'function')
        return [1, 1, 1];
      const d = C.geographic(lat, lon),
        sample = surfaceSample(d),
        c = PlanetSimMaterials.color(planet.profile, sample);
      return Array.isArray(c) && c.length >= 3 ? c : [1, 1, 1];
    } catch (e) {
      return [1, 1, 1];
    }
  }
  function syncForgeSurfaceColor() {
    if (!surfaceColorUniform) return;
    const c = [1, 1, 1];
    surfaceColorUniform.value.set(
      1 +
        (Math.max(0, Number.isFinite(+c[0]) ? +c[0] : 1) * forgeInspectorStyle.surfaceTint[0] - 1) *
          forgeInspectorStyle.surfaceStrength,
      1 +
        (Math.max(0, Number.isFinite(+c[1]) ? +c[1] : 1) * forgeInspectorStyle.surfaceTint[1] - 1) *
          forgeInspectorStyle.surfaceStrength,
      1 +
        (Math.max(0, Number.isFinite(+c[2]) ? +c[2] : 1) * forgeInspectorStyle.surfaceTint[2] - 1) *
          forgeInspectorStyle.surfaceStrength,
    );
  }
  function currentForgeAppearanceColor() {
    try {
      if (!planet || typeof planet.sampleAppearance !== 'function') return null;
      const a = planet.sampleAppearance(C.geographic(lat, lon), 0),
        c = a && a.color;
      return Array.isArray(c) && c.length >= 3 ? c : null;
    } catch (e) {
      return null;
    }
  }
  function syncForgeAppearance() {
    if (!appearanceColorUniform) return;
    const c = null;
    appearanceColorUniform.value.set(
      1 + ((c && Number.isFinite(+c[0]) ? +c[0] : 1) - 1) * forgeInspectorStyle.appearanceStrength,
      1 + ((c && Number.isFinite(+c[1]) ? +c[1] : 1) - 1) * forgeInspectorStyle.appearanceStrength,
      1 + ((c && Number.isFinite(+c[2]) ? +c[2] : 1) - 1) * forgeInspectorStyle.appearanceStrength,
    );
  }
  function currentForgeWaterColor() {
    try {
      if (!planet || typeof PlanetSimMaterials !== 'object' || typeof PlanetSimMaterials.water !== 'function')
        return null;
      const d = C.geographic(lat, lon),
        sample = surfaceSample(d),
        w = PlanetSimMaterials.water(planet.profile, sample),
        c = w && w.color;
      return Array.isArray(c) && c.length >= 3 ? c : null;
    } catch (e) {
      return null;
    }
  }
  function syncForgeWaterColor() {
    if (!waterColorUniform) return;
    const c = currentForgeWaterColor();
    waterColorUniform.value.set(
      1 +
        ((c && Number.isFinite(+c[0]) ? +c[0] : 1) * forgeInspectorStyle.waterTint[0] - 1) *
          forgeInspectorStyle.waterStrength,
      1 +
        ((c && Number.isFinite(+c[1]) ? +c[1] : 1) * forgeInspectorStyle.waterTint[1] - 1) *
          forgeInspectorStyle.waterStrength,
      1 +
        ((c && Number.isFinite(+c[2]) ? +c[2] : 1) * forgeInspectorStyle.waterTint[2] - 1) *
          forgeInspectorStyle.waterStrength,
    );
  }
  // A bounded appearance cache samples the SAME geology away from the UI thread.
  // Geometry and stations continue to use the exact core, never this texture.
  const landscapeTextures = PlanetSimLandscape.createTextures(T);
  // ---- Surface texture recipes (R6 S2): 11 material families generated on the GPU, cached per recipe hash -----------------------
  // Layers: 0 crystalline rock, 1 layered rock, 2 basalt, 3 breccia/regolith, 4 talus/boulders, 5 gravel, 6 sand, 7 fine soil/silt,
  // 8 salt crust, 9 ice, 10 snow, 11 plant cover, 12 lichen-covered rock, 13 forest floor litter, 14 dry grass/steppe, 15 wet mud,
  // 16 volcanic cinders/ash, 17 river-bed cobbles, 18 bare soil (dirt), 19 stony soil. Channels: R albedo variation (0.5 = neutral), G height, B roughness, A cavity (ambient occlusion).
  // The recipe holds the planet-dependent shape parameters (clast roundness from fluvial transport, desiccation cracking from aridity,
  // vesicularity from volcanism, seed); identical recipes reuse the cached texture array. Everything is tileable.
  const SURF_FAMILIES = 20,
    SURF_SIZE = 1024,
    surfaceLibrary = new Map();
  const surfGenFrag = `precision highp float;uniform float uFam;uniform vec4 uP;in vec2 vUv;out vec4 o;
   float h21(vec2 p,float s){p=mod(p,s);return fract(sin(dot(p,vec2(127.1,311.7))+uP.w*17.13)*43758.5453);}
   vec2 h22(vec2 p,float s){p=mod(p,s);return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)))+uP.w*7.31)*43758.5453);}
   float vn(vec2 x,float s){vec2 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);return mix(mix(h21(i,s),h21(i+vec2(1.0,0.0),s),f.x),mix(h21(i+vec2(0.0,1.0),s),h21(i+vec2(1.0,1.0),s),f.x),f.y);}
   float fbm(vec2 x,float s,int oc){float a=.5,t=0.0,n=0.0;for(int i=0;i<7;i++){if(i>=oc)break;t+=a*vn(x,s);n+=a;x*=2.0;s*=2.0;a*=.5;}return t/n;}
   // Voronoi: F1, F2, cell id, distance to the cell edge
   vec4 vor(vec2 x,float s,float jit){vec2 i=floor(x),f=fract(x),mr=vec2(0.0),mg=vec2(0.0);float d1=8.0,d2=8.0,id=0.0;
    for(int y=-1;y<=1;y++)for(int xx=-1;xx<=1;xx++){vec2 g=vec2(float(xx),float(y)),r=g+h22(i+g,s)*jit-f;float d=dot(r,r);if(d<d1){d2=d1;d1=d;id=h21(i+g+.37,s);mr=r;mg=g;}else if(d<d2)d2=d;}
    float ed=8.0;for(int y=-2;y<=2;y++)for(int xx=-2;xx<=2;xx++){vec2 g=mg+vec2(float(xx),float(y)),r=g+h22(i+g,s)*jit-f;if(dot(mr-r,mr-r)>1e-5)ed=min(ed,dot(.5*(mr+r),normalize(r-mr)));}
    return vec4(sqrt(d1),sqrt(d2),id,ed);}
   void main(){vec2 u=vUv;int F=int(uFam+.5);float alb=.5,h=.5,rough=.8,cav=1.0;
    if(F==0){vec2 wu=u+(vec2(fbm(u*3.0,3.0,4),fbm(u*3.0+.37,3.0,4))-.5)*.22;vec4 v=vor(wu*4.0,4.0,1.0),v2=vor(wu*9.0,9.0,1.0);float cw=.012+.03*fbm(u*6.0,6.0,3),crack=max(1.0-smoothstep(0.0,cw,v.w),(1.0-smoothstep(0.0,cw*.5,v2.w))*step(.55,v2.z)*.8),g=fbm(u*64.0,64.0,3);h=(.45+.35*fbm(u*8.0,8.0,5))*smoothstep(0.0,.18,v.w)+.12*v.z-crack*.3+(fbm(u*24.0,24.0,3)-.5)*.15;
     alb=.5+(v.z-.5)*.22+(g-.5)*.45+(h21(floor(u*256.0),256.0)>.94?.22:0.0)-crack*.25;rough=.72+.1*g;cav=1.0-crack*.8;}
    else if(F==1){vec2 wu=u+(vec2(fbm(u*2.0,2.0,4),fbm(u*2.0+.61,2.0,4))-.5)*.2;vec4 v=vor(wu*vec2(3.0,7.0),7.0,.9),v2=vor(wu*vec2(7.0,13.0),13.0,1.0);float cw=.01+.025*fbm(u*5.0,5.0,3),crack=max(1.0-smoothstep(0.0,cw,v.w),(1.0-smoothstep(0.0,cw*.6,v2.w))*step(.6,v2.z)*.7);float lam=sin((u.y+fbm(u*4.0,4.0,4)*.08)*6.2831853*14.0);
     h=.48+.14*v.z+.2*fbm(u*16.0,16.0,4)*smoothstep(0.0,.1,v.w)+.03*lam-crack*.32;alb=.5+(v.z-.5)*.22+(fbm(u*40.0,40.0,3)-.5)*.2+.04*lam-crack*.22;rough=.84;cav=1.0-crack*.75;}
    else if(F==2){vec4 c=vor(u*4.0,4.0,.7);float joint=1.0-smoothstep(0.0,.025,c.w);vec4 ve=vor(u*42.0,42.0,1.0);float hole=(ve.z<uP.z?1.0:0.0)*(1.0-smoothstep(.12,.3,ve.x));float rope=sin((u.x+fbm(u*3.0,3.0,3)*.25)*6.2831853*18.0)*.5+.5;
     h=.6+.12*fbm(u*12.0,12.0,4)+.06*rope*(1.0-uP.z)-hole*.35-joint*.35;alb=.5+(fbm(u*48.0,48.0,3)-.5)*.25-hole*.25-joint*.15+(c.z-.5)*.08;rough=.9;cav=1.0-hole*.6-joint*.6;}
    else if(F==3){float g=fbm(u*32.0,32.0,5);vec4 p=vor(u*20.0,20.0,1.0);float peb=(p.z>.82?1.0:0.0)*(1.0-smoothstep(.15,.32,p.x));vec4 cr=vor(u*5.0,5.0,1.0);float rim=(cr.z>.6?1.0:0.0)*smoothstep(.15,.28,cr.x)*(1.0-smoothstep(.28,.4,cr.x)),bowl=(cr.z>.6?1.0:0.0)*(1.0-smoothstep(0.0,.28,cr.x));
     h=.45+.15*g+peb*.25+rim*.12-bowl*.12;alb=.5+(g-.5)*.3+peb*.15+rim*.06;rough=.95;cav=1.0-bowl*.25;}
    else if(F==4){vec4 a=vor(u*6.0,6.0,1.0),b=vor(u*15.0,15.0,1.0);float sa=pow(clamp(a.w*5.0,0.0,1.0),.6)*(.55+.45*a.z),sb=pow(clamp(b.w*7.0,0.0,1.0),.6)*(.4+.4*b.z),st=max(sa,sb*.8),gap=1.0-smoothstep(0.0,.12,st);
     h=st*.85+.1*fbm(u*40.0,40.0,3);alb=.5+((sa>sb*.8?a.z:b.z)-.5)*.35+(fbm(u*80.0,80.0,3)-.5)*.15-gap*.3;rough=.85;cav=1.0-gap*.75;}
    else if(F==5){vec4 a=vor(u*28.0,28.0,1.0),b=vor(u*61.0,61.0,1.0);float ra=.32+.16*a.z,rb=.3+.15*b.z;float da=sqrt(max(0.0,1.0-pow(a.x/ra,2.0))),db=sqrt(max(0.0,1.0-pow(b.x/rb,2.0)));
     float ang=clamp(a.w*4.0,0.0,1.0);da=mix(ang,da,uP.x);vec4 c=vor(u*118.0,118.0,1.0);float dc=sqrt(max(0.0,1.0-pow(c.x/(.3+.15*c.z),2.0)));float st=max(max(da,db*.7),dc*.45),gap=1.0-smoothstep(0.0,.15,st);
     h=st*.8+.08*fbm(u*90.0,90.0,2);alb=.5+((da>db*.7?a.z:dc*.45>db*.7?c.z:b.z)-.5)*.6-gap*.25;rough=mix(.85,.6,uP.x)*(1.0-.1*st);cav=1.0-gap*.6;}
    else if(F==6){float w=fbm(u*3.0,3.0,4),rip=sin((u.x+w*.35)*6.2831853*24.0+sin(u.y*6.2831853*3.0)*.8);rip=rip>0.0?rip:rip*.45;float g=h21(floor(u*512.0),512.0);
     h=.5+.22*rip+.08*fbm(u*8.0,8.0,3);alb=.5+.06*rip+(g-.5)*.18+(fbm(u*16.0,16.0,3)-.5)*.12;rough=.97;cav=1.0-.12*(1.0-rip);}
    else if(F==7){float c=fbm(u*10.0,10.0,5);vec4 v=vor(u*5.0,5.0,1.0),v2=vor(u*13.0,13.0,1.0);float crack=(1.0-smoothstep(0.0,.03,v.w))*uP.y+(1.0-smoothstep(0.0,.02,v2.w))*uP.y*.5;vec4 p=vor(u*24.0,24.0,1.0);float peb=(p.z>.9?1.0:0.0)*(1.0-smoothstep(.1,.25,p.x));
     h=.5+.18*c+.05*v.z*uP.y-crack*.35+peb*.2;alb=.5+(c-.5)*.35+(v.z-.5)*.08*uP.y-crack*.2+peb*.1;rough=.96;cav=1.0-crack*.7;}
    else if(F==8){vec4 v=vor(u*5.0,5.0,1.0);float ridge=1.0-smoothstep(0.0,.07,v.w),g=fbm(u*32.0,32.0,4);
     h=.4+ridge*.45+.12*g;alb=.5+.12*ridge+(g-.5)*.2+(v.z-.5)*.08;rough=.82;cav=1.0-(1.0-ridge)*.1;}
    else if(F==9){vec4 v=vor(u*3.0,3.0,1.0);float fr=1.0-smoothstep(0.0,.012,v.w),g=fbm(u*6.0,6.0,5);float bub=h21(floor(u*384.0),384.0)>.985?1.0:0.0;
     h=.5+.1*g-fr*.2;alb=.5+(g-.5)*.18-fr*.15+bub*.15;rough=.22+.15*g;cav=1.0-fr*.4;}
    else if(F==10){float g=fbm(u*4.0,4.0,5),d=fbm(u*vec2(2.0,6.0)+g,6.0,3);float sp=h21(floor(u*512.0),512.0)>.992?1.0:0.0;
     h=.5+.25*d+.08*g;alb=.5+(g-.5)*.06+sp*.3;rough=.6;cav=1.0;}
    else if(F==11){// plant cover (grass sward / moss mat): tufts of short blades, dry tips lighter, gaps dark
     vec4 tf=vor(u*22.0,22.0,1.0);float tuft=1.0-smoothstep(.2,.55,tf.x),bl=fbm(vec2(u.x*180.0,u.y*36.0)+fbm(u*8.0,8.0,3)*3.0,180.0,2),bl2=fbm(vec2(u.x*40.0,u.y*200.0),200.0,2);
     h=.35+.4*tuft+.2*max(bl,bl2);alb=.5+(tf.z-.5)*.3+(max(bl,bl2)-.5)*.35-(1.0-tuft)*.12;rough=.92;cav=.55+.45*tuft;}
    else if(F==12){// rock with lichen rosettes and moss in the joints
     vec2 wu=u+(vec2(fbm(u*3.0,3.0,4),fbm(u*3.0+.37,3.0,4))-.5)*.2;vec4 v=vor(wu*4.0,4.0,1.0);float crack=1.0-smoothstep(0.0,.02+.02*fbm(u*6.0,6.0,3),v.w),g=fbm(u*48.0,48.0,4);
     vec4 l=vor(u*18.0,18.0,1.0);float ros=(l.z>.45?1.0:0.0)*(1.0-smoothstep(.18+.2*l.z,.36+.2*l.z,l.x)),rim=ros*smoothstep(.1,.3,l.x);float moss=crack*smoothstep(.4,.7,fbm(u*9.0,9.0,3));
     h=.55+.1*g+.03*ros-crack*.3+moss*.18;alb=.5+(g-.5)*.3+ros*.22+rim*.08-crack*.2+moss*.05;rough=.8+.1*ros;cav=1.0-crack*.6+moss*.3;}
    else if(F==13){// forest floor: overlapping leaves and needles on humus, small twigs
     float lv=0.0,lh=0.0;for(int k=0;k<3;k++){float sc=14.0+float(k)*9.0;vec2 o=vec2(float(k)*.31,float(k)*.17);vec4 c=vor(u*sc+o,sc,1.0);float a=c.z*6.2831853;vec2 d=vec2(cos(a),sin(a));
      vec2 rr=u*sc+o-floor(u*sc+o);float e=c.x*(1.0+.8*abs(dot(normalize(vec2(c.x+1e-3,.5)),d)));float leaf=1.0-smoothstep(.28,.36,e);if(leaf>lv){lv=leaf;lh=.4+.5*c.z+.08*float(k);}}
     float tw=1.0-smoothstep(0.0,.012,abs(fract(dot(u,vec2(.7,.71))*9.0+fbm(u*4.0,4.0,2)*.8)-.5)-.47);float nd=fbm(vec2(u.x*220.0,u.y*60.0),220.0,2);
     h=.3+lv*lh*.6+tw*.15+.08*nd;alb=.5+(lv*(lh-.6))*.5-(1.0-lv)*.18+tw*.06+(nd-.5)*.12;rough=.9;cav=.6+.4*lv;}
    else if(F==14){// dry grass / steppe: long bleached blades lying in one direction, bare soil between the clumps
     vec4 tf=vor(u*14.0,14.0,1.0);float clump=1.0-smoothstep(.25,.6,tf.x);float w=fbm(u*5.0,5.0,3);vec2 dir=normalize(vec2(1.0,.35+.4*(w-.5)));
     float bl=fbm(vec2(dot(u,dir)*30.0,dot(u,vec2(-dir.y,dir.x))*260.0),260.0,2);float bare=1.0-smoothstep(.15,.45,clump+bl*.3);
     h=.3+.35*clump+.25*bl*clump;alb=.5+(bl-.5)*.4+(tf.z-.5)*.2+bare*.1;rough=.95;cav=.65+.35*clump;}
    else if(F==15){// wet mud: smooth sticky surface, puddles (glossy, low), drying cracks at the edges, tracks of small runnels
     float g=fbm(u*6.0,6.0,5),pd=smoothstep(.56,.62,fbm(u*3.0+.5,3.0,4));vec4 v=vor(u*9.0,9.0,1.0);float crack=(1.0-smoothstep(0.0,.02,v.w))*(1.0-pd)*smoothstep(.45,.55,g);
     h=.5+.12*g-pd*.18-crack*.15;alb=.5+(g-.5)*.2-pd*.15-crack*.12;rough=mix(.75,.08,pd);cav=1.0-crack*.5;}
    else if(F==16){// volcanic cinders and ash: vesicular dark lapilli in fine ash
     vec4 a=vor(u*34.0,34.0,1.0),b=vor(u*70.0,70.0,1.0);float ra=.36+.14*a.z,da=sqrt(max(0.0,1.0-pow(a.x/ra,2.0))),db=sqrt(max(0.0,1.0-pow(b.x/(.34+.12*b.z),2.0)))*.7;
     vec4 ve=vor(u*190.0,190.0,1.0);float pore=(1.0-smoothstep(.1,.25,ve.x))*step(.5,ve.z);float st=max(da,db);
     h=.35+st*.55-pore*.12*st+.05*fbm(u*120.0,120.0,2);alb=.5+(st>0.05?(a.z-.5)*.25:.12)-pore*.15*st;rough=.95;cav=1.0-(1.0-smoothstep(0.0,.12,st))*.45;}
    else if(F==17){// river-bed cobbles: well rounded, imbricated (tilted downstream), sand and fine gravel between
     vec4 a=vor(u*vec2(9.0,11.0),11.0,.85),b=vor(u*24.0,24.0,1.0);float ra=.42+.12*a.z,ea=a.x/ra,da=sqrt(max(0.0,1.0-ea*ea));da*=1.0+.25*(u.x*9.0-floor(u.x*9.0)-.5)*(1.0-ea);
     float db=sqrt(max(0.0,1.0-pow(b.x/(.36+.12*b.z),2.0)))*.55;float st=max(da,db),gap=1.0-smoothstep(0.0,.1,st);float sand=fbm(u*160.0,160.0,2);
     h=.25+st*.7+gap*.05*sand;alb=.5+(da>db?(a.z-.5)*.5:(b.z-.5)*.35)+gap*(sand-.5)*.15+(fbm(u*60.0,60.0,2)-.5)*.1*st;rough=mix(.7,.95,gap);cav=1.0-gap*.5;}
    else if(F==18){// bare soil: crumbly clods and aggregates, a few small pebbles, organic specks, faint rills from runoff
     vec4 cl=vor(u*26.0,26.0,1.0);float clod=smoothstep(0.0,.18,cl.w)*(.6+.4*cl.z),g=fbm(u*12.0,12.0,5),cr=fbm(u*90.0,90.0,3);
     vec4 pb=vor(u*40.0,40.0,1.0);float peb=(pb.z>.88?1.0:0.0)*(1.0-smoothstep(.12,.26,pb.x));float org=h21(floor(u*300.0),300.0)>.93?1.0:0.0;
     float rill=(1.0-smoothstep(0.0,.035,abs(fbm(vec2(u.x*3.0,u.y*14.0),14.0,3)-.5)))*.6;
     h=.42+.16*g+.1*clod+.06*cr+peb*.2-rill*.1;alb=.5+(g-.5)*.32+(cl.z-.5)*.1+(cr-.5)*.12+peb*.18-org*.14-rill*.06;rough=.95;cav=.75+.25*clod-rill*.2;}
    else{// stony soil: angular stones half buried in a soil matrix, gravel between
     vec4 a=vor(u*10.0,10.0,1.0),b=vor(u*27.0,27.0,1.0);float sa=(a.z>.45?1.0:0.0)*clamp(a.w*6.0-.25,0.0,1.0),sb=(b.z>.35?1.0:0.0)*clamp(b.w*8.0-.35,0.0,1.0)*.7;float st=pow(max(sa,sb),.7);
     float g=fbm(u*14.0,14.0,5),cr=fbm(u*80.0,80.0,3);
     h=.35+.12*g+.5*st+.05*cr;alb=.5+(st>.05?((sa>sb?a.z:b.z)-.5)*.4+.08:(g-.5)*.3)+(cr-.5)*.1;rough=mix(.95,.8,st);cav=1.0-(1.0-smoothstep(0.0,.15,st))*st*.6;}
    o=vec4(clamp(alb,0.0,1.0),clamp(h,0.0,1.0),clamp(rough,0.0,1.0),clamp(cav,0.0,1.0));}`;
  function surfaceRecipe(p) {
    const wetW =
      (p.liquid === 'water' || p.liquid === 'methane') && (+p.volatileDepthM || 0) > 0 && p.pressurePa > 100;
    return {
      roundness: +(wetW ? 0.85 : p.pressurePa > 100 ? 0.45 : 0.15).toFixed(2),
      crack: +(wetW ? (p.meanTemperatureK > 290 ? 0.55 : 0.3) : p.pressurePa > 100 ? 0.8 : 0.15).toFixed(2),
      vesicular: +C.clamp(
        0.15 + (+p.basaltFraction || 0) * 0.4 + (p.lavaThicknessM > 0 ? 0.2 : 0),
        0.1,
        0.7,
      ).toFixed(2),
      seed: (p.seed >>> 0) % 97,
    };
  }
  function surfaceTextures(p) {
    const r = surfaceRecipe(p),
      key = JSON.stringify(r);
    if (surfaceLibrary.has(key)) {
      const t = surfaceLibrary.get(key);
      surfaceLibrary.delete(key);
      surfaceLibrary.set(key, t);
      return t;
    }
    const t0 = performance.now(),
      S = SURF_SIZE,
      rt = new T.WebGLRenderTarget(S, S, { type: T.UnsignedByteType, depthBuffer: false }),
      mat = new T.ShaderMaterial({
        glslVersion: T.GLSL3,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uFam: { value: 0 },
          uP: { value: new T.Vector4(r.roundness, r.crack, r.vesicular, r.seed) },
        },
        vertexShader: 'out vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
        fragmentShader: surfGenFrag,
      });
    const sc = new T.Scene(),
      cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      q = new T.Mesh(new T.PlaneGeometry(2, 2), mat);
    q.frustumCulled = false;
    sc.add(q);
    const data = new Uint8Array(S * S * 4 * SURF_FAMILIES),
      buf = new Uint8Array(S * S * 4),
      old = renderer.getRenderTarget();
    for (let f = 0; f < SURF_FAMILIES; f++) {
      mat.uniforms.uFam.value = f;
      renderer.setRenderTarget(rt);
      renderer.render(sc, cam);
      renderer.readRenderTargetPixels(rt, 0, 0, S, S, buf);
      data.set(buf, f * S * S * 4);
    }
    renderer.setRenderTarget(old);
    rt.dispose();
    mat.dispose();
    q.geometry.dispose();
    const tex = new T.DataArrayTexture(data, S, S, SURF_FAMILIES);
    tex.format = T.RGBAFormat;
    tex.type = T.UnsignedByteType;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.colorSpace = T.NoColorSpace;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
    tex.userData = { recipe: r, buildMs: Math.round(performance.now() - t0) };
    surfaceLibrary.set(key, tex);
    while (surfaceLibrary.size > 3) {
      const k = surfaceLibrary.keys().next().value;
      surfaceLibrary.get(k).dispose();
      surfaceLibrary.delete(k);
    }
    return tex;
  }
  // per-vertex surface attributes from the biome authority's layer model (shared with the near-terrain tessellation)
  const SURF_DEFAULT = [
    0.25, 0.25, 0.25, 0.25, 0.2, 0.2, 0.3, 0.3, 0, 0, 0, 0.3, 0.3, 0.28, 0.25, 0.3, 0.27, 0.22, 0, 0, 0, 0,
  ];
  // landform of one terrain sample, from the geology fields (not from the biome): ridge/exposure, valley/channel, crater rim, crater floor
  (typeof window !== 'undefined' ? window : globalThis).ForgeLandform = (s, p) => {
    if (!s) return [0, 0, 0, 0];
    const rel = Math.max(200, +(p && p.reliefM) || 2000),
      sm = (a, b, x) => {
        const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
      };
    const ridge = sm(rel * 0.02, rel * 0.2, +s.mountainM || 0),
      valley = sm(0, rel * 0.1, -(+s.valleyM || 0));
    const rim = Math.min(1, Math.max(+s.craterRimWeight || 0, (+s.craterEjectaWeight || 0) * 0.6)),
      floor = sm(0, Math.max(40, rel * 0.04), -(+s.craterReliefM || 0)) * (1 - rim);
    return [Math.max(ridge, rim), Math.max(valley, floor)];
  };
  // local relief position (topographic position index) of every vertex of a terrain tile: height minus the mean of its neighbours
  // within two grid rings, divided by the grid spacing. Positive on knolls, crests and rims, negative in hollows, gullies and floors;
  // a plane slope gives zero. It is written into the exposure/basin channels (surfaceDetail.xy), smooth across the mesh, no facets.
  (typeof window !== 'undefined' ? window : globalThis).ForgeTPI = (det, h, W, sp) => {
    const H = Math.floor(h.length / W),
      sm = (a, b, x) => {
        const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
      };
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const k = j * W + i;
        let s = 0,
          n = 0;
        for (let dj = -2; dj <= 2; dj++)
          for (let di = -2; di <= 2; di++) {
            if (!di && !dj) continue;
            const ii = i + di,
              jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
            const w = Math.abs(di) < 2 && Math.abs(dj) < 2 ? 2 : 1;
            s += h[jj * W + ii] * w;
            n += w;
          }
        if (!n) continue;
        const e = Math.min(i, j, W - 1 - i, H - 1 - j),
          ew = sm(0, 3, e),
          t = (h[k] - s / n) / Math.max(0.5, sp);
        det[k * 3] = Math.max(det[k * 3] * 0.6, sm(0.015, 0.12, t) * ew);
        det[k * 3 + 1] = Math.max(det[k * 3 + 1], sm(0.015, 0.12, -t) * ew);
      }
  };
  window.ForgeSurfaceAttrs = (s) => {
    const f = s && s.regionBiome && s.regionBiome.surface;
    if (f && f.pigment) window.__vegPigment = f.pigment;
    return f
      ? [...f.lith, ...f.grain, ...f.cover, ...f.rockColor, ...f.looseColor, ...(f.life || [0, 0, 0, 0])]
      : SURF_DEFAULT;
  };
  let surfTexUniform = null,
    terrainWxUniforms = null;
  // =====================================================================================================================================
  // PlanetSim Ground 2.0 — GPU near ground: capture -> displaced ground mesh -> procedural rocks placed on the GPU.
  //  * Region frame: tangent frame anchored on a 2 km latitude/longitude lattice; everything near the camera lives in its coordinates
  //    (float32-safe; lattice placement stays fixed while the camera moves inside the region).
  //  * Capture: the rendered terrain tiles are drawn once from above into float textures (height, colours, surface layer model);
  //    level 0: +-128 m at 0.5 m, level 1: +-1024 m at 4 m. Redone only when the camera moved 32 m / 256 m or the tiles changed.
  //  * Ground mesh: 321x321 vertices, cubic density (10 cm at the centre, ~2 m at the rim), heights = capture + material height field
  //    (stones, joints, ripples) -> true 3-D ground with zero CPU work per frame. The terrain tiles are cut out underneath.
  //  * Rocks: a generator builds 6 rock types (fractured block, angular talus, river cobble, bedding slab, weathered granite boulder,
  //    basalt column chunk) in 3 LODs. Per ring a bake pass computes every lattice slot once (position, size, tilt, colour, burial) into
  //    a float texture whenever the ring moves by a lattice block; the rock vertex shader reads 4 texels per vertex (gl_InstanceID).
  //    Rules: talus/boulders below steep ground along the fall line, cobbles in wet gravel/channels, slabs on layered rock, granite on
  //    crystalline, basalt chunks on mafic rock; power-law sizes; partly buried; plant/snow/salt cover suppresses; stochastic ring switch.
  // =====================================================================================================================================
  function createGroundSystem() {
    const RG = 2048,
      LV = [
        { half: 128, res: 512, step: 32 },
        { half: 1024, res: 512, step: 256 },
      ];
    const GU = {
      gpLand: { value: new T.Vector4() },
      gpOn: { value: 0 },
      gpAnchor: { value: new T.Vector3() },
      gpE: { value: new T.Vector3(1, 0, 0) },
      gpN: { value: new T.Vector3(0, 0, 1) },
      gpUp: { value: new T.Vector3(0, 1, 0) },
      gpR: { value: 6.371e6 },
      gpC0: { value: new T.Vector2() },
      gpHalf0: { value: 128 },
      gpC1: { value: new T.Vector2() },
      gpHalf1: { value: 1024 },
    };
    window.__groundU = GU;
    const mkRT = (w, h, n, type, filter) => {
      const t = new T.WebGLMultipleRenderTargets(w, h, n, {
        type,
        depthBuffer: true,
        minFilter: filter,
        magFilter: filter,
        wrapS: T.ClampToEdgeWrapping,
        wrapT: T.ClampToEdgeWrapping,
      });
      t.texture.forEach((x) => {
        x.colorSpace = T.NoColorSpace;
        x.minFilter = x.magFilter = filter;
        x.generateMipmaps = false;
      });
      return t;
    };
    const RT = LV.map((l) => ({
      A: mkRT(l.res, l.res, 4, T.FloatType, T.LinearFilter),
      B: mkRT(l.res, l.res, 4, T.HalfFloatType, T.LinearFilter),
      c: new T.Vector2(1e9, 1e9),
      valid: false,
    }));
    // capture textures as uniforms: level L, pass A (0: h, elevation, colour.rg | 1: colour.b, rock rgb | 2: loose rgb | 3: slots) and B (surfA,B,C,V)
    for (let l = 0; l < 2; l++)
      for (let i = 0; i < 4; i++) {
        GU['gA' + l + i] = { value: RT[l].A.texture[i] };
        GU['gB' + l + i] = { value: RT[l].B.texture[i] };
      }
    const capDecl =
      'uniform vec4 gpLand;uniform vec3 gpAnchor,gpE,gpN,gpUp;uniform float gpR,gpHalf0,gpHalf1,gpOn;uniform vec2 gpC0,gpC1;' +
      [0, 1]
        .map((l) =>
          [0, 1, 2, 3].map((i) => 'uniform highp sampler2D gA' + l + i + ',gB' + l + i + ';').join(''),
        )
        .join('');
    // ---- capture: tile attributes rendered in region coordinates (gl_Position from the region frame, highest surface wins)
    const capVS = `precision highp float;
    in vec3 position;in vec3 color;in vec4 habitatWeights;in float terrainElevation;in vec4 surfA,surfB,surfC,surfV;in vec3 surfRock,surfLoose;in vec3 surfaceDetail;
    uniform mat4 modelMatrix;uniform vec3 gAnchor,gE,gN,gUp;uniform float gR,gHalf;uniform vec2 gC;
    out float vH,vEl,vSed;out vec3 vCol,vRock,vLoose;out vec4 vHab,vA,vB,vC,vV;
    void main(){vec3 P=(modelMatrix*vec4(position,1.0)).xyz-gAnchor;float X=dot(P,gE),Y=dot(P,gN);vH=dot(P,gUp)+(X*X+Y*Y)/(2.0*gR);vEl=terrainElevation;vSed=surfaceDetail.z;vCol=color;vRock=surfRock;vLoose=surfLoose;vHab=habitatWeights;vA=surfA;vB=surfB;vC=surfC;vV=surfV;
     gl_Position=vec4((X-gC.x)/gHalf,(Y-gC.y)/gHalf,clamp(-vH/30000.0,-1.0,1.0),1.0);}`;
    const capU = {
      gAnchor: { value: new T.Vector3() },
      gE: { value: new T.Vector3() },
      gN: { value: new T.Vector3() },
      gUp: { value: new T.Vector3() },
      gR: { value: 1 },
      gHalf: { value: 128 },
      gC: { value: new T.Vector2() },
    };
    const capFS = (
      body,
    ) => `precision highp float;in float vH,vEl,vSed;in vec3 vCol,vRock,vLoose;in vec4 vHab,vA,vB,vC,vV;
    layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;layout(location=2) out vec4 o2;layout(location=3) out vec4 o3;void main(){${body}}`;
    const capA = new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      uniforms: capU,
      vertexShader: capVS,
      side: T.DoubleSide,
      fragmentShader: capFS(
        'o0=vec4(vH,vEl,vCol.r,vCol.g);o1=vec4(vCol.b,vRock);o2=vec4(vLoose,1.0+clamp(vSed,0.0,1.0)*.9);o3=vHab;',
      ),
    });
    const capB = new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      uniforms: capU,
      vertexShader: capVS,
      side: T.DoubleSide,
      fragmentShader: capFS('o0=vA;o1=vB;o2=vC;o3=vV;'),
    });
    const dummyCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    function capture(level, R0) {
      const l = LV[level],
        rt = RT[level],
        hidden = [];
      const cen = GU.gpAnchor.value
          .clone()
          .addScaledVector(GU.gpE.value, rt.c.x)
          .addScaledVector(GU.gpN.value, rt.c.y),
        culled = [],
        sp = new T.Sphere();
      const shown = [];
      scene.traverse((o) => {
        if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
        // terrain: every leaf tile counts, also the ones the view frustum hid (looking around must not reveal uncaptured ground)
        if (o.material === terrainMaterial && o.userData.capNode) {
          const nd = o.userData.capNode,
            leaf =
              !nd.children &&
              !(
                !o.userData.capDetail &&
                nd.detailMesh &&
                nd.detailMesh.parent &&
                nd.detailMesh.userData.capNode === nd
              );
          if (leaf && !o.visible) {
            o.visible = true;
            shown.push(o);
          } else if (!leaf && o.visible) {
            hidden.push(o);
            o.visible = false;
            return;
          }
        }
        if (!o.visible) return;
        if (o.material !== terrainMaterial) {
          hidden.push(o);
          o.visible = false;
          return;
        }
        const g = o.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        sp.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
        sp.center.sub(cen);
        if (
          Math.max(Math.abs(sp.center.dot(GU.gpE.value)), Math.abs(sp.center.dot(GU.gpN.value))) >
          sp.radius + l.half * 1.05
        ) {
          hidden.push(o);
          o.visible = false;
        } else if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
      });
      capU.gAnchor.value.copy(GU.gpAnchor.value);
      capU.gE.value.copy(GU.gpE.value);
      capU.gN.value.copy(GU.gpN.value);
      capU.gUp.value.copy(GU.gpUp.value);
      capU.gR.value = R0;
      capU.gHalf.value = l.half;
      capU.gC.value.copy(rt.c);
      const old = renderer.getRenderTarget(),
        ov = scene.overrideMaterial,
        cc = new T.Color(),
        ca = renderer.getClearAlpha(),
        bg = scene.background,
        fog = scene.fog,
        sh = renderer.shadowMap.autoUpdate;
      renderer.getClearColor(cc);
      scene.background = null;
      scene.fog = null;
      renderer.shadowMap.autoUpdate = false;
      try {
        renderer.setClearColor(0x000000, 0);
        for (const [mat, target] of [
          [capA, rt.A],
          [capB, rt.B],
        ]) {
          scene.overrideMaterial = mat;
          renderer.setRenderTarget(target);
          renderer.clear(true, true, false);
          renderer.render(scene, dummyCam);
        }
      } finally {
        scene.overrideMaterial = ov;
        renderer.setRenderTarget(old);
        renderer.setClearColor(cc, ca);
        scene.background = bg;
        scene.fog = fog;
        renderer.shadowMap.autoUpdate = sh;
        for (const o of hidden) o.visible = true;
        for (const o of shown) o.visible = false;
        for (const o of culled) o.frustumCulled = true;
      }
      rt.valid = true;
      (level === 0 ? GU.gpC0 : GU.gpC1).value.copy(rt.c);
    }
    // ---- ground mesh: the terrain shader itself, attributes replaced by capture fetches
    const N = 320,
      gg = new T.BufferGeometry();
    {
      const P = new Float32Array((N + 1) * (N + 1) * 3),
        ix = new Uint32Array(N * N * 6);
      let k = 0;
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) {
          P[k++] = (i / N) * 2 - 1;
          P[k++] = (j / N) * 2 - 1;
          P[k++] = 0;
        }
      k = 0;
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const a = j * (N + 1) + i,
            b = a + 1,
            c = a + N + 1,
            d = c + 1;
          ix[k++] = a;
          ix[k++] = b;
          ix[k++] = d;
          ix[k++] = a;
          ix[k++] = d;
          ix[k++] = c;
        }
      gg.setAttribute('position', new T.BufferAttribute(P, 3));
      gg.setIndex(new T.BufferAttribute(ix, 1));
      gg.boundingSphere = new T.Sphere(new T.Vector3(), 1e6);
    }
    const patchMat = new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    patchMat.defines = { GROUND_PATCH: '' };
    patchMat.onBeforeCompile = (sh) => {
      const tileU = terrainMaterial.userData.shader && terrainMaterial.userData.shader.uniforms;
      const keep = [
        terrainMaterial.userData.shader,
        landscapeMaskUniforms,
        forgeHabitatAppearanceUniforms,
        terrainMapUniforms,
        surfaceColorUniform,
        appearanceColorUniform,
        shapeMaterialUniform,
        localMaterialUniforms,
        terrainRippleUniform,
        terrainTextureStrengthUniform,
        terrainFineOriginUniform,
        terrainMetricOriginUniform,
        surfTexUniform,
        terrainWxUniforms,
      ];
      terrainMaterial.onBeforeCompile(sh);
      [
        terrainMaterial.userData.shader,
        landscapeMaskUniforms,
        forgeHabitatAppearanceUniforms,
        terrainMapUniforms,
        surfaceColorUniform,
        appearanceColorUniform,
        shapeMaterialUniform,
        localMaterialUniforms,
        terrainRippleUniform,
        terrainTextureStrengthUniform,
        terrainFineOriginUniform,
        terrainMetricOriginUniform,
        surfTexUniform,
        terrainWxUniforms,
      ] = keep;
      if (tileU) for (const k of Object.keys(sh.uniforms)) if (tileU[k]) sh.uniforms[k] = tileU[k];
      for (const k of Object.keys(GU)) sh.uniforms[k] = GU[k];
      let v = sh.vertexShader;
      v = v
        .replace(
          'attribute float heat; attribute vec3 radialDirection; attribute vec3 surfaceDetail; attribute vec4 habitatWeights;attribute float terrainElevation;',
          'float heat; vec3 radialDirection; vec3 surfaceDetail; vec4 habitatWeights;float terrainElevation;vec3 gpLocal,gpNormal;out float vGpValid;\n' +
            capDecl,
        )
        .replace('attribute vec2 microDisp;', 'vec2 microDisp;')
        .replace(
          'attribute vec4 surfA,surfB,surfC,surfV;attribute vec3 surfRock,surfLoose;',
          'vec4 surfA,surfB,surfC,surfV;vec3 surfRock,surfLoose;',
        );
      v = v.replace(
        '#include <color_vertex>',
        `
      vec2 gq=position.xy,gaq=abs(gq),ggs=sign(gq)*(gaq*.12+.88*gaq*gaq*gaq);float gX=gpC0.x+ggs.x*gpHalf0,gY=gpC0.y+ggs.y*gpHalf0;vec2 guv=ggs*.5+.5;
      vec4 gA0=texture(gA00,guv),gA1=texture(gA01,guv);float gtx=1.0/512.0,gm=gpHalf0*2.0/512.0;
      float ghx=texture(gA00,guv+vec2(gtx,0.0)).r-texture(gA00,guv-vec2(gtx,0.0)).r,ghy=texture(gA00,guv+vec2(0.0,gtx)).r-texture(gA00,guv-vec2(0.0,gtx)).r;
      gpNormal=normalize(gpUp-gpE*ghx/(2.0*gm)-gpN*ghy/(2.0*gm));vGpValid=texture(gA02,guv).a;gpLocal=gpE*gX+gpN*gY+gpUp*(gA0.r-(gX*gX+gY*gY)/(2.0*gpR));
      heat=0.0;radialDirection=gpUp;{float gSed=clamp((texture(gA02,guv).a-1.0)/.9,0.0,1.0);float gL=8.0/(2.0*gpHalf0),gS=0.0;for(int gi=0;gi<8;gi++){float ga=float(gi)*.785398;gS+=texture(gA00,guv+vec2(cos(ga),sin(ga))*gL).r;}float gT=(gA0.r-gS/8.0)/5.3;surfaceDetail=vec3(max(gpLand.x*.6,smoothstep(.015,.12,gT)),max(gpLand.y,smoothstep(.015,.12,-gT)),gSed);}terrainElevation=gA0.g;surfRock=gA1.gba;surfLoose=texture(gA02,guv).rgb;habitatWeights=texture(gA03,guv);
      surfA=texture(gB00,guv);surfB=texture(gB01,guv);surfC=texture(gB02,guv);surfV=texture(gB03,guv);
      float gedge=1.0-smoothstep(.86,.985,max(abs(ggs.x),abs(ggs.y)));microDisp=vec2(gedge*gpOn,(.12+2.64*max(gaq.x*gaq.x,gaq.y*gaq.y))*gpHalf0*2.0/${N}.0);
      #if defined( USE_COLOR )
      vColor=vec3(gA0.b,gA0.a,gA1.r);
      #endif
    `,
      );
      v = v.replace(
        '#include <beginnormal_vertex>',
        'vec3 objectNormal=gpNormal;\n#ifdef USE_TANGENT\nvec3 objectTangent=vec3(1.0,0.0,0.0);\n#endif',
      );
      v = v.replace('#include <begin_vertex>', 'vec3 transformed=gpLocal;');
      v = v
        .split('vec4(position,1.0)')
        .join('vec4(gpLocal,1.0)')
        .split('normalize(normal)')
        .join('normalize(gpNormal)')
        .replace('vGroundNormal=normal;', 'vGroundNormal=gpNormal;')
        .replace('normalMatrix*normal', 'normalMatrix*gpNormal');
      sh.vertexShader = v;
    };
    patchMat.customProgramCacheKey = () => 'groundPatch2';
    const patch = new T.Mesh(gg, patchMat);
    patch.frustumCulled = false;
    patch.receiveShadow = true;
    patch.visible = false;
    scene.add(patch);
    // ---- rock generator: indexed icospheres deformed by a lithology-specific shape function, 3 LODs per type -------------------------
    function icosphere(det) {
      const t = (1 + Math.sqrt(5)) / 2;
      let V = [
        [-1, t, 0],
        [1, t, 0],
        [-1, -t, 0],
        [1, -t, 0],
        [0, -1, t],
        [0, 1, t],
        [0, -1, -t],
        [0, 1, -t],
        [t, 0, -1],
        [t, 0, 1],
        [-t, 0, -1],
        [-t, 0, 1],
      ].map((v) => {
        const l = Math.hypot(...v);
        return v.map((x) => x / l);
      });
      let F = [
        [0, 11, 5],
        [0, 5, 1],
        [0, 1, 7],
        [0, 7, 10],
        [0, 10, 11],
        [1, 5, 9],
        [5, 11, 4],
        [11, 10, 2],
        [10, 7, 6],
        [7, 1, 8],
        [3, 9, 4],
        [3, 4, 2],
        [3, 2, 6],
        [3, 6, 8],
        [3, 8, 9],
        [4, 9, 5],
        [2, 4, 11],
        [6, 2, 10],
        [8, 6, 7],
        [9, 8, 1],
      ];
      for (let d = 0; d < det; d++) {
        const cache = new Map(),
          mid = (a, b) => {
            const k = a < b ? a + '_' + b : b + '_' + a;
            if (cache.has(k)) return cache.get(k);
            const m = V[a].map((x, i) => (x + V[b][i]) / 2),
              l = Math.hypot(...m);
            V.push(m.map((x) => x / l));
            cache.set(k, V.length - 1);
            return V.length - 1;
          };
        const NF = [];
        for (const [a, b, c] of F) {
          const ab = mid(a, b),
            bc = mid(b, c),
            ca = mid(c, a);
          NF.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
        }
        F = NF;
      }
      return { V, F };
    }
    const vnoise = (x, y, z, s) => {
      const H3 = (i, j, k) => {
        let h =
          (Math.imul(i, 374761393) ^
            Math.imul(j, 668265263) ^
            Math.imul(k, 1274126177) ^
            Math.imul(s, 99991)) >>>
          0;
        h = Math.imul(h ^ (h >>> 13), 1103515245) >>> 0;
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
      };
      const ix = Math.floor(x),
        iy = Math.floor(y),
        iz = Math.floor(z),
        fx = x - ix,
        fy = y - iy,
        fz = z - iz,
        u = fx * fx * (3 - 2 * fx),
        v = fy * fy * (3 - 2 * fy),
        w = fz * fz * (3 - 2 * fz),
        L = (a, b, t) => a + (b - a) * t;
      return L(
        L(L(H3(ix, iy, iz), H3(ix + 1, iy, iz), u), L(H3(ix, iy + 1, iz), H3(ix + 1, iy + 1, iz), u), v),
        L(
          L(H3(ix, iy, iz + 1), H3(ix + 1, iy, iz + 1), u),
          L(H3(ix, iy + 1, iz + 1), H3(ix + 1, iy + 1, iz + 1), u),
          v,
        ),
        w,
      );
    };
    // shape families: 0 fractured block, 1 angular talus, 2 river cobble, 3 bedding slab, 4 weathered granite boulder, 5 basalt column chunk.
    // Blocks are intersections of fracture planes (joint sets); the smooth-minimum sharpness is the edge rounding by weathering.
    function rockShape(type, seed, rnd) {
      const planes = [];
      const K = type === 0 ? 8 : type === 1 ? 11 : type === 5 ? 8 : 6;
      for (let k = 0; k < K; k++) {
        let n;
        if (type === 5 && k < 6) {
          const a = (k / 6) * 6.283 + rnd() * 0.15;
          n = [Math.cos(a), 0, Math.sin(a)];
        } else if (type === 5) n = [0, k === 6 ? 1 : -1, 0];
        else if (type === 3 && k < 2) n = [0, k ? 1 : -1, 0];
        else {
          const z = rnd() * 2 - 1,
            a = rnd() * 6.283,
            r = Math.sqrt(1 - z * z);
          n = [r * Math.cos(a), z, r * Math.sin(a)];
        }
        const d =
          type === 5 && k < 6
            ? 0.62
            : type === 5
              ? 0.9 + rnd() * 0.3
              : type === 3 && k < 2
                ? 0.28 + rnd() * 0.06
                : 0.62 + rnd() * 0.38;
        planes.push([n, d]);
      }
      const sharp = type === 1 ? 22 : type === 0 ? 14 : type === 5 ? 18 : type === 3 ? 16 : 6,
        aspect =
          type === 3
            ? [1.25, 1, 1.1]
            : type === 2
              ? [1, 1, 1]
              : type === 4
                ? [1.1, 1, 1]
                : [1 + rnd() * 0.3, 0.75 + rnd() * 0.25, 0.9 + rnd() * 0.25];
      return (dir) => {
        let r;
        if (type === 2) {
          r = 1 / Math.hypot(dir[0], dir[1] / 0.62, dir[2] / 0.78);
        } else if (type === 4) {
          const p = 3.2;
          r = Math.pow(
            Math.pow(Math.abs(dir[0]), p) +
              Math.pow(Math.abs(dir[1] / 0.85), p) +
              Math.pow(Math.abs(dir[2]), p),
            -1 / p,
          );
        } else {
          let s = 0;
          for (const [n, d] of planes) {
            const c = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2];
            if (c > 0.001) s += Math.exp((-sharp * d) / c);
          }
          r = s > 0 ? -Math.log(s) / sharp : 1.2;
          r = Math.min(r, 1.35);
        }
        const nz =
          vnoise(dir[0] * 3 + seed, dir[1] * 3, dir[2] * 3, seed) * 0.6 +
          vnoise(dir[0] * 9, dir[1] * 9 + seed, dir[2] * 9, seed + 1) * 0.4;
        r *= 1 + (nz - 0.5) * (type === 2 ? 0.08 : type === 4 ? 0.14 : 0.18);
        if (type === 3) r *= 1 + 0.025 * Math.sin(dir[1] * r * 55);
        return [dir[0] * r * aspect[0], dir[1] * r * aspect[1], dir[2] * r * aspect[2]];
      };
    }
    function rockGeo(type, seed, det) {
      let s = seed >>> 0;
      const rnd = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
      };
      const f = rockShape(type, seed, rnd),
        { V, F } = icosphere(det);
      const pts = V.map((v) => f(v));
      let rmin = 9,
        rmax = 0,
        ymin = 9;
      for (const p of pts) {
        const r = Math.hypot(...p);
        rmin = Math.min(rmin, r);
        rmax = Math.max(rmax, r);
        ymin = Math.min(ymin, p[1]);
      }
      const P = new Float32Array(V.length * 3),
        Cc = new Float32Array(V.length * 3);
      pts.forEach((p, i) => {
        P[i * 3] = p[0];
        P[i * 3 + 1] = p[1] - ymin * 0.65;
        P[i * 3 + 2] = p[2];
        const r = Math.hypot(...p),
          ao = 0.75 + 0.25 * Math.min(1, (r - rmin) / Math.max(0.01, rmax - rmin)),
          bottom = 0.8 + 0.2 * Math.min(1, (p[1] - ymin) / 0.6);
        Cc[i * 3] = Cc[i * 3 + 1] = Cc[i * 3 + 2] = ao * bottom;
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(P, 3));
      g.setAttribute('color', new T.BufferAttribute(Cc, 3));
      g.setIndex(F.flat());
      g.computeVertexNormals();
      return g;
    }
    // ---- rings and the per-slot bake (one texel per lattice slot; the 6 shapes are interleaved on a 3x2 sub-lattice -> no waste)
    const RINGS = [
      {
        name: 's0',
        cls: 0,
        sp: 0.55,
        half: 9,
        inner: 0,
        last: false,
        level: 0,
        det: 2,
        smin: 0.035,
        smax: 0.32,
        shadow: false,
      },
      {
        name: 's1',
        cls: 0,
        sp: 0.55,
        half: 26,
        inner: 9,
        last: true,
        level: 0,
        det: 1,
        smin: 0.035,
        smax: 0.32,
        shadow: false,
      },
      {
        name: 'b0',
        cls: 1,
        sp: 3,
        half: 30,
        inner: 0,
        last: false,
        level: 0,
        det: 3,
        smin: 0.22,
        smax: 2.6,
        shadow: true,
      },
      {
        name: 'b1',
        cls: 1,
        sp: 3,
        half: 110,
        inner: 30,
        last: true,
        level: 0,
        det: 2,
        smin: 0.22,
        smax: 2.6,
        shadow: true,
      },
      {
        name: 'b2',
        cls: 1,
        sp: 7,
        half: 520,
        inner: 100,
        last: true,
        level: 1,
        det: 1,
        smin: 0.5,
        smax: 3.2,
        shadow: false,
      },
    ];
    for (const r of RINGS) {
      r.cols = Math.ceil((2 * r.half) / r.sp / 3) + 2;
      r.rows = Math.ceil((2 * r.half) / r.sp / 2) + 2;
      r.rt = mkRT(r.cols, r.rows * 6, 4, T.FloatType, T.NearestFilter);
      r.c = new T.Vector2(1e9, 1e9);
      r.cap = -1;
    }
    const bakeU = {
      rC: { value: new T.Vector2() },
      rSp: { value: 1 },
      rHalf: { value: 1 },
      rInner: { value: 0 },
      rLast: { value: 0 },
      rRows: { value: 1 },
      rCols: { value: 1 },
      rLevel: { value: 0 },
      rSizeMin: { value: 0.1 },
      rSizeMax: { value: 1 },
      rClass: { value: 0 },
    };
    for (const k of Object.keys(GU)) bakeU[k] = GU[k];
    const bakeMat = new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      uniforms: bakeU,
      depthTest: false,
      depthWrite: false,
      vertexShader:
        'precision highp float;in vec3 position;void main(){gl_Position=vec4(position.xy,0.0,1.0);}',
      fragmentShader: `precision highp float;
    ${capDecl}uniform vec2 rC;uniform float rSp,rHalf,rInner,rLast,rRows,rCols,rLevel,rSizeMin,rSizeMax,rClass;
    layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;layout(location=2) out vec4 o2;layout(location=3) out vec4 o3;
    float rh(vec2 p,float s){return fract(sin(dot(p,vec2(127.1,311.7))+s*17.31)*43758.5453);}
    vec4 cA(int t,vec2 uv){if(rLevel<.5)return t==0?texture(gA00,uv):t==1?texture(gA01,uv):t==2?texture(gA02,uv):texture(gA03,uv);return t==0?texture(gA10,uv):t==1?texture(gA11,uv):t==2?texture(gA12,uv):texture(gA13,uv);}
    vec4 cB(int t,vec2 uv){if(rLevel<.5)return t==0?texture(gB00,uv):t==1?texture(gB01,uv):t==2?texture(gB02,uv):texture(gB03,uv);return t==0?texture(gB10,uv):t==1?texture(gB11,uv):t==2?texture(gB12,uv):texture(gB13,uv);}
    void main(){vec2 px=floor(gl_FragCoord.xy);float a=px.x,shape=floor(px.y/rRows),b=px.y-shape*rRows,sx=mod(shape,3.0),sy=floor(shape/3.0);
     vec2 base=floor((rC-rHalf)/(rSp*vec2(3.0,2.0)))*vec2(3.0,2.0),cell=base+vec2(a*3.0+sx,b*2.0+sy);
     vec2 XY=(cell+.15+.7*vec2(rh(cell,1.0),rh(cell,2.0)))*rSp;vec2 rel=XY-rC;float dd=max(abs(rel.x),abs(rel.y)),u0=rh(cell,3.0),jt=.88+.24*rh(cell,4.0),u2=rh(cell,5.0);
     vec2 C0=rLevel<.5?gpC0:gpC1;float Hh=rLevel<.5?gpHalf0:gpHalf1;vec2 uv=(XY-C0)/Hh*.5+.5;float keep=1.0;
     if(dd>(rLast>.5?rHalf:rHalf*jt)||dd<rInner*jt||any(lessThan(uv,vec2(.01)))||any(greaterThan(uv,vec2(.99))))keep=0.0;
     vec4 c0=cA(0,uv),c1=cA(1,uv),hab=cA(3,uv),la=cB(0,uv),gr=cB(1,uv),cv=cB(2,uv),lf=cB(3,uv);if(cA(2,uv).a<.99)keep=0.0;
     float tx=1.0/512.0,mpt=Hh*2.0/512.0;vec2 g2=vec2(cA(0,uv+vec2(tx,0.0)).r-cA(0,uv-vec2(tx,0.0)).r,cA(0,uv+vec2(0.0,tx)).r-cA(0,uv-vec2(0.0,tx)).r)/(2.0*mpt);float slope=length(g2);
     // rockfall: ground clearly higher upslope (a wall within ~12 m) feeds talus and boulders at its foot
     vec2 upd=slope>.001?g2/slope:vec2(0.0);float cliff=smoothstep(4.0,14.0,cA(0,uv+upd*12.0/(Hh*2.0)).r-c0.r);
     vec4 sl=max(hab,vec4(0.0));sl/=max(.001,dot(sl,vec4(1.0)));vec4 lith=la/max(.001,dot(la,vec4(1.0)));
     float talus=sl.z*gr.x+sl.x*.25+cliff*.8,cobble=sl.z*gr.y*(.3+cv.z*1.2),slab=lith.y*(sl.x+sl.z*gr.x),granite=lith.x*(sl.x*.6+sl.z*.4)*(.4+cv.w),basalt=lith.z*(sl.x+sl.z);
     float suit=shape<.5?talus*.7+lith.x*.15:shape<1.5?talus:shape<2.5?cobble:shape<3.5?slab:shape<4.5?granite:basalt;
     float vn2=fract(sin(dot(floor(XY/7.0),vec2(41.3,289.1)))*43758.5)*.5+fract(sin(dot(floor(XY/19.0),vec2(17.7,113.9)))*43758.5)*.5;float clus=exp(2.2*(vn2-.5))*.85;
     float dens=clus*suit*(1.0-smoothstep(.15,.6,lf.x)*.92)*(.35+.65*clamp(gpLand.x*1.6+smoothstep(.05,.35,slope)+cliff,0.0,1.0))*(1.0-cv.x*.85)*(1.0-cv.y*.8)*(1.0-smoothstep(.9,1.4,slope))*(rClass<.5?1.6:.55+cliff*1.8);if(u0>dens)keep=0.0;
     float sz=min(rSizeMin*pow(1.0-u2*.96,-.55),rSizeMax)*(1.0+cliff*.6*rClass)*keep*(rLast>.5?1.0-smoothstep(rHalf*.86,rHalf,dd):1.0);
     float h=c0.r-(XY.x*XY.x+XY.y*XY.y)/(2.0*gpR),sink=sz*(.18+.2*cv.z+.1*rh(cell,9.0));
     o0=vec4(XY,h-sink,sz);o1=vec4(rh(cell,8.0)*6.2831,clamp(g2*.6,vec2(-1.0),vec2(1.0)),shape);o2=vec4(c1.gba*(.78+.44*rh(cell,10.0)),cv.z);o3=vec4(cv.x,cv.w,0.0,1.0);}`,
    });
    const bakeScene = new T.Scene(),
      bakeQuad = new T.Mesh(new T.PlaneGeometry(2, 2), bakeMat);
    bakeQuad.frustumCulled = false;
    bakeScene.add(bakeQuad);
    function bake(r) {
      const u = bakeU;
      u.rC.value.copy(r.c);
      u.rSp.value = r.sp;
      u.rHalf.value = r.half;
      u.rInner.value = r.inner;
      u.rLast.value = r.last ? 1 : 0;
      u.rRows.value = r.rows;
      u.rCols.value = r.cols;
      u.rLevel.value = r.level;
      u.rSizeMin.value = r.smin;
      u.rSizeMax.value = r.smax;
      u.rClass.value = r.cls;
      const old = renderer.getRenderTarget();
      renderer.setRenderTarget(r.rt);
      renderer.render(bakeScene, dummyCam);
      renderer.setRenderTarget(old);
    }
    // rock materials: 4 texel reads per vertex (gl_InstanceID -> slot), instance transform, surface texture on the rock in object space
    const rockVS = `ivec2 sp=ivec2(gl_InstanceID%int(rCols),gl_InstanceID/int(rCols)+int(rShape)*int(rRows));
    vec4 i0=texelFetch(rI0,sp,0),i1=texelFetch(rI1,sp,0),i2=texelFetch(rI2,sp,0),i3=texelFetch(rI3,sp,0);float sz=i0.w;
    vec3 up=normalize(gpUp-gpE*i1.y-gpN*i1.z),t0=normalize(cross(up,gpN)+vec3(1e-5)),b0=cross(up,t0),t2=t0*cos(i1.x)+b0*sin(i1.x),b2=cross(t2,up);mat3 rot=mat3(t2,up,b2);
    vec3 ground=gpE*i0.x+gpN*i0.y+gpUp*i0.z;`;
    const rockDecl = `${capDecl}uniform highp sampler2D rI0,rI1,rI2,rI3;uniform float rCols,rRows,rShape;`;
    function rockMaterial(depth, U) {
      const m = depth
        ? new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking })
        : new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
      m.onBeforeCompile = (sh) => {
        for (const k of Object.keys(GU)) sh.uniforms[k] = GU[k];
        for (const k of Object.keys(U)) sh.uniforms[k] = U[k];
        sh.vertexShader = sh.vertexShader.replace(
          '#include <common>',
          '#include <common>\n' +
            rockDecl +
            (depth ? '' : 'out vec3 vRockCol,vRockP;out float vRockSnow,vRockWet,vRockFam,vRockTop;'),
        );
        if (depth)
          sh.vertexShader = sh.vertexShader.replace(
            '#include <begin_vertex>',
            rockVS + '\nvec3 transformed=ground+rot*(position*sz);',
          );
        else {
          sh.vertexShader = sh.vertexShader
            .replace(
              '#include <beginnormal_vertex>',
              rockVS +
                '\nvec3 objectNormal=rot*normal;vRockTop=dot(objectNormal,gpUp);vRockCol=i2.rgb;vRockWet=i2.a;vRockSnow=i3.x;vRockP=position*sz;vRockFam=i1.w>4.5?2.0:i1.w>3.5?0.0:i1.w>2.5?1.0:0.0;',
            )
            .replace('#include <begin_vertex>', 'vec3 transformed=ground+rot*(position*sz);');
          sh.fragmentShader = sh.fragmentShader
            .replace(
              '#include <common>',
              '#include <common>\nin vec3 vRockCol,vRockP;in float vRockSnow,vRockWet,vRockFam,vRockTop;uniform highp sampler2DArray rSurf;',
            )
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>
        vec3 an=abs(normalize(cross(dFdx(vRockP),dFdy(vRockP))));an=pow(an,vec3(4.0));an/=an.x+an.y+an.z;
        vec4 tr=texture(rSurf,vec3(vRockP.yz*.9,vRockFam))*an.x+texture(rSurf,vec3(vRockP.xz*.9,vRockFam))*an.y+texture(rSurf,vec3(vRockP.xy*.9,vRockFam))*an.z;
        diffuseColor.rgb*=vRockCol*1.55*mix(1.0,tr.r*2.0,.7)*mix(1.0,tr.a,.35)*(1.0-vRockWet*.3);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.9,.92,.95),smoothstep(.55,.85,vRockTop)*vRockSnow);`,
            );
        }
      };
      m.customProgramCacheKey = () => 'rock2' + (depth ? 'D' : 'C');
      return m;
    }
    const rockU = { rSurf: { value: null } },
      rocks = [];
    window.__gdbg = { RT, RINGS, rocks, renderer };
    let rockKey = '';
    function buildRocks(p) {
      const key = p.seed + '|' + (+p.basaltFraction || 0).toFixed(2);
      if (key === rockKey) return;
      rockKey = key;
      for (const r of rocks) {
        scene.remove(r.mesh);
        r.mesh.material.dispose();
        r.mesh.customDepthMaterial.dispose();
        r.mesh.geometry.dispose();
      }
      rocks.length = 0;
      const geos = {};
      for (let t = 0; t < 6; t++)
        for (const det of [1, 2, 3])
          geos[t + '_' + det] = rockGeo(t, ((p.seed >>> 0) % 9973) * 7 + t * 131, det);
      for (const ring of RINGS)
        for (let s = 0; s < 6; s++) {
          const U = {
            rI0: { value: ring.rt.texture[0] },
            rI1: { value: ring.rt.texture[1] },
            rI2: { value: ring.rt.texture[2] },
            rI3: { value: ring.rt.texture[3] },
            rCols: { value: ring.cols },
            rRows: { value: ring.rows },
            rShape: { value: s },
            rSurf: rockU.rSurf,
          };
          const src = geos[s + '_' + ring.det],
            ig = new T.InstancedBufferGeometry();
          ig.index = src.index;
          for (const k of Object.keys(src.attributes)) ig.setAttribute(k, src.attributes[k]);
          ig.instanceCount = ring.cols * ring.rows;
          ig.boundingSphere = new T.Sphere(new T.Vector3(), 1e7);
          const mesh = new T.Mesh(ig, rockMaterial(false, U));
          mesh.customDepthMaterial = rockMaterial(true, U);
          mesh.frustumCulled = false;
          mesh.castShadow = ring.shadow;
          mesh.receiveShadow = true;
          mesh.visible = false;
          scene.add(mesh);
          rocks.push({ mesh, ring });
        }
    }
    // ---- per frame: a handful of uniform updates; captures and bakes only after real movement
    let region = null,
      lastRev = -1,
      lastCapT = 0;
    const dirty = new Set();
    const stats = {
      on: false,
      captures: 0,
      bakes: 0,
      ms: 0,
      region: '',
      rockDraws: 0,
      slots: RINGS.reduce((a, r) => a + r.cols * r.rows * 6, 0),
    };
    function update(ctx) {
      const t0 = performance.now();
      updateInner(ctx);
      stats.ms = stats.ms * 0.9 + (performance.now() - t0) * 0.1;
    }
    function updateInner(ctx) {
      const { planet, cameraPosition, altitude, enabled, revision } = ctx,
        R0 = planet.profile.radiusM,
        on = enabled && altitude < 350 && !!terrainMaterial.userData.shader;
      stats.on = on;
      if (!on) {
        patch.visible = false;
        GU.gpOn.value = 0;
        for (const r of rocks) r.mesh.visible = false;
        return;
      }
      buildRocks(planet.profile);
      rockU.rSurf.value = surfTexUniform && surfTexUniform.value;
      const cl = Math.hypot(...cameraPosition),
        cd = cameraPosition.map((v) => v / cl);
      const rOff = region && cameraPosition.map((v, i) => v - region.abs[i]);
      if (
        !region ||
        region.planet !== planet ||
        Math.hypot(C.dot(rOff, region.e), C.dot(rOff, region.n)) > RG * 0.75
      ) {
        const dth = RG / R0,
          la = Math.asin(C.clamp(cd[1], -1, 1)),
          lo = Math.atan2(cd[2], cd[0]),
          qla = Math.round(la / dth) * dth,
          cq = Math.max(0.05, Math.cos(qla)),
          qlo = (Math.round((lo * cq) / dth) * dth) / cq,
          rd = C.geographic(qla, qlo);
        const e = C.normalize([-rd[2], 0, rd[0]]),
          n = [rd[1] * e[2] - rd[2] * e[1], rd[2] * e[0] - rd[0] * e[2], rd[0] * e[1] - rd[1] * e[0]];
        region = { planet, abs: rd.map((v) => v * R0), up: rd, e, n };
        RT.forEach((r) => {
          r.valid = false;
          r.c.set(1e9, 1e9);
        });
        RINGS.forEach((r) => {
          r.c.set(1e9, 1e9);
          r.ok = false;
        });
        dirty.clear();
        stats.region = qla.toFixed(5) + ',' + qlo.toFixed(5);
      }
      const rel = region.abs.map((v, i) => v - cameraPosition[i]);
      GU.gpAnchor.value.set(...rel);
      GU.gpE.value.set(...region.e);
      GU.gpN.value.set(...region.n);
      GU.gpUp.value.set(...region.up);
      GU.gpR.value = R0;
      const cr = cameraPosition.map((v, i) => v - region.abs[i]),
        X = C.dot(cr, region.e),
        Y = C.dot(cr, region.n),
        tilesChanged = revision !== lastRev && performance.now() - lastCapT > 400;
      let capChanged = [false, false];
      let capDone = false;
      for (let l = 0; l < 2; l++) {
        const st = LV[l].step,
          cx = Math.round(X / st) * st,
          cy = Math.round(Y / st) * st,
          rt = RT[l],
          moved = !rt.valid || rt.c.x !== cx || rt.c.y !== cy;
        // one capture per frame (level 0 first); a pure tile refresh of level 1 only every 2 s
        if (!capDone && (moved || (tilesChanged && (l === 0 || performance.now() - (rt.t || 0) > 2000)))) {
          rt.c.set(cx, cy);
          capture(l, R0);
          rt.t = performance.now();
          if (l === 0) {
            try {
              const lf = window.ForgeLandform(surfaceSample(cd), planet.profile);
              GU.gpLand.value.set(lf[0], lf[1], 0, 0);
            } catch (e) {}
          }
          capChanged[l] = true;
          capDone = true;
          stats.captures++;
        }
      }
      if (tilesChanged && capChanged[0]) {
        lastRev = revision;
        lastCapT = performance.now();
      }
      // rings that moved or whose capture changed are queued; at most two bakes per frame, nearest ring first (RINGS order)
      for (const r of RINGS) {
        const bx = r.sp * 3,
          by = r.sp * 2,
          cx = Math.round(X / bx) * bx,
          cy = Math.round(Y / by) * by;
        if (r.c.x !== cx || r.c.y !== cy) {
          r.c.set(cx, cy);
          dirty.add(r);
        }
        if (capChanged[r.level]) dirty.add(r);
      }
      let nb = 0;
      for (const r of RINGS) {
        if (nb >= 2) break;
        if (dirty.has(r) && RT[r.level].valid) {
          dirty.delete(r);
          bake(r);
          r.ok = true;
          stats.bakes++;
          nb++;
        }
      }
      patch.position.set(...rel);
      patch.visible = RT[0].valid;
      GU.gpOn.value = RT[0].valid ? 1 : 0;
      let draws = 0;
      for (const r of rocks) {
        r.mesh.position.set(...rel);
        r.mesh.visible = RT[r.ring.level].valid && r.ring.ok && (r.ring.level === 0 || altitude < 200);
        if (r.mesh.visible) draws++;
      }
      stats.rockDraws = draws;
    }
    return { update, uniforms: GU, stats: () => ({ ...stats }), patch };
  }

  // ---- Near life and debris (R7 N2) with a level-of-detail system: stones, grass, shrubs and trees around the camera.
  // Placement truth: direction-addressed global cells (8 m near, 32 m far), hashed per cell, densities from the surface layer model.
  // Display: every class has LOD stages by distance (full mesh -> simplified mesh -> impostor -> terrain colour), density thinning
  // with size compensation (small objects disappear first, survivors grow so the cover stays the same), stochastic per-instance
  // switch distances (no visible rings) and scale fades at the outer edge (no popping). Placement never depends on the LOD.
  function createNearLife(T, scene) {
    const group = new T.Group();
    group.name = 'nearLife';
    scene.add(group);
    const H = (a, b, c) => {
      let h =
        (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177)) >>> 0;
      h = Math.imul(h ^ (h >>> 13), 1103515245) >>> 0;
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const posKey = (x, y, z) => H(Math.round(x * 1e3), Math.round(y * 1e3), Math.round(z * 1e3));
    // lumpy blob with smooth normals (normal of the undeformed sphere, bent slightly by the deformation)
    function lumpy(geo, sx, sy, sz, rough, seed, smooth = true) {
      const p = geo.attributes.position,
        n0 = [];
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i),
          y = p.getY(i),
          z = p.getZ(i),
          l = Math.hypot(x, y, z) || 1;
        n0.push([x / l, (y / l / sy) * sx, z / l]);
        const n = 1 + (posKey(x + seed, y, z) - 0.5) * rough;
        p.setXYZ(i, x * n * sx, y * n * sy, z * n * sz);
      }
      geo.computeVertexNormals();
      if (smooth) {
        const nn = geo.attributes.normal;
        for (let i = 0; i < nn.count; i++) {
          const a = n0[i],
            b = [nn.getX(i), nn.getY(i), nn.getZ(i)],
            m = [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25],
            l = Math.hypot(...m) || 1;
          nn.setXYZ(i, m[0] / l, m[1] / l, m[2] / l);
        }
      }
      return geo;
    }
    function merge(parts0) {
      const parts = parts0.map((g) => {
        const u = g.index ? g.toNonIndexed() : g;
        u.userData.col = g.userData.col;
        return u;
      });
      let n = 0;
      for (const g of parts) n += g.attributes.position.count;
      const P = new Float32Array(n * 3),
        N = new Float32Array(n * 3),
        Cc = new Float32Array(n * 3);
      let o = 0;
      for (const g of parts) {
        const p = g.attributes.position,
          nn = g.attributes.normal,
          c = g.userData.col || [1, 1, 1];
        for (let i = 0; i < p.count; i++) {
          P.set([p.getX(i), p.getY(i), p.getZ(i)], (o + i) * 3);
          N.set([nn.getX(i), nn.getY(i), nn.getZ(i)], (o + i) * 3);
          Cc.set(
            g.attributes.color
              ? [g.attributes.color.getX(i), g.attributes.color.getY(i), g.attributes.color.getZ(i)]
              : c,
            (o + i) * 3,
          );
        }
        o += p.count;
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(P, 3));
      g.setAttribute('normal', new T.BufferAttribute(N, 3));
      g.setAttribute('color', new T.BufferAttribute(Cc, 3));
      return g;
    }
    const tinted = (g, c) => {
      g.userData.col = c;
      return g;
    };
    // ---- geometry library per LOD stage
    const stoneLod0 = [0, 1, 2].map((k) =>
      merge([
        tinted(
          lumpy(
            new T.IcosahedronGeometry(1, 1),
            1 + 0.2 * k,
            0.55 + 0.1 * k,
            0.9,
            0.55,
            k * 7.1,
            false,
          ).translate(0, 0.25, 0),
          [1, 1, 1],
        ),
      ]),
    );
    const stoneLod1 = merge([
      tinted(
        lumpy(new T.IcosahedronGeometry(1, 0), 1.1, 0.6, 0.95, 0.5, 3.3, false).translate(0, 0.25, 0),
        [1, 1, 1],
      ),
    ]);
    function bladeClump(nb) {
      const P = [],
        Cc = [];
      for (let b = 0; b < nb; b++) {
        const a = b * 2.39996 + 0.3,
          r = 0.06 * Math.sqrt(b / nb),
          x = Math.cos(a) * r,
          z = Math.sin(a) * r,
          lean = 0.25 + (0.35 * ((b * 7) % 5)) / 5,
          la = a + 1.3,
          h = 0.65 + (0.35 * ((b * 13) % 7)) / 7,
          w = 0.018;
        const bx = Math.cos(la),
          bz = Math.sin(la),
          tx = x + Math.cos(a) * lean * h,
          tz = z + Math.sin(a) * lean * h,
          mx = x + Math.cos(a) * lean * h * 0.35,
          mz = z + Math.sin(a) * lean * h * 0.35;
        const v = [
          [x - bx * w, 0, z - bz * w],
          [x + bx * w, 0, z + bz * w],
          [mx + bx * w * 0.7, h * 0.55, mz + bz * w * 0.7],
          [mx - bx * w * 0.7, h * 0.55, mz - bz * w * 0.7],
          [tx, h, tz],
        ];
        for (const t of [
          [0, 1, 2],
          [0, 2, 3],
          [3, 2, 4],
        ])
          for (const i of t) {
            P.push(...v[i]);
            const y = v[i][1] / h;
            Cc.push(0.45 + 0.55 * y, 0.5 + 0.5 * y, 0.4 + 0.45 * y);
          }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(P, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(Cc, 3));
      g.computeVertexNormals();
      const n = g.attributes.normal;
      for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * 0.4, 0.9, n.getZ(i) * 0.4);
      return g;
    }
    const grassLod0 = bladeClump(11),
      grassLod1 = bladeClump(5);
    const shrubLod0 = merge([
      tinted(
        lumpy(new T.IcosahedronGeometry(1, 2), 0.9, 0.55, 0.8, 0.35, 1.3).translate(0, 0.45, 0),
        [1, 1, 1],
      ),
      tinted(
        lumpy(new T.IcosahedronGeometry(0.7, 1), 0.8, 0.6, 0.9, 0.35, 2.1).translate(0.55, 0.35, 0.2),
        [0.9, 0.95, 0.9],
      ),
      tinted(
        lumpy(new T.IcosahedronGeometry(0.6, 1), 0.9, 0.6, 0.8, 0.35, 3.7).translate(-0.4, 0.3, -0.35),
        [0.85, 0.9, 0.85],
      ),
    ]);
    const shrubLod1 = merge([
      tinted(
        lumpy(new T.IcosahedronGeometry(1.15, 0), 1, 0.6, 1, 0.3, 4.4).translate(0, 0.45, 0),
        [0.95, 1, 0.95],
      ),
    ]);
    const trunkGeo = merge([
      tinted(new T.CylinderGeometry(0.12, 0.2, 1, 6, 1).translate(0, 0.5, 0), [0.32, 0.24, 0.17]),
    ]);
    const conLod0 = merge([
      tinted(new T.ConeGeometry(1, 1.3, 10, 1).translate(0, 1.25, 0), [0.8, 0.85, 0.8]),
      tinted(new T.ConeGeometry(0.8, 1.1, 10, 1).translate(0, 1.9, 0), [0.9, 0.95, 0.9]),
      tinted(new T.ConeGeometry(0.55, 1, 10, 1).translate(0, 2.5, 0), [1, 1, 1]),
    ]);
    const conLod1 = merge([
      tinted(new T.ConeGeometry(0.95, 2.7, 6, 1).translate(0, 1.85, 0), [0.9, 0.95, 0.9]),
      tinted(new T.CylinderGeometry(0.1, 0.14, 0.6, 4, 1).translate(0, 0.3, 0), [0.32, 0.24, 0.17]),
    ]);
    const broadLod0 = merge([
      tinted(lumpy(new T.IcosahedronGeometry(1, 2), 1, 0.85, 1, 0.42, 5.2).translate(0, 1.9, 0), [1, 1, 1]),
      tinted(
        lumpy(new T.IcosahedronGeometry(0.75, 2), 1, 0.8, 1, 0.42, 6.3).translate(0.55, 1.55, 0.3),
        [0.86, 0.9, 0.84],
      ),
      tinted(
        lumpy(new T.IcosahedronGeometry(0.7, 2), 1, 0.8, 1, 0.42, 8.1).translate(-0.5, 1.6, -0.35),
        [0.8, 0.86, 0.8],
      ),
      tinted(
        lumpy(new T.IcosahedronGeometry(0.55, 1), 1, 0.8, 1, 0.4, 9.4).translate(0.1, 2.45, -0.1),
        [1.08, 1.1, 1.02],
      ),
    ]);
    const broadLod1 = merge([
      tinted(
        lumpy(new T.IcosahedronGeometry(1.25, 1), 1, 0.85, 1, 0.35, 7.7).translate(0, 1.85, 0),
        [0.95, 1, 0.95],
      ),
      tinted(new T.CylinderGeometry(0.1, 0.15, 1, 4, 1).translate(0, 0.5, 0), [0.32, 0.24, 0.17]),
    ]);
    // impostors: two crossed quads with a painted silhouette (white crown, tinted per instance by the plant pigment)
    function impostorTex(kind) {
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 256;
      const g = cv.getContext('2d');
      g.clearRect(0, 0, 128, 256);
      g.fillStyle = 'rgb(82,61,43)';
      g.fillRect(58, 170, 12, 86);
      if (kind) {
        for (let i = 0; i < 5; i++) {
          const y = 40 + i * 34,
            w = 18 + i * 10;
          const gr = g.createLinearGradient(64 - w, 0, 64 + w, 0);
          gr.addColorStop(0, 'rgb(150,150,150)');
          gr.addColorStop(0.6, 'rgb(235,235,235)');
          gr.addColorStop(1, 'rgb(170,170,170)');
          g.fillStyle = gr;
          g.beginPath();
          g.moveTo(64, y - 30);
          g.lineTo(64 + w, y + 28);
          g.lineTo(64 - w, y + 28);
          g.closePath();
          g.fill();
        }
      } else {
        const blobs = [
          [64, 95, 46],
          [38, 120, 32],
          [92, 118, 34],
          [64, 60, 34],
          [50, 140, 28],
          [82, 145, 26],
        ];
        for (const [x, y, r] of blobs) {
          const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.2, x, y, r);
          gr.addColorStop(0, 'rgb(255,255,255)');
          gr.addColorStop(1, 'rgb(150,150,150)');
          g.fillStyle = gr;
          g.beginPath();
          g.arc(x, y, r, 0, 6.283);
          g.fill();
        }
      }
      const t = new T.CanvasTexture(cv);
      t.colorSpace = T.SRGBColorSpace;
      t.generateMipmaps = true;
      t.minFilter = T.LinearMipmapLinearFilter;
      t.anisotropy = 4;
      return t;
    }
    function crossQuads() {
      const a = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0),
        b = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY(Math.PI / 2),
        g = new T.BufferGeometry(),
        pa = a.toNonIndexed(),
        pb = b.toNonIndexed();
      const P = new Float32Array([...pa.attributes.position.array, ...pb.attributes.position.array]),
        U = new Float32Array([...pa.attributes.uv.array, ...pb.attributes.uv.array]),
        N = new Float32Array(P.length);
      for (let i = 0; i < N.length; i += 3) {
        N[i] = 0;
        N[i + 1] = 1;
        N[i + 2] = 0;
      }
      g.setAttribute('position', new T.BufferAttribute(P, 3));
      g.setAttribute('uv', new T.BufferAttribute(U, 2));
      g.setAttribute('normal', new T.BufferAttribute(N, 3));
      return g;
    }
    const impGeo = crossQuads();
    const matStone = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
    const windU = { uTime: { value: 0 }, uWind: { value: 0.3 } };
    const matGrass = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: T.DoubleSide });
    matGrass.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = windU.uTime;
      sh.uniforms.uWind = windU.uWind;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime,uWind;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat ph=instanceMatrix[3].x*.31+instanceMatrix[3].z*.27+instanceMatrix[3].y*.17;\n#else\nfloat ph=0.0;\n#endif\nfloat sw=(sin(uTime*1.9+ph)*.7+sin(uTime*3.3+ph*1.7)*.3)*uWind*position.y*position.y;transformed.x+=sw*.35;transformed.z+=sw*.2;',
        );
    };
    const matPlant = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    const matTrunk = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    const matImpB = new T.MeshStandardMaterial({
        map: impostorTex(0),
        alphaTest: 0.45,
        side: T.DoubleSide,
        roughness: 0.9,
      }),
      matImpC = new T.MeshStandardMaterial({
        map: impostorTex(1),
        alphaTest: 0.45,
        side: T.DoubleSide,
        roughness: 0.9,
      });
    const mk = (geo, mat, cap, cast) => {
      const m = new T.InstancedMesh(geo, mat, cap);
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = cast;
      m.receiveShadow = true;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      m.setColorAt(0, new T.Color(1, 1, 1));
      group.add(m);
      return m;
    };
    const M = {
      stone0: mk(stoneLod0[0], matStone, 2500, true),
      stone1: mk(stoneLod0[1], matStone, 2500, true),
      stone2: mk(stoneLod0[2], matStone, 2500, true),
      stoneL1: mk(stoneLod1, matStone, 5000, false),
      grass0: mk(grassLod0, matGrass, 9000, false),
      grass1: mk(grassLod1, matGrass, 9000, false),
      shrub0: mk(shrubLod0, matPlant, 2500, true),
      shrub1: mk(shrubLod1, matPlant, 5000, false),
      trunk: mk(trunkGeo, matTrunk, 4000, true),
      broad0: mk(broadLod0, matPlant, 2500, true),
      con0: mk(conLod0, matPlant, 2500, true),
      broad1: mk(broadLod1, matPlant, 9000, false),
      con1: mk(conLod1, matPlant, 9000, false),
      impB: mk(impGeo, matImpB, 40000, false),
      impC: mk(impGeo, matImpC, 40000, false),
    };
    // LOD distances (m). Each instance jitters its switch distance by +-12 % (stochastic switch).
    const L = { stone: [14, 36], grass: [12, 32], shrub: [40, 110], tree: [90, 300, 1200] },
      NEAR_TREE = 160,
      CELL = 8,
      CELLF = 48;
    let pendingUp = false,
      lastUpFrame = 0;
    let candCache = null,
      candKey = '',
      farCand = null,
      farKey = '',
      frameNo = 0,
      anchor = null,
      planetRef = null,
      cells = new Map(),
      far = new Map(),
      dirty = false,
      lastUp = null;
    const stats = {
      cells: 0,
      farCells: 0,
      stones: 0,
      grass: 0,
      shrubs: 0,
      trees: 0,
      impostors: 0,
      pending: 0,
      lod: {},
    };
    function reset() {
      cells.clear();
      far.clear();
      anchor = null;
      dirty = true;
      candCache = null;
      candKey = '';
      farCand = null;
      farKey = '';
      for (const m of Object.values(M)) m.count = 0;
    }
    // global cell grids on latitude bands (constant width in metres): placement never depends on the camera, the anchor or the LOD
    function cellDir(ix, iy, fx, fy, cs) {
      const dth = cs / planetRef.profile.radiusM,
        la = (iy + fy) * dth,
        cb = Math.max(0.05, Math.cos((iy + 0.5) * dth)),
        lo = ((ix + fx) * dth) / cb;
      return C.geographic(Math.max(-1.5707, Math.min(1.5707, la)), lo);
    }
    function cellGround(ix, iy, cs, ctx, out) {
      const R0 = planetRef.profile.radiusM,
        gq = (u, v) => {
          try {
            const g = ctx.ground(cellDir(ix, iy, u, v, cs));
            out.gsp = Math.max(out.gsp || 0, g.spacing || 0);
            return { h: Math.hypot(...g.point) - R0, s: g.slope };
          } catch (e) {
            return null;
          }
        };
      const G = [gq(0, 0), gq(1, 0), gq(0, 1), gq(1, 1), gq(0.5, 0.5)];
      if (G.some((x) => !x)) return null;
      const avg = (G[0].h + G[1].h + G[2].h + G[3].h) / 4;
      return {
        slope: Math.max(...G.map((x) => x.s)),
        at: (u, v) => {
          const hb = (G[0].h * (1 - u) + G[1].h * u) * (1 - v) + (G[2].h * (1 - u) + G[3].h * u) * v,
            cw = 1 - Math.min(1, Math.hypot(u - 0.5, v - 0.5) * 2);
          return R0 + hb + (G[4].h - avg) * cw;
        },
      };
    }
    function buildCell(ix, iy, ctx) {
      const d0 = cellDir(ix, iy, 0.5, 0.5, CELL),
        s = ctx.sample(d0),
        f = window.ForgeSurfaceAttrs(s),
        b = s.regionBiome,
        out = { stone: [], grass: [], shrub: [], tree: [] };
      if (planetRef.profile.water && s.heightM < planetRef.profile.seaLevelM) return out;
      const slots = (b && b.slots) || [0.3, 0.4, 0.2, 0.1],
        rockC = [f[12], f[13], f[14]],
        life = b && b.life,
        pig = (b && b.surface && b.surface.pigment) || [0.07, 0.15, 0.045],
        cold = b && b.b0 && (b.b0.thermal === 'cold' || b.b0.thermal === 'frost' || b.b0.thermal === 'cool');
      const iceS = slots[3],
        coarse = slots[2] * (f[4] * 1.6 + f[5] * 0.6) + slots[0] * 0.35,
        sA = Math.round(d0[0] * 1e7),
        sB = Math.round(d0[1] * 1e7),
        sC = Math.round(d0[2] * 1e7),
        G = cellGround(ix, iy, CELL, ctx, out);
      if (!G) return out;
      const place = (list, k, salt, scale, tint, extra) => {
        if (G.slope > 0.75) return;
        const u = H(sA + k, sB + salt, sC),
          v = H(sB + k, sC + salt, sA),
          d = cellDir(ix, iy, u, v, CELL),
          r = G.at(u, v);
        list.push({
          p: [d[0] * r, d[1] * r, d[2] * r],
          d,
          yaw: H(sC + k, sA, salt) * 6.283,
          s: scale,
          c: tint,
          x: extra,
          j: H(k, sA + salt, sB),
        });
      };
      const nStone = 0; // stones come from the GPU ground system (Ground 2.0)
      void coarse;
      for (let k = 0; k < nStone; k++) {
        const r = H(sA, k, 11),
          sz = f[4] > f[5] ? 0.12 + 0.48 * r * r : 0.05 + 0.2 * r * r,
          sh = 0.75 + 0.5 * H(k, sB, 3);
        place(
          out.stone,
          k,
          17,
          sz,
          rockC.map((c) => c * sh),
          Math.floor(H(k, sC, 9) * 3),
        );
      }
      if (life && life.cover > 0.02) {
        const cov = life.cover;
        const nGr = Math.round(Math.min(130, cov * (life.grass + life.moss * 0.4) * 150));
        for (let k = 0; k < nGr; k++) {
          const h = (0.18 + 0.45 * life.grass * H(k, sA, 5)) * (cold ? 0.5 : 1),
            sh = 0.75 + 0.5 * H(sB, k, 6);
          place(
            out.grass,
            k,
            29,
            h,
            pig.map((c) => c * sh * 1.9),
            0,
          );
        }
        const nSh = Math.round(Math.min(10, cov * life.shrub * 14));
        for (let k = 0; k < nSh; k++) {
          const sz = 0.35 + 0.7 * H(k, sB, 7),
            sh = 0.7 + 0.4 * H(sC, k, 8);
          place(
            out.shrub,
            k,
            41,
            sz,
            pig.map((c) => c * sh * 1.4),
            0,
          );
        }
        if ((ix & 1) === 0 && (iy & 1) === 0 && ctx.__treeNear) {
          const nTr = Math.round(Math.min(8, cov * life.tree * 9));
          for (let k = 0; k < nTr; k++) {
            const sz = (cold ? 5 : 6) + 8 * H(k, sA, 12),
              sh = 0.75 + 0.4 * H(sA, k, 13);
            place(
              out.tree,
              k,
              53,
              sz,
              pig.map((c) => c * sh * 1.25),
              cold ? 1 : 0,
            );
          }
        }
      }
      return out;
    }
    // far ring: 48 m cells, trees only (simplified meshes / impostors by distance); same density law as the near cells (8 per 16 m -> 72 per 48 m)
    function buildFar(ix, iy, ctx) {
      const d0 = cellDir(ix, iy, 0.5, 0.5, CELLF),
        s = ctx.sample(d0),
        b = s.regionBiome,
        out = { tree: [] };
      if (planetRef.profile.water && s.heightM < planetRef.profile.seaLevelM) return out;
      const life = b && b.life;
      if (!life || life.cover * life.tree < 0.01) return out;
      const pig = (b.surface && b.surface.pigment) || [0.07, 0.15, 0.045],
        cold = b.b0 && (b.b0.thermal === 'cold' || b.b0.thermal === 'frost' || b.b0.thermal === 'cool'),
        G = cellGround(ix, iy, CELLF, ctx, out);
      if (!G || G.slope > 0.75) return out;
      const sA = Math.round(d0[0] * 1e7),
        sB = Math.round(d0[1] * 1e7),
        sC = Math.round(d0[2] * 1e7),
        n = Math.round(Math.min(72, life.cover * life.tree * 81));
      for (let k = 0; k < n; k++) {
        const u = H(sA + k, sB + 53, sC),
          v = H(sB + k, sC + 53, sA),
          d = cellDir(ix, iy, u, v, CELLF),
          r = G.at(u, v),
          sz = (cold ? 5 : 6) + 8 * H(k, sA, 12),
          sh = 0.75 + 0.4 * H(sA, k, 13);
        out.tree.push({
          p: [d[0] * r, d[1] * r, d[2] * r],
          d,
          yaw: H(sC + k, sA, 53) * 6.283,
          s: sz,
          c: pig.map((c) => c * sh * 1.25),
          x: cold ? 1 : 0,
          j: H(k, sA + 53, sB),
        });
      }
      return out;
    }
    const mat4 = new T.Matrix4(),
      q = new T.Quaternion(),
      q2 = new T.Quaternion(),
      up = new T.Vector3(0, 1, 0),
      vv = new T.Vector3(),
      sc = new T.Vector3(),
      col = new T.Color(),
      pos = new T.Vector3();
    const sm = (a, b, x) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    function upload(camPos) {
      // Ground plan step 1: same selection, thinning, fading and instance values as before; only the work per instance changed.
      //  - the rotation (up-vector to surface normal, then yaw) is computed once per entry and cached on it (e.qq)
      //  - matrices and colours are written straight into the instance buffers with the formulas of Matrix4.compose / Color.toArray
      //  - no temporary arrays per instance; far entries are rejected by squared distance before the exact distance is taken
      const KEYS = [
        'stone0',
        'stone1',
        'stone2',
        'stoneL1',
        'grass0',
        'grass1',
        'shrub0',
        'shrub1',
        'trunk',
        'broad0',
        'con0',
        'broad1',
        'con1',
        'impB',
        'impC',
      ];
      const cnt = {},
        BK = {};
      for (const k of KEYS) {
        cnt[k] = 0;
        const m = M[k];
        BK[k] = {
          te: m.instanceMatrix.array,
          ca: m.instanceColor.array,
          cap: m.instanceMatrix.count,
          i: 0,
          trunk: k === 'trunk',
          br: k === 'impB' || k === 'impC' ? 1.4 : 1,
        };
      }
      const cx = camPos[0],
        cy = camPos[1],
        cz = camPos[2],
        ax = anchor[0],
        ay = anchor[1],
        az = anchor[2];
      let nS = 0,
        nG = 0,
        nB = 0,
        nT = 0,
        nI = 0;
      const dist = (e) => Math.hypot(e.p[0] - cx, e.p[1] - cy, e.p[2] - cz);
      const far2 = (e, r) => {
        const dx = e.p[0] - cx,
          dy = e.p[1] - cy,
          dz = e.p[2] - cz;
        return dx * dx + dy * dy + dz * dz > r * r;
      };
      const push = (k, e, s, lean) => {
        if (s <= 0.001) return;
        const B = BK[k],
          i = B.i;
        if (i >= B.cap) return;
        let qq = e.qq;
        if (!qq) {
          vv.set(...e.d);
          q.setFromUnitVectors(up, vv);
          q2.setFromAxisAngle(up, e.yaw);
          q.multiply(q2);
          qq = e.qq = [q.x, q.y, q.z, q.w];
        }
        const x = qq[0],
          y = qq[1],
          z = qq[2],
          w = qq[3],
          x2 = x + x,
          y2 = y + y,
          z2 = z + z,
          xx = x * x2,
          xy = x * y2,
          xz = x * z2,
          yy = y * y2,
          yz = y * z2,
          zz = z * z2,
          wx = w * x2,
          wy = w * y2,
          wz = w * z2;
        const trunk = B.trunk,
          ln = lean || 1,
          sx = trunk ? s * 0.12 : s,
          sy = trunk ? s * (e.x ? 0.35 : 0.45) : s * ln,
          sz = trunk ? s * 0.12 : s;
        const te = B.te,
          o = i * 16;
        te[o] = (1 - (yy + zz)) * sx;
        te[o + 1] = (xy + wz) * sx;
        te[o + 2] = (xz - wy) * sx;
        te[o + 3] = 0;
        te[o + 4] = (xy - wz) * sy;
        te[o + 5] = (1 - (xx + zz)) * sy;
        te[o + 6] = (yz + wx) * sy;
        te[o + 7] = 0;
        te[o + 8] = (xz + wy) * sz;
        te[o + 9] = (yz - wx) * sz;
        te[o + 10] = (1 - (xx + yy)) * sz;
        te[o + 11] = 0;
        te[o + 12] = e.p[0] - ax;
        te[o + 13] = e.p[1] - ay;
        te[o + 14] = e.p[2] - az;
        te[o + 15] = 1;
        const ca = B.ca,
          oc = i * 3,
          br = B.br,
          c = e.c;
        if (trunk) {
          ca[oc] = 1;
          ca[oc + 1] = 1;
          ca[oc + 2] = 1;
        } else {
          ca[oc] = c[0] * br;
          ca[oc + 1] = c[1] * br;
          ca[oc + 2] = c[2] * br;
        }
        B.i = i + 1;
      };
      const handle = (data) => {
        for (const e of data.stone || []) {
          if (far2(e, L.stone[1] * 1.12)) continue;
          const d = dist(e),
            jit = 0.88 + 0.24 * e.j;
          if (d > L.stone[1] * jit) continue;
          if (e.s < 0.03 + d * 0.006) continue;
          const fade = 1 - sm(L.stone[1] * jit * 0.85, L.stone[1] * jit, d);
          push(d < L.stone[0] * jit ? 'stone' + e.x : 'stoneL1', e, e.s * fade);
          nS++;
        }
        for (const e of data.grass || []) {
          if (far2(e, L.grass[1] * 1.12)) continue;
          const d = dist(e),
            jit = 0.88 + 0.24 * e.j;
          if (d > L.grass[1] * jit) continue;
          const keep = 1 - 0.65 * sm(L.grass[0], L.grass[1], d);
          if (e.j > keep) continue;
          const fade = (1 - sm(L.grass[1] * jit * 0.8, L.grass[1] * jit, d)) / Math.sqrt(keep);
          push(d < L.grass[0] * jit ? 'grass0' : 'grass1', e, e.s * fade);
          nG++;
        }
        for (const e of data.shrub || []) {
          if (far2(e, L.shrub[1] * 1.12)) continue;
          const d = dist(e),
            jit = 0.88 + 0.24 * e.j;
          if (d > L.shrub[1] * jit) continue;
          const fade = 1 - sm(L.shrub[1] * jit * 0.85, L.shrub[1] * jit, d);
          push(d < L.shrub[0] * jit ? 'shrub0' : 'shrub1', e, e.s * fade);
          nB++;
        }
        for (const e of data.tree || []) {
          if (far2(e, L.tree[2] * 1.12)) continue;
          const d = dist(e),
            jit = 0.9 + 0.2 * e.j;
          if (d > L.tree[2] * jit) continue;
          if (d < L.tree[0] * jit) {
            push('trunk', e, e.s);
            push(e.x ? 'con0' : 'broad0', e, e.s * (e.x ? 0.32 : 0.3), e.x ? 1.1 : 0.9);
            nT++;
          } else if (d < L.tree[1] * jit) {
            push(e.x ? 'con1' : 'broad1', e, e.s * (e.x ? 0.32 : 0.3), e.x ? 1.1 : 0.9);
            nT++;
          } else {
            const keep = 1 - 0.75 * sm(L.tree[1], L.tree[2], d);
            if (e.j > keep) continue;
            const fade =
              (1 - sm(L.tree[2] * jit * 0.85, L.tree[2] * jit, d)) * Math.min(1.8, 1 / Math.sqrt(keep));
            push(e.x ? 'impC' : 'impB', e, e.s * fade * (e.x ? 0.55 : 0.62), e.x ? 1.55 : 1.25);
            nI++;
          }
        }
      };
      for (const c of cells.values()) if (c.data) handle(c.data);
      for (const c of far.values()) if (c.data) handle(c.data);
      for (const k of KEYS) {
        const m = M[k],
          i = BK[k].i;
        m.count = i;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        stats.lod[k] = i;
      }
      stats.stones = nS;
      stats.grass = nG;
      stats.shrubs = nB;
      stats.trees = nT;
      stats.impostors = nI;
      stats.cells = cells.size;
      stats.farCells = far.size;
    }
    function stream(map, cs, radius, inner, ctx, cd, R0, t0, keyState, builder, filter) {
      const dth = cs / R0,
        cla = Math.asin(C.clamp(cd[1], -1, 1)),
        clo = Math.atan2(cd[2], cd[0]),
        iyc = Math.floor(cla / dth),
        need = Math.ceil(radius / cs) + 1;
      let changed = false,
        pend = 0;
      for (const [k, c] of map) {
        const dd = Math.acos(C.clamp(C.dot(c.dir, cd), -1, 1)) * R0;
        if (dd > radius + cs * 2 || dd < inner - cs * 2) {
          map.delete(k);
          changed = true;
        } else c.dist = dd;
      }
      const ckey = iyc + ',' + Math.floor(clo / dth);
      let cand;
      if (ckey === keyState.key && keyState.list) cand = keyState.list.filter((c) => !map.has(c[3]));
      else {
        cand = [];
        for (let iy = iyc - need; iy <= iyc + need; iy++) {
          const cb = Math.max(0.05, Math.cos((iy + 0.5) * dth)),
            ixc = Math.floor((clo * cb) / dth);
          for (let ix = ixc - need; ix <= ixc + need; ix++) {
            const key = ix + ',' + iy;
            if (map.has(key)) continue;
            const dir = cellDir(ix, iy, 0.5, 0.5, cs),
              dd = Math.acos(C.clamp(C.dot(dir, cd), -1, 1)) * R0;
            if (dd <= radius && dd >= inner && (!filter || filter(ix, iy, dd)))
              cand.push([dd, ix, iy, key, dir]);
          }
        }
        cand.sort((a, b) => a[0] - b[0]);
        keyState.key = ckey;
        keyState.list = cand;
      }
      for (const [dd, ix, iy, key, dir] of cand) {
        if (map.has(key)) continue;
        if (performance.now() - t0 > 6) {
          pend++;
          continue;
        }
        let data = null;
        try {
          data = builder(ix, iy, ctx);
        } catch (e) {
          data = {};
        }
        map.set(key, { ix, iy, dir, data, dist: dd, rev: ctx.topoRev });
        changed = true;
      }
      return { changed, pend };
    }
    const nearKS = { key: '', list: null },
      farKS = { key: '', list: null };
    function update(ctx) {
      const { planet, cameraPosition, altitude, enabled } = ctx;
      group.visible = enabled && altitude < 4000;
      windU.uTime.value = performance.now() / 1000;
      if (ctx.wind != null) windU.uWind.value = ctx.wind;
      if (!group.visible) return;
      if (planetRef !== planet) {
        planetRef = planet;
        reset();
        nearKS.list = null;
        farKS.list = null;
      }
      const cl = Math.hypot(...cameraPosition),
        cd = cameraPosition.map((v) => v / cl),
        R0 = planet.profile.radiusM;
      if (!anchor || Math.hypot(...cameraPosition.map((v, i) => v - anchor[i])) > 2000) {
        anchor = cd.map((v) => v * R0);
        dirty = true;
      }
      group.position.set(
        anchor[0] - cameraPosition[0],
        anchor[1] - cameraPosition[1],
        anchor[2] - cameraPosition[2],
      );
      const t0 = performance.now();
      let changed = dirty;
      // cells built on coarse terrain are rebuilt once the rendered terrain under them is refined (objects rest on the rendered surface)
      {
        let chk = 0;
        for (const [k, c] of cells) {
          if (chk > 24) break;
          if (c.rev === ctx.topoRev) continue;
          if (!c.data || !c.data.gsp || c.data.gsp < 4) continue;
          if ((c.ix * 7 + c.iy * 13 + frameNo) % 16 !== 0) continue;
          chk++;
          try {
            const g = ctx.ground(c.dir);
            if (g && g.spacing < c.data.gsp * 0.6) {
              cells.delete(k);
              changed = true;
              nearKS.list = null;
            }
          } catch (e) {}
        }
      }
      frameNo++;
      ctx.__treeNear = true;
      const a = stream(
        cells,
        CELL,
        NEAR_TREE,
        0,
        ctx,
        cd,
        R0,
        t0,
        nearKS,
        buildCell,
        (ix, iy, dd) => dd <= L.shrub[1] || ((ix & 1) === 0 && (iy & 1) === 0),
      );
      const b =
        altitude < 2500
          ? stream(far, CELLF, L.tree[2], NEAR_TREE, ctx, cd, R0, t0, farKS, buildFar, null)
          : { changed: false, pend: 0 };
      changed = changed || a.changed || b.changed;
      stats.pending = a.pend + b.pend;
      // LOD assignment follows the camera: re-evaluate when it moved a few metres
      const moved =
        !lastUp || Math.hypot(...cameraPosition.map((v, i) => v - lastUp[i])) > Math.max(6, altitude * 0.08);
      if (changed) pendingUp = true;
      if (moved || dirty || (pendingUp && frameNo - lastUpFrame >= 6)) {
        upload(cameraPosition);
        lastUp = cameraPosition.slice();
        dirty = false;
        pendingUp = false;
        lastUpFrame = frameNo;
      }
    }
    return { update, reset, stats: () => ({ ...stats, lod: { ...stats.lod } }), group };
  }

  // OrbitRelief 1: read-only, camera-addressed shading cache. Never feeds terrain generation or geometry.
  const orbitRelief = (() => {
    const blank = new T.DataTexture(new Float32Array([0]), 1, 1, T.RedFormat, T.FloatType);
    blank.needsUpdate = true;
    const U = {
      orbitHeight: { value: blank },
      orbitCenter: { value: new T.Vector3(0, 1, 0) },
      orbitEast: { value: new T.Vector3(1, 0, 0) },
      orbitNorth: { value: new T.Vector3(0, 0, 1) },
      orbitExtent: { value: 1 },
      orbitSpacing: { value: 1 },
      orbitReady: { value: 0 },
    };
    const stats = {
      version: 'orbit-relief-1',
      state: 'idle',
      resolution: 0,
      spacingM: 0,
      buildMs: 0,
      builds: 0,
      error: null,
    };
    let worker = null,
      owner = null,
      serial = 0,
      pending = false,
      active = null,
      texture = null,
      lastCheck = 0,
      changedAt = 0,
      wanted = null,
      installedAt = 0,
      dead = false;
    const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
    function stop() {
      serial++;
      pending = false;
      if (worker) worker.terminate();
      worker = null;
    }
    function reset() {
      stop();
      active = null;
      wanted = null;
      U.orbitReady.value = 0;
      if (texture) texture.dispose();
      texture = null;
      U.orbitHeight.value = blank;
      stats.state = 'idle';
      stats.resolution = 0;
    }
    function makeWorker() {
      const find = (k) => {
        const s = Array.from(document.scripts).find((s) => s.textContent.includes(k));
        return s ? s.textContent : '';
      };
      const code =
        [find('root.PlanetSim3Math='), find('root.PlanetEnvironment='), find('root.PlanetSim3Core=')].join(
          '\n',
        ) +
        '\n(' +
        String(function () {
          let planet = null;
          self.onmessage = ({ data: d }) => {
            try {
              const start = performance.now();
              if (d.profile) {
                planet = PlanetSim3Core.createPlanet(d.profile);
                if (d.environment && planet.setEnvironment) planet.setEnvironment(d.environment);
              }
              const n = d.n,
                raw = new Float32Array(n * n),
                tmp = new Float32Array(n * n),
                out = new Float32Array(n * n),
                sea = planet.profile.water ? planet.profile.seaLevelM : -Infinity;
              for (let y = 0; y < n; y++)
                for (let x = 0; x < n; x++) {
                  const u = (((x + 0.5) / n) * 2 - 1) * d.extent,
                    v = (((y + 0.5) / n) * 2 - 1) * d.extent;
                  const q = d.center.map((a, i) => a + d.east[i] * u + d.north[i] * v),
                    l = Math.hypot(...q),
                    dir = q.map((a) => a / l);
                  const h = planet.height ? planet.height(dir) : planet.sample(dir).heightM;
                  if (!Number.isFinite(h)) throw Error('Non-finite source height');
                  raw[y * n + x] = Math.max(sea, h);
                }
              // Filter only the representation, never the authoritative height function.
              for (let y = 0; y < n; y++)
                for (let x = 0; x < n; x++)
                  tmp[y * n + x] =
                    (raw[y * n + Math.max(0, x - 1)] +
                      2 * raw[y * n + x] +
                      raw[y * n + Math.min(n - 1, x + 1)]) *
                    0.25;
              for (let y = 0; y < n; y++)
                for (let x = 0; x < n; x++)
                  out[y * n + x] =
                    (tmp[Math.max(0, y - 1) * n + x] +
                      2 * tmp[y * n + x] +
                      tmp[Math.min(n - 1, y + 1) * n + x]) *
                    0.25;
              self.postMessage({ id: d.id, n, heights: out, ms: performance.now() - start }, [out.buffer]);
            } catch (e) {
              self.postMessage({ id: d.id, error: String(e.message || e) });
            }
          };
        }) +
        ')();';
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      try {
        worker = new Worker(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      worker.onerror = (e) => {
        stats.error = e.message || 'Worker error';
        stats.state = 'unavailable';
        stop();
      };
    }
    function update(now) {
      if (owner !== planet) {
        reset();
        owner = planet;
        stats.error = null;
      }
      U.orbitReady.value =
        active && api.enabled
          ? Math.min(1, (now - installedAt) / 900) * Math.min(1, Math.max(0, (altitude - 100000) / 100000))
          : 0;
      if (
        dead ||
        !api.enabled ||
        isGas() ||
        altitude < 100000 ||
        $('mapMode').value !== 'natural' ||
        $('lod').checked
      ) {
        U.orbitReady.value = 0;
        return;
      }
      if (now - lastCheck < 350 || pending || stats.error) return;
      lastCheck = now;
      const R = planet.profile.radiusM,
        center = C.geographic(lat, lon),
        extent = Math.min(
          0.6,
          Math.max(0.004, Math.pow(2, Math.ceil(Math.log2(Math.max(0.004, altitude / R))))),
        );
      const fits = (a) =>
        a && a.extent === extent && dot(center, a.center) > 1 / Math.sqrt(1 + Math.pow(extent * 0.22, 2));
      if (fits(active)) {
        wanted = null;
        return;
      }
      if (!fits(wanted)) {
        wanted = { center, extent };
        changedAt = now;
        return;
      }
      if (now - changedAt < 700) return;
      const east = [-Math.sin(lon), 0, Math.cos(lon)],
        north = [-Math.sin(lat) * Math.cos(lon), Math.cos(lat), -Math.sin(lat) * Math.sin(lon)];
      const spec = { center, east, north, extent },
        id = ++serial,
        n = 512;
      pending = true;
      stats.state = 'building';
      try {
        const init = !worker;
        if (init) makeWorker();
        worker.onmessage = ({ data: d }) => {
          if (dead || d.id !== serial) return;
          pending = false;
          if (d.error) {
            stats.error = d.error;
            stats.state = 'unavailable';
            stop();
            return;
          }
          const t = new T.DataTexture(d.heights, d.n, d.n, T.RedFormat, T.FloatType);
          t.wrapS = t.wrapT = T.ClampToEdgeWrapping;
          t.magFilter = t.minFilter = T.LinearFilter;
          t.generateMipmaps = false;
          t.needsUpdate = true;
          // One installed texture and one in-flight result; no unbounded camera trail.
          if (texture) texture.dispose();
          texture = t;
          active = spec;
          installedAt = performance.now();
          U.orbitReady.value = 0;
          U.orbitHeight.value = t;
          U.orbitCenter.value.set(...center);
          U.orbitEast.value.set(...east);
          U.orbitNorth.value.set(...north);
          U.orbitExtent.value = extent;
          U.orbitSpacing.value = (2 * extent * R) / d.n;
          Object.assign(stats, {
            state: 'ready',
            resolution: d.n,
            spacingM: U.orbitSpacing.value,
            buildMs: d.ms,
            builds: stats.builds + 1,
          });
        };
        worker.postMessage({
          id,
          n,
          ...spec,
          ...(init
            ? { profile: planet.profile, environment: planet.environment ? planet.environment() : null }
            : {}),
        });
      } catch (e) {
        stats.error = String(e);
        stats.state = 'unavailable';
        stop();
      }
    }
    const api = {
      enabled: true,
      stats: () => ({ ...stats, pending, ready: U.orbitReady.value, bytes: texture ? 512 * 512 * 4 : 0 }),
      update,
      uniforms: U,
      dispose() {
        dead = true;
        reset();
        blank.dispose();
      },
    };
    window.ForgeOrbitRelief = api;
    return api;
  })();

  const appearanceCache = new Map(),
    appearanceStats = { state: 'idle', buildMs: 0, resolution: 0 };
  let appearanceWorker = null,
    appearanceJob = 0,
    appearanceKey = null,
    appearanceTexture = null;
  const emptyAppearance = new T.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, T.RGBAFormat);
  emptyAppearance.needsUpdate = true;
  function updateAppearanceMap() {
    for (const u of [terrainMapUniforms, seaMapUniforms])
      if (u) {
        u.map.value = appearanceTexture || emptyAppearance;
        u.ready.value = appearanceTexture && $('mapMode').value === 'natural' && !$('lod').checked ? 1 : 0;
        u.radius.value = planet.profile.radiusM;
        if (u.relief) u.relief.value = planet.profile.reliefM;
        if (u.wet) u.wet.value = planet.profile.water ? 1 : 0;
      }
  }
  const heightCache = new Map();
  window.__terrainHeightU = window.__terrainHeightU || { value: null };
  window.__terrainHeightSize = window.__terrainHeightSize || { value: new T.Vector2(1, 1) };
  window.__terrainHeightGain = window.__terrainHeightGain || { value: 1.6 };
  function requestAppearanceMap() {
    const envNow = planet.environment ? planet.environment() : null,
      key = JSON.stringify(planet.profile) + (envNow ? '|env' : '');
    if (key === appearanceKey) return;
    appearanceKey = key;
    const job = ++appearanceJob;
    if (appearanceWorker) {
      appearanceWorker.terminate();
      appearanceWorker = null;
    }
    appearanceTexture = appearanceCache.get(key) || null;
    updateAppearanceMap();
    window.__terrainHeightU.value = heightCache.get(key) || null;
    if (appearanceTexture && appearanceTexture.image.width === 1024) {
      appearanceCache.delete(key);
      appearanceCache.set(key, appearanceTexture);
      appearanceStats.state = 'cached';
      appearanceStats.resolution = appearanceTexture.image.width;
      return;
    }
    appearanceStats.state = 'building';
    appearanceStats.resolution = 0;
    try {
      const math = Array.from(document.scripts).find((s) =>
        s.textContent.includes('root.PlanetSim3Math='),
      ).textContent;
      const core = Array.from(document.scripts).find((s) =>
        s.textContent.includes('root.PlanetSim3Core='),
      ).textContent;
      const materials = Array.from(document.scripts).find((s) =>
        s.textContent.includes('root.PlanetSimMaterials='),
      ).textContent;
      const envMod = (
        Array.from(document.scripts).find((s) => s.textContent.includes('root.PlanetEnvironment=')) || {
          textContent: '',
        }
      ).textContent;
      const code =
        math +
        '\n' +
        envMod +
        '\n' +
        core +
        '\n' +
        materials +
        `\nself.onmessage=({data})=>{
        const start=performance.now(),core=PlanetSim3Core;if(data.scientificProcessState){data.profile.__scientific=data.profile.__scientific||{};data.profile.__scientific.processState=data.scientificProcessState}const p=core.createPlanet(data.profile);if(data.environment&&p.setEnvironment)p.setEnvironment(data.environment);
        for(const w of [256,512,1024]){
          const h=w/2,bytes=new Uint8Array(w*h*4),heights=new Float32Array(w*h),temperatures=new Float32Array(w*h),expo=new Float32Array(w*h),basin=new Float32Array(w*h),rockC=new Float32Array(w*h*3);
          for(let y=0;y<h;y++)for(let x=0;x<w;x++){
            const d=core.geographic(((y+.5)/h-.5)*Math.PI,((x+.5)/w-.5)*2*Math.PI),s=p.sample(d),k=(y*w+x)*4,footprint=2*Math.PI*p.profile.radiusM/w;
            s.color=PlanetSimMaterials.color(p.profile,s,footprint);{const rel=Math.max(200,p.profile.reliefM||2000),i0=y*w+x;expo[i0]=core.smooth(rel*.02,rel*.2,Math.max(0,s.mountainM||0));basin[i0]=core.smooth(0,rel*.1,Math.max(0,-(s.valleyM||0)));const rc=(s.regionBiome&&s.regionBiome.surface&&s.regionBiome.surface.rockColor)||PlanetSimMaterials.palette(p.profile).rock;for(let c=0;c<3;c++)rockC[i0*3+c]=rc[c];}
            s.heightM-=s.craterReliefM*core.smooth(2000,20000,footprint);
            heights[y*w+x]=s.heightM;temperatures[y*w+x]=s.temperatureK;
            for(let c=0;c<3;c++)bytes[k+c]=Math.round(s.color[c]*255);
            bytes[k+3]=Math.round(core.clamp(.5+s.heightM/(2*p.profile.reliefM),0,1)*255);
          }
          {const R=p.profile.radiusM,dy=Math.PI*R/h,sea=p.profile.water?p.profile.seaLevelM:-1e12;
            for(let y=0;y<h;y++){const lat=((y+.5)/h-.5)*Math.PI,dx=Math.max(1,2*Math.PI*R*Math.cos(lat)/w);for(let x=0;x<w;x++){const i=y*w+x;if(heights[i]<sea)continue;
              const gx=(heights[y*w+(x+1)%w]-heights[y*w+(x-1+w)%w])/(2*dx),gy=(heights[Math.min(h-1,y+1)*w+x]-heights[Math.max(0,y-1)*w+x])/(2*dy),g=Math.hypot(gx,gy);
              const steep=core.smooth(.06,.35,g),rk=core.clamp(steep*.7+expo[i]*.35,0,.85),bs=basin[i]*(1-steep),frost=(1-core.smooth(258,272,temperatures[i]))*(1-steep*.5);
              for(let c=0;c<3;c++){let v=bytes[i*4+c]/255;v=v*(1-rk)+rockC[i*3+c]*rk;v*=1-.12*bs;v=v*(1-frost*.85)+[.86,.9,.94][c]*frost*.85;bytes[i*4+c]=Math.round(core.clamp(v,0,1)*255)}}}}
          if(p.profile.water){
            // Resolve geography at the map footprint before choosing land versus sea.
            // Point-sampled subpixel ridges otherwise turn into a changing checkerboard of islands.
            const source=bytes.slice();
            for(let y=0;y<h;y++)for(let x=0;x<w;x++){
              let height=0,total=0;const rgb=[0,0,0];
              for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
                const weight=(3-Math.abs(dx))*(3-Math.abs(dy)),i=Math.max(0,Math.min(h-1,y+dy))*w+(x+dx+w)%w;
                height+=heights[i]*weight;total+=weight;for(let c=0;c<3;c++)rgb[c]+=source[i*4+c]*weight;
              }
              height/=total;const i=y*w+x,water=PlanetSimMaterials.water(p.profile,{temperatureK:temperatures[i]});
              const land=core.smooth(p.profile.seaLevelM-p.profile.reliefM*.012,p.profile.seaLevelM+p.profile.reliefM*.012,height);
              for(let c=0;c<3;c++)bytes[i*4+c]=Math.round(core.mix(water[c]*255,rgb[c]/total,land));
              bytes[i*4+3]=Math.round(core.clamp(.5+Math.max(height,p.profile.seaLevelM)/(2*p.profile.reliefM),0,1)*255);
            }
          }
          {const hs=heights.slice();if(p.profile.water)for(let i=0;i<hs.length;i++)hs[i]=Math.max(hs[i],p.profile.seaLevelM);self.postMessage({job:data.job,w,h,ms:performance.now()-start,bytes,heights:hs},[bytes.buffer,hs.buffer]);}
        }
        // heights only at 2048x1024 (~20 km per texel on an Earth-size planet) for the relief lighting
        {const w=2048,h=1024,hs=new Float32Array(w*h),sea=p.profile.water?p.profile.seaLevelM:-1e12;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const d=core.geographic(((y+.5)/h-.5)*Math.PI,((x+.5)/w-.5)*2*Math.PI);let v=0;try{v=p.height?p.height(d):p.sample(d).heightM}catch(e){}hs[y*w+x]=Math.max(v,sea)}
         // two passes of a separable [1 2 1] filter: the point-sampled heights alias sub-texel relief into grain
         {const tmp=new Float32Array(w*h);for(let pass=0;pass<2;pass++){for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;tmp[i]=(hs[y*w+(x+w-1)%w]+2*hs[i]+hs[y*w+(x+1)%w])*.25}for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;hs[i]=(tmp[Math.max(0,y-1)*w+x]+2*tmp[i]+tmp[Math.min(h-1,y+1)*w+x])*.25}}}
         self.postMessage({job:data.job,hOnly:true,w,h,heights:hs},[hs.buffer]);}
      };`;
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      try {
        appearanceWorker = new Worker(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      appearanceWorker.onmessage = ({ data }) => {
        if (data.job !== appearanceJob || key !== appearanceKey || disposed) return;
        if (data.heights) {
          const ht = new T.DataTexture(data.heights, data.w, data.h, T.RedFormat, T.FloatType);
          ht.wrapS = T.RepeatWrapping;
          ht.wrapT = T.ClampToEdgeWrapping;
          ht.magFilter = T.LinearFilter;
          ht.minFilter = T.LinearFilter;
          ht.generateMipmaps = false;
          ht.needsUpdate = true;
          {
            const d = data.heights,
              w = data.w,
              h = data.h,
              R = planet.profile.radiusM,
              g = [];
            for (let y = 2; y < h - 2; y += 4) {
              const dx = (2 * Math.PI * R * Math.max(0.1, Math.cos(((y + 0.5) / h - 0.5) * Math.PI))) / w,
                dy = (Math.PI * R) / h;
              for (let x = 1; x < w - 1; x += 4) {
                const i = y * w + x,
                  v = Math.hypot((d[i + 1] - d[i - 1]) / (2 * dx), (d[i + w] - d[i - w]) / (2 * dy));
                if (v > 1e-6) g.push(v);
              }
            }
            g.sort((a, b) => a - b);
            const p75 = g.length ? g[Math.floor(g.length * 0.75)] : 0.05;
            window.__terrainHeightGain.value = 1.0;
          }
          const old = window.__terrainHeightU.value;
          window.__terrainHeightU.value = ht;
          window.__terrainHeightSize.value.set(data.w, data.h);
          heightCache.set(key, ht);
          if (old && old !== ht && ![...heightCache.values()].includes(old)) old.dispose();
          while (heightCache.size > 3) {
            const k0 = heightCache.keys().next().value;
            const t0 = heightCache.get(k0);
            heightCache.delete(k0);
            if (t0 !== window.__terrainHeightU.value) t0.dispose();
          }
        }
        if (data.hOnly) {
          if (appearanceWorker) {
            appearanceWorker.terminate();
            appearanceWorker = null;
          }
          return;
        }
        const tex = new T.DataTexture(data.bytes, data.w, data.h, T.RGBAFormat);
        tex.wrapS = T.RepeatWrapping;
        tex.wrapT = T.ClampToEdgeWrapping;
        tex.magFilter = T.LinearFilter;
        tex.minFilter = T.LinearMipmapLinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        const previous = appearanceCache.get(key);
        appearanceCache.set(key, tex);
        appearanceTexture = tex;
        updateAppearanceMap();
        if (previous) previous.dispose();
        while (appearanceCache.size > 3) {
          const oldest = appearanceCache.keys().next().value;
          appearanceCache.get(oldest).dispose();
          appearanceCache.delete(oldest);
        }
        appearanceStats.buildMs = data.ms;
        appearanceStats.resolution = data.w;
        appearanceStats.state = data.w === 1024 ? 'ready' : 'refining';
      };
      appearanceWorker.onerror = () => {
        if (job !== appearanceJob) return;
        appearanceStats.state = 'unavailable';
        if (appearanceWorker) {
          appearanceWorker.terminate();
          appearanceWorker = null;
        }
      };
      appearanceWorker.postMessage({
        job,
        profile: planet.profile,
        scientificProcessState: planet.profile.__scientific?.processState || null,
        environment: envNow,
      });
    } catch (e) {
      appearanceStats.state = 'unavailable';
    }
  }
  function syncTerrainTextureUniforms() {
    if (localMaterialUniforms && localMaterialPlanet !== planet) {
      localMaterialPlanet = planet;
      const p = planet.profile;
      if (surfTexUniform) surfTexUniform.value = surfaceTextures(p);
      const { rock, dust, grains } = PlanetSimMaterials.palette(p);
      localMaterialUniforms.rock.value.set(...rock);
      localMaterialUniforms.dust.value.set(...dust);
      localMaterialUniforms.grains.value.set(...grains);
    }
    if (terrainRippleUniform)
      terrainRippleUniform.value =
        planet.profile.pressurePa > 0 && planet.profile.shearPa > planet.profile.thresholdPa ? 1 : 0;
    if (terrainTextureStrengthUniform)
      terrainTextureStrengthUniform.value =
        !isGas() && $('mapMode').value === 'natural' && !$('lod').checked ? 1 : 0;
  }
  terrainMaterial.onBeforeCompile = (shader) => {
    terrainMaterial.userData.shader = shader;
    if (window.__groundU)
      for (const k of Object.keys(window.__groundU)) shader.uniforms[k] = window.__groundU[k];
    shader.uniforms.artifactVertexOnly = { value: 0 };
    shader.uniforms.artifactTextureOnly = { value: 0 };
    shader.uniforms.artifactMasksOff = { value: 0 };
    shader.uniforms.artifactVertexRgb = { value: 0 };
    shader.uniforms.landscapeMask = { value: landscapeScatter.mask.texture };
    shader.uniforms.landscapeCenter = { value: new T.Vector3() };
    shader.uniforms.landscapeEast = { value: new T.Vector3(1, 0, 0) };
    shader.uniforms.landscapeNorth = { value: new T.Vector3(0, 0, 1) };
    shader.uniforms.landscapeReady = { value: 0 };
    landscapeMaskUniforms = shader.uniforms;

    shader.uniforms.landscapeSurface = { value: landscapeTextures[0] };
    shader.uniforms.surfTex = { value: surfaceTextures(planet.profile) };
    surfTexUniform = shader.uniforms.surfTex;
    // tile size per family (m, powers of two so the 4096 m fine-origin wrap stays seamless) and micro-relief amplitude (m)
    shader.uniforms.surfScale = { value: [8, 8, 4, 4, 4, 1, 2, 2, 4, 8, 4, 1, 8, 2, 2, 4, 1, 2, 2, 2] };
    shader.uniforms.surfAmp = {
      value: [
        0.25, 0.2, 0.15, 0.05, 0.3, 0.05, 0.035, 0.03, 0.04, 0.05, 0.06, 0.05, 0.2, 0.04, 0.05, 0.03, 0.05,
        0.1, 0.04, 0.09,
      ],
    };
    shader.uniforms.wxPhys = { value: emptyAppearance };
    shader.uniforms.wxDiag = { value: emptyAppearance };
    shader.uniforms.wxPhys2 = { value: emptyAppearance };
    shader.uniforms.wxOn = { value: 0 };
    shader.uniforms.wxTf = { value: 273.15 };
    shader.uniforms.wxRefH = { value: 0 };
    shader.uniforms.wxLapse = { value: 0.0065 };
    shader.uniforms.vegPigment = { value: new T.Vector3(0.07, 0.15, 0.045) };
    terrainWxUniforms = shader.uniforms;
    shader.uniforms.forgeRockColor = { value: new T.Vector3(1, 1, 1) };
    shader.uniforms.forgeFinesColor = { value: new T.Vector3(1, 1, 1) };
    shader.uniforms.forgeGravelColor = { value: new T.Vector3(1, 1, 1) };
    shader.uniforms.forgeIceColor = { value: new T.Vector3(1, 1, 1) };
    shader.uniforms.forgeHabitatWeight = { value: new T.Vector4(1, 1, 1, 1) };
    shader.uniforms.forgeHabitatDetail = { value: 1 };
    shader.uniforms.forgeSlotScale = { value: new T.Vector4(1, 1, 1, 1) };
    shader.uniforms.forgeSlotContrast = { value: new T.Vector4(1, 1, 1, 1) };
    shader.uniforms.forgeSlotVariation = { value: new T.Vector4(1, 1, 1, 1) };
    shader.uniforms.forgeSlotRelief = { value: new T.Vector4(1, 1, 1, 1) };
    shader.uniforms.forgeSlotRoughness = { value: new T.Vector4(1, 1, 1, 1) };
    shader.uniforms.forgeSlotDetail = { value: new T.Vector4(1, 1, 1, 1) };
    forgeHabitatAppearanceUniforms = {
      rock: shader.uniforms.forgeRockColor,
      fines: shader.uniforms.forgeFinesColor,
      gravel: shader.uniforms.forgeGravelColor,
      ice: shader.uniforms.forgeIceColor,
      weight: shader.uniforms.forgeHabitatWeight,
      detail: shader.uniforms.forgeHabitatDetail,
      slotScale: shader.uniforms.forgeSlotScale,
      slotContrast: shader.uniforms.forgeSlotContrast,
      slotVariation: shader.uniforms.forgeSlotVariation,
      slotRelief: shader.uniforms.forgeSlotRelief,
      slotRoughness: shader.uniforms.forgeSlotRoughness,
      slotDetail: shader.uniforms.forgeSlotDetail,
    };
    Object.assign(shader.uniforms, orbitRelief.uniforms);
    shader.uniforms.terrainMap = { value: emptyAppearance };
    shader.uniforms.terrainHeightMap = window.__terrainHeightU;
    shader.uniforms.terrainHeightSize = window.__terrainHeightSize;
    shader.uniforms.terrainHeightGain = window.__terrainHeightGain;
    shader.uniforms.terrainMapReady = { value: 0 };
    shader.uniforms.terrainMapRadius = { value: planet.profile.radiusM };
    shader.uniforms.terrainMapRelief = { value: planet.profile.reliefM };
    shader.uniforms.terrainMapWet = { value: planet.profile.water ? 1 : 0 };
    terrainMapUniforms = {
      map: shader.uniforms.terrainMap,
      ready: shader.uniforms.terrainMapReady,
      radius: shader.uniforms.terrainMapRadius,
      relief: shader.uniforms.terrainMapRelief,
      wet: shader.uniforms.terrainMapWet,
    };
    updateAppearanceMap();
    shader.uniforms.forgeSurfaceColor = { value: new T.Vector3(1, 1, 1) };
    surfaceColorUniform = shader.uniforms.forgeSurfaceColor;
    syncForgeSurfaceColor();
    shader.uniforms.forgeAppearanceColor = { value: new T.Vector3(1, 1, 1) };
    appearanceColorUniform = shader.uniforms.forgeAppearanceColor;
    syncForgeAppearance();
    shader.uniforms.shapeMaterialStrength = { value: 1 };
    shapeMaterialUniform = shader.uniforms.shapeMaterialStrength;
    shader.uniforms.localRock = { value: new T.Vector3() };
    shader.uniforms.localDust = { value: new T.Vector3() };
    shader.uniforms.localGrains = { value: new T.Vector3() };
    localMaterialUniforms = {
      rock: shader.uniforms.localRock,
      dust: shader.uniforms.localDust,
      grains: shader.uniforms.localGrains,
    };
    localMaterialPlanet = null;
    shader.uniforms.terrainWindRipple = { value: 0 };
    terrainRippleUniform = shader.uniforms.terrainWindRipple;
    shader.uniforms.terrainTextureStrength = { value: 1 };
    terrainTextureStrengthUniform = shader.uniforms.terrainTextureStrength;
    shader.uniforms.terrainFineOrigin = {
      value: new T.Vector3(...cameraPosition.map((v) => ((v % 4096) + 4096) % 4096)),
    };
    terrainFineOriginUniform = shader.uniforms.terrainFineOrigin;
    shader.uniforms.terrainMetricOrigin = {
      value: new T.Vector3(...cameraPosition.map((v) => ((v % 65536) + 65536) % 65536)),
    };
    terrainMetricOriginUniform = shader.uniforms.terrainMetricOrigin;
    syncTerrainTextureUniforms();
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      attribute float heat; attribute vec3 radialDirection; attribute vec3 surfaceDetail; attribute vec4 habitatWeights;attribute float terrainElevation;
      attribute vec2 microDisp;varying float vMicro;uniform highp sampler2DArray surfTex;uniform float surfScale[20];uniform float surfAmp[20];
      float famRL(int f){return (f==1||f==6||f==14)?.35:3.1416;}vec4 hexTexLod(vec2 st,float L,float lod,float rl){vec2 g=st*1.7;const mat2 sk=mat2(1.0,0.0,-0.57735027,1.15470054);vec2 q=sk*g;vec2 bc=floor(q);vec3 tb=vec3(fract(q),0.0);tb.z=1.0-tb.x-tb.y;float s=step(0.0,-tb.z),s2=2.0*s-1.0;vec3 w=vec3(-tb.z*s2,s-tb.y*s2,s-tb.x*s2);vec2 v=w.x>=w.y&&w.x>=w.z?bc+vec2(s):w.y>=w.z?bc+vec2(s,1.0-s):bc+vec2(1.0-s,s);vec3 hh=fract(vec3(dot(v,vec2(127.1,311.7)),dot(v,vec2(269.5,183.3)),dot(v,vec2(419.2,371.9)))*.0137+vec3(.17,.53,.89));hh=fract(sin(hh*43758.5453)*1.7+hh*13.1);float a=(hh.z-.5)*2.0*rl,c=cos(a),sn=sin(a);mat2 R=mat2(c,-sn,sn,c);return textureLod(surfTex,vec3(R*st+hh.xy*7.0,L),lod);}
      float famHv(int f,vec3 P,vec3 tri,float sp){float sc=surfScale[f],lod=max(0.0,log2(sp*1024.0/sc)+.7),L=float(f),h=0.0;if(tri.x>.02)h+=hexTexLod(P.yz/sc,L,lod,famRL(f)).g*tri.x;if(tri.y>.02)h+=hexTexLod(P.xz/sc,L,lod,famRL(f)).g*tri.y;if(tri.z>.02)h+=hexTexLod(P.xy/sc,L,lod,famRL(f)).g*tri.z;return h;}
      attribute vec4 surfA,surfB,surfC,surfV;attribute vec3 surfRock,surfLoose;varying vec4 vSurfA,vSurfB,vSurfC,vSurfV;varying vec3 vSurfRock,vSurfLoose;
      varying float vTerrainElevation;varying vec3 vRelativePosition; varying vec4 vHabitat; varying vec3 vGroundNormal; varying float vHeat; varying float vTerrainSlope; varying vec3 vMetricPosition;varying vec3 vFinePosition; varying vec3 vSurfaceDetail; varying vec3 vBodyDirection;
      uniform vec3 terrainMetricOrigin;uniform vec3 terrainFineOrigin;
    `,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      vSurfA=surfA;vSurfB=surfB;vSurfC=surfC;vSurfV=surfV;vMicro=microDisp.x;
      if(microDisp.x>.001){vec3 Pw=(modelMatrix*vec4(position,1.0)).xyz+terrainFineOrigin,nn=normalize(normal),tri=max(pow(abs(nn),vec3(4.0))-vec3(.035),vec3(0.0));tri/=max(.001,tri.x+tri.y+tri.z);
        vec4 sl=max(habitatWeights,vec4(0.0));sl/=max(.001,dot(sl,vec4(1.0)));float fw[12];float lt=max(.001,dot(surfA,vec4(1.0)));for(int i=0;i<4;i++)fw[i]=sl.x*surfA[i]/lt;
        float cg=surfB.x+surfB.y;fw[4]=sl.z*(cg>.01?surfB.x/cg:.5);fw[5]=sl.z*(cg>.01?surfB.y/cg:.5);float fg=surfB.z+surfB.w;fw[6]=sl.y*(1.0-surfC.y)*(fg>.01?surfB.z/fg:.5);fw[7]=sl.y*(1.0-surfC.y)*(fg>.01?surfB.w/fg:.5);fw[8]=sl.y*surfC.y;fw[9]=sl.w*(1.0-surfC.x);fw[10]=sl.w*surfC.x;fw[11]=0.0;
        float dsp=0.0;for(int f=0;f<11;f++){if(fw[f]<.1)continue;dsp+=fw[f]*(famHv(f,Pw,tri,microDisp.y)-.5)*surfAmp[f]*2.0;}
        transformed+=normalize(radialDirection)*dsp*microDisp.x;}vSurfRock=surfRock;vSurfLoose=surfLoose;
      vTerrainElevation=terrainElevation;vRelativePosition=(modelMatrix*vec4(position,1.0)).xyz; vHeat=heat; vHabitat=habitatWeights; vGroundNormal=normal; vSurfaceDetail=surfaceDetail;vBodyDirection=radialDirection;
      vTerrainSlope=1.0-abs(dot(normalize(normalMatrix*normal),normalize(mat3(modelViewMatrix)*radialDirection)));
      vMetricPosition=(modelMatrix*vec4(position,1.0)).xyz+terrainMetricOrigin;vFinePosition=(modelMatrix*vec4(position,1.0)).xyz+terrainFineOrigin;
    `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
      uniform vec3 gpAnchor,gpE,gpN;uniform vec2 gpC0;uniform float gpHalf0,gpOn;uniform sampler2D gA02;
      #ifdef GROUND_PATCH
      in float vGpValid;
      #endif
      uniform float artifactVertexOnly,artifactTextureOnly,artifactMasksOff,artifactVertexRgb; varying float vTerrainElevation;varying vec3 vRelativePosition; varying vec4 vHabitat; varying vec3 vGroundNormal; varying float vHeat; varying float vTerrainSlope; varying vec3 vMetricPosition;varying vec3 vFinePosition; varying vec3 vSurfaceDetail; varying vec3 vBodyDirection;
      uniform sampler2D orbitHeight;
      uniform vec3 orbitCenter,orbitEast,orbitNorth;
      uniform float orbitExtent,orbitSpacing,orbitReady;
      vec2 orbitUV(vec3 d){float z=max(.001,dot(d,orbitCenter));return vec2(dot(d,orbitEast),dot(d,orbitNorth))/(z*2.0*orbitExtent)+.5;}
      uniform vec3 localRock;uniform vec3 localDust;uniform vec3 localGrains;uniform float terrainWindRipple; uniform float shapeMaterialStrength; uniform float terrainTextureStrength; uniform sampler2D terrainMap;uniform highp sampler2D terrainHeightMap;uniform vec2 terrainHeightSize;uniform float terrainHeightGain; uniform float terrainMapReady; uniform float terrainMapRadius; uniform float terrainMapRelief;uniform float terrainMapWet; uniform vec3 forgeSurfaceColor; uniform vec3 forgeAppearanceColor;
      uniform sampler2D landscapeMask;uniform vec3 landscapeCenter;uniform vec3 landscapeEast;uniform vec3 landscapeNorth;uniform float landscapeReady;
      varying float vMicro;varying vec4 vSurfA,vSurfB,vSurfC,vSurfV;varying vec3 vSurfRock,vSurfLoose;uniform highp sampler2DArray surfTex;uniform float surfScale[20];uniform float surfAmp[20];uniform sampler2D wxPhys,wxPhys2,wxDiag;uniform float wxOn,wxTf,wxRefH,wxLapse;uniform vec3 vegPigment;
      float psHash(vec3 p){p=fract(p*.3183099+.1);p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float psHashF(float n){return fract(sin(n*12.9898)*43758.5453);}
      float psNoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);return mix(mix(mix(psHash(i),psHash(i+vec3(1,0,0)),f.x),mix(psHash(i+vec3(0,1,0)),psHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(psHash(i+vec3(0,0,1)),psHash(i+vec3(1,0,1)),f.x),mix(psHash(i+vec3(0,1,1)),psHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
      void hexCell(vec2 st,float rl,out mat2 R,out vec2 off){vec2 g=st*1.7;const mat2 sk=mat2(1.0,0.0,-0.57735027,1.15470054);vec2 q=sk*g;vec2 bc=floor(q);vec3 tb=vec3(fract(q),0.0);tb.z=1.0-tb.x-tb.y;float s=step(0.0,-tb.z),s2=2.0*s-1.0;vec3 w=vec3(-tb.z*s2,s-tb.y*s2,s-tb.x*s2);vec2 v=w.x>=w.y&&w.x>=w.z?bc+vec2(s):w.y>=w.z?bc+vec2(s,1.0-s):bc+vec2(1.0-s,s);vec3 hh=fract(vec3(dot(v,vec2(127.1,311.7)),dot(v,vec2(269.5,183.3)),dot(v,vec2(419.2,371.9)))*.0137+vec3(.17,.53,.89));hh=fract(sin(hh*43758.5453)*1.7+hh*13.1);float a=(hh.z-.5)*2.0*rl,c=cos(a),sn=sin(a);R=mat2(c,-sn,sn,c);off=hh.xy*7.0;}
      vec3 hexH(vec2 st,float L,vec2 gx,vec2 gy,float rl,float e){vec2 g=st*1.7;const mat2 sk=mat2(1.0,0.0,-0.57735027,1.15470054);vec2 q=sk*g;vec2 bc=floor(q);vec3 tb=vec3(fract(q),0.0);tb.z=1.0-tb.x-tb.y;float s=step(0.0,-tb.z),s2=2.0*s-1.0;vec3 w=vec3(-tb.z*s2,s-tb.y*s2,s-tb.x*s2);vec2 v1=bc+vec2(s),v2=bc+vec2(s,1.0-s),v3=bc+vec2(1.0-s,s);vec3 w3=w*w*w;w3/=max(1e-4,w3.x+w3.y+w3.z);vec3 acc=vec3(0.0);float ws=0.0;for(int k=0;k<3;k++){float wk=k==0?w3.x:k==1?w3.y:w3.z;if(wk<.06)continue;vec2 v=k==0?v1:k==1?v2:v3;vec3 hh=fract(vec3(dot(v,vec2(127.1,311.7)),dot(v,vec2(269.5,183.3)),dot(v,vec2(419.2,371.9)))*.0137+vec3(.17,.53,.89));hh=fract(sin(hh*43758.5453)*1.7+hh*13.1);float a=(hh.z-.5)*2.0*rl,c=cos(a),sn=sin(a);mat2 R=mat2(c,-sn,sn,c);vec2 b0=R*st+hh.xy*7.0,ux=R*vec2(e,0.0),uy=R*vec2(0.0,e);float h0=textureGrad(surfTex,vec3(b0,L),R*gx,R*gy).g,h1=textureGrad(surfTex,vec3(b0+ux,L),R*gx,R*gy).g,h2=textureGrad(surfTex,vec3(b0+uy,L),R*gx,R*gy).g;acc+=vec3(h0,(h1-h0)/e,(h2-h0)/e)*wk;ws+=wk;}return acc/max(ws,1e-4);}vec4 hexTex1(vec2 st,float L,vec2 gx,vec2 gy,float rl){vec2 g=st*1.7;const mat2 sk=mat2(1.0,0.0,-0.57735027,1.15470054);vec2 q=sk*g;vec2 bc=floor(q);vec3 tb=vec3(fract(q),0.0);tb.z=1.0-tb.x-tb.y;float s=step(0.0,-tb.z),s2=2.0*s-1.0;vec3 w=vec3(-tb.z*s2,s-tb.y*s2,s-tb.x*s2);vec2 v=w.x>=w.y&&w.x>=w.z?bc+vec2(s):w.y>=w.z?bc+vec2(s,1.0-s):bc+vec2(1.0-s,s);vec3 hh=fract(vec3(dot(v,vec2(127.1,311.7)),dot(v,vec2(269.5,183.3)),dot(v,vec2(419.2,371.9)))*.0137+vec3(.17,.53,.89));hh=fract(sin(hh*43758.5453)*1.7+hh*13.1);float a=(hh.z-.5)*2.0*rl,c=cos(a),sn=sin(a);mat2 R=mat2(c,-sn,sn,c);return textureGrad(surfTex,vec3(R*st+hh.xy*7.0,L),R*gx,R*gy);}
      vec4 hexTex(vec2 st,float L,vec2 gx,vec2 gy,float rl){vec2 g=st*1.7;const mat2 sk=mat2(1.0,0.0,-0.57735027,1.15470054);vec2 q=sk*g;vec2 bc=floor(q);vec3 tb=vec3(fract(q),0.0);tb.z=1.0-tb.x-tb.y;float s=step(0.0,-tb.z),s2=2.0*s-1.0;vec3 w=vec3(-tb.z*s2,s-tb.y*s2,s-tb.x*s2);vec2 v1=bc+vec2(s),v2=bc+vec2(s,1.0-s),v3=bc+vec2(1.0-s,s);vec3 w3=w*w*w;w3/=max(1e-4,w3.x+w3.y+w3.z);vec4 acc=vec4(0.0);float ws=0.0;for(int k=0;k<3;k++){float wk=k==0?w3.x:k==1?w3.y:w3.z;if(wk<.06)continue;vec2 v=k==0?v1:k==1?v2:v3;vec3 hh=fract(vec3(dot(v,vec2(127.1,311.7)),dot(v,vec2(269.5,183.3)),dot(v,vec2(419.2,371.9)))*.0137+vec3(.17,.53,.89));hh=fract(sin(hh*43758.5453)*1.7+hh*13.1);float a=(hh.z-.5)*2.0*rl,c=cos(a),sn=sin(a);mat2 R=mat2(c,-sn,sn,c);acc+=textureGrad(surfTex,vec3(R*st+hh.xy*7.0,L),R*gx,R*gy)*wk;ws+=wk;}return acc/max(ws,1e-4);}
      uniform sampler2D landscapeSurface; uniform vec3 forgeRockColor,forgeFinesColor,forgeGravelColor,forgeIceColor;uniform vec4 forgeHabitatWeight;uniform float forgeHabitatDetail;uniform vec4 forgeSlotScale,forgeSlotContrast,forgeSlotVariation,forgeSlotRelief,forgeSlotRoughness,forgeSlotDetail;
      vec4 surfaceMap(vec3 pos,vec3 weights){
        vec4 value=vec4(0.0);
        if(weights.x>.001)value+=texture2D(landscapeSurface,pos.yz)*weights.x;
        if(weights.y>.001)value+=texture2D(landscapeSurface,pos.xz)*weights.y;
        if(weights.z>.001)value+=texture2D(landscapeSurface,pos.xy)*weights.z;
        return value;
      }
      vec3 psReliefNormal(vec3 pos,vec3 n,vec2 dh){
        vec3 dx=dFdx(pos),dy=dFdy(pos),r1=cross(dy,n),r2=cross(n,dx);
        float det=dot(dx,r1);return normalize(abs(det)*n-sign(det)*(dh.x*r1+dh.y*r2));
      }
    `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      #ifndef GROUND_PATCH
      if(gpOn>.5){vec3 gq=vRelativePosition-gpAnchor;float gx=dot(gq,gpE)-gpC0.x,gy=dot(gq,gpN)-gpC0.y;if(max(abs(gx),abs(gy))<gpHalf0-10.0&&texture(gA02,vec2(gx,gy)/(2.0*gpHalf0)+.5).a>.99)discard;}
      #else
      if(vGpValid<.5)discard;
      #endif
      vec3 artifactVertexColor=diffuseColor.rgb;
      float artifactShapeStrength=artifactMasksOff>0.5?0.0:shapeMaterialStrength;
      diffuseColor.rgb*=mix(vec3(1.0),forgeSurfaceColor,artifactShapeStrength);
      diffuseColor.rgb*=mix(vec3(1.0),forgeAppearanceColor,artifactShapeStrength);
      float footprint=max(length(dFdx(vMetricPosition)),length(dFdy(vMetricPosition)));
      vec2 reliefGradient=vec2(0.0);
      if(artifactVertexOnly<0.5&&terrainTextureStrength>0.0&&terrainMapReady>0.0){
        vec3 d=normalize(vBodyDirection);
        vec2 uv=vec2(atan(d.z,d.x)*0.15915494309+.5,asin(clamp(d.y,-1.0,1.0))*0.31830988618+.5);
        vec2 ux=dFdx(uv),uy=dFdy(uv);ux.x-=floor(ux.x+.5);uy.x-=floor(uy.x+.5);
        float textureFade=1.0-smoothstep(2.0,14.0,footprint);
        float reliefFade=1.0-smoothstep(.75,5.5,footprint);
        float gradientScale=1.0+smoothstep(1.0,12.0,footprint)*3.0;
        vec4 mapped=texture2DGradEXT(terrainMap,uv,ux*gradientScale,uy*gradientScale);
        float mappedLuma=dot(mapped.rgb,vec3(.2126,.7152,.0722));
        mapped.rgb=mix(vec3(mappedLuma),mapped.rgb,textureFade);
        mapped.rgb=max(mapped.rgb,vec3(.055));
        float farMaterial=mix(smoothstep(terrainMapRadius*.000006,terrainMapRadius*.000035,footprint),smoothstep(4.0,32.0,footprint),terrainMapWet)*textureFade;
        diffuseColor.rgb=mix(diffuseColor.rgb,mapped.rgb,farMaterial*artifactShapeStrength);
        float rawRelief=(mapped.a-.5)*2.0*terrainMapRelief;
        reliefGradient+=vec2(dFdx(rawRelief),dFdy(rawRelief))*farMaterial*reliefFade;
      }
      vec3 surfaceGradient=vec3(0.0);float surfaceRoughness=1.0;vec3 orbitNormal=vec3(0.0);float orbitNormalWeight=0.0;
      // ---- far-field relief at true scale (no exaggeration): beyond the mesh resolution the lighting normal comes from the global height map
      // (central differences over at least one texel, widened with the pixel footprint so distant relief does not shimmer)
      {float fW=smoothstep(15.0,150.0,footprint);if(fW>0.0&&terrainHeightSize.x>1.5){vec3 bd=normalize(vBodyDirection);float lat=asin(clamp(bd.y,-1.0,1.0)),cl=max(.05,cos(lat));
        vec2 huv=vec2(atan(bd.z,bd.x)*0.15915494309+.5,lat*0.31830988618+.5);float R=terrainMapRadius,tm=3.14159265*R/terrainHeightSize.y,eT=max(1.25,footprint*.7/tm);
        vec2 eU=vec2(eT/terrainHeightSize.x,0.0),eV=vec2(0.0,eT/terrainHeightSize.y);
        float gx=(textureLod(terrainHeightMap,huv+eU,0.0).r-textureLod(terrainHeightMap,huv-eU,0.0).r)/(2.0*eU.x*6.2831853*R*cl);
        float gy=(textureLod(terrainHeightMap,huv+eV,0.0).r-textureLod(terrainHeightMap,huv-eV,0.0).r)/(2.0*eV.y*3.14159265*R);
        vec3 east=normalize(vec3(-bd.z,0.0,bd.x)+vec3(1e-6,0.0,0.0)),north=cross(east,bd);
        vec2 G=vec2(gx,gy)*terrainHeightGain;
        if(orbitReady>0.0){
          vec2 uv=orbitUV(bd);float edge=max(abs(uv.x-.5),abs(uv.y-.5));
          float weight=orbitReady*(1.0-smoothstep(.32,.45,edge))*smoothstep(.2,.4,dot(bd,orbitCenter));
          weight*=1.0-smoothstep(orbitSpacing*1.5,orbitSpacing*4.0,footprint);
          if(weight>0.0){float ds=max(orbitSpacing*1.5,footprint),eps=ds/R;
            float hx0=texture2D(orbitHeight,orbitUV(normalize(bd-east*eps))).r,hx1=texture2D(orbitHeight,orbitUV(normalize(bd+east*eps))).r;
            float hy0=texture2D(orbitHeight,orbitUV(normalize(bd-north*eps))).r,hy1=texture2D(orbitHeight,orbitUV(normalize(bd+north*eps))).r;
            vec2 localSlope=vec2(hx1-hx0,hy1-hy0)/(2.0*ds);
            orbitNormal=normalize(bd-east*localSlope.x-north*localSlope.y);orbitNormalWeight=weight*fW;
          }
        }
        surfaceGradient+=(east*G.x+north*G.y)*fW;}}
      // ---- Geomorphic layer (all distances): the biome says what the region is made of, the LANDFORM decides where each material lies.
      // Bare rock on cliffs (> ~35 deg, steeper than the angle of repose), on ridges/peaks and crater rims; scree/talus on 22-35 deg slopes
      // and below rims; fines and soil in valley floors, channels and crater floors; thin soils and sparse plants with altitude.
      // vSurfaceDetail.xy = (exposure: ridges, peaks, crater rims; basin: valley floors, channels, crater floors) from the geology fields.
      float gmJ=(psNoise(vMetricPosition/57.0)-.5)*.6+(psNoise(vMetricPosition/19.0)-.5)*.3+mix(0.0,psNoise(vMetricPosition/6.3)-.5,1.0-smoothstep(1.0,3.0,footprint))*.1;
      float gmSlope=vTerrainSlope*(1.0+gmJ*.55)+gmJ*.035,gmCliff=smoothstep(.17,.30,gmSlope),gmScree=smoothstep(.07,.17,gmSlope)*(1.0-gmCliff);
// knoll/crest vs hollow from the per-vertex relief position (CPU, smooth over the mesh), boundaries roughened by the same noise
      float gmConvex=clamp(vSurfaceDetail.x+gmJ*.25,0.0,1.0),gmConcave=clamp(vSurfaceDetail.y-gmJ*.25,0.0,1.0);
      float gmRidge=gmConvex,gmValley=gmConcave,gmRim=0.0,gmFloor=0.0;
      float gmTs=-1.0;if(wxOn>.5){vec3 gbd=normalize(vBodyDirection);vec2 gwuv=vec2(atan(gbd.z,gbd.x)*0.15915494309+.5,asin(clamp(gbd.y,-1.0,1.0))*0.31830988618+.5);
        gmTs=textureLod(wxPhys2,gwuv,0.0).r-(vTerrainElevation+gmJ*120.0-textureLod(wxDiag,gwuv,0.0).r*1000.0)*.0065;}
      float gmSed=clamp(max(vSurfaceDetail.z,max(gmValley*.85,gmFloor*.9))*(1.0-gmCliff),0.0,1.0),gmCold=(vTerrainElevation+gmJ*120.0-(wxOn>.5?wxRefH:0.0))*(wxOn>.5?wxLapse:.0065),gmAlpine=wxOn>.5?smoothstep(wxTf+9.0,wxTf+1.0,gmTs):smoothstep(7.0,16.0,gmCold);
      {float gmN=psNoise(vMetricPosition/41.0)*.6+psNoise(vMetricPosition/11.0)*.4;
       float bare=clamp((gmCliff*.9+gmScree*.35+gmAlpine*.3+gmRidge*(.25+.45*smoothstep(.02,.1,gmSlope))+gmRim*.45)*(1.0-gmSed*.75)*mix(.88,1.08,gmN),0.0,.92);
       vec3 rockTone=mix(vSurfRock,vec3(dot(vSurfRock,vec3(.3,.59,.11))),.2)*mix(.72,.98,gmN);diffuseColor.rgb=mix(diffuseColor.rgb,mix(rockTone,diffuseColor.rgb*.85+rockTone*.15,gmScree*(1.0-gmCliff)*.5),bare);
       // basin fill: finer, paler sediment in hollows, gullies and valley floors
       diffuseColor.rgb*=1.0+.14*gmSed*(1.0-gmCliff);}
      if(terrainTextureStrength>0.0){
        // ---- PlanetSim Surface 1.0: layer model -> 11 material families -> height-based blend (macro: vertex colour, meso: patches, micro: recipe textures)
        vec3 nG=normalize(vGroundNormal);vec3 tri=max(pow(abs(nG),vec3(4.0))-vec3(.035),vec3(0.0));tri/=max(.001,tri.x+tri.y+tri.z);
        vec4 slots=max(vHabitat*forgeHabitatWeight,vec4(0.0));slots/=max(.001,dot(slots,vec4(1.0)));
        // meso patches (10-80 m): exposures and loose cover form patches instead of an even blend; steep ground sheds its cover
        float meso=psNoise(vMetricPosition/37.0)*.62+mix(.5,psNoise(vMetricPosition/9.0),1.0-smoothstep(1.5,3.5,footprint))*.38,steepS=clamp(gmCliff+gmScree*.45,0.0,1.0);
        float mv=smoothstep(.2,.8,meso),rockBias=mix(.93,1.07,mv)*(1.0+gmCliff*6.0+gmAlpine*.8+gmRidge*(1.0+3.0*smoothstep(.02,.12,gmSlope))+gmRim*2.5)*(1.0-gmSed*.8);slots.x*=rockBias;slots.yz*=mix(1.04,.96,mv)*(1.0-gmCliff*.85);
        slots.z*=(1.0+gmScree*3.0+gmAlpine*.6+gmRim*2.0+gmRidge*.6)*(1.0-gmSed*.5);slots.y*=(1.0-gmScree*.6)*(1.0-gmRidge*.6)*(1.0+gmSed*2.5);slots/=max(.001,dot(slots,vec4(1.0)));
        float fw[20];for(int i=12;i<20;i++)fw[i]=0.0;float lt=max(.001,dot(vSurfA,vec4(1.0)));for(int i=0;i<4;i++)fw[i]=slots.x*vSurfA[i]/lt;
        float cg=vSurfB.x+vSurfB.y;fw[4]=slots.z*(cg>.01?vSurfB.x/cg:.5)*(1.0+gmScree*2.0);fw[5]=slots.z*(cg>.01?vSurfB.y/cg:.5);
        float fg=vSurfB.z+vSurfB.w,salt=vSurfC.y;fw[6]=slots.y*(1.0-salt)*(fg>.01?vSurfB.z/fg:.5);fw[7]=slots.y*(1.0-salt)*(fg>.01?vSurfB.w/fg:.5);fw[8]=slots.y*salt;
        fw[9]=slots.w*(1.0-vSurfC.x);fw[10]=slots.w*vSurfC.x;
        // plant cover: patchy (clumps, gaps, trails), thinner on steep ground; it covers the loose ground first, bare rock last
        float nf4=1.0-smoothstep(.6,1.6,footprint),nf17=1.0-smoothstep(2.5,6.5,footprint);float vegP=smoothstep(.25,.75,mix(.5,psNoise(vMetricPosition/4.1),nf4)*.6+mix(.5,psNoise(vMetricPosition/17.0),nf17)*.4),veg=clamp(vSurfV.x*(vSurfV.y+vSurfV.w*.9+vSurfV.z*.6)*mix(.8,1.15,vegP)*(1.0-gmCliff*.95)*(1.0-gmScree*.45)*(1.0-gmAlpine*.85)*(1.0-gmRidge*.55)*(1.0-gmRim*.6)*(1.0+gmSed*.45),0.0,.95);
        fw[11]=veg;for(int i=0;i<11;i++)fw[i]*=1.0-veg*(i<4?.6:1.0);
        // live weather: fresh snow / frost where the surface is below freezing (more where it precipitates), wet ground under rain
        float wetLive=0.0;if(wxOn>.5){vec3 bd=normalize(vBodyDirection);vec2 wuv=vec2(atan(bd.z,bd.x)*0.15915494309+.5,asin(clamp(bd.y,-1.0,1.0))*0.31830988618+.5);
          float pr=textureLod(wxPhys,wuv,0.0).r,ts=gmTs;wetLive=smoothstep(.04,.8,pr)*(ts>wxTf?1.0:0.0);
          float fr=smoothstep(wxTf+.5,wxTf-4.0,ts)*(.3+.7*smoothstep(0.0,.12,pr))*(1.0-steepS*.7);if(fr>.01){for(int i=0;i<20;i++)if(i!=10)fw[i]*=1.0-fr*.85;fw[10]+=fr*.85;}}
        // ---- sub-materials (families 12-17), each taken from its parent family where its conditions hold, never from noise:
        // lichen/moss on rock (moss life, humid), litter under trees/shrubs, dry grass where the sward is sparse, mud where fines are wet in
        // hollows, cinders/ash on mafic (basaltic) ground, rounded cobbles in valley floors and channels
        {float wetS=max(vSurfC.z,wetLive),lifeC=vSurfV.x,mossF=vSurfV.w,woodF=vSurfV.z;
         float lich=clamp(lifeC*(mossF*1.4+.12)*(1.0-gmAlpine*.5)*(.6+.8*wetS),0.0,.7);for(int i=0;i<4;i++){float t=fw[i]*lich;fw[i]-=t;fw[12]+=t;}
         float lit=fw[11]*clamp(woodF*1.15,0.0,.85)*(1.0-gmCliff);fw[11]-=lit;fw[13]+=lit;
         float dry=fw[11]*clamp(1.0-lifeC*1.7,0.0,1.0)*(1.0-wetS*.8);fw[11]-=dry;fw[14]+=dry;
         float mud=clamp(wetS*1.3*(.35+.65*gmValley),0.0,.85);float m6=fw[6]*mud,m7=fw[7]*mud;fw[6]-=m6;fw[7]-=m7;fw[15]+=m6+m7;
         float maf=vSurfA.z/lt,ash=clamp((maf-.3)*1.8,0.0,.8)*(1.0-gmCliff);for(int i=5;i<8;i++){float t=fw[i]*ash*.7;fw[i]-=t;fw[16]+=t;}
         float riv=smoothstep(.45,.9,gmValley)*(1.0-gmScree)*(.55+.45*wetS);for(int i=5;i<8;i++){float t=fw[i]*riv*(i==5?.9:.5);fw[i]-=t;fw[17]+=t;}
         // bare soil: the thinner the plant cover the more gaps, patchy at three scales (3, 13, 47 m), more on knolls (thin, dry soil);
         // under a vegetated or humid climate the fine ground is soil, not cracked silt
         float pA=smoothstep(.3,.7,mix(.5,psNoise(vMetricPosition/3.1),nf4)*.35+mix(.5,psNoise(vMetricPosition/13.0),nf17)*.35+psNoise(vMetricPosition/47.0)*.3);
         float dv=fw[11]*clamp((1.0-lifeC)*(.35+.9*pA)+gmConvex*.3,0.0,.85);fw[11]-=dv;fw[18]+=dv;
         float dd=fw[14]*clamp(.3+.5*pA,0.0,.75);fw[14]-=dd;fw[18]+=dd;
         float soilF=clamp(lifeC*1.6+wetS*.4,0.0,.9);for(int i=6;i<8;i++){float t=fw[i]*soilF;fw[i]-=t;fw[18]+=t;}
         // stony soil between rock and soil: rock that is not a cliff, the lower talus, and thin soil on crests
         float rs=(1.0-gmCliff)*clamp(.3+gmConvex*.4+(pA-.5)*.4,0.0,.8);for(int i=0;i<4;i++){float t=fw[i]*rs;fw[i]-=t;fw[19]+=t;}
         float rs4=fw[4]*(1.0-gmScree)*.5;fw[4]-=rs4;fw[19]+=rs4;float cr=fw[18]*gmConvex*.4*(1.0-gmCliff);fw[18]-=cr;fw[19]+=cr;}
        // ---- surface processes (all biomes): every material lies where a process put it.
        // exposure strips the cover from edges, crests and steep ground (bedrock, bedded where the rock is sedimentary); gravity drops
        // talus below edges; fines accumulate in hollows and flat lows (sand where dry, silt/soil where damp); wind leaves a gravel lag on
        // dry flats; noise only roughens the boundaries (gmJ).
        {float wetS=max(vSurfC.z,wetLive),arid=clamp((1.0-vSurfV.x*2.0)*(1.0-wetS*1.5),0.0,1.0),flt=1.0-smoothstep(.03,.11,gmSlope);
         float E=clamp(gmCliff+gmConvex*smoothstep(.025,.11,gmSlope)*1.3+gmRim,0.0,1.0)*(1.0-gmSed*.6),
               Ft=clamp(gmScree*.9+gmConcave*smoothstep(.04,.13,gmSlope)*.8,0.0,1.0)*(1.0-gmCliff)*(1.0-E*.5),
               Acc=clamp(gmConcave*1.3*flt+gmSed*.5*flt,0.0,1.0)*(1.0-E),
               Df=arid*flt*(1.0-gmConcave)*clamp(.35+gmConvex*.9,0.0,1.0)*(1.0-E*.7);
         float tot=0.0;for(int i=0;i<20;i++)tot+=fw[i];
         {float mv=0.0;for(int i=4;i<20;i++){if(i==9||i==10||i==12)continue;float t=fw[i]*E*.75;fw[i]-=t;mv+=t;}for(int i=0;i<4;i++)fw[i]+=mv*vSurfA[i]/lt;}
         {float mv=0.0;for(int i=5;i<20;i++){if(i==9||i==10||i==11||i==12)continue;float t=fw[i]*Ft*.55;fw[i]-=t;mv+=t;}fw[4]+=mv;}
         {float mv=0.0;for(int i=0;i<20;i++){if(i==6||i==7||i==9||i==10||i==11||i==15||i==18)continue;float t=fw[i]*Acc*.7;fw[i]-=t;mv+=t;}fw[6]+=mv*arid;fw[7]+=mv*(1.0-arid)*.4;fw[18]+=mv*(1.0-arid)*.6;}
         {float mv=0.0;for(int i=6;i<8;i++){float t=fw[i]*Df*.7;fw[i]-=t;mv+=t;}{float t=fw[18]*Df*.5;fw[18]-=t;mv+=t;}fw[5]+=mv;}
         float tot2=0.0;for(int i=0;i<20;i++)tot2+=fw[i];float k=tot/max(1e-4,tot2);for(int i=0;i<20;i++)fw[i]*=k;}
        int id[4];float wt[4];for(int k=0;k<4;k++){id[k]=0;wt[k]=0.0;}
        for(int f=0;f<20;f++){float w=fw[f];if(w<=wt[3])continue;int k=3;while(k>0&&w>wt[k-1]){wt[k]=wt[k-1];id[k]=id[k-1];k--;}wt[k]=w;id[k]=f;}
        #define FAMCOL(f,c)           if(f<4){c=vSurfRock*forgeRockColor;if(f==2)c=mix(c,vec3(.065,.065,.07),.6);}           else if(f==4)c=vSurfRock*.95*forgeGravelColor;else if(f==5)c=mix(vSurfRock,vSurfLoose,.35)*forgeGravelColor;           else if(f==6)c=vSurfLoose*1.1*forgeFinesColor;else if(f==7)c=vSurfLoose*.93*forgeFinesColor;else if(f==8)c=vec3(.80,.78,.73);           else if(f==9)c=vec3(.58,.68,.74)*forgeIceColor;else if(f==10)c=vec3(.92,.94,.97)*forgeIceColor;           else if(f==11){float mossy=vSurfV.w/max(.01,vSurfV.y+vSurfV.z+vSurfV.w);c=mix(vegPigment*1.25,mix(vegPigment,vSurfLoose*.6,.45)*.85,mossy)*mix(1.0,.75,vSurfV.z);}           else if(f==12)c=mix(vSurfRock*forgeRockColor,mix(vec3(.40,.43,.30),vegPigment*1.6,.35),.42);           else if(f==13)c=mix(vec3(.15,.10,.06),vSurfLoose*.55,.3);           else if(f==14)c=mix(vec3(.47,.40,.24),vegPigment*1.4,.18);           else if(f==15)c=vSurfLoose*.5*forgeFinesColor;           else if(f==16)c=mix(vec3(.10,.09,.09),vSurfRock,.25);           else if(f==17)c=mix(vSurfRock,vec3(.52,.50,.47),.3)*forgeGravelColor; else if(f==18)c=mix(vSurfLoose*.75,vec3(.22,.15,.09),.45)*forgeFinesColor; else c=mix(mix(vSurfLoose*.75,vec3(.22,.15,.09),.45),vSurfRock*forgeRockColor,.45);
        #define FAMPOROUS(f) (((f)>=3&&(f)<=8)||(f)==11||(f)>=13?1.0:.35)
        // ---- far ground: the same material families and rules, as untextured mean colours, so near and far agree (no colour seam)
        {vec3 cf=vec3(0.0);float sw=0.0,wetF=max(vSurfC.z,wetLive);
          for(int f=0;f<20;f++){float w=fw[f];if(w<.002)continue;vec3 c;FAMCOL(f,c)
            float porous=FAMPOROUS(f);cf+=c*(1.0-wetF*.38*porous)*w;sw+=w;}
          cf/=max(.001,sw);{float mv2=psNoise(vMetricPosition/90.0)*.6+psNoise(vMetricPosition/340.0)*.4;cf*=mix(vec3(.82,.84,.86),vec3(1.15,1.1,1.02),mv2);}float farW=.85*(1.0-smoothstep(120.0,900.0,footprint))*shapeMaterialStrength;
          diffuseColor.rgb=mix(diffuseColor.rgb,max(cf,artifactVertexColor*.12),farW);}
        if(footprint<12.0){
        float detail=1.0-smoothstep(.10,1.65,footprint),materialFade=1.0-smoothstep(3.0,11.5,footprint);
        vec3 P=vFinePosition,dX=dFdx(vFinePosition),dY=dFdy(vFinePosition);
        // 3-D ground close to the camera: parallax occlusion on the dominant family (stones, gravel, cracks gain depth)
        int pf=id[0];float pomW=(1.0-smoothstep(.012,.035,footprint))*step(.12,wt[0])*((pf<=2||pf==4||pf==5||pf==7||pf==8||pf==12||pf==16||pf==17||pf==19)?1.0:0.0);float pomShadow=1.0;
        if(pomW>0.0){int f=id[0];float sc=surfScale[f],amp=surfAmp[f]*1.6*(1.0-.8*vMicro);vec3 V=normalize(-vRelativePosition);
          vec3 ax=tri.x>tri.y&&tri.x>tri.z?vec3(1.0,0.0,0.0):tri.y>tri.z?vec3(0.0,1.0,0.0):vec3(0.0,0.0,1.0);ax*=sign(dot(nG,ax));
          float vz=max(.2,dot(V,ax));pomW*=smoothstep(.18,.5,dot(V,ax));vec3 step3=-(V-ax*dot(V,ax))/vz*amp/10.0*(10.0/12.0)*(16.0/10.0),Q=P;float layer=1.0;vec2 g0=ax.x>.5||ax.x<-.5?dX.yz:ax.y>.5||ax.y<-.5?dX.xz:dX.xy,g1=ax.x>.5||ax.x<-.5?dY.yz:ax.y>.5||ax.y<-.5?dY.xz:dY.xy;
          mat2 pR;vec2 pOff;{vec2 uS=abs(ax.x)>.5?P.yz:abs(ax.y)>.5?P.xz:P.xy;hexCell(uS/sc,(f==1||f==6||f==14)?.35:3.1416,pR,pOff);}float prevH=1.0,prevL=1.0;vec3 prevQ=Q;for(int i=0;i<10;i++){vec2 uv=abs(ax.x)>.5?Q.yz:abs(ax.y)>.5?Q.xz:Q.xy;float hh=textureGrad(surfTex,vec3(pR*(uv/sc)+pOff,float(f)),pR*(g0/sc),pR*(g1/sc)).g;if(hh>=layer){float a0=prevL-prevH,a1=hh-layer,t=a0/max(1e-4,a0+a1);Q=mix(prevQ,Q,clamp(t,0.0,1.0));break;}prevH=hh;prevL=layer;prevQ=Q;Q+=step3*(10.0/16.0)*(12.0/10.0);layer-=1.0/10.0;}
          // self-shadowing inside the height field: march from the hit point toward the sun
          #if NUM_DIR_LIGHTS > 0
          {vec3 Lw=normalize((vec4(directionalLights[0].direction,0.0)*viewMatrix).xyz);float lz=dot(Lw,ax);if(lz>.05){vec2 uv0=abs(ax.x)>.5?Q.yz:abs(ax.y)>.5?Q.xz:Q.xy;float h0=textureGrad(surfTex,vec3(pR*(uv0/sc)+pOff,float(f)),pR*(g0/sc),pR*(g1/sc)).g;vec3 Ls=(Lw-ax*lz)/lz*amp/3.0;float occ=0.0;
            for(int i=1;i<4;i++){vec3 Qs=Q+Ls*float(i);vec2 us=abs(ax.x)>.5?Qs.yz:abs(ax.y)>.5?Qs.xz:Qs.xy;float hs2=textureGrad(surfTex,vec3(pR*(us/sc)+pOff,float(f)),pR*(g0/sc),pR*(g1/sc)).g;occ=max(occ,(hs2-(h0+float(i)/3.0*1.0))*6.0);}
            pomShadow=1.0-.5*clamp(occ,0.0,1.0)*pomW;}}
          #endif
          P=mix(P,Q,pomW);}
        vec4 tx[4];float hs[4];float hmax=-9.0;
        for(int k=0;k<4;k++){tx[k]=vec4(.5,.5,.85,1.0);hs[k]=-9.0;if(wt[k]<.06)continue;int f=id[k];float sc=1.0/surfScale[f],L=float(f);vec4 a=vec4(0.0),b=vec4(0.0);vec3 p=P*sc,q=P*sc*.25,ex=dX*sc,ey=dY*sc;
          // stochastic tiling: a second copy, rotated 90 deg in its plane and shifted, blended by a 5 m noise -> no visible repeat
          float rl=(f==1||f==6||f==14)?.35:3.1416;
          if(tri.x>.01){a+=(k<1?hexTex(p.yz,L,ex.yz,ey.yz,rl):hexTex1(p.yz,L,ex.yz,ey.yz,rl))*tri.x;if(k<2)b+=textureGrad(surfTex,vec3(mat2(.7986,-.6018,.6018,.7986)*q.yz+vec2(.31,.77),L),mat2(.7986,-.6018,.6018,.7986)*ex.yz*.25,mat2(.7986,-.6018,.6018,.7986)*ey.yz*.25)*tri.x;}
          if(tri.y>.01){a+=(k<1?hexTex(p.xz,L,ex.xz,ey.xz,rl):hexTex1(p.xz,L,ex.xz,ey.xz,rl))*tri.y;if(k<2)b+=textureGrad(surfTex,vec3(mat2(.7986,-.6018,.6018,.7986)*q.xz+vec2(.31,.77),L),mat2(.7986,-.6018,.6018,.7986)*ex.xz*.25,mat2(.7986,-.6018,.6018,.7986)*ey.xz*.25)*tri.y;}
          if(tri.z>.01){a+=(k<1?hexTex(p.xy,L,ex.xy,ey.xy,rl):hexTex1(p.xy,L,ex.xy,ey.xy,rl))*tri.z;if(k<2)b+=textureGrad(surfTex,vec3(mat2(.7986,-.6018,.6018,.7986)*q.xy+vec2(.31,.77),L),mat2(.7986,-.6018,.6018,.7986)*ex.xy*.25,mat2(.7986,-.6018,.6018,.7986)*ey.xy*.25)*tri.z;}
          if(k>=2)b=a;float mW=(k==0?1.0:0.0)*(1.0-smoothstep(.004,.02,footprint))*((f==4||f==5||f==16||f==17)?.3:f==19?.6:1.0);if(mW>0.0){vec3 pm=P*sc*4.0+vec3(.29,.53,.11);vec4 m4=tri.x>tri.y&&tri.x>tri.z?textureGrad(surfTex,vec3(pm.yz,L),ex.yz*4.0,ey.yz*4.0):tri.y>tri.z?textureGrad(surfTex,vec3(pm.xz,L),ex.xz*4.0,ey.xz*4.0):textureGrad(surfTex,vec3(pm.xy,L),ex.xy*4.0,ey.xy*4.0);
            a.r+=(m4.r-.5)*.4*mW;a.g+=(m4.g-.5)*.22*mW;a.a=mix(a.a,a.a*m4.a,.4*mW);}
          tx[k]=vec4(.5+(a.r-.5)*.85+(b.r-.5)*.55,a.g*.72+b.g*.28,a.b,a.a);hs[k]=tx[k].g*.42+wt[k];hmax=max(hmax,hs[k]);}
        // per-pixel relief slope of the nearest ground (dominant material, dominant plane) from texture differences: screen derivatives are
        // constant over 2x2 pixel blocks and turned magnified grain into a pixel mosaic
        vec3 gWn=vec3(0.0);float aw=(1.0-smoothstep(.03,.09,footprint))*step(.06,wt[0]);
        if(aw>0.0){int f=id[0];float sc=1.0/surfScale[f],L=float(f),rl=(f==1||f==6||f==14)?.35:3.1416;vec3 p=P*sc,ex=dX*sc,ey=dY*sc,A1,A2;vec2 st,gx,gy,pm;
          if(tri.x>tri.y&&tri.x>tri.z){st=p.yz;gx=ex.yz;gy=ey.yz;A1=vec3(0.0,1.0,0.0);A2=vec3(0.0,0.0,1.0);}else if(tri.y>tri.z){st=p.xz;gx=ex.xz;gy=ey.xz;A1=vec3(1.0,0.0,0.0);A2=vec3(0.0,0.0,1.0);}else{st=p.xy;gx=ex.xy;gy=ey.xy;A1=vec3(1.0,0.0,0.0);A2=vec3(0.0,1.0,0.0);}
          float e=max(1.0/1024.0,min(length(gx),length(gy)));vec3 hg=hexH(st,L,gx,gy,rl,e);vec2 gS=hg.yz*.72;
          float mW=(1.0-smoothstep(.004,.02,footprint))*((f==4||f==5||f==16||f==17)?.3:f==19?.6:1.0);
          if(mW>0.0){vec2 pq=(tri.x>tri.y&&tri.x>tri.z?(P*sc*4.0+vec3(.29,.53,.11)).yz:tri.y>tri.z?(P*sc*4.0+vec3(.29,.53,.11)).xz:(P*sc*4.0+vec3(.29,.53,.11)).xy);float e4=max(1.0/1024.0,4.0*min(length(gx),length(gy)));
            float m0=textureGrad(surfTex,vec3(pq,L),gx*4.0,gy*4.0).g,m1=textureGrad(surfTex,vec3(pq+vec2(e4,0.0),L),gx*4.0,gy*4.0).g,m2=textureGrad(surfTex,vec3(pq+vec2(0.0,e4),L),gx*4.0,gy*4.0).g;
            gS+=vec2(m1-m0,m2-m0)/e4*4.0*.22*.72*mW;}
          gWn=(A1*gS.x+A2*gS.y)*sc*surfAmp[f];}
        float bw[4];float bs=0.0;for(int k=0;k<4;k++){bw[k]=wt[k]<.01?0.0:max(0.0,hs[k]-hmax+.2);bs+=bw[k];}
        // layered rock: strata bands follow the elevation (horizontal bedding), visible where the slope exposes them
        float bph=vTerrainElevation*.55+dot(vFinePosition,vec3(.013,.007,.011)),bandFw=1.0-smoothstep(.7,3.0,fwidth(bph));
        float band=(sin(bph)*.5+sin(bph*.37+1.7)*.32+sin(bph*2.3+.4)*.18)*bandFw,bandId=floor(bph*.37/6.2831853+.5),bandTone=psHashF(bandId)-.5;
        vec3 col=vec3(0.0);float mh=0.0,rough=0.0,cav=0.0,wet=max(vSurfC.z,wetLive);
        for(int k=0;k<4;k++){if(bw[k]<=0.0)continue;float w=bw[k]/max(.001,bs);int f=id[k];vec3 c;
          FAMCOL(f,c)if(f==1)c*=1.0+(band*.2+bandTone*.35)*smoothstep(.05,.3,vTerrainSlope);
          float albedo=mix(1.0,tx[k].r*2.0,detail*forgeHabitatDetail);float porous=FAMPOROUS(f);c*=albedo*mix(1.0,tx[k].a,.55*detail)*(1.0-wet*.38*porous);
          col+=c*w;mh+=(tx[k].g-.5)*surfAmp[f]*w*(k==0?1.0-aw:1.0);rough+=tx[k].b*mix(1.0,.55,wet*porous)*w;cav+=tx[k].a*w;}
        float mc=mix(.5,psNoise(vMetricPosition/6.7),1.0-smoothstep(1.0,2.5,footprint))*.55+psNoise(vMetricPosition/23.0)*.45;col*=mix(vec3(.86,.88,.9),vec3(1.12,1.08,1.03),mc);{float mv2=psNoise(vMetricPosition/90.0)*.6+psNoise(vMetricPosition/340.0)*.4;col*=mix(vec3(.82,.84,.86),vec3(1.15,1.1,1.02),mv2);}
        col*=pomShadow;
        vec3 regional=diffuseColor.rgb;col=max(col,artifactVertexColor*.12);
        diffuseColor.rgb=mix(regional,col,materialFade*shapeMaterialStrength);
        reliefGradient+=(vec2(dFdx(mh),dFdy(mh))+vec2(dot(gWn,dX),dot(gWn,dY))*aw*bw[0]/max(.001,bs))*detail;
        surfaceRoughness=mix(1.0,rough,materialFade);
      }
        }
      // Camera fades must never become a fictitious slope.
    `,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
      if(terrainTextureStrength>0.0){normal=normalize(psReliefNormal(-vViewPosition,normal,reliefGradient)-mat3(viewMatrix)*surfaceGradient);if(orbitNormalWeight>0.0)normal=normalize(mix(normal,mat3(viewMatrix)*orbitNormal,orbitNormalWeight));}
           if(artifactTextureOnly>0.5){diffuseColor.rgb=mix(vec3(.54,.40,.31),diffuseColor.rgb,.88);}       if(artifactVertexOnly>0.5||artifactVertexRgb>0.5)diffuseColor.rgb=artifactVertexColor;
     `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
      // Rough ice is less matte than particulate ground; diagnostic colours stay unchanged.
      roughnessFactor*=surfaceRoughness;
    `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vHeat;',
      );
  };
  const seaMaterial = new T.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.52,
    metalness: 0,
    flatShading: false,
    side: T.FrontSide,
  });
  seaMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.seaMap = { value: emptyAppearance };
    shader.uniforms.seaReady = { value: 0 };
    shader.uniforms.seaRadius = { value: planet.profile.radiusM };
    shader.uniforms.forgeWaterColor = { value: new T.Vector3(1, 1, 1) };
    waterColorUniform = shader.uniforms.forgeWaterColor;
    syncForgeWaterColor();
    seaMapUniforms = {
      map: shader.uniforms.seaMap,
      ready: shader.uniforms.seaReady,
      radius: shader.uniforms.seaRadius,
    };
    updateAppearanceMap();
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      attribute vec3 radialDirection;varying vec3 vSeaDirection;varying vec3 vSeaPosition;
    `,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      vSeaDirection=radialDirection;vSeaPosition=(modelMatrix*vec4(position,1.0)).xyz;
    `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
      varying vec3 vSeaDirection;varying vec3 vSeaPosition;uniform sampler2D seaMap;uniform float seaReady,seaRadius;uniform vec3 forgeWaterColor;
    `,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      diffuseColor.rgb*=forgeWaterColor;
      float farSea=smoothstep(4.0,32.0,max(length(dFdx(vSeaPosition)),length(dFdy(vSeaPosition))))*seaReady;
      vec3 d=normalize(vSeaDirection);vec2 uv=vec2(atan(d.z,d.x)*0.15915494309+.5,asin(clamp(d.y,-1.0,1.0))*0.31830988618+.5);
      vec2 ux=dFdx(uv),uy=dFdy(uv);ux.x-=floor(ux.x+.5);uy.x-=floor(uy.x+.5);
      diffuseColor.rgb=mix(diffuseColor.rgb,texture2DGradEXT(seaMap,uv,ux,uy).rgb,farSea);
    `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,1.0,farSea);
    `,
      );
  };
  // Keep the low-poly facets readable at ground level. Directional light carries
  // most of the form; the hemisphere light only prevents unlit terrain from
  // collapsing into black.
  const ambient = new T.HemisphereLight(0xb5d3e8, 0x40352b, 0.38),
    sun = new T.DirectionalLight(0xffffff, 2.7);
  scene.add(ambient, sun, sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -250;
  sun.shadow.camera.right = sun.shadow.camera.top = 250;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 2500;
  sun.shadow.normalBias = 0.1;
  sun.shadow.bias = -0.00008;
  const frustum = new T.Frustum(),
    matrix = new T.Matrix4(),
    tmpSphere = new T.Sphere(),
    tmpVec = new T.Vector3();
  const rootGroup = new T.Group();
  scene.add(rootGroup);
  const landscapeScatter = PlanetSimLandscape.createScatter(T, scene, landscapeTextures[0]);
  const nearLife = createNearLife(T, scene);
  const groundSys = createGroundSystem();
  window.__ground = groundSys;
  window.ForgeMicroTessellation = false;
  window.__nearLife = nearLife;
  window.__lg = (d) => landscapeGround(d);
  let nearWind = 0.3,
    nearWindT = 0;
  let landscapeShadowKey = '';
  function landscapeGround(d) {
    const n = covering(d),
      uv = C.faceUv(d, n.address.face),
      b = C.tileBounds(n.address),
      g = n.detailMesh?.geometry || n.mesh.geometry,
      grid = g.userData.gridN || N;
    const x = C.clamp(((uv.u - b.u) / b.size) * grid, 0, grid),
      y = C.clamp(((uv.v - b.v) / b.size) * grid, 0, grid),
      ix = Math.min(grid - 1, Math.floor(x)),
      iy = Math.min(grid - 1, Math.floor(y)),
      fx = x - ix,
      fy = y - iy;
    const vs = g.userData.renderWorld,
      i = iy * (grid + 1) + ix,
      a = vs[i],
      r = vs[i + 1],
      v = vs[i + grid + 1],
      t = vs[i + grid + 2];
    const point =
      fx + fy <= 1
        ? a.map((z, k) => z + (r[k] - z) * fx + (v[k] - z) * fy)
        : t.map((z, k) => z + (v[k] - z) * (1 - fx) + (r[k] - z) * (1 - fy));
    const normal = interpolateNormal(n, d);
    return { point, slope: 1 - Math.abs(C.dot(normal, d)), spacing: n.spacing * (N / grid) };
  }
  const gasView = GasPlanetSim1View.createView();
  const planetAtmo = PlanetAtmoSim.createView(T, renderer);
  // ---- planetary magnetic field: model derived from the planet profile (rocky and gas planets), shared by inspector and API ----

  // ===== StarSim: star class of the builder (stars use the gas-class plumbing: camera, zoom, time; the renderer and the data are separate) =====
  const starReply = (type, data) => {
    try {
      parent.postMessage({ source: 'ForgePlanetSim', type, data }, '*');
    } catch (x) {}
  };
  starState = null;
  function starHR(prof) {
    const SP = StarPhysics,
      zams = [],
      track = [];
    for (let i = 0; i <= 70; i++) {
      const M = Math.exp(Math.log(0.08) + ((Math.log(100) - Math.log(0.08)) * i) / 70),
        z = SP.zams(M);
      zams.push([5772 * Math.pow(z.L / (z.R * z.R), 0.25), z.L, M]);
    }
    const tau = prof.lifetimeGyr;
    for (let i = 0; i <= 40; i++) {
      const age = Math.max(0.001, (tau * 1.05 * i) / 40),
        s = SP.derive({ massSun: prof.massSun, ageGyr: age, feh: prof.metallicityFeH, seed: prof.seed });
      track.push([s.teffK, s.luminositySun, age]);
    }
    return { zams, track, star: [prof.teffK, prof.luminositySun] };
  }
  function starMagModel() {
    const s = starState.profile,
      key = s.seed + '|' + s.massSun + '|' + s.ageGyr;
    if (starState.mag && starState.magKey === key) return starState.mag;
    const R = s.radiusM,
      Bpole = Math.max(s.activity.dipoleFieldT, 1e-9),
      Beq = Bpole / 2,
      tilt = ((2 + 10 * StarPhysics.hash(s.seed, 50)) * Math.PI) / 180;
    const m = {
      isStar: true,
      seed: s.seed,
      radiusM: R,
      class: 'fluid',
      regime: 'dipolar',
      why: 'active',
      dynamoActive: true,
      rossby: s.activity.rossby || 0,
      dipoleFraction: 1,
      raQ: 0,
      dipole: {
        equatorialSurfaceT: Beq,
        momentAm2: (Beq * 4 * Math.PI * R * R * R) / (4e-7 * Math.PI),
        tiltRad: tilt,
        tiltDeg: (tilt * 180) / Math.PI,
        offsetR: 0.02,
        offsetAzimuthRad: 1,
        polarity: 1,
        quadrupoleRatio: s.activity.hasConvectiveEnvelope ? 0.25 : 0.02,
      },
      crust: null,
      magnetosphere: { standoffR: 0, solarWindPa: 0 },
      interior: null,
    };
    starState.mag = m;
    starState.magKey = key;
    return m;
  }
  function enterStar(prof, keepView) {
    const entering = !starMode;
    if (entering && !window.__starSavedHud)
      window.__starSavedHud = [$('altitudeTitle').textContent, $('heightLabel').textContent];
    starState = {
      profile: prof,
      opts: (starState && starState.opts) || { eclipse: false, exposure: 0.8, boost: 1, filter: 'visible' },
    };
    if ($('bodyClass').value !== 'gas') {
      window.__starEntering = true;
      try {
        $('bodyClass').value = 'gas';
        switchBodyClass();
      } finally {
        window.__starEntering = false;
      }
    }
    starMode = true;
    starView = starView || StarSimView.createView(T, renderer);
    if (!keepView || entering) {
      lat = 0.1;
      lon = 0.4;
      altitude = targetAltitude = prof.radiusM * 3;
      tilt = heading = 0;
      $('tilt').value = 0;
    }
    if (prof.companion) {
      if (!window.__starHadC)
        altitude = targetAltitude = Math.max(prof.radiusM * 3, prof.companion.separationAU * 1.496e11 * 2.8);
    }
    window.__starHadC = !!prof.companion;
    $('planetName').textContent = 'Stern ' + prof.spectralType + ' · ' + prof.seed;
    $('planetInfo').textContent =
      'M ' +
      prof.massSun.toFixed(2) +
      ' M☉ · R ' +
      prof.radiusSun.toFixed(2) +
      ' R☉ · ' +
      Math.round(prof.teffK) +
      ' K';
    $('altitudeTitle').textContent = 'HÖHE ÜBER PHOTOSPHÄRE';
    $('heightLabel').textContent = 'Höhe über der Photosphäre';
  }
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    if (m.type === 'planetBuilder:starState:get') {
      const ready = !!(starMode && starState && starView && starView.isCurrent(starState.profile));
      starReply('planetBuilder:starState', {
        requestId: m.requestId,
        ready,
        profile: ready
          ? {
              version: starState.profile.version,
              seed: starState.profile.seed,
              massSun: starState.profile.massSun,
              ageGyr: starState.profile.ageGyr,
              metallicityFeH: starState.profile.metallicityFeH,
            }
          : null,
        state: ready ? starView.snapshot() : null,
      });
      return;
    }
    if (m.type === 'planetBuilder:starCatalog:get') {
      starReply('planetBuilder:starCatalog', {
        templates: StarPhysics.TEMPLATES,
        version: StarPhysics.version,
      });
      return;
    }
    if (m.type === 'planetBuilder:starOpt') {
      const v = m.value || {};
      if (starState) {
        if ('eclipse' in v) starState.opts.eclipse = !!v.eclipse;
        if ('exposure' in v) starState.opts.exposure = +v.exposure || 0.8;
        if ('filter' in v) starState.opts.filter = String(v.filter || 'visible');
        if ('plasma' in v) starState.opts.plasma = Math.max(0, Math.min(2, +v.plasma || 0));
        if ('boost' in v) starState.opts.boost = Math.max(0, +v.boost || 1);
        if (v.flare && starView) starView.triggerFlare();
      }
      return;
    }
    if (m.type !== 'planetBuilder:star') return;
    try {
      const v = m.value || {};
      let P;
      if (v.mode === 'template' && StarPhysics.TEMPLATES[v.template]) {
        const t = StarPhysics.TEMPLATES[v.template];
        P = { massSun: t.massSun, ageGyr: t.ageGyr, feh: t.feh, seed: (Number(v.seed) || 240923) >>> 0 };
      } else if (v.mode === 'random')
        P = StarPhysics.randomStar(((Number(v.seed) || 1) & 0x7fffffff) >>> 0 || 1, v.cls || '');
      else
        P = {
          massSun: +v.massSun || 1,
          ageGyr: v.ageGyr == null || !Number.isFinite(+v.ageGyr) ? 4.57 : +v.ageGyr,
          feh: +v.feh || 0,
          seed: (Number(v.seed) || 240923) >>> 0,
        };
      const prof = StarPhysics.derive({ ...P, companion: v.companion || null });
      enterStar(prof, !!v.keepView);
      starReply('planetBuilder:starWritten', {
        ok: true,
        requestId: m.requestId,
        input: { massSun: P.massSun, ageGyr: P.ageGyr, feh: P.feh, seed: P.seed },
        profile: JSON.parse(JSON.stringify(prof)),
        hr: starHR(prof),
      });
    } catch (err) {
      starReply('planetBuilder:starWritten', {
        ok: false,
        requestId: m.requestId,
        error: String((err && err.message) || err),
      });
    }
  });
  const magGasAdapter = (gp) => ({
    seed: gp.seed,
    kind: gp.kind || 'gasGiant',
    radiusM: gp.radiusM,
    massKg: gp.massKg,
    rotationHours: gp.rotationHours,
    coreRadiusFraction: gp.coreRadiusFraction,
    temperature1BarK: gp.temperature1BarK,
    bodyAgeMa: gp.bodyAgeMa,
    orbitAU: gp.orbitAU,
  });
  let magKey = '',
    magModelCur = null;
  const magCurrent = () => {
    if (starMode && starState) return starMagModel();
    const gas = isGas(),
      p = gas ? gasPlanet.profile : planet.profile,
      key =
        (gas ? 'g' : 'r') +
        '|' +
        p.seed +
        '|' +
        p.radiusM +
        '|' +
        (p.massKg || '') +
        '|' +
        (p.rotationPeriodS || p.rotationHours || '');
    if (key !== magKey || !magModelCur) {
      magKey = key;
      magModelCur = PlanetMagnetism.derive(gas ? magGasAdapter(p) : planetAtmo.magAdapter(p));
    }
    return magModelCur;
  };
  const magSummary = () => {
    const m = magCurrent(),
      f = PlanetMagnetism.facts(m),
      gas = isGas(),
      gp = gas ? gasPlanet.profile : planet.profile,
      inputs = gas ? magGasAdapter(gp) : planetAtmo.magAdapter(gp);
    return {
      star: !!(starMode && starState),
      inputs,
      class: m.class,
      regime: m.regime,
      why: m.why,
      facts: f,
      radiusM: m.radiusM,
      dipole: { ...m.dipole },
      crust: m.crust ? { ...m.crust } : null,
      magnetosphere: { ...m.magnetosphere },
      interior: m.interior ? { ...m.interior } : null,
      rossby: m.rossby,
      raQ: m.raQ,
      stratifiedLayer: !!m.stratifiedLayer,
    };
  };
  const magMeasure = (q) => {
    const m = magCurrent(),
      f = PlanetMagnetism.fieldAt(
        m,
        q.latitudeRad || 0,
        q.longitudeRad || 0,
        q.altitudeM || 0,
        q.timeKyr || 0,
      );
    return {
      northT: f.north,
      eastT: f.east,
      downT: f.down,
      totalT: f.total,
      horizontalT: f.horizontal,
      inclinationRad: f.inclination,
      declinationRad: f.declination,
      source: 'PlanetMagnetism v' + PlanetMagnetism.version + ' (' + m.regime + ')',
    };
  };
  window.__magEpochKyr = 0;
  let magLinesKey = '',
    magLinesData = null;
  // field lines are drawn on a 2-D canvas above the viewer from lines traced through the full model; planet frame z = axis -> viewer world y = up
  const magOv = document.createElement('canvas');
  magOv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:6';
  (renderer.domElement.parentElement || document.body).appendChild(magOv);
  const mctx = magOv.getContext('2d');
  // ===== 3-D overlay on the GPU: field lines, magnetosphere, belts as instanced screen-space quads in their own WebGL2 canvas (no CPU path building) =====
  // World geometry is stored in units of the planet radius and never changes with the camera; only a few uniforms change per frame, so nothing can drift or lag.
  magOv.style.display = 'none';
  let magLinesBmax = 1,
    magOn3d = { lines: false, sphere: false, belts: false };
  const MAGCOL = [
    [1, 0.957, 0.722],
    [1, 0.831, 0.361],
    [1, 0.663, 0.251],
    [1, 0.478, 0.271],
    [0.941, 0.314, 0.541],
    [0.69, 0.29, 0.816],
    [0.416, 0.361, 0.941],
    [0.227, 0.482, 0.835],
  ];
  const magGLc = document.createElement('canvas');
  magGLc.style.cssText =
    'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:6;display:none';
  (renderer.domElement.parentElement || document.body).appendChild(magGLc);
  let mgl = null,
    mgProg = null;
  function magGLinit() {
    if (mgl) return mgl;
    mgl = magGLc.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true });
    if (!mgl) return null;
    const g = mgl;
    const sh = (t, src) => {
        const o = g.createShader(t);
        g.shaderSource(o, src);
        g.compileShader(o);
        if (!g.getShaderParameter(o, g.COMPILE_STATUS)) window.__magErr = 'shader: ' + g.getShaderInfoLog(o);
        return o;
      },
      pr = (vs, fs) => {
        const p = g.createProgram();
        g.attachShader(p, sh(g.VERTEX_SHADER, vs));
        g.attachShader(p, sh(g.FRAGMENT_SHADER, fs));
        g.linkProgram(p);
        return p;
      };
    const COMMON = `#version 300 es
precision highp float;uniform vec3 uC,uX,uY,uF;uniform vec2 uSc,uRes;uniform float uCC;
vec2 proj(vec3 p,out float fw,out float hid){vec3 rel=p-uC;fw=dot(rel,uF);vec2 n=vec2(uSc.x*dot(rel,uX),uSc.y*dot(rel,uY))/max(fw,1e-4);
 float a=dot(rel,rel),b=2.0*dot(uC,rel),d=b*b-4.0*a*uCC;hid=0.0;if(d>0.0){float t1=(-b-sqrt(d))/(2.0*a);if(t1>0.0&&t1<0.9995)hid=1.0;}return n;}
`;
    const segVS =
      COMMON +
      `in vec3 aA,aB,aCol;in vec2 aS;in float aDash;in vec2 aCorner;uniform float uW;out vec3 vCol;out float vHide,vS,vDash;
void main(){float fa,fb,ha,hb;vec2 a=proj(aA,fa,ha),b=proj(aB,fb,hb);vec2 hres=uRes*.5;vec2 d=(b-a)*hres;float L=length(d);vec2 dir=L>1e-4?d/L:vec2(1.0,0.0);vec2 nrm=vec2(-dir.y,dir.x);
 vec2 base=mix(a,b,aCorner.x);vec2 off=(nrm*aCorner.y+dir*(aCorner.x*2.0-1.0)*.5)*uW*.5/hres;bool bad=fa<=1e-3||fb<=1e-3;
 gl_Position=bad?vec4(3.0,3.0,3.0,1.0):vec4(base+off,0.0,1.0);vCol=aCol;vHide=mix(ha,hb,aCorner.x);vS=mix(aS.x,aS.y,aCorner.x);vDash=aDash;}`;
    const segFS = `#version 300 es
precision highp float;in vec3 vCol;in float vHide,vS,vDash;uniform vec4 uCol;uniform float uUseCol;out vec4 o;
void main(){if(vHide>.5)discard;if(vDash>.5&&fract(vS/0.45)>.55)discard;vec4 c=uUseCol>.5?vec4(vCol,uCol.a):uCol;o=vec4(c.rgb*c.a,c.a);}`;
    const arrVS =
      COMMON +
      `in vec3 aP,aD,aCol;in vec2 aCorner;uniform float uArr;out vec3 vCol;out float vHide;
void main(){float f1,h1,f2,h2;vec2 c=proj(aP,f1,h1),c2=proj(aP+aD*0.03,f2,h2);vec2 hres=uRes*.5;vec2 sd=(c2-c)*hres;float l=length(sd);vec2 dir=l>1e-5?sd/l:vec2(1.0,0.0);vec2 nrm=vec2(-dir.y,dir.x);
 vec2 off=(dir*aCorner.x+nrm*aCorner.y)*uArr/hres;gl_Position=f1<=1e-3?vec4(3.0,3.0,3.0,1.0):vec4(c+off,0.0,1.0);vCol=aCol;vHide=h1;}`;
    const arrFS = `#version 300 es
precision highp float;in vec3 vCol;in float vHide;uniform vec4 uCol;uniform float uUseCol;out vec4 o;void main(){if(vHide>.5)discard;vec4 c=uUseCol>.5?vec4(vCol,uCol.a):uCol;o=vec4(c.rgb*c.a,c.a);}`;
    const ptVS =
      COMMON +
      `in vec3 aP;uniform float uPt;out float vHide;void main(){float f,h;vec2 c=proj(aP,f,h);gl_Position=f<=1e-3?vec4(3.0,3.0,3.0,1.0):vec4(c,0.0,1.0);gl_PointSize=uPt;vHide=h;}`;
    const ptFS = `#version 300 es
precision highp float;in float vHide;out vec4 o;void main(){if(vHide>.5)discard;vec2 q=gl_PointCoord*2.0-1.0;float r=length(q);if(r>1.0)discard;vec3 c=r>.62?vec3(0.0):vec3(1.0);float a=r>.62?.75:1.0;o=vec4(c*a,a);}`;
    mgProg = { seg: pr(segVS, segFS), arr: pr(arrVS, arrFS), pt: pr(ptVS, ptFS) };
    const mkBuf = (data) => {
      const b = g.createBuffer();
      g.bindBuffer(g.ARRAY_BUFFER, b);
      g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW);
      return b;
    };
    mgl._corner = mkBuf(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]));
    mgl._tri = mkBuf(new Float32Array([1, 0, -0.7, 0.7, -0.7, -0.7]));
    mgl._mk = mkBuf;
    return mgl;
  }
  // geometry sets: {n, vao-buffers}; type seg: stride 12 floats (A3,B3,Col3,S2,Dash1)
  const magSets = { lines: null, arrows: null, feet: null, extra: null };
  function magSetSeg(name, data) {
    const g = mgl;
    if (magSets[name] && magSets[name].buf) g.deleteBuffer(magSets[name].buf);
    magSets[name] = data && data.length ? { buf: g._mk(data), n: data.length / 12 } : null;
  }
  function magSetArr(name, data) {
    const g = mgl;
    if (magSets[name] && magSets[name].buf) g.deleteBuffer(magSets[name].buf);
    magSets[name] = data && data.length ? { buf: g._mk(data), n: data.length / 9 } : null;
  }
  function magSetPt(name, data) {
    const g = mgl;
    if (magSets[name] && magSets[name].buf) g.deleteBuffer(magSets[name].buf);
    magSets[name] = data && data.length ? { buf: g._mk(data), n: data.length / 3 } : null;
  }
  function colAt(t) {
    t = Math.min(0.9999, Math.max(0, t)) * 7;
    const i = Math.floor(t),
      f = t - i,
      a = MAGCOL[i],
      b = MAGCOL[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  function hex3(h) {
    return [
      parseInt(h.slice(1, 3), 16) / 255,
      parseInt(h.slice(3, 5), 16) / 255,
      parseInt(h.slice(5, 7), 16) / 255,
    ];
  }
  function magBuildLines() {
    const m = magCurrent(),
      key =
        m.seed +
        '|' +
        m.radiusM +
        '|' +
        window.__magEpochKyr +
        '|' +
        m.dipole.momentAm2 +
        '|' +
        (isGas() ? 1 : 0);
    if (key === magLinesKey) return;
    magLinesKey = key;
    const R = m.radiusM;
    const lines = PlanetMagnetism.fieldLines(m, window.__magEpochKyr);
    let bmax = 0;
    for (const p of lines) for (let i = 0; i < p.b.length; i++) if (p.b[i] > bmax) bmax = p.b[i];
    const lg = Math.log10(Math.max(1e-30, bmax));
    let nseg = 0,
      narr = 0;
    for (const p of lines) {
      const N = p.length / 3;
      nseg += N - 1;
      narr += Math.floor((N - 2) / 32) + 1;
    }
    const seg = new Float32Array(nseg * 12),
      arr = new Float32Array(narr * 9),
      feet = new Float32Array(lines.length * 3);
    let o = 0,
      oa = 0,
      of = 0;
    for (const p of lines) {
      const N = p.length / 3;
      let s = 0;
      for (let i = 0; i < N - 1; i++) {
        const ax = p[i * 3] / R,
          ay = p[i * 3 + 2] / R,
          az = p[i * 3 + 1] / R,
          bx = p[i * 3 + 3] / R,
          by = p[i * 3 + 5] / R,
          bz = p[i * 3 + 4] / R,
          len = Math.hypot(bx - ax, by - ay, bz - az),
          bm = 0.5 * (p.b[i] + p.b[i + 1]),
          c = colAt((lg - Math.log10(Math.max(1e-30, bm))) / 2.5);
        seg[o++] = ax;
        seg[o++] = ay;
        seg[o++] = az;
        seg[o++] = bx;
        seg[o++] = by;
        seg[o++] = bz;
        seg[o++] = c[0];
        seg[o++] = c[1];
        seg[o++] = c[2];
        seg[o++] = s;
        seg[o++] = s + len;
        seg[o++] = 0;
        s += len;
        if (i % 32 === 16) {
          const dl = Math.hypot(bx - ax, by - ay, bz - az) || 1,
            sg = p.sign;
          arr[oa++] = ax;
          arr[oa++] = ay;
          arr[oa++] = az;
          arr[oa++] = ((bx - ax) / dl) * sg;
          arr[oa++] = ((by - ay) / dl) * sg;
          arr[oa++] = ((bz - az) / dl) * sg;
          arr[oa++] = c[0];
          arr[oa++] = c[1];
          arr[oa++] = c[2];
        }
      }
      feet[of++] = p[0] / R;
      feet[of++] = p[2] / R;
      feet[of++] = p[1] / R;
    }
    magSetSeg('lines', seg);
    magSetArr('arrows', arr.subarray(0, oa));
    magSetPt('feet', feet);
  }
  function magSunDir() {
    const l = Math.hypot(Math.cos(sunAngle), 0.32, Math.sin(sunAngle));
    return [Math.cos(sunAngle) / l, 0.32 / l, Math.sin(sunAngle) / l];
  }
  // magnetosphere geometry (Shue et al. 1997: r = r0 (2/(1+cos t))^alpha), sun on the +axis; belts = dipole L shells r = L R cos^2(lat)
  function magExtraCurves(m, st) {
    const out = [],
      R = 1,
      f = PlanetMagnetism.facts(m);
    if (magOn3d.sphere && m.magnetosphere.standoffR > 0) {
      const r0 = m.magnetosphere.standoffR * Math.cbrt(Math.max(0.05, st.scale)),
        s = magSunDir(),
        t1 = Math.abs(s[1]) < 0.9 ? [-s[2], 0, s[0]] : [0, -s[2], s[1]],
        l1 = Math.hypot(...t1),
        u = t1.map((v) => v / l1),
        v = [s[1] * u[2] - s[2] * u[1], s[2] * u[0] - s[0] * u[2], s[0] * u[1] - s[1] * u[0]];
      const pt = (r, th, ph, pts) => {
        const c = Math.cos(th),
          sn = Math.sin(th);
        pts.push(
          r * (c * s[0] + sn * (Math.cos(ph) * u[0] + Math.sin(ph) * v[0])),
          r * (c * s[1] + sn * (Math.cos(ph) * u[1] + Math.sin(ph) * v[1])),
          r * (c * s[2] + sn * (Math.cos(ph) * u[2] + Math.sin(ph) * v[2])),
        );
      };
      for (const [scale, alpha, col, dash] of [
        [1, 0.58, '#59c8ff', 0],
        [1.3, 0.65, '#b07cff', 1],
      ]) {
        for (let k = 0; k < 8; k++) {
          const ph = (k / 8) * 2 * Math.PI,
            pts = [];
          for (let i = 0; i <= 44; i++) {
            const th = ((i / 44) * 125 * Math.PI) / 180;
            pt(scale * r0 * Math.pow(2 / (1 + Math.cos(th)), alpha), th, ph, pts);
          }
          out.push({ pts, col, dash });
        }
        for (const th0 of [45, 80, 112]) {
          const th = (th0 * Math.PI) / 180,
            pts = [],
            r = scale * r0 * Math.pow(2 / (1 + Math.cos(th)), alpha);
          for (let i = 0; i <= 40; i++) pt(r, th, (i / 40) * 2 * Math.PI, pts);
          out.push({ pts, col, dash });
        }
      }
    }
    if (magOn3d.belts && m.regime === 'dipolar' && !m.isStar && f.equatorialSurfaceFieldT > 1e-6) {
      const a0 = PlanetMagnetism.dipoleAxis(m, window.__magEpochKyr),
        a = [a0[0], a0[2], a0[1]],
        t1 = Math.abs(a[1]) < 0.9 ? [-a[2], 0, a[0]] : [0, -a[2], a[1]],
        l1 = Math.hypot(...t1),
        e1 = t1.map((v) => v / l1),
        e2 = [a[1] * e1[2] - a[2] * e1[1], a[2] * e1[0] - a[0] * e1[2], a[0] * e1[1] - a[1] * e1[0]];
      for (const [L, col] of [
        [1.6, '#ffe27a'],
        [3.2, '#ff8a4a'],
        [4.8, '#ff5a4a'],
      ])
        for (let k = 0; k < 10; k++) {
          const ph = (k / 10) * 2 * Math.PI,
            ex = [
              Math.cos(ph) * e1[0] + Math.sin(ph) * e2[0],
              Math.cos(ph) * e1[1] + Math.sin(ph) * e2[1],
              Math.cos(ph) * e1[2] + Math.sin(ph) * e2[2],
            ],
            lm = Math.acos(1 / Math.sqrt(L)),
            pts = [];
          for (let i = 0; i <= 30; i++) {
            const lat = ((i / 30) * 2 - 1) * lm,
              r = L * R * Math.cos(lat) * Math.cos(lat);
            pts.push(
              r * (Math.cos(lat) * ex[0] + Math.sin(lat) * a[0]),
              r * (Math.cos(lat) * ex[1] + Math.sin(lat) * a[1]),
              r * (Math.cos(lat) * ex[2] + Math.sin(lat) * a[2]),
            );
          }
          out.push({ pts, col, dash: 0 });
        }
    }
    return out;
  }
  let magExtraKey = '';
  function magBuildExtra() {
    const m = magCurrent(),
      sd = magSunDir(),
      key =
        m.seed +
        '|' +
        window.__magEpochKyr +
        '|' +
        (magOn3d.sphere ? 1 : 0) +
        (magOn3d.belts ? 1 : 0) +
        '|' +
        (magOn3d.sphere ? sd[0].toFixed(3) + sd[1].toFixed(3) : '');
    if (key === magExtraKey) return;
    magExtraKey = key;
    const cv = magExtraCurves(m, PlanetMagnetism.epochState(m, window.__magEpochKyr));
    let n = 0;
    for (const c of cv) n += c.pts.length / 3 - 1;
    const seg = new Float32Array(n * 12);
    let o = 0;
    for (const c of cv) {
      const q = c.pts,
        col = hex3(c.col);
      let s = 0;
      for (let i = 0; i < q.length / 3 - 1; i++) {
        const len = Math.hypot(
          q[i * 3 + 3] - q[i * 3],
          q[i * 3 + 4] - q[i * 3 + 1],
          q[i * 3 + 5] - q[i * 3 + 2],
        );
        for (let k = 0; k < 6; k++) seg[o++] = q[i * 3 + k];
        seg[o++] = col[0];
        seg[o++] = col[1];
        seg[o++] = col[2];
        seg[o++] = s;
        seg[o++] = s + len;
        seg[o++] = c.dash;
        s += len;
      }
    }
    magSetSeg('extra', seg);
  }
  // camera of the active body as 3 axes + scale: rocky three.js camera, gas view uniforms (all in planet-radius units, camera position relative to the planet centre)
  function magCam() {
    if (isGas()) {
      const U = starMode ? window.__starU : window.__gasU;
      if (!U) return null;
      const d = U.uCamDir.value,
        f = U.uForward.value,
        r = U.uRight.value,
        u = U.uUp.value,
        rad = (U.uRadiusKm.value + U.uAltitudeKm.value) * 1000,
        th = U.uTanHalf.value,
        asp = U.uAspect.value,
        R = starMode && starState ? starState.profile.radiusM : gasPlanet.profile.radiusM;
      return {
        C: [(d.x * rad) / R, (d.y * rad) / R, (d.z * rad) / R],
        x: [r.x, r.y, r.z],
        y: [u.x, u.y, u.z],
        f: [f.x, f.y, f.z],
        sx: 1 / (th * asp),
        sy: 1 / th,
      };
    }
    const e = camera.matrixWorld.elements,
      P = camera.projectionMatrix.elements,
      R = planet.profile.radiusM;
    return {
      C: [cameraPosition[0] / R, cameraPosition[1] / R, cameraPosition[2] / R],
      x: [e[0], e[1], e[2]],
      y: [e[4], e[5], e[6]],
      f: [-e[8], -e[9], -e[10]],
      sx: P[0],
      sy: P[5],
    };
  }
  function magOverlayDraw() {
    try {
      const any = magOn3d.lines || magOn3d.sphere || magOn3d.belts;
      magGLc.style.display = any ? 'block' : 'none';
      if (!any) return;
      const g = magGLinit();
      if (!g) return;
      const W = renderer.domElement.clientWidth,
        H = renderer.domElement.clientHeight,
        dpr = Math.min(2, window.devicePixelRatio || 1);
      if (W <= 0 || H <= 0) return;
      if (magGLc.width !== Math.round(W * dpr) || magGLc.height !== Math.round(H * dpr)) {
        magGLc.width = Math.round(W * dpr);
        magGLc.height = Math.round(H * dpr);
      }
      const cam = magCam();
      if (!cam) return;
      if (magOn3d.lines) magBuildLines();
      if (magOn3d.sphere || magOn3d.belts) magBuildExtra();
      const C = cam.C,
        cc = C[0] * C[0] + C[1] * C[1] + C[2] * C[2] - 1;
      g.viewport(0, 0, magGLc.width, magGLc.height);
      g.clearColor(0, 0, 0, 0);
      g.clear(g.COLOR_BUFFER_BIT);
      g.enable(g.BLEND);
      g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
      g.disable(g.DEPTH_TEST);
      const setCam = (p) => {
        const u = (n) => g.getUniformLocation(p, n);
        g.uniform3f(u('uC'), C[0], C[1], C[2]);
        g.uniform3f(u('uX'), cam.x[0], cam.x[1], cam.x[2]);
        g.uniform3f(u('uY'), cam.y[0], cam.y[1], cam.y[2]);
        g.uniform3f(u('uF'), cam.f[0], cam.f[1], cam.f[2]);
        g.uniform2f(u('uSc'), cam.sx, cam.sy);
        g.uniform2f(u('uRes'), magGLc.width, magGLc.height);
        g.uniform1f(u('uCC'), cc);
        return u;
      };
      const drawSeg = (set, w, col, useCol) => {
        if (!set) return;
        const p = mgProg.seg;
        g.useProgram(p);
        const u = setCam(p);
        g.uniform1f(u('uW'), w * dpr);
        g.uniform4f(u('uCol'), col[0], col[1], col[2], col[3]);
        g.uniform1f(u('uUseCol'), useCol ? 1 : 0);
        g.bindBuffer(g.ARRAY_BUFFER, mgl._corner);
        let l = g.getAttribLocation(p, 'aCorner');
        g.enableVertexAttribArray(l);
        g.vertexAttribPointer(l, 2, g.FLOAT, false, 0, 0);
        g.vertexAttribDivisor(l, 0);
        g.bindBuffer(g.ARRAY_BUFFER, set.buf);
        const at = (n, sz, off) => {
          const k = g.getAttribLocation(p, n);
          g.enableVertexAttribArray(k);
          g.vertexAttribPointer(k, sz, g.FLOAT, false, 48, off * 4);
          g.vertexAttribDivisor(k, 1);
        };
        at('aA', 3, 0);
        at('aB', 3, 3);
        at('aCol', 3, 6);
        at('aS', 2, 9);
        at('aDash', 1, 11);
        g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, set.n);
      };
      const drawArr = (set, size, col, useCol) => {
        if (!set) return;
        const p = mgProg.arr;
        g.useProgram(p);
        const u = setCam(p);
        g.uniform1f(u('uArr'), size * dpr);
        g.uniform4f(u('uCol'), col[0], col[1], col[2], col[3]);
        g.uniform1f(u('uUseCol'), useCol ? 1 : 0);
        g.bindBuffer(g.ARRAY_BUFFER, mgl._tri);
        let l = g.getAttribLocation(p, 'aCorner');
        g.enableVertexAttribArray(l);
        g.vertexAttribPointer(l, 2, g.FLOAT, false, 0, 0);
        g.vertexAttribDivisor(l, 0);
        g.bindBuffer(g.ARRAY_BUFFER, set.buf);
        const at = (n, sz, off) => {
          const k = g.getAttribLocation(p, n);
          g.enableVertexAttribArray(k);
          g.vertexAttribPointer(k, sz, g.FLOAT, false, 36, off * 4);
          g.vertexAttribDivisor(k, 1);
        };
        at('aP', 3, 0);
        at('aD', 3, 3);
        at('aCol', 3, 6);
        g.drawArraysInstanced(g.TRIANGLES, 0, 3, set.n);
      };
      const drawPt = (set) => {
        if (!set) return;
        const p = mgProg.pt;
        g.useProgram(p);
        const u = setCam(p);
        g.uniform1f(u('uPt'), 6 * dpr);
        g.bindBuffer(g.ARRAY_BUFFER, set.buf);
        const k = g.getAttribLocation(p, 'aP');
        g.enableVertexAttribArray(k);
        g.vertexAttribPointer(k, 3, g.FLOAT, false, 0, 0);
        g.vertexAttribDivisor(k, 0);
        g.drawArrays(g.POINTS, 0, set.n);
      };
      const ex = magOn3d.sphere || magOn3d.belts ? magSets.extra : null,
        ln = magOn3d.lines ? magSets.lines : null;
      drawSeg(ex, 3.2, [0, 0, 0, 0.45], false);
      drawSeg(ln, 3.8, [0, 0, 0, 0.55], false);
      drawSeg(ex, 1.4, [1, 1, 1, 0.85], true);
      drawSeg(ln, 1.8, [1, 1, 1, 1], true);
      if (magOn3d.lines) {
        drawArr(magSets.arrows, 8, [0, 0, 0, 0.75], false);
        drawArr(magSets.arrows, 6, [1, 1, 1, 1], true);
        drawPt(magSets.feet);
      }
    } catch (x) {
      window.__magErr = String((x && x.stack) || x);
    }
  }
  // hook: after each render to the canvas (no render target) of this frame, drawn with exactly the camera of that frame
  {
    const r0 = renderer.render.bind(renderer);
    renderer.render = function (a, b) {
      r0(a, b);
      if (renderer.getRenderTarget() === null) magOverlayDraw();
    };
  }
  {
    const mpost = () => {
      try {
        const m = magCurrent(),
          ch = PlanetMagnetism.chronology(m),
          st = PlanetMagnetism.epochState(m, window.__magEpochKyr);
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'magnet:state',
            data: {
              summary: magSummary(),
              gas: isGas(),
              lines: magOn3d.lines,
              sphere: magOn3d.sphere,
              belts: magOn3d.belts,
              debug: isGas() ? gasView.debugState() : planetAtmo.debugState(),
              epoch: {
                tKyr: window.__magEpochKyr,
                polarity: st.polarity,
                scale: st.scale,
                tiltDeg: (st.tiltRad * 180) / Math.PI,
                reversing: st.reversing,
                revs: ch.revs,
                windowKyr: ch.windowKyr,
                pol0: ch.pol0,
                reversalsPerMyr: ch.reversalsPerMyr,
              },
            },
          },
          '*',
        );
      } catch (x) {}
    };
    addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.source !== 'Forge3D' || typeof m.type !== 'string' || m.type.indexOf('magnet:') !== 0) return;
      const v = m.value,
        dv = isGas() ? gasView : planetAtmo;
      if (m.type === 'magnet:setLayer') dv.setDebug({ layer: v });
      else if (m.type === 'magnet:setLevel') dv.setDebug({ level: v });
      else if (m.type === 'magnet:lines') magOn3d.lines = !!v;
      else if (m.type === 'magnet:sphere') magOn3d.sphere = !!v;
      else if (m.type === 'magnet:belts') magOn3d.belts = !!v;
      else if (m.type === 'magnet:setEpoch') {
        window.__magEpochKyr = +v || 0;
        const L = dv.debugState().layer;
        if (L && /^mag/.test(L)) dv.setDebug({ layer: L });
      }
      magExtraKey = '';
      magOverlayDraw();
      mpost();
    });
    setInterval(mpost, 1000);
  }

  // ---- time control (Forge3D "Zeitsteuerung" window + local select): pause, tempo, advance, reset, sun position ----
  {
    const wt = document.getElementById('weatherTime');
    let follow = true,
      lastScale = 1;
    const TW = 2 * Math.PI,
      wrapA = (a) => ((((a + Math.PI) % TW) + TW) % TW) - Math.PI;
    const setSun = (a) => {
      sunAngle = wrapA(a);
      const s = document.getElementById('sun');
      if (s) s.value = String((sunAngle * 180) / Math.PI);
      const c = document.getElementById('cycle');
      if (c && c.checked) c.checked = false;
    };
    const setScale = (v) => {
      v = Math.max(0, +v || 0);
      if (v > 0) lastScale = v;
      planetAtmo.setTimeScale(v);
      if (wt) {
        const o = [...wt.options].find((o) => +o.value === v);
        if (o) wt.value = o.value;
      }
    };
    if (wt) {
      setScale(+wt.value);
      wt.addEventListener('change', () => setScale(+wt.value));
    }
    const state = () => {
      const ts =
        starMode && starView
          ? {
              body: 'star',
              state: 'live',
              simTimeS: starView.displayedTime,
              requestedSimTimeS: starView.simTime,
              scale: planetAtmo.timeScale,
              paused: planetAtmo.timeScale === 0,
            }
          : isGas()
            ? gasView.timeState()
            : planetAtmo.timeState();
      let camLon = 0;
      try {
        camLon = lon;
      } catch (e) {}
      const localHour = 12 + (wrapA(camLon - sunAngle) * 12) / Math.PI;
      return { ...ts, follow, localHour };
    };
    const post = () => {
      try {
        parent.postMessage({ source: 'ForgePlanetSim', type: 'time:state', data: state() }, '*');
      } catch (e) {}
    };
    addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.source !== 'Forge3D' || m.type !== 'planetSim:time') return;
      const v = m.value;
      if (m.cmd === 'scale') setScale(v);
      else if (m.cmd === 'pause') {
        lastScale = planetAtmo.timeScale || lastScale;
        setScale(0);
      } else if (m.cmd === 'play') setScale(+v || lastScale || 1);
      else if (m.cmd === 'advance') {
        if (starMode && starView) starView.advance(+v || 3600, planetAtmo.timeScale === 0);
        else if (isGas()) gasView.command('advance', +v || 3600);
        else planetAtmo.weatherCommand('advance', { seconds: +v || 3600 });
      } else if (m.cmd === 'reset') {
        if (starMode && starView) starView.reset();
        else if (isGas()) gasView.command('reset');
        else planetAtmo.weatherCommand('reset');
      } else if (m.cmd === 'sunFollow') follow = !!v;
      else if (m.cmd === 'sunHour') {
        follow = false;
        let camLon = 0;
        try {
          camLon = lon;
        } catch (e) {}
        setSun(camLon - (((+v || 12) - 12) * Math.PI) / 12);
      }
      post();
    });
    const sunIn = document.getElementById('sun');
    if (sunIn)
      sunIn.addEventListener('input', () => {
        follow = false;
      });
    window.ForgeTime = {
      setScale,
      get follow() {
        return follow;
      },
      set follow(v) {
        follow = !!v;
      },
      state,
    };
    setInterval(() => {
      const ts = isGas() ? gasView.timeState() : planetAtmo.timeState();
      if (follow && ts.sunLon != null) setSun(ts.sunLon);
      post();
    }, 200);
  }
  // ---- Weather Inspector bridge: settings, physics overrides, debug layers, compare mode ----
  {
    let params = {};
    const wst = () => {
      const ws = planetAtmo.weatherState();
      return {
        ...ws,
        params: Object.assign({}, WetterSim1Core.WX_PARAMS || {}, params),
        defaults: WetterSim1Core.WX_PARAMS || {},
        time: planetAtmo.timeState(),
      };
    };
    const wpost = () => {
      try {
        parent.postMessage({ source: 'ForgePlanetSim', type: 'weather:state', data: wst() }, '*');
      } catch (e) {}
    };
    addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.source !== 'Forge3D' || typeof m.type !== 'string' || m.type.indexOf('weather:') !== 0) return;
      const v = m.value;
      if (m.type === 'weather:setParam') {
        params = { ...params, ...(v || {}) };
        planetAtmo.setWeatherParams(params);
      } else if (m.type === 'weather:resetParams') {
        params = v && v.key ? Object.fromEntries(Object.entries(params).filter(([k]) => k !== v.key)) : {};
        planetAtmo.setWeatherParams(params);
      } else if (m.type === 'weather:setLayer') planetAtmo.setDebug({ layer: v });
      else if (m.type === 'weather:setLevel') planetAtmo.setDebug({ level: v });
      else if (m.type === 'weather:hideClouds') planetAtmo.setDebug({ hideClouds: v });
      else if (m.type === 'weather:snapshotA') planetAtmo.setDebug({ snapshotA: true });
      else if (m.type === 'weather:compare') planetAtmo.setDebug({ compare: v });
      else if (m.type === 'weather:quality') planetAtmo.weatherCommand('quality', { value: v });
      wpost();
    });
    setInterval(wpost, 1000);
  }

  const terrainDetail = PlanetTerrainDetail.create(T, scene, terrainMaterial, N);
  function listen(target, event, fn, options) {
    target.addEventListener(event, fn, options);
    disposers.push(() => target.removeEventListener(event, fn, options));
  }
  function fail(e) {
    errors.push(String(e.message || e));
    $('error').textContent = String(e.message || e);
    $('error').classList.remove('hidden');
  }
  function clearError() {
    $('error').classList.add('hidden');
  }
  const metres = (m) =>
    m >= 1e6
      ? (m / 1e6).toFixed(2) + ' Mm'
      : m >= 1000
        ? (m / 1000).toFixed(2) + ' km'
        : m.toFixed(m < 10 ? 2 : 0) + ' m';
  function errorEstimate(spacing) {
    const p = planet.profile;
    let e = (spacing * spacing) / (8 * p.radiusM);
    // Match the actual generator: regional landforms resolve down into
    // kilometre-scale massifs, then material relief stops at 18 m. Keeping a
    // fictitious sub-metre noise spectrum here created dense square LOD patches.
    for (const [w, a] of [
      [p.radiusM * 0.12, p.reliefM * 0.028],
      [p.radiusM * 0.045, p.reliefM * 0.042],
      [p.radiusM * 0.014, p.reliefM * 0.035],
      [p.radiusM * 0.0048, p.reliefM * 0.018],
      [p.radiusM * 0.0015, p.reliefM * 0.013],
    ])
      e += a * Math.min(1, (spacing / w) ** 1.8) * 2;
    let wavelength = Math.min(1800, p.radiusM * 0.00055),
      i = 0;
    while (wavelength >= 18 && i < 8) {
      const amplitude = p.roughnessM * Math.pow(C.clamp(wavelength, 35, 500) / 100, 0.42);
      e += amplitude * Math.min(1, (spacing / wavelength) ** 1.8) * 2;
      wavelength *= 0.47;
      i++;
    }
    return Math.max(e, spacing * 0.035);
  }
  // Reuse deterministic geology at sample points shared by parent/child LOD tiles.
  function surfaceSample(d) {
    const key = d.map((v) => Math.round(v * 1e10)).join(',');
    let sample = surfaceCache.get(key);
    if (sample) {
      surfaceCache.delete(key);
      surfaceCache.set(key, sample);
      return sample;
    }
    sample = planet.sample(d);
    sample.runtimeGeologySource = 'native L0/L1/L2 inside planet.sample';
    const ns = planet.nativeScientific;
    if (ns) {
      sample.scientificComposition = ns.composition;
      sample.atmosphereComposition = ns.atmosphere?.composition;
      sample.pressureClass = ns.atmosphere?.pressureClass;
      sample.temperatureClass = ns.thermal?.temperatureClass;
      sample.formationState = ns.generator?.formationState;
    }
    sample.color = PlanetSimMaterials.color(planet.profile, sample);
    surfaceCache.set(key, sample);
    // Keep recently revisited nearby terrain hot as the camera pans around a
    // station. LRU eviction avoids flushing the whole useful neighborhood.
    if (surfaceCache.size > 40000) {
      let remove = 6000;
      for (const old of surfaceCache.keys()) {
        surfaceCache.delete(old);
        if (--remove === 0) break;
      }
    }
    return sample;
  }
  const surfaceHeight = (d) => surfaceSample(d).heightM;
  // P-perf 4: the border normals only need the height. planet.height() is the same function the full sample() uses for heightM;
  // per planet it is checked once against sample() at 64 points and used only if every value is bit-identical (else: old path).
  let normalHeightPlanet = null,
    normalHeightOk = false;
  function normalHeight(d) {
    if (normalHeightPlanet !== planet) {
      normalHeightPlanet = planet;
      normalHeightOk = false;
      normalHeightCache.clear();
      if (typeof planet.height === 'function') {
        normalHeightOk = true;
        for (let i = 0; i < 64 && normalHeightOk; i++) {
          const la = Math.asin(((i * 0.618034) % 1) * 2 - 1),
            lo = ((i * 0.754878) % 1) * 2 * Math.PI - Math.PI,
            q = C.geographic(la, lo);
          if (planet.height(q) !== planet.sample(q).heightM) normalHeightOk = false;
        }
      }
    }
    if (!normalHeightOk) return surfaceHeight(d);
    // neighbouring tiles of the same level ask for exactly the same border points: memoise them (numbers only, LRU)
    const k = Math.round(d[0] * 1e10) + ',' + Math.round(d[1] * 1e10) + ',' + Math.round(d[2] * 1e10);
    let h = normalHeightCache.get(k);
    if (h === undefined) {
      h = planet.height(d);
      normalHeightCache.set(k, h);
      if (normalHeightCache.size > 80000) {
        let r = 12000;
        for (const o of normalHeightCache.keys()) {
          normalHeightCache.delete(o);
          if (--r === 0) break;
        }
      }
    }
    return h;
  }
  const normalHeightCache = new Map();

  function makeNode(address, parent = null) {
    const b = C.tileBounds(address),
      dir = C.cubeDirection(address.face, b.u + b.size / 2, b.v + b.size / 2);
    const origin = C.scale(dir, planet.profile.radiusM + surfaceHeight(dir));
    return {
      address,
      key: C.tileKey(address),
      parent,
      children: null,
      mesh: null,
      water: null,
      origin,
      dir,
      spacing: (planet.profile.radiusM * b.size) / N,
      bound: null,
      visible: true,
      score: 0,
    };
  }
  // Recompute shared boundary normals from the continuous surface; keep the
  // interior triangle normals to avoid expensive double terrain evaluations.
  function stableTerrainNormals(node, g, isWater = false) {
    const normals = g.attributes.normal,
      points = g.userData.renderWorld,
      R = planet.profile.radiusM;
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        if (i !== 0 && i !== N && j !== 0 && j !== N) continue;
        const k = j * (N + 1) + i,
          d = C.normalize(points[k]);
        if (isWater) {
          normals.setXYZ(k, ...d);
          continue;
        }
        // LOD normal fix: border normals must be the same kind of estimate as the interior mesh normals.
        // Old code: forward difference with a fixed >=8 m baseline, which tilted every tile border by ~4-6 deg
        // at fine LODs and drew the quadtree as a grid. Now: central difference over this vertex's own local
        // grid spacing (equal to what computeVertexNormals() sees inside the tile), identical for both neighbours.
        const kx = j * (N + 1) + (i === 0 ? 1 : i - 1),
          ky = (j === 0 ? 1 : j - 1) * (N + 1) + i,
          P = points[k],
          PX = points[kx],
          PY = points[ky];
        const epsilon = Math.max(
          0.02,
          (Math.hypot(P[0] - PX[0], P[1] - PX[1], P[2] - PX[2]) +
            Math.hypot(P[0] - PY[0], P[1] - PY[1], P[2] - PY[2])) /
            2,
        );
        const t = C.tangent(d);
        const east1 = C.normalize(d.map((x, q) => x + (t.east[q] * epsilon) / R)),
          east0 = C.normalize(d.map((x, q) => x - (t.east[q] * epsilon) / R));
        const north1 = C.normalize(d.map((x, q) => x + (t.north[q] * epsilon) / R)),
          north0 = C.normalize(d.map((x, q) => x - (t.north[q] * epsilon) / R));
        const slopeE = (normalHeight(east1) - normalHeight(east0)) / (2 * epsilon),
          slopeN = (normalHeight(north1) - normalHeight(north0)) / (2 * epsilon);
        let normal = d.map((x, q) => x - t.east[q] * slopeE - t.north[q] * slopeN);
        const length = Math.hypot(...normal) || 1;
        normal = normal.map((x) => x / length);
        normals.setXYZ(k, ...normal);
      }
    normals.needsUpdate = true;
  }
  // Fade the boundary-normal change over five rows so a patch edge does not
  // contrast with its first interior triangle row as a rectangular grid.
  function blendBoundaryNormals(g) {
    const a = g.attributes.normal,
      count = (N + 1) * (N + 1),
      sx = new Float32Array(count),
      sy = new Float32Array(count),
      sz = new Float32Array(count),
      sw = new Float32Array(count);
    for (let edge = 0; edge < 4; edge++)
      for (let k = 0; k <= N; k++) {
        const bi = edge === 0 ? 0 : edge === 1 ? N : k,
          bj = edge === 2 ? 0 : edge === 3 ? N : k,
          bi0 = bj * (N + 1) + bi,
          ex = a.getX(bi0),
          ey = a.getY(bi0),
          ez = a.getZ(bi0);
        for (let dist = 1; dist <= 5; dist++) {
          const i = edge === 0 ? dist : edge === 1 ? N - dist : k,
            j = edge === 2 ? dist : edge === 3 ? N - dist : k,
            idx = j * (N + 1) + i,
            w = 1 - C.smooth(0, 6, dist);
          if (i === 0 || i === N || j === 0 || j === N) continue;
          sx[idx] += ex * w;
          sy[idx] += ey * w;
          sz[idx] += ez * w;
          sw[idx] += w;
        }
      }
    for (let idx = 0; idx < count; idx++)
      if (sw[idx]) {
        const w = Math.min(0.82, sw[idx]),
          x = a.getX(idx) * (1 - w) + (sx[idx] / sw[idx]) * w,
          y = a.getY(idx) * (1 - w) + (sy[idx] / sw[idx]) * w,
          z = a.getZ(idx) * (1 - w) + (sz[idx] / sw[idx]) * w,
          l = Math.hypot(x, y, z) || 1;
        a.setXYZ(idx, x / l, y / l, z / l);
      }
    a.needsUpdate = true;
  }
  function geometry(node, isWater = false) {
    const { address: a } = node,
      b = C.tileBounds(a),
      p = planet.profile,
      positions = [],
      colors = [],
      heats = [],
      radials = [],
      details = [],
      hts = [],
      habitats = [],
      indices = [],
      world = [];
    let highest = -Infinity,
      lowest = Infinity,
      wet = false;
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const d = C.cubeDirection(a.face, b.u + (b.size * i) / N, b.v + (b.size * j) / N),
          sample = surfaceSample(d);
        const h = isWater ? p.seaLevelM : sample.heightM;
        highest = Math.max(highest, h);
        lowest = Math.min(lowest, h);
        wet = wet || sample.heightM < p.seaLevelM + node.spacing;
        const v = C.scale(d, p.radiusM + h);
        world.push(v);
        positions.push(...v.map((x, k) => x - node.origin[k]));
        heats.push(sample.emission || 0);
        radials.push(...d);
        {
          const lf = window.ForgeLandform(sample, p);
          details.push(lf[0], lf[1], sample.surfaceDetail[2]);
          hts.push(sample.heightM);
        }
        habitats.push(sample);
        const waterColor = PlanetSimMaterials.water(p, sample);
        const globalColor =
          ForgePlanetViz.color(planet.profile, sample, 0, $('mapMode').value) ||
          planet.diagnosticColor(sample, $('mapMode').value);
        colors.push(...(isWater ? waterColor : globalColor));
      }
    function triangle(a, b, c) {
      const A = world[a],
        B = world[b],
        D = world[c],
        u = B.map((v, i) => v - A[i]),
        v = D.map((x, i) => x - A[i]);
      const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (C.dot(cross, A) < 0) indices.push(a, c, b);
      else indices.push(a, b, c);
    }
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const a = j * (N + 1) + i;
        triangle(a, a + 1, a + N + 1);
        triangle(a + 1, a + N + 2, a + N + 1);
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    g.setAttribute('radialDirection', new T.Float32BufferAttribute(radials, 3));
    if (!isWater) {
      g.setAttribute('heat', new T.Float32BufferAttribute(heats, 1));
      if (!isWater) window.ForgeTPI(details, hts, N + 1, node.spacing);
      g.setAttribute('surfaceDetail', new T.Float32BufferAttribute(details, 3));
    }
    g.setIndex(indices);
    g.userData = {
      highest,
      lowest,
      wet,
      originalWorld: world,
      renderWorld: world.map((v) => v.slice()),
      baseIndex: new Uint32Array(indices),
      edgeTopologyKey: 'L1R1B1T1',
      edgeTopologyMask: 0,
      surfaceVerticesMutable: false,
    };
    g.computeVertexNormals();
    stableTerrainNormals(node, g, isWater);
    if (!isWater) {
      /* LOD fix: no tile-boundary normal averaging */ const w = [],
        norm = g.attributes.normal;
      for (let i = 0; i < habitats.length; i++) {
        const slope =
          1 -
          Math.abs(
            norm.getX(i) * radials[i * 3] +
              norm.getY(i) * radials[i * 3 + 1] +
              norm.getZ(i) * radials[i * 3 + 2],
          );
        w.push(...ForgeBiomeResolver.resolve(p, habitats[i], slope).weights);
      }
      g.setAttribute('habitatWeights', new T.Float32BufferAttribute(w, 4));
      g.setAttribute(
        'terrainElevation',
        new T.Float32BufferAttribute(
          habitats.map((s) => s.heightM),
          1,
        ),
      );
      {
        const sa = [],
          sb = [],
          sc = [],
          sr = [],
          sl = [],
          sv = [];
        for (const s of habitats) {
          const f = window.ForgeSurfaceAttrs(s);
          sa.push(f[0], f[1], f[2], f[3]);
          sb.push(f[4], f[5], f[6], f[7]);
          sc.push(f[8], f[9], f[10], f[11]);
          sr.push(f[12], f[13], f[14]);
          sl.push(f[15], f[16], f[17]);
          sv.push(f[18], f[19], f[20], f[21]);
        }
        g.setAttribute('surfV', new T.Float32BufferAttribute(sv, 4));
        g.setAttribute('surfA', new T.Float32BufferAttribute(sa, 4));
        g.setAttribute('surfB', new T.Float32BufferAttribute(sb, 4));
        g.setAttribute('surfC', new T.Float32BufferAttribute(sc, 4));
        g.setAttribute('surfRock', new T.Float32BufferAttribute(sr, 3));
        g.setAttribute('surfLoose', new T.Float32BufferAttribute(sl, 3));
      }
    }
    g.computeBoundingSphere();
    return g;
  }

  // P-perf 1: re-usable tile geometry. A tile that is merged away keeps its finished geometry for a while; when the same tile is
  // needed again (looking around on the ground, flying back) it is installed again instead of re-sampling the terrain.
  // Same planet + same map mode + same address = identical vertices (geometry() has no outside inputs besides these and the
  // surface state that rebuild()/refreshSurface() reset, which also clear this cache); stitchEdges() re-applies the seam index.
  const tileGeoCache = (() => {
    const m = new Map(),
      MAX = 700,
      AGE = 180000;
    let hits = 0,
      misses = 0;
    const drop = (k) => {
      const e = m.get(k);
      if (!e) return;
      e.g.dispose();
      if (e.w) e.w.dispose();
      m.delete(k);
    };
    return {
      put(k, g, w) {
        drop(k);
        m.set(k, { g, w, at: performance.now() });
        while (m.size > MAX) drop(m.keys().next().value);
      },
      take(k) {
        const e = m.get(k);
        if (!e) {
          misses++;
          return null;
        }
        m.delete(k);
        if (performance.now() - e.at > AGE) {
          e.g.dispose();
          if (e.w) e.w.dispose();
          misses++;
          return null;
        }
        hits++;
        return e;
      },
      clear() {
        for (const k of [...m.keys()]) drop(k);
      },
      stats: () => ({ size: m.size, hits, misses }),
    };
  })();
  window.__tileGeoCache = tileGeoCache;
  const tileCacheKey = (node) => node.key + '|' + $('mapMode').value;
  function build(node) {
    const t = performance.now(),
      hit = tileGeoCache.take(tileCacheKey(node)),
      g = hit ? hit.g : geometry(node);
    node.seamSignature = undefined;
    node.mesh = new T.Mesh(g, terrainMaterial);
    node.mesh.receiveShadow = true;
    node.mesh.frustumCulled = false;
    rootGroup.add(node.mesh);
    node.bound = g.boundingSphere.clone();
    if (
      planet.profile.water &&
      $('mapMode').value === 'natural' &&
      g.userData.lowest < planet.profile.seaLevelM - 1e-6
    ) {
      const wg = hit && hit.w ? hit.w : geometry(node, true);
      node.water = new T.Mesh(wg, seaMaterial);
      node.water.frustumCulled = false;
      rootGroup.add(node.water);
      node.bound.union(wg.boundingSphere);
    } else if (hit && hit.w) hit.w.dispose();
    if (hit) tileReuseCount++;
    else {
      buildCount++;
      terrainBuildMs = performance.now() - t;
      terrainBuildMaxMs = Math.max(terrainBuildMaxMs, terrainBuildMs);
    }
  }
  let tileReuseCount = 0;
  function removeMesh(node) {
    if (node.mesh && node.key) {
      tileGeoCache.put(tileCacheKey(node), node.mesh.geometry, node.water ? node.water.geometry : null);
      rootGroup.remove(node.mesh);
      node.mesh = null;
      if (node.water) {
        rootGroup.remove(node.water);
        node.water = null;
      }
      return;
    }
    for (const key of ['mesh', 'water'])
      if (node[key]) {
        rootGroup.remove(node[key]);
        node[key].geometry.dispose();
        node[key] = null;
      }
  }
  function destroy(node) {
    if (node.children) node.children.forEach(destroy);
    removeMesh(node);
  }
  function leafNodes() {
    const out = [];
    function visit(n) {
      if (n.children) n.children.forEach(visit);
      else out.push(n);
    }
    roots.forEach(visit);
    return out;
  }
  function branchNodes() {
    const out = [];
    function visit(n) {
      if (n.children) {
        out.push(n);
        n.children.forEach(visit);
      }
    }
    roots.forEach(visit);
    return out;
  }
  function refreshLodCache() {
    if (lodCacheRevision === topologyRevision) return;
    lodLeafCache = leafNodes();
    lodBranchCache = branchNodes().sort((a, b) => b.address.level - a.address.level);
    lodAllCache = lodBranchCache.concat(lodLeafCache);
    lodCacheRevision = topologyRevision;
  }
  function covering(direction) {
    const f = C.faceUv(direction);
    let n = roots[f.face];
    while (n.children) {
      const b = C.tileBounds(n.address);
      n = n.children[(f.u >= b.u + b.size / 2 ? 1 : 0) + (f.v >= b.v + b.size / 2 ? 2 : 0)];
    }
    return n;
  }
  function interpolateEdge(n, d, key, render = true) {
    const uv = C.faceUv(d, n.address.face),
      b = C.tileBounds(n.address),
      g = n[key]?.geometry;
    if (!g) return null;
    const x = C.clamp(((uv.u - b.u) / b.size) * N, 0, N),
      y = C.clamp(((uv.v - b.v) / b.size) * N, 0, N);
    const ix = Math.min(N - 1, Math.floor(x)),
      iy = Math.min(N - 1, Math.floor(y)),
      fx = x - ix,
      fy = y - iy,
      vs = render ? g.userData.renderWorld : g.userData.originalWorld;
    const a = vs[iy * (N + 1) + ix],
      r = vs[iy * (N + 1) + ix + 1],
      s = vs[(iy + 1) * (N + 1) + ix],
      t = vs[(iy + 1) * (N + 1) + ix + 1];
    return a.map((v, k) => C.mix(C.mix(v, r[k], fx), C.mix(s[k], t[k], fx), fy));
  }
  function interpolateNormal(n, d) {
    const uv = C.faceUv(d, n.address.face),
      b = C.tileBounds(n.address),
      g = n.mesh?.geometry;
    if (!g) return null;
    const x = C.clamp(((uv.u - b.u) / b.size) * N, 0, N),
      y = C.clamp(((uv.v - b.v) / b.size) * N, 0, N);
    const ix = Math.min(N - 1, Math.floor(x)),
      iy = Math.min(N - 1, Math.floor(y)),
      fx = x - ix,
      fy = y - iy,
      a = g.attributes.normal;
    const v00 = [a.getX(iy * (N + 1) + ix), a.getY(iy * (N + 1) + ix), a.getZ(iy * (N + 1) + ix)];
    const v10 = [a.getX(iy * (N + 1) + ix + 1), a.getY(iy * (N + 1) + ix + 1), a.getZ(iy * (N + 1) + ix + 1)];
    const v01 = [
      a.getX((iy + 1) * (N + 1) + ix),
      a.getY((iy + 1) * (N + 1) + ix),
      a.getZ((iy + 1) * (N + 1) + ix),
    ];
    const v11 = [
      a.getX((iy + 1) * (N + 1) + ix + 1),
      a.getY((iy + 1) * (N + 1) + ix + 1),
      a.getZ((iy + 1) * (N + 1) + ix + 1),
    ];
    return C.normalize(v00.map((v, k) => C.mix(C.mix(v, v10[k], fx), C.mix(v01[k], v11[k], fx), fy)));
  }
  function stitchEdges() {
    if (stitchedRevision === topologyRevision) return;
    const nodes = leafNodes(),
      indexCache = new Map();
    function topologyIndex(steps, base) {
      const key = 'L' + steps.left + 'R' + steps.right + 'B' + steps.bottom + 'T' + steps.top;
      if (indexCache.has(key)) return indexCache.get(key);
      const remap = (index) => {
          let x = index % (N + 1),
            y = Math.floor(index / (N + 1));
          if (x === 0 && steps.left > 1) y = Math.floor(y / steps.left) * steps.left;
          else if (x === N && steps.right > 1) y = Math.floor(y / steps.right) * steps.right;
          if (y === 0 && steps.bottom > 1) x = Math.floor(x / steps.bottom) * steps.bottom;
          else if (y === N && steps.top > 1) x = Math.floor(x / steps.top) * steps.top;
          return y * (N + 1) + x;
        },
        out = [];
      for (let k = 0; k < base.length; k += 3) {
        const x = remap(base[k]),
          y = remap(base[k + 1]),
          z = remap(base[k + 2]);
        if (x !== y && y !== z && z !== x) out.push(x, y, z);
      }
      const typed = (N + 1) * (N + 1) > 65535 ? new Uint32Array(out) : new Uint16Array(out);
      indexCache.set(key, typed);
      return typed;
    }
    for (const n of nodes) {
      const b = C.tileBounds(n.address),
        e = b.size * 1e-5,
        u = b.u,
        v = b.v,
        z = b.size,
        at = (x, y) => covering(C.cubeDirection(n.address.face, x, y));
      const edgeNeighbors = {
          left: at(u - e, v + z / 2),
          right: at(u + z + e, v + z / 2),
          bottom: at(u + z / 2, v - e),
          top: at(u + z / 2, v + z + e),
        },
        steps = { left: 1, right: 1, bottom: 1, top: 1 };
      for (const edge of ['left', 'right', 'bottom', 'top']) {
        const q = edgeNeighbors[edge];
        if (q && q.address.level < n.address.level)
          steps[edge] = Math.min(N, Math.pow(2, n.address.level - q.address.level));
      }
      const key = 'L' + steps.left + 'R' + steps.right + 'B' + steps.bottom + 'T' + steps.top;
      if (key === n.seamSignature) continue;
      n.seamSignature = key;
      n.stitchGeneration = (n.stitchGeneration || 0) + 1;
      for (const part of ['mesh', 'water']) {
        const mesh = n[part];
        if (!mesh) continue;
        const g = mesh.geometry,
          base = g.userData.baseIndex;
        if (!base) continue;
        g.setIndex(new T.BufferAttribute(topologyIndex(steps, base), 1));
        g.userData.edgeTopologyKey = key;
        g.userData.edgeTopologyMask =
          (steps.left > 1 ? 1 : 0) |
          (steps.right > 1 ? 2 : 0) |
          (steps.bottom > 1 ? 4 : 0) |
          (steps.top > 1 ? 8 : 0);
        g.userData.edgeSteps = { ...steps };
        g.userData.renderWorld = g.userData.originalWorld;
        if (g.attributes.position.count !== g.userData.originalWorld.length)
          throw Error('P3.5R10 visible renderer surface/index mismatch');
        g.computeBoundingSphere();
      }
    }
    window.__P35R10VisibleRenderer = {
      active: true,
      mode: 'edge-index-topology',
      topologyRevision,
      tiles: nodes.length,
      mutatedSurfaceVertices: 0,
      extraSeamMeshes: 0,
      indexVariants: indexCache.size,
    };
    stitchedRevision = topologyRevision;
  }
  function positionNode(n) {
    // P-perf 3: same arithmetic as before; the values shared by all tiles are computed once per camera state and the screen
    // error per spacing is memoised (it depends only on the spacing and the planet profile), no temporary arrays per tile.
    const cx = cameraPosition[0],
      cy = cameraPosition[1],
      cz = cameraPosition[2],
      pc = posCache;
    if (
      pc.x !== cx ||
      pc.y !== cy ||
      pc.z !== cz ||
      pc.p !== planet.profile ||
      pc.h !== canvas.clientHeight ||
      pc.f !== camera.fov
    ) {
      const cn = C.normalize(cameraPosition);
      pc.x = cx;
      pc.y = cy;
      pc.z = cz;
      pc.p = planet.profile;
      pc.h = canvas.clientHeight;
      pc.f = camera.fov;
      pc.nx = cn[0];
      pc.ny = cn[1];
      pc.nz = cn[2];
      pc.dist = Math.hypot(cx, cy, cz);
      pc.allow = Math.sqrt((2 * planet.profile.reliefM) / planet.profile.radiusM) * 1.4;
      pc.pixels = canvas.clientHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
      if (pc.ep !== planet.profile) {
        pc.ep = planet.profile;
        pc.err = new Map();
      }
    }
    const o = n.origin,
      x = o[0] - cx,
      y = o[1] - cy,
      z = o[2] - cz;
    if (n.mesh) n.mesh.position.set(x, y, z);
    if (n.water) n.water.position.set(x, y, z);
    tmpSphere.center.copy(n.bound.center).add(tmpVec.set(x, y, z));
    tmpSphere.radius = n.bound.radius;
    const d = n.dir,
      cos = d[0] * pc.nx + d[1] * pc.ny + d[2] * pc.nz;
    const angular = n.bound.radius / planet.profile.radiusM;
    const horizon = cos >= planet.profile.radiusM / pc.dist - angular - pc.allow;
    n.visible = horizon && frustum.intersectsSphere(tmpSphere);
    if (n.mesh) {
      n.mesh.visible = n.visible && !n.children;
      n.mesh.userData.capNode = n;
    }
    if (n.water) n.water.visible = n.visible && !n.children;
    const distance = Math.max(altitude * 0.45, 0.5, tmpSphere.center.length() - tmpSphere.radius);
    let e = pc.err.get(n.spacing);
    if (e === undefined) {
      e = errorEstimate(n.spacing);
      pc.err.set(n.spacing, e);
    }
    n.score = n.visible ? (e * pc.pixels) / distance : 0;
    return n;
  }
  const posCache = { x: NaN, y: NaN, z: NaN, p: null, h: 0, f: 0, ep: null, err: new Map() };
  function split(n) {
    // Atomic handoff: keep the parent visible until all four children are complete and positioned.
    const kids = C.children(n.address).map((a) => makeNode(a, n));
    try {
      kids.forEach(build);
      kids.forEach(positionNode);
      const ready =
        kids.length === 4 &&
        kids.every(
          (k) =>
            k.mesh &&
            k.mesh.geometry &&
            k.mesh.geometry.attributes.position &&
            k.mesh.geometry.attributes.normal,
        );
      if (!ready) throw new Error('LOD child handoff incomplete');
    } catch (e) {
      kids.forEach(destroy);
      throw e;
    }
    n.children = kids;
    kids.forEach((k) => {
      if (k.mesh) k.mesh.visible = n.visible;
      if (k.water) k.water.visible = n.visible;
    });
    if (n.mesh) n.mesh.visible = false;
    if (n.water) n.water.visible = false;
    tileCount += 3;
    splitCount++;
    topologyRevision++;
    topologyOpsThisFrame++;
    topologyOpsMax = Math.max(topologyOpsMax, topologyOpsThisFrame);
  }
  function collapse(n) {
    n.children.forEach(destroy);
    n.children = null;
    tileCount -= 3;
    mergeCount++;
    topologyRevision++;
    topologyOpsThisFrame++;
    topologyOpsMax = Math.max(topologyOpsMax, topologyOpsThisFrame);
    positionNode(n);
  }
  // P3.3C: Stable near surface LOD. Stop recursive subdivision before the old hard cap.
  // Existing local warm/retention keeps these near patches resident.
  const nearSurfaceMaxLod = 22;
  function updateLOD() {
    refreshLodCache();
    const warmEnabled =
      altitude <= localWarmAltitudeM && $('mapMode').value === 'natural' && !$('lod').checked;
    const retainEnabled =
      altitude <= localRetainAltitudeM && $('mapMode').value === 'natural' && !$('lod').checked;
    const cameraDir = C.normalize(cameraPosition),
      radius = planet.profile.radiusM;
    // Retention is anchored to surface position, never to view direction.
    if (retainEnabled) {
      const movedM = localLodAnchorDir
        ? Math.acos(C.clamp(C.dot(localLodAnchorDir, cameraDir), -1, 1)) * radius
        : Infinity;
      if (!localLodAnchorDir || movedM > localLodAnchorMoveM) {
        localLodAnchorDir = cameraDir.slice();
        localLodAnchorStartedMs = performance.now();
        lodBackgroundNextFrame = frame + 2;
      }
    } else {
      localLodAnchorDir = null;
      localLodAnchorStartedMs = 0;
    }
    const retainDir = localLodAnchorDir || cameraDir,
      anchorAgeMs = localLodAnchorStartedMs ? performance.now() - localLodAnchorStartedMs : localWarmRampMs;
    const stagedWarmRadiusM = C.mix(12000, localWarmRadiusM, C.smooth(0, localWarmRampMs, anchorAgeMs));
    let warmNodeCount = 0;
    for (const n of lodAllCache) {
      const patchRadius = n.spacing * N * 0.72;
      n.inLocalWarmArea =
        warmEnabled && C.dot(n.dir, retainDir) >= Math.cos((stagedWarmRadiusM + patchRadius) / radius);
      const withinRetention =
        retainEnabled && C.dot(n.dir, retainDir) >= Math.cos((localRetainRadiusM + patchRadius) / radius);
      n.inLocalRetentionArea = withinRetention;
      if (n.inLocalWarmArea) warmNodeCount++;
    }
    // Leaf visibility and screen error are refreshed once per frame. Reuse the
    // stable tree walk until a split or merge changes topology.
    const leaves = lodLeafCache,
      pixels = canvas.clientHeight / (2 * Math.tan((camera.fov * Math.PI) / 360));
    for (const n of leaves) {
      positionNode(n);
      if (n.inLocalWarmArea && !n.visible)
        n.score = (errorEstimate(n.spacing) * pixels) / Math.max(altitude, 0.5);
    }
    // Coarsen only complete leaf quartets. Retained local patches survive camera rotation.
    // They are released only after actual surface movement or leaving the altitude range.
    for (const n of lodBranchCache) {
      if (!n.children || !n.children.every((c) => !c.children)) continue;
      // Evaluate the representation that would exist AFTER merging. Testing only
      // children can merge a parent whose larger bound immediately demands a split.
      positionNode(n);
      if (
        (!n.visible && !n.inLocalRetentionArea) ||
        (!n.inLocalRetentionArea && n.score < quality.pixels * 0.45)
      ) {
        collapse(n);
        return;
      }
    }
    // Selecting the same highest-error leaf as a descending sort, without
    // allocating/sorting a temporary candidate array every animation frame.
    let visibleCandidate = null,
      warmCandidate = null;
    for (const n of leaves)
      if (n.score > quality.pixels && n.address.level < nearSurfaceMaxLod) {
        if (n.visible && (!visibleCandidate || n.score > visibleCandidate.score)) visibleCandidate = n;
        else if (n.inLocalWarmArea && (!warmCandidate || n.score > warmCandidate.score)) warmCandidate = n;
      }
    const warmBudget = Math.min(360, Math.max(96, Math.floor(quality.tiles * 0.3)));
    const warmRoom = warmNodeCount + 3 <= warmBudget;
    lodWarmTurn++;
    // Visible refinement always wins. Persistent off-screen prewarming is deliberately paced.
    const backgroundAllowed =
      !visibleCandidate && warmRoom && warmCandidate && frame >= lodBackgroundNextFrame && frameMs < 24;
    const candidate = visibleCandidate || (backgroundAllowed ? warmCandidate : null);
    if (!candidate) return;
    if (candidate === warmCandidate) {
      lodBackgroundNextFrame = frame + (frameMs > 18 ? 5 : 3);
      if (warmNodeCount + 3 > warmBudget) return;
    }
    if (tileCount + 3 > quality.tiles) {
      let replacement = null;
      for (const p of lodBranchCache)
        if (p.children && p.children.every((c) => !c.children) && !p.children.includes(candidate)) {
          positionNode(p);
          if (p.visible || p.inLocalWarmArea || (p.inLocalRetentionArea && candidate === warmCandidate))
            continue;
          if (!replacement || p.score < replacement.score) replacement = p;
        }
      if (!replacement || replacement.score * 2 >= candidate.score) return;
      collapse(replacement);
      // Re-evaluate candidates after the topology settles on the next frame.
      return;
    }
    split(candidate);
  }
  // Biomes are fixed after the environment (WetterSim climatology + drainage) has been applied once (PlanetEnvironment 1.0).
  let biomeEnvApplied = null;
  function refreshSurface() {
    terrainDetail.reset();
    roots.forEach(destroy);
    surfaceCache.clear();
    tileGeoCache.clear();
    if (typeof normalHeightCache !== 'undefined') normalHeightCache.clear();
    requestAppearanceMap();
    roots = Array.from({ length: 6 }, (_, face) => makeNode({ face, level: 0, x: 0, y: 0 }));
    roots.forEach(build);
    topologyRevision++;
    if (landscapeScatter && landscapeScatter.reset) landscapeScatter.reset(planet);
  }
  window.__envDbg = () => {
    const e = planetAtmo.environment ? planetAtmo.environment() : null;
    return {
      env: !!e,
      envSeed: e && e.seed,
      planetSeed: planet.profile.seed,
      applied: !!biomeEnvApplied,
      same: e === biomeEnvApplied,
      hasSet: !!planet.setEnvironment,
      src: e && e.source,
    };
  };
  function syncBiomeEnvironment() {
    if (terrainWxUniforms) {
      const sf = planetAtmo.surfaceFields ? planetAtmo.surfaceFields() : null;
      if (sf && sf.liquid && sf.phys && sf.phys2) {
        terrainWxUniforms.wxPhys.value = sf.phys;
        terrainWxUniforms.wxPhys2.value = sf.phys2;
        if (sf.diag) terrainWxUniforms.wxDiag.value = sf.diag;
        terrainWxUniforms.wxTf.value = sf.Tf;
        terrainWxUniforms.wxOn.value = $('mapMode').value === 'natural' ? 1 : 0;
        terrainWxUniforms.wxLapse.value = 0;
      } else terrainWxUniforms.wxOn.value = 0;
      if (window.__vegPigment) terrainWxUniforms.vegPigment.value.set(...window.__vegPigment);
    }
    const env = planetAtmo.environment ? planetAtmo.environment() : null;
    if (!env || env === biomeEnvApplied || !planet.setEnvironment || env.seed !== planet.profile.seed) return;
    biomeEnvApplied = env;
    globalThis.__biomeRiverT = env.hydro && env.hydro.riverThreshold;
    planet.setEnvironment(env);
    refreshSurface();
  }
  function rebuild(input, reset = true) {
    const next = C.createPlanet(input);
    if (biomeEnvApplied && next.setEnvironment && biomeEnvApplied.seed === next.profile.seed)
      next.setEnvironment(biomeEnvApplied);
    terrainDetail.reset();
    roots.forEach(destroy);
    planet = next;
    requestAppearanceMap();
    surfaceCache.clear();
    tileGeoCache.clear();
    if (typeof normalHeightCache !== 'undefined') normalHeightCache.clear();
    tileCount = 6;
    roots = Array.from({ length: 6 }, (_, face) => makeNode({ face, level: 0, x: 0, y: 0 }));
    roots.forEach(build);
    topologyRevision++;
    {
      const waterMeshes = roots.reduce((a, x) => a + (x.water ? 1 : 0), 0),
        hs = planet.profile.hydrosphereState || {};
      ForgeEnvironmentVisibilityAudit.update({
        stage: 'visible-rebuild',
        seed: planet.profile.seed,
        material: planet.profile.material,
        iceFraction: Number(planet.profile.iceFraction) || 0,
        liquidClass: planet.profile.liquid || 'none',
        globalEquivalentLayerM: Number(planet.profile.volatileDepthM) || 0,
        hydrosphereActive: !!planet.profile.water,
        seaLevelM: Number(planet.profile.seaLevelM) || 0,
        estimatedLiquidCoverage: Number(planet.profile.estimatedLiquidCoverage) || 0,
        rootWaterMeshes: waterMeshes,
        rootCount: roots.length,
        mapMode: $('mapMode').value,
        terrainRevision: topologyRevision + 1,
        hydrosphereAuthority: planet.profile.hydrosphereAuthority || null,
        iceProfileCompatibility: planet.profile.iceProfileCompatibility || null,
      });
    }
    if (reset) {
      lat = 0.28;
      lon = 0.62;
      altitude = targetAltitude = planet.profile.radiusM * 1.8;
      tilt = heading = 0;
      $('tilt').value = 0;
    }
    $('planetName').textContent =
      (planet.nativeScientific ? 'Scientific Planet' : 'PlanetSim') + ' · ' + planet.profile.seed;
    $('planetInfo').textContent =
      `Radius ${(planet.profile.radiusM / 1000).toLocaleString('de-DE')} km · ${planet.nativeScientific ? 'P4.6A-5 L0/L1/L2 planet.sample Runtime' : 'PlanetSim-Profil'} · prozedural`;
    clearError();
    syncProfileUI();
    updateCamera();
  }
  // P2.7h-R5: exact runtime-start profile used by Reset and regression diagnostics.
  const forgeInitialRockyProfile = Object.freeze({ ...planet.profile });
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    if (m.type === 'profile:reset') {
      try {
        if (planet.nativeScientific || planet.profile?.scientificBodyAuthority)
          throw Error(
            'A8.5: Scientific Planet Authority aktiv; profile:reset darf den Körper nicht ersetzen',
          );
        rebuild({ ...forgeInitialRockyProfile }, false);
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'profile:resetDone',
            data: { ok: true, profile: planet.profile, terrainRevision: topologyRevision },
          },
          '*',
        );
        setTimeout(() => window.postMessage({ source: 'Forge3D', type: 'surface:get' }, '*'), 0);
      } catch (err) {
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'profile:resetDone',
            data: { ok: false, error: String((err && err.message) || err) },
          },
          '*',
        );
      }
    }
    if (m.type === 'profile:get') {
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'profile:state',
          data: { profile: planet.profile, terrainRevision: topologyRevision },
        },
        '*',
      );
    }
    if (m.type === 'preset:get') {
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'preset:state',
          data: {
            active: planet.profile.type,
            seed: planet.profile.seed,
            types: Object.fromEntries(
              Object.entries(C.types).map(([id, t]) => [
                id,
                { name: t.name, description: t.description || '' },
              ]),
            ),
          },
        },
        '*',
      );
    }
    if (m.type === 'preset:set') {
      try {
        if (planet.nativeScientific || planet.profile?.scientificBodyAuthority)
          throw Error('A8.2: Scientific Planet Authority aktiv; preset:set darf den Körper nicht ersetzen');
        const type = String(m.value || '');
        if (!C.types[type]) throw Error('Unbekannte PlanetSim-Referenzfamilie: ' + type);
        rebuild(C.generateProfile(planet.profile.seed, type), false);
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'preset:written',
            data: {
              ok: true,
              profile: planet.profile,
              active: planet.profile.type,
              terrainRevision: topologyRevision,
            },
          },
          '*',
        );
        setTimeout(() => window.postMessage({ source: 'Forge3D', type: 'surface:get' }, '*'), 0);
      } catch (err) {
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'preset:written',
            data: { ok: false, error: String((err && err.message) || err) },
          },
          '*',
        );
      }
    }
  });
  // P2.7h-R4: existing rebuild() is the canonical recompute path: createPlanet, terrainDetail.reset, roots rebuild, appearance-map request, surface cache clear, camera sync.
  // P2.7h-R3 native profile write bridge. Uses PlanetSim3Core createPlanet validation and the existing rebuild path.
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D' || m.type !== 'materialSlot:set') return;
    try {
      const ids = ['rock', 'fines', 'gravel', 'ice'],
        slot = String((m.value && m.value.slot) || ''),
        i = ids.indexOf(slot),
        q = (m.value && m.value.material) || {};
      if (i < 0) throw Error('Unbekannter Material-Slot');
      const cl = (x, a, b, d) => (Number.isFinite(Number(x)) ? C.clamp(Number(x), a, b) : d),
        n = parseInt(String(q.color || '#ffffff').replace('#', ''), 16),
        col = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
      forgeHabitatAppearance[slot + 'Color'] = col;
      for (const [arr, key, a, b] of [
        ['slotScale', 'scale', 0.25, 3],
        ['slotContrast', 'contrast', 0, 2],
        ['slotVariation', 'variation', 0, 1],
        ['slotRelief', 'relief', 0, 2],
        ['slotRoughness', 'roughness', 0, 1],
        ['slotDetail', 'detail', 0.25, 3],
      ])
        forgeHabitatAppearance[arr][i] = cl(q[key], a, b, 1);
      if (forgeHabitatAppearanceUniforms) {
        forgeHabitatAppearanceUniforms[
          slot === 'rock' ? 'rock' : slot === 'fines' ? 'fines' : slot === 'gravel' ? 'gravel' : 'ice'
        ].value.set(...col);
        for (const k of [
          'slotScale',
          'slotContrast',
          'slotVariation',
          'slotRelief',
          'slotRoughness',
          'slotDetail',
        ])
          forgeHabitatAppearanceUniforms[k].value.set(...forgeHabitatAppearance[k]);
      }
      parent.postMessage(
        { source: 'ForgePlanetSim', type: 'materialSlot:applied', data: { ok: true, slot } },
        '*',
      );
    } catch (err) {
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'materialSlot:applied',
          data: { ok: false, error: String((err && err.message) || err) },
        },
        '*',
      );
    }
  });
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    if (m.type === 'habitatAppearance:get') {
      parent.postMessage(
        { source: 'ForgePlanetSim', type: 'habitatAppearance:state', data: { ...forgeHabitatAppearance } },
        '*',
      );
      return;
    }
    if (m.type === 'habitatAppearance:set') {
      const v = m.value || {},
        hex = (x) => {
          if (Array.isArray(x) && x.length === 3) return x.map(Number);
          if (typeof x !== 'string') return [1, 1, 1];
          const n = parseInt(x.replace('#', ''), 16);
          return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
        };
      for (const k of ['rockColor', 'finesColor', 'gravelColor', 'iceColor'])
        if (v[k] != null) forgeHabitatAppearance[k] = hex(v[k]);
      for (const k of ['rockWeight', 'finesWeight', 'gravelWeight', 'iceWeight', 'detailStrength'])
        if (v[k] != null) forgeHabitatAppearance[k] = C.clamp(Number(v[k]), 0, 2);
      if (forgeHabitatAppearanceUniforms) {
        forgeHabitatAppearanceUniforms.rock.value.set(...forgeHabitatAppearance.rockColor);
        forgeHabitatAppearanceUniforms.fines.value.set(...forgeHabitatAppearance.finesColor);
        forgeHabitatAppearanceUniforms.gravel.value.set(...forgeHabitatAppearance.gravelColor);
        forgeHabitatAppearanceUniforms.ice.value.set(...forgeHabitatAppearance.iceColor);
        forgeHabitatAppearanceUniforms.weight.value.set(
          forgeHabitatAppearance.rockWeight,
          forgeHabitatAppearance.finesWeight,
          forgeHabitatAppearance.gravelWeight,
          forgeHabitatAppearance.iceWeight,
        );
        forgeHabitatAppearanceUniforms.detail.value = forgeHabitatAppearance.detailStrength;
      }
      parent.postMessage(
        { source: 'ForgePlanetSim', type: 'habitatAppearance:state', data: { ...forgeHabitatAppearance } },
        '*',
      );
    }
  });
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    if (m.type === 'biomeRules:get') {
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'biomeRules:state',
          data: { rules: ForgeBiomeResolver.rules, revision: ForgeBiomeResolver.revision },
        },
        '*',
      );
      return;
    }
    if (m.type === 'biomeRules:set') {
      try {
        ForgeBiomeResolver.setRules((m.value && m.value.rules) || []);
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'biomeRules:written',
            data: { ok: true, rules: ForgeBiomeResolver.rules, revision: ForgeBiomeResolver.revision },
          },
          '*',
        );
      } catch (err) {
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'biomeRules:written',
            data: { ok: false, error: String((err && err.message) || err) },
          },
          '*',
        );
      }
    }
  });
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    if (m.type === 'geology:get') {
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'geology:state',
          data: {
            profile: planet.profile,
            fields: C.fields.filter(
              (f) =>
                ['Geologie', 'Oberfläche', 'Prozesse', 'Material', 'Transport'].includes(f.group) ||
                [
                  'regime',
                  'strain',
                  'crustThicknessM',
                  'heatFluxWm2',
                  'lavaThicknessM',
                  'impactCount',
                  'surfaceAgeMa',
                  'renewalAgeMa',
                  'regolithM',
                  'sedimentM',
                  'grainM',
                  'windSpeedMs',
                  'channelDepthM',
                ].includes(f.key),
            ),
          },
        },
        '*',
      );
      return;
    }
    if (m.type === 'regions:get') {
      try {
        const d = C.geographic(lat, lon),
          s = surfaceSample(d),
          basis = C.tangent(d),
          R = planet.profile.radiusM,
          e = surfaceSample(C.normalize(d.map((v, i) => v + (basis.east[i] * 24) / R))),
          n = surfaceSample(C.normalize(d.map((v, i) => v + (basis.north[i] * 24) / R))),
          slope =
            1 - 1 / Math.sqrt(1 + ((e.heightM - s.heightM) / 24) ** 2 + ((n.heightM - s.heightM) / 24) ** 2),
          h = PlanetSimLandscape.habitat(planet.profile, s, slope),
          resolved = ForgeBiomeResolver.resolve(planet.profile, s, slope);
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'regions:state',
            data: {
              domain: s.domain,
              biome: s.biome,
              landform: s.forgeRegionName || s.landform,
              forgeRegion: s.forgeRegion || null,
              geoProvince: s.geoProvince || null,
              provinceId: s.provinceId,
              mountainM: s.mountainM,
              valleyM: s.valleyM,
              plainM: s.plainM,
              orogenyM: s.orogenyM,
              riftM: s.riftM,
              convergenceWeight: s.convergenceWeight,
              extensionWeight: s.extensionWeight,
              structureWeight: s.structureWeight,
              sedimentM: s.sedimentM,
              lavaM: s.lavaM,
              regolithM: s.regolithM,
              coverM: s.coverM,
              ejectaM: s.ejectaM,
              volatileIceM: s.volatileIceM,
              temperatureK: s.temperatureK,
              slope,
              habitat: {
                name: h.name,
                weights: h.weights,
                density: h.density,
                fractured: h.fractured,
                ice: h.ice,
                steep: h.steep,
                wet: h.wet,
                submerged: h.submerged,
              },
              resolvedWeights: resolved.weights,
              resolverRevision: resolved.resolverRevision,
            },
          },
          '*',
        );
      } catch (err) {
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'regions:state',
            data: { error: String((err && err.message) || err) },
          },
          '*',
        );
      }
    }
  });
  function dynamicGeologicalClassState(region, level, parent = null, ctx = null) {
    const rt = PlanetBuilderRuntime,
      sp = rt.scientificPlanet || {},
      pot = rt.contract?.potential || {},
      c = sp.composition || {},
      b = sp.body || {},
      i = sp.interior || {},
      sh = sp.shell || {},
      th = sp.thermal || {},
      d = sp.derived || {},
      cl = (x, a = 0, z = 1) => Math.max(a, Math.min(z, Number(x) || 0)),
      hash = (x) => {
        let h = 2166136261;
        for (const k of String(x || '')) h = Math.imul(h ^ k.charCodeAt(0), 16777619);
        return (h >>> 0) / 4294967295;
      },
      j = (hash((region?.id || region?.archetypeId || '') + '|' + (sp.generator?.seed || 0)) - 0.5) * 2,
      grav = cl((Number(d.gravityMs2) || 9.81) / 16, 0, 1),
      heat = cl((Number(i.surfaceHeatFluxWm2) || 0) / 0.25),
      shell = cl(
        (Number(sh.mechanicalThicknessM) || 50000) / Math.max(1, (Number(b.radiusM) || 6371000) * 0.08),
      ),
      ice = cl(c.iceFraction),
      vol = cl(c.volatileFraction),
      temp = cl(((Number(th.meanSurfaceTemperatureK) || 250) - 80) / 500),
      tect = cl(pot.tectonics?.deformationPotential ?? pot.interior?.deformationPotential ?? 0.35),
      comp = cl(pot.tectonics?.compressionPotential),
      ext = cl(pot.tectonics?.extensionPotential),
      thermal = cl(pot.volcanism?.thermalActivityPotential ?? heat),
      impact = cl(pot.impacts?.impactPreservationPotential),
      mobility = cl(pot.transport?.materialMobilityPotential ?? vol),
      parentRel = parent?.reliefScale ?? 1,
      parentRug = parent?.ruggedness ?? 0.5;
    let reliefScale = cl(
        (0.42 + 0.55 * tect + 0.28 * thermal + 0.18 * impact - 0.24 * grav + 0.16 * j) * parentRel,
        0.12,
        1.55,
      ),
      ruggedness = cl(
        (0.24 + 0.42 * tect + 0.25 * thermal + 0.16 * impact + 0.1 * j) * (0.72 + 0.45 * parentRug),
        0.08,
        1,
      ),
      widthScale = cl(0.72 + 0.35 * shell - 0.22 * tect + 0.18 * j, 0.28, 1.35),
      depressionScale = cl(
        0.28 + 0.46 * ext + 0.24 * impact + 0.26 * mobility - 0.12 * thermal + 0.12 * j,
        0.08,
        1.25,
      ),
      sedimentPotential = cl(0.16 + 0.58 * mobility + 0.2 * vol - 0.22 * thermal + 0.1 * j),
      cryogenicScale = cl(0.08 + 0.72 * ice * (1 - temp) + 0.2 * vol),
      volcanicScale = cl(0.08 + 0.76 * thermal * (1 - ice * 0.45)),
      compressionScale = cl(0.1 + 0.78 * comp),
      extensionScale = cl(0.1 + 0.78 * ext);
    if (level === 1) {
      reliefScale = cl(reliefScale * (0.68 + 0.45 * parentRel), 0.08, 1.5);
      ruggedness = cl(ruggedness * (0.7 + 0.42 * parentRug), 0.06, 1);
      widthScale = cl(widthScale * (0.75 + 0.35 * (parent?.widthScale ?? 1)), 0.22, 1.5);
      depressionScale = cl(depressionScale * (0.72 + 0.42 * (parent?.depressionScale ?? 0.4)), 0.06, 1.4);
    }
    if (level === 2) {
      const interior = cl(ctx?.interiorWeight ?? 0.5),
        edge = cl(ctx?.edgeWeight ?? 0.5),
        elev = cl(ctx?.localElevationPotential ?? 0.5),
        dep = cl(ctx?.localDepressionPotential ?? 0.5);
      reliefScale = cl(
        reliefScale * (0.48 + 0.48 * (parent?.reliefScale ?? 1)) * (0.6 + 0.5 * elev),
        0.05,
        1.45,
      );
      ruggedness = cl(ruggedness * (0.55 + 0.45 * edge + 0.25 * (parent?.ruggedness ?? 0.5)), 0.04, 1);
      widthScale = cl(widthScale * (0.55 + 0.55 * interior), 0.18, 1.4);
      depressionScale = cl(depressionScale * (0.55 + 0.55 * dep + 0.18 * edge), 0.04, 1.4);
      sedimentPotential = cl(sedimentPotential * (0.55 + 0.7 * dep));
    }
    return Object.freeze({
      version: 'P4.6D-2.4',
      level,
      reliefScale,
      ruggedness,
      widthScale,
      depressionScale,
      sedimentPotential,
      cryogenicScale,
      volcanicScale,
      compressionScale,
      extensionScale,
      planetDrivers: Object.freeze({
        gravity: grav,
        heat,
        shell,
        ice,
        volatile: vol,
        temperature: temp,
        tectonic: tect,
        impact,
        mobility,
      }),
    });
  }
  function nativeL2Resolve(direction) {
    const rt = PlanetBuilderRuntime,
      d = (() => {
        const q = Math.hypot(...direction) || 1;
        return direction.map((v) => v / q);
      })(),
      domains = rt.domains,
      provinces = rt.provinces,
      potential = rt.contract?.potential || {};
    if (!domains?.instances?.length || !provinces?.instances?.length) return null;
    const c = (v) => Math.max(0, Math.min(1, Number(v) || 0)),
      dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
      scoreRegion = (x) => {
        const dist = Math.acos(Math.max(-1, Math.min(1, dot(d, x.centerDirection)))) / Math.PI,
          scale = Math.max(0.05, Number(x.scale) || 0.2),
          core = Math.max(0, 1 - dist / scale),
          axis = Math.abs(dot(d, x.axisDirection || [1, 0, 0])),
          shape =
            x.shape === 'belt'
              ? 0.2 * (1 - axis)
              : x.shape === 'linear' || x.shape === 'branching'
                ? 0.14 * (1 - axis)
                : 0;
        return Math.max(0.000001, (core + shape) * (Number(x.weight) || 1));
      };
    const dr = domains.instances
        .map((x) => ({ x, score: scoreRegion(x) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3),
      ds = dr.reduce((q, x) => q + x.score, 0) || 1,
      domainWeights = dr.map((x) => {
        const dynamicClass = dynamicGeologicalClassState(x.x, 0);
        return {
          id: x.x.id,
          archetypeId: x.x.archetypeId,
          weight: x.score / ds,
          region: { ...x.x, dynamicClass },
          dynamicClass,
        };
      });
    if (!domainWeights.length) return null;
    let provinceRows = [];
    for (const dw of domainWeights) {
      for (const x of provinces.instances.filter((p) => p.parentDomainId === dw.id)) {
        provinceRows.push({ x, score: scoreRegion(x) * dw.weight });
      }
    }
    provinceRows.sort((a, b) => b.score - a.score);
    provinceRows = provinceRows.slice(0, 5);
    const psum = provinceRows.reduce((q, x) => q + x.score, 0) || 1,
      provinceWeights = provinceRows.map((x) => {
        const pd = domainWeights.find((d) => d.id === x.x.parentDomainId),
          dynamicClass = dynamicGeologicalClassState(x.x, 1, pd?.dynamicClass);
        return {
          id: x.x.id,
          archetypeId: x.x.archetypeId,
          parentDomainId: x.x.parentDomainId,
          weight: x.score / psum,
          region: { ...x.x, dynamicClass },
          dynamicClass,
        };
      });
    if (!provinceWeights.length) return null;
    const idsByParent = {
        StableCrustDomain: ['InteriorPlain', 'MarginScarp', 'FracturedZone'],
        OrogenicDomain: ['AxialHighland', 'FlankSlope', 'IntermontaneBasin'],
        ExtensionalDomain: ['RiftAxis', 'RiftShoulder', 'FaultBlock'],
        ImpactDomain: ['CraterFloor', 'CraterRim', 'EjectaApron'],
        VolcanicDomain: ['VentComplex', 'LavaField', 'VolcanicApron'],
        SedimentaryDomain: ['BasinFloor', 'DepositionalPlain', 'ErosionalMargin'],
        CryosphereDomain: ['IceInterior', 'FractureBand', 'SublimationMargin'],
      },
      localRows = [];
    for (const pw of provinceWeights) {
      const province = pw.region,
        dotc = Math.max(-1, Math.min(1, dot(d, province.centerDirection))),
        dist = c(Math.acos(dotc) / Math.PI / Math.max(0.04, province.scale || 0.2)),
        axis = Math.abs(dot(d, province.axisDirection || [1, 0, 0])),
        seed = province.seed >>> 0,
        phase = (seed % 100000) * 0.000062831853,
        elev = c(
          0.5 +
            0.28 * Math.sin(d[0] * 3.1 + d[1] * 2.3 + d[2] * 2.7 + phase) +
            0.14 * Math.sin(d[0] * 7.2 - d[1] * 5.1 + d[2] * 4.4 + phase * 0.37),
        ),
        dep = c(
          0.5 +
            0.26 * Math.sin(d[0] * 2.6 - d[1] * 3.4 + d[2] * 2.1 + phase + 2.1) +
            0.12 * Math.sin(d[0] * 6.4 + d[1] * 4.8 - d[2] * 5.5 + phase * 0.53),
        ),
        ctx = {
          centerDirection: province.centerDirection,
          normalizedDistanceToCenter: dist,
          normalizedDistanceToBoundary: c(1 - dist),
          axisCoordinate: axis * 2 - 1,
          crossAxisCoordinate: 1 - axis,
          interiorWeight: c(1 - dist),
          edgeWeight: dist,
          localElevationPotential: elev,
          localDepressionPotential: dep,
        },
        parent = String(province.archetypeId || ''),
        domain = domainWeights.find((x) => x.id === province.parentDomainId)?.region,
        candidates = idsByParent[parent] ||
          idsByParent[String(domain?.archetypeId || '')] || [
            'LocalInterior',
            'LocalMargin',
            'LocalTransition',
          ],
        parentDyn =
          pw.dynamicClass ||
          dynamicGeologicalClassState(
            province,
            1,
            domainWeights.find((x) => x.id === province.parentDomainId)?.dynamicClass,
          ),
        ws = [
          c(ctx.interiorWeight * (0.42 + 0.35 * elev + 0.23 * parentDyn.reliefScale)),
          c(ctx.edgeWeight * (0.32 + 0.38 * Math.abs(ctx.axisCoordinate) + 0.3 * parentDyn.ruggedness)),
          c(
            (1 - Math.abs(0.5 - dist) * 2) * (0.52 + 0.28 * parentDyn.widthScale) +
              dep * (0.16 + 0.3 * parentDyn.depressionScale),
          ),
        ],
        total = ws.reduce((q, v) => q + v, 0) || 1;
      for (let i = 0; i < candidates.length; i++)
        localRows.push({
          id: candidates[i],
          name: candidates[i],
          weight: (pw.weight * (ws[i] || 0)) / total,
          parentProvinceId: province.id,
          parentArchetypeId: province.archetypeId,
          localContext: ctx,
        });
    }
    localRows.sort((a, b) => b.weight - a.weight);
    const topLocal = localRows.slice(0, 7),
      ls = topLocal.reduce((q, x) => q + x.weight, 0) || 1,
      localWeights = topLocal.map((x) => {
        const pp = provinceWeights.find((p) => p.id === x.parentProvinceId),
          dynamicClass = dynamicGeologicalClassState(x, 2, pp?.dynamicClass, x.localContext);
        return { ...x, weight: x.weight / ls, dynamicClass };
      }),
      dominant = localWeights[0];
    return {
      version: 2,
      domain: { dominant: domainWeights[0].region, weights: domainWeights },
      majorProvince: { dominant: provinceWeights[0].region, weights: provinceWeights },
      localRegion: {
        version: 2,
        parentProvinceId: dominant?.parentProvinceId || null,
        parentArchetypeId: dominant?.parentArchetypeId || null,
        localContext: dominant?.localContext || {},
        dominant: {
          id: dominant?.id || 'BuilderLocal',
          name: dominant?.name || dominant?.id || 'Builder Local',
        },
        weights: localWeights,
        shape: provinceWeights[0].region?.shape || 'weighted',
      },
      potential,
    };
  }

  function nativeL2Macro(local, base) {
    if (!local?.dominant) return null;
    const c = (v) => Math.max(0, Math.min(1, Number(v) || 0)),
      ctx = local.localContext || {},
      id = String(local.dominant.id),
      edge = c(ctx.edgeWeight),
      inside = c(ctx.interiorWeight),
      elev = c(ctx.localElevationPotential),
      dep = c(ctx.localDepressionPotential),
      m = {
        heightCharacter: c(0.28 + 0.5 * elev - 0.18 * dep),
        ruggedness: c(0.22 + 0.48 * edge + 0.22 * Math.abs(ctx.axisCoordinate || 0)),
        regionScale: c(0.28 + 0.5 * inside),
        density: c(0.35 + 0.45 * inside),
        valleyCharacter: c(0.18 + 0.58 * dep),
        maturity: c(0.35 + 0.5 * inside),
        sedimentMobility: c(0.2 + 0.55 * dep),
        tectonicActivity: c(0.18 + 0.62 * edge),
        volcanicActivity: c(base?.volcanicActivity || 0),
        impactCharacter: c(base?.impactCharacter || 0),
        hydrology: c(0.12 + 0.5 * dep),
        transitionWidth: c(0.12 + 0.28 * edge),
      };
    if (/Rift|Fault|Fracture/i.test(id)) {
      m.tectonicActivity = c(m.tectonicActivity + 0.28);
      m.valleyCharacter = c(m.valleyCharacter + 0.24);
    }
    if (/Highland|Rim|Shoulder|Scarp/i.test(id)) {
      m.heightCharacter = c(m.heightCharacter + 0.25);
      m.ruggedness = c(m.ruggedness + 0.22);
    }
    if (/Floor|Basin|Plain/i.test(id)) {
      m.heightCharacter = c(m.heightCharacter - 0.18);
      m.sedimentMobility = c(m.sedimentMobility + 0.26);
    }
    return m;
  }
  function blendNativeL2Macro(local, base) {
    if (!local?.weights?.length) return null;
    const keys = [
        'heightCharacter',
        'ruggedness',
        'regionScale',
        'density',
        'valleyCharacter',
        'maturity',
        'sedimentMobility',
        'tectonicActivity',
        'volcanicActivity',
        'impactCharacter',
        'hydrology',
        'transitionWidth',
      ],
      sum = local.weights.reduce((a, x) => a + Math.max(0, Number(x.weight) || 0), 0) || 1,
      out = Object.fromEntries(keys.map((k) => [k, 0]));
    for (const w of local.weights) {
      const q = Math.max(0, Number(w.weight) || 0) / sum,
        m = nativeL2Macro({ ...local, dominant: { id: w.id, name: w.name || w.id } }, base);
      if (!m) continue;
      for (const k of keys) out[k] += q * (Number(m[k]) || 0);
    }
    out.transitionWidth = Math.max(0.18, out.transitionWidth);
    return out;
  }
  function applyWeightedRegionalGeometry(sample, macro, local, profile) {
    if (!macro) return sample;
    const c = (v) => Math.max(0, Math.min(1, Number(v) || 0)),
      mix = (a, b, t) => a + (b - a) * t,
      rel = Math.max(1, profile.reliefM || 1),
      transition = c(Math.max(0.18, macro.transitionWidth)),
      edge = c(local?.localContext?.edgeWeight),
      interior = c(local?.localContext?.interiorWeight),
      blend = 0.42 + 0.38 * transition,
      uplift = (c(macro.heightCharacter) - 0.5) * 2,
      depression = (c(macro.valleyCharacter) - 0.5) * 2,
      fracture = c(macro.tectonicActivity),
      sediment = c(macro.sedimentMobility),
      volcanic = c(macro.volcanicActivity),
      rugged = c(macro.ruggedness),
      offsetLimit = Math.min(rel * 0.055, Math.max(45, (profile.radiusM || 1) * 0.00018)),
      rawOffset =
        (uplift * Math.max(0, interior * 0.75 + edge * 0.25) -
          Math.max(0, depression) * (0.35 + 0.65 * interior)) *
        offsetLimit *
        0.55,
      boundedOffset = Math.tanh(rawOffset / Math.max(1, offsetLimit)) * offsetLimit;
    const mountainM =
        (sample.mountainM || 0) * mix(0.94, 1.08, c(Math.max(0, uplift))) * blend +
        (sample.mountainM || 0) * (1 - blend),
      valleyM =
        (sample.valleyM || 0) * mix(0.95, 1.08, c(Math.max(0, depression))) * blend +
        (sample.valleyM || 0) * (1 - blend),
      riftM = (sample.riftM || 0) * mix(0.96, 1.08, fracture) * blend + (sample.riftM || 0) * (1 - blend),
      orogenyM =
        (sample.orogenyM || 0) * mix(0.96, 1.07, fracture * c(Math.max(0, uplift))) * blend +
        (sample.orogenyM || 0) * (1 - blend),
      lavaM = Math.max(0, (sample.lavaM || 0) * mix(0.96, 1.08, volcanic)),
      sedimentM = Math.max(0, (sample.sedimentM || 0) * mix(0.95, 1.1, sediment)),
      roughnessRegional = mix(0.97, 1.05, rugged);
    return {
      ...sample,
      heightM: (sample.heightM || 0) + boundedOffset,
      mountainM,
      valleyM,
      riftM,
      orogenyM,
      lavaM,
      sedimentM,
      regionalRoughnessFactor: roughnessRegional,
      regionalOffsetM: boundedOffset,
      blendedGeologyMacro: macro,
      regionalInfluence: {
        uplift: c(Math.max(0, uplift)),
        depression: c(Math.max(0, depression)),
        fracture,
        sedimentFill: sediment,
        volcanicCover: volcanic,
        erosionResistance: c(1 - sediment),
        transitionWidth: transition,
      },
      weightedRegionalGeometry: 'P4.6B-3.2',
    };
  }
  globalThis.__ForgeBlendNativeL2Macro = blendNativeL2Macro;
  globalThis.__ForgeApplyWeightedRegionalGeometry = applyWeightedRegionalGeometry;
  globalThis.__ForgeNativeL2Resolve = nativeL2Resolve;
  globalThis.__ForgeNativeL2Macro = nativeL2Macro;
  function deriveScientificProcessState(scientific) {
    const b = scientific.body || {},
      c = scientific.composition || {},
      i = scientific.interior || {},
      sh = scientific.shell || {},
      at = scientific.atmosphere || {},
      v = scientific.volatiles || {},
      th = scientific.thermal || {},
      d = scientific.derived || {},
      cl = (x, a = 0, z = 1) => Math.max(a, Math.min(z, Number(x) || 0)),
      R = 6371000,
      M = 5.9722e24;
    const radius = Math.max(1, Number(b.radiusM) || R),
      mass = Math.max(1, Number(d.massKg) || M),
      g = Math.max(0.01, Number(d.gravityMs2) || 9.81),
      gE = g / 9.80665,
      rE = radius / R,
      mE = mass / M,
      age = cl((b.ageMa || 4500) / 13200),
      heat = cl((i.surfaceHeatFluxWm2 || 0) / 0.25),
      shell = cl((sh.mechanicalThicknessM || 50000) / (radius * 0.15)),
      diff = cl(i.differentiation),
      metal = cl(c.metalFraction),
      silicate = cl(c.silicateFraction),
      ice = cl(c.iceFraction),
      volatile = cl(c.volatileFraction),
      pressure = Math.max(0, Number(at.surfacePressurePa) || 0),
      pressureN = cl(Math.log10(pressure + 1) / 7.78),
      rotationH = Math.max(0.1, (Number(b.rotationPeriodS) || 86400) / 3600),
      tilt = cl((b.axialTiltDeg || 0) / 180),
      gravityRelief = 1 / Math.sqrt(Math.max(0.15, gE)),
      shellSupport = 0.55 + 0.75 * shell,
      reliefPotential = cl(
        (0.22 + 0.48 * heat + 0.18 * diff + 0.12 * (1 - age)) * gravityRelief * shellSupport,
        0,
        2.5,
      ),
      mountainHeightLimitM = Math.min(
        radius * 0.025,
        42000,
        Math.max(250, radius * 0.0065 * reliefPotential),
      ),
      tectonicActivity = cl(heat * 0.54 + (1 - shell) * 0.23 + diff * 0.15 + (1 - age) * 0.08),
      extensionBias = cl((1 - shell) * 0.62 + heat * 0.28),
      compressionBias = cl(shell * 0.38 + diff * 0.34 + gE * 0.12),
      stableCrustBias = cl(age * 0.48 + shell * 0.38 - heat * 0.32),
      volcanicActivity = cl(heat * 0.7 + silicate * 0.18 + (1 - age) * 0.12),
      cryovolcanism = cl(ice * 0.56 + volatile * 0.32 + heat * 0.3),
      resurfacingFraction = cl(volcanicActivity * 0.55 + cryovolcanism * 0.3),
      craterDensity = cl(age * (1 - resurfacingFraction * 0.82) * (1 - pressureN * 0.34)),
      craterDepthScale = cl(gravityRelief * (1 - ice * 0.28) + 0.12, 0.15, 2),
      aeolianStrength = cl(pressureN * (0.35 + 0.65 * volatile)),
      fluvialStrength = cl(volatile * pressureN * cl((th.meanSurfaceTemperatureK - 240) / 80)),
      glacialStrength = cl(ice * cl((285 - (th.meanSurfaceTemperatureK || 250)) / 90)),
      sedimentMobility = cl(aeolianStrength * 0.4 + fluvialStrength * 0.42 + glacialStrength * 0.18),
      fractureDensity = cl(tectonicActivity * 0.58 + cryovolcanism * 0.26 + (1 - shell) * 0.16),
      provinceScale = cl(0.25 + 0.42 * shell + 0.18 * rE, 0.18, 1),
      zonalStrength = cl(1 - Math.log10(rotationH + 1) / 3.4),
      polarAsymmetry = cl(tilt),
      iceLatitudeBias = cl(ice * (0.35 + 0.65 * tilt));
    return Object.freeze({
      version: 'P4.6B-2',
      inputs: {
        radiusM: radius,
        massKg: mass,
        gravityMs2: g,
        ageMa: Number(b.ageMa) || 0,
        heatFluxWm2: Number(i.surfaceHeatFluxWm2) || 0,
        shellThicknessM: Number(sh.mechanicalThicknessM) || 0,
        metalFraction: metal,
        silicateFraction: silicate,
        iceFraction: ice,
        volatileFraction: volatile,
        rotationPeriodS: Number(b.rotationPeriodS) || 0,
        axialTiltDeg: Number(b.axialTiltDeg) || 0,
      },
      body: {
        radiusEarth: rE,
        massEarth: mE,
        gravityEarth: gE,
        reliefPotential,
        mountainHeightLimitM,
        basinDepthLimitM: mountainHeightLimitM * 0.72,
        featureScaleM: radius * provinceScale * 0.22,
      },
      tectonics: {
        activity: tectonicActivity,
        extensionBias,
        compressionBias,
        stableCrustBias,
        fractureDensity,
        provinceScale,
      },
      volcanism: {
        activity: volcanicActivity,
        centerCount: Math.round(volcanicActivity * 22),
        lavaScale: 0.3 + volcanicActivity * 1.7,
        resurfacingFraction,
        cryovolcanism,
      },
      impacts: {
        retainedCraterDensity: craterDensity,
        largeBasinCount: Math.round(craterDensity * (2 + 6 * rE)),
        craterDepthScale,
        erosionSurvival: cl(1 - sedimentMobility * 0.55),
      },
      erosion: {
        aeolianStrength,
        fluvialStrength,
        glacialStrength,
        sedimentMobility,
        channelProbability: fluvialStrength,
        basinFillRate: sedimentMobility * 0.7,
        smoothingStrength: cl(sedimentMobility * 0.6 + ice * 0.15),
      },
      cryology: {
        iceShellFraction: ice,
        brittleIceStrength: cl(ice * (1 - heat * 0.45)),
        viscousRelaxation: cl(ice * (0.25 + heat * 0.65)),
        fractureActivity: fractureDensity,
        sublimationStrength: cl(
          ice * (1 - pressureN) * cl(((th.meanSurfaceTemperatureK || 250) - 150) / 180),
        ),
        cryovolcanism,
        polarConcentration: iceLatitudeBias,
      },
      climate: { zonalStrength, polarAsymmetry, iceLatitudeBias, pressureNormalized: pressureN },
      materials: {
        metal,
        silicate,
        ice,
        volatile,
        mafic: cl(sh.maficFraction),
        oxidation: cl(sh.oxidationState),
        maturity: age,
        temperatureK: Number(th.meanSurfaceTemperatureK) || 250,
        wetness: fluvialStrength,
        frost: glacialStrength,
      },
      consumers: {
        createPlanet: true,
        terrainNative: true,
        planetSample: true,
        materials: true,
        appearanceWorker: true,
        renderer: true,
        climate: true,
        tectonicBias: true,
        featureScale: true,
        largeBasins: true,
      },
    });
  }
  function scientificProcessConsumerMatrix(ps) {
    return {
      featureScaleM: { value: ps?.body?.featureScaleM, consumer: 'craterScales' },
      largeBasinCount: { value: ps?.impacts?.largeBasinCount, consumer: 'explicit craters' },
      compressionBias: { value: ps?.tectonics?.compressionBias, consumer: 'orogenyM' },
      extensionBias: { value: ps?.tectonics?.extensionBias, consumer: 'riftM/valleyM' },
      stableCrustBias: { value: ps?.tectonics?.stableCrustBias, consumer: 'provinceScale/process state' },
      zonalStrength: { value: ps?.climate?.zonalStrength, consumer: 'temperatureK/heightM' },
      polarAsymmetry: { value: ps?.climate?.polarAsymmetry, consumer: 'seasonal temperature' },
      iceLatitudeBias: { value: ps?.climate?.iceLatitudeBias, consumer: 'volatileIceM/frost' },
      sublimationStrength: { value: ps?.cryology?.sublimationStrength, consumer: 'volatileIceM' },
      brittleIceStrength: {
        value: ps?.cryology?.brittleIceStrength,
        consumer: 'riftM/ice ridge relief/smoothing resistance',
      },
      polarConcentration: {
        value: ps?.cryology?.polarConcentration,
        consumer: 'polar volatileIceM/frostPotential',
      },
      basinFillRate: { value: ps?.erosion?.basinFillRate, consumer: 'sedimentM' },
      materials: { value: ps?.materials, consumer: 'PlanetSimMaterials.color + appearance worker' },
    };
  }
  function nativeScientificProfile(scientific, seed) {
    const b = scientific.body || {},
      c = scientific.composition || {},
      i = scientific.interior || {},
      sh = scientific.shell || {},
      at = scientific.atmosphere || {},
      v = scientific.volatiles || {},
      th = scientific.thermal || {},
      d = scientific.derived || {},
      f = scientific.generator?.formationState || {},
      finite = (x, name) => {
        x = Number(x);
        if (!Number.isFinite(x)) throw Error('Scientific Body ' + name + ' ist ungültig');
        return x;
      },
      clamp = (x, a, z) => Math.max(a, Math.min(z, Number(x) || 0));
    const radiusM = finite(b.radiusM, 'Radius'),
      densityKgM3 = finite(b.bulkDensityKgM3, 'Dichte'),
      massKg = ((4 * Math.PI) / 3) * radiusM ** 3 * densityKgM3,
      gravityMs2 = (6.6743e-11 * massKg) / radiusM ** 2,
      escapeVelocityMs = Math.sqrt((2 * 6.6743e-11 * massKg) / radiusM),
      surfaceAreaM2 = 4 * Math.PI * radiusM ** 2;
    const rel = (a, z) => Math.abs(a - z) / Math.max(1, Math.abs(z)),
      derivedConsistency = {
        mass: rel(massKg, Number(d.massKg) || massKg),
        gravity: rel(gravityMs2, Number(d.gravityMs2) || gravityMs2),
        escapeVelocity: rel(escapeVelocityMs, Number(d.escapeVelocityMs) || escapeVelocityMs),
      };
    if (Math.max(...Object.values(derivedConsistency)) > 1e-9)
      throw Error('Scientific Body Authority inkonsistent: abgeleitete Körperdaten weichen ab');
    const pressure = Math.max(0, finite(at.surfacePressurePa ?? 0, 'Druck')),
      temp = finite(th.meanSurfaceTemperatureK, 'Temperatur'),
      heat = Math.max(0, finite(i.surfaceHeatFluxWm2, 'Wärmestrom')),
      ice = clamp(c.iceFraction, 0, 1),
      rock = clamp((c.silicateFraction || 0) + (c.metalFraction || 0), 0, 1),
      volatile = clamp(c.volatileFraction, 0, 1),
      age = Math.max(1, finite(b.ageMa, 'Alter')),
      active = clamp(heat / 0.25, 0, 1),
      impactLoss = clamp(f.impactDevolatilization, 0, 1),
      material = sh.surfaceMaterial || (ice > rock ? 'waterIce' : 'silicate'),
      regime =
        active > 0.7
          ? 'mixed'
          : sh.mechanicalThicknessM < radiusM * 0.018
            ? 'extension'
            : sh.oxidationState > 0.78
              ? 'compression'
              : 'stable';
    const profile = {
      scientificBodyAuthority: true,
      seed: Math.max(0, Math.min(2147483647, Math.trunc(seed || scientific.generator?.seed || 0))),
      radiusM,
      densityKgM3,
      bodyAgeMa: age,
      rotationPeriodS: finite(b.rotationPeriodS, 'Rotation'),
      axialTiltDeg: finite(b.axialTiltDeg, 'Achsneigung'),
      metalFraction: clamp(c.metalFraction, 0, 1),
      silicateFraction: clamp(c.silicateFraction, 0, 1),
      iceFraction: ice,
      volatileFraction: volatile,
      differentiation: clamp(i.differentiation, 0, 1),
      material,
      basaltFraction: material === 'silicate' ? clamp(sh.maficFraction, 0, 1) : 0,
      oxideFraction: material === 'silicate' ? clamp(sh.oxidationState, 0, 1) : 0,
      crustThicknessM: finite(sh.mechanicalThicknessM, 'Schalendicke'),
      regolithM: clamp((1 - active) * 90 + impactLoss * 80, 0, 200),
      meanTemperatureK: temp,
      thermalContrastK: finite(th.latitudinalContrastK, 'Temperaturkontrast'),
      pressurePa: pressure,
      gasMolarMass: pressure <= 0 ? 0.002 : Math.max(0.002, finite(at.meanMolarMassKgMol, 'Molmasse')),
      heatFluxWm2: heat,
      surfaceAgeMa: age,
      renewalAgeMa: Math.max(1, age * (1 - active * 0.96)),
      regime,
      strain: regime === 'stable' ? 0 : clamp(0.012 + active * 0.16, 0, 0.2),
      impactCount: Math.round(clamp((Math.min(age, 13200) / 13200) * 72 * (0.35 + impactLoss), 0, 96)),
      lavaThicknessM:
        material === 'silicate' ? clamp(active * 5000 * clamp(c.silicateFraction, 0, 1), 0, 5000) : 0,
      sedimentM: clamp((v.retainedFraction ?? volatile) * 160 * (pressure > 100 ? 1 : 0.15), 0, 200),
      windSpeedMs: pressure < 1 ? 0 : clamp(3 + Math.log10(pressure + 1) * 5, 0, 100),
      liquid: String(v.dominantLiquidClass || 'none'),
      volatileDepthM: clamp(v.globalEquivalentLayerM, 0, 10000),
      hydrosphereAuthority: 'P4.6E-2',
    };
    profile.iceProfileCompatibility =
      material === 'waterIce'
        ? { version: 'P4.6E-2.1', legacySilicateFieldsNormalized: true, scientificCompositionPreserved: true }
        : null;
    profile.__scientific = {
      version: 'P4.6B-1',
      processState: deriveScientificProcessState(scientific),
      bodyAuthority: {
        radiusM,
        densityKgM3,
        massKg,
        gravityMs2,
        escapeVelocityMs,
        surfaceAreaM2,
        derivedConsistency,
      },
      composition: { ...c },
      atmosphere: { ...at },
      thermal: { ...th },
      volatiles: { ...v },
      derived: { massKg, gravityMs2, escapeVelocityMs, surfaceAreaM2 },
      formationState: { ...f },
    };
    {
      const rep = [],
        P = profile.pressurePa,
        T = profile.meanTemperatureK,
        tbW = 1 / (1 / 373.15 - (8.314 / 40650) * Math.log(Math.max(1, P) / 101325)),
        tbC = 1 / (1 / 111.7 - (8.314 / 8190) * Math.log(Math.max(1, P) / 101325));
      if (profile.lavaThicknessM > 0 && profile.heatFluxWm2 < 0.02) {
        profile.lavaThicknessM = 0;
        rep.push('Lava: Wärmestrom < 0,02 W/m² → keine aktive Lavadecke');
      }
      if (profile.crustThicknessM > radiusM * 0.15) {
        profile.crustThicknessM = radiusM * 0.15;
        rep.push('Profil-Schalendicke auf 15 % des Radius begrenzt (Scientific-Wert bleibt erhalten)');
      }
      if (profile.liquid === 'water' && (P < 611.657 || T < 270 || T >= tbW)) {
        rep.push(
          'Wasser bei ' +
            Math.round(T) +
            ' K / ' +
            Math.round(P) +
            ' Pa nicht flüssig stabil → keine Oberflächenflüssigkeit',
        );
        profile.liquid = 'none';
      }
      if (profile.liquid === 'methane' && (P < 11700 || T < 90.7 || T >= tbC)) {
        rep.push(
          'Methan bei ' +
            Math.round(T) +
            ' K / ' +
            Math.round(P) +
            ' Pa nicht flüssig stabil → keine Oberflächenflüssigkeit',
        );
        profile.liquid = 'none';
      }
      if (profile.liquid !== 'none' && !(profile.volatileDepthM > 0)) {
        profile.liquid = 'none';
        rep.push('Flüssigkeit ohne Inventar → keine Oberflächenflüssigkeit');
      }
      if (profile.liquid === 'none') {
        profile.volatileDepthM = 0;
        profile.__scientific.volatiles = {
          ...profile.__scientific.volatiles,
          dominantLiquidClass: 'none',
          globalEquivalentLayerM: 0,
        };
      }
      profile.__scientific.adapterRepairs = rep;
    }
    profile.__scientific.regionAuthority =
      globalThis.PlanetRegionField && PlanetBuilderRuntime.domains?.instances?.length
        ? globalThis.PlanetRegionField.authorityFrom(scientific, PlanetBuilderRuntime, profile)
        : null;
    if (profile.__scientific.regionAuthority) {
      profile.__scientific.regionAuthority.liquid = profile.liquid;
      profile.__scientific.regionAuthority.gelM = profile.volatileDepthM;
    }
    return profile;
  }
  function applyNativeScientificEnvironment(scientific, profile) {
    const at = scientific.atmosphere || {},
      mix = at.composition || {},
      pressure = Math.max(0, profile.pressurePa),
      present = at.present !== false && pressure > 0.1,
      visual = pressure <= 0 ? 0 : Math.max(0, Math.min(1, Math.log10(pressure + 1) / 7.78)),
      el = document.getElementById('atmoEnabled');
    if (el) {
      el.checked = present;
      el.disabled = true;
      el.title = 'A8.3: Scientific Atmosphere Authority';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const model = window.ForgePlanetSimAtmosphereModel || (window.ForgePlanetSimAtmosphereModel = {});
    model.authority = 'scientific';
    model.readOnly = true;
    model.density = present ? visual * 3.2 : 0;
    model.rayleigh = present
      ? visual * Math.max(0.02, Math.min(4, (mix.N2 || 0) + (mix.H2 || 0) * 1.6 + (mix.H2O || 0) * 0.7))
      : 0;
    model.mie = present
      ? visual * Math.max(0.01, Math.min(4, (mix.CO2 || 0) * 0.8 + (mix.SO2 || 0) * 2 + (mix.CH4 || 0) * 0.9))
      : 0;
    model.haze = present
      ? visual * Math.max(0.01, Math.min(4, 0.15 + (mix.CH4 || 0) * 2.4 + (mix.SO2 || 0) * 1.8))
      : 0;
    model.absorption = present
      ? visual * Math.max(0, Math.min(4, (mix.CO2 || 0) + (mix.H2O || 0) * 0.8 + (mix.SO2 || 0) * 1.6))
      : 0;
    model.scaleHeight = present
      ? Math.max(0.05, Math.min(4, 0.028 / Math.max(0.002, profile.gasMolarMass)))
      : 1;
    PlanetBuilderRuntime.nativeProfile = profile;
    PlanetBuilderRuntime.scientificPlanet = scientific;
    PlanetBuilderRuntime.atmosphere = at;
    PlanetBuilderRuntime.volatiles = scientific.volatiles || {};
    PlanetBuilderRuntime.thermal = scientific.thermal || {};
    PlanetBuilderRuntime.formationState = scientific.generator?.formationState || null;
  }
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D' || m.type !== 'planetBuilder:scientific') return;
    try {
      if (isGas()) {
        $('bodyClass').value = 'rocky';
        switchBodyClass();
      }
      const a = m.value || {},
        scientific = a.scientificPlanet || a.p0 || {},
        profile = nativeScientificProfile(scientific, a.seed);
      applyNativeScientificEnvironment(scientific, profile);
      rebuild(profile, true);
      planet = Object.freeze({
        ...planet,
        nativeScientific: scientific,
        nativeP0: a.p0 || null,
        nativeL0: a.l0 || null,
      });
      $('planetName').textContent = 'Scientific Planet · ' + planet.profile.seed;
      $('planetInfo').textContent =
        'Radius ' +
        (planet.profile.radiusM / 1000).toLocaleString('de-DE') +
        ' km · ' +
        (planet.regionField ? 'R2-BU1 Bottom-up P0→L0→L1→L2→Biom' : 'Builder-Geologie');
      requestAppearanceMap();
      syncTerrainTextureUniforms();
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'planetBuilder:scientificWritten',
          data: {
            ok: true,
            requestId: m.requestId,
            seed: a.seed,
            profile: planet.profile,
            nativeScientific: true,
            scientificVersion: 'P4.6A-7',
            singlePhysicalBodyAuthority: true,
            scientificProcessCoupling: 'P4.6E-2',
            processConsumers: profile.__scientific?.processState?.consumers,
            authorityGuards: {
              profileSet: true,
              presetSet: true,
              profileReset: true,
              atmosphereSet: true,
              geologyDefinitionsSet: true,
            },
            geologyAuthority: PlanetBuilderRuntime.geologyAuthority,
            bodyAuthority: planet.profile.__scientific?.bodyAuthority,
            nativeL2EndToEnd: true,
            runtimeRevision: PlanetBuilderRuntime.revision,
            terrainRevision: topologyRevision,
            atmospherePresent: scientific.atmosphere?.present !== false && profile.pressurePa > 0.1,
            pressureClass: scientific.atmosphere?.pressureClass || null,
            composition: scientific.composition || null,
            environmentAudit: ForgeEnvironmentVisibilityAudit.last,
          },
        },
        '*',
      );
    } catch (err) {
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'planetBuilder:scientificWritten',
          data: { ok: false, requestId: m.requestId, error: String((err && err.message) || err) },
        },
        '*',
      );
    }
  });
  /* Planet Builder -> GasPlanetSim bridge. The catalogue (families, fields, limits) comes from GasPlanetSim1Core itself;
     every profile is validated by G.profile and built through the existing gas import path. */
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D') return;
    const reply = (type, data) => parent.postMessage({ source: 'ForgePlanetSim', type, data }, '*');
    if (m.type === 'planetBuilder:gasCatalog:get') {
      reply('planetBuilder:gasCatalog', {
        version: G.version,
        families: Object.fromEntries(
          Object.entries(G.families).map(([k, f]) => [
            k,
            {
              name: f.name,
              kind: f.kind,
              description: f.description || '',
              colourNote: f.colourNote || '',
              values: { ...f.values },
            },
          ]),
        ),
        fields: G.fields.map((f) => ({ ...f, options: f.options ? { ...f.options } : undefined })),
        current: isGas() ? exportGasProfile().profile : null,
      });
      return;
    }
    if (m.type !== 'planetBuilder:gas') return;
    starMode = false;
    if (window.__starSavedHud) {
      $('altitudeTitle').textContent = 'HÖHE / TIEFE RELATIV ZU 1 BAR';
      $('heightLabel').textContent = window.__starSavedHud[1];
      window.__starSavedHud = null;
    }
    try {
      const v = m.value || {},
        p =
          v.mode === 'apply'
            ? G.profile(v.profile || {})
            : G.generateProfile((Math.trunc(Number(v.seed)) || 0) & 0x7fffffff, v.type || 'random');
      importProfile({
        schema: 'helios.gasplanetsim1.profile',
        schemaVersion: 1,
        profile: { type: p.type, ...Object.fromEntries(G.fields.map((f) => [f.key, p[f.key]])) },
      });
      const q = gasPlanet.profile;
      $('planetName').textContent = (G.families[q.type]?.name || 'Gasplanet') + ' · ' + q.seed;
      reply('planetBuilder:gasWritten', {
        ok: true,
        requestId: m.requestId,
        profile: exportGasProfile().profile,
        derived: {
          kind: q.kind,
          gravityMs2: q.gravityMs2,
          meanDensityKgM3: q.meanDensityKgM3,
          scaleHeightM: q.scaleHeightM,
          jetCount: q.jetCount,
          metallicity: q.metallicity,
          cloudLayers: q.cloudLayers,
        },
      });
    } catch (err) {
      reply('planetBuilder:gasWritten', {
        ok: false,
        requestId: m.requestId,
        error: String((err && err.message) || err),
      });
    }
  });
  {
    const gasPost = () => {
      try {
        if (!isGas() || starMode) {
          parent.postMessage({ source: 'ForgePlanetSim', type: 'gas:state', data: { isGas: false } }, '*');
          return;
        }
        const p = gasPlanet.profile,
          A = gasPlanet.atmosphere,
          sim = gasView.summary(),
          col = [0.05, 0.1, 0.3, 1, 3, 10, 30].map((pb) => ({ pBar: pb, T: A.T(pb), zKm: A.zAt(pb) / 1000 }));
        parent.postMessage(
          {
            source: 'ForgePlanetSim',
            type: 'gas:state',
            data: {
              isGas: true,
              version: G.version,
              family: (G.families[p.type] || {}).name || p.type,
              profile: exportGasProfile().profile,
              fields: G.fields.map((f) => ({ ...f, options: f.options ? { ...f.options } : undefined })),
              derived: {
                kind: p.kind,
                gravityMs2: p.gravityMs2,
                scaleHeightM: p.scaleHeightM,
                meanDensityKgM3: p.meanDensityKgM3,
                jetCount: p.jetCount,
                metallicity: p.metallicity,
                cloudLayers: p.cloudLayers,
                allClouds: A.clouds.map((c) => ({ id: c.id, name: c.name, baseBar: c.baseBar })),
                column: col,
                eqWidthDeg: (A.jets.eqHalfWidthRad * 180) / Math.PI,
                tropopauseKm: A.shell.tropopauseM / 1000,
              },
              sim,
              stats: gasView.stats(),
              time: gasView.timeState(),
              debug: gasView.debugState(),
            },
          },
          '*',
        );
      } catch (e) {}
    };
    setInterval(gasPost, 1000);
    addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.source !== 'Forge3D') return;
      if (m.type === 'gas:get') {
        gasPost();
        return;
      }
      if (m.type === 'gas:reset') {
        if (isGas()) gasView.command('reset');
        gasPost();
        return;
      }
      if (m.type === 'gas:debug') {
        if (isGas()) gasView.setDebug(m.value || {});
        setTimeout(gasPost, 120);
        return;
      }
      if (m.type !== 'gas:set') return;
      try {
        if (!isGas()) throw Error('Kein Gasplanet aktiv');
        const v = m.value || {},
          f = G.fields.find((x) => x.key === v.key);
        if (!f || f.key === 'seed') throw Error('Unbekanntes Feld');
        const next = { ...exportGasProfile().profile };
        next[f.key] = f.options ? String(v.value) : Number(v.value);
        rebuildGas(G.profile(next), false);
        gasPost();
      } catch (err) {
        parent.postMessage(
          { source: 'ForgePlanetSim', type: 'gas:error', data: String((err && err.message) || err) },
          '*',
        );
      }
    });
  }
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D' || m.type !== 'geometryInfluence:get') return;
    parent.postMessage(
      {
        source: 'ForgePlanetSim',
        type: 'geometryInfluence:audit',
        data: globalThis.ForgeGeometryInfluenceAudit || null,
      },
      '*',
    );
  });
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D' || m.type !== 'environmentAudit:get') return;
    const leaves = typeof leafNodes === 'function' ? leafNodes() : [],
      waterMeshes = leaves.reduce((a, x) => a + (x.water ? 1 : 0), 0);
    parent.postMessage(
      {
        source: 'ForgePlanetSim',
        type: 'environmentAudit:state',
        data: {
          ...(ForgeEnvironmentVisibilityAudit.last || {}),
          stage: 'live',
          leafCount: leaves.length,
          waterMeshes,
          material: planet.profile.material,
          iceFraction: Number(planet.profile.iceFraction) || 0,
          liquidClass: planet.profile.liquid || 'none',
          globalEquivalentLayerM: Number(planet.profile.volatileDepthM) || 0,
          seaLevelM: Number(planet.profile.seaLevelM) || 0,
          estimatedLiquidCoverage: Number(planet.profile.estimatedLiquidCoverage) || 0,
          hydrosphereActive: !!planet.profile.water,
          mapMode: $('mapMode').value,
          terrainRevision: topologyRevision,
        },
      },
      '*',
    );
  });
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'Forge3D' || m.type !== 'profile:set') return;
    try {
      if (planet.nativeScientific || planet.profile?.scientificBodyAuthority)
        throw Error('A8.1: Scientific Planet Authority aktiv; profile:set darf den Körper nicht verändern');
      const patch = m.value || {},
        allowed = new Map(C.fields.map((f) => [f.key, f]));
      const next = { ...planet.profile, generatorVersion: 3 };
      for (const [key, value] of Object.entries(patch)) {
        const f = allowed.get(key);
        if (!f) continue;
        next[key] = f.options ? String(value) : Number(value);
      }
      rebuild(next, false);
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'profile:written',
          data: { ok: true, profile: planet.profile, recomputed: true, terrainRevision: topologyRevision },
        },
        '*',
      );
      setTimeout(() => window.postMessage({ source: 'Forge3D', type: 'surface:get' }, '*'), 0);
    } catch (err) {
      parent.postMessage(
        {
          source: 'ForgePlanetSim',
          type: 'profile:written',
          data: { ok: false, error: String((err && err.message) || err) },
        },
        '*',
      );
    }
  });
  let cameraGroundCache = null;
  function updateCamera() {
    const dir = C.geographic(lat, lon),
      basis = C.tangent(dir);
    altitude = C.clamp(altitude, 2, planet.profile.radiusM * 30);
    syncTerrainTextureUniforms();
    // Cache only the exact current ground point; planet identity invalidates it.
    if (
      !cameraGroundCache ||
      cameraGroundCache.planet !== planet ||
      cameraGroundCache.lat !== lat ||
      cameraGroundCache.lon !== lon
    )
      cameraGroundCache = { planet, lat, lon, radius: planet.profile.radiusM + surfaceHeight(dir) };
    cameraPosition = C.scale(dir, cameraGroundCache.radius + altitude);
    if (terrainFineOriginUniform)
      terrainFineOriginUniform.value.set(...cameraPosition.map((v) => ((v % 4096) + 4096) % 4096));
    // Keep near-ground texture coordinates precise without per-patch UV seams.
    if (terrainMetricOriginUniform)
      terrainMetricOriginUniform.value.set(...cameraPosition.map((v) => ((v % 65536) + 65536) % 65536));
    const forward = basis.north.map((v, i) => v * Math.cos(heading) + basis.east[i] * Math.sin(heading));
    const look = dir.map((v, i) => -v * Math.cos(tilt) + forward[i] * Math.sin(tilt));
    const up = dir.map((v, i) => v * Math.sin(tilt) + forward[i] * Math.cos(tilt));
    camera.position.set(0, 0, 0);
    camera.up.set(...up);
    camera.lookAt(...look);
    camera.near = Math.max(0.05, Math.min(10000, altitude * 0.002));
    camera.far = Math.max(planet.profile.radiusM * 4, altitude + planet.profile.radiusM * 3);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(matrix);
    const editorLighting = window.ForgePlanetSimLightingModel || {
      sunIntensity: 1,
      sunColor: '#ffffff',
      ambientIntensity: 1,
      mode: 'physical',
    };
    const sunlight = new T.Vector3(Math.cos(sunAngle), 0.32, Math.sin(sunAngle)).normalize();
    sun.target.position.set(...dir.map((v) => -v * altitude));
    sun.position.copy(sunlight).multiplyScalar(1200).add(sun.target.position);
    const optics = PlanetAtmoSim.profile(planet.profile);
    const editorAtmo = window.ForgePlanetSimAtmosphereModel || {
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
    };
    optics.betaR = optics.betaR.map(
      (v, i) =>
        v *
        editorAtmo.density *
        editorAtmo.rayleigh *
        [editorAtmo.rayleighR, editorAtmo.rayleighG, editorAtmo.rayleighB][i],
    );
    optics.betaM *= editorAtmo.density * editorAtmo.mie;
    optics.H *= editorAtmo.scaleHeight;
    optics.hazeH *= editorAtmo.haze;
    optics.absorb = optics.absorb.map(
      (v, i) => v * editorAtmo.absorption * [editorAtmo.absorbR, editorAtmo.absorbG, editorAtmo.absorbB][i],
    );
    optics.aerosol = optics.aerosol.map((v, i) =>
      Math.max(0, Math.min(1, v * [editorAtmo.aerosolR, editorAtmo.aerosolG, editorAtmo.aerosolB][i])),
    );
    optics.enabled =
      optics.enabled && $('atmoEnabled').checked && $('mapMode').value === 'natural' && !$('lod').checked;
    const thick = C.clamp(planet.profile.pressurePa / 2000000, 0, 1);
    sun.intensity = 2.7 * editorLighting.sunIntensity;
    const localDay = Math.max(0.12, C.dot(dir, [sunlight.x, sunlight.y, sunlight.z]));
    const airAltitude = Math.max(0, (cameraGroundCache.radius - planet.profile.radiusM) / 1000);
    const rayColumn = (optics.H * Math.exp(-airAltitude / optics.H)) / localDay,
      mieColumn = (optics.hazeH * Math.exp(-airAltitude / optics.hazeH)) / localDay;
    const illumination = optics.enabled
      ? optics.betaR.map((v, i) =>
          Math.max(0.12, Math.exp(-v * rayColumn - optics.betaM * optics.absorb[i] * mieColumn)),
        )
      : [1, 1, 1];
    if (editorLighting.mode === 'custom') {
      const tint = new T.Color(editorLighting.sunColor);
      const il = optics.enabled ? [1, 1, 1] : illumination;
      sun.color.setRGB(il[0] * tint.r, il[1] * tint.g, il[2] * tint.b);
    } else sun.color.setRGB(...(optics.enabled ? [1, 1, 1] : illumination));
    ambient.color.setRGB(
      ...(optics.enabled
        ? optics.aerosol.map((v, i) => v * 0.45 + [0.18, 0.25, 0.38][i] * 0.55)
        : [0.45, 0.48, 0.52]),
    );
    ambient.position.set(...dir);
    ambient.groundColor.copy(ambient.color);
    ambient.intensity = (optics.enabled ? 0.42 : 0.05) * editorLighting.ambientIntensity;
    renderer.setClearColor(new T.Color(0.0015, 0.0025, 0.004));
  }
  function resize() {
    const w = stage.clientWidth,
      h = stage.clientHeight,
      gasDpr = $('quality').value === 'eco' ? 0.65 : $('quality').value === 'high' ? 1 : 0.8;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isGas() ? gasDpr : quality.dpr));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  function zoom(factor) {
    if (isGas() && starMode && starState) {
      const SR = starState.profile.radiusM,
        lo = SR * 0.0004;
      if (factor < 1 && targetAltitude <= lo * 1.001) {
        targetAltitude = Math.max(-SR * 0.97, targetAltitude - Math.max(lo, Math.abs(targetAltitude) * 0.35));
      } else if (factor > 1 && targetAltitude < lo) {
        targetAltitude = Math.min(lo, targetAltitude + Math.max(lo, Math.abs(targetAltitude) * 0.35));
      } else
        targetAltitude = C.clamp(
          targetAltitude * factor,
          lo,
          Math.max(
            starState.profile.radiusM * 500,
            starState.profile.companion ? starState.profile.companion.separationAU * 1.496e11 * 4 : 0,
          ),
        );
    } else if (isGas()) {
      const step = Math.max(1200, gasPlanet.profile.scaleHeightM * 0.35, Math.abs(targetAltitude) * 0.65);
      targetAltitude = C.clamp(
        targetAltitude + Math.log(factor) * step,
        gasPlanet.profile.minAltitudeM,
        gasPlanet.profile.maxAltitudeM,
      );
    } else targetAltitude = C.clamp(targetAltitude * factor, 2, planet.profile.radiusM * 30);
  }
  function pan(dx, dy) {
    const range = isGas()
      ? Math.max(Math.abs(altitude), gasPlanet.profile.scaleHeightM * 0.45)
      : altitude + 15;
    const speed = C.clamp(range / activeRadius(), 0.0000003, 0.9) * 2.0;
    const north = (-dy / stage.clientHeight) * speed,
      east = (-dx / stage.clientHeight) * speed;
    const d = C.geographic(lat, lon),
      b = C.tangent(d);
    const n = north * Math.cos(heading) - east * Math.sin(heading),
      e = north * Math.sin(heading) + east * Math.cos(heading);
    const result = C.normalize(d.map((v, i) => v + b.north[i] * n + b.east[i] * e));
    lat = Math.asin(C.clamp(result[1], -1, 1));
    lon = Math.atan2(result[2], result[0]);
  }
  listen(canvas, 'contextmenu', (e) => e.preventDefault());
  listen(
    canvas,
    'wheel',
    (e) => {
      e.preventDefault();
      zoom(Math.exp(C.clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -150, 150) * 0.004));
    },
    { passive: false },
  );
  listen(canvas, 'pointerdown', (e) => {
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });
  });
  listen(canvas, 'pointermove', (e) => {
    const old = pointers.get(e.pointerId);
    if (!old) return;
    const prior = [...pointers.values()],
      distBefore = prior.length === 2 ? Math.hypot(prior[0].x - prior[1].x, prior[0].y - prior[1].y) : 0;
    const dx = e.clientX - old.x,
      dy = e.clientY - old.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: old.button });
    if (pointers.size === 2) {
      const p = [...pointers.values()],
        dist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      if (dist > 0 && distBefore > 0) zoom(distBefore / dist);
    } else if (old.button === 2 || e.shiftKey) {
      heading -= dx * 0.004;
      tilt = C.clamp(tilt + dy * 0.004, 0, ((isGas() ? 165 : 88) * Math.PI) / 180);
      $('tilt').value = (tilt * 180) / Math.PI;
    } else pan(dx, dy);
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'])
    listen(canvas, ev, (e) => pointers.delete(e.pointerId));
  listen(canvas, 'keydown', (e) => {
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd', '+', '-', '='].includes(e.key)
    ) {
      keys.add(e.key);
      e.preventDefault();
    }
  });
  listen(window, 'keyup', (e) => keys.delete(e.key));
  listen(window, 'blur', () => {
    keys.clear();
    pointers.clear();
  });
  listen(canvas, 'webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    $('status').textContent = 'Grafikkontext verloren · Wiederherstellung abwarten';
  });
  listen(canvas, 'webglcontextrestored', () => {
    contextLost = false;
    if (!isGas()) rebuild(planet.profile, false);
    resize();
  });
  const fieldGroups = [
    'Körper',
    'Material',
    'Randbedingungen',
    'Statische Ereignisse',
    'Reservoire & Transport',
  ];
  $('scienceFields').innerHTML = fieldGroups
    .map(
      (group) =>
        '<div class="science-group"><h3>' +
        group +
        '</h3>' +
        C.fields
          .filter((f) => f.group === group)
          .map(
            (f) =>
              '<label class="science-field">' +
              f.label +
              (f.unit ? ' · ' + f.unit : '') +
              (f.options
                ? '<select id="' +
                  f.key +
                  '">' +
                  Object.entries(f.options)
                    .map(([v, label]) => '<option value="' + v + '">' + label + '</option>')
                    .join('') +
                  '</select>'
                : '<input id="' +
                  f.key +
                  '" type="number" min="' +
                  f.min / f.factor +
                  '" max="' +
                  f.max / f.factor +
                  '" step="any">') +
              (f.note ? '<small>' + f.note + '</small>' : '') +
              '</label>',
          )
          .join('') +
        '</div>',
    )
    .join('');
  for (const f of C.fields) {
    if (f.options || f.key === 'seed') continue;
    const number = $(f.key),
      range = document.createElement('input');
    range.type = 'range';
    range.min = 0;
    range.max = 1000;
    range.step = 1;
    range.id = f.key + 'Range';
    range.setAttribute('aria-label', f.label + ' Regler');
    number.after(range);
    const logarithmic = f.min > 0 && f.max / f.min > 500;
    const fromSlider = (t) =>
      logarithmic ? f.min * Math.pow(f.max / f.min, t) : f.min + (f.max - f.min) * t;
    const toSlider = (v) =>
      1000 *
      (logarithmic
        ? Math.log(Math.max(f.min, v) / f.min) / Math.log(f.max / f.min)
        : (v - f.min) / (f.max - f.min));
    range.sync = () => (range.value = toSlider(Number(number.value) * f.factor));
    listen(range, 'input', () => {
      let value = fromSlider(Number(range.value) / 1000) / f.factor;
      value = Math.round(value / f.step) * f.step;
      number.value = Number(clampDisplay(value, f).toPrecision(10));
    });
    listen(number, 'input', range.sync);
  }
  const gasGroups = ['Identität', 'Körper', 'Atmosphäre', 'Dynamik', 'Darstellung', 'Inneres'];
  $('gasFields').innerHTML = gasGroups
    .map(
      (group) =>
        '<div class="science-group"><h3>' +
        group +
        '</h3>' +
        G.fields
          .filter((f) => f.group === group)
          .map(
            (f) =>
              '<label class="science-field">' +
              f.label +
              (f.unit ? ' · ' + f.unit : '') +
              (f.options
                ? '<select id="gas_' +
                  f.key +
                  '">' +
                  Object.entries(f.options)
                    .map(([value, label]) => '<option value="' + value + '">' + label + '</option>')
                    .join('') +
                  '</select>'
                : '<input id="gas_' +
                  f.key +
                  '" type="number" min="' +
                  f.min / f.factor +
                  '" max="' +
                  f.max / f.factor +
                  '" step="any">') +
              '</label>',
          )
          .join('') +
        '</div>',
    )
    .join('');
  function clampDisplay(value, f) {
    return C.clamp(value, f.min / f.factor, f.max / f.factor);
  }
  {
    const sel = $('mapMode'),
      ref = sel && sel.querySelector('option[value="biome"]');
    if (ref)
      ref.insertAdjacentHTML(
        'beforebegin',
        '<option value="bio-zone">Biome · B0 Klimazone</option><option value="bio-class">Biome · B1 Biom</option><option value="bio-micro">Biome · B2 Mikrohabitat</option><option value="bio-temp">Klima · Mitteltemperatur</option><option value="bio-arid">Klima · Trockenheit (Niederschlag/Verdunstung)</option><option value="bio-water">Wasser · Abfluss, Becken, Flüsse</option>',
      );
  }
  const mapLegends = {
    'bio-zone':
      'B0 Klimazone: Farbe = Wärmestufe (weiß Dauerfrost → rot glutheiß), blass/ocker = trocken. Quelle: Schätzung, nach ca. 1 min WetterSim-Klimatologie.',
    'bio-class': 'B1 Biom je L2-Region (eigene Farbe je Klasse, weiche Übergänge).',
    'bio-micro':
      'B2 Mikrohabitate: Schneefeld, Schutthalde, Felswand, Blockfeld, feuchte Senke, Kiesbank, Dünen. Grau = keines.',
    'bio-temp': 'Jahresmitteltemperatur an der Oberfläche (blau kalt → rot heiß, 200–320 K).',
    'bio-arid':
      'Trockenheitsindex Niederschlag/Verdunstung: ocker = trocken, grün = ausgeglichen, blau = feucht.',
    'bio-water': 'Abfluss: blau = Abflussmenge, hellblau = Hauptflüsse, violett = geschlossene Becken.',
    natural: 'Mineral-/Eisfarben · dezente Körnung · keine Fototexturen',
    domain: 'Prozesskarte: überlagernde Einheiten bleiben in der lokalen Abfrage erhalten.',
    age: 'Cyan = jung · Ocker = alt (0–4500 Ma). Alter des Untergrunds / letzter erfasster Überprägung; kein Alter der losen Körner.',
    cover: 'Blau = 0 m · Gelb = ≥ 200 m. Logarithmische Mächtigkeit der Lockerdecke.',
    province: '18 zusammenhängende Ausgangsprovinzen · Farben sind IDs, keine Mineralfarben.',
    landform:
      'V1 Geologie: Rot=Gebirge · Blau=Tal · Grün=Ebene · Violett=Rift · Orange=Konvergenz · Hellrot=Lava · Ocker=Sediment.',
    biome:
      'Biome: Rot = Fels · Gelb = Fines/Sand · Grau = Geröll · Hellblau = Eis. Angezeigt wird die stärkste Resolver-Zuordnung.',
    materialassign:
      'V1 Materialzuweisung: Fels=dunkelgrau · Fines=Sand · Geröll=grau · Eis=hellblau; Mischfarben zeigen Übergänge.',
  };
  function syncProfileUI() {
    if (isGas()) return;
    const p = planet.profile;
    $('type').value = p.type;
    $('typeDescription').textContent = C.types[p.type].description;
    for (const f of C.fields) {
      $(f.key).value = f.options ? p[f.key] : Number((p[f.key] / f.factor).toPrecision(12));
      $(f.key + 'Range')?.sync();
    }
    $('worldFacts').textContent =
      'Masse ' +
      p.massKg.toExponential(3) +
      ' kg · g ' +
      p.gravityMs2.toFixed(3) +
      ' m/s² · Modellrelief ' +
      Math.round(p.reliefM) +
      ' m · Flüssigkeitsfläche ≈ ' +
      Math.round(p.estimatedLiquidCoverage * 100) +
      ' %';
    $('rules').innerHTML =
      planet.rules
        .map((r) => '<p><b>' + (r.enabled ? '● ' : '○ ') + r.name + '</b><br>' + r.reason + '</p>')
        .join('') +
      '<p>Modellbereiche sind Implementierungsgrenzen, keine universellen Naturgesetze. Prozessrezepte sind wissenschaftlich motiviert, noch nicht empirisch kalibriert.</p>';
    $('mapLegend').textContent = mapLegends[$('mapMode').value] || '';
    const forgeLayer = $('mapMode').value;
    if (forgeLayer === 'geodomains')
      $('mapLegend').textContent = 'Builder L0 Domains · Farbe = gewichtete nativeL0Weights';
    else if (forgeLayer === 'geoprovinces' || forgeLayer === 'province')
      $('mapLegend').textContent = 'Builder L1 Provinces · Farbe = gewichtete nativeL1Weights';
    else if (forgeLayer === 'georegions')
      $('mapLegend').textContent = 'Builder L2 Local Regions · Farbe = gewichtete nativeL2Weights';
    else if (forgeLayer === 'geoweights')
      $('mapLegend').textContent =
        'L2 Transition Weights · hell/rot = starke Mischung, blau = klare Dominanz';
    else if (forgeLayer === 'geo-l0M')
      $('mapLegend').textContent =
        'Geometry Influence L0 · blau = negative Senke · rot = positives Relief · Intensität = Anteil am L0-Budget';
    else if (forgeLayer === 'geo-l1M')
      $('mapLegend').textContent =
        'Geometry Influence L1 · blau = negative Senke · rot = positives Relief · Intensität = Anteil am L1-Budget';
    else if (forgeLayer === 'geo-l2M')
      $('mapLegend').textContent =
        'Geometry Influence L2 · blau = negative Senke · rot = positives Relief · Intensität = Anteil am L2-Budget';
    else if (forgeLayer === 'geo-detailM')
      $('mapLegend').textContent = 'Geometry Influence Detail · lokale Feinstruktur';
    else if (forgeLayer === 'geo-finalM')
      $('mapLegend').textContent = 'Final Height · blau = unter Referenz · rot = über Referenz';
    else if (forgeLayer.startsWith('l0-'))
      $('mapLegend').textContent = 'Builder Geological Potential · blau = 0 · gelb/rot = 1';
    const naturalSurface = $('mapMode').value === 'natural' && !$('lod').checked;
    if (shapeMaterialUniform) shapeMaterialUniform.value = naturalSurface ? 1 : 0;
    if ($('mapMode').value === 'domain')
      $('mapLegend').innerHTML += Object.values(C.domains)
        .map(
          (d) =>
            '<div><span style="display:inline-block;width:9px;height:9px;margin-right:7px;background:rgb(' +
            d.color.map((v) => Math.round(v * 255)).join(',') +
            ')"></span>' +
            d.name +
            '</div>',
        )
        .join('');
    syncBodyClassUI();
  }
  function gasAltitudeFromSlider(value) {
    const v = Number(value),
      p = gasPlanet.profile;
    return v < 350
      ? -8 * p.scaleHeightM * Math.pow(1 - v / 350, 2)
      : 1000 * (Math.exp(((v - 350) / 650) * Math.log((p.maxAltitudeM + 1000) / 1000)) - 1);
  }
  function gasSliderFromAltitude(height) {
    const p = gasPlanet.profile;
    return height < 0
      ? 350 * (1 - Math.sqrt(C.clamp(-height / (8 * p.scaleHeightM), 0, 1)))
      : 350 + (650 * Math.log((height + 1000) / 1000)) / Math.log((p.maxAltitudeM + 1000) / 1000);
  }
  function syncGasProfileUI() {
    const p = gasPlanet.profile,
      family = G.families[p.type];
    $('type').value = p.type;
    $('typeDescription').textContent = family.description;
    for (const f of G.fields)
      $('gas_' + f.key).value = f.options ? p[f.key] : Number((p[f.key] / f.factor).toPrecision(12));
    $('worldFacts').textContent =
      'Masse ' +
      (p.massKg / G.EARTH_MASS).toFixed(1) +
      ' Erdmassen · g bei 1 bar ' +
      p.gravityMs2.toFixed(2) +
      ' m/s² · Skalenhöhe ' +
      (p.scaleHeightM / 1000).toFixed(1) +
      ' km · ' +
      p.jetCount +
      ' prograde Jets · Wolken: ' +
      (p.cloudLayers || []).map((c) => c.name + ' (' + c.baseBar.toFixed(2) + ' bar)').join(', ');
    $('rules').innerHTML =
      '<p><b>1 bar = Radiusreferenz.</b> Temperaturprofil aus Adiabate und Strahlungsschicht, Höhen hydrostatisch (1:1). Wolkenschichten aus Sättigungskurven, Jets aus der Rhines-Skala. Das Wetter läuft als 3-D-Simulation (Transport, Kondensation, Wirbel, Gewitter) im Hintergrund und folgt der Zeitsteuerung.</p><p><b>Inneres:</b> ' +
      gasPlanet.interior.description +
      ' Kein fester Landegrund.</p>';
    $('rules').innerHTML +=
      '<p><b>Farbreferenz:</b> ' +
      family.colourNote +
      ' <a href="' +
      family.colourSource +
      '" target="_blank" rel="noopener noreferrer">Quelle</a> · RGB-Palette angenähert, keine spektrale Farbsimulation.</p>';
    $('mapLegend').textContent =
      'Volumetrische Wolken aus der 3-D-Wettersimulation · vereinfachte Lichtstreuung · keine Fototextur';
    $('planetName').textContent = family.name + ' · ' + p.seed;
    $('planetInfo').textContent =
      'Radius bei 1 bar ' +
      (p.radiusM / 1000).toLocaleString('de-DE') +
      ' km · metrischer Maßstab · ' +
      (p.kind === 'iceGiant' ? 'Eisriese' : 'Gasriese');
  }
  const rockyHelpHtml = $('help').innerHTML;
  function syncBodyClassUI() {
    const gas = isGas();

    $('bodyClassStatus').textContent = gas
      ? 'GasPlanetSim 3 aktiv · Höhe und Tiefe beziehen sich auf das 1-bar-Niveau. Wolken sind ein räumliches Volumen; es gibt keinen Landegrund.'
      : '';
    $('bodyClassStatus').classList.toggle('hidden', !gas);
    $('atmoControl').classList.toggle('hidden', gas);
    $('tessellationControl').classList.toggle('hidden', gas);
    $('scienceFields').classList.toggle('hidden', gas);
    $('gasFields').classList.toggle('hidden', !gas);
    $('rockNav').classList.toggle('hidden', gas);
    $('gasNav').classList.toggle('hidden', !gas);
    $('probeControl').classList.toggle('hidden', !gas);
    $('visitProbe').classList.toggle('hidden', !gas);
    $('tilt').max = gas ? '165' : '170';
    $('tilt').parentElement.firstChild.textContent = gas ? 'Blickwinkel ' : 'Blick zum Horizont ';
    for (const id of ['mapMode', 'wire', 'lod', 'land']) $(id).disabled = gas;
    $('familyLabel').firstChild.textContent = gas ? 'Referenzfamilie · Gas' : 'Referenzfamilie · Gestein';
    $('rockNav').parentElement.querySelector('h2').firstChild.textContent = gas
      ? 'Atmosphäre erkunden '
      : 'Oberfläche erkunden ';
    document.querySelector('.header-right .eyebrow').textContent = gas
      ? 'PROCEDURAL ATMOSPHERE EXPLORER'
      : 'PROCEDURAL SURFACE EXPLORER';
    document.querySelectorAll('#sidebar section:first-child p.subtle')[1].textContent = gas
      ? 'Statisches Atmosphärenmodell · prozedurale Wolken · keine Echtzeit-Fluiddynamik'
      : 'Statisches Prozessmodell · prozedurale Geografie · keine Klima- oder Mantelsimulation';
    $('help').innerHTML = gas
      ? '<p><b>Vom Orbit in die Wolken</b></p><p>1 Einheit entspricht 1 Meter. Die Höhe wird relativ zum 1-bar-Radius gemessen; negative Werte führen in dichtere Wolkenschichten.</p><p>Links ziehen oder ein Finger: Position ändern. Mausrad oder zwei Finger: nahtlos Höhe ändern. Rechts ziehen: Blickrichtung bis über den Horizont in den Himmel. Der Blickwinkel-Regler reicht bis 165°.</p><p>Unter Darstellung kannst du ein festes 3D-Prüfobjekt einblenden und anfliegen. Es prüft die Tiefenwirkung der Wolken vor fester Geometrie.</p><p>Es gibt keinen begehbaren Boden. Der Kernbereich ist ein getrenntes, stark vereinfachtes Innenmodell. Druck und Temperatur in großer Tiefe sind nur Näherungen.</p>'
      : rockyHelpHtml;
    $('heightLabel').textContent = gas ? 'Höhe relativ zum 1-bar-Niveau' : 'Höhe über Boden / Wasser';
    $('altitudeTitle').textContent = gas ? 'HÖHE / TIEFE RELATIV ZU 1 BAR' : 'HÖHE ÜBER OBERFLÄCHE';
    $('generate').textContent = gas ? 'Gasprofil prüfen & anwenden' : 'Parameter prüfen & anwenden';
    $('applyGeology').textContent = gas ? 'Gasprofil prüfen & anwenden' : 'Parameter prüfen & anwenden';
  }
  function saveViewState() {
    return { lat, lon, altitude, targetAltitude, tilt, heading };
  }
  function restoreViewState(s) {
    ({ lat, lon, altitude, targetAltitude, tilt, heading } = s);
    $('tilt').value = (tilt * 180) / Math.PI;
  }
  function switchBodyClass() {
    const next = $('bodyClass').value;
    if (next === currentBodyClass) return;
    if (!window.__starEntering) {
      starMode = false;
      if (window.__starSavedHud) {
        $('altitudeTitle').textContent = window.__starSavedHud[0];
        $('heightLabel').textContent = window.__starSavedHud[1];
        window.__starSavedHud = null;
      }
    }
    if (currentBodyClass === 'rocky') rockyViewState = saveViewState();
    else gasViewState = saveViewState();
    currentBodyClass = next;
    restoreViewState(next === 'gas' ? gasViewState : rockyViewState);
    $('type').innerHTML = Object.entries(next === 'gas' ? G.families : C.types)
      .map(([id, t]) => '<option value="' + id + '">' + t.name + '</option>')
      .join('');
    syncBodyClassUI();
    if (next === 'gas') syncGasProfileUI();
    else {
      syncProfileUI();
      $('planetName').textContent =
        (C.types[planet.profile.type]?.name || 'Legacy-Welt') + ' · ' + planet.profile.seed;
      $('planetInfo').textContent =
        'Radius ' +
        (planet.profile.radiusM / 1000).toLocaleString('de-DE') +
        ' km · metrische Geometrie · prozedural';
    }
    resize();
    clearError();
  }
  function rebuildGas(input, reset = true) {
    gasPlanet = G.createPlanet(input);
    if (reset) {
      lat = 0.24;
      lon = 0.35;
      altitude = targetAltitude = gasPlanet.profile.radiusM * 1.8;
      tilt = heading = 0;
      $('tilt').value = 0;
    }
    clearError();
    syncGasProfileUI();
  }
  $('type').innerHTML = Object.entries(C.types)
    .map(([id, t]) => '<option value="' + id + '">' + t.name + '</option>')
    .join('');
  listen($('bodyClass'), 'change', switchBodyClass);
  listen($('type'), 'change', () => {
    try {
      if (isGas()) rebuildGas(G.generateProfile(Number($('gas_seed').value), $('type').value));
      else rebuild(C.generateProfile(Number($('seed').value), $('type').value));
    } catch (e) {
      fail(e);
    }
  });
  const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff;
  listen($('variant'), 'click', () => {
    try {
      if (isGas()) rebuildGas(G.generateProfile(newSeed(), gasPlanet.profile.type));
      else rebuild({ ...planet.profile, seed: newSeed() });
    } catch (e) {
      fail(e);
    }
  });
  listen($('randomWorld'), 'click', () => {
    try {
      if (isGas()) rebuildGas(G.generateProfile(newSeed(), 'random'));
      else rebuild(C.generateProfile(newSeed(), 'random'));
    } catch (e) {
      fail(e);
    }
  });
  listen($('generate'), 'click', () => {
    try {
      if (isGas()) {
        const input = { type: $('type').value };
        for (const f of G.fields) {
          if (!f.options && $('gas_' + f.key).value.trim() === '') throw Error(f.label + ': Wert fehlt');
          input[f.key] = f.options ? $('gas_' + f.key).value : Number($('gas_' + f.key).value) * f.factor;
        }
        rebuildGas(input);
      } else {
        const input = { type: $('type').value, generatorVersion: 3 };
        for (const f of C.fields) {
          if (!f.options && $(f.key).value.trim() === '') throw Error(f.label + ': Wert fehlt');
          input[f.key] = f.options ? $(f.key).value : Number($(f.key).value) * f.factor;
        }
        rebuild(input);
      }
    } catch (e) {
      fail(e);
    }
  });
  listen($('mapMode'), 'change', () => {
    if (!isGas()) {
      if (terrainDetail && terrainDetail.reset) terrainDetail.reset();
      rebuild(planet.profile, false);
    }
  });
  listen($('lod'), 'change', () => {
    if (!isGas()) rebuild(planet.profile, false);
  });
  listen($('applyGeology'), 'click', () => $('generate').click());
  document.querySelectorAll('[data-alt]').forEach((el) =>
    listen(el, 'click', () => {
      targetAltitude = el.dataset.alt === 'orbit' ? planet.profile.radiusM * 1.8 : Number(el.dataset.alt);
      if (el.dataset.alt === 'orbit') {
        tilt = 0;
        $('tilt').value = 0;
      }
    }),
  );
  document.querySelectorAll('[data-gas-alt]').forEach((el) =>
    listen(el, 'click', () => {
      const value = el.dataset.gasAlt,
        target = gasPlanet.profile;
      targetAltitude =
        value === 'orbit'
          ? target.radiusM * 1.8
          : value === 'deep'
            ? -2 * target.scaleHeightM
            : Number(value);
      if (value === 'orbit') tilt = 0;
      else if (value === '100000') tilt = (70 * Math.PI) / 180;
      else if (value === '0' || value === 'deep') tilt = (80 * Math.PI) / 180;
      $('tilt').value = (tilt * 180) / Math.PI;
    }),
  );
  listen($('visitProbe'), 'click', () => {
    lat = 0.24;
    lon = 0.35;
    altitude = targetAltitude = 4 * gasPlanet.profile.scaleHeightM;
    tilt = heading = 0;
    $('tilt').value = 0;
    $('probe').checked = true;
  });
  listen($('height'), 'input', () => {
    targetAltitude = isGas()
      ? gasAltitudeFromSlider($('height').value)
      : 2 * Math.exp((Number($('height').value) / 1000) * Math.log((planet.profile.radiusM * 30) / 2));
  });
  listen($('tilt'), 'input', () => (tilt = (Number($('tilt').value) * Math.PI) / 180));
  listen($('sun'), 'input', () => (sunAngle = (Number($('sun').value) * Math.PI) / 180));
  listen($('quality'), 'change', () => {
    quality = qualities[$('quality').value];
    if (!isGas()) rebuild(planet.profile, false);
    resize();
  });
  listen($('wire'), 'change', () => {
    for (const m of [terrainMaterial, seaMaterial]) m.wireframe = $('wire').checked;
  });
  listen($('lod'), 'change', () => {
    if (!isGas()) rebuild(planet.profile, false);
  });
  listen($('stats'), 'change', () => $('diagnostics').classList.toggle('hidden', !$('stats').checked));
  listen($('helpButton'), 'click', () => $('help').classList.toggle('hidden'));
  listen($('menu'), 'click', () => $('sidebar').classList.toggle('open'));
  listen($('reset'), 'click', () => {
    targetAltitude = activeRadius() * 1.8;
    lat = 0.28;
    lon = 0.62;
    tilt = heading = 0;
    $('tilt').value = 0;
  });
  function findLand() {
    let best = null;
    for (let i = 0; i < 512; i++) {
      const y = 1 - (2 * (i + 0.5)) / 512,
        l = i * 2.399963229728653,
        d = [Math.sqrt(1 - y * y) * Math.cos(l), y, Math.sqrt(1 - y * y) * Math.sin(l)];
      const s = surfaceSample(d);
      if (
        (!planet.profile.water ||
          s.heightM > planet.profile.seaLevelM + Math.min(100, planet.profile.reliefM * 0.01)) &&
        Math.abs(y) < 0.65
      ) {
        const score =
          s.heightM +
          Math.max(0, d[0] * Math.cos(sunAngle) + d[2] * Math.sin(sunAngle)) * planet.profile.reliefM;
        if (!best || score > best.score) best = { d, score };
      }
    }
    if (!best) {
      $('status').textContent = 'Keine Landregion im Suchraster gefunden';
      return false;
    }
    lat = Math.asin(best.d[1]);
    lon = Math.atan2(best.d[2], best.d[0]);
    targetAltitude = 20000;
    return true;
  }
  listen($('land'), 'click', findLand);
  function exportProfile() {
    return {
      schema: 'helios.planetsim3.profile',
      schemaVersion: 3,
      engine: C.version,
      profile: {
        type: planet.profile.type,
        generatorVersion: 3,
        ...Object.fromEntries(C.fields.map((f) => [f.key, planet.profile[f.key]])),
      },
    };
  }
  function exportGasProfile() {
    return {
      schema: 'helios.gasplanetsim1.profile',
      schemaVersion: 1,
      engine: G.version,
      profile: {
        type: gasPlanet.profile.type,
        ...Object.fromEntries(G.fields.map((f) => [f.key, gasPlanet.profile[f.key]])),
      },
    };
  }
  listen($('export'), 'click', () => {
    const blob = new Blob([JSON.stringify(isGas() ? exportGasProfile() : exportProfile(), null, 2)], {
        type: 'application/json',
      }),
      url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = isGas()
      ? `gasplanetsim1-${gasPlanet.profile.seed}.json`
      : `planetsim3-${planet.profile.seed}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  listen($('import'), 'click', () => $('file').click());
  function importProfile(data) {
    if (data.schema === 'helios.gasplanetsim1.profile' && data.schemaVersion === 1 && data.profile) {
      const p = G.profile(data.profile);
      if (!isGas()) {
        $('bodyClass').value = 'gas';
        switchBodyClass();
      }
      rebuildGas(p);
      return;
    }
    if (data.schema !== 'helios.planetsim3.profile' || data.schemaVersion !== 3 || !data.profile)
      throw new Error('Kein unterstütztes PlanetSim-v3-Profil');
    const p = C.profile(data.profile);
    if (isGas()) {
      $('bodyClass').value = 'rocky';
      switchBodyClass();
    }
    rebuild(p);
    syncProfileUI();
  }
  listen($('file'), 'change', async () => {
    try {
      if ($('file').files[0]) importProfile(JSON.parse(await $('file').files[0].text()));
    } catch (e) {
      fail(e);
    } finally {
      $('file').value = '';
    }
  });
  function gasSnapshot() {
    const environment = gasPlanet.sample({ latitudeRad: lat, longitudeRad: lon, altitudeM: altitude });
    const bodyFixedM = C.geographic(lat, lon).map((v) => v * (gasPlanet.profile.radiusM + altitude));
    return {
      version: G.version,
      visualVersion: '3.0',
      simulation: gasView.summary(),
      simulationStats: gasView.stats(),
      selectedBodyClass: 'gas',
      simulatedBodyClass: 'gas',
      profile: { ...gasPlanet.profile, palette: gasPlanet.profile.palette.map((c) => [...c]) },
      environment,
      interior: { ...gasPlanet.interior },
      altitudeM: altitude,
      targetAltitudeM: targetAltitude,
      latitudeRad: lat,
      longitudeRad: lon,
      tiltRad: tilt,
      headingRad: heading,
      cameraBodyFixedM: bodyFixedM,
      probeEnabled: $('probe').checked,
      frameMs,
      fps,
      drawCalls: renderer.info.render.calls,
      weatherBuildMs: gasView.stats().weatherBuildMs,
      errors: [...errors],
      contextLost,
    };
  }
  function snapshot() {
    if (isGas()) return gasSnapshot();
    const leaves = leafNodes(),
      visible = leaves.filter((n) => n.visible),
      spacing = visible.length ? Math.min(...visible.map((n) => n.spacing)) : null;
    return {
      version: C.version,
      profile: { ...planet.profile },
      selectedBodyClass: $('bodyClass').value,
      simulatedBodyClass: 'rocky',
      altitudeM: altitude,
      targetAltitudeM: targetAltitude,
      latitudeRad: lat,
      longitudeRad: lon,
      tiltRad: tilt,
      tiles: leaves.length,
      visibleTiles: visible.length,
      maxLevel: Math.max(...leaves.map((n) => n.address.level)),
      minSpacingM: spacing,
      pendingTiles: visible.filter((n) => n.score > quality.pixels && n.address.level < nearSurfaceMaxLod)
        .length,
      maxVisibleErrorPx: Math.max(0, ...visible.map((n) => n.score)),
      tileBudget: quality.tiles,
      budgetLimited: leaves.length + 3 > quality.tiles,
      triangles: renderer.info.render.triangles,
      drawCalls: renderer.info.render.calls,
      geometries: renderer.info.memory.geometries,
      fps,
      frameMs,
      terrainBuildMs,
      terrainBuildMaxMs,
      phaseMs: { ...phaseMs },
      phaseMaxMs: { ...phaseMaxMs },
      topologyOpsThisFrame,
      topologyOpsMax,
      buildCount,
      splitCount,
      mergeCount,
      atmosphere: planetAtmo.stats(),
      tessellation: terrainDetail.stats(),
      landscape: landscapeScatter.stats(),
      ground: groundSys.stats(),
      nearLife: nearLife.stats(),
      surface: {
        version: 'PlanetSim Surface 1.0',
        families: SURF_FAMILIES,
        size: SURF_SIZE,
        cached: surfaceLibrary.size,
        recipe: surfTexUniform && surfTexUniform.value.userData.recipe,
        buildMs: surfTexUniform && surfTexUniform.value.userData.buildMs,
      },
      orbitRelief: orbitRelief.stats(),
      appearance: { version: 'helios-wettersim-1.6', ...appearanceStats, cachedMaps: appearanceCache.size },
      errors: [...errors],
      hydrosphereAuthority: {
        version: 'P4.6E-2',
        source: 'ScientificPlanet.volatiles',
        solver: 'GEL volume over Builder terrain',
        renderer: 'existing sea mesh',
        liquids: ['water', 'methane'],
      },
      geologyLayerBridgeRepair: {
        version: 'P4.6D-2.1',
        localInputs: 'weightedHierarchyOnly',
        processStateLocalReads: false,
        geologicalPotentialLocalReads: false,
        scientificRole: 'globalReliefBudgetOnly',
      },
      fullBuilderGeometryAuthority: {
        version: 'P4.6D-2.1',
        weightedL0: true,
        weightedL1: true,
        weightedL2: true,
        geometryContract: true,
        scientificLegacyFallback: false,
        terrainSource: 'PlanetBuilderGeometryAuthority',
      },
      builderGeologyNativeTerrain: {
        version: 'P4.6D-2',
        scientificPath: 'terrainFromBuilderGeology',
        terrainNativeBypassed: true,
        l0Budget: 0.55,
        l1Budget: 0.3,
        l2Budget: 0.12,
        detailBudget: 0.03,
        legacyFallbackOnlyWithoutHierarchy: true,
      },
      weightedRegionalGeometry: {
        version: 'P4.6B-3.2',
        baseTerrainPasses: 1,
        usesTopL2Weights: true,
        dominantProfileMutation: false,
        minimumTransitionWidth: 0.18,
        continuousPotentials: true,
      },
      terrainRecovery: {
        version: 'P4.6B-3.2',
        singlePass: true,
        additiveHeightTerms: false,
        softSaturation: true,
        source: 'B2.1 functional baseline',
      },
      scientificProcessCoupling: {
        active: !!planet.profile.__scientific?.processState,
        version: 'P4.6B-2.1',
        state: planet.profile.__scientific?.processState,
        consumerMatrix: scientificProcessConsumerMatrix(planet.profile.__scientific?.processState),
        appearanceWorker: true,
      },
      geologyAuthority: {
        source: PlanetBuilderRuntime.geologyAuthority || 'legacyDefinitions',
        hierarchyPath: 'P0→L0→L1→L2→RegionalProfile→terrainNative→planet.sample',
        legacyDefinitionWritesBlocked: PlanetBuilderRuntime.geologyAuthority === 'hierarchy',
      },
      atmosphereAuthority: {
        source: 'scientificPlanet.atmosphere',
        rendererStateOnly: true,
        legacyWritesBlocked: !!(planet.nativeScientific || planet.profile?.scientificBodyAuthority),
      },
      authorityGuards: {
        profileSetBlockedForScientific: true,
        presetSetBlockedForScientific: true,
        profileResetBlockedForScientific: true,
        scientificActive: !!(planet.nativeScientific || planet.profile?.scientificBodyAuthority),
      },
      physicalBodyAuthority: {
        active: !!planet.profile.__scientific?.bodyAuthority,
        body: planet.profile.__scientific?.bodyAuthority,
      },
      nativeL2Runtime: {
        active: true,
        startupGuard: true,
        path: 'direction -> L0 -> L1 -> PlanetGeologyLocalResolver-equivalent native resolver -> L2 macro -> forgeRegionalProfile -> terrainNative -> planet.sample',
      },
      nativeScientificRuntime: {
        active: !!planet.nativeScientific,
        version: planet.nativeScientific ? 'P4.6A-3' : null,
        formationState: PlanetBuilderRuntime.formationState,
        atmosphere: PlanetBuilderRuntime.atmosphere,
        profile: PlanetBuilderRuntime.nativeProfile,
      },
      terrainArtifactDebug: { ...terrainArtifactDebug },
      textureStabilization: window.__P35R13TextureStabilization,
      contextLost,
      coverage: roots.every(function covered(n) {
        return n.children ? n.children.length === 4 && n.children.every(covered) : !!n.mesh;
      }),
      cameraBodyFixedM: [...cameraPosition],
    };
  }
  function auditSeams() {
    let maxGapM = 0,
      maxOriginalGapM = 0,
      maxNormalAngleDeg = 0,
      samples = 0;
    for (const n of leafNodes()) {
      const b = C.tileBounds(n.address),
        e = b.size * 1e-6;
      for (let edge = 0; edge < 4; edge++)
        for (let k = 0; k < N; k++) {
          const t = (k + 0.5) / N,
            u = b.u + (edge === 0 ? 0 : edge === 1 ? b.size : b.size * t),
            v = b.v + (edge === 2 ? 0 : edge === 3 ? b.size : b.size * t);
          const du = edge === 0 ? -e : edge === 1 ? e : 0,
            dv = edge === 2 ? -e : edge === 3 ? e : 0;
          const other = covering(C.cubeDirection(n.address.face, u + du, v + dv));
          if (other.address.level > n.address.level) continue;
          const d = C.cubeDirection(n.address.face, u, v);
          const a = interpolateEdge(n, d, 'mesh'),
            c = interpolateEdge(other, d, 'mesh'),
            oa = interpolateEdge(n, d, 'mesh', false),
            oc = interpolateEdge(other, d, 'mesh', false);
          if (a && c) {
            maxGapM = Math.max(maxGapM, Math.hypot(...a.map((x, i) => x - c[i])));
            const na = interpolateNormal(n, d),
              nc = interpolateNormal(other, d);
            if (na && nc)
              maxNormalAngleDeg = Math.max(
                maxNormalAngleDeg,
                (Math.acos(C.clamp(C.dot(na, nc), -1, 1)) * 180) / Math.PI,
              );
            if (oa && oc)
              maxOriginalGapM = Math.max(maxOriginalGapM, Math.hypot(...oa.map((x, i) => x - oc[i])));
            samples++;
          }
        }
    }
    return { maxGapM, maxOriginalGapM, maxNormalAngleDeg, samples };
  }
  function hud() {
    if (isGas()) {
      const s = gasSnapshot(),
        e = s.environment,
        formatted = metres(Math.abs(altitude)).split(' ');
      $('altitude').innerHTML =
        (altitude < 0 ? '−' : '') + formatted[0] + '<small>' + formatted[1] + '</small>';
      $('location').textContent =
        `${Math.abs((lat * 180) / Math.PI).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'} / ${Math.abs((lon * 180) / Math.PI).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`;
      $('biome').textContent = e.layer.toUpperCase();
      $('ground').textContent =
        `Druck ≈ ${e.pressureBar >= 1 ? e.pressureBar.toFixed(2) : e.pressureBar < 0.001 ? e.pressureBar.toExponential(1) : e.pressureBar.toPrecision(2)} bar · ${e.temperatureK.toFixed(0)} K`;
      $('weatherInfo').textContent = '';
      $('sampleInfo').textContent =
        `Modell-Wolkendichte ${e.cloudDensity.toFixed(2)} · Sichtweite ≈ ${metres(e.visibilityM)}${e.pressureApproximate ? ' · grobe Näherung' : ''}`;
      const perPixel =
        (2 *
          Math.max(Math.abs(altitude), gasPlanet.profile.scaleHeightM) *
          Math.tan((camera.fov * Math.PI) / 360)) /
        Math.max(1, canvas.clientHeight);
      $('scale').textContent = '≈ ' + metres(perPixel * 120);
      $('heightValue').textContent = (altitude < 0 ? '−' : '') + metres(Math.abs(altitude));
      $('height').value = gasSliderFromAltitude(altitude);
      $('tiltValue').textContent = Math.round((tilt * 180) / Math.PI) + '°';
      $('sunValue').textContent = Math.round((sunAngle * 180) / Math.PI) + '°';
      $('fps').textContent = Math.round(fps) + ' FPS';
      $('status').textContent = contextLost
        ? 'Grafikkontext verloren'
        : e.pressureApproximate
          ? 'Tiefen- / Hochatmosphäre: Modellgrenze'
          : 'Gasatmosphäre · Ansicht stabil';
      $('diagnostics').innerHTML =
        `GasPlanetSim 3 · ${gasPlanet.profile.kind === 'iceGiant' ? 'Eisriese' : 'Gasriese'} · 1 Einheit = 1 Meter<br>Radius bei 1 bar: ${metres(gasPlanet.profile.radiusM)} · Skalenhöhe: ${metres(gasPlanet.profile.scaleHeightM)}<br>Druck: ≈ ${e.pressureBar.toPrecision(4)} bar · Dichte: ≈ ${e.densityKgM3.toPrecision(3)} kg/m³ · Wolkenschicht: ${e.layer}<br>GPU-Volumen: ${$('quality').value === 'eco' ? 128 : $('quality').value === 'high' ? 512 : 256} Schritte · ${s.drawCalls} Drawcall · Frame ${frameMs.toFixed(1)} ms<br>Wetterkarte und 3-D-Dichtefeld: ${s.weatherBuildMs.toFixed(1)} ms einmalig pro Profil · keine Fluiddynamik oder betretbare Oberfläche.`;
      return;
    }
    const s = snapshot(),
      d = C.geographic(lat, lon),
      sample = surfaceSample(d),
      localHabitat = PlanetSimLandscape.habitat(planet.profile, sample, landscapeGround(d).slope),
      text = metres(altitude).split(' ');
    $('altitude').innerHTML = text[0] + '<small>' + text[1] + '</small>';
    $('location').textContent =
      `${Math.abs((lat * 180) / Math.PI).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'} / ${Math.abs((lon * 180) / Math.PI).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`;
    $('biome').textContent =
      planet.profile.water && sample.heightM < planet.profile.seaLevelM
        ? planet.profile.liquid === 'methane'
          ? 'METHAN / ETHAN'
          : sample.temperatureK < 273.15
            ? 'MEEREIS'
            : 'WASSER'
        : (sample.regionBiome ? sample.regionBiome.name : localHabitat.name).toUpperCase();
    $('sampleInfo').textContent =
      sample.landform +
      ' · ' +
      sample.material +
      ' · ' +
      sample.ageMa.toFixed(0) +
      ' Ma · Deckschicht ' +
      sample.coverM.toFixed(1) +
      ' m';
    $('ground').textContent =
      'Terrain ' + metres(Math.abs(sample.heightM)) + (sample.heightM < 0 ? ' unter' : ' über') + ' Referenz';
    const weatherHere = planetAtmo.sampleWeather(lat, lon);
    $('weatherInfo').textContent = !$('atmoEnabled').checked
      ? ''
      : weatherHere.state === 'building'
        ? 'Wetter wird vorbereitet'
        : weatherHere.state === 'error'
          ? 'Wetter konnte nicht erzeugt werden'
          : weatherHere.kind === 'dry'
            ? ''
            : weatherHere.name +
              (weatherHere.opticalDepth > 0.2 || weatherHere.upperOpticalDepth > 0.2
                ? ' · Wolken ' + metres(weatherHere.cloudBaseM) + '–' + metres(weatherHere.cloudTopM)
                : '');
    const perPixel = (2 * altitude * Math.tan((camera.fov * Math.PI) / 360)) / canvas.clientHeight;
    $('scale').textContent = (tilt > 0.1 ? '≈ ' : '') + metres(perPixel * 120);
    $('heightValue').textContent = metres(altitude);
    $('height').value = (1000 * Math.log(altitude / 2)) / Math.log((planet.profile.radiusM * 30) / 2);
    $('tiltValue').textContent = Math.round((tilt * 180) / Math.PI) + '°';
    $('sunValue').textContent = Math.round((sunAngle * 180) / Math.PI) + '°';
    $('fps').textContent = Math.round(fps) + ' FPS';
    const pending = s.pendingTiles > 0;
    const landscapeStatus =
      altitude < 2200
        ? ` · ${s.landscape.instances} Felsdetails${s.landscape.pending ? ' im Aufbau' : ''}`
        : '';
    const warmStatus =
      altitude <= localWarmAltitudeM && $('mapMode').value === 'natural' && !$('lod').checked
        ? ` · ${lodLeafCache.filter((n) => n.inLocalWarmArea).length} Umgebungs-Patches vorgeladen`
        : '';
    $('status').textContent =
      (contextLost
        ? 'Grafikkontext verloren'
        : s.budgetLimited
          ? 'Detailbudget erreicht'
          : pending
            ? 'Terrain wird verfeinert'
            : 'Ansicht stabil') +
      warmStatus +
      landscapeStatus +
      (['building', 'refining'].includes(appearanceStats.state)
        ? ' · Oberflächenmaterialien werden vorbereitet'
        : '');
    $('diagnostics').innerHTML =
      `LOD ${s.maxLevel} · ${s.tiles}/${s.tileBudget} Patches<br>${s.visibleTiles} sichtbar · ${s.drawCalls} Drawcalls · ${s.triangles.toLocaleString('de-DE')} Dreiecke<br>Feinstes Raster: ${s.minSpacingM === null ? '—' : metres(s.minSpacingM)} · Fehlerindikator: ${s.maxVisibleErrorPx.toFixed(1)} px<br>${s.geometries} GPU-Geometrien · Frame: ${frameMs.toFixed(1)} ms (Spitze ${s.phaseMaxMs.frame?.toFixed(1) || '—'} ms)<br>Kamera ${s.phaseMs.camera.toFixed(1)} ms · LOD inkl. Patchbau ${s.phaseMs.lod.toFixed(1)} ms · Naht ${s.phaseMs.stitch.toFixed(1)} ms · Render-Aufruf ${s.phaseMs.render.toFixed(1)} ms<br>Spitzen: LOD ${s.phaseMaxMs.lod.toFixed(1)} · Naht ${s.phaseMaxMs.stitch.toFixed(1)} · Render ${s.phaseMaxMs.render.toFixed(1)} ms<br>Letzter Patch: ${s.terrainBuildMs.toFixed(1)} ms · Patch-Spitze: ${s.terrainBuildMaxMs.toFixed(1)} ms · LOD-Änderungen/Frame: ${s.topologyOpsThisFrame} (max. ${s.topologyOpsMax})<br>Abdeckung: ${s.coverage ? 'vollständig' : 'FEHLER'} · Render-Aufruf misst CPU-Einreichung, nicht GPU-Ausführungszeit.`;
  }
  function animate(now) {
    if (disposed) return;
    requestAnimationFrame(animate);
    if (document.hidden || contextLost || window.frameElement?.style.display === 'none') {
      lastTime = now;
      return;
    }
    if (cloudLab.active) {
      lastTime = now;
      cloudLab.tick(now);
      return;
    }
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const start = performance.now();
    altitude = isGas()
      ? C.mix(altitude, targetAltitude, 1 - Math.exp(-dt * 4))
      : Math.exp(C.mix(Math.log(altitude), Math.log(targetAltitude), 1 - Math.exp(-dt * 4)));
    if (Math.abs(altitude - targetAltitude) < 0.001) altitude = targetAltitude;
    if (keys.has('+') || keys.has('=')) zoom(Math.exp(-dt * 1.6));
    if (keys.has('-')) zoom(Math.exp(dt * 1.6));
    const dx =
      (keys.has('a') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('d') || keys.has('ArrowRight') ? 1 : 0);
    const dy =
      (keys.has('s') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('w') || keys.has('ArrowUp') ? 1 : 0);
    if (dx || dy) pan(dx * dt * 250, dy * dt * 250);
    if ($('cycle').checked) {
      sunAngle = ((sunAngle + (dt * Math.PI) / 60 + Math.PI) % (Math.PI * 2)) - Math.PI;
      $('sun').value = (sunAngle * 180) / Math.PI;
    }
    try {
      if (isGas() && starMode && starState) {
        const t = performance.now();
        cameraPosition = C.geographic(lat, lon).map((v) => v * (starState.profile.radiusM + altitude));
        starView.render(renderer, {
          star: starState.profile,
          latitudeRad: lat,
          longitudeRad: lon,
          altitudeM: altitude,
          tiltRad: tilt,
          headingRad: heading,
          aspect: stage.clientWidth / Math.max(1, stage.clientHeight),
          fovDeg: camera.fov,
          timeScale: planetAtmo.timeScale,
          detail: $('quality').value,
          plasma: starState.opts.plasma,
          eclipse: starState.opts.eclipse,
          exposure: starState.opts.exposure,
          filter: starState.opts.filter,
        });
        phaseMs.camera = phaseMs.lod = phaseMs.stitch = 0;
        phaseMs.render = performance.now() - t;
      } else if (isGas()) {
        for (const id of ['starWeatherLag', 'starEventNotice']) {
          const notice = document.getElementById(id);
          if (notice) notice.style.display = 'none';
        }
        const t = performance.now();
        cameraPosition = C.geographic(lat, lon).map((v) => v * (gasPlanet.profile.radiusM + altitude));
        gasView.render(renderer, {
          planet: gasPlanet,
          latitudeRad: lat,
          longitudeRad: lon,
          altitudeM: altitude,
          tiltRad: tilt,
          headingRad: heading,
          sunAngle,
          aspect: stage.clientWidth / Math.max(1, stage.clientHeight),
          fovDeg: camera.fov,
          detail: $('quality').value,
          probe: $('probe').checked,
          timeScale: planetAtmo.timeScale,
        });
        phaseMs.camera = phaseMs.lod = phaseMs.stitch = 0;
        phaseMs.render = performance.now() - t;
      } else {
        for (const id of ['starWeatherLag', 'starEventNotice']) {
          const notice = document.getElementById(id);
          if (notice) notice.style.display = 'none';
        }
        let phaseStart = performance.now();
        updateCamera();
        orbitRelief.update(now);
        phaseMs.camera = performance.now() - phaseStart;
        phaseMaxMs.camera = Math.max(phaseMaxMs.camera, phaseMs.camera);
        topologyOpsThisFrame = 0;
        phaseStart = performance.now();
        updateLOD();
        phaseMs.lod = performance.now() - phaseStart;
        phaseMaxMs.lod = Math.max(phaseMaxMs.lod, phaseMs.lod);
        phaseStart = performance.now();
        stitchEdges();
        phaseMs.stitch = performance.now() - phaseStart;
        phaseMaxMs.stitch = Math.max(phaseMaxMs.stitch, phaseMs.stitch);
        terrainDetail.update({
          planet,
          cameraPosition,
          altitude,
          quality: $('quality').value,
          nodes: lodLeafCache,
          sample: surfaceSample,
          enabled:
            terrainArtifactDebug.mode !== 'detailOff' &&
            $('tessellationEnabled').checked &&
            $('mapMode').value === 'natural' &&
            !$('lod').checked,
        });
        landscapeScatter.update({
          planet,
          cameraPosition,
          altitude,
          tessellate: $('tessellationEnabled').checked,
          enabled:
            altitude >= 350 &&
            terrainArtifactDebug.mode !== 'scatterOff' &&
            $('mapMode').value === 'natural' &&
            !$('lod').checked,
          quality: $('quality').value,
          revision: topologyRevision + terrainDetail.stats().serial,
          sample: surfaceSample,
          renderPoint: landscapeGround,
        });
        {
          const nowT = performance.now();
          if (nowT - nearWindT > 1000) {
            nearWindT = nowT;
            try {
              const wx = planetAtmo.sampleWeather(lat, lon);
              if (wx && wx.windMs != null) nearWind = C.clamp(wx.windMs / 14, 0.05, 1.2);
            } catch (e) {}
          }
          groundSys.update({
            planet,
            cameraPosition,
            altitude,
            enabled:
              !window.ForgeGroundOff &&
              !isGas() &&
              $('mapMode').value === 'natural' &&
              !$('lod').checked &&
              $('tessellationEnabled').checked,
            revision: topologyRevision + terrainDetail.stats().serial,
          });
          nearLife.update({
            planet,
            cameraPosition,
            altitude,
            enabled:
              !isGas() &&
              terrainArtifactDebug.mode !== 'scatterOff' &&
              $('mapMode').value === 'natural' &&
              !$('lod').checked,
            sample: surfaceSample,
            ground: landscapeGround,
            wind: nearWind,
            topoRev: topologyRevision + terrainDetail.stats().serial,
          });
        }
        if (landscapeMaskUniforms) {
          const m = landscapeScatter.mask,
            u = landscapeMaskUniforms;
          u.landscapeCenter.value.set(...m.center.map((v, i) => v - cameraPosition[i]));
          u.landscapeEast.value.set(...m.east);
          u.landscapeNorth.value.set(...m.north);
          u.landscapeReady.value =
            terrainArtifactDebug.mode === 'scatterOff' ? 0 : m.ready ? 1 - C.smooth(500, 1800, altitude) : 0;
        }

        sun.castShadow =
          terrainArtifactDebug.mode !== 'shadowsOff' &&
          altitude < 1600 &&
          $('mapMode').value === 'natural' &&
          $('quality').value !== 'eco';
        const shadowKey = [
          landscapeScatter.stats().uploadSerial,
          sunAngle,
          ...cameraPosition.map((v) => v.toFixed(1)),
          sun.castShadow,
        ].join('/');
        renderer.shadowMap.needsUpdate = sun.castShadow && shadowKey !== landscapeShadowKey;
        landscapeShadowKey = shadowKey;
        phaseStart = performance.now();
        syncBiomeEnvironment();
        planetAtmo.render(
          scene,
          camera,
          planet.profile,
          cameraPosition,
          new T.Vector3(Math.cos(sunAngle), 0.32, Math.sin(sunAngle)),
          $('quality').value,
          terrainArtifactDebug.mode !== 'atmosphereOff' &&
            $('atmoEnabled').checked &&
            $('mapMode').value === 'natural' &&
            !$('lod').checked,
        );
        phaseMs.render = performance.now() - phaseStart;
        phaseMaxMs.render = Math.max(phaseMaxMs.render, phaseMs.render);
      }
    } catch (e) {
      fail(e);
      disposed = true;
      return;
    }
    frame++;
    frames++;
    if (now - fpsAt > 750) {
      fps = (frames * 1000) / (now - fpsAt);
      frames = 0;
      fpsAt = now;
    }
    frameMs = performance.now() - start;
    phaseMaxMs.frame = Math.max(phaseMaxMs.frame || 0, frameMs);
    if (now - lastHud > 250) {
      hud();
      lastHud = now;
    }
  }
  // Public integration boundary. No Helios globals read/written. dispose releases all owned resources.
  function setGasView({
    latitudeRad = lat,
    longitudeRad = lon,
    altitudeM = targetAltitude,
    tiltRad = tilt,
    headingRad = heading,
    immediate = false,
  } = {}) {
    if (![latitudeRad, longitudeRad, altitudeM, tiltRad, headingRad].every(Number.isFinite))
      throw new TypeError('Ansicht benötigt endliche Zahlen');
    if (!isGas()) {
      $('bodyClass').value = 'gas';
      switchBodyClass();
    }
    lat = C.clamp(latitudeRad, -Math.PI / 2, Math.PI / 2);
    lon = ((((longitudeRad + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
    targetAltitude = C.clamp(altitudeM, gasPlanet.profile.minAltitudeM, gasPlanet.profile.maxAltitudeM);
    tilt = C.clamp(tiltRad, 0, (165 * Math.PI) / 180);
    heading = headingRad;
    if (immediate) altitude = targetAltitude;
    $('tilt').value = (tilt * 180) / Math.PI;
  }
  window.GasPlanetSim1 = Object.freeze({
    version: G.version,
    snapshot: gasSnapshot,
    exportProfile: exportGasProfile,
    importProfile: (data) => {
      if (data.schema !== 'helios.gasplanetsim1.profile') throw Error('Kein GasPlanetSim-v1-Profil');
      importProfile(data);
    },
    setView: setGasView,
    sampleAtmosphere: (query) => gasPlanet.sample(query),
    createAnchor: (query) => gasPlanet.createAnchor(query),
    setProfile: (input) => {
      if (!isGas()) {
        $('bodyClass').value = 'gas';
        switchBodyClass();
      }
      rebuildGas(input);
    },
    families: Object.keys(G.families),
  });
  window.PlanetSim3 = Object.freeze({
    version: C.version,
    snapshot,
    auditSeams,
    exportProfile,
    importProfile,
    findLand,
    magnetism: magSummary,
    measureMagneticField: magMeasure,
    geology: () => ({
      rules: planet.rules,
      evidence: planet.evidence,
      recipe: planet.recipe,
      provinces: planet.provinces,
      craters: planet.craters,
      channels: planet.channels,
    }),
    sampleSurface: ({ latitudeRad, longitudeRad }) => {
      const s = surfaceSample(C.geographic(latitudeRad, longitudeRad));
      return {
        ...s,
        color: [...s.color],
        surfaceDetail: [...s.surfaceDetail],
        layers: s.layers.map((layer) => ({ ...layer })),
        processes: [...s.processes],
      };
    },
    atmosphereProfile: () => PlanetAtmoSim.profile(planet.profile),
    weatherAt: (latitudeRad = lat, longitudeRad = lon) => planetAtmo.sampleWeather(latitudeRad, longitudeRad),
    sampleBiome: ({ latitudeRad, longitudeRad }) => {
      const d = C.geographic(latitudeRad, longitudeRad),
        s = surfaceSample(d);
      return s.regionBiome ? { ...s.regionBiome } : null;
    },
    sampleLandscape: ({ latitudeRad, longitudeRad }) => {
      const d = C.geographic(latitudeRad, longitudeRad);
      return PlanetSimLandscape.habitat(planet.profile, surfaceSample(d), landscapeGround(d).slope);
    },
    sampleMaterial: ({ latitudeRad, longitudeRad, depthM = 0 }) =>
      planet.materialAtDepth(C.geographic(latitudeRad, longitudeRad), depthM),
    createAnchor: ({ latitudeRad, longitudeRad, offsetM = 0 }) =>
      C.anchor(planet, latitudeRad, longitudeRad, offsetM),
    setView: ({
      latitudeRad = lat,
      longitudeRad = lon,
      altitudeM = targetAltitude,
      tiltRad = tilt,
      headingRad = heading,
      immediate = false,
    } = {}) => {
      if (![latitudeRad, longitudeRad, altitudeM, tiltRad, headingRad].every(Number.isFinite))
        throw new TypeError('Ansicht benötigt endliche Zahlen');
      lat = C.clamp(latitudeRad, -Math.PI / 2, Math.PI / 2);
      lon = ((((longitudeRad + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
      targetAltitude = C.clamp(altitudeM, 2, planet.profile.radiusM * 30);
      tilt = C.clamp(tiltRad, 0, (170 * Math.PI) / 180);
      heading = headingRad;
      if (immediate) altitude = targetAltitude;
      $('tilt').value = (tilt * 180) / Math.PI;
      updateCamera();
    },
    dispose: () => {
      disposed = true;
      orbitRelief.dispose();
      nearLife.reset();
      terrainDetail.dispose();
      landscapeScatter.dispose();
      sun.shadow.dispose();
      landscapeTextures.forEach((t) => t.dispose());
      ++appearanceJob;
      if (appearanceWorker) appearanceWorker.terminate();
      appearanceCache.forEach((t) => t.dispose());
      appearanceCache.clear();
      emptyAppearance.dispose();
      disposers.forEach((fn) => fn());
      resizeObserver.disconnect();
      roots.forEach(destroy);
      gasView.dispose();
      planetAtmo.dispose();
      terrainMaterial.dispose();
      seaMaterial.dispose();
      renderer.dispose();
    },
  });
  /*{{src/weather/lab.js}}*/

  rebuild(planet.profile);
  resize();
  const previewView = new URL(location.href).searchParams.get('view');
  if (previewView === 'surface') PlanetSim3.setView({ altitudeM: 30, tiltRad: 1.35, immediate: true });
  if (previewView === 'wettersim') {
    $('type').value = 'temperate';
    rebuild(C.generateProfile(240923, 'temperate'));
    PlanetSim3.setView({
      altitudeM: 9000,
      tiltRad: 1.25,
      latitudeRad: (9.140625 * Math.PI) / 180,
      longitudeRad: (-33.046875 * Math.PI) / 180,
      immediate: true,
    });
  }
  if (previewView === 'global-weather') {
    $('type').value = 'temperate';
    rebuild(C.generateProfile(240923, 'temperate'));
    PlanetSim3.setView({
      altitudeM: 15000000,
      tiltRad: 0,
      latitudeRad: (15 * Math.PI) / 180,
      longitudeRad: (95 * Math.PI) / 180,
      headingRad: 0,
      immediate: true,
    });
  }
  if (previewView === 'weather-regions') {
    $('type').value = 'temperate';
    rebuild(C.generateProfile(240923, 'temperate'));
    PlanetSim3.setView({
      altitudeM: 473760,
      tiltRad: (52 * Math.PI) / 180,
      latitudeRad: (7.981 * Math.PI) / 180,
      longitudeRad: (28.4544 * Math.PI) / 180,
      headingRad: 0,
      immediate: true,
    });
  }
  if (previewView === 'clouds' || previewView === 'weather') {
    $('type').value = 'temperate';
    rebuild(C.generateProfile(240923, 'temperate'));
    PlanetSim3.setView(
      previewView === 'weather'
        ? {
            altitudeM: 63260,
            tiltRad: 0.05236,
            latitudeRad: (19.986 * Math.PI) / 180,
            longitudeRad: (68.084 * Math.PI) / 180,
            immediate: true,
          }
        : { altitudeM: 5500, tiltRad: 1.4, immediate: true },
    );
  }
  window.__P35R10VisibleRenderer = window.__P35R10VisibleRenderer || {
    active: true,
    mode: 'edge-index-topology',
    mutatedSurfaceVertices: 0,
    extraSeamMeshes: 0,
  };
  window.__P35R13TextureStabilization = {
    active: true,
    textureFadePx: [2, 14],
    reliefFadePx: [0.75, 5.5],
    localDetailFadePx: [0.1, 1.65],
    minimumTextureReflectance: 0.055,
  };
  parent.postMessage(
    { source: 'ForgePlanetSim', type: 'p3.5r10:ready', data: window.__P35R10VisibleRenderer },
    '*',
  );
  requestAnimationFrame(animate);
})();
