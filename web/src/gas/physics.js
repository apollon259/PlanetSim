/* GasPlanetSim 3 · physics. Pure functions, no rendering, usable on the main thread and inside the simulation worker.
 * Real scale throughout: pressure in bar, heights in metres above the 1-bar level, winds in m/s, time in seconds.
 *  - Temperature: dry adiabat of the H2/He envelope below a radiative skin (smooth blend), anchored at the 1-bar temperature.
 *  - Heights: hydrostatic integration dz = -H dln p with H = R T / (M g(r)).
 *  - Clouds: equilibrium condensation. Saturation from Clausius-Clapeyron fits (NH3, H2O, CH4, H2S, NH4SH) and from the
 *    condensation curves of Visscher et al. 2010 / Morley et al. 2012 for the refractory species of hot planets.
 *  - Abundances: solar mole fractions scaled by the metallicity of the envelope (from the methane fraction for cold planets,
 *    from the family for hot ones, where carbon is in CO). NH3 + H2S are first bound into NH4SH; only the excess condenses on its own.
 *  - Jets: eddy-driven zonal jets whose spacing follows the Rhines scale L = pi sqrt(2U/beta), beta = 2 Omega cos(lat) / R.
 *    Gas giants: prograde equatorial jet with twin peaks; ice giants: retrograde equator, prograde mid/high latitudes.
 *    Belts and zones follow from the shear: anticyclonic shear (relative vorticity against f) is upwelling = zone. */
function GasPhysics3Factory() {
  'use strict';
  const RG = 8.314462618,
    GRAV = 6.6743e-11,
    LN10 = Math.LN10;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // solar mole fractions relative to the H2/He gas (Lodders 2003, rounded)
  const SOLAR = {
    H2O: 1.0e-3,
    NH3: 1.4e-4,
    H2S: 2.7e-5,
    CH4: 5.0e-4,
    MgSiO3: 6.6e-5,
    Fe: 6.0e-5,
    Na2S: 1.7e-6,
    KCl: 2.3e-7,
    ZnS: 7.0e-8,
  };
  // name, sedimentation efficiency f_sed (settling speed relative to the eddy mixing velocity, Ackerman & Marley 2001), optical weight
  const SPECIES = {
    CH4: { name: 'Methan-Eis', fsed: 2.0, opt: 1.0 },
    NH3: { name: 'Ammoniak-Eis', fsed: 2.5, opt: 1.0 },
    H2S: { name: 'Schwefelwasserstoff-Eis', fsed: 2.0, opt: 0.9 },
    NH4SH: { name: 'Ammoniumhydrogensulfid', fsed: 2.0, opt: 0.85 },
    H2O: { name: 'Wasser / Wassereis', fsed: 4.0, opt: 0.8 },
    ZnS: { name: 'Zinksulfid', fsed: 0.8, opt: 0.7 },
    KCl: { name: 'Kaliumchlorid', fsed: 0.8, opt: 0.7 },
    Na2S: { name: 'Natriumsulfid', fsed: 1.0, opt: 0.75 },
    MgSiO3: { name: 'Silikat (Enstatit)', fsed: 1.5, opt: 0.9 },
    Fe: { name: 'Eisen', fsed: 2.5, opt: 0.6 },
  };
  // condensation curves 1e4/Tc = a - b log10 P - c [M/H]  (P in bar)
  const CURVE = {
    MgSiO3: [6.26, 0.35, 0.7],
    Fe: [5.44, 0.48, 0.48],
    Na2S: [10.05, 0.72, 1.08],
    KCl: [12.479, 0.879, 0.879],
    ZnS: [12.52, 0.63, 1.26],
  };
  // saturation vapour pressure in bar
  function eSat(id, T, mh) {
    if (id === 'NH3') return Math.exp(10.53 - 2161 / T - 86596 / (T * T));
    if (id === 'CH4') return Math.exp(10.7 - 1165 / T);
    if (id === 'H2S') return Math.exp(13.34 - 2770 / T);
    if (id === 'H2O')
      return T < 273.16
        ? 611.657e-5 * Math.exp((22.452 * (T - 273.16)) / (T - 0.61))
        : 611.2e-5 * Math.exp((17.67 * (T - 273.15)) / (T - 29.65));
    return NaN;
  }
  function setup(p) {
    const M = p.molarMassKgMol,
      R = p.radiusM,
      g1 = (GRAV * p.massKg) / (R * R),
      Om = (2 * Math.PI) / (p.rotationHours * 3600);
    const hot = p.temperature1BarK > 350,
      ice = p.kind === 'iceGiant';
    // metallicity: cold envelopes show it in methane; hot ones keep carbon as CO, so use the family class
    const Z = clamp(Math.max(p.methaneFraction / (SOLAR.CH4 * 1.6), ice ? 25 : 3), 1, 200),
      mh = Math.log10(Z);
    const kappa = 0.29,
      skin = 0.62;
    const Tof = (pb) => {
      const a = Math.pow(pb, kappa);
      return (p.temperature1BarK * Math.pow(a * a * a * a + skin ** 4, 0.25)) / Math.pow(1 + skin ** 4, 0.25);
    };
    // pressure table, 1e-3 .. 300 bar
    const NT = 480,
      lpMin = Math.log(1e-3),
      lpMax = Math.log(300),
      lp = new Float64Array(NT),
      T = new Float64Array(NT),
      z = new Float64Array(NT);
    for (let i = 0; i < NT; i++) {
      lp[i] = lpMin + ((lpMax - lpMin) * i) / (NT - 1);
      T[i] = Tof(Math.exp(lp[i]));
    }
    const i1 = Math.round(((0 - lpMin) / (lpMax - lpMin)) * (NT - 1));
    z[i1] = 0;
    const H = (Ti, zi) => (RG * Ti) / ((M * GRAV * p.massKg) / ((R + zi) * (R + zi)));
    for (let i = i1 + 1; i < NT; i++) {
      const d = lp[i] - lp[i - 1];
      z[i] = z[i - 1] - 0.5 * (H(T[i], z[i - 1]) + H(T[i - 1], z[i - 1])) * d;
    }
    for (let i = i1 - 1; i >= 0; i--) {
      const d = lp[i + 1] - lp[i];
      z[i] = z[i + 1] + 0.5 * (H(T[i], z[i + 1]) + H(T[i + 1], z[i + 1])) * d;
    }
    const zAt = (pb) => {
      const f = clamp(((Math.log(pb) - lpMin) / (lpMax - lpMin)) * (NT - 1), 0, NT - 1.001),
        i = Math.floor(f),
        t = f - i;
      return z[i] + (z[i + 1] - z[i]) * t;
    };
    const pAt = (zz) => {
      let a = 0,
        b = NT - 1;
      if (zz >= z[0]) return Math.exp(lp[0]);
      if (zz <= z[NT - 1]) return Math.exp(lp[NT - 1]);
      while (b - a > 1) {
        const m = (a + b) >> 1;
        if (z[m] > zz) a = m;
        else b = m;
      }
      const t = (z[a] - zz) / (z[a] - z[b]);
      return Math.exp(lp[a] + (lp[b] - lp[a]) * t);
    };
    const TatZ = (zz) => Tof(pAt(zz));
    // abundances
    const x = {};
    for (const k in SOLAR) x[k] = SOLAR[k] * Z;
    x.CH4 = hot ? 0 : p.methaneFraction;
    if (ice) x.NH3 *= 0.05;
    x.H2O = Math.min(x.H2O, 0.15);
    const nh4sh = Math.min(x.NH3, x.H2S),
      xs = {
        NH4SH: nh4sh,
        NH3: x.NH3 - nh4sh,
        H2S: x.H2S - nh4sh,
        H2O: x.H2O,
        CH4: x.CH4,
        MgSiO3: x.MgSiO3,
        Fe: x.Fe,
        Na2S: x.Na2S,
        KCl: x.KCl,
        ZnS: x.ZnS,
      };
    const excess = Math.max(x.NH3, x.H2S);
    // saturation mole fraction of species id at temperature Tk and pressure pb
    function xSat(id, Tk, pb) {
      if (CURVE[id]) {
        const [a, b, c] = CURVE[id];
        return (xs[id] * Math.pow(10, (a - c * mh - 1e4 / Tk) / b)) / pb;
      }
      if (id === 'NH4SH') return Math.exp(34.15 - 10834 / Tk) / (pb * pb * Math.max(1e-12, excess));
      return eSat(id, Tk, mh) / pb;
    }
    // cloud base: deepest level at which the species is saturated
    const clouds = [];
    for (const id of Object.keys(SPECIES)) {
      const xd = xs[id];
      if (!(xd > 1e-12)) continue;
      let base = null;
      for (let i = NT - 1; i >= 0; i--) {
        if (xd >= xSat(id, T[i], Math.exp(lp[i]))) {
          base = Math.exp(lp[i]);
          break;
        }
      }
      if (base && base > 0.004 && base < 299)
        clouds.push({
          id,
          name: SPECIES[id].name,
          xDeep: xd,
          baseBar: base,
          baseM: zAt(base),
          fsed: SPECIES[id].fsed,
          opt: SPECIES[id].opt,
        });
    }
    clouds.sort((a, b) => a.baseBar - b.baseBar);
    const visible = clouds.filter((c) => c.baseBar <= 60).slice(0, 3);
    // vertical extent of the simulated shell: from the deepest simulated cloud base (+margin) to 0.02 bar
    const pBot = clamp((visible.length ? visible[visible.length - 1].baseBar : 5) * 1.8, 4, 80),
      pTop = 0.02;
    const shell = { pTop, pBot, zTop: zAt(pTop), zBot: zAt(pBot), tropopauseM: zAt(0.1) };
    // jets
    const U = p.jetSpeedMs,
      Ur = 0.5 * U,
      beta0 = (2 * Om) / R,
      phiE = (1.6 * Math.sqrt((2 * Ur) / beta0)) / R;
    const NJ = 721,
      jet = new Float64Array(NJ),
      up = new Float64Array(NJ);
    let phase = 0;
    const seedH = (k) => {
      let s = (Math.imul(p.seed | 0, 2654435761) ^ Math.imul(k + 7, 40503)) >>> 0;
      s = Math.imul(s ^ (s >>> 15), 2246822519) >>> 0;
      return ((s ^ (s >>> 13)) >>> 0) / 4294967296;
    };
    const phases = new Float64Array(NJ);
    {
      const dphi = Math.PI / (NJ - 1),
        mid = (NJ - 1) / 2;
      phases[mid] = 0;
      for (let i = mid + 1; i < NJ; i++) {
        const ph = -Math.PI / 2 + i * dphi,
          c = Math.max(0.05, Math.cos(ph - dphi / 2)),
          L = Math.PI * Math.sqrt((2 * Ur) / (beta0 * c));
        phases[i] = phases[i - 1] + (2 * Math.PI * R * dphi) / L;
      }
      for (let i = mid - 1; i >= 0; i--) phases[i] = phases[2 * mid - i] + 0.35 * (seedH(99) - 0.5);
    }
    let jetCount = 0;
    for (let i = 0; i < NJ; i++) {
      const ph = -Math.PI / 2 + (i * Math.PI) / (NJ - 1),
        c = Math.cos(ph),
        a = Math.abs(ph),
        k = Math.floor(phases[i] / (2 * Math.PI) + 0.5) + (ph < 0 ? 1000 : 0);
      let u;
      // ice giants (Voyager fits, e.g. Sromovsky 1993): broad retrograde equator out to phi0, one prograde jet at high latitude
      if (ice) {
        const d = (a * 180) / Math.PI,
          p0 = Math.min(55, (2 * phiE * 180) / Math.PI);
        u =
          d < p0
            ? -U * Math.cos(((Math.PI / 2) * d) / p0)
            : 0.65 * U * Math.sin((Math.PI * (d - p0)) / (90 - p0));
      } else {
        const e = Math.exp(-((ph / phiE) ** 2)),
          cp = Math.cos(phases[i]);
        const off =
          0.6 * U * Math.pow(Math.max(0, c), 0.6) * (0.6 + 0.8 * seedH(k)) * (cp > 0 ? cp : 0.4 * cp);
        u = 0.75 * U * e * (1 - 0.3 * Math.exp(-((ph / (0.5 * phiE)) ** 2))) + off * (1 - e);
      }
      u *= 1 - Math.pow(clamp((a - 1.4) / 0.17, 0, 1), 2);
      jet[i] = u;
    }
    for (let i = 1; i < NJ - 1; i++)
      if (jet[i] > jet[i - 1] && jet[i] >= jet[i + 1] && jet[i] > 0.05 * U) jetCount++;
    // relative vorticity zeta = -(1/R)(du/dphi - u tan phi); upwelling where the shear is anticyclonic (zeta against f)
    let wmax = 1e-12;
    for (let i = 1; i < NJ - 1; i++) {
      const ph = -Math.PI / 2 + (i * Math.PI) / (NJ - 1),
        dp = Math.PI / (NJ - 1),
        du = (jet[i + 1] - jet[i - 1]) / (2 * dp),
        zeta = -(du - jet[i] * Math.tan(ph)) / R,
        f = 2 * Om * Math.sin(ph);
      up[i] = -zeta * (Math.abs(ph) < 0.02 ? 1 : Math.sign(f));
      wmax = Math.max(wmax, Math.abs(up[i]));
    }
    for (let i = 0; i < NJ; i++) up[i] = clamp((up[i] / wmax) * 1.6, -1, 1);
    const lerp = (arr, ph) => {
      const f = clamp(((ph + Math.PI / 2) / Math.PI) * (NJ - 1), 0, NJ - 1.001),
        i = Math.floor(f),
        t = f - i;
      return arr[i] + (arr[i + 1] - arr[i]) * t;
    };
    const windAt = (ph, zz) =>
      lerp(jet, ph) *
      (zz > shell.tropopauseM ? Math.max(0, 1 - (zz - shell.tropopauseM) / (3 * H(TatZ(zz), zz))) : 1);
    // ice giants: belts/zones read the other way round in reflected light (bright methane bands over upwelling at mid latitudes)
    return {
      profile: p,
      g1,
      omega: Om,
      kappa,
      Z,
      metallicityDex: mh,
      T: Tof,
      zAt,
      pAt,
      TatZ,
      H: (zz) => H(TatZ(zz), zz),
      xSat,
      abundances: xs,
      clouds,
      visible,
      shell,
      jets: { U, count: jetCount, eqHalfWidthRad: phiE, table: jet, upwelling: up, N: NJ },
      windAt,
      upAt: (ph) => lerp(up, ph),
      jetAt: (ph) => lerp(jet, ph),
      species: SPECIES,
    };
  }
  return Object.freeze({ setup, SPECIES, SOLAR });
}

/* GasPlanetSim 3 · 3-D weather simulation (runs in a worker; GasPhysics3Factory is prepended to this source).
 * Grid: NI x NJ x NK cells, longitude x latitude x height, heights in metres between the shell bottom and top (1:1).
 * Per cell and cloud species: vapour and condensate as fractions of the deep abundance (1 = deep envelope value).
 * Each step:
 *   1. wind: zonal jets (physics table, decaying above the tropopause), belt/zone overturning (upwelling where the shear is
 *      anticyclonic), Lagrangian vortices (Gaussian-ring tangential flow, core up/down-draught), moist-convective plumes;
 *   2. semi-Lagrangian advection of vapour and condensate in 3-D, condensate also falls at its sedimentation speed;
 *   3. vertical eddy diffusion (Kzz) of vapour and condensate; the deepest level is held at the deep abundance;
 *   4. equilibrium condensation: anything above saturation condenses, condensate below saturation evaporates.
 * Vortices form in shear zones, drift with the local jet, merge with neighbours of the same sense and decay with a lifetime that
 * grows with their size. Plumes rise from the deepest simulated cloud base, preferentially in belts (gas giants) or in the
 * upwelling mid-latitudes (ice giants), and last one to three days.
 * Output: an RGBA8 3-D grid (condensate of three species, up/down-draught) and two 1024 x 512 maps (flow and storms) for the
 * renderer, plus a summary for the inspector. */
function GasSim3WorkerMain() {
  'use strict';
  const PH = GasPhysics3Factory();
  const NI = 128,
    NJ = 64,
    NK = 24,
    N = NI * NJ * NK,
    MW = 1024,
    MH = 512;
  let spinLeft = 0,
    A = null,
    P = null,
    S = 0,
    t = 0,
    tTarget = 0,
    lastPost = 0,
    rng = null,
    vort = [],
    plumes = [],
    stepCount = 0,
    stepMs = 0,
    dtUsed = 0;
  let Hk = null,
    vap = [],
    con = [],
    tmp = null,
    tmp2 = null,
    xsat = [],
    zk = null,
    pk = null,
    Tk = null,
    W0 = 0.02,
    Kzz = 300,
    shapeK = null,
    uJ = null,
    upJ = null,
    latJ = null,
    cosJ = null,
    dz = 1;
  let colU = null,
    colV = null,
    colW = null,
    colWr = null,
    grid8 = null,
    flow8 = null,
    storm8 = null,
    plumeCol = null;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function makeRng(seed) {
    let s = (seed ^ 0x2545f491) >>> 0 || 1;
    return () => {
      s ^= s << 13;
      s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5;
      s >>>= 0;
      return s / 4294967296;
    };
  }
  function init(profile) {
    P = profile;
    A = PH.setup(P);
    rng = makeRng(P.seed | 0);
    S = A.visible.length;
    t = 0;
    tTarget = 0;
    vort = [];
    plumes = [];
    stepCount = 0;
    const sh = A.shell;
    dz = (sh.zTop - sh.zBot) / (NK - 1);
    zk = new Float64Array(NK);
    pk = new Float64Array(NK);
    Hk = new Float64Array(NK);
    Tk = new Float64Array(NK);
    shapeK = new Float64Array(NK);
    for (let k = 0; k < NK; k++) {
      zk[k] = sh.zBot + k * dz;
      pk[k] = A.pAt(zk[k]);
      Tk[k] = A.T(pk[k]);
      Hk[k] = A.H(zk[k]);
      shapeK[k] =
        zk[k] < sh.tropopauseM
          ? Math.sin(Math.PI * clamp((zk[k] - sh.zBot) / (sh.tropopauseM - sh.zBot), 0, 1))
          : 0;
    }
    xsat = A.visible.map((c) => {
      const a = new Float64Array(NK);
      for (let k = 0; k < NK; k++) a[k] = Math.min(4, A.xSat(c.id, Tk[k], pk[k]) / c.xDeep);
      return a;
    });
    latJ = new Float64Array(NJ);
    cosJ = new Float64Array(NJ);
    uJ = new Float64Array(NJ * NK);
    upJ = new Float64Array(NJ);
    for (let j = 0; j < NJ; j++) {
      latJ[j] = -Math.PI / 2 + ((j + 0.5) * Math.PI) / NJ;
      cosJ[j] = Math.cos(latJ[j]);
      upJ[j] = A.upAt(latJ[j]);
      for (let k = 0; k < NK; k++) uJ[j * NK + k] = A.windAt(latJ[j], zk[k]);
    }
    // overturning: the troposphere turns over in roughly a month; eddy mixing is limited by the explicit-scheme stability
    W0 = clamp((sh.tropopauseM - sh.zBot) / (30 * 86400), 0.003, 0.2);
    Kzz = Math.min(1e3, (0.4 * dz * dz) / (3 * 3600));
    vap = [];
    con = [];
    for (let s = 0; s < 3; s++) {
      vap.push(new Float32Array(N));
      con.push(new Float32Array(N));
    }
    tmp = new Float32Array(N);
    tmp2 = new Float32Array(N);
    colU = new Float32Array(NI * NJ);
    colV = new Float32Array(NI * NJ);
    colW = new Float32Array(NI * NJ);
    colWr = new Float32Array(NI * NJ);
    plumeCol = new Float32Array(NI * NJ);
    grid8 = new Uint8Array(N * 4);
    // initial column: deep abundance below the cloud base, cold-trapped above; zones start with some condensate
    for (let s = 0; s < S; s++) {
      const xs = xsat[s];
      for (let j = 0; j < NJ; j++)
        for (let k = 0; k < NK; k++) {
          let q = 1;
          for (let kk = 0; kk <= k; kk++) q = Math.min(q, xs[kk]);
          const c = clamp(upJ[j] + 0.35, 0, 1) * Math.max(0, 1 - xs[k]) * 0.6 * (xs[k] < 1 ? 1 : 0);
          for (let i = 0; i < NI; i++) {
            const n = (k * NJ + j) * NI + i;
            vap[s][n] = q;
            con[s][n] = c;
          }
        }
    }
    seedVortices();
    // spin-up: about 45 days of weather (12-hour steps) so that the planet starts with developed clouds and storms. It runs
    // inside the tick loop; the first image is posted after a few steps, the rest develops over a few seconds.
    spinLeft = 90;
    for (let n = 0; n < 6; n++) {
      step(12 * 3600, true);
      spinLeft--;
    }
    bakeMaps();
    pack();
    post(true);
  }
  // ---------------------------------------------------------------- vortices and plumes
  function bandWidthAt(lat) {
    const U = Math.max(10, 0.5 * A.jets.U),
      b = (2 * A.omega * Math.max(0.08, Math.cos(lat))) / P.radiusM;
    return 0.5 * Math.PI * Math.sqrt((2 * U) / b);
  }
  function pickLat(sign) {
    for (let n = 0; n < 40; n++) {
      const lat = (rng() * 2 - 1) * 1.35,
        u = A.upAt(lat);
      if (sign > 0 ? u > 0.25 : u < -0.25) return lat;
    }
    return (rng() * 2 - 1) * 1.2;
  }
  function spawnVortex(o = {}) {
    const ice = P.kind === 'iceGiant',
      sense = o.sense ?? (rng() < 0.72 ? 1 : -1),
      lat = o.lat ?? pickLat(sense),
      w = bandWidthAt(lat);
    const a = o.a ?? w * (0.18 + 0.32 * rng()),
      b = a * (0.55 + 0.25 * rng()),
      V = o.V ?? Math.min(0.6 * A.jets.U, (0.25 + 0.6 * rng()) * 0.5 * A.jets.U + 20),
      days = a / 1e6;
    vort.push({
      lon: o.lon ?? (rng() * 2 - 1) * Math.PI,
      lat,
      a,
      b,
      sense,
      V,
      age: o.age ?? rng() * 30 * 86400,
      life: o.life ?? (20 + 60 * days * days + 40 * rng()) * 86400,
      kind: o.kind || (sense > 0 ? (ice ? 'dark' : 'oval') : 'cyclone'),
      zTop: A.shell.tropopauseM,
      zBot: A.visible.length ? A.visible[A.visible.length - 1].baseM : A.shell.zBot,
      great: !!o.great,
    });
  }
  function seedVortices() {
    const n = Math.round(3 + 18 * P.storminess),
      ice = P.kind === 'iceGiant',
      hot = P.temperature1BarK > 900;
    for (let k = 0; k < n && !hot; k++) spawnVortex();
    if (!hot && P.storminess >= 0.55) {
      let best = 0,
        bl = -0.38;
      for (let j = 0; j < NJ; j++) {
        const l = latJ[j];
        if (Math.abs(l) < 0.15 || Math.abs(l) > 0.75) continue;
        if (upJ[j] > best && l < 0) {
          best = upJ[j];
          bl = l;
        }
      }
      spawnVortex({
        sense: 1,
        lat: bl,
        a: bandWidthAt(bl) * 0.95,
        V: Math.min(0.7 * A.jets.U, 0.6 * A.jets.U + 40),
        life: 3.2e9,
        age: 3e7,
        great: true,
        kind: ice ? 'dark' : 'great',
      });
    }
    // fast-rotating gas giants: clusters of cyclones around the poles (Juno: eight around the north pole, five around the south)
    if (!ice && !hot && P.rotationHours < 14)
      for (const [pole, m] of [
        [1, 8],
        [-1, 5],
      ]) {
        spawnVortex({
          sense: -1,
          lat: pole * 1.555,
          lon: 0,
          a: 1.6e6 * (P.radiusM / 7.1e7),
          V: 0.5 * A.jets.U,
          life: 3e9,
          kind: 'polar',
        });
        for (let q = 0; q < m; q++)
          spawnVortex({
            sense: -1,
            lat: pole * 1.465,
            lon: (q * 2 * Math.PI) / m,
            a: 1.9e6 * (P.radiusM / 7.1e7),
            V: 0.45 * A.jets.U,
            life: 3e9,
            kind: 'polar',
          });
      }
  }
  function updateStorms(dt) {
    const day = dt / 86400,
      ice = P.kind === 'iceGiant',
      hot = P.temperature1BarK > 900;
    for (const v of vort) {
      const u = A.jetAt(v.lat);
      if (v.kind !== 'polar') v.lon += (u * dt) / (P.radiusM * Math.max(0.05, Math.cos(v.lat)));
      v.lon = Math.atan2(Math.sin(v.lon), Math.cos(v.lon));
      v.age += dt;
      if (v.kind !== 'polar' && !v.great) v.lat += (rng() - 0.5) * 2e-3 * Math.sqrt(day);
      if (v.age > v.life) v.V *= Math.exp(-dt / (0.2 * v.life));
    }
    // merging of neighbours with the same sense of rotation
    for (let i = 0; i < vort.length; i++)
      for (let j = i + 1; j < vort.length; j++) {
        const a = vort[i],
          b = vort[j];
        if (a.sense !== b.sense || a.kind === 'polar' || b.kind === 'polar') continue;
        const dx = Math.atan2(Math.sin(a.lon - b.lon), Math.cos(a.lon - b.lon)) * P.radiusM * Math.cos(a.lat),
          dy = (a.lat - b.lat) * P.radiusM;
        if (Math.hypot(dx, dy) < 0.7 * (a.a + b.a)) {
          const big = a.a >= b.a ? a : b,
            sm = big === a ? b : a;
          big.a = Math.hypot(a.a, b.a);
          big.b = Math.hypot(a.b, b.b);
          big.V = Math.max(a.V, b.V);
          big.life = Math.max(a.life, b.life) + sm.life * 0.3;
          sm.V = 0;
        }
      }
    vort = vort.filter((v) => v.V > 2);
    if (!hot && rng() < 1 - Math.exp(-P.storminess * 0.25 * day) && vort.length < 40) spawnVortex({ age: 0 });
    // moist convection
    for (const pl of plumes) pl.age += dt;
    plumes = plumes.filter((pl) => pl.age < pl.dur);
    if (!hot && rng() < 1 - Math.exp(-P.storminess * (ice ? 0.25 : 0.6) * day) && plumes.length < 12) {
      const lat = ice ? pickLat(1) : pickLat(-1);
      plumes.push({
        lon: (rng() * 2 - 1) * Math.PI,
        lat,
        r: Math.max(((2.2 * Math.PI * P.radiusM) / NI) * Math.cos(lat), 1.5e6),
        W: 15 + 25 * rng(),
        age: 0,
        dur: (1 + 2 * rng()) * 86400,
      });
    }
  }
  // horizontal wind and vertical draught per column from vortices and plumes (vertical shape applied per level)
  function columns() {
    colU.fill(0);
    colV.fill(0);
    colW.fill(0);
    colWr.fill(0);
    plumeCol.fill(0);
    const R = P.radiusM,
      ice = P.kind === 'iceGiant';
    for (const v of vort) {
      const sgnRot = -v.sense * Math.sign(v.lat || 1e-6),
        j0 = Math.floor(((v.lat + Math.PI / 2) / Math.PI) * NJ),
        dj = Math.ceil((2.6 * v.b) / ((R * Math.PI) / NJ)) + 1,
        cl = Math.max(0.05, Math.cos(v.lat)),
        di = Math.ceil((2.6 * v.a) / ((R * cl * 2 * Math.PI) / NI)) + 1,
        i0 = Math.floor((v.lon / (2 * Math.PI) + 0.5) * NI);
      for (let j = Math.max(0, j0 - dj); j <= Math.min(NJ - 1, j0 + dj); j++)
        for (let ii = i0 - di; ii <= i0 + di; ii++) {
          const i = ((ii % NI) + NI) % NI,
            lon = ((i + 0.5) / NI - 0.5) * 2 * Math.PI,
            x = (Math.atan2(Math.sin(lon - v.lon), Math.cos(lon - v.lon)) * R * cl) / v.a,
            y = ((latJ[j] - v.lat) * R) / v.b,
            r2 = x * x + y * y;
          if (r2 > 7) continue;
          const r = Math.sqrt(r2) + 1e-6,
            s = Math.exp(0.5 * (1 - r2)),
            n = j * NI + i;
          colU[n] += (sgnRot * v.V * s * -y * (v.b / v.a)) / 1;
          colV[n] += (sgnRot * v.V * s * x * (v.a / v.b)) / 1;
          const core = Math.exp(-r2 * 1.4),
            ring = Math.exp(-Math.pow(r - 1.25, 2) * 5);
          // gas giants: anticyclone cores well up (high, bright or red tops), cyclones subside; ice giants: dark anticyclones are
          // clearings with bright companion clouds lifted at their rim
          const wc = ice && v.sense > 0 ? -1 : v.sense;
          colW[n] += wc * core * W0 * 6 * Math.min(1, v.V / 60);
          if (ice && v.sense > 0) colWr[n] += ring * W0 * 8;
        }
    }
    for (const pl of plumes) {
      const j0 = Math.floor(((pl.lat + Math.PI / 2) / Math.PI) * NJ),
        cl = Math.max(0.05, Math.cos(pl.lat)),
        dj = Math.ceil((2.2 * pl.r) / ((R * Math.PI) / NJ)) + 1,
        di = Math.ceil((2.2 * pl.r) / ((R * cl * 2 * Math.PI) / NI)) + 1,
        i0 = Math.floor((pl.lon / (2 * Math.PI) + 0.5) * NI),
        life = Math.sin((Math.PI * pl.age) / pl.dur);
      for (let j = Math.max(0, j0 - dj); j <= Math.min(NJ - 1, j0 + dj); j++)
        for (let ii = i0 - di; ii <= i0 + di; ii++) {
          const i = ((ii % NI) + NI) % NI,
            lon = ((i + 0.5) / NI - 0.5) * 2 * Math.PI,
            x = Math.atan2(Math.sin(lon - pl.lon), Math.cos(lon - pl.lon)) * R * cl,
            y = (latJ[j] - pl.lat) * R,
            g = Math.exp(-(x * x + y * y) / (pl.r * pl.r));
          plumeCol[j * NI + i] += pl.W * g * life;
        }
    }
  }
  // ---------------------------------------------------------------- advection
  function sample(F, x, y, z) {
    let i0 = Math.floor(x),
      fx = x - i0;
    i0 = ((i0 % NI) + NI) % NI;
    const i1 = (i0 + 1) % NI;
    y = clamp(y, 0, NJ - 1.0001);
    z = clamp(z, 0, NK - 1.0001);
    const j0 = Math.floor(y),
      fy = y - j0,
      k0 = Math.floor(z),
      fz = z - k0;
    const a = (k0 * NJ + j0) * NI,
      b = a + NI,
      c = a + NI * NJ,
      d = c + NI;
    const v00 = F[a + i0] + (F[a + i1] - F[a + i0]) * fx,
      v10 = F[b + i0] + (F[b + i1] - F[b + i0]) * fx,
      v01 = F[c + i0] + (F[c + i1] - F[c + i0]) * fx,
      v11 = F[d + i0] + (F[d + i1] - F[d + i0]) * fx;
    return v00 + (v10 - v00) * fy + (v01 + (v11 - v01) * fy - (v00 + (v10 - v00) * fy)) * fz;
  }
  function step(dt, spin) {
    const t0 = Date.now(),
      R = P.radiusM,
      dlam = (2 * Math.PI) / NI,
      dphi = Math.PI / NJ,
      zDeep = A.visible.length ? A.visible[A.visible.length - 1].baseM : A.shell.zBot;
    updateStorms(dt);
    columns();
    for (let s = 0; s < S; s++) {
      const fsed = A.visible[s].fsed;
      for (const pass of [0, 1]) {
        const F = pass ? con[s] : vap[s],
          out = tmp;
        for (let k = 0; k < NK; k++) {
          const sk = shapeK[k],
            plumeShape =
              zk[k] > zDeep - dz && zk[k] < A.shell.tropopauseM
                ? Math.sin(Math.PI * clamp((zk[k] - zDeep + dz) / (A.shell.tropopauseM - zDeep + dz), 0, 1))
                : 0;
          for (let j = 0; j < NJ; j++) {
            const u0 = uJ[j * NK + k],
              cl = Math.max(0.03, cosJ[j]),
              wz = W0 * upJ[j] * sk;
            for (let i = 0; i < NI; i++) {
              const c = j * NI + i,
                n = (k * NJ + j) * NI + i;
              const u = u0 + colU[c] * sk,
                v = colV[c] * sk,
                w =
                  wz +
                  colW[c] * sk +
                  colWr[c] * sk +
                  plumeCol[c] * plumeShape -
                  (pass ? (fsed * Kzz) / Hk[k] : 0);
              const kz = k - (w * dt) / dz;
              out[n] =
                pass && kz > NK - 1
                  ? 0
                  : sample(F, i - (u * dt) / (R * cl * dlam), j - (v * dt) / (R * dphi), kz);
            }
          }
        }
        F.set(out);
      }
      // vertical eddy diffusion (explicit, stable by construction of Kzz) and the deep boundary
      const kdAll = (Kzz * dt) / (dz * dz),
        nsub = Math.max(1, Math.ceil(kdAll / 0.4)),
        kd = kdAll / nsub;
      for (const F of [vap[s], con[s]])
        for (let q = 0; q < nsub; q++) {
          tmp.set(F);
          for (let k = 1; k < NK - 1; k++) {
            const a = k * NJ * NI;
            for (let m = 0; m < NJ * NI; m++) {
              const n = a + m;
              F[n] = tmp[n] + kd * (tmp[n + NJ * NI] + tmp[n - NJ * NI] - 2 * tmp[n]);
            }
          }
          const a = (NK - 1) * NJ * NI;
          for (let m = 0; m < NJ * NI; m++) F[a + m] = F === con[s] ? 0 : F[a + m - NJ * NI];
        }
      const V = vap[s],
        C = con[s],
        xs = xsat[s];
      for (let m = 0; m < NJ * NI; m++) {
        V[m] = 1;
        C[m] = 0;
      }
      // equilibrium condensation
      for (let k = 0; k < NK; k++) {
        const sat = xs[k],
          a = k * NJ * NI;
        for (let m = 0; m < NJ * NI; m++) {
          const n = a + m,
            q = V[n] + C[n];
          if (q > sat) {
            V[n] = sat;
            C[n] = q - sat;
          } else {
            V[n] = Math.max(0, q);
            C[n] = 0;
          }
        }
      }
    }
    t += dt;
    stepCount++;
    dtUsed = dt;
    if (!spin) stepMs = Date.now() - t0;
  }
  // ---------------------------------------------------------------- outputs
  function pack() {
    const zDeep = A.visible.length ? A.visible[A.visible.length - 1].baseM : A.shell.zBot;
    for (let k = 0; k < NK; k++)
      for (let j = 0; j < NJ; j++)
        for (let i = 0; i < NI; i++) {
          const n = (k * NJ + j) * NI + i,
            c = j * NI + i,
            o = n * 4;
          for (let s = 0; s < 3; s++)
            grid8[o + s] = s < S ? Math.round(255 * Math.sqrt(clamp(con[s][n] / 0.6, 0, 1))) : 0;
          const w =
            W0 * upJ[j] * shapeK[k] +
            (colW[c] + colWr[c]) * shapeK[k] +
            plumeCol[c] * (zk[k] > zDeep - dz && zk[k] < A.shell.tropopauseM ? 1 : 0);
          grid8[o + 3] = Math.round(255 * (0.5 + 0.5 * Math.tanh(w / (3 * W0))));
        }
  }
  function bakeMaps() {
    flow8 = new Float32Array(MW * MH * 4);
    storm8 = new Uint8Array(MW * MH * 4);
    const R = P.radiusM,
      U = Math.max(1, Math.abs(A.jets.U) * 1.3),
      ice = P.kind === 'iceGiant';
    const du = new Float32Array(MW * MH),
      dv = new Float32Array(MW * MH),
      ac = new Float32Array(MW * MH),
      cy = new Float32Array(MW * MH),
      red = new Float32Array(MW * MH),
      ring = new Float32Array(MW * MH);
    for (const v of vort) {
      const cl = Math.max(0.05, Math.cos(v.lat)),
        y0 = Math.floor((0.5 - v.lat / Math.PI) * MH),
        x0 = Math.floor((v.lon / (2 * Math.PI) + 0.5) * MW),
        dy = Math.ceil((2.8 * v.b) / ((R * Math.PI) / MH)) + 1,
        dx = Math.min(MW / 2, Math.ceil((2.8 * v.a) / ((R * cl * 2 * Math.PI) / MW)) + 1),
        sgnRot = -v.sense * Math.sign(v.lat || 1e-6),
        strength = Math.min(1, v.V / 40);
      const redness =
        v.kind === 'great'
          ? 1
          : v.kind === 'oval'
            ? clamp((v.age / 86400 - 200) / 2000, 0, 0.5) * clamp(v.a / 4e6, 0, 1)
            : 0;
      for (let yy = Math.max(0, y0 - dy); yy <= Math.min(MH - 1, y0 + dy); yy++) {
        const lat = (0.5 - (yy + 0.5) / MH) * Math.PI;
        for (let xx = x0 - dx; xx <= x0 + dx; xx++) {
          const X = ((xx % MW) + MW) % MW,
            lon = ((X + 0.5) / MW - 0.5) * 2 * Math.PI;
          const x = (Math.atan2(Math.sin(lon - v.lon), Math.cos(lon - v.lon)) * R * cl) / v.a,
            y = ((lat - v.lat) * R) / v.b,
            r2 = x * x + y * y;
          if (r2 > 8) continue;
          const n = yy * MW + X;
          // spiral: rotate the sampling coordinate around the centre by an angle that falls off from the core
          const th = sgnRot * 2.6 * strength * Math.exp(-r2 * 0.55) * Math.pow(Math.max(0, 1 - r2 / 8), 2),
            c = Math.cos(th),
            s = Math.sin(th),
            xr = x * c - y * s,
            yr = x * s + y * c;
          du[n] += ((xr - x) * v.a) / (R * cl);
          dv[n] += ((yr - y) * v.b) / R;
          const core = Math.exp(-r2 * 1.3) * strength;
          if (v.sense > 0) ac[n] += core;
          else cy[n] += core;
          red[n] = Math.max(red[n], redness * Math.exp(-r2 * 0.55));
          ring[n] += Math.exp(-Math.pow(Math.sqrt(r2) - 1.15, 2) * 7) * strength;
        }
      }
    }
    for (let yy = 0; yy < MH; yy++) {
      const lat = (0.5 - (yy + 0.5) / MH) * Math.PI,
        u = A.jetAt(lat),
        up = A.upAt(lat);
      for (let xx = 0; xx < MW; xx++) {
        const n = yy * MW + xx,
          o = n * 4;
        // flow map in full float precision: zonal wind (m/s), zone signal, swirl displacement (radians of longitude / latitude)
        flow8[o] = u;
        flow8[o + 1] = up;
        flow8[o + 2] = du[n];
        flow8[o + 3] = dv[n];
        storm8[o] = Math.round(255 * clamp(ac[n], 0, 1));
        storm8[o + 1] = Math.round(255 * clamp(cy[n], 0, 1));
        storm8[o + 2] = Math.round(255 * clamp(red[n], 0, 1));
        storm8[o + 3] = Math.round(255 * clamp(ring[n], 0, 1));
      }
    }
    for (const pl of plumes) {
      const cl = Math.max(0.05, Math.cos(pl.lat)),
        y0 = Math.floor((0.5 - pl.lat / Math.PI) * MH),
        x0 = Math.floor((pl.lon / (2 * Math.PI) + 0.5) * MW),
        dy = Math.ceil((2.4 * pl.r) / ((R * Math.PI) / MH)),
        dx = Math.ceil((2.4 * pl.r) / ((R * cl * 2 * Math.PI) / MW)),
        life = Math.sin((Math.PI * pl.age) / pl.dur);
      for (let yy = Math.max(0, y0 - dy); yy <= Math.min(MH - 1, y0 + dy); yy++) {
        const lat = (0.5 - (yy + 0.5) / MH) * Math.PI;
        for (let xx = x0 - dx; xx <= x0 + dx; xx++) {
          const X = ((xx % MW) + MW) % MW,
            lon = ((X + 0.5) / MW - 0.5) * 2 * Math.PI;
          const x = (Math.atan2(Math.sin(lon - pl.lon), Math.cos(lon - pl.lon)) * R * cl) / pl.r,
            y = ((lat - pl.lat) * R) / pl.r,
            g = Math.exp(-(x * x + y * y) * 1.6) * life,
            o = (yy * MW + X) * 4;
          storm8[o + 3] = Math.max(storm8[o + 3], Math.round(255 * clamp(g, 0, 1)));
        }
      }
    }
  }
  function summary() {
    const cov = A.visible.map((c, s) => {
      let sum = 0,
        col = 0;
      for (let j = 0; j < NJ; j++)
        for (let i = 0; i < NI; i++) {
          let m = 0;
          for (let k = 0; k < NK; k++) m = Math.max(m, con[s][(k * NJ + j) * NI + i]);
          sum += m * cosJ[j];
          col += cosJ[j];
        }
      return sum / col;
    });
    return {
      spinUp: spinLeft,
      simTimeS: spinLeft > 0 ? 0 : t,
      steps: stepCount,
      stepMs,
      dtS: dtUsed,
      grid: [NI, NJ, NK],
      layerM: dz,
      W0,
      Kzz,
      shell: A.shell,
      clouds: A.visible.map((c, s) => ({
        id: c.id,
        name: c.name,
        baseBar: c.baseBar,
        baseM: c.baseM,
        xDeep: c.xDeep,
        cover: cov[s],
      })),
      allClouds: A.clouds.map((c) => ({ id: c.id, name: c.name, baseBar: c.baseBar })),
      jets: { count: A.jets.count, U: A.jets.U, eqHalfWidthDeg: (A.jets.eqHalfWidthRad * 180) / Math.PI },
      metallicity: A.Z,
      vortices: vort.map((v) => ({
        kind: v.kind,
        sense: v.sense,
        latDeg: (v.lat * 180) / Math.PI,
        lonDeg: (v.lon * 180) / Math.PI,
        sizeKm: (2 * v.a) / 1000,
        windMs: v.V,
        ageDays: v.age / 86400,
      })),
      plumes: plumes.map((pl) => ({
        latDeg: (pl.lat * 180) / Math.PI,
        lonDeg: (pl.lon * 180) / Math.PI,
        sizeKm: (2 * pl.r) / 1000,
        updraftMs: pl.W,
        ageH: pl.age / 3600,
      })),
      debugLayers: debugLayers(),
    };
  }
  // ---------------------------------------------------------------- debug layers (inspector)
  // Physical fields straight from the model grid (NI x NJ, one level or the whole column), in SI units or ppm.
  let dbg = { layer: null, level: 0.5 };
  function debugLayers() {
    const L = [
      ['wind', 'Wind (Höhe)', 'Dynamik', 1],
      ['u', 'Zonalwind (Höhe)', 'Dynamik', 1],
      ['w', 'Vertikalwind (Höhe)', 'Dynamik', 1],
      ['vort', 'Vorticity (Höhe)', 'Dynamik', 1],
      ['cov', 'Bedeckung je Kondensat', 'Wolken', 0],
      ['ctop', 'Wolkenobergrenze', 'Wolken', 0],
    ];
    A.visible.forEach((c, s) => {
      L.push(['c' + s, c.name + ' · Kondensat', 'Wolken', 1]);
      L.push(['rh' + s, c.name + ' · Sättigung', 'Wolken', 1]);
    });
    L.push(['storms', 'Wirbel & Gewitter', 'Stürme', 0]);
    return L.map(([id, name, group, level]) => ({ id, name, group, level: !!level }));
  }
  function plumeShapeAt(k, zDeep) {
    return zk[k] > zDeep - dz && zk[k] < A.shell.tropopauseM
      ? Math.sin(Math.PI * clamp((zk[k] - zDeep + dz) / (A.shell.tropopauseM - zDeep + dz), 0, 1))
      : 0;
  }
  function dbgField(id, level) {
    if (!A || !id) return null;
    const k = Math.round(clamp(+level || 0, 0, 1) * (NK - 1)),
      M = NI * NJ,
      val = new Float32Array(M),
      sk = shapeK[k],
      R = P.radiusM;
    const zDeep = A.visible.length ? A.visible[A.visible.length - 1].baseM : A.shell.zBot,
      out = {
        layer: id,
        k,
        zKm: zk[k] / 1000,
        pBar: pk[k],
        T: Tk[k],
        W: NI,
        H: NJ,
        val,
        mode: 1,
        cmap: 0,
        log: false,
        sym: false,
        unit: '',
      };
    // total horizontal wind at level k: jets (decaying above the tropopause) plus vortex flow (same vertical shape as in the step)
    const wind = () => {
      const U = new Float32Array(M),
        V = new Float32Array(M);
      for (let j = 0; j < NJ; j++)
        for (let i = 0; i < NI; i++) {
          const c = j * NI + i;
          U[c] = uJ[j * NK + k] + colU[c] * sk;
          V[c] = colV[c] * sk;
        }
      return [U, V];
    };
    let m;
    if (id === 'wind') {
      const [U, V] = wind();
      for (let c = 0; c < M; c++) val[c] = Math.hypot(U[c], V[c]);
      out.u = U;
      out.v = V;
      out.unit = 'm/s';
    } else if (id === 'u') {
      const [U, V] = wind();
      val.set(U);
      out.u = U;
      out.v = V;
      out.sym = true;
      out.cmap = 1;
      out.unit = 'm/s (+ = Ost)';
    } else if (id === 'w') {
      const ps = plumeShapeAt(k, zDeep);
      for (let j = 0; j < NJ; j++)
        for (let i = 0; i < NI; i++) {
          const c = j * NI + i;
          val[c] = W0 * upJ[j] * sk + (colW[c] + colWr[c]) * sk + plumeCol[c] * ps;
        }
      out.sym = true;
      out.cmap = 1;
      out.unit = 'm/s (+ = auf)';
    } else if (id === 'vort') {
      // relative vorticity on the sphere, zeta = (dv/dlambda - d(u cos phi)/dphi) / (R cos phi), sign turned so that cyclonic is positive in both hemispheres
      const [U, V] = wind(),
        dl = (2 * Math.PI) / NI,
        dp = Math.PI / NJ;
      for (let j = 0; j < NJ; j++) {
        const jm = Math.max(0, j - 1),
          jp = Math.min(NJ - 1, j + 1),
          cj = Math.max(0.03, cosJ[j]),
          hs = latJ[j] < 0 ? -1 : 1;
        for (let i = 0; i < NI; i++) {
          const ip = (i + 1) % NI,
            im = (i + NI - 1) % NI,
            dv = (V[j * NI + ip] - V[j * NI + im]) / (2 * dl),
            duc = (U[jp * NI + i] * cosJ[jp] - U[jm * NI + i] * cosJ[jm]) / ((jp - jm) * dp);
          val[j * NI + i] = ((hs * (dv - duc)) / (R * cj)) * 1e5;
        }
      }
      out.sym = true;
      out.cmap = 1;
      out.unit = '10⁻⁵ s⁻¹ (+ = zyklonal)';
    } else if ((m = /^c(\d)$/.exec(id)) && +m[1] < S) {
      const s = +m[1],
        C = con[s],
        xd = A.visible[s].xDeep;
      for (let c = 0; c < M; c++) val[c] = C[k * M + c] * xd * 1e6;
      out.log = true;
      out.unit = 'ppm (Molenbruch)';
    } else if ((m = /^rh(\d)$/.exec(id)) && +m[1] < S) {
      // vapour against the unclipped saturation curve (the model clips its own table at 4x the deep abundance)
      const s = +m[1],
        V = vap[s],
        c0 = A.visible[s],
        sat = Math.max(1e-30, A.xSat(c0.id, Tk[k], pk[k]) / c0.xDeep);
      for (let c = 0; c < M; c++) val[c] = 100 * Math.min(1, V[k * M + c] / sat);
      out.cmap = 2;
      out.lo = 0;
      out.hi = 100;
      out.unit = '% der Sättigung';
    } else if (id === 'cov') {
      // column maximum of each condensate (as in the inspector cover), three species as red / green / blue
      const rgb = new Float32Array(M * 3),
        mx = new Float32Array(M);
      for (let s = 0; s < S; s++) {
        const C = con[s];
        mx.fill(0);
        for (let kk = 0; kk < NK; kk++) {
          const b = kk * M;
          for (let c = 0; c < M; c++) {
            const x = C[b + c];
            if (x > mx[c]) mx[c] = x;
          }
        }
        for (let c = 0; c < M; c++) {
          const f = Math.sqrt(Math.min(1, mx[c] / 0.6));
          rgb[c * 3 + s] = f;
          if (f > val[c]) val[c] = f;
        }
      }
      out.rgb = rgb;
      out.mode = 4;
      out.unit = 'Säulenmaximum';
    } else if (id === 'ctop') {
      // highest level where any condensate exceeds 2 % of its deep abundance; no cloud = transparent
      for (let c = 0; c < M; c++) {
        let top = NaN;
        for (let kk = NK - 1; kk >= 0 && !(top === top); kk--)
          for (let s = 0; s < S; s++)
            if (con[s][kk * M + c] > 0.02) {
              top = zk[kk] / 1000;
              break;
            }
        val[c] = top;
      }
      out.unit = 'km über 1 bar';
    } else if (id === 'storms') {
      // vortex cores and convective plumes on the model grid: 1 anticyclone, 2 cyclone, 3 great spot, 4 thunderstorm
      const rgb = new Float32Array(M * 3),
        col = [
          [0, 0, 0],
          [1, 0.55, 0.2],
          [0.25, 0.55, 1],
          [0.85, 0.1, 0.15],
          [1, 0.9, 0.3],
        ],
        w = new Float32Array(M);
      const put = (c, kind, g) => {
        if (g > w[c] && g > 0.25) {
          w[c] = g;
          val[c] = kind;
          rgb.set(col[kind], c * 3);
        }
      };
      for (const v of vort) {
        const cl = Math.max(0.05, Math.cos(v.lat)),
          j0 = Math.floor(((v.lat + Math.PI / 2) / Math.PI) * NJ),
          dj = Math.ceil((1.6 * v.b) / ((R * Math.PI) / NJ)) + 1,
          di = Math.ceil((1.6 * v.a) / ((R * cl * 2 * Math.PI) / NI)) + 1,
          i0 = Math.floor((v.lon / (2 * Math.PI) + 0.5) * NI),
          kind = v.great ? 3 : v.sense > 0 ? 1 : 2;
        for (let j = Math.max(0, j0 - dj); j <= Math.min(NJ - 1, j0 + dj); j++)
          for (let ii = i0 - di; ii <= i0 + di; ii++) {
            const i = ((ii % NI) + NI) % NI,
              lon = ((i + 0.5) / NI - 0.5) * 2 * Math.PI,
              x = (Math.atan2(Math.sin(lon - v.lon), Math.cos(lon - v.lon)) * R * cl) / v.a,
              y = ((latJ[j] - v.lat) * R) / v.b;
            put(j * NI + i, kind, Math.exp(-(x * x + y * y) * 0.7));
          }
      }
      for (let c = 0; c < M; c++) if (plumeCol[c] > 3) put(c, 4, 1);
      out.rgb = rgb;
      out.mode = 3;
      out.unit = '';
    } else return { layer: id, missing: true };
    return out;
  }
  function attachDebug(msg, tr) {
    if (!dbg.layer) return;
    const f = dbgField(dbg.layer, dbg.level);
    if (!f) return;
    msg.debug = f;
    if (f.val) {
      tr.push(f.val.buffer);
      if (f.u) tr.push(f.u.buffer, f.v.buffer);
      if (f.rgb) tr.push(f.rgb.buffer);
    }
  }
  function post(withMaps) {
    const g = grid8.slice(),
      msg = { grid: g, summary: summary(), time: t };
    const tr = [g.buffer];
    attachDebug(msg, tr);
    if (withMaps) {
      msg.flow = flow8;
      msg.storm = storm8;
      tr.push(flow8.buffer, storm8.buffer);
    }
    self.postMessage(msg, tr);
    lastPost = Date.now();
  }
  let mapAt = 0;
  function tick() {
    // the worker has its own thread: during the spin-up it computes continuously, afterwards it follows the clock in small slices
    if (!A) return;
    const budget = Date.now() + (spinLeft > 0 ? 400 : 40);
    let stepped = false;
    while (spinLeft > 0 && Date.now() < budget) {
      step(12 * 3600, true);
      spinLeft--;
      stepped = true;
      if (spinLeft === 0) {
        t = 0;
        tTarget = 0;
      }
    }
    if (spinLeft > 0) {
      if (Date.now() - lastPost > 400) {
        pack();
        const maps = Date.now() - mapAt > 1500 || spinLeft === 0;
        if (maps) {
          bakeMaps();
          mapAt = Date.now();
        }
        post(maps);
      }
      setTimeout(tick, 0);
      return;
    }
    if (stepped && spinLeft === 0 && mapAt > 0) {
      pack();
      bakeMaps();
      mapAt = Date.now();
      post(true);
      return;
    }
    // real time: a step as soon as 5 s of simulation time have accumulated (about 50 ms of worker time), fast forward: up to 3 h per step
    while (tTarget - t >= 5 && Date.now() < budget) {
      const dt = Math.min(tTarget - t, 3 * 3600);
      step(dt, false);
      stepped = true;
    }
    // small remaining differences (real time) are carried by the renderer's own clock
    if (stepped && Date.now() - lastPost > 220) {
      pack();
      const maps = Date.now() - mapAt > 450;
      if (maps) {
        bakeMaps();
        mapAt = Date.now();
      }
      post(maps);
    }
  }
  self.onmessage = ({ data }) => {
    try {
      if (data.cmd === 'init') {
        init(data.profile);
        mapAt = Date.now();
        setTimeout(tick, 0);
      } else if (data.cmd === 'time') {
        tTarget = Math.max(t, data.t);
      } else if (data.cmd === 'summary') self.postMessage({ summary: summary(), time: t });
      else if (data.cmd === 'debug') {
        dbg = { layer: data.layer || null, level: +data.level || 0 };
        if (A && dbg.layer) {
          const msg = { time: t },
            tr = [];
          attachDebug(msg, tr);
          self.postMessage(msg, tr);
        }
      }
    } catch (e) {
      self.postMessage({ error: String((e && e.stack) || e) });
    }
  };
  setInterval(tick, 60);
}
