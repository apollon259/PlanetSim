/* PlanetGenesis R1 — physically coupled solid-planet generator.
 * Star → orbit/insolation → mass & bulk composition → radius (mass–radius) → interior heat & tectonic regime
 * → outgassed volatile inventory → escape (cosmic shoreline, XUV) → climate (grey greenhouse, water-vapour feedback,
 * carbonate–silicate cycle, runaway/moist greenhouse) → condensation/collapse → surface liquids and ices.
 * Scenarios only set formation priors; the physics decides the outcome. Output keeps the ScientificPlanetState schema. */
(function (root) {
  'use strict';
  const G = 6.6743e-11,
    M_E = 5.9722e24,
    R_E = 6371000,
    AU = 1.495978707e11,
    clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v),
    lerp = (a, b, t) => a + (b - a) * t;
  function rngFrom(seed) {
    let x = (seed ^ 0x9e3779b9) >>> 0;
    return () => {
      x = (x + 0x6d2b79f5) >>> 0;
      let z = x;
      z = Math.imul(z ^ (z >>> 15), z | 1);
      z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
      return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Saturation vapour pressures (Pa) via Clausius–Clapeyron around reference points.
  const cc = (L, T0, P0) => (T) => P0 * Math.exp(-(L / 8.314) * (1 / Math.max(1, T) - 1 / T0));
  const psatH2O = (T) => (T >= 273.16 ? cc(40650, 373.15, 101325)(T) : cc(51060, 273.16, 611.657)(T)),
    psatCO2 = cc(25200, 194.7, 101325),
    psatN2 = (T) => (T < 63.15 ? cc(7000, 63.15, 12520)(T) : cc(5600, 77.35, 101325)(T)),
    psatCH4 = (T) => (T < 90.7 ? cc(9700, 90.7, 11700)(T) : cc(8190, 111.7, 101325)(T));
  const tBoil = (L, T0) => (P) => 1 / (1 / T0 - (8.314 / L) * Math.log(Math.max(1, P) / 101325)),
    tbH2O = tBoil(40650, 373.15),
    tbCH4 = tBoil(8190, 111.7);
  const MOLAR = {
    N2: 0.0280134,
    CO2: 0.04401,
    H2O: 0.018015,
    CH4: 0.016043,
    SO2: 0.064066,
    Ar: 0.039948,
    H2: 0.002016,
    CO: 0.02801,
    O2: 0.031998,
    O3: 0.047998,
  };
  const STAR = {
    M: { m: [0.12, 0.55], xuv: 25, w: 0.36 },
    K: { m: [0.56, 0.84], xuv: 4, w: 0.27 },
    G: { m: [0.85, 1.12], xuv: 1, w: 0.25 },
    F: { m: [1.13, 1.45], xuv: 0.7, w: 0.12 },
  };
  // Formation priors. Ranges are priors, not outcomes. fluxRel: 'in'=relative to runaway limit, 'out'=relative to max-greenhouse limit, 'abs'=S/S⊕.
  const SCEN = {
    earthlike: {
      name: 'Erdähnlich',
      star: ['G', 'K'],
      mass: [0.55, 1.9],
      cmf: [0.26, 0.36],
      flux: ['hz', 0.15, 0.85],
      water: [5e-5, 3.2e-4],
      co2: [0.4, 2.5],
      n2: [0.4, 2.5],
      age: [1.5, 8],
      rot: [14, 60],
    },
    marslike: {
      name: 'Marsähnlich',
      star: ['G', 'K'],
      mass: [0.06, 0.25],
      cmf: [0.18, 0.3],
      flux: ['abs', 0.3, 0.62],
      water: [1e-5, 1e-4],
      co2: [0.1, 1],
      n2: [0.1, 1],
      age: [2.5, 8],
      rot: [16, 40],
    },
    venuslike: {
      name: 'Venusähnlich',
      star: ['G', 'K', 'F'],
      mass: [0.55, 1.6],
      cmf: [0.26, 0.36],
      flux: ['inner', 1.15, 2.4],
      water: [5e-5, 5e-4],
      co2: [0.6, 2.5],
      n2: [0.4, 2],
      age: [1.5, 8],
      rot: [200, 6000],
    },
    mercurylike: {
      name: 'Merkurähnlich',
      star: ['G', 'K', 'F'],
      mass: [0.03, 0.14],
      cmf: [0.55, 0.72],
      flux: ['abs', 3, 12],
      water: [1e-7, 1e-5],
      co2: [0.01, 0.2],
      n2: [0.01, 0.2],
      age: [2, 9],
      rot: [400, 1500],
    },
    moonlike: {
      name: 'Mondähnlicher Kleinkörper',
      star: ['G', 'K', 'M'],
      mass: [0.004, 0.04],
      cmf: [0.02, 0.15],
      flux: ['abs', 0.4, 2.5],
      water: [1e-7, 5e-6],
      co2: [0.01, 0.1],
      n2: [0.01, 0.1],
      age: [2, 9],
      rot: [20, 700],
    },
    icymoon: {
      name: 'Eiswelt (Europa/Ganymed-Typ)',
      star: ['G', 'K'],
      mass: [0.004, 0.03],
      cmf: [0.05, 0.15],
      flux: ['abs', 0.008, 0.06],
      water: [0.06, 0.5],
      co2: [0.05, 0.5],
      n2: [0.02, 0.4],
      age: [2, 8],
      rot: [30, 400],
      tidal: [0.5, 0.002, 0.12],
    },
    titanlike: {
      name: 'Titan-artig',
      star: ['G', 'K'],
      mass: [0.012, 0.04],
      cmf: [0.05, 0.15],
      flux: ['abs', 0.009, 0.02],
      water: [0.3, 0.5],
      co2: [0.05, 0.3],
      n2: [80, 250],
      ch4: [30, 400],
      age: [3, 8],
      rot: [100, 500],
      tidal: [0.2, 0.002, 0.02],
    },
    dwarfice: {
      name: 'Eiszwerg (Pluto/Triton-Typ)',
      star: ['G', 'K'],
      mass: [0.0015, 0.006],
      cmf: [0.03, 0.1],
      flux: ['abs', 0.0004, 0.003],
      water: [0.25, 0.45],
      co2: [0.05, 0.3],
      n2: [30, 200],
      ch4: [0.5, 5],
      age: [3, 8],
      rot: [50, 200],
    },
    ocean: {
      name: 'Ozeanwelt',
      star: ['G', 'K', 'M'],
      mass: [0.7, 4],
      cmf: [0.15, 0.3],
      flux: ['hz', 0.1, 0.9],
      water: [0.01, 0.25],
      co2: [0.3, 2],
      n2: [0.4, 2],
      age: [1, 8],
      rot: [12, 60],
    },
    snowball: {
      name: 'Schneeball-Welt',
      star: ['G', 'K'],
      mass: [0.4, 1.6],
      cmf: [0.25, 0.35],
      flux: ['out', 0.75, 1.4],
      water: [1e-4, 8e-4],
      co2: [0.001, 0.02],
      n2: [0.4, 2],
      age: [1, 8],
      rot: [14, 50],
      weak: true,
    },
    superearth: {
      name: 'Supererde',
      star: ['G', 'K', 'M'],
      mass: [2.2, 7.5],
      cmf: [0.2, 0.4],
      flux: ['abs', 0.2, 1.6],
      water: [5e-5, 1e-3],
      co2: [0.4, 3],
      n2: [0.4, 3],
      age: [1, 9],
      rot: [10, 60],
    },
    lava: {
      name: 'Lavawelt (heißer Exoplanet)',
      star: ['G', 'K', 'M'],
      mass: [0.8, 6],
      cmf: [0.25, 0.4],
      flux: ['abs', 60, 300],
      water: [1e-6, 1e-4],
      co2: [0.05, 1],
      n2: [0.05, 1],
      age: [0.5, 7],
      rot: [0, 0],
      locked: true,
    },
    mdwarfhz: {
      name: 'Gebundene M-Zwerg-Welt',
      star: ['M'],
      mass: [0.5, 3],
      cmf: [0.22, 0.36],
      flux: ['hz', 0.15, 0.85],
      water: [5e-5, 2e-3],
      co2: [0.4, 2.5],
      n2: [0.4, 2.5],
      age: [1, 10],
      rot: [0, 0],
      locked: true,
    },
    coldsuper: {
      name: 'Kalte Supererde',
      star: ['K', 'M', 'G'],
      mass: [2, 6],
      cmf: [0.2, 0.35],
      flux: ['abs', 0.04, 0.2],
      water: [1e-4, 5e-3],
      co2: [0.5, 3],
      n2: [1, 6],
      age: [2, 9],
      rot: [12, 50],
    },
  };
  const ORDER = Object.keys(SCEN);
  function star(r, types) {
    const t = types[Math.floor(r() * types.length)],
      s = STAR[t],
      m = lerp(s.m[0], s.m[1], r()),
      L = m < 0.43 ? 0.23 * Math.pow(m, 2.3) : Math.pow(m, 4),
      Teff = 5772 * Math.pow(m, 0.505) * (m < 0.43 ? 1.04 : 1),
      life = 10 * Math.pow(m, -2.5);
    const t5 = Teff - 5780,
      sIn = 1.107 + 1.332e-4 * t5 + 1.58e-8 * t5 * t5,
      sOut = 0.356 + 6.171e-5 * t5 + 1.698e-9 * t5 * t5;
    return {
      type: t,
      massSun: m,
      luminositySun: L,
      teffK: Teff,
      lifetimeGyr: life,
      xuv: s.xuv,
      hzInnerS: sIn,
      hzOuterS: sOut,
    };
  }
  function generate(seed, opt = {}) {
    const reqScen = opt.template && SCEN[opt.template] ? opt.template : null,
      locks = opt.locks || {};
    let last = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const r = rngFrom((seed + attempt * 7919) >>> 0),
        scen = reqScen || ORDER[Math.floor(r() * ORDER.length)],
        out = solve(seed, scen, r, locks);
      out.plausibility.attempts = attempt + 1;
      last = out;
      if (out.plausibility.status !== 'RESAMPLE') return out;
    }
    return last;
  }
  function solve(seed, scen, r, locks) {
    const S = SCEN[scen],
      rr = (a, b) => lerp(a, b, r()),
      lr = (a, b) => Math.exp(lerp(Math.log(a), Math.log(b), r())),
      repairs = [],
      L = (k, v) => (locks[k]?.locked ? Number(locks[k].value) : v);
    const st = star(r, S.star);
    // orbit / insolation
    let flux;
    const f = S.flux;
    if (f[0] === 'hz')
      flux = Math.exp(
        lerp(Math.log(st.hzOuterS * 1.05), Math.log(st.hzInnerS * 0.97), lerp(f[1], f[2], r())),
      );
    else if (f[0] === 'inner') flux = st.hzInnerS * rr(f[1], f[2]);
    else if (f[0] === 'out') flux = st.hzOuterS * rr(f[1], f[2]);
    else flux = lr(f[1], f[2]);
    flux = L('stellarFluxEarth', flux);
    const aAU = Math.sqrt(st.luminositySun / flux),
      orbitS = 365.25 * 86400 * Math.sqrt(aAU ** 3 / st.massSun),
      ageGyr = L('ageMa', rr(S.age[0], Math.min(S.age[1], st.lifetimeGyr * 0.9)) * 1000) / 1000;
    // bulk composition (mass fractions)
    const Mearth = lr(S.mass[0], S.mass[1]),
      cmf = rr(S.cmf[0], S.cmf[1]),
      W = lr(S.water[0], S.water[1]),
      Vc = 6e-5 * lr(S.co2[0], S.co2[1]),
      Vn = 6.7e-7 * lr(S.n2[0], S.n2[1]),
      Vm = S.ch4 ? 6.7e-7 * lr(S.ch4[0], S.ch4[1]) : 6.7e-8 * r();
    const vol = Vc + Vn + Vm,
      sil = Math.max(0.01, 1 - cmf - W - vol),
      comp = { metalFraction: cmf, silicateFraction: sil, iceFraction: W, volatileFraction: vol };
    // mass–radius: uncompressed mixture density × self-compression (≈ Earth 1.36, Mars 1.05, Moon 1.01)
    const rho0 = 1 / (cmf / 7900 + sil / 3300 + W / 1250 + vol / 1500),
      compress = 1 + 0.36 * Math.pow(Mearth, 0.75) * (1 - 0.35 * Math.min(1, W * 3)),
      rho = L('bulkDensityKgM3', rho0 * compress);
    const mass = Mearth * M_E,
      radius = L('radiusM', Math.cbrt((3 * mass) / (4 * Math.PI * rho))),
      g = (G * mass) / radius ** 2,
      vesc = Math.sqrt((2 * G * mass) / radius),
      area = 4 * Math.PI * radius ** 2;
    // rotation / tidal locking
    const lockedT = S.locked || (aAU < 0.45 * Math.cbrt(st.massSun) * Math.pow(Mearth, 0.1) && r() < 0.85),
      rot = L('rotationPeriodS', lockedT ? orbitS : 3600 * lr(S.rot[0], S.rot[1])),
      tilt = L('axialTiltDeg', lockedT ? r() * 3 : Math.min(180, Math.abs(23 * Math.tan((r() - 0.5) * 2.6))));
    // interior: radiogenic + secular cooling scale with size; optional tidal heating
    const tidal = S.tidal && r() < S.tidal[0] ? lr(S.tidal[1], S.tidal[2]) : 0,
      qRad = 0.087 * Math.pow(radius / R_E, 1.3) * ((sil + 0.3 * cmf) / 0.78) * Math.exp(-(ageGyr - 4.5) / 4),
      heat = L('surfaceHeatFluxWm2', Math.max(0.002, qRad + tidal));
    const diff = clamp(0.35 + 0.6 * Math.min(1, Mearth / 0.02) + (W > 0.05 ? -0.1 : 0), 0.1, 1);
    // climate solve (needs regime → needs liquid water → iterate twice)
    const xi0 = Math.log10(
        Math.pow(vesc / 5900, 4) / (flux * st.xuv * Math.pow(Math.max(0.3, ageGyr / 4.5), -0.3)),
      ),
      tauLoss = 0.5 * Math.pow(10, 2 * xi0),
      remain = Math.exp(-ageGyr / Math.max(1e-6, tauLoss));
    const fOut = clamp(0.25 + 0.75 * diff * Math.min(1, heat / 0.02 + 0.4)),
      colKg = (m) => (m * mass) / area; // kg per m²
    let co2Col = colKg(Vc) * fOut * remain,
      n2Col = colKg(Vn) * fOut * Math.min(1, remain * 1.15),
      ch4Col = colKg(Vm) * fOut * Math.pow(remain, 1.6),
      h2oCol = colKg(W) * (W > 0.02 ? 1 : fOut);
    const icyBody = W > 0.05;
    let waterLoss = 0;
    // hydrosphere loss: runaway greenhouse + photolysis (Venus) when insolation exceeds the runaway limit
    if (flux > st.hzInnerS * 0.98 && !icyBody) {
      const tw = 0.25 * Math.pow(Mearth, 0.5) * (st.xuv > 2 ? 0.4 : 1);
      waterLoss = 1 - Math.exp((-ageGyr / tw) * clamp((flux / st.hzInnerS - 0.9) * 3, 0, 4));
      h2oCol *= 1 - waterLoss;
    }
    // escape also strips water from small bodies (non-icy)
    if (!icyBody) h2oCol *= Math.min(1, Math.pow(remain, 0.7));
    const hotLava = flux > 40;
    if (hotLava) {
      co2Col *= 0.05;
      n2Col *= 0.05;
      h2oCol *= 0.01;
    }
    // CH4 survives photolysis only in reduced/cold atmospheres
    if (scen !== 'titanlike' && scen !== 'dwarfice') ch4Col *= W > 0.05 ? 0.3 : 0.002;
    // albedo, greenhouse and phase iteration. Start from the full inventory (no artificial collapse at step 0)
    const waterTotalP = h2oCol * g,
      runaway = flux > st.hzInnerS && !icyBody && waterTotalP > 0 && waterLoss < 0.995;
    let T = 278.6 * Math.pow(flux * 0.7, 0.25),
      P = (co2Col + n2Col + ch4Col) * g,
      albedo = 0.3,
      pc = {},
      iceCover = 0,
      regime = 'stagnant',
      mixing = { collapsed: [] };
    let ocean = !S.weak && !runaway && waterTotalP > 5e3 && flux < st.hzInnerS,
      pCO2w = Math.min(co2Col * g, 40);
    const iceA = rr(0.35, 0.72),
      tTarget = rr(279, 300);
    if (S.weak) iceCover = 1;
    for (let it = 0; it < 60; it++) {
      const tCold = T - 0.6 * contrast(P, rot, tilt, lockedT, T, g),
        gasP = (x) => x * g;
      let pCO2 = gasP(co2Col),
        pN2 = gasP(n2Col),
        pCH4 = gasP(ch4Col);
      // carbonate–silicate cycle: liquid water draws CO2 into carbonates; weaker without plate recycling
      if (ocean) {
        pCO2w = Math.min(
          gasP(co2Col),
          Math.max(5, pCO2w * Math.exp(clamp((tTarget - T) / (regime === 'plate' ? 8 : 20), -1, 1))),
        );
        pCO2 = pCO2w;
      }
      const collapsed = [];
      const tIce = T < 80 ? Math.max(tCold, T * 0.96) : tCold,
        cCO2 = psatCO2(tCold),
        cN2 = psatN2(tIce),
        cCH4 = T < 120 && T > 85 ? psatCH4(Math.max(tCold, T - 2)) * 0.6 : psatCH4(tIce);
      if (pCO2 > cCO2) {
        collapsed.push('CO2');
        pCO2 = cCO2;
      }
      if (pN2 > cN2) {
        collapsed.push('N2');
        pN2 = cN2;
      }
      if (pCH4 > cCH4) {
        collapsed.push('CH4');
        pCH4 = cCH4;
      }
      let pH2O = runaway ? waterTotalP : Math.min(waterTotalP, psatH2O(T) * (ocean ? 0.6 : 0.15));
      const pSO2 = (regime !== 'stagnant' || heat > 0.05) && !ocean ? Math.min(pCO2 * 0.00015, 200) : 0;
      P = pCO2 + pN2 + pCH4 + pH2O + pSO2 + (pN2 + pCO2) * 0.01;
      // Bond albedo = surface below a cloud/haze layer with its own reflectance and coverage
      const Pbar = P / 1e5,
        surfA = icyBody || iceCover > 0.5 ? iceA : ocean ? 0.1 : cmf > 0.5 ? 0.1 : 0.16,
        water =
          pH2O > 200 && P > 2e4
            ? { c: clamp(0.25 + 0.25 * Math.log10(1 + Pbar) + (ocean ? 0.2 : 0), 0, 0.75), a: 0.55 }
            : null,
        sulf = pSO2 > 20 && Pbar > 5 ? { c: 1, a: 0.76 } : null,
        haze = pCH4 > 300 && Pbar > 0.3 ? { c: clamp(Pbar / 1.5), a: 0.22 } : null,
        dust = !ocean && Pbar > 0.002 && Pbar < 0.5 && !icyBody ? { c: 0.3, a: 0.25 } : null;
      let A = surfA;
      for (const L of [water, dust, haze, sulf]) if (L) A = A * (1 - L.c) + L.a * L.c;
      albedo = L('albedo', clamp(A, 0.03, 0.85));
      const Teq = 278.6 * Math.pow(flux * (1 - albedo), 0.25),
        tau =
          5.3 * Math.pow(pCO2 / 1e5, 0.72) +
          0.8 * Math.sqrt(pH2O / 1023) +
          0.12 * Math.pow(Pbar, 1.4) +
          1.4 * Math.sqrt(pCH4 / 1e5) +
          0.4 * Math.sqrt(pSO2 / 1e5),
        Tn = Teq * Math.pow(1 + 0.75 * tau, 0.25) + heat * 3;
      T = lerp(T, Math.min(Tn, 3000), 0.35);
      if (it > 8) {
        ocean = !runaway && P > 611.657 && T > 271 && T < tbH2O(P) && waterTotalP - pH2O > 0;
        iceCover = !ocean && T < 273.15 && h2oCol > 1 ? clamp((273.15 - T) / 20) : 0;
      }
      regime =
        Mearth > 0.25 && Mearth < 8 && ocean && heat > 0.03 && T < 500
          ? 'plate'
          : heat > 0.06 && T < 900
            ? 'episodic'
            : 'stagnant';
      pc = { CO2: pCO2, N2: pN2, CH4: pCH4, H2O: pH2O, SO2: pSO2, Ar: (pN2 + pCO2) * 0.01 };
      mixing = { teq: Teq, tau, collapsed };
    }
    if (hotLava) {
      T = Math.max(T, 278.6 * Math.pow(flux * (1 - albedo), 0.25) * 1.1);
    }
    // ---- atmospheric chemistry beyond the outgassed bulk inventory (own random stream: does not shift the other priors)
    const rc = rngFrom((((seed >>> 0) * 2654435761) ^ 0x5bd1e995) >>> 0),
      rq = (a, b) => lerp(a, b, rc()),
      lq = (a, b) => Math.exp(lerp(Math.log(a), Math.log(b), rc()));
    const chem = {
      biosphere: 'none',
      oxygenSource: 'none',
      oxygenOnsetGyr: null,
      ozoneColumnDU: 0,
      stellarTeffK: st.teffK,
      surfaceOxidation: null,
      notes: [],
    };
    if (P > 0.05) {
      // radiogenic argon: 40K decay (t1/2 = 1.25 Gyr) x outgassing efficiency x retention; Earth ~ 930 Pa
      const colRel = mass / area / (M_E / (4 * Math.PI * R_E * R_E)),
        k40 = (1 - Math.exp(-ageGyr * 0.554)) / (1 - Math.exp(-4.5 * 0.554));
      pc.Ar =
        930 *
        colRel *
        (g / 9.81) *
        (fOut / 0.85) *
        Math.min(1, remain * 1.1) *
        k40 *
        (hotLava ? 0.05 : 1) *
        (W > 0.05 ? 0.002 : 1) *
        rq(0.6, 1.5);
      if (T < 84)
        pc.Ar = Math.min(pc.Ar, 6.9e4 * Math.exp(-(6450 / 8.314) * (1 / Math.max(20, T) - 1 / 83.8)));
      // biosphere: requires surface liquid water, a temperate climate and nutrient recycling; oxygenic photosynthesis
      // oxidises the atmosphere only after the crust/mantle sinks are titrated (Earth: GOE ~2.4 Ga, NOE ~0.6 Ga)
      const habitable = ocean && T > 268 && T < 330 ? (regime === 'plate' ? 1 : 0.35) : 0;
      if (habitable > 0 && ageGyr > 0.6 && rc() < 0.8 * habitable) {
        chem.biosphere = 'anoxic';
        const tGOE = rq(1.3, 3.2) * (st.type === 'M' ? 1.25 : 1),
          tNOE = tGOE + rq(0.8, 2.2);
        if (ageGyr > tGOE) {
          chem.biosphere = 'oxygenic';
          chem.oxygenSource = 'photosynthesis';
          chem.oxygenOnsetGyr = tGOE;
          pc.O2 = (ageGyr > tNOE ? lq(0.08, 0.3) : lq(0.002, 0.03)) * 1e5;
          pc.CH4 = Math.max(pc.CH4 * 0.002, P * rq(0.8, 3) * 1e-6); // CH4 oxidised to ppm level
        } else {
          pc.CH4 = Math.max(pc.CH4, P * lq(2e-4, 5e-3));
          chem.notes.push('anoxische Biosphäre: biogenes Methan');
        }
      }
      // abiotic O2 from water photolysis + hydrogen escape (M-dwarf pre-main-sequence runaway); hot surfaces oxidise it away
      if (!pc.O2 && waterLoss > 0.02 && !hotLava) {
        const lostP = colKg(W) * g * waterLoss;
        if (T < 500) {
          pc.O2 = Math.min(2e6, lostP * 0.889 * (st.type === 'M' ? lq(0.002, 0.03) : lq(1e-5, 1e-4)));
          if (pc.O2 > 10) {
            chem.oxygenSource = 'abiotic: H2O-Photolyse + H-Verlust';
          }
        } else chem.notes.push('Sauerstoff aus Wasserverlust in Kruste gebunden');
      }
      // CO2 photolysis in dry CO2 atmospheres (Mars: CO 0.07 %, O2 0.13 %; Venus: CO ~20 ppm)
      if (!ocean && pc.CO2 > 0) {
        const thin = P < 2e4;
        pc.CO = pc.CO2 * (thin ? lq(3e-4, 1.5e-3) : lq(1e-5, 5e-5));
        if (!pc.O2) pc.O2 = thin ? pc.CO * rq(1.3, 2.2) : pc.CO * 0.01;
        if (pc.O2 > 0 && chem.oxygenSource === 'none') chem.oxygenSource = 'abiotic: CO2-Photolyse';
      }
      // ozone column from O2 (Chapman chemistry); M dwarfs have little near-UV for O2 photolysis
      if (pc.O2 > 0.1) {
        const pal = pc.O2 / 21200;
        chem.ozoneColumnDU =
          300 *
          Math.pow(Math.min(pal, 4), 0.42) *
          (st.type === 'M' ? 0.55 : st.type === 'K' ? 0.85 : st.type === 'F' ? 1.15 : 1);
        pc.O3 = chem.ozoneColumnDU * 2.687e20 * (0.029 / 6.022e23) * g;
      }
      P = Object.values(pc).reduce((a, b) => a + b, 0);
    }
    chem.surfaceOxidation = null;
    const meanT = L('meanSurfaceTemperatureK', T),
      Ptot = L('surfacePressurePa', P < 0.05 ? 0 : P);
    // liquids and ices
    const PwaterFree = Math.max(0, h2oCol * g - pc.H2O),
      waterGEL = PwaterFree / g / 1000;
    let liquid = 'none',
      gel = 0,
      surfaceIceM = 0;
    if (meanT > 273.15 && meanT < tbH2O(Ptot) && Ptot > 611.657 && waterGEL > 0.5) {
      liquid = 'water';
      gel = waterGEL;
    } else if (meanT > 90.7 && meanT < tbCH4(Ptot) && Ptot > 11700 && ch4Col > 0) {
      const methaneGEL = Math.max(0, ch4Col - pc.CH4 / g) / 420;
      if (methaneGEL > 0.05) {
        liquid = 'methane';
        gel = Math.min(methaneGEL, 60);
      }
    }
    if (liquid !== 'water' && meanT < 273.15) surfaceIceM = icyBody ? 0 : Math.min(waterGEL, 6000);
    if (mixing.collapsed.length)
      surfaceIceM += ((co2Col - pc.CO2 / g) / 1560 + (n2Col - pc.N2 / g) / 1030) / 1000;
    // surface material: hydrosphere thicker than ~30 km → the solid surface is water ice (or a global ocean)
    const hydroThicknessM = (W * mass) / area / 1000,
      surfaceMaterial = icyBody && meanT < 273.15 ? 'waterIce' : 'silicate';
    const contrastK = L('latitudinalContrastK', contrast(Ptot, rot, tilt, lockedT, meanT, g));
    // geology/shell
    const kCond = surfaceMaterial === 'waterIce' ? 3 : 2.5,
      dT = surfaceMaterial === 'waterIce' ? Math.max(20, 250 - meanT) : Math.max(150, 1300 - meanT),
      Te = L('mechanicalThicknessM', clamp(((kCond * dT) / heat) * 0.6, 1000, radius * 0.12));
    const mafic = clamp((regime === 'plate' ? 0.38 : 0.68) + rr(-0.08, 0.08) + (cmf > 0.5 ? -0.2 : 0)),
      oxid = clamp(
        (waterLoss > 0.5 ? 0.75 : liquid === 'water' ? 0.42 : 0.15) +
          (scen === 'marslike' ? 0.35 : 0) +
          (cmf > 0.5 ? -0.1 : 0) +
          rr(-0.05, 0.05) +
          (pc.O2 > 1e3 ? 0.15 : 0),
      );
    chem.surfaceOxidation = oxid;
    // composition of the atmosphere
    let atmComp = {};
    if (Ptot > 0) {
      const s = Object.values(pc).reduce((a, b) => a + b, 0) || 1;
      for (const [k, v] of Object.entries(pc)) if (v / s > 1e-8) atmComp[k] = v / s;
    } else atmComp = { vacuum: 1 };
    const molar =
      Ptot > 0 ? Object.entries(atmComp).reduce((a, [k, v]) => a + (MOLAR[k] || 0.028) * v, 0) : 0;
    const pressureClass =
        Ptot <= 0.1
          ? 'vacuum'
          : Ptot < 100
            ? 'trace'
            : Ptot < 1e4
              ? 'thin'
              : Ptot < 3e5
                ? 'moderate'
                : Ptot < 5e6
                  ? 'dense'
                  : 'extreme',
      temperatureClass =
        meanT < 90
          ? 'ultracold'
          : meanT < 180
            ? 'cold'
            : meanT < 260
              ? 'temperate-cold'
              : meanT < 330
                ? 'temperate'
                : meanT < 600
                  ? 'hot'
                  : 'ultrahot';
    const retained = clamp(
      0.15 * Math.log10(1 + Ptot / 1e5) +
        0.3 * Math.min(1, gel / 2500) +
        0.08 * Math.min(1, surfaceIceM / 500) +
        0.1 * Math.min(1, hydroThicknessM / 50000),
    );
    // emergent classification (what the physics produced)
    const cls = classify({
      Mearth,
      cmf,
      meanT,
      Ptot,
      liquid,
      gel,
      surfaceMaterial,
      iceCover,
      flux,
      lockedT,
      hotLava,
      runaway,
      waterLoss,
      surfaceIceM,
      hydroThicknessM,
    });
    // plausibility gate (RESAMPLE only for states outside the supported solid-surface model space)
    const rep = [];
    let status = 'ACCEPT';
    if (meanT > 2200) {
      status = 'RESAMPLE';
      rep.push('Oberfläche > 2200 K: keine feste Oberfläche im Modellraum');
    }
    if (Ptot > 2e7) {
      status = 'RESAMPLE';
      rep.push('Druck > 200 bar: außerhalb des Modellraums fester Oberflächen');
    }
    if (Mearth > 8) {
      status = 'RESAMPLE';
    }
    if (gel > 10000 && liquid === 'water') {
      repairs.push('Ozeantiefe > 10 km: als globaler Ozean modelliert');
      gel = 10000;
    }
    const sp = {
      modelVersion: 4,
      generator: {
        version: 5,
        model: 'R1-PlanetGenesis',
        seed,
        scenario: scen,
        scenarioName: S.name,
        templateAuthority: false,
        formationState: {
          scenario: scen,
          starType: st.type,
          starTeffK: st.teffK,
          orbitAU: aAU,
          formationWaterMassFraction: W,
        },
      },
      star: {
        spectralType: st.type,
        massSun: st.massSun,
        luminositySun: st.luminositySun,
        effectiveTemperatureK: st.teffK,
        xuvActivity: st.xuv,
        habitableZoneS: { inner: st.hzInnerS, outer: st.hzOuterS },
      },
      orbit: { semiMajorAxisAU: aAU, periodS: orbitS, tidallyLocked: lockedT },
      body: {
        radiusM: radius,
        bulkDensityKgM3: rho,
        ageMa: ageGyr * 1000,
        rotationPeriodS: rot,
        axialTiltDeg: tilt,
      },
      composition: comp,
      interior: {
        differentiation: diff,
        surfaceHeatFluxWm2: heat,
        tidalHeatingWm2: tidal,
        tectonicRegime: regime,
      },
      shell: {
        mechanicalThicknessM: Te,
        maficFraction: mafic,
        oxidationState: oxid,
        surfaceMaterial,
        hydrosphereThicknessM: hydroThicknessM,
      },
      atmosphere: {
        present: Ptot > 0.1,
        surfacePressurePa: Ptot,
        meanMolarMassKgMol: molar,
        composition: atmComp,
        pressureClass,
        partialPressuresPa: pc,
        collapsedSpecies: mixing.collapsed,
        retention: { shorelineXi: xi0, remainingFraction: remain },
        retentionPotential: remain,
        outgassingPotential: fOut,
        escapeSeverity: clamp(-xi0 + 1, 0, 4),
        runawayGreenhouse: runaway,
        waterLossFraction: waterLoss,
        opticalDepth: mixing.tau,
        chemistry: chem,
      },
      volatiles: {
        dominantLiquidClass: liquid,
        globalEquivalentLayerM: gel,
        retainedFraction: retained,
        inventory: retained,
        surfaceIceEquivalentM: surfaceIceM,
        waterColumnKgM2: h2oCol,
      },
      thermal: {
        stellarFluxEarth: flux,
        equilibriumTemperatureK: mixing.teq,
        greenhouseDeltaK: meanT - mixing.teq,
        meanSurfaceTemperatureK: meanT,
        latitudinalContrastK: contrastK,
        albedo,
        temperatureClass,
        tidallyLocked: lockedT,
      },
      derived: { massKg: mass, gravityMs2: g, surfaceAreaM2: area, escapeVelocityMs: vesc },
      classification: cls,
      plausibilityReport: {
        status: repairs.length && status === 'ACCEPT' ? 'REPAIR' : status,
        repairs: repairs.concat(rep),
        modelRange: 'feste Oberflächen, 0,0015–8 Erdmassen, ≤ 200 bar, ≤ 2200 K',
      },
      provenance: {
        generated: true,
        seed,
        model: 'R1-PlanetGenesis',
        templateAuthority: false,
        referenceFamilyAuthority: false,
        continuousFormationSpace: true,
      },
    };
    return { scientificPlanet: sp, classification: cls, plausibility: sp.plausibilityReport };
  }
  // Equator–pole (or day–night) contrast damped by the radiative time constant τ = P·cp/(g·σ·T³)
  function contrast(P, rot, tilt, locked, T = 250, g = 9.81) {
    const tauRad = (P * 1000) / (Math.max(0.05, g) * 5.670374419e-8 * Math.max(20, T) ** 3),
      c0 =
        (locked ? 0.75 : 0.45) *
        T *
        Math.pow(Math.max(3600, rot) / 86400, 0.08) *
        (1 + 0.35 * Math.sin((Math.min(90, tilt) * Math.PI) / 180));
    return clamp(c0 / (1 + tauRad / 4e6), 0, 260);
  }
  function classify(x) {
    let id, name;
    if (x.hotLava) {
      id = 'lava';
      name = 'Lavawelt';
    } else if (x.runaway && x.Ptot > 2e6) {
      id = 'venus';
      name = 'Venusähnliche Treibhauswelt';
    } else if (x.surfaceMaterial === 'waterIce' && x.Ptot > 5e4 && x.liquid === 'methane') {
      id = 'titan';
      name = 'Titan-artige Methanwelt';
    } else if (x.surfaceMaterial === 'waterIce' && x.Ptot > 5e4) {
      id = 'titan-dry';
      name = 'Eiswelt mit dichter Stickstoffatmosphäre';
    } else if (x.surfaceMaterial === 'waterIce' && x.Mearth < 0.008 && x.meanT < 70) {
      id = 'dwarfice';
      name = 'Eiszwerg';
    } else if (x.surfaceMaterial === 'waterIce') {
      id = 'icy';
      name = 'Eiswelt';
    } else if (x.liquid === 'water' && x.gel >= 4200) {
      id = 'ocean';
      name = 'Ozeanwelt';
    } else if (x.liquid === 'water' && x.Mearth > 2) {
      id = 'superearth-wet';
      name = 'Supererde mit Ozeanen';
    } else if (x.liquid === 'water' && x.Mearth < 0.3) {
      id = 'smallwet';
      name = 'Kleine feuchte Welt (Früh-Mars-Typ)';
    } else if (x.liquid === 'water') {
      id = 'earthlike';
      name = x.lockedT ? 'Gebundene erdähnliche Welt' : 'Erdähnliche Welt';
    } else if (x.iceCover > 0.5 && x.surfaceIceM > 50) {
      id = 'snowball';
      name = 'Schneeball-Welt';
    } else if (x.Ptot > 5e5 && x.meanT > 400) {
      id = 'venus';
      name = 'Venusähnliche Treibhauswelt';
    } else if (x.cmf > 0.5 && x.Ptot < 100) {
      id = 'mercury';
      name = 'Merkurähnliche Eisenwelt';
    } else if (x.Ptot < 100 && x.Mearth < 0.05) {
      id = 'moon';
      name = 'Luftloser Kleinkörper';
    } else if (x.Ptot < 3e4 && x.meanT < 280) {
      id = 'mars';
      name = 'Marsähnliche kalte Wüste';
    } else if (x.Mearth > 2) {
      id = 'superearth-dry';
      name = 'Trockene Supererde';
    } else if (x.Ptot < 100) {
      id = 'airless';
      name = 'Luftlose Gesteinswelt';
    } else {
      id = 'desert';
      name = 'Wüstenwelt';
    }
    return { id, name };
  }
  root.PlanetGenesis = Object.freeze({
    version: 'R1',
    scenarios: Object.fromEntries(Object.entries(SCEN).map(([k, v]) => [k, v.name])),
    generate,
    psatH2O,
    tbH2O,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
