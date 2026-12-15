/* StarPhysics v1: main-sequence stars derived from mass, age, metallicity and seed (simplified, deterministic).
 * Method (every number below that is not a measurement is a model choice and is documented):
 *  - ZAMS luminosity and radius from an anchor table (log-log interpolation in mass); Teff from Stefan-Boltzmann. The anchors are typical zero-age
 *    main-sequence model values for solar composition and MUST be checked against Tout et al. 1996 / Pecaut & Mamajek 2013 before they are relied on.
 *  - Main-sequence evolution: L and R grow with the fraction f = t / tau_MS of the main-sequence lifetime (homology fit calibrated on the Sun:
 *    L = L0 (1 + 1.18 f^1.3), R = R0 (1 + 0.31 f^1.3); Gough 1981 gives +43 percent in 4.57 Gyr).
 *  - Composition: Z from [Fe/H] (Asplund et al. 2009 solar Z = 0.0134), Y = 0.2485 + 1.4 (Z - 0.0134) + 0.0133 (helium enrichment), element table scaled.
 *  - Rotation: Barnes 2007 gyrochronology (a 0.7725, b 0.601, c 0.4, n 0.5189) with B-V from Teff (Ballesteros 2012 inverted); fast rotators above ~6300 K.
 *  - Convective turnover time (Wright et al. 2011): log tau = 1.16 - 1.49 log M - 0.54 log^2 M (days). Rossby number Ro = P / tau.
 *  - X-ray activity (Wright et al. 2011): L_X/L_bol = 1e-3 for Ro < 0.13, else 1e-3 (Ro/0.13)^-2.7; 1e-7 for stars without convective envelope.
 *  - Wind: Wood et al. 2005 (Mdot ~ F_X^1.34) for cool stars, Vink et al. 2001 line-driven winds for hot stars; pressure P = Mdot v / (4 pi d^2).
 *  - Habitable zone: Kopparapu et al. 2013 polynomials in Teff (as already used by the planet generator).
 * No Math.random: all variation comes from a seeded hash. SI units unless noted; mass, radius, luminosity in solar units where named *Sun. */
(function (root) {
  'use strict';
  const SUN = {
    M: 1.98847e30,
    R: 6.957e8,
    L: 3.828e26,
    T: 5772,
    AU: 1.495978707e11,
    G: 6.6743e-11,
    sigma: 5.670374e-8,
    kB: 1.380649e-23,
    mH: 1.6735575e-27,
    yr: 3.15576e7,
    mu0: 4e-7 * Math.PI,
  };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
    lerp = (a, b, t) => a + (b - a) * t;
  function hash(seed, k) {
    let h = (seed >>> 0) ^ Math.imul(k + 0x9e3779b9, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  // ZAMS anchors: mass (Msun), luminosity (Lsun), radius (Rsun)
  const ZAMS = [
    [0.08, 0.00055, 0.105],
    [0.1, 0.001, 0.125],
    [0.15, 0.0025, 0.17],
    [0.2, 0.0045, 0.22],
    [0.3, 0.0095, 0.3],
    [0.4, 0.018, 0.38],
    [0.5, 0.04, 0.47],
    [0.6, 0.08, 0.58],
    [0.7, 0.19, 0.68],
    [0.8, 0.31, 0.75],
    [0.9, 0.5, 0.83],
    [1.0, 0.7, 0.89],
    [1.1, 0.95, 0.98],
    [1.2, 1.35, 1.07],
    [1.4, 2.9, 1.25],
    [1.6, 5.5, 1.4],
    [2.0, 14.5, 1.65],
    [2.5, 35, 1.9],
    [3, 75, 2.2],
    [4, 220, 2.6],
    [5, 480, 3.0],
    [7, 1500, 3.7],
    [10, 5000, 4.6],
    [15, 1.6e4, 5.8],
    [20, 4e4, 7.0],
    [30, 1.3e5, 8.8],
    [40, 2.6e5, 10.2],
    [60, 6.5e5, 12.0],
    [100, 1.3e6, 15],
  ];
  function zams(M) {
    M = clamp(M, ZAMS[0][0], ZAMS[ZAMS.length - 1][0]);
    let i = 0;
    while (i < ZAMS.length - 2 && M > ZAMS[i + 1][0]) i++;
    const a = ZAMS[i],
      b = ZAMS[i + 1],
      t = (Math.log(M) - Math.log(a[0])) / (Math.log(b[0]) - Math.log(a[0]));
    return {
      L: Math.exp(lerp(Math.log(a[1]), Math.log(b[1]), t)),
      R: Math.exp(lerp(Math.log(a[2]), Math.log(b[2]), t)),
    };
  }
  // spectral subtypes: Teff (K) per type, interpolated (typical mean dwarf values, to be verified against Pecaut & Mamajek 2013)
  const SPT = [
    ['O3', 44900],
    ['O5', 41400],
    ['O7', 36500],
    ['O9', 33300],
    ['B0', 31400],
    ['B1', 26000],
    ['B2', 20600],
    ['B3', 17000],
    ['B5', 15700],
    ['B7', 13000],
    ['B8', 12500],
    ['B9', 10700],
    ['A0', 9700],
    ['A2', 8840],
    ['A5', 8080],
    ['A7', 7800],
    ['F0', 7220],
    ['F2', 6810],
    ['F5', 6510],
    ['F8', 6170],
    ['G0', 5920],
    ['G2', 5770],
    ['G5', 5660],
    ['G8', 5490],
    ['K0', 5280],
    ['K2', 5040],
    ['K5', 4410],
    ['K7', 4070],
    ['M0', 3850],
    ['M1', 3680],
    ['M2', 3550],
    ['M3', 3410],
    ['M4', 3200],
    ['M5', 3050],
    ['M6', 2850],
    ['M7', 2650],
    ['M8', 2500],
  ];
  function spectralType(T) {
    let best = SPT[0],
      bd = 1e9;
    for (const s of SPT) {
      const d = Math.abs(Math.log(T / s[1]));
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    if (T < 2400) return T < 1800 ? 'T' : 'L';
    return best[0] + 'V';
  }
  function bvFromTeff(T) {
    // Ballesteros 2012 inverted by bisection
    let lo = -0.4,
      hi = 2.2;
    for (let i = 0; i < 40; i++) {
      const m = 0.5 * (lo + hi),
        t = 4600 * (1 / (0.92 * m + 1.7) + 1 / (0.92 * m + 0.62));
      if (t > T) lo = m;
      else hi = m;
    }
    return 0.5 * (lo + hi);
  }
  function starColor(T) {
    const pl = (l, t) => 1 / (Math.pow(l, 5) * (Math.exp(14388 / (l * t)) - 1)),
      L = [0.61, 0.55, 0.465],
      c = L.map((l) => pl(l, T) / pl(l, 5772)),
      y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    return c.map((v) => clamp(lerp(v / y, 1, 0.2), 0.05, 3));
  }
  function limbDarkening(T) {
    // linear coefficient per colour channel (red, green, blue)
    const tab = [
      [3000, 0.6],
      [3500, 0.6],
      [5772, 0.62],
      [7500, 0.5],
      [10000, 0.35],
      [20000, 0.22],
      [30000, 0.18],
      [50000, 0.15],
    ];
    let i = 0;
    while (i < tab.length - 2 && T > tab[i + 1][0]) i++;
    const u = lerp(tab[i][1], tab[i + 1][1], clamp((T - tab[i][0]) / (tab[i + 1][0] - tab[i][0]), 0, 1));
    return [clamp(u - 0.2, 0.05, 0.9), clamp(u, 0.05, 0.9), clamp(u + 0.15, 0.05, 0.95)];
  }
  const ELEM = [
    ['H', 1.008, 12.0],
    ['He', 4.003, 10.93],
    ['C', 12.011, 8.43],
    ['N', 14.007, 7.83],
    ['O', 15.999, 8.69],
    ['Ne', 20.18, 7.93],
    ['Na', 22.99, 6.24],
    ['Mg', 24.305, 7.6],
    ['Al', 26.98, 6.45],
    ['Si', 28.086, 7.51],
    ['S', 32.06, 7.12],
    ['Ca', 40.078, 6.34],
    ['Fe', 55.845, 7.5],
    ['Ni', 58.693, 6.22],
  ];
  function composition(feh, seed) {
    const Z = 0.0134 * Math.pow(10, feh),
      Y = clamp(0.2485 + 1.4 * (Z - 0.0134) + 0.0133, 0.2485, 0.42),
      X = 1 - Y - Z,
      alpha = clamp(-0.3 * feh, 0, 0.4); // alpha enhancement at low metallicity
    const metals = ELEM.slice(2).map((e, i) => {
      const dex =
        feh +
        (['O', 'Ne', 'Mg', 'Si', 'S', 'Ca'].includes(e[0]) ? alpha : 0) +
        (hash(seed, 300 + i) - 0.5) * 0.06;
      return [e[0], e[1] * Math.pow(10, e[2] + dex - 12)];
    });
    const tot = metals.reduce((a, m) => a + m[1], 0),
      elements = { H: X, He: Y };
    for (const m of metals) elements[m[0]] = (Z * m[1]) / tot;
    return { X, Y, Z, feh, elements, muFull: 1 / (2 * X + 0.75 * Y + 0.5 * Z) };
  }
  function convection(M) {
    // fraction of the radius that is convective below the surface, convective core mass fraction
    let env;
    if (M < 0.35) env = 1;
    else if (M < 1.0) env = lerp(1, 0.29, (M - 0.35) / 0.65);
    else if (M < 1.35) env = lerp(0.29, 0.02, (M - 1.0) / 0.35);
    else env = 0;
    let core;
    if (M < 1.15) core = 0;
    else if (M < 2) core = lerp(0, 0.1, (M - 1.15) / 0.85);
    else if (M < 10) core = lerp(0.1, 0.3, Math.log(M / 2) / Math.log(5));
    else core = lerp(0.3, 0.5, clamp(Math.log(M / 10) / Math.log(10), 0, 1));
    return { envelopeDepthR: env, coreMassFraction: core, fullyConvective: M < 0.35 };
  }
  function cnoShare(M) {
    return clamp(1 / (1 + Math.exp(-Math.log(M / 1.35) * 14)), 0.005, 1);
  } // share of the energy from the CNO cycle (Sun about 1 percent)
  function tauC(M) {
    const l = Math.log10(clamp(M, 0.09, 1.36));
    return Math.pow(10, 1.16 - 1.49 * l - 0.54 * l * l);
  } // days
  function windHot(L, M, T, feh, vRatio) {
    const lz = feh;
    if (T >= 27500)
      return (
        -6.697 +
        2.194 * Math.log10(L / 1e5) -
        1.313 * Math.log10(M / 30) -
        1.226 * Math.log10(vRatio / 2) +
        0.933 * Math.log10(T / 4e4) -
        10.92 * Math.pow(Math.log10(T / 4e4), 2) +
        0.85 * lz
      );
    return (
      -6.688 +
      2.21 * Math.log10(L / 1e5) -
      1.339 * Math.log10(M / 30) -
      1.601 * Math.log10(vRatio / 2) +
      1.07 * Math.log10(T / 2e4) +
      0.85 * lz
    );
  }

  /** derive a complete main-sequence star. input: {massSun, ageGyr, feh, seed, [fossil]} */
  function derive(inp) {
    const seed = inp.seed >>> 0 || 1,
      M = clamp(+inp.massSun || 1, 0.013, 100),
      feh = clamp(+inp.feh || 0, -2, 0.6),
      age = Math.max(0.0005, inp.ageGyr == null || !Number.isFinite(+inp.ageGyr) ? 4.57 : +inp.ageGyr);
    const z0 = zams(M),
      metalShift = 1 - 0.12 * feh; // metal-rich stars are slightly cooler and larger at the same mass
    const L0 = z0.L * Math.pow(10, -0.1 * feh * Math.min(1, 1)),
      R0 = z0.R * (1 + 0.04 * feh) * (metalShift > 0 ? 1 : 1);
    const tauMS = ((7 * M) / z0.L) * (M > 2 ? 1 + 0.9 * Math.min(1, Math.log10(M / 2)) : 1),
      f = age / tauMS,
      warnings = [];
    if (f > 1)
      warnings.push(
        'Alter über der Hauptreihenlebensdauer (' +
          tauMS.toFixed(2) +
          ' Gyr): der Stern ist kein Hauptreihenstern mehr, Werte sind Extrapolation',
      );
    const fe = Math.min(f, 1.2),
      scatter = 1 + 0.02 * (hash(seed, 1) - 0.5) * 2;
    let L = L0 * (1 + 1.18 * Math.pow(fe, 1.3)) * scatter,
      R =
        R0 * (1 + 0.31 * Math.pow(fe, 1.3) + 0.5 * Math.pow(fe, 8)) * (1 + 0.01 * (hash(seed, 2) - 0.5) * 2);
    // pre-main sequence: contraction time (Kelvin-Helmholtz) about 30 Myr (M/Msun)^-2.5
    const tKH = 0.03 * Math.pow(Math.max(M, 0.5), -2.5) * (M < 0.5 ? Math.pow(0.5 / M, 0.7) : 1),
      pms = age < 3 * tKH;
    if (pms) {
      R *= 1 + 1.2 * Math.pow(tKH / age, 0.6) * (1 - age / (3 * tKH));
      L *= 1 + 0.8 * (tKH / age) * (1 - age / (3 * tKH));
      warnings.push(
        'Vorhauptreihe: der Stern zieht sich noch zusammen (Kelvin-Helmholtz-Zeit ' +
          (tKH * 1000).toFixed(1) +
          ' Myr)',
      );
    }
    const brownDwarf = M < 0.075;
    if (M < 0.08) {
      // sub-stellar: no stable hydrogen burning, cooling track (fit to Burrows et al. models, approximate)
      const tG = Math.max(0.01, age);
      R = 0.1 * (1 + 0.5 * Math.pow(0.1 / tG, 0.35)) * (M < 0.03 ? 1.05 : 1);
      L = 7.5e-5 * Math.pow(M / 0.05, 2.6) * Math.pow(tG, -1.3) * (M < 0.075 ? 1 : 1.4);
      warnings.push(
        'Unter 0,075 M☉: kein stabiles Wasserstoffbrennen, der Körper kühlt nur aus (Kühlkurve grob genähert)',
      );
    }
    const T = SUN.T * Math.pow(L / (R * R), 0.25),
      Rm = R * SUN.R,
      Mkg = M * SUN.M,
      g = (SUN.G * Mkg) / (Rm * Rm),
      vesc = Math.sqrt((2 * SUN.G * Mkg) / Rm);
    const comp = composition(feh, seed),
      cv = convection(M),
      mu = comp.muFull;
    const Tc = 1.57e7 * (M / R) * (mu / 0.6),
      conc =
        M < 0.35
          ? 6
          : M < 1
            ? Math.exp(lerp(Math.log(6), Math.log(108), (M - 0.35) / 0.65))
            : M < 1.4
              ? lerp(108, 60, (M - 1) / 0.4)
              : 54;
    const rhoMean = Mkg / ((4 / 3) * Math.PI * Rm * Rm * Rm),
      rhoC = rhoMean * conc;
    // rotation
    const bv = bvFromTeff(clamp(T, 2300, 40000)),
      tMyr = age * 1000;
    const Pgyro =
      0.7725 *
      Math.pow(Math.max(0.05, bv - 0.4), 0.601) *
      Math.pow(tMyr, 0.5189) *
      (1 + 0.08 * (hash(seed, 3) - 0.5) * 2); // days
    const veq = lerp(60, 300, hash(seed, 4)) * clamp((M - 1.1) / 0.6, 0.15, 1.2) * 1000; // m/s for hot stars
    const Pfast = (2 * Math.PI * Rm) / Math.max(veq, 5e3) / 86400;
    const wFast = clamp((T - 6200) / 400, 0, 1);
    let Prot = Math.exp(lerp(Math.log(clamp(Pgyro, 0.2, 200)), Math.log(clamp(Pfast, 0.2, 40)), wFast));
    if (pms) Prot = Math.min(Prot, 6);
    const critP = (2 * Math.PI * Math.sqrt((Rm * Rm * Rm) / (SUN.G * Mkg))) / 86400;
    if (brownDwarf) Prot = lerp(2, 10, hash(seed, 4)) / 24;
    Prot = Math.max(Prot, critP * 1.05);
    const hasEnv = cv.envelopeDepthR > 0.01,
      tc = hasEnv ? tauC(M) * (hash(seed, 5) * 0.2 + 0.9) : null,
      Ro = hasEnv ? Prot / tc : null;
    // X-ray activity and field
    let lxRel;
    if (hasEnv) lxRel = Ro < 0.13 ? 1e-3 : 1e-3 * Math.pow(Ro / 0.13, -2.7);
    else lxRel = 1e-7 * (L > 1e4 ? 1 : 0.3);
    const LX = lxRel * L * SUN.L * 1e7; // erg/s
    const LXsun = 2e27 /* erg/s (mean) */,
      FXrel = LX / (R * R) / LXsun; // surface flux relative to the Sun
    const fossil =
      !hasEnv && M > 1.4 && M < 20 && hash(seed, 6) < (inp.fossil != null ? (inp.fossil ? 1 : 0) : 0.08);
    let Bdip = hasEnv
      ? 1.0e-4 * Math.pow(1.8 / Math.max(Ro, 0.13), 2.0) * (1 + 0.5 * (hash(seed, 7) - 0.5))
      : 0; // T, large-scale dipole at the pole (Sun about 1e-4 T)
    if (fossil) Bdip = Math.pow(10, lerp(-2, -0.6, hash(seed, 8))); // Ap/Bp stars: fossil fields of 0.1 to several kG
    if (!hasEnv && !fossil) Bdip = 1e-6 * 3; // weak subsurface-dynamo remnants
    const spotFrac = hasEnv ? clamp(0.003 * Math.pow(1.8 / Math.max(Ro, 0.13), 1.2), 0.0005, 0.3) : 0;
    const cycleYr =
      hasEnv && Ro > 0.13
        ? clamp(11 * Math.pow(Ro / 1.8, 0.6) * (1 + 0.3 * (hash(seed, 9) - 0.5)), 2, 30)
        : null;
    const flaresPerDay = hasEnv ? clamp(0.15 * Math.max(lxRel / 6e-7, 1e-3), 0.002, 40) : 0; // flare rate scales with the activity level (Lx/Lbol), Sun about 0.15 per day
    // wind
    let Mdot, vInf; // Mdot in Msun/yr
    if (T > 12500 && !brownDwarf) {
      vInf = vesc * (T > 25000 ? 2.6 : 1.3);
      Mdot = Math.pow(10, windHot(L, M, T, feh, vInf / vesc));
      if (T < 22500) Mdot *= Math.max(0.02, Math.min(1, (T - 12500) / 10000));
    } else if (!hasEnv && T > 7500) {
      vInf = vesc * 1.0;
      Mdot = 1e-13;
    } else {
      vInf = vesc * 0.73;
      Mdot = 2e-14 * Math.pow(Math.max(FXrel, 1e-3), 1.34);
      Mdot = Math.min(Mdot, 2e-13);
    } // saturates at about 10 times the solar value (Wood 2014)
    const windKgS = (Mdot * SUN.M) / SUN.yr;
    const windPressureAt = (au) => (windKgS * vInf) / (4 * Math.PI * Math.pow(au * SUN.AU, 2));
    // light, lifetimes, habitable zone, granulation
    const t5 = T - 5780,
      sIn = 1.107 + 1.332e-4 * t5 + 1.58e-8 * t5 * t5,
      sOut = 0.356 + 6.171e-5 * t5 + 1.698e-9 * t5 * t5;
    const Hp = (SUN.kB * T) / (1.3 * SUN.mH * g),
      cs = Math.sqrt((1.3 * SUN.kB * T) / (1.3 * SUN.mH)),
      granule = 7.5 * Hp;
    // Approximate disk-centre continuum contrast across the convection
    // grid of Beeck et al. and the shallow A-star simulations of Steffen et al.
    const contrastGrid = [
      [2300, 0.015],
      [3300, 0.028],
      [3750, 0.046],
      [4400, 0.06],
      [4850, 0.078],
      [5350, 0.108],
      [5772, 0.15],
      [6700, 0.198],
      [7600, 0.137],
      [8000, 0.127],
      [8500, 0.079],
      [9300, 0.022],
      [10000, 0.005],
      [50000, 0.003],
    ];
    let contrastIndex = 0;
    while (contrastIndex < contrastGrid.length - 2 && T > contrastGrid[contrastIndex + 1][0]) contrastIndex++;
    const [coldK, coldContrast] = contrastGrid[contrastIndex],
      [warmK, warmContrast] = contrastGrid[contrastIndex + 1];
    const gContrast = lerp(coldContrast, warmContrast, clamp((T - coldK) / (warmK - coldK), 0, 1));
    const out = {
      version: 1,
      objectKind: 'star',
      seed,
      massSun: M,
      ageGyr: age,
      metallicityFeH: feh,
      spectralType: brownDwarf ? (T < 1800 ? 'T' : 'L') : spectralType(T),
      luminosityClass: 'V',
      brownDwarf,
      radiusSun: R,
      radiusM: Rm,
      massKg: Mkg,
      luminositySun: L,
      teffK: T,
      loggCgs: Math.log10(g * 100),
      gravityMs2: g,
      escapeVelocityMs: vesc,
      meanDensityKgM3: rhoMean,
      colourIndexBV: bv,
      lifetimeGyr: tauMS,
      mainSequenceFraction: f,
      preMainSequence: pms,
      warnings,
      composition: comp,
      interior: {
        ...cv,
        centralTemperatureK: Tc,
        centralDensityKgM3: rhoC,
        meanMolecularWeight: mu,
        cnoShare: cnoShare(M),
        ppShare: 1 - cnoShare(M),
      },
      rotation: {
        periodD: Prot,
        equatorialVelocityMs: (2 * Math.PI * Rm) / (Prot * 86400),
        criticalPeriodD: critP,
        differential: hasEnv ? 0.2 : 0.05,
      },
      activity: {
        hasConvectiveEnvelope: hasEnv,
        turnoverTimeD: tc,
        rossby: Ro,
        xrayToBol: lxRel,
        xrayErgS: LX,
        xuvRelSun: FXrel,
        dipoleFieldT: Bdip,
        fossilField: fossil,
        spotFraction: spotFrac,
        cycleYears: cycleYr,
        flaresPerDay,
        saturated: hasEnv && Ro < 0.13,
      },
      wind: {
        massLossSunPerYr: Mdot,
        massLossKgS: windKgS,
        terminalVelocityMs: vInf,
        pressureAt1AuPa: windPressureAt(1),
      },
      photosphere: {
        pressureScaleHeightM: Hp,
        granuleSizeM: granule,
        granuleContrast: gContrast,
        granuleLifetimeS: granule / (0.15 * cs),
        limbDarkening: limbDarkening(T),
        colour: starColor(T),
        soundSpeedMs: cs,
      },
      habitableZone: {
        innerS: sIn,
        outerS: sOut,
        innerAU: Math.sqrt(L / sIn),
        outerAU: Math.sqrt(L / sOut),
        tidalLockAU: 0.5 * Math.pow(M, 1 / 3),
      },
      iceLineAU: 2.7 * Math.sqrt(L),
      provenance: { model: 'StarPhysics v1', anchorsUnverified: true, generated: true },
    };
    if (inp.companion && inp.companion.on) {
      const q = clamp(+inp.companion.q || 0.5, 0.08 / M, 1),
        sep = clamp(+inp.companion.sepAU || 20, 0.05, 1e4);
      const c = derive({ massSun: Math.max(0.08, M * q), ageGyr: age, feh, seed: seed + 17 });
      out.companion = {
        massSun: c.massSun,
        massKg: c.massKg,
        radiusM: c.radiusM,
        colour: c.photosphere.colour,
        limbDarkening: c.photosphere.limbDarkening,
        teffK: c.teffK,
        luminositySun: c.luminositySun,
        spectralType: c.spectralType,
        separationAU: sep,
        periodYr: Math.sqrt((sep * sep * sep) / (M + c.massSun)),
        q,
      };
      if (sep < 3 * ((R * SUN.R) / SUN.AU) * 20)
        out.warnings.push('Sehr enger Doppelstern: Gezeiten und Massenübertrag sind nicht modelliert');
    }
    // radial structure (approximate): polytrope-like interior, near-surface convection layer, grey photosphere, temperature minimum,
    // chromosphere (1e4 K), transition region and corona (temperature rises with the activity level)
    const coronaK = hasEnv ? 1.0e6 * (1 + 1.6 * Math.pow(Math.max(lxRel, 1e-9) / 6e-7, 0.18) - 1.0) : 6e5;
    out.structure = {
      centralTemperatureK: Tc,
      centralDensityKgM3: rhoC,
      coronaTemperatureK: coronaK,
      photosphereDensityKgM3: 2e-4 * Math.pow(g / 274, 0.6),
      chromosphereTopKm: (15 * Hp) / 1000,
      transitionTopKm: (17 * Hp) / 1000,
    };
    out.radial = (altM) => radial(out, altM);
    out.windPressureAt = windPressureAt;
    return out;
  }
  function exportProfile(star) {
    return {
      schema: 'helios.starsim.profile',
      schemaVersion: 1,
      profile: {
        seed: star.seed,
        massSun: star.massSun,
        ageGyr: star.ageGyr,
        feh: star.metallicityFeH,
        fossil: star.activity.fossilField,
        companion: star.companion || null,
      },
    };
  }
  // named templates: mass (Msun), age (Gyr), [Fe/H]; literature values are approximate and to be verified
  const TEMPLATES = {
    sun: { name: 'Sonne (G2V)', massSun: 1.0, ageGyr: 4.57, feh: 0 },
    alphaCenA: { name: 'Alpha Centauri A (G2V)', massSun: 1.1, ageGyr: 5.3, feh: 0.2 },
    tauCeti: { name: 'Tau Ceti (G8V)', massSun: 0.78, ageGyr: 5.8, feh: -0.5 },
    epsEri: { name: 'Epsilon Eridani (K2V, jung)', massSun: 0.82, ageGyr: 0.6, feh: -0.1 },
    procyon: { name: 'Procyon A (F5, fast am Ende der Hauptreihe)', massSun: 1.5, ageGyr: 2.3, feh: 0 },
    sirius: { name: 'Sirius A (A1V)', massSun: 2.06, ageGyr: 0.24, feh: 0.5 },
    vega: { name: 'Vega (A0V, schnell rotierend)', massSun: 2.1, ageGyr: 0.45, feh: -0.5 },
    fomalhaut: { name: 'Fomalhaut (A3V)', massSun: 1.9, ageGyr: 0.44, feh: 0.1 },
    regulusLike: { name: 'B-Stern (B3V-artig)', massSun: 5.5, ageGyr: 0.05, feh: 0 },
    oStar: { name: 'O-Stern (O9V-artig)', massSun: 22, ageGyr: 0.002, feh: 0 },
    proxima: { name: 'Proxima Centauri (M5,5V)', massSun: 0.122, ageGyr: 4.85, feh: 0.2 },
    barnard: { name: 'Barnards Stern (M4V)', massSun: 0.16, ageGyr: 10, feh: -0.4 },
    trappist: { name: 'TRAPPIST-1 (M8V)', massSun: 0.09, ageGyr: 7.6, feh: 0.04 },
    brownDwarf: { name: 'Brauner Zwerg (T-artig)', massSun: 0.06, ageGyr: 3, feh: 0 },
  };
  function radial(st, altM) {
    const R = st.radiusM,
      Teff = st.teffK,
      H = st.photosphere.pressureScaleHeightM,
      S = st.structure,
      r = R + altM,
      x = r / R,
      d = -altM;
    let T, rho, layer;
    if (d >= 0) {
      const Tin = S.centralTemperatureK * Math.exp(-2.2 * x - 1.4 * x ** 4) * (1 - Math.min(1, x) ** 30),
        Tsub = Teff * Math.pow(1 + d / (2 * H), 0.9);
      T = Math.max(Tin, Tsub);
      rho = Math.max(
        S.centralDensityKgM3 * Math.exp(-10.5 * x) * (1 - Math.min(1, x) ** 30),
        S.photosphereDensityKgM3 * Math.min(Math.exp(d / H), 1 + (d / H) * 4),
      );
      layer =
        x < 0.25
          ? 'Kern'
          : x < 1 - st.interior.envelopeDepthR
            ? 'Strahlungszone'
            : d < 3 * H
              ? 'Photosphäre'
              : 'Konvektionszone';
    } else {
      const h = -d,
        hc = 15 * H,
        ht = 17 * H,
        Tmin = 0.75 * Teff,
        Tph = Teff * Math.pow(0.75 * (Math.exp(-h / H) + 0.6667), 0.25);
      const s1 = Math.min(1, Math.max(0, (h - 4 * H) / (hc - 4 * H))),
        s2 = Math.min(1, Math.max(0, (h - hc) / (ht - hc)));
      const Tch = h < 4 * H ? Math.max(Tph, Tmin) : Tmin + (1e4 - Tmin) * s1 * s1 * (3 - 2 * s1);
      T = Tch + (S.coronaTemperatureK - Tch) * s2 * s2 * (3 - 2 * s2);
      const Hc = (1.38e-23 * S.coronaTemperatureK) / (0.6 * 1.67e-27 * ((6.674e-11 * st.massKg) / (r * r)));
      rho = h < ht ? S.photosphereDensityKgM3 * Math.exp(-h / H) : 1.6e-12 * Math.exp(-(h - ht) / Hc);
      layer = h < 4 * H ? 'Photosphäre' : h < hc ? 'Chromosphäre' : h < ht ? 'Übergangsregion' : 'Korona';
    }
    return { temperatureK: T, densityKgM3: rho, layer, depthM: d };
  }
  function randomStar(seed, cls) {
    seed = seed >>> 0 || 1;
    cls = String(cls || '').toUpperCase();
    const ranges = {
      O: [15, 100],
      B: [2, 22],
      A: [1.3, 3],
      F: [0.95, 1.7],
      G: [0.7, 1.25],
      K: [0.38, 0.95],
      M: [0.08, 0.62],
    };
    const R = (k) => hash(seed, 900 + k),
      order = ['M', 'K', 'G', 'F', 'A', 'B', 'O'];
    if (!ranges[cls]) {
      const u = R(0);
      cls =
        u < 0.73
          ? 'M'
          : u < 0.86
            ? 'K'
            : u < 0.93
              ? 'G'
              : u < 0.97
                ? 'F'
                : u < 0.991
                  ? 'A'
                  : u < 0.999
                    ? 'B'
                    : 'O';
    }
    const range = ranges[cls];
    let best = null,
      err = Infinity;
    for (let i = 0; i < 512; i++) {
      const m = Math.exp(lerp(Math.log(range[0]), Math.log(range[1]), R(10 + i * 4)));
      const feh = clamp((R(11 + i * 4) + R(12 + i * 4) - 1) * 0.65, -0.9, 0.4);
      const z = zams(m),
        tau = ((7 * m) / z.L) * (m > 2 ? 1 + 0.9 * Math.min(1, Math.log10(m / 2)) : 1);
      const age = Math.max(0.001, Math.min(13.4, tau * 0.9) * lerp(0.03, 0.95, R(13 + i * 4)));
      const p = { massSun: m, ageGyr: age, feh, seed };
      const st = derive(p);
      if (st.spectralType[0] === cls && st.mainSequenceFraction < 1 && !st.brownDwarf && !st.preMainSequence)
        return p;
      const index = order.indexOf(st.spectralType[0]),
        target = order.indexOf(cls),
        d = Math.abs(index - target);
      if (index >= 0 && d < err && !st.preMainSequence && !st.brownDwarf && st.mainSequenceFraction < 1) {
        best = p;
        err = d;
      }
    }
    return best || { massSun: 1, ageGyr: 4.57, feh: 0, seed };
  }
  const api = {
    version: 1,
    SUN,
    ZAMS,
    SPT,
    TEMPLATES,
    derive,
    radial,
    zams,
    spectralType,
    starColor,
    limbDarkening,
    composition,
    convection,
    tauC,
    bvFromTeff,
    exportProfile,
    randomStar,
    hash,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.StarPhysics = api;
    // Pure, versioned foundation; no game runtime or automatic integration.
    root.StarSimEngine = Object.freeze({
      version: '1.0',
      generatorVersion: '2',
      create: (input) => derive(input),
      generate: (seed, spectralClass) => derive(randomStar(seed, spectralClass)),
      sample: (profile, altitudeM) => {
        if (!profile || !Number.isFinite(altitudeM) || altitudeM < -profile.radiusM)
          throw new RangeError('Altitude outside stellar radius');
        return radial(profile, altitudeM);
      },
      describe: (profile) => ({
        schema: 'starsim.profile',
        version: 1,
        generatorVersion: 2,
        seed: profile.seed,
        massSun: profile.massSun,
        ageGyr: profile.ageGyr,
        feh: profile.metallicityFeH,
      }),
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
