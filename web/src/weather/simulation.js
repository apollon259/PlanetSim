/* WetterSim 2.0 — climate state and weather snapshot derived from the Planet Builder (ScientificPlanetState).
   Condensable, cloud altitudes, circulation cells, storm systems and moisture are computed from
   composition, pressure, temperature, gravity, rotation, obliquity and the generated terrain/ocean.
   Deterministic per seed. A plausible snapshot, not a forecast. Units: SI internally, km in outputs. */
(function (root) {
  'use strict';
  const C = root.PlanetSim3Core,
    PI = Math.PI;
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v),
    sm = (a, b, x) => {
      const t = clamp((x - a) / (b - a));
      return t * t * (3 - 2 * t);
    },
    mix = (a, b, t) => a + (b - a) * t;
  const CP = { N2: 1040, CO2: 850, H2: 14300, CH4: 2220, H2O: 1860, SO2: 640, Ar: 520, CO: 1040, O2: 918 },
    MM = {
      N2: 0.028,
      CO2: 0.044,
      H2: 0.002,
      CH4: 0.016,
      H2O: 0.018,
      SO2: 0.064,
      Ar: 0.04,
      CO: 0.028,
      O2: 0.032,
    };
  const geo = (la, lo) => {
    const c = Math.cos(la);
    return [c * Math.cos(lo), Math.sin(la), c * Math.sin(lo)];
  };
  function fbm(d, f, o, s) {
    let a = 1,
      t = 0,
      n = 0;
    for (let i = 0; i < o; i++) {
      t += a * C.noise(d[0] * f + i * 17.3, d[1] * f - i * 9.1, d[2] * f + i * 4.7, s + i * 131);
      n += a;
      a *= 0.5;
      f *= 2.02;
    }
    return t / n;
  }
  // Planet-level climate parameters. Pure; shared by the worker (fields) and the renderer (optics).
  function state(p) {
    const S = p.__scientific || {},
      at = S.atmosphere || {},
      comp = at.composition || {},
      vol = S.volatiles || {},
      th = S.thermal || {};
    const P = Math.max(0, +p.pressurePa || 0),
      Ts = +p.meanTemperatureK || 250,
      g = Math.max(0.05, +p.gravityMs2 || 9.81),
      R = +p.radiusM || 6371000,
      dT = Math.max(1, +p.thermalContrastK || 40);
    const rot = Math.max(3600, +p.rotationPeriodS || 86400),
      tilt = +p.axialTiltDeg || 0,
      liquid = p.liquid || 'none',
      gel = +p.volatileDepthM || 0,
      iceInv = +vol.surfaceIceEquivalentM || 0;
    let xs = 0,
      cpm = 0;
    for (const [k, x] of Object.entries(comp)) {
      if (!CP[k]) continue;
      const cpk =
        CP[k] * (k === 'CO2' || k === 'H2O' || k === 'SO2' ? Math.pow(clamp(Ts / 300, 0.5, 3), 0.3) : 1);
      xs += x * MM[k];
      cpm += x * MM[k] * cpk;
    }
    const cp = xs > 0 ? cpm / xs : 1040,
      M = Math.max(0.002, +p.gasMolarMass || 0.029);
    const H = (8.314 * Ts) / (M * g) / 1000,
      Gd = (g / cp) * 1000;
    const x = (k) => +comp[k] || 0;
    let kind = 'none';
    if (P >= 50) {
      if (x('SO2') > 2e-5 && P > 1e6 && Ts > 450 && liquid !== 'water') kind = 'acid';
      else if (liquid === 'methane' || (x('CH4') > 0.005 && Ts < 130 && P > 5e3)) kind = 'methane';
      else if (liquid === 'water' || x('H2O') > 2e-4 || (iceInv > 1 && Ts > 150 && P > 300)) kind = 'water';
      else if (x('CO2') > 0.5 && Ts < 240) kind = 'co2';
    }
    const moist = kind === 'water' && Ts > 260 ? 0.6 : kind === 'methane' ? 0.75 : 0.8,
      Gamma = Math.max(0.3, Gd * moist);
    const Tskin = Math.max(20, (+th.equilibriumTemperatureK || Ts * 0.85) * 0.84),
      zTrop = clamp((Ts - Tskin) / Gamma, 1, 140);
    const Om = (2 * PI) / rot,
      phiH = clamp(
        1.4 * Math.sqrt(((5 / 3) * g * zTrop * 1000 * (dT / Ts)) / (Om * Om * R * R)),
        0.14,
        PI / 2,
      ),
      cells = Math.max(1, Math.min(5, Math.round(PI / 2 / phiH))),
      cellW = PI / 2 / cells;
    const LR =
      (0.012 * zTrop * 1000) / (2 * Om * Math.sin(Math.min(PI / 2, Math.max(0.3, cellW * 1.6)))) / 1000;
    const sH = clamp(H / 8.4, 0.25, 6);
    // cloud deck geometry per condensable (km)
    let low = { base: 0.8 * sH, top: zTrop * 0.85, color: [1, 1, 1] },
      high = { base: zTrop * 0.72, top: zTrop * 0.97, color: [1, 1, 1] };
    if (kind === 'acid') {
      const zb = clamp((Ts - 360) / Gd, 5, 140),
        zt = clamp((Ts - 235) / Gd, zb + 4, 160);
      low = { base: zb, top: zt, color: [1, 0.94, 0.78] };
      high = { base: zt, top: zt + 8 * sH, color: [1, 0.96, 0.86] };
    } else if (kind === 'methane') {
      low = { base: zTrop * 0.3, top: zTrop * 0.85, color: [1, 0.97, 0.92] };
      high = { base: zTrop * 0.9, top: zTrop * 1.1, color: [1, 0.97, 0.92] };
    } else if (kind === 'co2' || (kind === 'water' && P < 5000)) {
      low = { base: Math.max(1, 6 * sH), top: Math.max(4, 22 * sH), color: [1, 1, 1] };
      high = { base: Math.max(5, 30 * sH), top: Math.max(8, 45 * sH), color: [1, 1, 1] };
    }
    // aerosols / haze
    let haze = { kind: 'none', tau: 0, H: Math.min(H * 0.3, 2), color: [1, 1, 1], absorb: [1, 1, 1] };
    const chem = at.chemistry || {},
      ox = chem.surfaceOxidation != null ? +chem.surfaceOxidation : 0.4,
      o2 = x('O2'),
      ch4 = x('CH4'),
      co2 = x('CO2');
    if (P >= 1) {
      // photochemical organic haze (tholins): CH4 photolysis in anoxic N2 atmospheres once CH4/CO2 > ~0.1 (Titan, Archean Earth)
      if (ch4 > 5e-4 && o2 < 1e-4 && x('N2') > 0.3 && P > 2e3 && ch4 > 0.1 * co2) {
        const titan = P > 2e4 && ch4 > 0.005 && Ts < 150,
          t = titan
            ? clamp(2.6 + Math.log10(P / 1e4) * 2, 0.8, 7)
            : clamp(0.25 + 0.8 * Math.log10(ch4 / Math.max(1e-6, 0.1 * co2)), 0.15, 1.5);
        haze = {
          kind: 'organic',
          tau: t,
          H: H * (titan ? 2.8 : 1.2),
          color: [0.96, 1.07, 1.15],
          absorb: [1, 1.25, 1.75],
        };
      } else if (kind === 'acid')
        haze = { kind: 'sulfate', tau: 0.6, H: H * 0.5, color: [1, 1, 0.96], absorb: [1, 1.02, 1.06] };
      // mineral dust on dry surfaces: lifting needs a dense enough atmosphere, colour from the iron oxidation state
      else if (liquid === 'none' && P > 100 && P < 2e5 && !(p.material === 'waterIce')) {
        const rust = sm(0.25, 0.75, ox);
        haze = {
          kind: 'dust',
          tau: clamp(0.15 + 0.4 * Math.log10(P / 100), 0.15, 0.9),
          H: H * 0.9,
          color: [1, mix(0.9, 0.84, rust), mix(0.86, 0.6, rust)],
          absorb: [1, mix(1, 1.03, rust), mix(1.02, 1.12, rust)],
        };
      } else if (ch4 > 0.001 && P < 100)
        haze = {
          kind: 'thin-organic',
          tau: 0.04,
          H: Math.max(5, H * 2),
          color: [0.75, 0.85, 1],
          absorb: [1, 1, 1],
        };
      // sea salt + sulfate over oceans: small particles, extinction falls with wavelength (Angstrom exponent ~1)
      else if (kind === 'water')
        haze = {
          kind: 'marine',
          tau: 0.08 * Math.min(3, P / 1e5),
          H: Math.min(H * 0.25, 2),
          color: [0.84, 0.99, 1.2],
          absorb: [0.85, 1, 1.22],
        };
    }
    const seed = (+p.seed | 0) >>> 0;
    return {
      kind,
      P,
      Ts,
      g,
      R,
      H,
      Gd,
      Gamma,
      cp,
      M,
      zTrop,
      phiH,
      cells,
      cellW,
      LR,
      sH,
      rot,
      tilt,
      dT,
      liquid,
      gel,
      iceInv,
      low,
      high,
      haze,
      comp,
      seed,
      cloudKind: {
        water: 'Wasser- und Eiswolken',
        acid: 'Schwefelsäure-Wolkendecke',
        methane: 'Methanwolken',
        co2: 'CO₂-Eis- und Wassereiswolken',
        none: 'keine Kondensatwolken',
      }[kind],
    };
  }
  // ---- Water-world weather: semi-Lagrangian transport of temperature, humidity, cloud condensate and upper moisture
  // by a circulation + travelling vortex flow. Clouds are not drawn: they condense where advected air saturates and rises.
  function simulateWater(st, p, env) {
    const W = env.W,
      H = env.H,
      N = W * H,
      R = st.R,
      dt = 3600,
      steps = env.steps || 84,
      rand = env.rand,
      itcz = env.itcz,
      PI2 = 2 * PI;
    const lat = new Float32Array(H),
      cosL = new Float32Array(H);
    for (let y = 0; y < H; y++) {
      lat[y] = ((y + 0.5) / H - 0.5) * PI;
      cosL[y] = Math.max(0.04, Math.cos(lat[y]));
    }
    const lon = (x) => ((x + 0.5) / W - 0.5) * PI2;
    const Om = (2 * PI) / st.rot,
      slow = st.cells <= 1,
      cellW = st.cellW,
      latST = st.cells >= 3 ? 2 * cellW : cellW * 1.35;
    // circulation strength scales with available temperature contrast and rotation
    const Ut = clamp(7 * Math.sqrt(st.dT / 45), 2, 14),
      Uj = clamp(22 * Math.sqrt(st.dT / 45) * Math.pow(clamp(Om / 7.29e-5, 0.2, 4), 0.25), 6, 45),
      Us = clamp(25 * Math.sqrt(st.dT / 30) + st.H * 1.5, 10, 110);
    // meandering polar-front jet: baroclinic Rossby waves, wavelength ~3.5 L_R, eastward phase speed ~8 m/s (troughs/ridges organise the cyclones)
    const kJ = clamp(Math.round((PI2 * R * Math.cos(latST)) / (3.5 * st.LR * 1000)), 3, 8),
      wJ = 8 / (R * Math.cos(latST)),
      JW = {};
    for (const h of [1, -1])
      JW[h] = { a1: 0.12 + 0.08 * rand(), a2: 0.04 + 0.04 * rand(), p1: rand() * PI2, p2: rand() * PI2 };
    const mea = (h, lo, t) => {
      const J = JW[h],
        s1 = kJ * lo - wJ * t + J.p1,
        s2 = (kJ + 2) * lo - 1.3 * wJ * t + J.p2;
      return [
        J.a1 * Math.sin(s1) + J.a2 * Math.sin(s2),
        J.a1 * kJ * Math.cos(s1) + J.a2 * (kJ + 2) * Math.cos(s2),
      ];
    };
    const mw = (la) => (slow ? 0 : Math.exp(-Math.pow((Math.abs(la) - latST) / (cellW * 0.9), 2)));
    function bgWind(la, upper, lo = 0, t = 0) {
      const ph = la - itcz,
        a = Math.abs(ph),
        s = Math.sign(ph) || 1;
      let u = 0,
        v = 0;
      if (slow) {
        u = Us * Math.cos(la) * (upper ? 1 : 0.06);
        v = -s * 1.2 * Math.sin(Math.min(PI, a * 2));
      } else {
        if (a < cellW) {
          u = -Ut * Math.sin((PI * a) / cellW) * (upper ? -0.6 : 1);
          v = -s * 2.2 * Math.sin((PI * a) / cellW) * (upper ? -1 : 1);
        }
        const hm = Math.sign(la) || 1,
          [dm, sl] = mea(hm, lo, t),
          wm = mw(la),
          uj = Uj * (upper ? 1 : 0.45) * Math.exp(-Math.pow((a - latST - dm * wm) / (cellW * 0.45), 2));
        u += uj * Math.cos(Math.atan(sl * wm));
        v += ((hm * uj * sl * wm) / Math.max(0.2, Math.cos(la))) * 0.9;
        if (a > latST + cellW * 0.6) u -= 3 * Math.sin(Math.min(PI, (a - latST - cellW * 0.6) * 3));
        if (a > cellW && a < latST + cellW * 0.5) v += s * 1.0;
      }
      return [u, v];
    }
    // vortices: extratropical cyclones (storm tracks), anticyclones, tropical cyclones (warm ocean), mesoscale eddies
    const vort = [];
    const hemis = [1, -1];
    if (!slow) {
      for (const hemi of hemis) {
        const circ = ((PI2 * R) / 1000) * Math.cos(latST),
          Nc = clamp(Math.round(circ / (4.0 * st.LR)), 2, 14),
          ph = rand() * PI2;
        for (let k = 0; k < kJ + Math.round(rand()); k++) {
          const rm = clamp(st.LR * (0.6 + 0.45 * rand()), 250, 2500) * 1000,
            lo = ((k % kJ) * PI2 - JW[hemi].p1 + (rand() - 0.5) * 0.9) / kJ,
            [d0] = mea(hemi, lo, 0);
          vort.push({
            la: hemi * clamp(latST + d0 + (rand() - 0.4) * 0.2, 0.3, 1.3),
            lo,
            rm,
            V: 18 + 16 * rand(),
            sense: hemi,
            kind: 'cyc',
            life: rand(),
            dur: 0.9 + 0.9 * rand(),
          });
          const la2 = ((k % kJ) * PI2 - JW[hemi].p1 + PI * 0.5) / kJ,
            [d1] = mea(hemi, la2, 0);
          vort.push({
            la: hemi * clamp(latST * 0.62 + d1 * 0.5 + (rand() - 0.5) * 0.12, 0.2, 1.0),
            lo: la2,
            rm: rm * 1.7,
            V: 5 + 5 * rand(),
            sense: -hemi,
            kind: 'anti',
            life: rand(),
            dur: 3,
          });
        }
      }
    } else {
      for (const hemi of hemis)
        vort.push({
          la: hemi * 1.35,
          lo: rand() * PI2,
          rm: Math.min(0.18 * R, 2500e3),
          V: Us * 0.5,
          sense: hemi,
          kind: 'polar',
          life: 0.5,
          dur: 9,
        });
    }
    for (let k = 0; k < 7; k++) {
      const hemi = rand() < 0.5 ? 1 : -1,
        la = hemi * (0.14 + 0.3 * rand()),
        lo = rand() * PI2 - PI;
      if (env.oceanAt(la, lo) < 0.5 || env.Tat(la) < 299 || rand() < 0.4) continue;
      vort.push({
        la,
        lo,
        rm: (40 + 40 * rand()) * 1000,
        V: 35 + 30 * rand(),
        sense: hemi,
        kind: 'tc',
        life: rand(),
        dur: 1.5,
      });
    }
    const nEd = Math.round(clamp(R / 6371e3, 0.3, 3) * 45);
    for (let k = 0; k < nEd; k++) {
      const la = Math.asin(rand() * 2 - 1) * 0.95;
      vort.push({
        la,
        lo: rand() * PI2,
        rm: clamp(st.LR * 0.22, 80, 600) * 1000 * (0.6 + 0.8 * rand()),
        V: 3 + 5 * rand(),
        sense: rand() < 0.5 ? 1 : -1,
        kind: 'eddy',
        life: rand(),
        dur: 0.5 + rand(),
      });
    }
    const amp = (vt) => {
      const t = ((vt.life * vt.dur * 86400 + env.time) % (vt.dur * 86400 * 1.4)) / (vt.dur * 86400);
      return t > 1 ? 0 : Math.sin(PI * Math.min(1, t * 1.2)) * 0.9 + 0.1;
    };
    // coarse velocity grid (low level and upper level) rebuilt every step from background + vortices
    const VW = 128,
      VH = 64,
      uL = new Float32Array(VW * VH),
      vL = new Float32Array(VW * VH),
      uU = new Float32Array(VW * VH),
      vU = new Float32Array(VW * VH),
      wV = new Float32Array(VW * VH);
    function buildVel() {
      for (let y = 0; y < VH; y++) {
        const la = ((y + 0.5) / VH - 0.5) * PI,
          cl = Math.max(0.04, Math.cos(la));
        for (let x = 0; x < VW; x++) {
          const lo = ((x + 0.5) / VW - 0.5) * PI2,
            [ub, vb] = bgWind(la, false, lo, env.time),
            [uu, vu] = bgWind(la, true, lo, env.time);
          let u = ub,
            v = vb,
            u2 = uu,
            v2 = vu,
            w = 0;
          for (const vt of vort) {
            let dl = lo - vt.lo;
            dl -= PI2 * Math.round(dl / PI2);
            const dx = dl * Math.cos((la + vt.la) / 2) * R,
              dy = (la - vt.la) * R,
              r = Math.hypot(dx, dy),
              q = r / vt.rm;
            if (q > 6) continue;
            const A = amp(vt);
            if (A <= 0) continue;
            const Vt = vt.V * A * q * Math.exp(1 - q) * (vt.kind === 'tc' ? Math.exp(-0.15 * q) : 1),
              ir = 1 / Math.max(1, r);
            u += Vt * (-dy * ir) * vt.sense;
            v += Vt * (dx * ir) * vt.sense;
            u2 += Vt * (-dy * ir) * vt.sense * 0.7;
            v2 += Vt * (dx * ir) * vt.sense * 0.7;
            // Ekman pumping: ascent in cyclones, subsidence in anticyclones (sense relative to the hemisphere)
            const cyc = vt.sense * (Math.sign(vt.la) || 1);
            w +=
              cyc *
              A *
              Math.exp(-q * q * 0.7) *
              (vt.kind === 'tc' ? 1.6 : vt.kind === 'eddy' ? 0.25 : vt.kind === 'anti' ? 0.45 : 0.9);
          }
          const i = y * VW + x;
          uL[i] = u;
          vL[i] = v;
          uU[i] = u2;
          vU[i] = v2;
          wV[i] = w;
        }
      }
    }
    const vs = (f, la, lo) => {
      const xx = ((lo / PI2 + 0.5) * VW - 0.5 + VW) % VW,
        yy = clamp((la / PI + 0.5) * VH - 0.5, 0, VH - 1),
        x0 = Math.floor(xx),
        y0 = Math.floor(yy),
        fx = xx - x0,
        fy = yy - y0,
        x1 = (x0 + 1) % VW,
        y1 = Math.min(VH - 1, y0 + 1);
      return mix(mix(f[y0 * VW + x0], f[y0 * VW + x1], fx), mix(f[y1 * VW + x0], f[y1 * VW + x1], fx), fy);
    };
    const fs = (f, la, lo) => {
      const xx = ((lo / PI2 + 0.5) * W - 0.5 + W * 4) % W,
        yy = clamp((la / PI + 0.5) * H - 0.5, 0, H - 1),
        x0 = Math.floor(xx),
        y0 = Math.floor(yy),
        fx = xx - x0,
        fy = yy - y0,
        x1 = (x0 + 1) % W,
        y1 = Math.min(H - 1, y0 + 1);
      return mix(mix(f[y0 * W + x0], f[y0 * W + x1], fx), mix(f[y1 * W + x0], f[y1 * W + x1], fx), fy);
    };
    const qs = (T) =>
      Math.exp((17.27 * (T - 273.15)) / (Math.max(150, T) - 35.86)) / Math.exp((17.27 * 26.85) / 264.14); // saturation humidity relative to 300 K
    const Teq = new Float32Array(H);
    for (let y = 0; y < H; y++) Teq[y] = env.Tat(lat[y]);
    const mwY = new Float32Array(H);
    for (let y = 0; y < H; y++) mwY[y] = mw(lat[y]);
    const teqAt = (y, x, t) => {
      if (mwY[y] < 0.02) return Teq[y];
      const la = lat[y],
        h = Math.sign(la) || 1,
        [d] = mea(h, lon(x), t);
      return env.Tat(la - h * d * mwY[y] * 1.3);
    };
    const teqF = new Float32Array(N);
    let T = new Float32Array(N),
      q = new Float32Array(N),
      c = new Float32Array(N),
      qh = new Float32Array(N);
    const oc = new Float32Array(N),
      land = new Float32Array(N),
      hz = new Float32Array(N);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x,
          la = lat[y],
          lo = lon(x);
        oc[i] = env.oceanAt(la, lo);
        land[i] = env.landMoistAt(la, lo);
        hz[i] = env.heightAt(la, lo);
        T[i] =
          teqAt(y, x, 0) +
          fbm(geo(la, lo), 5, 3, st.seed + 71) * 3 -
          oc[i] * 0 -
          (1 - oc[i]) * hz[i] * 0.0055;
        q[i] = qs(T[i]) * (oc[i] > 0.5 ? 0.78 : 0.25 + 0.5 * land[i]);
      }
    const hgx = new Float32Array(N),
      hgy = new Float32Array(N),
      imod = new Float32Array(N);
    const hs = Float32Array.from(hz);
    for (let it = 0; it < 3; it++) {
      const t = hs.slice();
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          let a = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++)
              a += t[Math.min(H - 1, Math.max(0, y + dy)) * W + ((x + dx + W) % W)];
          hs[y * W + x] = a / 9;
        }
    }
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x,
          cl = cosL[y],
          xe = y * W + ((x + 1) % W),
          xw = y * W + ((x - 1 + W) % W),
          yn = Math.min(H - 1, y + 1) * W + x,
          ys = Math.max(0, y - 1) * W + x;
        hgx[i] = (hs[xe] - hs[xw]) / (((2 * PI2) / W) * R * cl);
        hgy[i] = (hs[yn] - hs[ys]) / (((2 * PI) / H) * R);
        imod[i] = clamp(
          0.85 +
            1.5 * fbm(geo(lat[y], lon(x)), 4, 4, st.seed + 91) +
            0.5 * fbm(geo(lat[y] * 1.7, lon(x)), 14, 3, st.seed + 93),
          0.08,
          1.9,
        );
      }
    const ish = new Float32Array(W);
    for (let x = 0; x < W; x++) ish[x] = 0.4 * fbm(geo(0, lon(x)), 2, 3, st.seed + 97);
    let T2 = new Float32Array(N),
      q2 = new Float32Array(N),
      c2 = new Float32Array(N),
      h2 = new Float32Array(N);
    const wF = new Float32Array(N),
      prec = new Float32Array(N);
    for (let s = 0; s < steps; s++) {
      env.time = s * dt;
      for (const vt of vort) {
        const [ub] = bgWind(vt.la, vt.kind !== 'tc', vt.lo, env.time);
        const drift =
          vt.kind === 'tc'
            ? [-3 + ub * 0.3, 3.5]
            : vt.kind === 'cyc'
              ? [Math.max(ub * 0.7, 6), 2.4]
              : vt.kind === 'anti'
                ? [ub * 0.4, 0]
                : [ub * 0.8, 0];
        vt.lo += (drift[0] * dt) / (R * Math.max(0.15, Math.cos(vt.la)));
        vt.la = clamp(vt.la + ((Math.sign(vt.la) || 1) * drift[1] * dt) / R, -1.45, 1.45);
        vt.life += dt / (vt.dur * 86400 * 1.4);
      }
      if (s % 2 === 0) buildVel();
      for (let y = 0; y < H; y++) {
        const la = lat[y],
          cl = cosL[y];
        for (let x = 0; x < W; x++) {
          const i = y * W + x,
            lo = lon(x);
          const u = vs(uL, la, lo),
            v = vs(vL, la, lo),
            uu = vs(uU, la, lo),
            vv = vs(vU, la, lo);
          const ld = lo - (u * dt) / (R * cl),
            pd = clamp(la - (v * dt) / R, -PI / 2 + 1e-3, PI / 2 - 1e-3),
            lu = lo - (uu * dt) / (R * cl),
            pu = clamp(la - (vv * dt) / R, -PI / 2 + 1e-3, PI / 2 - 1e-3);
          let t = fs(T, pd, ld),
            hq = fs(q, pd, ld),
            cc = fs(c, pd, ld),
            hh = fs(qh, pu, lu);
          // vertical motion: Ekman pumping + Hadley branch + orographic lift + warm advection (frontal ascent)
          const ph = la - itcz - ish[x],
            a = Math.abs(la - itcz),
            xs = (x + Math.round((s * dt * Ut) / (R * cl) / (PI2 / W)) + W * 64) % W,
            im = imod[y * W + xs],
            hadley = slow
              ? Math.cos(la) * 0.4 - 0.15
              : Math.exp(-Math.pow(ph / 0.13, 2)) * 1.15 * im -
                Math.exp(-Math.pow((a - cellW) / 0.18, 2)) * 0.7;
          const xe = y * W + ((x + 2) % W),
            xw = y * W + ((x - 2 + W) % W),
            yn = Math.min(H - 1, y + 2) * W + x,
            ys = Math.max(0, y - 2) * W + x,
            dTdx = (T[xe] - T[xw]) / (((4 * PI2) / W) * R * cl),
            dTdy = (T[yn] - T[ys]) / (((4 * PI) / H) * R),
            warmAdv = (-(u * dTdx + v * dTdy) * 86400) / 6;
          const oro = (u * hgx[i] + v * hgy[i]) * (1 - oc[i]) * 250;
          const baro = sm(0.3, 0.6, Math.abs(la)),
            w = vs(wV, la, lo) * 0.9 + hadley + clamp(warmAdv, -1, 1.5) * 0.8 * baro + clamp(oro, -1.2, 1.5);
          wF[i] = w;
          // radiative relaxation, surface fluxes, subsidence drying, condensation and rain-out
          const te = s % 3 === 0 ? (teqF[i] = teqAt(y, x, env.time)) : teqF[i];
          t += ((te - (1 - oc[i]) * hz[i] * 0.0055 - t) * dt) / (4 * 86400) - (w * 0.25 * dt) / 86400;
          const sat = qs(t);
          if (oc[i] > 0.5) hq += (Math.max(0, 0.82 * sat - hq) * dt) / (1.3 * 86400);
          else hq += ((sat * (0.2 + 0.55 * land[i]) - hq) * dt) / (3.5 * 86400);
          if (w < 0) hq *= 1 + (w * 0.35 * dt) / 86400;
          const lift = Math.max(0, w),
            satEff = sat * (1 - 0.22 * clamp(lift, 0, 2)),
            ex = hq - satEff;
          let cond = 0;
          if (ex > 0) {
            cond = ex * Math.min(1, dt / (2.5 * 3600));
            hq -= cond * 0.7;
          }
          cc =
            cc * Math.exp(-dt / (Math.max(0.2, 1 - 0.5 * Math.min(1, -Math.min(0, w))) * 14 * 3600)) +
            (cond / Math.max(0.02, sat)) * 1.2;
          prec[i] = cond;
          hh =
            hh * Math.exp(-dt / (2.6 * 86400)) +
            (((Math.max(0, lift - 0.15) * cond) / Math.max(0.02, sat)) * 2.2 +
              Math.max(0, lift - 0.3) * 0.012) *
              (t > 268 ? 1 : 0.6);
          T2[i] = t;
          q2[i] = Math.max(0, hq);
          c2[i] = Math.min(6, cc);
          h2[i] = Math.min(4, hh);
        }
      }
      [T, T2] = [T2, T];
      [q, q2] = [q2, q];
      [c, c2] = [c2, c];
      [qh, h2] = [h2, qh];
      // polar filter: zonal smoothing where meridians converge (grid spacing << effective resolution), as in lat-lon GCMs
      for (let y = 0; y < H; y++) {
        const cl = cosL[y];
        if (cl > 0.3) continue;
        const passes = Math.min(8, Math.ceil(0.3 / cl));
        for (const f of [T, q, c, qh])
          for (let it = 0; it < passes; it++) {
            const r0 = y * W;
            let prev = f[r0 + W - 1],
              first = f[r0];
            for (let x = 0; x < W; x++) {
              const cur = f[r0 + x],
                nx = x === W - 1 ? first : f[r0 + x + 1];
              f[r0 + x] = (prev + 2 * cur + nx) / 4;
              prev = cur;
            }
          }
      }
    }
    const out = {
      W,
      H,
      T,
      q,
      c,
      qh,
      teq: teqF,
      jetWaves: kJ,
      w: wF,
      oc,
      hz,
      prec,
      rh: new Float32Array(N),
      uL,
      vL,
      VW,
      VH,
      vort: vort
        .filter((v) => v.kind !== 'eddy')
        .map((v) => ({ kind: v.kind, la: +v.la.toFixed(3), lo: +v.lo.toFixed(3) })),
    };
    for (let i = 0; i < N; i++) out.rh[i] = clamp(q[i] / Math.max(1e-4, qs(T[i])), 0, 1.3);
    out.windAt = (la, lo) => [vs(uL, la, lo), vs(vL, la, lo)];
    return out;
  }
  // ===================================================================================================================
  // WetterSim 5 — global dynamical core. Hydrostatic primitive equations on the sphere in sigma coordinates (p = sigma*ps),
  // Arakawa C-grid in longitude/latitude, Simmons-Burridge vertical discretisation, leapfrog time stepping with a
  // semi-implicit treatment of all gravity waves (vertical-mode Helmholtz problems solved exactly with FFT in longitude and
  // a tridiagonal solve in latitude), Fourier polar filter, 4th-order hyperdiffusion, Robert-Asselin-Williams filter.
  // Prognostic: u, v (C-grid faces), T (cell centres) on Kd layers, ln ps. Physics (moist column model) enters as
  // heating and momentum tendencies. Cyclones, fronts, jets, Hadley cells and their planet dependence emerge from these
  // equations; nothing about the circulation is prescribed.
  // ===================================================================================================================
  function wxFFT(n) {
    const lv = Math.round(Math.log2(n)),
      rev = new Uint32Array(n),
      cs = new Float64Array(n / 2),
      sn = new Float64Array(n / 2);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < lv; b++) r |= ((i >> b) & 1) << (lv - 1 - b);
      rev[i] = r;
    }
    for (let i = 0; i < n / 2; i++) {
      cs[i] = Math.cos((2 * Math.PI * i) / n);
      sn[i] = Math.sin((2 * Math.PI * i) / n);
    }
    // in-place complex FFT; inv=true -> unnormalised inverse
    return function (re, im, inv) {
      for (let i = 0; i < n; i++) {
        const r = rev[i];
        if (r > i) {
          let t = re[i];
          re[i] = re[r];
          re[r] = t;
          t = im[i];
          im[i] = im[r];
          im[r] = t;
        }
      }
      const sg = inv ? 1 : -1;
      for (let size = 2; size <= n; size <<= 1) {
        const h = size >> 1,
          st = n / size;
        for (let s = 0; s < n; s += size) {
          for (let k = 0; k < h; k++) {
            const c = cs[k * st],
              d = sg * sn[k * st],
              a = s + k,
              b = a + h,
              tr = re[b] * c - im[b] * d,
              ti = re[b] * d + im[b] * c;
            re[b] = re[a] - tr;
            im[b] = im[a] - ti;
            re[a] += tr;
            im[a] += ti;
          }
        }
      }
    };
  }
  // real eigen-decomposition of a small non-symmetric matrix with real, distinct eigenvalues (gravity-wave modes)
  function wxEig(B, n) {
    let A = B.map((r) => r.slice());
    for (let it = 0; it < 3000; it++) {
      const Q = [],
        R = [...Array(n)].map(() => new Float64Array(n));
      for (let c = 0; c < n; c++) {
        const v = Float64Array.from(A.map((r) => r[c]));
        for (let q = 0; q < Q.length; q++) {
          let d = 0;
          for (let k = 0; k < n; k++) d += Q[q][k] * A[k][c];
          R[q][c] = d;
          for (let k = 0; k < n; k++) v[k] -= d * Q[q][k];
        }
        let nr = 0;
        for (let k = 0; k < n; k++) nr += v[k] * v[k];
        nr = Math.sqrt(nr) || 1e-300;
        R[c][c] = nr;
        Q.push(v.map((x) => x / nr));
      }
      const A2 = [...Array(n)].map(() => new Float64Array(n));
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          let s = 0;
          for (let k = 0; k < n; k++) s += R[i][k] * Q[j][k];
          A2[i][j] = s;
        }
      A = A2.map((r) => Array.from(r));
      let off = 0;
      for (let i = 1; i < n; i++) for (let j = 0; j < i; j++) off = Math.max(off, Math.abs(A[i][j]));
      if (off < 1e-11 * Math.abs(A[0][0])) break;
    }
    const lam = A.map((r, i) => r[i]),
      solve = (M, b) => {
        const m = M.map((r, i) => [...r, b[i]]);
        for (let c = 0; c < n; c++) {
          let p = c;
          for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
          [m[c], m[p]] = [m[p], m[c]];
          const pv = m[c][c] || 1e-300;
          for (let r = 0; r < n; r++) {
            if (r === c) continue;
            const f = m[r][c] / pv;
            if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
          }
        }
        return m.map((r, i) => r[n] / (r[i] || 1e-300));
      };
    const V = [];
    for (const L of lam) {
      const M = B.map((r, i) => r.map((x, j) => x - (i === j ? L * (1 + 1e-9) + 1e-12 * Math.abs(L) : 0)));
      let x = new Array(n).fill(0).map((_, i) => 1 + 0.37 * i);
      for (let k = 0; k < 4; k++) {
        x = solve(M, x);
        const s = Math.hypot(...x) || 1;
        x = x.map((v) => v / s);
      }
      V.push(x);
    }
    const Vm = [...Array(n)].map((_, i) => V.map((v) => v[i])),
      Vi = [];
    for (let c = 0; c < n; c++) {
      const e = new Array(n).fill(0);
      e[c] = 1;
      Vi.push(solve(Vm, e));
    }
    const Vinv = [...Array(n)].map((_, i) => Vi.map((col) => col[i]));
    return { lam, V: Vm, Vinv };
  }
  function createDynCore(cfg) {
    const W = cfg.W,
      H = cfg.H,
      Kd = cfg.Kd,
      N = W * H,
      NK = N * Kd,
      a = cfg.R,
      g = cfg.g,
      Om = cfg.Om,
      Rd = cfg.Rd,
      cp = cfg.cp,
      kap = Rd / cp,
      PI = Math.PI;
    let dt = cfg.dt;
    const dl = (2 * PI) / W,
      dp = PI / H,
      fft = wxFFT(W),
      W2 = W >> 1;
    const lat = new Float64Array(H),
      cc = new Float64Array(H),
      cvn = new Float64Array(H),
      fc = new Float64Array(H),
      fv = new Float64Array(H),
      tnc = new Float64Array(H),
      tnv = new Float64Array(H);
    for (let j = 0; j < H; j++) {
      lat[j] = -PI / 2 + (j + 0.5) * dp;
      cc[j] = Math.cos(lat[j]);
      const lv = lat[j] + dp / 2;
      cvn[j] = j < H - 1 ? Math.cos(lv) : 0;
      fc[j] = 2 * Om * Math.sin(lat[j]);
      fv[j] = 2 * Om * Math.sin(lv);
      tnc[j] = Math.tan(lat[j]);
      tnv[j] = j < H - 1 ? Math.tan(lv) : 0;
    }
    // ---- vertical structure: sigma at interfaces (sh[0]=1 surface ... sh[Kd]=0 top), Simmons-Burridge alpha, layer sigma
    const sh = Float64Array.from(cfg.sigH),
      ds = new Float64Array(Kd),
      alp = new Float64Array(Kd),
      lnr = new Float64Array(Kd),
      sm = new Float64Array(Kd);
    for (let m = 0; m < Kd; m++) {
      ds[m] = sh[m] - sh[m + 1];
      if (sh[m + 1] > 0) {
        lnr[m] = Math.log(sh[m] / sh[m + 1]);
        alp[m] = 1 - (sh[m + 1] / ds[m]) * lnr[m];
      } else {
        lnr[m] = 0;
        alp[m] = Math.log(2);
      }
      sm[m] = sh[m] * Math.exp(-alp[m]);
    }
    const sTop = sh[Kd],
      iTop = 1 / (1 - sTop),
      zs = Float64Array.from(cfg.zs),
      Phs = new Float64Array(N);
    for (let i = 0; i < N; i++) Phs[i] = g * zs[i];
    // ---- state (two leapfrog levels) and work arrays
    let u0 = new Float64Array(NK),
      u1 = new Float64Array(NK),
      v0 = new Float64Array(NK),
      v1 = new Float64Array(NK),
      T0 = new Float64Array(NK),
      T1 = new Float64Array(NK),
      P0 = new Float64Array(N),
      P1 = new Float64Array(N);
    const Eu = new Float64Array(NK),
      Ev = new Float64Array(NK),
      ET = new Float64Array(NK),
      EP = new Float64Array(N),
      Phi = new Float64Array(NK),
      Gm = new Float64Array(NK),
      Dv = new Float64Array(NK),
      sd = new Float64Array(N * (Kd + 1)),
      dPt = new Float64Array(N),
      ps = new Float64Array(N),
      Hl = new Float64Array(NK),
      Dh = new Float64Array(NK),
      Dbar = new Float64Array(NK),
      tmp = new Float64Array(NK),
      fre = new Float64Array(W),
      fim = new Float64Array(W),
      fre2 = new Float64Array(W),
      fim2 = new Float64Array(W);
    // ---- semi-implicit reference state and linear operators
    const Tr = cfg.Tr,
      Gmat = [...Array(Kd)].map(() => new Array(Kd).fill(0)),
      tau = [...Array(Kd)].map(() => new Array(Kd).fill(0));
    for (let m = 0; m < Kd; m++)
      for (let l = 0; l < Kd; l++) Gmat[m][l] = Rd * (l < m ? lnr[l] : l === m ? alp[m] : 0);
    // linear thermodynamic operator: dT_m/dt = kappa*Tr*(omega/p)_m  ->  tau = -kappa*Tr*d(omega/p)/dD
    // Simmons-Burridge: (omega/p)_m = v.grad(ln ps) - [lnr_m * sum_{l>m} G_l ds_l + alpha_m G_m ds_m]/ds_m
    for (let m = 0; m < Kd; m++)
      for (let l = 0; l < Kd; l++)
        tau[m][l] = l > m ? (kap * Tr * lnr[m] * ds[l]) / ds[m] : l === m ? kap * Tr * alp[m] : 0;
    const Bm = [...Array(Kd)].map((_, m) =>
      [...Array(Kd)].map((_, l) => {
        let s = 0;
        for (let q = 0; q < Kd; q++) s += Gmat[m][q] * tau[q][l];
        return s + Rd * Tr * ds[l] * iTop;
      }),
    );
    const E = wxEig(Bm, Kd),
      cMode = E.lam.map((x) => Math.sqrt(Math.max(0, x))),
      Vf = new Float64Array(Kd * Kd),
      Vif = new Float64Array(Kd * Kd),
      tauf = new Float64Array(Kd * Kd);
    for (let m = 0; m < Kd; m++)
      for (let q = 0; q < Kd; q++) {
        Vf[m * Kd + q] = E.V[m][q];
        Vif[m * Kd + q] = E.Vinv[m][q];
        tauf[m * Kd + q] = tau[m][q];
      }
    // tridiagonal coefficients of the Helmholtz operator (1 - alpha*Laplacian) per vertical mode and zonal wavenumber
    const ay = 1 / (a * a * dp * dp),
      axk = new Float64Array(W2 + 1);
    for (let k = 0; k <= W2; k++) {
      const s = Math.sin((PI * k) / W);
      axk[k] = (4 * s * s) / (a * a * dl * dl);
    }
    const LU = [];
    function buildLU() {
      LU.length = 0;
      for (let q = 0; q < Kd; q++) {
        const al = dt * dt * Math.max(0, E.lam[q]),
          arr = [];
        for (let k = 0; k <= W2; k++) {
          const cpr = new Float64Array(H),
            den = new Float64Array(H),
            Aj = new Float64Array(H);
          for (let j = 0; j < H; j++) {
            const cs = (cvn[j] * ay) / cc[j],
              cn = ((j > 0 ? cvn[j - 1] : 0) * ay) / cc[j],
              A = -al * cn,
              B = 1 + al * (cs + cn) + (al * axk[k]) / (cc[j] * cc[j]),
              Cc = -al * cs;
            Aj[j] = A;
            const d = B - (j > 0 ? A * cpr[j - 1] : 0);
            den[j] = d;
            cpr[j] = Cc / d;
          }
          arr.push({ cpr, den, Aj });
        }
        LU.push(arr);
      }
    }
    buildLU();
    function helm(q, field, off) {
      const L = LU[q],
        re = new Float64Array(H * (W2 + 1)),
        im = new Float64Array(H * (W2 + 1));
      for (let j = 0; j < H; j += 2) {
        const o1 = off + j * W,
          o2 = off + (j + 1) * W;
        for (let i = 0; i < W; i++) {
          fre[i] = field[o1 + i];
          fim[i] = field[o2 + i];
        }
        fft(fre, fim, false);
        for (let k = 0; k <= W2; k++) {
          const k2 = (W - k) % W,
            ar = fre[k],
            ai = fim[k],
            br = fre[k2],
            bi = fim[k2];
          re[j * (W2 + 1) + k] = (ar + br) * 0.5;
          im[j * (W2 + 1) + k] = (ai - bi) * 0.5;
          re[(j + 1) * (W2 + 1) + k] = (ai + bi) * 0.5;
          im[(j + 1) * (W2 + 1) + k] = (br - ar) * 0.5;
        }
      }
      for (let k = 0; k <= W2; k++) {
        const { cpr, den, Aj } = L[k];
        let pr = 0,
          pi = 0;
        const yr = new Float64Array(H),
          yi = new Float64Array(H);
        for (let j = 0; j < H; j++) {
          const o = j * (W2 + 1) + k;
          pr = (re[o] - Aj[j] * pr) / den[j];
          pi = (im[o] - Aj[j] * pi) / den[j];
          yr[j] = pr;
          yi[j] = pi;
        }
        for (let j = H - 2; j >= 0; j--) {
          yr[j] -= cpr[j] * yr[j + 1];
          yi[j] -= cpr[j] * yi[j + 1];
        }
        for (let j = 0; j < H; j++) {
          const o = j * (W2 + 1) + k;
          re[o] = yr[j];
          im[o] = yi[j];
        }
      }
      for (let j = 0; j < H; j += 2) {
        for (let k = 0; k < W; k++) {
          const kk = k <= W2 ? k : W - k,
            s = k <= W2 ? 1 : -1,
            o1 = j * (W2 + 1) + kk,
            o2 = (j + 1) * (W2 + 1) + kk;
          const ar = re[o1],
            ai = im[o1] * s,
            br = re[o2],
            bi = im[o2] * s;
          fre[k] = ar - bi;
          fim[k] = ai + br;
        }
        fft(fre, fim, true);
        const o1 = off + j * W,
          o2 = off + (j + 1) * W;
        for (let i = 0; i < W; i++) {
          field[o1 + i] = fre[i] / W;
          field[o2 + i] = fim[i] / W;
        }
      }
    }
    // ---- polar filter (Fourier): damps zonal wavenumbers whose grid length is below that at latitude phiC
    const cC = Math.cos(cfg.polarLat || (60 * PI) / 180),
      pfC = new Float64Array(H),
      pfV = new Float64Array(H),
      pfRows = [],
      pfRowsV = [];
    for (let j = 0; j < H; j++) {
      pfC[j] = cc[j] / cC;
      pfV[j] = cvn[j] / cC;
      if (pfC[j] < 1) pfRows.push(j);
      if (j < H - 1 && pfV[j] < 1) pfRowsV.push(j);
    }
    const mkTab = (fac) => {
        const t = new Float64Array(H * W);
        for (let j = 0; j < H; j++)
          for (let k = 0; k < W; k++) {
            const kk = k <= W2 ? k : W - k,
              s = Math.abs(Math.sin((PI * kk) / W));
            t[j * W + k] = k === 0 ? 1 : Math.min(1, fac[j] / s);
          }
        return t;
      },
      tabC = mkTab(pfC),
      tabV = mkTab(pfV);
    function pfilt(arr, off, rows, fac) {
      const tab = fac === pfC ? tabC : tabV;
      for (let r = 0; r < rows.length; r += 2) {
        const j1 = rows[r],
          j2 = r + 1 < rows.length ? rows[r + 1] : -1,
          o1 = off + j1 * W,
          o2 = j2 >= 0 ? off + j2 * W : 0;
        for (let i = 0; i < W; i++) {
          fre[i] = arr[o1 + i];
          fim[i] = j2 >= 0 ? arr[o2 + i] : 0;
        }
        fft(fre, fim, false);
        const t1 = j1 * W,
          t2 = j2 * W;
        for (let k = 1; k < W; k++) {
          const a1 = tab[t1 + k],
            a2 = j2 >= 0 ? tab[t2 + k] : 1;
          // the two packed real rows: X=A+iB; filtering A by a1 and B by a2 needs the separated spectra
          const k2 = (W - k) % W,
            ar = fre[k],
            ai = fim[k],
            br = fre[k2],
            bi = fim[k2],
            Ar = (ar + br) * 0.5,
            Ai = (ai - bi) * 0.5,
            Br = (ai + bi) * 0.5,
            Bi = (br - ar) * 0.5;
          fre2[k] = Ar * a1 - Bi * a2;
          fim2[k] = Ai * a1 + Br * a2;
        }
        fre2[0] = fre[0];
        fim2[0] = fim[0];
        for (let k = 0; k < W; k++) {
          fre[k] = fre2[k];
          fim[k] = fim2[k];
        }
        fft(fre, fim, true);
        for (let i = 0; i < W; i++) {
          arr[o1 + i] = fre[i] / W;
          if (j2 >= 0) arr[o2 + i] = fim[i] / W;
        }
      }
    }
    // ---- explicit tendencies at time level n (state u1,v1,T1,P1); writes Eu.. as tendencies (F - L)
    const ix = new Float64Array(H),
      ixv = new Float64Array(H),
      iy = 1 / (a * dp);
    for (let j = 0; j < H; j++) {
      ix[j] = 1 / (a * cc[j] * dl);
      ixv[j] = j < H - 1 ? 1 / (a * cvn[j] * dl) : 0;
    }
    const sdU = new Float64Array(Kd + 1),
      sdV = new Float64Array(Kd + 1);
    const iE = new Int32Array(W),
      iW = new Int32Array(W),
      iA = new Int32Array(W);
    for (let i = 0; i < W; i++) {
      iE[i] = (i + 1) % W;
      iW[i] = (i - 1 + W) % W;
      iA[i] = (i + W2) % W;
    }
    const sdv = new Float64Array(N * (Kd + 1)),
      ompA = new Float64Array(NK),
      zeta = new Float64Array(NK),
      Ke = new Float64Array(NK),
      vgP = new Float64Array(NK),
      fz = new Float64Array(H);
    for (let j = 0; j < H; j++) fz[j] = fv[j];
    const capN = 2 * PI * a * a * (1 - Math.sin(lat[H - 1])),
      capS = 2 * PI * a * a * (1 - Math.sin(-lat[0]));
    function tendencies() {
      const u = u1,
        v = v1,
        T = T1,
        P = P1;
      for (let i = 0; i < N; i++) ps[i] = Math.exp(P[i]);
      // mass-flux divergence per unit ps (G), plain divergence (D), v.grad(ln ps), kinetic energy, relative vorticity at corners
      for (let m = 0; m < Kd; m++) {
        const o = m * N;
        for (let j = 0; j < H; j++) {
          const r = j * W,
            ic = 1 / (a * cc[j]),
            jn = j < H - 1,
            js = j > 0,
            cs = js ? cvn[j - 1] : 0;
          for (let i = 0; i < W; i++) {
            const c = r + i,
              w = r + iW[i],
              e = r + iE[i],
              uE = u[o + c],
              uW = u[o + w],
              vN = jn ? v[o + c] : 0,
              vS = js ? v[o + c - W] : 0,
              pE = 0.5 * (ps[c] + ps[e]),
              pW = 0.5 * (ps[c] + ps[w]),
              pN = jn ? 0.5 * (ps[c] + ps[c + W]) : 0,
              pS = js ? 0.5 * (ps[c] + ps[c - W]) : 0;
            Dv[o + c] = ic * ((uE - uW) / dl + (cvn[j] * vN - cs * vS) / dp);
            Gm[o + c] = (ic * ((pE * uE - pW * uW) / dl + (cvn[j] * pN * vN - cs * pS * vS) / dp)) / ps[c];
            vgP[o + c] =
              0.5 * (uE * (P[e] - P[c]) + uW * (P[c] - P[w])) * ix[j] +
              0.5 * ((jn ? vN * (P[c + W] - P[c]) : 0) + (js ? vS * (P[c] - P[c - W]) : 0)) * iy;
            Ke[o + c] = 0.25 * (uE * uE + uW * uW + vN * vN + vS * vS);
            if (jn)
              zeta[o + c] =
                ((v[o + e] - v[o + c]) / dl - (u[o + c + W] * cc[j + 1] - uE * cc[j]) / dp) / (a * cvn[j]);
          }
        }
        let gn = 0,
          gs = 0;
        for (let i = 0; i < W; i++) {
          gn += u[o + (H - 1) * W + i];
          gs += u[o + i];
        }
        zeta[o + (H - 1) * W] = (gn * a * cc[H - 1] * dl) / capN;
        zeta[o + (H - 1) * W + 1] = (-gs * a * cc[0] * dl) / capS;
      }
      for (let c = 0; c < N; c++) {
        let s = 0;
        for (let m = 0; m < Kd; m++) s += Gm[m * N + c] * ds[m];
        dPt[c] = -s * iTop;
        let acc = 0;
        sd[c] = 0;
        for (let m = 0; m < Kd - 1; m++) {
          acc += Gm[m * N + c] * ds[m];
          sd[(m + 1) * N + c] = (1 - sh[m + 1]) * dPt[c] + acc;
        }
        sd[Kd * N + c] = 0;
        let ph = Phs[c];
        for (let m = 0; m < Kd; m++) {
          const t = T[m * N + c];
          Phi[m * N + c] = ph + alp[m] * Rd * t;
          ph += lnr[m] * Rd * t;
        }
        let above = 0;
        for (let m = Kd - 1; m >= 0; m--) {
          const g = Gm[m * N + c] * ds[m];
          ompA[m * N + c] = vgP[m * N + c] - (lnr[m] * above + alp[m] * g) / ds[m];
          above += g;
        }
        for (let m = 1; m < Kd; m++) {
          const lim = (0.7 * Math.min(ds[m - 1], ds[m])) / dt,
            x = sd[m * N + c];
          sdv[m * N + c] = x > lim ? lim : x < -lim ? -lim : x;
        }
      }
      // T tendency: advection, S-B vertical advection, energy conversion kappa*T*omega/p (S-B consistent)
      for (let m = 0; m < Kd; m++) {
        const o = m * N,
          idm = 0.5 / ds[m];
        for (let j = 0; j < H; j++) {
          const r = j * W,
            jn = j < H - 1,
            js = j > 0;
          for (let i = 0; i < W; i++) {
            const c = r + i,
              w = r + iW[i],
              e = r + iE[i];
            const uc = 0.5 * (u[o + c] + u[o + w]),
              vc = 0.5 * ((jn ? v[o + c] : 0) + (js ? v[o + c - W] : 0)),
              t = T[o + c],
              tN = jn ? T[o + c + W] : T[o + r + iA[i]],
              tS = js ? T[o + c - W] : T[o + r + iA[i]];
            const dTx = (T[o + e] - T[o + w]) * 0.5 * ix[j],
              dTy = (tN - tS) * 0.5 * iy;
            const sb = sdv[m * N + c],
              st = sdv[(m + 1) * N + c];
            let va = 0;
            if (m > 0) va += sb * (T[o - N + c] - t);
            if (m < Kd - 1) va += st * (t - T[o + N + c]);
            ET[o + c] = -uc * dTx - vc * dTy - idm * va + kap * t * ompA[o + c];
          }
        }
      }
      // u tendency: (zeta+f) v - d(K+Phi)/dx - R T dlnps/dx - vertical advection
      for (let m = 0; m < Kd; m++) {
        const o = m * N,
          idm = 0.5 / ds[m];
        for (let j = 0; j < H; j++) {
          const r = j * W,
            jn = j < H - 1,
            js = j > 0;
          for (let i = 0; i < W; i++) {
            const c = r + i,
              e = r + iE[i],
              uu = u[o + c];
            const vu = 0.25 * ((jn ? v[o + c] + v[o + e] : 0) + (js ? v[o + c - W] + v[o + e - W] : 0));
            const qN = (jn ? zeta[o + c] : zeta[o + (H - 1) * W]) + (jn ? fv[j] : 2 * Om),
              qS = (js ? zeta[o + c - W] : zeta[o + (H - 1) * W + 1]) + (js ? fv[j - 1] : -2 * Om);
            const pgf =
              -(
                Ke[o + e] -
                Ke[o + c] +
                (Phi[o + e] - Phi[o + c]) +
                Rd * 0.5 * (T[o + c] + T[o + e]) * (P[e] - P[c])
              ) * ix[j];
            let va = 0;
            if (m > 0) va += 0.5 * (sdv[m * N + c] + sdv[m * N + e]) * (u[o - N + c] - uu);
            if (m < Kd - 1) va += 0.5 * (sdv[(m + 1) * N + c] + sdv[(m + 1) * N + e]) * (uu - u[o + N + c]);
            Eu[o + c] = 0.5 * (qN + qS) * vu + pgf - idm * va;
          }
        }
      }
      // v tendency: -(zeta+f) u - d(K+Phi)/dy - R T dlnps/dy - vertical advection (j=H-1 is the pole)
      for (let m = 0; m < Kd; m++) {
        const o = m * N,
          idm = 0.5 / ds[m];
        for (let j = 0; j < H - 1; j++) {
          const r = j * W;
          for (let i = 0; i < W; i++) {
            const c = r + i,
              n = c + W,
              vv = v[o + c];
            const uv = 0.25 * (u[o + c] + u[o + r + iW[i]] + u[o + n] + u[o + r + W + iW[i]]),
              q = 0.5 * (zeta[o + c] + zeta[o + r + iW[i]]) + fv[j];
            const pgf =
              -(
                Ke[o + n] -
                Ke[o + c] +
                (Phi[o + n] - Phi[o + c]) +
                Rd * 0.5 * (T[o + c] + T[o + n]) * (P[n] - P[c])
              ) * iy;
            let va = 0;
            if (m > 0) va += 0.5 * (sdv[m * N + c] + sdv[m * N + n]) * (v[o - N + c] - vv);
            if (m < Kd - 1) va += 0.5 * (sdv[(m + 1) * N + c] + sdv[(m + 1) * N + n]) * (vv - v[o + N + c]);
            Ev[o + c] = -q * uv + pgf - idm * va;
          }
        }
        for (let i = 0; i < W; i++) Ev[o + (H - 1) * W + i] = 0;
      }
      for (let c = 0; c < N; c++) EP[c] = dPt[c];
      // subtract the linear gravity-wave part L(X^n) (it is treated implicitly)
      linOps(u, v, T, P, true);
    }
    // linear operator; sub=true subtracts L(state) from E*, else returns nothing (helpers used by the solver)
    function hlin(T, P, out) {
      for (let c = 0; c < N; c++) {
        let ph = 0;
        for (let m = 0; m < Kd; m++) {
          const t = T[m * N + c];
          out[m * N + c] = ph + alp[m] * Rd * t + Rd * Tr * P[c];
          ph += lnr[m] * Rd * t;
        }
      }
    }
    function linOps(u, v, T, P, sub) {
      hlin(T, P, Hl);
      for (let m = 0; m < Kd; m++) {
        const o = m * N;
        for (let j = 0; j < H; j++) {
          const r = j * W;
          for (let i = 0; i < W; i++) {
            const c = r + i,
              e = r + ((i + 1) % W);
            Eu[o + c] += (Hl[o + e] - Hl[o + c]) * ix[j];
            if (j < H - 1) Ev[o + c] += (Hl[o + c + W] - Hl[o + c]) * iy;
          }
        }
      }
      for (let m = 0; m < Kd; m++) {
        const o = m * N;
        for (let j = 0; j < H; j++) {
          const r = j * W,
            ic = 1 / (a * cc[j]);
          for (let i = 0; i < W; i++) {
            const c = r + i,
              w = r + ((i - 1 + W) % W);
            Dv[o + c] =
              ic *
              ((u[o + c] - u[o + w]) / dl +
                (cvn[j] * (j < H - 1 ? v[o + c] : 0) - (j > 0 ? cvn[j - 1] * v[o + c - W] : 0)) / dp);
          }
        }
      }
      for (let c = 0; c < N; c++) {
        let s = 0;
        for (let l = 0; l < Kd; l++) s += ds[l] * Dv[l * N + c];
        EP[c] += s * iTop;
        for (let m = 0; m < Kd; m++) {
          let t = 0;
          for (let l = 0; l < Kd; l++) t += tauf[m * Kd + l] * Dv[l * N + c];
          ET[m * N + c] += t;
        }
      }
    }
    // ---- one leapfrog step
    const K4 = cfg.k4 || 1 / (16 * (cfg.k4h || 6) * 3600),
      asel = cfg.asel || 0.2,
      awil = 0.53;
    let first = true;
    const Q = new Float64Array(NK),
      Fu = new Float64Array(NK),
      Fv = new Float64Array(NK);
    function step() {
      const d2 = first ? dt : 2 * dt;
      tendencies();
      // explicit increment E = X(n-1) + dt*(F-L); polar filter on the increment
      for (let x = 0; x < NK; x++) {
        Eu[x] *= dt;
        Ev[x] *= dt;
        ET[x] *= dt;
      }
      for (let c = 0; c < N; c++) EP[c] *= dt;
      for (let m = 0; m < Kd; m++) {
        pfilt(Eu, m * N, pfRows, pfC);
        pfilt(Ev, m * N, pfRowsV, pfV);
        pfilt(ET, m * N, pfRows, pfC);
      }
      pfilt(EP, 0, pfRows, pfC);
      const X0u = first ? u1 : u0,
        X0v = first ? v1 : v0,
        X0T = first ? T1 : T0,
        X0P = first ? P1 : P0;
      for (let x = 0; x < NK; x++) {
        Eu[x] += X0u[x];
        Ev[x] += X0v[x];
        ET[x] += X0T[x];
      }
      for (let c = 0; c < N; c++) EP[c] += X0P[c];
      // implicit solve: (I - dt^2 B Lap) Dbar = div(Eu) - dt Lap(H(ET,EP))
      hlin(ET, EP, Hl);
      for (let m = 0; m < Kd; m++) {
        const o = m * N;
        for (let j = 0; j < H; j++) {
          const r = j * W,
            ic = 1 / (a * cc[j]);
          for (let i = 0; i < W; i++) {
            const c = r + i,
              w = r + ((i - 1 + W) % W),
              e = r + ((i + 1) % W);
            const dv =
              ic *
              ((Eu[o + c] - Eu[o + w]) / dl +
                (cvn[j] * (j < H - 1 ? Ev[o + c] : 0) - (j > 0 ? cvn[j - 1] * Ev[o + c - W] : 0)) / dp);
            const lapx = (Hl[o + e] - 2 * Hl[o + c] + Hl[o + w]) * ix[j] * ix[j],
              lapy =
                (((j < H - 1 ? cvn[j] * (Hl[o + c + W] - Hl[o + c]) : 0) -
                  (j > 0 ? cvn[j - 1] * (Hl[o + c] - Hl[o + c - W]) : 0)) *
                  iy *
                  iy) /
                cc[j];
            tmp[o + c] = dv - dt * (lapx + lapy);
          }
        }
      }
      // to vertical modes, Helmholtz per mode, back
      for (let c = 0; c < N; c++)
        for (let q = 0; q < Kd; q++) {
          let s = 0;
          for (let m = 0; m < Kd; m++) s += Vif[q * Kd + m] * tmp[m * N + c];
          Dh[q * N + c] = s;
        }
      for (let q = 0; q < Kd; q++) helm(q, Dh, q * N);
      for (let c = 0; c < N; c++)
        for (let m = 0; m < Kd; m++) {
          let s = 0;
          for (let q = 0; q < Kd; q++) s += Vf[m * Kd + q] * Dh[q * N + c];
          Dbar[m * N + c] = s;
        }
      // Tbar, lnps-bar, then velocities
      for (let c = 0; c < N; c++) {
        let s = 0;
        for (let l = 0; l < Kd; l++) s += ds[l] * Dbar[l * N + c];
        EP[c] -= dt * s * iTop;
        for (let m = 0; m < Kd; m++) {
          let t = 0;
          for (let l = 0; l < Kd; l++) t += tauf[m * Kd + l] * Dbar[l * N + c];
          ET[m * N + c] -= dt * t;
        }
      }
      hlin(ET, EP, Hl);
      for (let m = 0; m < Kd; m++) {
        const o = m * N;
        for (let j = 0; j < H; j++) {
          const r = j * W;
          for (let i = 0; i < W; i++) {
            const c = r + i,
              e = r + ((i + 1) % W);
            Eu[o + c] -= dt * (Hl[o + e] - Hl[o + c]) * ix[j];
            Ev[o + c] = j < H - 1 ? Ev[o + c] - dt * (Hl[o + c + W] - Hl[o + c]) * iy : 0;
          }
        }
      }
      // X(n+1) = 2 Xbar - X(n-1) (first step: forward, Xbar is the new state)

      if (first) {
        u0.set(u1);
        v0.set(v1);
        T0.set(T1);
        P0.set(P1);
        u1.set(Eu);
        v1.set(Ev);
        T1.set(ET);
        P1.set(EP);
        first = false;
        post(dt);
        return;
      }
      for (let x = 0; x < NK; x++) {
        Eu[x] = 2 * Eu[x] - u0[x];
        Ev[x] = 2 * Ev[x] - v0[x];
        ET[x] = 2 * ET[x] - T0[x];
      }
      for (let c = 0; c < N; c++) EP[c] = 2 * EP[c] - P0[c];
      // hyperdiffusion (forward from n-1): 4th differences in grid-index space (stronger near the poles, where it is needed)
      // Robert-Asselin-Williams filter
      for (let x = 0; x < NK; x++) {
        let dd = asel * 0.5 * (u0[x] - 2 * u1[x] + Eu[x]);
        u1[x] += awil * dd;
        Eu[x] -= (1 - awil) * dd;
        dd = asel * 0.5 * (v0[x] - 2 * v1[x] + Ev[x]);
        v1[x] += awil * dd;
        Ev[x] -= (1 - awil) * dd;
        dd = asel * 0.5 * (T0[x] - 2 * T1[x] + ET[x]);
        T1[x] += awil * dd;
        ET[x] -= (1 - awil) * dd;
      }
      for (let c = 0; c < N; c++) {
        const dd = asel * 0.5 * (P0[c] - 2 * P1[c] + EP[c]);
        P1[c] += awil * dd;
        EP[c] -= (1 - awil) * dd;
      }
      let t = u0;
      u0 = u1;
      u1 = t;
      u1.set(Eu);
      t = v0;
      v0 = v1;
      v1 = t;
      v1.set(Ev);
      t = T0;
      T0 = T1;
      T1 = t;
      T1.set(ET);
      t = P0;
      P0 = P1;
      P1 = t;
      P1.set(EP);
      // scale-selective dissipation as a time-split filter on both leapfrog levels (keeps the two-level structure consistent)
      if (K4 > 0) {
        for (const [X, isV] of [
          [u1, false],
          [u0, false],
          [v1, true],
          [v0, true],
          [T1, false],
          [T0, false],
        ]) {
          hyper(X, tmp, dt, isV);
          X.set(tmp);
        }
      }
      post(dt);
    }
    // hyperdiffusion: lap^2 with the meridional part in flux form weighted by the control-volume widths (self-adjoint in the
    // area-weighted norm that the dynamics conserves; an index-space operator is not, and destabilises the polar rows)
    const lap1 = new Float64Array(N),
      wrC = cc,
      wiC = cvn,
      wrV = new Float64Array(H),
      wiV = new Float64Array(H);
    for (let j = 0; j < H - 1; j++) {
      wrV[j] = cvn[j];
      wiV[j] = j < H - 2 ? cc[j + 1] : 0;
    }
    function hyper(src, dst, d2, isV) {
      dst.set(src);
      const k = K4 * d2,
        jm = isV ? H - 2 : H - 1,
        wr = isV ? wrV : wrC,
        wi = isV ? wiV : wiC;
      for (let m = 0; m < Kd; m++) {
        const o = m * N;
        for (let j = 0; j <= jm; j++) {
          const r = j * W,
            a1 = j < jm ? wi[j] / wr[j] : 0,
            a0 = j > 0 ? wi[j - 1] / wr[j] : 0;
          for (let i = 0; i < W; i++) {
            const c = r + i,
              x = src[o + c];
            lap1[c] =
              src[o + r + iE[i]] +
              src[o + r + iW[i]] -
              2 * x +
              (j < jm ? a1 * (src[o + c + W] - x) : 0) +
              (j > 0 ? a0 * (src[o + c - W] - x) : 0);
          }
        }
        for (let j = 0; j <= jm; j++) {
          const r = j * W,
            a1 = j < jm ? wi[j] / wr[j] : 0,
            a0 = j > 0 ? wi[j - 1] / wr[j] : 0;
          for (let i = 0; i < W; i++) {
            const c = r + i,
              x = lap1[c];
            dst[o + c] -=
              k *
              (lap1[r + iE[i]] +
                lap1[r + iW[i]] -
                2 * x +
                (j < jm ? a1 * (lap1[c + W] - x) : 0) +
                (j > 0 ? a0 * (lap1[c - W] - x) : 0));
          }
        }
      }
    }
    // after each step: physics tendencies (time-split, applied to both levels), boundary-layer friction, sponge, mass fixer
    let mass0 = 0;
    const area = new Float64Array(H);
    for (let j = 0; j < H; j++) area[j] = cc[j] / W;
    let areaS = 0;
    for (let j = 0; j < H; j++) areaS += area[j] * W;
    const gmass = () => {
      let s = 0;
      for (let j = 0; j < H; j++) {
        let r = 0;
        for (let i = 0; i < W; i++) r += Math.exp(P1[j * W + i]);
        s += r * area[j];
      }
      return s / areaS;
    };
    let nPost = 0;
    function post(dts) {
      if (cfg.post) cfg.post(api, dts);
      if (!mass0) mass0 = gmass();
      if (nPost++ % 6 === 0) {
        const f = Math.log(mass0 / gmass());
        for (let c = 0; c < N; c++) {
          P1[c] += f;
          P0[c] += f;
        }
      }
    }
    // add increments (K, m/s at cell centres; converted to the faces) to both leapfrog levels
    function addT(dT) {
      for (let x = 0; x < NK; x++) {
        T1[x] += dT[x];
        T0[x] += dT[x];
      }
    }
    function addUVc(du, dv) {
      for (let m = 0; m < Kd; m++) {
        const o = m * N;
        for (let j = 0; j < H; j++) {
          const r = j * W;
          for (let i = 0; i < W; i++) {
            const c = r + i,
              e = r + ((i + 1) % W),
              x = 0.5 * (du[o + c] + du[o + e]);
            u1[o + c] += x;
            u0[o + c] += x;
            if (j < H - 1) {
              const y = 0.5 * (dv[o + c] + dv[o + c + W]);
              v1[o + c] += y;
              v0[o + c] += y;
            }
          }
        }
      }
    }
    // centre-interpolated wind and diagnostics for the physics grid
    function centreWinds(uc, vc) {
      const u = u1,
        v = v1;
      for (let m = 0; m < Kd; m++) {
        const o = m * N;
        for (let j = 0; j < H; j++) {
          const r = j * W;
          for (let i = 0; i < W; i++) {
            const c = r + i;
            uc[o + c] = 0.5 * (u[o + c] + u[o + r + ((i - 1 + W) % W)]);
            vc[o + c] = 0.5 * ((j < H - 1 ? v[o + c] : 0) + (j > 0 ? v[o + c - W] : 0));
          }
        }
      }
    }
    // sigma-dot at interfaces and omega/p for the current state
    function vertical(sdo, omp) {
      tendencies();
      for (let x = 0; x < N * (Kd + 1); x++) sdo[x] = sd[x];
      if (omp) {
        const P = P1,
          u = u1,
          v = v1;
        for (let m = 0; m < Kd; m++) {
          const o = m * N;
          for (let j = 0; j < H; j++) {
            const r = j * W;
            for (let i = 0; i < W; i++) {
              const c = r + i,
                e = r + ((i + 1) % W),
                w = r + ((i - 1 + W) % W);
              const gpx = 0.5 * (u[o + c] * (P[e] - P[c]) + u[o + w] * (P[c] - P[w])) * ix[j],
                gpy =
                  0.5 *
                  ((j < H - 1 ? v[o + c] * (P[c + W] - P[c]) : 0) +
                    (j > 0 ? v[o + c - W] * (P[c] - P[c - W]) : 0)) *
                  iy;
              omp[o + c] = ompA[o + c];
            }
          }
        }
      }
    }
    const api = {
      W,
      H,
      Kd,
      N,
      lat,
      cc,
      sh,
      sm,
      ds,
      alp,
      lnr,
      Tr,
      modes: cMode,
      get dt() {
        return dt;
      },
      step,
      addT,
      addUVc,
      centreWinds,
      vertical,
      get u() {
        return u1;
      },
      get v() {
        return v1;
      },
      get T() {
        return T1;
      },
      get P() {
        return P1;
      },
      get uPrev() {
        return u0;
      },
      get vPrev() {
        return v0;
      },
      get TPrev() {
        return T0;
      },
      get PPrev() {
        return P0;
      },
      Phs,
      init(T, P, u, v) {
        T1.set(T);
        T0.set(T);
        P1.set(P);
        P0.set(P);
        u1.set(u || new Float64Array(NK));
        u0.set(u1);
        v1.set(v || new Float64Array(NK));
        v0.set(v1);
        first = true;
        mass0 = 0;
      },
      reset() {
        first = true;
      },
      setDt(d) {
        const r = d / dt;
        dt = d;
        buildLU();
        if (!first) {
          for (let x = 0; x < NK; x++) {
            u0[x] = u1[x] - r * (u1[x] - u0[x]);
            v0[x] = v1[x] - r * (v1[x] - v0[x]);
            T0[x] = T1[x] - r * (T1[x] - T0[x]);
          }
          for (let c = 0; c < N; c++) P0[c] = P1[c] - r * (P1[c] - P0[c]);
        }
      },
      get dtNow() {
        return dt;
      },
      // largest advective Courant number (zonal speeds measured against the filtered grid length at high latitudes)
      courant() {
        let c = 0;
        for (let m = 0; m < Kd; m++)
          for (let j = 0; j < H; j++) {
            const lim = Math.max(cc[j], cC) * a * dl,
              ly = a * dp;
            for (let i = 0; i < W; i++) {
              const x = m * N + j * W + i;
              c = Math.max(c, (Math.abs(u1[x]) * dt) / lim, (Math.abs(v1[x]) * dt) / ly);
            }
          }
        return c;
      },
    };
    return api;
  }
  // ===================================================================================================================
  // WetterSim 5 — coupled global weather model. The dynamical core (wx_dyn) integrates the primitive equations on Kd
  // sigma layers; the moist column physics runs on K=24 terrain-following sigma levels (3 per dynamics layer) in latitude
  // bands (worker threads in the viewer, in-process in tests). Large-scale temperature lives in the dynamics; the fine
  // vertical structure (inversions, tropopause, boundary layer) is carried on the physics grid as a deviation from the
  // layer means. Moisture, condensate and clouds exist only on the physics grid and are advected by the dynamics' wind.
  // Surface boundary conditions (height, roughness, land/sea/ice, albedo, soil moisture, aerosol sources) come from the
  // planet's regions and biomes.
  // ===================================================================================================================
  function species(st) {
    const cc = (Lm, T0, P0) => (T) => P0 * Math.exp(-(Lm / 8.314) * (1 / Math.max(5, T) - 1 / T0));
    if (st.kind === 'methane') {
      const pl = cc(8190, 111.7, 101325),
        pi = cc(9700, 90.7, 11700);
      return {
        id: 'CH4',
        Mc: 0.016,
        Lv: 5.1e5,
        Ls: 6.06e5,
        ps: (T, fi) => mix(pl(T), pi(T), fi),
        fi: (T) => sm(92, 88, T),
        rhSurf: 0.55,
        sea: 0.6,
        land: 0.35,
        lwcMax: 2,
        iwcMax: 0.6,
        kL: 1500 / (0.42e6 * 50e-6),
        kI: 1500 / (0.5e6 * 60e-6),
        rc: [0.85, 0.7],
        auto: [0.8e-3, 0.15e-3],
      };
    }
    if (st.kind === 'acid')
      return {
        id: 'H2SO4',
        Mc: 0.098,
        Lv: 6e5,
        Ls: 6e5,
        acid: true,
        qDeep: 4e-6,
        Tc: 360,
        ps: null,
        fi: () => 0,
        lwcMax: 0.05,
        iwcMax: 0.01,
        kL: 1500 / (1.83e6 * 2e-6),
        kI: 1500 / (1.83e6 * 2e-6),
        rc: [0.95, 0.9],
        auto: [1, 1],
      };
    if (st.kind === 'co2') {
      const pc = cc(25200, 194.7, 101325);
      return {
        id: 'CO2',
        Mc: 0.044,
        Lv: 5.7e5,
        Ls: 5.7e5,
        major: clamp(+(st.comp.CO2 || 0.95)),
        ps: (T) => pc(T),
        fi: () => 1,
        lwcMax: 0.02,
        iwcMax: 0.2,
        kL: 19,
        kI: 1500 / (1.56e6 * 50e-6),
        rc: [0.98, 0.95],
        auto: [1, 0.5e-3],
      };
    }
    const pl = (T) => 610.94 * Math.exp((17.625 * (T - 273.15)) / (Math.max(160, T) - 30.11)),
      pi = (T) => 611.21 * Math.exp((22.587 * (T - 273.16)) / (Math.max(150, T) - 0.7));
    return {
      id: 'H2O',
      Mc: 0.018,
      Lv: 2.5e6,
      Ls: 2.834e6,
      ps: (T, fi) => mix(pl(T), pi(T), fi),
      fi: (T) => sm(271, 240, T),
      rhSurf: 1,
      sea: 1,
      land: 0.55,
      lwcMax: 2,
      iwcMax: 0.6,
      kL: 150,
      kI: 1500 / (0.917e6 * 30e-6),
      rc: [0.7, 0.56],
      auto: [1e-3, 0.12e-3],
    };
  }
  // tunable physics (Weather Inspector); 1 = physical default
  const WX_PARAMS = {
    evap: 1,
    rhCrit: 1,
    conv: 1,
    precip: 1,
    ccn: 1,
    friction: 1,
    radiation: 1,
    sstOffset: 0,
  };
  // ---- static, deterministic setup shared by the master and the physics workers
  function wxStatic(st, p, env) {
    const W = env.W,
      H = env.H,
      K = env.K || 24,
      Kd = env.Kd || 8,
      per = K / Kd,
      N = W * H,
      R = st.R,
      g = st.g,
      SP = species(st),
      PI2 = 2 * PI;
    const Md = Math.max(0.002, st.M),
      Rd = 8.314 / Md,
      cp = st.cp,
      kap = Rd / cp,
      eps = SP.Mc / Md,
      Hs = st.H * 1000,
      DAT = env.datum || 0;
    const zTrop = st.zTrop * 1000,
      acidTop = st.kind === 'acid' ? st.high.top * 1000 : 0,
      Ztop0 = Math.max(
        env.ztop ? env.ztop * 1000 : st.kind === 'acid' ? Math.max(acidTop * 1.1, zTrop * 1.1) : zTrop * 1.32,
        2.4 * Hs,
      ),
      Ztop = Math.min(Ztop0, (st.kind === 'none' ? 3.2 : st.kind === 'acid' ? 4.2 : 4) * Hs),
      GAM = 1.6;
    const zk = new Float64Array(K),
      dzk = new Float64Array(K),
      zI = new Float64Array(K + 1);
    for (let k = 0; k < K; k++) zk[k] = Math.pow((k + 0.5) / K, GAM) * Ztop;
    for (let k = 0; k <= K; k++) zI[k] = Math.pow(k / K, GAM) * Ztop;
    for (let k = 0; k < K; k++) dzk[k] = zI[k + 1] - zI[k];
    const kOf = (z) => clamp(Math.pow(clamp(z / Ztop, 0, 1), 1 / GAM) * K - 0.5, 0, K - 1);
    const Gam = st.Gamma / 1000,
      Ttp = Math.max(20, st.Ts - st.Gamma * st.zTrop),
      GdK = st.Gd / 1000;
    const qsat = (T, pp, fi) => {
      if (SP.acid) return SP.qDeep * Math.exp(-7075 * (1 / T - 1 / SP.Tc));
      const e = SP.ps(T, fi);
      if (SP.major) return Math.min(4, (e / Math.max(1, pp)) * eps);
      return Math.min(0.12, (eps * e) / Math.max(e * 0.1 + 1, pp - (1 - eps) * e));
    };
    const gmMoist = (Ts0) => {
      if (SP.acid || SP.major) return Gam;
      const fi = SP.fi(Ts0),
        L = mix(SP.Lv, SP.Ls, fi),
        qs = qsat(Ts0, st.P, fi);
      return (GdK * (1 + (L * qs) / (Rd * Ts0))) / (1 + (L * L * qs * eps) / (cp * Rd * Ts0 * Ts0));
    };
    const Tref = (Ts0, z) => {
      const g0 = Math.min(Gam, gmMoist(Ts0)),
        zz = Math.min(z, zTrop),
        T = Ts0 - g0 * zz - ((GdK * 0.85 - g0) * zz * zz) / (2 * zTrop),
        tp = Math.max(Ttp, T);
      return z < zTrop ? Math.max(T, Ttp * 0.9) : tp + (0.5 * Math.max(0, z - zTrop)) / 1000;
    };
    // sigma levels: hydrostatic integration of the reference profile (level heights above ground = zk on average)
    const sI = new Float64Array(K + 1);
    sI[0] = 1;
    for (let k = 0; k < K; k++) {
      const z0 = zI[k],
        z1 = zI[k + 1];
      let s = 0;
      for (let q = 0; q < 4; q++) {
        const z = z0 + ((q + 0.5) / 4) * (z1 - z0);
        s += (g * (z1 - z0)) / 4 / (Rd * Tref(st.Ts, z));
      }
      sI[k + 1] = sI[k] * Math.exp(-s);
    }
    const sK = new Float64Array(K),
      dsK = new Float64Array(K),
      skap = new Float64Array(K);
    for (let k = 0; k < K; k++) {
      sK[k] = Math.sqrt(sI[k] * sI[k + 1]);
      dsK[k] = sI[k] - sI[k + 1];
      skap[k] = Math.pow(sK[k], kap);
    }
    const sigH = new Float64Array(Kd + 1);
    for (let m = 0; m < Kd; m++) sigH[m] = sI[m * per];
    sigH[Kd] = sI[K];
    const smD = new Float64Array(Kd),
      lsm = new Float64Array(Kd);
    for (let m = 0; m < Kd; m++) {
      const ds = sigH[m] - sigH[m + 1],
        al = sigH[m + 1] > 0 ? 1 - (sigH[m + 1] / ds) * Math.log(sigH[m] / sigH[m + 1]) : Math.log(2);
      smD[m] = sigH[m] * Math.exp(-al);
      lsm[m] = Math.log(smD[m]);
    }
    // interpolation of layer values to the fine levels (linear in ln sigma), and the mean-preserving correction weights
    const kA = new Int32Array(K),
      wB = new Float64Array(K),
      mOf = new Int32Array(K);
    for (let k = 0; k < K; k++) {
      mOf[k] = Math.floor(k / per);
      const x = Math.log(sK[k]);
      if (x >= lsm[0]) {
        kA[k] = 0;
        wB[k] = 0;
      } else if (x <= lsm[Kd - 1]) {
        kA[k] = Kd - 2;
        wB[k] = 1;
      } else {
        let m = 0;
        while (m < Kd - 2 && x < lsm[m + 1]) m++;
        kA[k] = m;
        wB[k] = (lsm[m] - x) / (lsm[m] - lsm[m + 1]);
      }
    }
    const mW = new Float64Array(Kd);
    for (let k = 0; k < K; k++) mW[mOf[k]] += dsK[k];
    const lat = new Float64Array(H),
      cosL = new Float64Array(H);
    for (let y = 0; y < H; y++) {
      lat[y] = ((y + 0.5) / H - 0.5) * PI;
      cosL[y] = Math.max(0.04, Math.cos(lat[y]));
    }
    const lon = (x) => ((x + 0.5) / W - 0.5) * PI2;
    // radiative time scale and the share of the forcing that follows the local sun (slow and locked rotators)
    const th = (p.__scientific && p.__scientific.thermal) || {},
      Te = Math.max(30, +th.equilibriumTemperatureK || st.Ts * 0.85),
      tauRad = (cp * st.P) / (g * 4 * 5.67e-8 * Te * Te * Te);
    const locked = !!th.tidallyLocked,
      Psol = locked ? 1e30 : st.rot,
      fd = locked ? 1 : 1 / (1 + (PI2 * tauRad) / Psol),
      sunLon = (t) => (-PI2 * t) / Psol;
    const tauT = clamp(tauRad / 4, 4 * 86400, 20 * 86400),
      itcz = env.itcz || 0,
      redis = clamp(1 / (1 + Math.sqrt(st.P / 2e4)), 0.15, 1),
      dTeq = st.dT * mix(1, redis, fd);
    const diurnalAmp = clamp(7 * Math.pow(1e5 / Math.max(10, st.P), 0.3), 1, 80);
    const Teq = (la, lo, t, rad, ls) => {
      const sn = Math.sin(la - itcz),
        zon = (1 - 3 * sn * sn) / 3,
        cz = Math.cos(la) * Math.cos(itcz) * Math.cos(lo - sunLon(t)) + Math.sin(la) * Math.sin(itcz),
        loc = (Math.sqrt(Math.max(0, cz)) - 1 / 3) * 1.25;
      return st.Ts + dTeq * (rad || 1) * ((1 - fd) * zon + fd * loc * (ls == null ? 1 : ls));
    };
    const Lprof = (thD, o, stride, out, oo, ostr) => {
      // thD: layer values at index o+m*stride -> fine level values out[oo+k*ostr]
      for (let k = 0; k < K; k++) {
        const a = kA[k];
        out[oo + k * ostr] = thD[o + a * stride] + (thD[o + (a + 1) * stride] - thD[o + a * stride]) * wB[k];
      }
      for (let m = 0; m < Kd; m++) {
        let s = 0;
        for (let q = 0; q < per; q++) {
          const k = m * per + q;
          s += out[oo + k * ostr] * dsK[k];
        }
        const c = thD[o + m * stride] - s / mW[m];
        for (let q = 0; q < per; q++) out[oo + (m * per + q) * ostr] += c;
      }
    };
    return {
      st,
      p,
      W,
      H,
      K,
      Kd,
      per,
      N,
      R,
      g,
      SP,
      Md,
      Rd,
      cp,
      kap,
      eps,
      Hs,
      DAT,
      zTrop,
      Ztop,
      GAM,
      zk,
      dzk,
      zI,
      kOf,
      Gam,
      Ttp,
      GdK,
      qsat,
      gmMoist,
      Tref,
      sI,
      sK,
      dsK,
      skap,
      sigH,
      smD,
      kA,
      wB,
      mOf,
      mW,
      lat,
      cosL,
      lon,
      tauRad,
      locked,
      Psol,
      fd,
      sunLon,
      tauT,
      itcz,
      dTeq,
      diurnalAmp,
      Teq,
      Lprof,
      seed: st.seed,
    };
  }
  // ---- column physics for a latitude band [y0,y1); surface fields sf are band-local (rows y0..y1)
  function wxBand(S, sf, y0, y1) {
    const {
        W,
        H,
        K,
        Kd,
        per,
        R,
        g,
        SP,
        Rd,
        cp,
        kap,
        eps,
        DAT,
        zTrop,
        Ztop,
        zk,
        dzk,
        kOf,
        Gam,
        qsat,
        Tref,
        sK,
        dsK,
        skap,
        smD,
        mOf,
        mW,
        lat,
        cosL,
        lon,
        st,
      } = S,
      PI2 = 2 * PI;
    const Hb = y1 - y0,
      Nb = Hb * W,
      NKb = Nb * K,
      zs = sf.zs,
      oc = sf.oc,
      soil = sf.soil,
      ice = sf.ice,
      z0 = sf.z0,
      sstA = sf.sstA,
      kLf = sf.kLf;
    const thl = new Float32Array(NKb),
      qt = new Float32Array(NKb),
      qc = new Float32Array(NKb),
      cf = new Float32Array(NKb),
      fiA = new Float32Array(NKb),
      cvf = new Float32Array(NKb),
      cvq = new Float32Array(NKb),
      Tc = new Float32Array(NKb),
      Pr = new Float32Array(NKb),
      Ex = new Float32Array(NKb),
      thPre = new Float32Array(NKb),
      Lb = new Float32Array(NKb);
    // Land-water store in kg/m2. Soil type sets retention, rainfall
    // replenishes the store and the actual evaporated mass depletes it.
    const capacity = Float32Array.from(soil, (v) => 20 + 100 * v);
    const storedWater = Float32Array.from(soil, (v, i) => capacity[i] * v);
    const capeA = new Float32Array(Nb),
      ltsA = new Float32Array(Nb),
      kbA = new Float32Array(Nb),
      colTop = new Float32Array(Nb),
      colBase = new Float32Array(Nb),
      convS = new Float32Array(Nb),
      prec = new Float32Array(Nb),
      Tsurf = new Float32Array(Nb),
      wcol = new Float32Array(Nb),
      hblA = new Float32Array(Nb);
    const qcMax = SP.id === 'H2O' ? 0.003 : SP.id === 'CH4' ? 0.003 : 0.0005,
      sa = new Float64Array(4),
      tpar = new Float64Array(K),
      dTc = new Float64Array(K),
      dQc = new Float64Array(K);
    let P = Object.assign({}, WX_PARAMS);
    function satAdj(T0, qtv, pp, k, out) {
      const fi0 = SP.fi(T0),
        L = mix(SP.Lv, SP.Ls, fi0),
        qs0 = qsat(T0, pp, fi0),
        dqs = (qsat(T0 + 0.5, pp, fi0) - qs0) * 2,
        a = 1 / (1 + (L / cp) * Math.max(0, dqs)),
        rc = Math.min(0.98, mix(SP.rc[0], SP.rc[1], clamp(zk[k] / zTrop)) * P.rhCrit),
        b = Math.max(1e-9, (1 - rc) * qs0),
        sv = qtv - qs0,
        Q = sv / b;
      let c, q;
      if (Q <= -1) {
        c = 0;
        q = 0;
      } else if (Q >= 1) {
        c = 1;
        q = a * sv;
      } else {
        c = ((Q + 1) * (Q + 1)) / 4;
        q = (a * b * (Q + 1) * (Q + 1) * (Q + 1)) / 8;
      }
      if (!SP.major) {
        const rh = (qtv - q) / Math.max(1e-12, qs0);
        if (rh > rc) {
          const cs = 0.45 * (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, rh)) / (1 - rc)));
          if (cs > c) {
            q += (cs - c) * qs0 * 0.02 * a;
            c = cs;
          }
        }
      }
      q = clamp(q, 0, qtv * 0.98);
      out[0] = T0 + (L / cp) * q;
      out[1] = q;
      out[2] = c;
      out[3] = SP.fi(out[0]);
    }
    function diagnose() {
      for (let j = 0; j < NKb; j++) {
        const k = (j / Nb) | 0;
        satAdj(thl[j] * Ex[j], qt[j], Pr[j], k, sa);
        Tc[j] = sa[0];
        qc[j] = sa[1];
        cf[j] = sa[2];
        fiA[j] = sa[3];
      }
    }
    // semi-Lagrangian sampling from a halo array (rows yh0..yh1-1)
    function sampH(f, Wd, Hh, yh0, xf, yf, kf) {
      xf = ((xf % W) + W) % W;
      yf = clamp(yf, 0, H - 1) - yh0;
      yf = clamp(yf, 0, Hh - 1);
      kf = clamp(kf, 0, K - 1);
      const x0 = Math.floor(xf),
        y0_ = Math.floor(yf),
        k0 = Math.floor(kf),
        fx = xf - x0,
        fy = yf - y0_,
        fk = kf - k0,
        x1 = (x0 + 1) % W,
        y1_ = Math.min(Hh - 1, y0_ + 1),
        k1 = Math.min(K - 1, k0 + 1),
        NH = Hh * W;
      const a00 = f[k0 * NH + y0_ * W + x0],
        a01 = f[k0 * NH + y0_ * W + x1],
        a10 = f[k0 * NH + y1_ * W + x0],
        a11 = f[k0 * NH + y1_ * W + x1],
        b00 = f[k1 * NH + y0_ * W + x0],
        b01 = f[k1 * NH + y0_ * W + x1],
        b10 = f[k1 * NH + y1_ * W + x0],
        b11 = f[k1 * NH + y1_ * W + x1];
      const l0 = a00 + (a01 - a00) * fx + (a10 + (a11 - a10) * fx - (a00 + (a01 - a00) * fx)) * fy,
        l1 = b00 + (b01 - b00) * fx + (b10 + (b11 - b10) * fx - (b00 + (b01 - b00) * fx)) * fy;
      return l0 + (l1 - l0) * fk;
    }
    const qout = new Float32Array(Nb * Kd);
    // one physics step. m: {t,dt,ps,thD (Kd*Nb, potential temperature of the layers at n+1),u,v,kd (K*Nb),w500 (Nb),dth,qt (K*NbH halo rows yh0..yh1),yh0,yh1,snap}
    function run(m) {
      const t = m.t,
        dt = m.dt,
        ps = m.ps,
        thD = m.thD,
        uF = m.u,
        vF = m.v,
        kd = m.kd,
        yh0 = m.yh0,
        Hh = m.yh1 - m.yh0;
      if (m.params) P = Object.assign({}, WX_PARAMS, m.params);
      // 1. advection of the fine-scale temperature deviation and of total water (departure points from the arrival-point wind)
      const dX = W / PI2,
        dY = H / PI;
      for (let k = 0; k < K; k++)
        for (let yy = 0; yy < Hb; yy++) {
          const y = y0 + yy,
            cl = cosL[y];
          for (let x = 0; x < W; x++) {
            const i = yy * W + x,
              j = k * Nb + i,
              xd = x - ((uF[j] * dt) / (R * cl)) * dX,
              yd = y - ((vF[j] * dt) / R) * dY,
              kk = k - kd[j] * dt;
            thPre[j] = sampH(m.dth, W, Hh, yh0, xd, yd, kk);
            qt[j] = Math.max(0, sampH(m.qt, W, Hh, yh0, xd, yd, kk));
          }
        }
      // polar filter on the advected fields (converging meridians)
      if (!(P.off || '').includes('pfilt'))
        for (let k = 0; k < K; k++)
          for (let yy = 0; yy < Hb; yy++) {
            const y = y0 + yy;
            if (cosL[y] > 0.3) continue;
            const Pn = Math.min(8, Math.ceil(0.3 / cosL[y])),
              r0 = k * Nb + yy * W;
            for (const f of [thPre, qt])
              for (let it = 0; it < Pn; it++) {
                let pv = f[r0 + W - 1],
                  fs = f[r0];
                for (let x = 0; x < W; x++) {
                  const c = f[r0 + x],
                    nx = x === W - 1 ? fs : f[r0 + x + 1];
                  f[r0 + x] = (pv + 2 * c + nx) / 4;
                  pv = c;
                }
              }
          }
      // 2. keep the deviation free of layer means (large-scale temperature belongs to the dynamics), rebuild theta_l
      for (let i = 0; i < Nb; i++) {
        for (let mm = 0; mm < Kd; mm++) {
          let s = 0;
          for (let q = 0; q < per; q++) {
            const k = mm * per + q;
            s += thPre[k * Nb + i] * dsK[k];
          }
          s /= mW[mm];
          for (let q = 0; q < per; q++) thPre[(mm * per + q) * Nb + i] -= s;
        }
        S.Lprof(thD, i, Nb, Lb, i, Nb);
        const pk = Math.pow(ps[i] / 1e5, kap);
        for (let k = 0; k < K; k++) {
          const j = k * Nb + i;
          thl[j] = Lb[j] + thPre[j];
          Pr[j] = sK[k] * ps[i];
          Ex[j] = skap[k] * pk;
        }
      }
      for (let j = 0; j < NKb; j++) thPre[j] = thl[j];
      diagnose();
      const OFF = P.off || '',
        oRad = OFF.includes('rad'),
        oSfc = OFF.includes('sfc'),
        oBl = OFF.includes('bl'),
        oConv = OFF.includes('conv'),
        oPrec = OFF.includes('prec'),
        oGuard = OFF.includes('guard');
      const ltsRef = (st.Gd - st.Gamma) * 3 * (1 + 0.06 * 3),
        kTp = Math.round(kOf(zTrop)),
        hBLo = 1100,
        hBLl = 1500,
        ent = 0.07 / 1000,
        evF = P.evap,
        tauT = S.tauT;
      const fq = R / 6e5,
        tq = t / (8 * 3600),
        t0q = Math.floor(tq),
        tf = tq - t0q;
      for (let yy = 0; yy < Hb; yy++) {
        const y = y0 + yy,
          la = lat[y];
        for (let x = 0; x < W; x++) {
          const i = yy * W + x,
            o = oc[i],
            lo = lon(x);
          wcol[i] = m.w500[i] / 0.04;
          // stochastic convection: sub-grid variability of triggering and intensity (mesoscale organisation), smooth in space and time
          const gq = geo(la, lo),
            nz = mix(
              fbm(gq, fq, 3, S.seed + 977 + t0q * 13),
              fbm(gq, fq, 3, S.seed + 977 + (t0q + 1) * 13),
              tf * tf * (3 - 2 * tf),
            ),
            xi = Math.exp(1.6 * nz);
          // surface temperature: radiative forcing of the latitude/sun, SST anomalies over sea, diurnal heating on land
          const hc = Math.cos(lo - S.sunLon(t)) * Math.cos(la),
            Te = S.Teq(la, lo, t, P.radiation),
            dA = S.diurnalAmp * (1 - 0.5 * soil[i]) * (1 - 0.6 * ice[i]);
          const Ts0 =
            Te -
            (1 - o) * Math.max(0, zs[i] - DAT) * Gam +
            o * (sstA[i] + P.sstOffset + 0.3 * hc) +
            (1 - o) * Math.max(-0.35, hc) * dA * (1 - S.fd);
          Tsurf[i] = Ts0;
          // radiative relaxation toward the reference profile of the local forcing
          if (!oRad)
            for (let k = 0; k < K; k++) {
              const j = k * Nb + i,
                Tr = Tref(Ts0, zk[k]),
                tau = (zk[k] > zTrop ? 2 : 1) * tauT;
              thl[j] += (((Tr - Tc[j]) / Ex[j]) * dt) / tau;
            }
          // surface sensible heat and evaporation (exchange coefficient from the regional roughness length)
          const j0 = i,
            U = Math.hypot(uF[j0], vF[j0]) + 3,
            ch = clamp(
              Math.pow(0.4 / Math.log(Math.max(2, zk[0]) / Math.max(1e-4, z0[i])), 2) / 1.2e-3,
              0.6,
              3.5,
            );
          if (!oSfc) thl[j0] += ((Ts0 - Tc[j0]) / Ex[j0]) * Math.min(0.5, (dt * 1.1e-3 * ch * U) / dzk[0]);
          if (SP.acid) {
            for (let k = 0; k < K; k++) {
              const j = k * Nb + i;
              if (Tc[j] > SP.Tc + 15) qt[j] += ((SP.qDeep - qt[j]) * dt) / (2 * 86400);
            }
          } else if (SP.major) {
            for (let k = 0; k < K; k++) {
              const j = k * Nb + i;
              qt[j] += ((SP.major - qt[j]) * dt) / 86400;
            }
          } else if (st.kind !== 'none') {
            const fiS = SP.fi(Ts0),
              qsS = qsat(Ts0, Pr[j0], fiS),
              wet =
                o > 0.5
                  ? SP.sea * (1 - 0.85 * ice[i])
                  : SP.land * soil[i] * (1 - 0.5 * ice[i]) + (st.iceInv > 1 && Ts0 < 268 ? 0.25 : 0),
              qtar = qsS * wet;
            if (!oSfc) {
              const landWater = SP.id === 'H2O' && o <= 0.5;
              const availability = landWater ? storedWater[i] / capacity[i] : 1;
              const target = landWater ? qsS * (SP.land + (1 - SP.land) * availability) : qtar;
              const exchange = landWater ? availability * (0.15 + 0.85 * soil[i]) * (1 - 0.85 * ice[i]) : 1;
              const airMass = (Pr[j0] / (Rd * Tc[j0])) * dzk[0];
              let dq =
                Math.max(0, target - qt[j0]) *
                Math.min(0.6, (dt * 1.3e-3 * ch * evF * U) / dzk[0]) *
                exchange;
              if (landWater) {
                dq = Math.min(dq, storedWater[i] / airMass);
                storedWater[i] = Math.max(0, storedWater[i] - dq * airMass);
              }
              qt[j0] += dq;
            }
          }
          // boundary layer: depth from lower-tropospheric stability (stratocumulus under strong inversions, cumulus otherwise)
          const j3 = Math.min(K - 1, Math.round(kOf(3000))) * Nb + i,
            LTS = Tc[j3] / Ex[j3] - Tc[i] / Ex[i],
            rh0 = clamp((qt[i] - qc[i]) / Math.max(1e-9, qsat(Tc[i], Pr[i], fiA[i]))),
            lcl = Math.max(150, 2500 * (1 - rh0)),
            hbl0 = o > 0.5 ? hBLo : hBLl * (1 + 0.5 * sm(285, 305, Ts0)),
            hbl = mix(Math.min(hbl0, lcl * 0.95), hbl0, sm(1.5, 5, LTS - ltsRef)),
            kb = Math.max(1, Math.round(kOf(hbl)));
          hblA[i] = hbl;
          let mt = 0,
            mq = 0,
            mz = 0;
          for (let k = 0; k <= kb; k++) {
            const j = k * Nb + i;
            mt += thl[j] * dzk[k];
            mq += qt[j] * dzk[k];
            mz += dzk[k];
          }
          mt /= mz;
          mq /= mz;
          if (!oBl)
            for (let k = 0; k <= kb; k++) {
              const j = k * Nb + i,
                r = Math.min(0.7, dt / 1800);
              thl[j] += (mt - thl[j]) * r;
              qt[j] += (mq - qt[j]) * r;
            }
          // moist convection: entraining parcel from the boundary layer with the usual trigger perturbation
          let pT = (thl[i] + thl[Nb + i]) * 0.5 + (0.5 + 0.6 * nz) / Ex[i],
            pq = (qt[i] + qt[Nb + i]) * 0.5 * (1.05 + 0.04 * nz),
            kb2 = -1,
            kt = -1,
            cape = 0;
          colTop[i] = 0;
          colBase[i] = 0;
          convS[i] = 0;
          for (let k = 0; k < K; k++) {
            cvf[k * Nb + i] = 0;
            cvq[k * Nb + i] = 0;
          }
          if (!SP.major && !SP.acid) {
            for (let k = 1; k < K; k++) {
              const j = k * Nb + i,
                dz = zk[k] - zk[k - 1];
              pT += (thl[j] - pT) * ent * dz;
              pq += (qt[j] - pq) * ent * dz;
              const T0p = pT * Ex[j],
                fip = SP.fi(T0p),
                Lp = mix(SP.Lv, SP.Ls, fip),
                qs0p = qsat(T0p, Pr[j], fip),
                ap = 1 / (1 + (Lp / cp) * Math.max(0, (qsat(T0p + 0.5, Pr[j], fip) - qs0p) * 2)),
                q = Math.max(0, ap * (pq - qs0p)),
                T = T0p + (Lp / cp) * q;
              if (q > 0 && kb2 < 0) kb2 = k;
              const B = (T * (1 + 0.61 * (pq - q)) - Tc[j] * (1 + 0.61 * (qt[j] - qc[j]))) / Tc[j] - 0.3 * q;
              if (kb2 >= 0) {
                if (B > 0) {
                  cape += g * B * dz;
                  kt = k;
                } else if (k > kt + 1) break;
              }
              if (kb2 >= 0) {
                cvq[j] = q;
                tpar[k] = T;
              }
            }
          }
          capeA[i] = cape;
          ltsA[i] = LTS - ltsRef;
          kbA[i] = kb2 >= 0 ? zk[kb2] : -1;
          if (kb2 > 0 && kt >= kb2 && cape > 8 && !oConv) {
            const lifting = clamp(wcol[i], -1, 1);
            // Resolved ascent favours moist updrafts. Surface heating can
            // still trigger convection where the synoptic vertical wind is weak.
            const trigger =
              SP.id === 'H2O'
                ? clamp(
                    0.25 + 0.55 * lifting + 0.4 * clamp((Ts0 - Tc[i]) / 3) + 0.65 * clamp((rh0 - 0.55) / 0.4),
                    0.06,
                    1.55,
                  )
                : 1;
            const variability = SP.id === 'H2O' ? Math.sqrt(xi) : xi;
            const str = clamp((cape / (zk[kt] > zTrop * 0.45 ? 900 : 110)) * P.conv * variability * trigger);
            // large-scale subsidence caps convection (trade-wind inversion): shallow cumulus only
            if (wcol[i] < -0.2 && zk[kt] > 2400) {
              kt = Math.max(kb2, Math.floor(kOf(mix(2400, 1600, sm(-0.2, -0.8, wcol[i])))));
            }
            const deep = zk[kt] > zTrop * 0.45;
            convS[i] = str;
            colBase[i] = zk[kb2];
            colTop[i] = zk[kt];
            const tauC = (deep ? 2.5 : 1.5) * 3600,
              r = Math.min(0.8, dt / tauC);
            let removed = 0,
              moist = 0,
              sbm = false;
            if (deep) {
              // simplified Betts-Miller: relax T toward the parcel's moist adiabat and q toward a reference humidity, with column enthalpy conservation
              let Pq = 0,
                Ht = 0,
                Wm = 0;
              const ktop = Math.min(K - 1, kt);
              for (let k = kb2; k <= ktop; k++) {
                const j = k * Nb + i,
                  fi = fiA[j],
                  w = (Pr[j] / (Rd * Tc[j])) * dzk[k],
                  qv = qt[j] - qc[j],
                  qr = 0.8 * qsat(tpar[k], Pr[j], fi);
                dTc[k] = (tpar[k] - Tc[j]) * r * str;
                dQc[k] = Math.min(0, (qr - qv) * r * str);
                Pq -= dQc[k] * w;
                Ht += cp * dTc[k] * w;
                Wm += w;
              }
              if (Pq > 0) {
                const Lm = mix(SP.Lv, SP.Ls, fiA[Math.round((kb2 + ktop) / 2) * Nb + i]),
                  shift = (Lm * Pq - Ht) / (cp * Wm);
                sbm = true;
                for (let k = kb2; k <= ktop; k++) {
                  const j = k * Nb + i,
                    fr = (k - kb2) / Math.max(1, kt - kb2);
                  thl[j] += (dTc[k] + shift) / Ex[j];
                  qt[j] += dQc[k];
                  removed -= dQc[k] * dzk[k];
                  cvf[j] = clamp(str * mix(0.1, 0.04, fr) + (k >= kt - 1 ? str * 0.3 : 0));
                  cvq[j] = Math.min(cvq[j], 0.0012) * (k >= kt - 1 ? 0.6 : 1);
                }
                // detrainment of a small share of the condensate into the anvil (ice), cooling of the sub-cloud layer by downdrafts
                for (const kk of [kt - 1, kt]) {
                  const kc = clamp(kk, 0, K - 1),
                    ja = kc * Nb + i,
                    qs = qsat(Tc[ja], Pr[ja], fiA[ja]);
                  qt[ja] = Math.min(qt[ja] + (removed * 0.04) / dzk[kc], Math.max(qt[ja], qs * 1.02));
                }
                for (let k = 0; k < kb2; k++) {
                  const j = k * Nb + i;
                  thl[j] -= (0.12 * r * str) / Ex[j];
                }
              }
            }
            if (!sbm) {
              let source = 0,
                exported = 0;
              for (let k = 0; k < kb2; k++) source += qt[k * Nb + i] * dsK[k] * 0.5;
              for (let k = kb2; k <= Math.min(K - 1, kt + 1); k++) {
                const j = k * Nb + i,
                  fr = (k - kb2) / Math.max(1, kt - kb2),
                  fi = fiA[j],
                  tgt = qsat(Tc[j], Pr[j], fi) * (deep ? 0.75 : 0.84),
                  dq = Math.max(-0.002, (tgt - qt[j]) * r * str);
                if (dq < 0 && !(deep && k >= kt - 1)) {
                  qt[j] += dq;
                  removed -= dq * dzk[k];
                  thl[j] -= (mix(SP.Lv, SP.Ls, fi) / cp / Ex[j]) * dq;
                } else if (!deep) {
                  const entrained = Math.min(Math.max(0, dq) * dsK[k], Math.max(0, source - exported));
                  qt[j] += entrained / dsK[k];
                  exported += entrained;
                }
                cvf[j] = clamp(
                  str * (deep ? mix(0.1, 0.04, fr) : mix(0.3, 0.12, fr)) +
                    (deep && k >= kt - 1 ? str * 0.32 : 0),
                );
                cvq[j] = Math.min(cvq[j], 0.0012) * (deep && k >= kt - 1 ? 0.6 : 1);
              }
              if (exported > 0) {
                const retain = 1 - (0.5 * exported) / source;
                for (let k = 0; k < kb2; k++) qt[k * Nb + i] *= retain;
              }
            }
            prec[i] = removed * 0.76;
          } else prec[i] = 0;
          // precipitation from grid-scale condensate (autoconversion + large-scale), re-evaporation below, ice sedimentation
          let rain = 0;
          for (let k = K - 1; k >= 0; k--) {
            const j = k * Nb + i,
              fi = fiA[j];
            if (!SP.acid && cf[j] > 0.01 && !oPrec) {
              const cfj = cf[j],
                qci = qc[j] / Math.max(0.05, cfj),
                thr = mix(SP.auto[0] * 0.3, SP.auto[1] * 0.25, fi) / P.precip,
                qsj = qsat(Tc[j], Pr[j], fi);
              let a = qci > thr ? cfj * (qci - thr) * Math.min(1, dt / mix(3600, 3 * 3600, fi)) : 0;
              a +=
                (Math.max(0.25, cfj) * Math.max(0, qt[j] - qsj * mix(0.7, 0.62, clamp(zk[k] / zTrop))) * dt) /
                (mix(3, 4.5, fi) * 3600);
              a = Math.min(a * P.precip, qt[j] * 0.5);
              if (a > 0) {
                qt[j] -= a;
                rain += a * dzk[k];
              }
            }
            if (rain > 0) {
              const def = Math.max(0, qsat(Tc[j], Pr[j], fi) - (qt[j] - qc[j])),
                ev = Math.min(rain / dzk[k], def * 0.12);
              qt[j] += ev;
              thl[j] -= (mix(SP.Lv, SP.Ls, fi) / cp / Ex[j]) * ev;
              rain -= ev * dzk[k];
            }
            if (k > 0 && fi > 0.5 && qc[j] > 0) {
              const mm = qc[j] * fi * Math.min(0.3, (0.18 * dt) / dzk[k]),
                jl = j - Nb;
              qt[j] -= mm;
              qt[jl] += (mm * dzk[k]) / dzk[k - 1];
              thl[j] += (SP.Ls / cp / Ex[j]) * mm;
              thl[jl] -= ((SP.Ls / cp / Ex[jl]) * mm * dzk[k]) / dzk[k - 1];
            }
          }
          prec[i] += rain;
          if (SP.id === 'H2O' && o <= 0.5) {
            const rainfall = (Math.max(0, prec[i]) * Pr[i]) / (Rd * Tc[i]);
            storedWater[i] = Math.min(capacity[i], storedWater[i] + rainfall * clamp(1 - ice[i]));
          }
          if (!SP.acid && !SP.major)
            for (let k = kTp + 1; k < K; k++) {
              const j = k * Nb + i;
              qt[j] += ((Math.min(qt[j], qsat(Tc[j], Pr[j], 1) * 0.5) - qt[j]) * dt) / (2 * 86400);
            }
          // dry convective adjustment: statically unstable neighbours are mixed (mass-weighted, conserves enthalpy)
          for (let it = 0; it < 3; it++) {
            let ch = false;
            for (let k = 0; k < K - 1; k++) {
              const j = k * Nb + i,
                j2 = j + Nb;
              if (thl[j2] < thl[j] - 0.01) {
                const w1 = dsK[k],
                  w2 = dsK[k + 1],
                  m = (thl[j] * w1 + thl[j2] * w2) / (w1 + w2);
                thl[j] = m;
                thl[j2] = m + 0.005;
                ch = true;
              }
            }
            if (!ch) break;
          }
          // robustness guards for extreme planets
          for (let k = 0; k < K; k++) {
            const j = k * Nb + i,
              Te2 = Tref(Ts0, zk[k]),
              Tn = thl[j] * Ex[j];
            if (!isFinite(Tn) || (!oGuard && (Tn > Te2 + 40 || Tn < Te2 - 60)))
              thl[j] = clamp(isFinite(Tn) ? Tn : Te2, Te2 - 60, Te2 + 40) / Ex[j];
            if (!(qt[j] >= 0)) qt[j] = 0;
            else if (!SP.major && !SP.acid) {
              const qm = Math.min(0.12, qsat(Te2 + 10, Pr[j], SP.fi(Te2)) * 1.3);
              if (qt[j] > qm) qt[j] = qm;
              // condensate ceiling: cloud water beyond ~3 g/kg (water) rains out at once (latent heat stays in the air: theta_l rises)
              const Tl = thl[j] * Ex[j],
                fi = SP.fi(Tl),
                ex = qt[j] - qsat(Tl, Pr[j], fi) - qcMax;
              if (ex > 0) {
                qt[j] -= ex;
                thl[j] += ((mix(SP.Lv, SP.Ls, fi) / cp) * ex) / Ex[j];
                prec[i] += ex * dzk[k];
              }
            }
          }
        }
      }
      // 3. layer-mean heating for the dynamics; new fine-scale deviation relative to the updated layer means
      const thN = new Float32Array(Kd * Nb),
        dthO = new Float32Array(NKb);
      for (let i = 0; i < Nb; i++) {
        for (let mm = 0; mm < Kd; mm++) {
          let s = 0;
          for (let q = 0; q < per; q++) {
            const k = mm * per + q,
              j = k * Nb + i;
            s += (thl[j] - thPre[j]) * dsK[k];
          }
          s /= mW[mm];
          qout[mm * Nb + i] = s;
          thN[mm * Nb + i] = thD[mm * Nb + i] + s;
        }
        S.Lprof(thN, i, Nb, Lb, i, Nb);
        for (let k = 0; k < K; k++) {
          const j = k * Nb + i;
          dthO[j] = thl[j] - Lb[j];
        }
      }
      diagnose();
      const res = {
        y0,
        y1,
        dth: dthO,
        qt: qt.slice(),
        Q: qout.slice(),
        convS: convS.slice(),
        colBase: colBase.slice(),
        colTop: colTop.slice(),
        prec: prec.slice(),
        Tsurf: Tsurf.slice(),
      };
      if (m.snap) res.snap = snapshot(m);
      return res;
    }
    // ---- snapshot rows for this band
    function snapshot(m) {
      const lm = SP.lwcMax,
        im = SP.iwcMax,
        uF = m.u,
        vF = m.v,
        wsc = m.windScale || 2,
        vol = new Uint8Array(NKb * 4),
        wind = new Uint8Array(NKb * 4),
        map = new Float32Array(Nb * 4),
        upper = new Float32Array(Nb * 4),
        mid = new Float32Array(Nb * 4),
        climate = new Float32Array(Nb * 4),
        diagnostics = new Float32Array(Nb * 4),
        phys = new Float32Array(Nb * 4),
        phys2 = new Float32Array(Nb * 4);
      const rb = new Float32Array(K),
        rt = new Float32Array(K),
        cfk = new Float32Array(K),
        zLow = 0.18 * zTrop,
        zMid = 0.5 * zTrop;
      let cloudy = 0,
        minB = 1e9,
        maxT = 0;
      const dbg = m.dbg3 ? new Uint8Array(NKb * 4) : null,
        atm = new Float32Array(NKb * 4),
        cvx = new Float32Array(NKb * 4);
      for (let i = 0; i < Nb; i++) {
        let tau = 0,
          tauI = 0,
          clear = 1,
          cPrev = 0,
          base = -1,
          top = -1,
          iceB = -1,
          iceT = -1,
          iceC = 1,
          lowRH = 0,
          cl = [1, 1, 1],
          topZ = 0;
        const zsk = zs[i] / 1000;
        for (let k = 0; k < K; k++) {
          const j = k * Nb + i;
          cfk[k] = clamp(cf[j] + cvf[j] * (1 - cf[j]));
        }
        {
          rb.fill(-1);
          let k = 0;
          while (k < K) {
            if (cfk[k] > 0.015) {
              let k0 = k;
              while (k < K && cfk[k] > 0.015) k++;
              const k1 = k - 1;
              const fb = clamp(cfk[k0] / Math.max(0.02, cfk[Math.min(K - 1, k0 + 1)])),
                ft = clamp(cfk[k1] / Math.max(0.02, cfk[Math.max(0, k1 - 1)]));
              let b0 = zk[k0] - dzk[k0] * 0.5 * fb,
                t0 = zk[k1] + dzk[k1] * 0.5 * ft;
              if (
                convS[i] > 0.08 &&
                colTop[i] > colBase[i] &&
                colBase[i] < t0 + 200 &&
                colTop[i] > b0 - 200
              ) {
                b0 = Math.min(b0, colBase[i]);
                t0 = Math.max(t0, colTop[i]);
              }
              for (let q = k0; q <= k1; q++) {
                rb[q] = Math.max(0, b0);
                rt[q] = Math.max(b0 + 150, t0);
              }
            } else k++;
          }
          for (let k = 0; k < K; k++)
            if (rb[k] < 0) {
              let best = -1,
                bd = 99;
              for (let q = 0; q < K; q++)
                if (rb[q] >= 0 && Math.abs(q - k) < bd && cfk[q] > 0.015) {
                  bd = Math.abs(q - k);
                  best = q;
                }
              if (best >= 0) {
                rb[k] = rb[best];
                rt[k] = rt[best];
              } else {
                rb[k] = 0;
                rt[k] = 0;
              }
            }
        }
        for (let k = 0; k < K; k++) {
          const j = k * Nb + i,
            rho = Pr[j] / (Rd * Tc[j]),
            fi = fiA[j],
            c = qc[j],
            cfg = cf[j],
            cv = cvf[j],
            cq = cvq[j],
            lwc = (c * (1 - fi) + cv * cq * (1 - fi)) * rho * 1000,
            iwc = (c * fi + cv * cq * fi) * rho * 1000,
            cft = clamp(cfg + cv * (1 - cfg)),
            o = j * 4;
          vol[o] = Math.round(255 * Math.sqrt(clamp(lwc / lm)));
          vol[o + 1] = Math.round(255 * Math.sqrt(clamp(iwc / im)));
          vol[o + 2] = Math.round(255 * cft);
          vol[o + 3] = Math.round(255 * clamp(cv / Math.max(0.02, cft)));
          {
            const Tl = thl[j] * Ex[j],
              qsl = Math.max(1e-30, qsat(Tl, Pr[j], SP.fi(Tl)));
            atm[o] = Tc[j];
            atm[o + 1] = qt[j] / qsl;
            atm[o + 2] = Math.log(qsl);
            atm[o + 3] = Pr[j] / (Rd * Tc[j]);
            cvx[o] = uF[j];
            cvx[o + 1] = vF[j];
            cvx[o + 2] = cv;
            cvx[o + 3] = cq / qsl;
          }
          wind[o] = Math.round(clamp(128 + uF[j] * wsc, 0, 255));
          wind[o + 1] = Math.round(clamp(128 + vF[j] * wsc, 0, 255));
          wind[o + 2] = Math.round(255 * clamp(rb[k] / Ztop));
          wind[o + 3] = Math.round(255 * clamp(rt[k] / Ztop));
          const ext = ((SP.kL * kLf[i] * lwc + SP.kI * iwc) * dzk[k]) / 1000;
          tau += ext;
          if (fi > 0.5) tauI += ext;
          const ce = ext > 0.02 ? cft : 0;
          if (ce > 0.04) {
            if (base < 0) base = zk[k];
            top = zk[k] + dzk[k] * 0.5;
          }
          clear *= (1 - Math.max(ce, cPrev)) / Math.max(0.01, 1 - cPrev);
          cPrev = ce;
          if (ce > 0.04) {
            const band = zk[k] < zLow ? 0 : zk[k] < zMid ? 1 : 2;
            cl[band] *= 1 - ce;
          }
          if (fi > 0.5 && cft > 0.04 && iwc > 1e-4) {
            if (iceB < 0) iceB = zk[k];
            iceT = zk[k];
            iceC *= 1 - cft * 0.7;
          }
          if (k === 0) lowRH = (qt[j] - qc[j]) / Math.max(1e-9, qsat(Tc[j], Pr[j], fi));
          if (dbg) {
            const rh = (qt[j] - qc[j]) / Math.max(1e-12, qsat(Tc[j], Pr[j], fi));
            dbg[o] = Math.round(clamp((Tc[j] - m.dbgT0) / m.dbgTs, 0, 1) * 255);
            dbg[o + 1] = Math.round(clamp(rh / 1.2) * 255);
            dbg[o + 2] = Math.round(clamp(128 + m.wF[j] * m.dbgW, 0, 255));
            dbg[o + 3] = Math.round(255 * cft);
          }
        }
        const cover = 1 - clear,
          o = i * 4;
        map[o] = cover > 0.01 ? tau / Math.max(0.1, cover) : 0;
        map[o + 1] = zsk + (base < 0 ? 0 : base / 1000);
        map[o + 2] = zsk + (top < 0 ? 0 : top / 1000);
        map[o + 3] = cover;
        upper[o] = tauI;
        upper[o + 1] = zsk + (iceB < 0 ? 0 : iceB / 1000);
        upper[o + 2] = zsk + (iceT < 0 ? 0 : iceT / 1000);
        upper[o + 3] = 1 - iceC;
        climate[o] = oc[i] * sm(0.98, 1.01, lowRH) * (wcol[i] < 0 ? 1 : 0);
        climate[o + 1] = 1;
        climate[o + 2] = clamp(uF[i] / 25, -2, 2);
        climate[o + 3] = clamp(vF[i] / 25, -2, 2);
        // cloud type: 1 Cu, 2 Cb, 3 Sc (closed cells), 4 open cells, 5 St/fog, 6 Ns, 7 As/Ac, 8 Ci, 0 none
        const cvL = 1 - cl[0],
          cvM = 1 - cl[1],
          cvH = 1 - cl[2],
          y = y0 + ((i / W) | 0);
        const caoS =
          oc[i] > 0.5 &&
          Math.abs(lat[y]) > 0.45 &&
          Tsurf[i] - Tc[i] > 3 &&
          ltsA[i] < 2.5 &&
          base >= 0 &&
          base < 3000;
        let type = 0;
        if (convS[i] > 0.3 && colTop[i] > zTrop * 0.45) type = 2;
        else if (caoS && cvL > 0.15) type = 4;
        else if (convS[i] > 0.12) type = 1;
        else if (cvL > 0.3 && base >= 0 && base < 300) type = 5;
        else if (cvL > 0.25 && cvM > 0.3 && top > zMid && prec[i] > 2e-5) type = 6;
        else if (cvL > 0.25 && ltsA[i] > 0.5) type = 3;
        else if (cvM > 0.25) type = 7;
        else if (cvH > 0.12) type = 8;
        else if (cvL > 0.12) type = 3;
        else if (cover > 0.05) type = convS[i] > 0.05 ? 1 : 7;
        diagnostics[o] = zsk;
        diagnostics[o + 1] = clamp(lowRH);
        diagnostics[o + 2] = convS[i];
        diagnostics[o + 3] = type;
        mid[o] = cvL;
        mid[o + 1] = cvM;
        mid[o + 2] = cvH;
        mid[o + 3] = kLf[i];
        // physics diagnostics for the inspector layers: precipitation (mm/h), CAPE (J/kg), boundary-layer depth (m), inversion strength (K)
        phys[o] = (prec[i] * (Pr[i] / (Rd * Tc[i])) * 3600) / m.dt;
        phys[o + 1] = capeA[i];
        phys[o + 2] = hblA[i];
        phys[o + 3] = ltsA[i];
        // continuous cloud-form weights for the renderer (categories must not be interpolated): stratocumulus share, open-cell share
        const scW = clamp(sm(-0.5, 1.5, ltsA[i]) * sm(0.05, 0.3, cvL) * (1 - clamp(convS[i] * 3))),
          opW =
            oc[i] *
            sm(0.35, 0.55, Math.abs(lat[y])) *
            sm(2, 5, Tsurf[i] - Tc[i]) *
            (1 - sm(1.5, 3.5, ltsA[i])) *
            sm(0.05, 0.25, cvL);
        phys2[o] = Tsurf[i];
        phys2[o + 1] = scW;
        phys2[o + 2] = top < 0 ? 0 : top / 1000 + zsk;
        phys2[o + 3] = opW;
        if (cover > 0.05) {
          cloudy++;
          minB = Math.min(minB, map[o + 1]);
          maxT = Math.max(maxT, map[o + 2]);
        }
      }
      return {
        vol,
        wind,
        map,
        upper,
        mid,
        climate,
        diagnostics,
        phys,
        phys2,
        dbg,
        atm,
        cvx,
        cloudy,
        minB,
        maxT,
      };
    }
    // probe of one column (debugging)
    function probe(i) {
      const o = [];
      for (let k = 0; k < K; k++) {
        const j = k * Nb + i;
        o.push({
          z: Math.round(zk[k]),
          T: +Tc[j].toFixed(1),
          rh: +((qt[j] - qc[j]) / qsat(Tc[j], Pr[j], fiA[j])).toFixed(2),
          qt: +(qt[j] * 1000).toFixed(2),
          qc: +(qc[j] * 1e6).toFixed(0),
          cf: +cf[j].toFixed(2),
          cvf: +cvf[j].toFixed(2),
        });
      }
      return { Ts: Tsurf[i], conv: convS[i], w: wcol[i], cape: capeA[i], lts: ltsA[i], lv: o };
    }
    return { run, probe, y0, y1 };
  }
  // ---- master: dynamics + physics bands + snapshot
  function createWeatherModel(st, p, env, opts) {
    opts = opts || {};
    const S = wxStatic(st, p, env),
      {
        W,
        H,
        K,
        Kd,
        per,
        N,
        R,
        g,
        Rd,
        cp,
        kap,
        SP,
        zk,
        dzk,
        lat,
        cosL,
        lon,
        sK,
        dsK,
        smD,
        sigH,
        Ztop,
        zTrop,
        DAT,
        Gam,
      } = S,
      NK = N * K,
      NKd = N * Kd,
      PI2 = 2 * PI,
      rand = env.rand;
    const sf = env.surface,
      zsRel = new Float64Array(N);
    for (let i = 0; i < N; i++) zsRel[i] = sf.zs[i] - DAT;
    // sea-surface temperature anomalies from the coastline geometry (eastern-boundary upwelling, western warm pools)
    const sstA = new Float32Array(N);
    {
      const dx = (PI2 * R) / W / 1000;
      for (let y = 0; y < H; y++) {
        const la = Math.abs(lat[y]),
          sub = sm(0.1, 0.3, la) * (1 - sm(0.6, 0.8, la));
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (sf.oc[i] < 0.5) continue;
          let dE = Infinity,
            dW = Infinity;
          for (let s2 = 1; s2 < 40; s2++) {
            if (dE === Infinity && sf.oc[y * W + ((x + s2) % W)] < 0.5) dE = s2 * dx;
            if (dW === Infinity && sf.oc[y * W + ((x - s2 + W * 8) % W)] < 0.5) dW = s2 * dx;
            if (dE < Infinity && dW < Infinity) break;
          }
          sstA[i] =
            -4.5 * sub * Math.exp(-dE / 900) +
            1.6 * sm(0.0, 0.35, 1 - la / 0.5) * Math.exp(-dW / 2500) +
            1.2 * fbm(geo(lat[y], lon(x)), 2, 3, st.seed + 211);
        }
      }
    }
    const sfull = Object.assign({}, sf, { sstA });
    // ---- time step and filters from resolution, rotation and the expected wind speeds
    const Om = PI2 / st.rot,
      dxEq = (PI2 * R) / W,
      uRef = clamp(
        Math.max(
          25 * Math.sqrt(st.dT / 30) * Math.pow(clamp(Om / 7.29e-5, 0.05, 4), 0.15) + st.H * 2,
          0.5 * Math.sqrt(Rd * S.dTeq * Math.max(0.1, S.fd)),
        ),
        25,
        150,
      ),
      uCap = Math.min(
        260,
        ((0.85 * dxEq * Math.cos(Math.acos(clamp((uRef * 1800) / (0.75 * dxEq), 0.2, 0.97)))) / 1800) * 2.5,
      );
    const uMaxE = Math.max(2.5 * uRef, 100);
    let dt = 1800;
    for (const c of [1800, 1200, 900, 600, 450, 300, 225])
      if (c * uMaxE < 0.7 * dxEq && c * 2 * Om < 0.6) {
        dt = c;
        break;
      }
    dt = opts.dt || dt;
    const polarLat = Math.acos(clamp((Math.max(2 * uRef, 90) * dt) / (0.75 * dxEq), 0.2, 0.97));
    const Tr = Math.max(150, (st.Ts + S.dTeq * 0.6) * 1.08) * (opts.TrF || 1);
    let P = Object.assign({}, WX_PARAMS, opts.params || {});
    const cdA = new Float64Array(N);
    for (let i = 0; i < N; i++) cdA[i] = Math.pow(0.4 / Math.log(300 / Math.max(1e-4, sf.z0[i])), 2);
    let convS = new Float32Array(N),
      colTop = new Float32Array(N),
      colBase = new Float32Array(N),
      prec = new Float32Array(N),
      Tsurf = new Float32Array(N);
    const D = createDynCore({
      W,
      H,
      Kd,
      R,
      g,
      Om,
      Rd,
      cp,
      sigH,
      zs: zsRel,
      Tr,
      dt,
      post: momentumPhysics,
      polarLat,
    });
    const sh = D.sh,
      lnr0 = Math.log(sh[0] / sh[1]),
      cv = new Float64Array(N);
    // sponge layers: eddy damping in the top two layers; layers holding <3 % of the mass are also damped in the mean (5 d * mass share/3 %)
    const sponge = [];
    for (let m = Kd - 1; m >= Kd - 3; m--) {
      const msh = D.ds[m],
        te = m === Kd - 1 ? 86400 : m === Kd - 2 ? 4 * 86400 : 30 * 86400,
        tm = msh < 0.03 ? Math.max(2 * 3600, 5 * 86400 * Math.pow(msh / 0.03, 2)) : 1e12;
      sponge.push([m, te, tm]);
    }
    // momentum physics: surface drag from the regional roughness, boundary-layer and convective momentum mixing, sponge
    function momentumPhysics(api, dts) {
      const T1 = api.T;
      for (let c = 0; c < N; c++) {
        const y = (c / W) | 0,
          x = c - y * W,
          u = 0.5 * (api.u[c] + api.u[y * W + ((x - 1 + W) % W)]),
          v = 0.5 * ((y < H - 1 ? api.v[c] : 0) + (y > 0 ? api.v[c - W] : 0)),
          h0 = (Rd * T1[c] * lnr0) / g;
        cv[c] = 1 / (1 + ((cdA[c] * P.friction * (Math.hypot(u, v) + 1)) / h0) * dts);
      }
      for (const [u, v] of [
        [api.u, api.v],
        [api.uPrev, api.vPrev],
      ]) {
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const c = y * W + x,
              e = y * W + ((x + 1) % W);
            u[c] *= 0.5 * (cv[c] + cv[e]);
            if (y < H - 1) v[c] *= 0.5 * (cv[c] + cv[c + W]);
          }
        const rb = Math.min(0.5, dts / (12 * 3600)),
          d0 = D.ds[0],
          d1 = D.ds[1];
        for (let c = 0; c < N; c++) {
          for (const f of [u, v]) {
            const a = f[c],
              b = f[N + c],
              mm = (a * d0 + b * d1) / (d0 + d1);
            f[c] += (mm - a) * rb;
            f[N + c] += (mm - b) * rb;
          }
          const cs = convS[c];
          if (cs > 0.15) {
            const mt = Math.min(Kd - 1, Math.max(1, Math.round((Kd * colTop[c]) / Ztop))),
              r = Math.min(0.4, (cs * dts) / (6 * 3600));
            for (const f of [u, v]) {
              let s = 0,
                w = 0;
              for (let m = 0; m <= mt; m++) {
                s += f[m * N + c] * D.ds[m];
                w += D.ds[m];
              }
              s /= w;
              for (let m = 0; m <= mt; m++) f[m * N + c] += (s - f[m * N + c]) * r;
            }
          }
        }
        for (const [m, tau, rm] of sponge) {
          const r = 1 / (1 + dts / tau),
            r2 = 1 / (1 + dts / rm);
          for (let y = 0; y < H; y++) {
            let zu = 0;
            for (let x = 0; x < W; x++) zu += u[m * N + y * W + x];
            zu /= W;
            zu *= r2;
            for (let x = 0; x < W; x++) {
              const c = m * N + y * W + x;
              u[c] = zu + (u[c] - zu) * r;
              v[c] *= r;
            }
          }
        }
        // robustness guard: wind speeds beyond the numerical limit of the grid are damped (extreme planets, initial adjustment)
        for (let x = 0; x < NKd; x++) {
          const a = Math.abs(u[x]);
          if (a > uCap) u[x] *= uCap / a;
          const b = Math.abs(v[x]);
          if (b > uCap) v[x] *= uCap / b;
        }
      }
    }
    // ---- reference fields: column surface temperature, initial pressure and temperatures
    const TsCol = new Float64Array(N),
      cInit = clamp(Om / 7.29e-5, 0.12, 1);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x,
          o = sf.oc[i];
        TsCol[i] =
          st.Ts +
          (S.Teq(lat[y], lon(x), 0, P.radiation, 0.3) - st.Ts) * cInit -
          (1 - o) * Math.max(0, zsRel[i]) * Gam +
          o * sstA[i];
      }
    const smK = Float64Array.from(smD, (x) => Math.pow(x, kap)),
      piM = (m, ps) => smK[m] * Math.pow(ps / 1e5, kap);
    const T0 = new Float64Array(NKd),
      P0 = new Float64Array(N),
      thl = new Float32Array(NK),
      dth = new Float32Array(NK),
      qt = new Float32Array(NK);
    for (let i = 0; i < N; i++) {
      const Tb = TsCol[i] + Gam * Math.max(0, zsRel[i]) * 0.5;
      P0[i] = Math.log(st.P) - (g * zsRel[i]) / (Rd * Tb);
    }
    function columnInit() {
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x,
            ps = Math.exp(P0[i]),
            pk = Math.pow(ps / 1e5, kap);
          for (let k = 0; k < K; k++) {
            const j = k * N + i,
              T = S.Tref(TsCol[i], zk[k]) + fbm(geo(lat[y], lon(x)), 5, 3, st.seed + 71 + k) * 1.2,
              Ex = S.skap[k] * pk,
              fi = SP.fi(T),
              qs = S.qsat(T, sK[k] * ps, fi);
            thl[j] = T / Ex;
            qt[j] =
              st.kind === 'none'
                ? 0
                : SP.acid
                  ? T > SP.Tc + 15
                    ? SP.qDeep
                    : qs * 0.9
                  : SP.major
                    ? SP.major
                    : qs *
                      clamp(
                        (SP.id === 'H2O'
                          ? 0.38 + 0.47 * (sf.oc[i] ? 1 - 0.65 * sf.ice[i] : sf.soil[i])
                          : 0.75) -
                          (0.5 * zk[k]) / zTrop,
                        0.08,
                        0.88,
                      ) *
                      (zk[k] > zTrop ? 0.2 : 1);
          }
          for (let m = 0; m < Kd; m++) {
            let s = 0;
            for (let q = 0; q < per; q++) {
              const k = m * per + q;
              s += thl[k * N + i] * dsK[k];
            }
            T0[m * N + i] = (s / S.mW[m]) * piM(m, ps);
          }
        }
    }
    columnInit();
    // surface pressure such that the lowest layer starts at rest for any temperature field: grad ln ps = -alpha0 grad ln T0
    {
      let mean = 0,
        aw = 0;
      const al0 = D.alp[0],
        adj = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        adj[i] = -al0 * Math.log(T0[i]);
        const y = (i / W) | 0;
        mean += adj[i] * cosL[y];
        aw += cosL[y];
      }
      mean /= aw;
      for (let i = 0; i < N; i++) P0[i] += adj[i] - mean;
    }
    columnInit();
    // balanced zonal wind (gradient wind of the zonal-mean state) plus synoptic perturbations along the baroclinic zone
    const U0 = new Float64Array(NKd),
      V0 = new Float64Array(NKd);
    {
      const zmPhi = new Float64Array(H * Kd),
        zmT = new Float64Array(H * Kd),
        zmP = new Float64Array(H);
      for (let y = 0; y < H; y++) {
        let ap = 0;
        for (let x = 0; x < W; x++) ap += P0[y * W + x];
        zmP[y] = ap / W;
        for (let m = 0; m < Kd; m++) {
          let a = 0;
          for (let x = 0; x < W; x++) a += T0[m * N + y * W + x];
          zmT[y * Kd + m] = a / W;
        }
        let ph = 0;
        for (let m = 0; m < Kd; m++) {
          const t = zmT[y * Kd + m];
          zmPhi[y * Kd + m] = ph + D.alp[m] * Rd * t;
          ph += D.lnr[m] * Rd * t;
        }
      }
      const ug = new Float64Array(H * Kd);
      for (let y = 0; y < H - 1; y++) {
        const lf = lat[y] + PI / H / 2,
          f = 2 * Om * Math.sin(lf),
          tn = Math.tan(lf) / R;
        for (let m = 0; m < Kd; m++) {
          const Py =
              -(
                zmPhi[(y + 1) * Kd + m] -
                zmPhi[y * Kd + m] +
                Rd * 0.5 * (zmT[(y + 1) * Kd + m] + zmT[y * Kd + m]) * (zmP[y + 1] - zmP[y])
              ) /
              ((R * PI) / H),
            disc = f * f + 4 * tn * Py;
          let u =
            Math.abs(tn) > 1e-12
              ? disc >= 0
                ? (-f + Math.sign(f || 1) * Math.sqrt(disc)) / (2 * tn)
                : -f / (2 * tn)
              : Py / (f || 1e-5);
          if (!isFinite(u)) u = 0;
          u *= sm(0.05, 0.16, Math.abs(lf)) * mix(0.3, 1, sm(1e-5, 4e-5, Om));
          ug[y * Kd + m] = clamp(u, -uRef, uRef);
        }
      }
      if (!opts.rest)
        for (let y = 0; y < H; y++)
          for (let m = 0; m < Kd; m++) {
            const a = y > 0 ? ug[(y - 1) * Kd + m] : 0,
              b = y < H - 1 ? ug[y * Kd + m] : 0,
              u = 0.5 * (a + b);
            for (let x = 0; x < W; x++) U0[m * N + y * W + x] = u;
          }
      const kw = clamp(Math.round((PI2 * R * Math.cos(PI / 4)) / (3.5 * Math.max(300, st.LR) * 1000)), 3, 9),
        modes = [];
      for (const hs of [-1, 1])
        for (let k = Math.max(2, kw - 3); k <= kw + 4; k++)
          modes.push({
            hs,
            k,
            a: ((0.6 + 0.8 * rand()) * 2.4) / Math.sqrt(7),
            ph: rand() * PI2,
            tilt: 0.2 + 0.3 * rand(),
            lc: 0.6 + 0.35 * rand(),
          });
      for (let m = 0; m < Kd; m++)
        for (let y = 0; y < H; y++) {
          const la = lat[y];
          for (let x = 0; x < W; x++) {
            const lo = lon(x);
            let d = 0;
            for (const q of modes) {
              if (Math.sign(la) !== q.hs) continue;
              d +=
                q.a *
                Math.exp(-Math.pow((Math.abs(la) - q.lc) / 0.22, 2)) *
                Math.sin(q.k * lo + q.ph + q.tilt * m);
            }
            if (!opts.noPert) T0[m * N + y * W + x] += d + 0.8 * fbm(geo(la, lo), 6, 3, st.seed + 331 + m);
          }
        }
    }
    const thD = new Float64Array(NKd),
      Lc = new Float64Array(K);
    const pkA = new Float64Array(N);
    function layerTheta(T, Pl, out) {
      for (let i = 0; i < N; i++) pkA[i] = Math.exp(kap * (Pl[i] - 11.512925465)); /*(ps/1e5)^kappa*/
      for (let m = 0; m < Kd; m++) {
        const o = m * N,
          f = smK[m];
        for (let i = 0; i < N; i++) out[o + i] = T[o + i] / (f * pkA[i]);
      }
    }
    // ---- dry spin-up of the circulation on a coarser grid (baroclinic eddies need days to grow), then interpolation
    function spinup(days) {
      if (!(days > 0)) return;
      const Wc = W >= 256 ? W / 4 : W >= 128 ? W / 2 : W,
        Hc = Wc / 2,
        Nc = Wc * Hc,
        fac = W / Wc;
      const zc = new Float64Array(Nc),
        Teqc = new Float64Array(Nc * Kd),
        Tc0 = new Float64Array(Nc * Kd),
        Pc0 = new Float64Array(Nc),
        Uc = new Float64Array(Nc * Kd),
        cdc = new Float64Array(Nc);
      for (let y = 0; y < Hc; y++)
        for (let x = 0; x < Wc; x++) {
          let a = 0,
            pa = 0,
            cd = 0;
          const c = y * Wc + x;
          for (let dy = 0; dy < fac; dy++)
            for (let dx = 0; dx < fac; dx++) {
              const i = (y * fac + dy) * W + x * fac + dx;
              a += zsRel[i];
              pa += P0[i];
              cd += cdA[i];
            }
          zc[c] = a / (fac * fac);
          Pc0[c] = pa / (fac * fac);
          cdc[c] = cd / (fac * fac);
          for (let m = 0; m < Kd; m++) {
            let t = 0,
              u = 0;
            for (let dy = 0; dy < fac; dy++)
              for (let dx = 0; dx < fac; dx++) {
                const i = (y * fac + dy) * W + x * fac + dx;
                t += T0[m * N + i];
                u += U0[m * N + i];
              }
            Tc0[m * Nc + c] = t / (fac * fac);
            Uc[m * Nc + c] = u / (fac * fac);
          }
        }
      // relaxation target: the zonal-mean initial (radiative-convective reference) temperatures, without the perturbations
      for (let y = 0; y < Hc; y++)
        for (let m = 0; m < Kd; m++) {
          let a = 0;
          for (let x = 0; x < Wc; x++) a += Tc0[m * Nc + y * Wc + x];
          a /= Wc;
          for (let x = 0; x < Wc; x++) {
            const c = y * Wc + x;
            Teqc[m * Nc + c] = a + (Tc0[m * Nc + c] - a) * 0.0;
          }
        }
      for (let c = 0; c < Nc; c++) {
        /* terrain: keep the local deviation of the lowest layers */ for (let m = 0; m < Kd; m++)
          Teqc[m * Nc + c] = Teqc[m * Nc + c];
      }
      let Dc = null;
      Dc = createDynCore({
        W: Wc,
        H: Hc,
        Kd,
        R,
        g,
        Om,
        Rd,
        cp,
        sigH,
        zs: zc,
        Tr,
        dt: Math.min(1800, dt * fac),
        polarLat,
        post: (api, dts) => {
          const T1 = api.T,
            T0_ = api.TPrev;
          for (let m = 0; m < Kd; m++) {
            const kt = 1 / (Dc.sm[m] > 0.75 ? 2 * 86400 : S.tauT),
              f = 1 - Math.exp(-kt * dts);
            for (let c = 0; c < Nc; c++) {
              const x = m * Nc + c;
              T1[x] += (Teqc[x] - T1[x]) * f;
              T0_[x] += (Teqc[x] - T0_[x]) * f;
            }
          }
          for (const [u, v] of [
            [api.u, api.v],
            [api.uPrev, api.vPrev],
          ]) {
            for (let c = 0; c < Nc; c++) {
              const h0 = (Rd * T1[c] * lnr0) / g,
                y = (c / Wc) | 0,
                fr = 1 / (1 + ((cdc[c] * (Math.abs(u[c]) + Math.abs(v[c]) + 1)) / h0) * dts);
              u[c] *= fr;
              if (y < Hc - 1) v[c] *= fr;
              const rb = Math.min(0.5, dts / (12 * 3600));
              for (const ff of [u, v]) {
                const a = ff[c],
                  b = ff[Nc + c],
                  mm = (a * Dc.ds[0] + b * Dc.ds[1]) / (Dc.ds[0] + Dc.ds[1]);
                ff[c] += (mm - a) * rb;
                ff[Nc + c] += (mm - b) * rb;
              }
            }
            for (const [m, tau] of [
              [Kd - 1, 86400],
              [Kd - 2, 4 * 86400],
            ]) {
              const r = 1 / (1 + dts / tau);
              for (let y = 0; y < Hc; y++) {
                let zu = 0;
                for (let x = 0; x < Wc; x++) zu += u[m * Nc + y * Wc + x];
                zu /= Wc;
                for (let x = 0; x < Wc; x++) {
                  const c = m * Nc + y * Wc + x;
                  u[c] = zu + (u[c] - zu) * r;
                  v[c] *= r;
                }
              }
            }
            for (let x = 0; x < Nc * Kd; x++) {
              const a = Math.abs(u[x]);
              if (a > uCap) u[x] *= uCap / a;
              const b = Math.abs(v[x]);
              if (b > uCap) v[x] *= uCap / b;
            }
          }
        },
      });
      Dc.init(Tc0, Pc0, Uc);
      let tS = 0,
        dc = Dc.dt,
        ns = 0;
      const dc0 = dc;
      while (tS < days * 86400) {
        if (ns % 6 === 0) {
          const cr = Dc.courant();
          if (cr > 0.7 && dc > 150) {
            dc /= 2;
            Dc.setDt(dc);
          } else if (cr < 0.28 && dc < dc0) {
            dc *= 2;
            Dc.setDt(dc);
          }
        }
        Dc.step();
        tS += dc;
        ns++;
        if (ns % 24 === 0) {
          let bad = false;
          for (let x = 0; x < Nc; x += 7)
            if (!isFinite(Dc.P[x])) {
              bad = true;
              break;
            }
          if (bad) {
            Dc.init(Tc0, Pc0, Uc);
            dc = dc0 / 2;
            Dc.setDt(dc);
            tS = 0;
            if (dc < 150) break;
          }
        }
      }
      const uc = new Float64Array(Nc * Kd),
        vc = new Float64Array(Nc * Kd);
      Dc.centreWinds(uc, vc);
      const bil = (f, o, xf, yf) => {
        xf = ((xf % Wc) + Wc) % Wc;
        yf = clamp(yf, 0, Hc - 1);
        const x0 = Math.floor(xf),
          y0 = Math.floor(yf),
          fx = xf - x0,
          fy = yf - y0,
          x1 = (x0 + 1) % Wc,
          y1 = Math.min(Hc - 1, y0 + 1);
        return mix(
          mix(f[o + y0 * Wc + x0], f[o + y0 * Wc + x1], fx),
          mix(f[o + y1 * Wc + x0], f[o + y1 * Wc + x1], fx),
          fy,
        );
      };
      const Tn = new Float64Array(NKd),
        Pn = new Float64Array(N),
        uC = new Float64Array(NKd),
        vC = new Float64Array(NKd),
        Un = new Float64Array(NKd),
        Vn = new Float64Array(NKd);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x,
            xf = (x + 0.5) / fac - 0.5,
            yf = (y + 0.5) / fac - 0.5;
          for (let m = 0; m < Kd; m++) {
            Tn[m * N + i] =
              bil(Dc.T, m * Nc, xf, yf) + (T0[m * N + i] - bil(Tc0, m * Nc, xf, yf)) * (m < 2 ? 1 : 0);
            uC[m * N + i] = bil(uc, m * Nc, xf, yf);
            vC[m * N + i] = bil(vc, m * Nc, xf, yf);
          }
          Pn[i] = bil(Dc.P, 0, xf, yf) + (g * (bil(zc, 0, xf, yf) - zsRel[i])) / (Rd * Tn[i]);
        }
      for (let m = 0; m < Kd; m++)
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const c = m * N + y * W + x;
            Un[c] = 0.5 * (uC[c] + uC[m * N + y * W + ((x + 1) % W)]);
            Vn[c] = y < H - 1 ? 0.5 * (vC[c] + vC[c + W]) : 0;
          }
      D.init(Tn, Pn, Un, Vn);
    }
    D.init(T0, P0, U0, V0);
    if (opts.spinupDays !== 0) spinup(opts.spinupDays || 10);
    // the fine-scale column structure is kept as deviation from the (initial) layer means
    {
      const thD0 = new Float64Array(NKd);
      layerTheta(T0, P0, thD0);
      for (let i = 0; i < N; i++) {
        S.Lprof(thD0, i, N, Lc, 0, 1);
        for (let k = 0; k < K; k++) dth[k * N + i] = thl[k * N + i] - Lc[k];
      }
    }
    layerTheta(D.T, D.P, thD);
    // ---- physics bands (in-process by default; the viewer passes worker executors)
    const nb = opts.bands || 1,
      bands = [];
    for (let b = 0; b < nb; b++)
      bands.push({ y0: Math.floor((b * H) / nb), y1: Math.floor(((b + 1) * H) / nb) });
    const bandSF = (b) => {
      const o = {};
      for (const k of ['zs', 'oc', 'soil', 'ice', 'z0', 'sstA', 'kLf'])
        o[k] = sfull[k].slice(b.y0 * W, b.y1 * W);
      return o;
    };
    let exec = opts.exec;
    if (!exec) {
      const local = bands.map((b) => wxBand(S, bandSF(b), b.y0, b.y1));
      exec = (bi, msg) => Promise.resolve(local[bi].run(msg));
      exec.local = local;
    }
    // ---- dynamics diagnostics on the fine levels
    const uL = new Float64Array(NKd),
      vL = new Float64Array(NKd),
      uLp = new Float64Array(NKd),
      vLp = new Float64Array(NKd),
      sdo = new Float64Array(N * (Kd + 1)),
      sdp = new Float64Array(N * (Kd + 1)),
      ompL = new Float64Array(NKd);
    const uF = new Float32Array(NK),
      vF = new Float32Array(NK),
      kdF = new Float32Array(NK),
      wF = new Float32Array(NK),
      w500 = new Float32Array(N);
    const zm0 = ((Rd * st.Ts) / g) * Math.log(1 / smD[0]);
    let sdpValid = false;
    const qm = new Int32Array(K + 1),
      qr = new Float64Array(K + 1);
    for (let q = 0; q <= K; q++) {
      qm[q] = Math.min(Kd - 1, Math.floor(q / per));
      qr[q] = q / per - qm[q];
    }
    const fuK = new Float64Array(N * per);
    let fuInit = false;
    function fineWinds() {
      D.centreWinds(uL, vL);
      D.vertical(sdo, ompL);
      if (!sdpValid) sdp.set(sdo);
      if (!fuInit) {
        fuInit = true;
        for (let i = 0; i < N; i++) {
          const z0 = Math.max(1e-4, sf.z0[i]);
          for (let k = 0; k < per; k++)
            fuK[i * per + k] =
              zk[k] < zm0 ? clamp(Math.log(Math.max(zk[k], 2 * z0) / z0) / Math.log(zm0 / z0), 0.15, 1) : 1;
        }
      }
      const T = D.T;
      for (let k = 0; k < K; k++) {
        const a = S.kA[k],
          b = S.wB[k],
          oa = a * N,
          ob = (a + 1) * N,
          o = k * N,
          ik = 1 / dsK[k],
          m0 = qm[k],
          r0 = qr[k],
          m1 = qm[k + 1],
          r1 = qr[k + 1],
          fk = k < per;
        for (let i = 0; i < N; i++) {
          const ua = uL[oa + i] + uLp[oa + i],
            ub = uL[ob + i] + uLp[ob + i],
            va = vL[oa + i] + vLp[oa + i],
            vb = vL[ob + i] + vLp[ob + i],
            fu = fk ? fuK[i * per + k] : 1;
          uF[o + i] = 0.5 * (ua + (ub - ua) * b) * fu;
          vF[o + i] = 0.5 * (va + (vb - va) * b) * fu;
          const s0 =
              sdo[m0 * N + i] +
              (sdo[(m0 + 1) * N + i] - sdo[m0 * N + i]) * r0 +
              sdp[m0 * N + i] +
              (sdp[(m0 + 1) * N + i] - sdp[m0 * N + i]) * r0,
            s1 =
              sdo[m1 * N + i] +
              (sdo[(m1 + 1) * N + i] - sdo[m1 * N + i]) * r1 +
              sdp[m1 * N + i] +
              (sdp[(m1 + 1) * N + i] - sdp[m1 * N + i]) * r1;
          kdF[o + i] = -0.25 * (s0 + s1) * ik;
          const om = ompL[oa + i] + (ompL[ob + i] - ompL[oa + i]) * b,
            Tk = T[oa + i] + (T[ob + i] - T[oa + i]) * b;
          wF[o + i] = (-om * Rd * Tk) / g;
        }
      }
      w500.fill(0);
      let ww = 0;
      for (let m = 0; m < Kd; m++)
        if (smD[m] > 0.35 && smD[m] < 0.75) {
          const o = m * N,
            d = D.ds[m];
          ww += d;
          for (let i = 0; i < N; i++) w500[i] += ((-ompL[o + i] * Rd * T[o + i]) / g) * d;
        }
      if (ww > 0) for (let i = 0; i < N; i++) w500[i] /= ww;
      sdp.set(sdo);
      sdpValid = true;
      uLp.set(uL);
      vLp.set(vL);
    }
    D.centreWinds(uLp, vLp);
    // ---- one coupled step
    let time = 0,
      lastSnap = null,
      stepN = 0,
      spinT = 0,
      dbg3 = false;
    const dt0 = dt;
    const prof = { dyn: 0, phys: 0, coup: 0 },
      dTadd = new Float64Array(NKd);
    const windScale = clamp(Math.floor(240 / uRef) / 2, 0.5, 2);
    async function step(snap) {
      let t0 = performance.now();
      // adaptive time step: halve when the flow approaches the stability limit, recover slowly when it calms down
      if (stepN % 6 === 0) {
        const cr = D.courant();
        if (cr > 0.9 && dt > 150) {
          dt /= 2;
          D.setDt(dt);
        } else if (cr < 0.4 && dt < dt0) {
          dt *= 2;
          D.setDt(dt);
        }
      }
      D.step();
      fineWinds();
      layerTheta(D.T, D.P, thD);
      let t1 = performance.now();
      prof.dyn += t1 - t0;
      const psA = new Float64Array(N);
      for (let i = 0; i < N; i++) psA[i] = Math.exp(D.P[i]);
      const dbgT0 = S.Ttp * 0.85,
        dbgTs = Math.max(40, st.Ts + S.dTeq * 0.6 - dbgT0),
        dbgW = 60;
      const cut = (f, K2, a0, a1) => {
        const n = (a1 - a0) * W,
          o = new Float32Array(K2 * n);
        for (let k = 0; k < K2; k++) o.set(f.subarray(k * N + a0 * W, k * N + a1 * W), k * n);
        return o;
      };
      const jobs = bands.map((b, bi) => {
        const yh0 = Math.max(0, b.y0 - 2),
          yh1 = Math.min(H, b.y1 + 2);
        return exec(bi, {
          t: time,
          dt,
          ps: psA.slice(b.y0 * W, b.y1 * W),
          thD: cut(thD, Kd, b.y0, b.y1),
          u: cut(uF, K, b.y0, b.y1),
          v: cut(vF, K, b.y0, b.y1),
          kd: cut(kdF, K, b.y0, b.y1),
          w500: w500.slice(b.y0 * W, b.y1 * W),
          dth: cut(dth, K, yh0, yh1),
          qt: cut(qt, K, yh0, yh1),
          yh0,
          yh1,
          snap,
          params: P,
          windScale,
          dbg3: snap && dbg3,
          dbgT0,
          dbgTs,
          dbgW,
          wF: snap && dbg3 ? cut(wF, K, b.y0, b.y1) : null,
        });
      });
      const res = await Promise.all(jobs);
      let t2 = performance.now();
      prof.phys += t2 - t1;
      dTadd.fill(0);
      for (const r of res) {
        const n = (r.y1 - r.y0) * W;
        for (let k = 0; k < K; k++) {
          dth.set(r.dth.subarray(k * n, (k + 1) * n), k * N + r.y0 * W);
          qt.set(r.qt.subarray(k * n, (k + 1) * n), k * N + r.y0 * W);
        }
        for (let m = 0; m < Kd; m++)
          for (let q = 0; q < n; q++) {
            const i = r.y0 * W + q;
            dTadd[m * N + i] = r.Q[m * n + q] * piM(m, psA[i]);
          }
        convS.set(r.convS, r.y0 * W);
        colTop.set(r.colTop, r.y0 * W);
        colBase.set(r.colBase, r.y0 * W);
        prec.set(r.prec, r.y0 * W);
        Tsurf.set(r.Tsurf, r.y0 * W);
      }
      D.addT(dTadd);
      time += dt;
      stepN++;
      if (snap) lastSnap = assemble(res);
      prof.coup += performance.now() - t2;
      return snap ? lastSnap : null;
    }
    // ---- snapshot: band rows + dynamics diagnostics (sea-level pressure, fronts, jet, pressure centres)
    function assemble(res) {
      const atm = new Float32Array(NK * 4),
        cvx = new Float32Array(NK * 4),
        vol = new Uint8Array(NK * 4),
        wind = new Uint8Array(NK * 4),
        dbgv = dbg3 ? new Uint8Array(NK * 4) : null,
        f2 = {};
      for (const k of ['map', 'upper', 'mid', 'climate', 'diagnostics', 'phys', 'phys2'])
        f2[k] = new Float32Array(N * 4);
      let cloudy = 0,
        minB = 1e9,
        maxT = 0,
        covS = 0;
      for (const r of res) {
        const s = r.snap,
          n = (r.y1 - r.y0) * W;
        for (let k = 0; k < K; k++) {
          atm.set(s.atm.subarray(k * n * 4, (k + 1) * n * 4), (k * N + r.y0 * W) * 4);
          cvx.set(s.cvx.subarray(k * n * 4, (k + 1) * n * 4), (k * N + r.y0 * W) * 4);
          vol.set(s.vol.subarray(k * n * 4, (k + 1) * n * 4), (k * N + r.y0 * W) * 4);
          wind.set(s.wind.subarray(k * n * 4, (k + 1) * n * 4), (k * N + r.y0 * W) * 4);
          if (dbgv && s.dbg) dbgv.set(s.dbg.subarray(k * n * 4, (k + 1) * n * 4), (k * N + r.y0 * W) * 4);
        }
        for (const k in f2) f2[k].set(s[k], r.y0 * W * 4);
        cloudy += s.cloudy;
        minB = Math.min(minB, s.minB);
        maxT = Math.max(maxT, s.maxT);
      }
      if (!cloudy) {
        minB = 0;
        maxT = 0;
      }
      {
        let aw = 0;
        for (let y = 0; y < H; y++) {
          const c = cosL[y];
          for (let x = 0; x < W; x++) {
            covS += f2.map[(y * W + x) * 4 + 3] * c;
            aw += c;
          }
        }
        covS /= aw;
      }
      const dyn = new Float32Array(N * 4),
        dyn2 = new Float32Array(N * 4),
        slp = new Float32Array(N);
      const near = (t) => {
          let b = 0,
            d = 9;
          for (let m = 0; m < Kd; m++) {
            const q = Math.abs(smD[m] - t);
            if (q < d) {
              d = q;
              b = m;
            }
          }
          return b;
        },
        mJ = near(0.25),
        m85 = near(0.85);
      for (let i = 0; i < N; i++) {
        const ps = Math.exp(D.P[i]),
          z = zsRel[i];
        slp[i] = (ps * Math.exp((g * z) / (Rd * (D.T[i] + Gam * Math.max(0, z) * 0.5)))) / 100;
        dyn[i * 4] = slp[i];
        dyn[i * 4 + 1] = D.T[m85 * N + i];
        dyn[i * 4 + 2] = Math.hypot(uL[mJ * N + i], vL[mJ * N + i]);
        dyn[i * 4 + 3] = w500[i] * 100;
      }
      // thermal front parameter on the lower-tropospheric potential temperature; sign: cold (-) / warm (+) advection
      const th = new Float64Array(N),
        gx = new Float64Array(N),
        gy = new Float64Array(N),
        gm = new Float64Array(N);
      for (let i = 0; i < N; i++) th[i] = thD[m85 * N + i];
      const dX = (y) => ((2 * PI2) / W) * R * cosL[y],
        dY = (PI / H) * R;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x,
            e = y * W + ((x + 1) % W),
            w = y * W + ((x - 1 + W) % W),
            n = y < H - 1 ? i + W : i,
            s = y > 0 ? i - W : i;
          gx[i] = (th[e] - th[w]) / dX(y);
          gy[i] = (th[n] - th[s]) / (((n - s) / W) * dY);
          gm[i] = Math.hypot(gx[i], gy[i]);
        }
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x,
            e = y * W + ((x + 1) % W),
            w = y * W + ((x - 1 + W) % W),
            n = y < H - 1 ? i + W : i,
            s = y > 0 ? i - W : i,
            gmx = (gm[e] - gm[w]) / dX(y),
            gmy = (gm[n] - gm[s]) / (((n - s) / W) * dY),
            tfp = -(gmx * gx[i] + gmy * gy[i]) / Math.max(1e-12, gm[i]),
            adv = -(uL[m85 * N + i] * gx[i] + vL[m85 * N + i] * gy[i]);
          dyn2[i * 4] = Math.max(0, tfp) * 1e10 * (adv < 0 ? -1 : 1) * (gm[i] * 1e5 > 0.5 ? 1 : 0);
          dyn2[i * 4 + 1] = gm[i] * 1e5;
          dyn2[i * 4 + 2] = Math.hypot(uF[i], vF[i]);
          dyn2[i * 4 + 3] = w500[i];
        }
      // pressure centres: local extrema of sea-level pressure (radius ~1200 km) with a minimum depth
      const centres = [],
        rr = Math.max(2, Math.round(1200e3 / ((PI * R) / H)));
      for (let y = 2; y < H - 2; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x,
            v = slp[i];
          let mx = true,
            mn = true,
            avg = 0,
            n = 0;
          for (let dy = -rr; dy <= rr && (mx || mn); dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= H) continue;
            const rx = Math.min(W / 2, Math.ceil(rr / Math.max(0.15, cosL[yy])));
            for (let dx = -rx; dx <= rx; dx++) {
              if (!dx && !dy) continue;
              const q = slp[yy * W + ((x + dx + W * 4) % W)];
              if (q >= v) mx = false;
              if (q <= v) mn = false;
              avg += q;
              n++;
            }
          }
          if ((mx || mn) && n) {
            avg /= n;
            if (Math.abs(v - avg) > 2.5)
              centres.push({ la: lat[y], lo: lon(x), type: mn ? 'T' : 'H', hPa: Math.round(v) });
          }
        }
      const stats = {
        version: '5.0',
        state: time < spinT ? 'spinup' : 'ready',
        kind: st.kind === 'none' ? 'dry' : st.kind,
        model:
          'WetterSim 5: Primitivgleichungen (semi-implizit, ' +
          Kd +
          ' Schichten) + feuchte Säulenphysik (' +
          K +
          ' Stufen) auf ' +
          W +
          '×' +
          H,
        cloudKind: st.cloudKind,
        species: SP.id,
        levels: K,
        layers: Kd,
        columns: N,
        grid: [W, H],
        dxKm: Math.round(dxEq / 1000),
        dtS: dt,
        modelTopKm: +(Ztop / 1000).toFixed(1),
        tropopauseKm: +st.zTrop.toFixed(1),
        rossbyRadiusKm: Math.round(st.LR),
        gravityWaveSpeeds: D.modes.slice(0, 3).map((x) => Math.round(x)),
        simulatedHours: +(time / 3600).toFixed(1),
        cloudFraction: covS,
        quality: env.quality || 'balanced',
        shellKm: [Math.max(0, minB - 0.05), maxT + 0.3],
        haze: st.haze.kind,
        live: true,
        pressureCentres: centres.length,
        radiativeTimeDays: +(S.tauRad / 86400).toFixed(1),
        dayNightForcing: +S.fd.toFixed(2),
        msPerStep: {
          dyn: +(prof.dyn / Math.max(1, stepN)).toFixed(1),
          phys: +(prof.phys / Math.max(1, stepN)).toFixed(1),
        },
      };
      return {
        w: W,
        h: H,
        k: K,
        ...f2,
        dyn,
        dyn2,
        vol,
        wind,
        atm,
        cvx,
        dbg3: dbgv,
        centres,
        model: {
          K,
          Kd,
          ztopKm: Ztop / 1000,
          gam: S.GAM,
          lwcMax: SP.lwcMax,
          iwcMax: SP.iwcMax,
          kL: SP.kL,
          kI: SP.kI,
          species: SP.id,
          timeS: time,
          dt,
          sunLon: S.sunLon(time),
          solarDayS: S.Psol,
          locked: S.locked,
          windScale,
          dbg: { T0: dbgT0v, Ts: dbgTsv, W: 60 },
          zTropKm: zTrop / 1000,
          sat: { ...satP, rhCrit: P.rhCrit || 1 },
        },
        stats,
      };
    }
    const satP = {
      mode:
        st.kind === 'water'
          ? 0
          : st.kind === 'methane'
            ? 1
            : st.kind === 'acid'
              ? 2
              : st.kind === 'co2'
                ? 3
                : 4,
      eps: S.eps,
      rc0: SP.rc ? SP.rc[0] : 0.8,
      rc1: SP.rc ? SP.rc[1] : 0.7,
      fiA: SP.id === 'H2O' ? 271 : SP.id === 'CH4' ? 92 : SP.acid ? -1 : 1e3,
      fiB: SP.id === 'H2O' ? 240 : SP.id === 'CH4' ? 88 : SP.acid ? -2 : 999,
      Lrv: SP.acid ? 7075 : (SP.Lv * SP.Mc) / 8.314,
      qDeep: SP.qDeep || 0,
      Tc: SP.Tc || 0,
      Lv: SP.Lv,
      Ls: SP.Ls,
      cp: S.cp,
      Rd: S.Rd,
      g: S.g,
    };
    const dbgT0v = S.Ttp * 0.85,
      dbgTsv = Math.max(40, st.Ts + S.dTeq * 0.6 - dbgT0v);
    const surfTex = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      surfTex[i * 4] = sf.z0[i];
      surfTex[i * 4 + 1] = sf.alb[i];
      surfTex[i * 4 + 2] = sf.soil[i];
      surfTex[i * 4 + 3] = sf.aer[i];
    }
    // ---- column of the current state for the local cloud model (absolute heights, temperature, vapour, wind, pressure)
    function column(la, lo) {
      const y = clamp(Math.round((la / PI + 0.5) * H - 0.5), 0, H - 1),
        x = ((Math.round((lo / PI2 + 0.5) * W - 0.5) % W) + W) % W,
        i = y * W + x,
        ps = Math.exp(D.P[i]),
        pk = Math.pow(ps / 1e5, kap);
      const thL = new Float64Array(Kd);
      for (let m = 0; m < Kd; m++) thL[m] = thD[m * N + i];
      S.Lprof(thL, 0, 1, Lc, 0, 1);
      const z = [],
        T = [],
        qv = [],
        u = [],
        v = [],
        p = [];
      for (let k = 0; k < K; k++) {
        const j = k * N + i,
          pr = sK[k] * ps,
          th = Lc[k] + dth[j];
        z.push(sf.zs[i] + zk[k]);
        p.push(pr);
        T.push(th * S.skap[k] * pk);
        qv.push(Math.max(0, qt[j]));
        u.push(uF[j]);
        v.push(vF[j]);
      }
      return {
        z,
        T,
        qv,
        u,
        v,
        p,
        ps,
        zs: sf.zs[i],
        Tsurf: Tsurf[i],
        soil: sf.soil[i],
        alb: sf.alb[i],
        ocean: sf.oc[i],
        ice: sf.ice[i],
        diurnalAmp: S.diurnalAmp,
        g,
        Rd,
        cp,
        kind: st.kind,
        Lv: SP.Lv,
        Mc: SP.Mc,
        time,
        sunLon: S.sunLon(time),
        zTrop: zTrop,
        datum: DAT,
      };
    }
    return {
      S,
      D,
      step,
      column,
      envLite: { W, H, K, Kd, itcz: env.itcz, datum: env.datum },
      get time() {
        return time;
      },
      get dt() {
        return dt;
      },
      live: true,
      prof,
      surfTex,
      bands,
      K,
      Kd,
      bandSF,
      async run(n) {
        for (let s = 0; s < n; s++) await step(false);
      },
      async snapshot() {
        return await step(true);
      },
      setParams(o) {
        P = Object.assign({}, WX_PARAMS, o || {});
      },
      get params() {
        return P;
      },
      setDbg3(v) {
        dbg3 = !!v;
      },
      async spin(n) {
        spinT = n * dt;
        for (let s = 0; s < n; s++) await step(s === n - 1);
        return lastSnap;
      },
      probe(x, y) {
        if (!exec.local) return null;
        const b = bands.findIndex((b) => y >= b.y0 && y < b.y1);
        return exec.local[b].probe((y - bands[b].y0) * W + x);
      },
      get solarDayS() {
        return S.Psol;
      },
      get locked() {
        return S.locked;
      },
    };
  }
  function build(p, options = {}) {
    const started = performance.now(),
      w = options.width || 512,
      h = w / 2,
      n = w * h,
      st = state(p);
    const map = new Float32Array(n * 4),
      upper = new Float32Array(n * 4),
      climate = new Float32Array(n * 4),
      diagnostics = new Float32Array(n * 4),
      mid = new Float32Array(n * 4);
    const rand = C.random(st.seed + 482903),
      season = rand() * 2 - 1,
      itcz = clamp(((st.tilt * PI) / 180) * 0.35 * season, -0.35, 0.35);
    // coarse terrain/ocean grid from the same planet authority the viewer renders
    const cw = 256,
      ch = 128,
      hgt = new Float32Array(cw * ch),
      ocean = new Float32Array(cw * ch),
      moist = new Float32Array(cw * ch);
    let sea = 0,
      planet = null;
    try {
      planet = C.createPlanet(p);
      sea = +planet.profile.seaLevelM || 0;
    } catch (e) {
      planet = null;
    }
    const wetWorld = (st.liquid === 'water' || st.liquid === 'methane') && st.gel > 0;
    for (let y = 0; y < ch; y++)
      for (let xx = 0; xx < cw; xx++) {
        const i = y * cw + xx,
          la = ((y + 0.5) / ch - 0.5) * PI,
          lo = ((xx + 0.5) / cw - 0.5) * 2 * PI;
        let hm = 0;
        if (planet) {
          try {
            hm = planet.height(geo(la, lo));
          } catch (e) {
            hm = 0;
          }
        }
        hgt[i] = hm;
        ocean[i] = wetWorld && (options.forceOcean || hm < sea) ? 1 : 0;
        moist[i] = ocean[i];
      }
    const sref = new Float32Array(cw * ch);
    for (let i = 0; i < cw * ch; i++) sref[i] = Math.max(hgt[i], wetWorld ? sea : -1e9) / 1000;
    {
      const t = sref.slice();
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          let a = 0,
            n = 0;
          for (let dy = -2; dy <= 2; dy++)
            for (let dx = -2; dx <= 2; dx++) {
              const yy = Math.min(ch - 1, Math.max(0, y + dy)),
                xx = (x + dx + cw) % cw;
              a += t[yy * cw + xx];
              n++;
            }
          sref[y * cw + x] = Math.max(t[y * cw + x], a / n);
        }
    }
    // zonal wind sign by cell (surface trades/westerlies); slow rotators superrotate at cloud level
    const zonal = (la) => {
      const xc = Math.abs(la - itcz) / st.cellW,
        k = Math.floor(xc);
      return (k % 2 === 0 ? -1 : 1) * Math.sin(PI * (xc - k));
    };
    // moisture: advect from oceans downwind and decay inland; mountains wring moisture out
    if (wetWorld) {
      for (let it = 0; it < 40; it++) {
        const nx = moist.slice();
        for (let y = 0; y < ch; y++) {
          const la = ((y + 0.5) / ch - 0.5) * PI,
            u = st.cells > 1 ? zonal(la) : 1,
            du = u >= 0 ? -1 : 1;
          for (let xx = 0; xx < cw; xx++) {
            const i = y * cw + xx;
            if (ocean[i]) continue;
            const up = y * cw + ((xx + du + cw) % cw),
              side = Math.max(moist[Math.max(0, y - 1) * cw + xx], moist[Math.min(ch - 1, y + 1) * cw + xx]),
              rise = Math.max(0, hgt[i] - hgt[up]) / 1000;
            nx[i] = Math.max(moist[i], moist[up] * (0.93 - rise * 0.25), side * 0.86);
          }
        }
        moist.set(nx);
      }
    } else if (st.kind !== 'none') moist.fill(st.kind === 'acid' ? 1 : 0.35);
    const at = (f, la, lo) => {
      const xx = ((lo / (2 * PI) + 0.5) * cw - 0.5 + cw) % cw,
        yy = clamp((la / PI + 0.5) * ch - 0.5, 0, ch - 1),
        x0 = Math.floor(xx),
        y0 = Math.floor(yy),
        fx = xx - x0,
        fy = yy - y0,
        x1 = (x0 + 1) % cw,
        y1 = Math.min(ch - 1, y0 + 1);
      return mix(mix(f[y0 * cw + x0], f[y0 * cw + x1], fx), mix(f[y1 * cw + x0], f[y1 * cw + x1], fx), fy);
    };
    // surface reference (km): local surface (terrain or liquid surface), dilated so cloud bases clear nearby high ground
    const srefMax = new Float32Array(cw * ch);
    for (let y = 0; y < ch; y++)
      for (let x = 0; x < cw; x++) {
        let m = -1e9;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const yy = Math.min(ch - 1, Math.max(0, y + dy)),
              xx = (x + dx + cw) % cw;
            m = Math.max(m, hgt[yy * cw + xx]);
          }
        srefMax[y * cw + x] = Math.max(m, wetWorld ? sea : -1e9, 0) / 1000;
      }
    if (st.P >= 50 && !options.legacy) {
      // WetterSim 5: surface boundary conditions on the model grid from the planet's regions and biomes
      const q = options.quality || 'balanced',
        dxT = q === 'eco' ? 400e3 : q === 'high' ? 150e3 : 260e3,
        W = options.cols || clamp(Math.pow(2, Math.round(Math.log2((2 * PI * st.R) / dxT))), 64, 256),
        H = W / 2,
        N = W * H,
        datum = wetWorld ? sea : 0;
      const zs = new Float32Array(N),
        oc = new Float32Array(N),
        soil = new Float32Array(N),
        ice = new Float32Array(N),
        alb = new Float32Array(N),
        z0 = new Float32Array(N),
        aer = new Float32Array(N),
        kLf = new Float32Array(N),
        zstd = new Float32Array(N);
      const SOIL = {
        ExposedBedrock: 0.25,
        FracturedRock: 0.25,
        TalusSlope: 0.2,
        RegolithPlain: 0.2,
        MineralSedimentPlain: 0.45,
        OrganicSedimentPlain: 0.7,
        DuneField: 0.05,
        ChannelBed: 0.7,
        ShoreDeposit: 0.8,
        SubmergedFloor: 1,
        FreshLava: 0.1,
        WeatheredBasalt: 0.35,
        CraterEjecta: 0.2,
        ImpactBasinFloor: 0.35,
        FrostedGround: 0.5,
        IceSheet: 0.3,
        BrokenIce: 0.3,
        VolatileIcePlain: 0.3,
        DryCanyonFloor: 0.1,
        WetValleyFloor: 0.85,
        AridCliff: 0.1,
        ColdShadowSlope: 0.3,
        AlpineRock: 0.3,
        HydrothermalSurface: 0.9,
        DesertPavement: 0.08,
        SaltPan: 0.15,
        LakeBed: 0.9,
        FloodPlain: 0.85,
        AlluvialFan: 0.25,
        WeatheredSoil: 0.65,
        Laterite: 0.6,
        SemiAridSoil: 0.3,
        LoessPlain: 0.45,
        PatternedGround: 0.7,
        Moraine: 0.35,
        SnowField: 0.4,
        BlockField: 0.2,
        MudFlat: 0.95,
        AshPlain: 0.55,
        BakedPlain: 0.02,
      };
      const Z0 = {
        DuneField: 0.003,
        MineralSedimentPlain: 0.03,
        OrganicSedimentPlain: 0.05,
        RegolithPlain: 0.01,
        ChannelBed: 0.05,
        ShoreDeposit: 0.01,
        FreshLava: 0.15,
        WeatheredBasalt: 0.08,
        ExposedBedrock: 0.1,
        FracturedRock: 0.15,
        TalusSlope: 0.2,
        AridCliff: 0.3,
        AlpineRock: 0.3,
        IceSheet: 0.001,
        BrokenIce: 0.02,
        VolatileIcePlain: 0.001,
        FrostedGround: 0.01,
        DesertPavement: 0.01,
        SaltPan: 0.001,
        LakeBed: 0.01,
        FloodPlain: 0.03,
        AlluvialFan: 0.05,
        WeatheredSoil: 0.03,
        Laterite: 0.03,
        SemiAridSoil: 0.03,
        LoessPlain: 0.02,
        PatternedGround: 0.02,
        Moraine: 0.15,
        SnowField: 0.002,
        BlockField: 0.2,
        MudFlat: 0.003,
        AshPlain: 0.03,
        BakedPlain: 0.02,
      };
      const ICE = {
        IceSheet: 1,
        BrokenIce: 0.9,
        VolatileIcePlain: 1,
        FrostedGround: 0.6,
        ColdShadowSlope: 0.3,
        SnowField: 0.9,
      };
      const DUST = {
          DuneField: 1,
          MineralSedimentPlain: 0.5,
          RegolithPlain: 0.6,
          DryCanyonFloor: 0.7,
          AridCliff: 0.3,
          DesertPavement: 0.4,
          SaltPan: 0.8,
          LoessPlain: 0.7,
          SemiAridSoil: 0.5,
          BakedPlain: 0.6,
        },
        SULF = { FreshLava: 1, HydrothermalSurface: 1, WeatheredBasalt: 0.25 };
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = y * W + x,
            la = ((y + 0.5) / H - 0.5) * PI,
            lo = ((x + 0.5) / W - 0.5) * 2 * PI,
            d = geo(la, lo);
          let s = null;
          if (planet) {
            try {
              s = planet.sample(d);
            } catch (e) {
              s = null;
            }
          }
          const hm = s ? +s.heightM || 0 : 0;
          zs[i] = wetWorld ? Math.max(hm, sea) : hm;
          oc[i] = wetWorld && (options.forceOcean || hm < sea) ? 1 : 0;
          const wts = (s && s.regionBiome && s.regionBiome.weights) || [{ id: 'RegolithPlain', weight: 1 }];
          let so = 0,
            zz = 0,
            ic = 0,
            du = 0,
            su = 0;
          for (const b of wts) {
            so += b.weight * (SOIL[b.id] ?? 0.3);
            zz += b.weight * Math.log(Z0[b.id] ?? 0.05);
            ic += b.weight * (ICE[b.id] || 0);
            du += b.weight * (DUST[b.id] || 0);
            su += b.weight * (SULF[b.id] || 0);
          }
          {
            const lf = s && s.regionBiome && s.regionBiome.life;
            if (lf && lf.cover > 0) {
              const zl = Math.log(lf.tree * 1.0 + lf.shrub * 0.25 + lf.grass * 0.04 + lf.moss * 0.01 + 1e-3);
              zz = zz * (1 - lf.cover) + zl * lf.cover;
              so = Math.min(1, so + lf.cover * 0.3);
              du *= 1 - lf.cover;
            }
          }
          const col = (s && s.color) || [0.2, 0.2, 0.2],
            lum = 0.2126 * col[0] + 0.7152 * col[1] + 0.0722 * col[2],
            mtn = s ? +s.regionMountainShare || 0 : 0;
          soil[i] = oc[i] ? 1 : clamp(so);
          ice[i] = clamp(ic);
          z0[i] = oc[i] ? 2e-4 : Math.exp(zz) * (1 + 3 * mtn);
          alb[i] = oc[i] ? 0.06 : clamp(lum * 1.1, 0.03, 0.9);
          aer[i] = oc[i] ? 0.3 : clamp(du * (1 - soil[i]) + su * 0.8);
          // droplet number from the aerosol regime: continental and volcanic air -> more, smaller droplets (k ~ N^(1/3))
          kLf[i] = (oc[i] ? 0.86 : 1.12 + 0.12 * du) + 0.25 * su;
        }
      // sea ice where the climatological surface is below freezing; coastal moisture for wet worlds; smoothed orography
      for (let y = 0; y < H; y++) {
        const la = ((y + 0.5) / H - 0.5) * PI,
          sl = Math.sin(la - itcz),
          Tl = st.Ts + (st.dT * (1 - 3 * sl * sl)) / 3;
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          if (oc[i] && Tl < (st.liquid === 'methane' ? 90 : 271)) {
            ice[i] = Math.max(ice[i], sm(271, 262, Tl));
            if (ice[i] > 0.5) {
              alb[i] = 0.55;
              z0[i] = 0.001;
            }
          }
        }
      }
      if (wetWorld) {
        let cm = Float32Array.from(oc);
        for (let it = 0; it < 5; it++) {
          const t = cm.slice();
          for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++) {
              let a = 0;
              for (let dy = -1; dy <= 1; dy++)
                for (let dx = -1; dx <= 1; dx++)
                  a += t[Math.min(H - 1, Math.max(0, y + dy)) * W + ((x + dx + W) % W)];
              cm[y * W + x] = a / 9;
            }
        }
        for (let i = 0; i < N; i++) if (!oc[i]) soil[i] = clamp(Math.max(soil[i], 0.25 + 0.75 * cm[i]));
      }
      {
        const t = zs.slice();
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            let a = 0,
              a2 = 0;
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const v = t[Math.min(H - 1, Math.max(0, y + dy)) * W + ((x + dx + W) % W)];
                a += v;
                a2 += v * v;
              }
            a /= 9;
            zs[y * W + x] = a;
            zstd[y * W + x] = Math.sqrt(Math.max(0, a2 / 9 - a * a));
          }
      }
      for (let i = 0; i < N; i++) if (!oc[i]) z0[i] = clamp(z0[i] + zstd[i] / 150, 1e-4, 4);
      if (options.flat) zs.fill(datum);
      const env5 = {
        W,
        H,
        K: 24,
        Kd: 8,
        rand,
        itcz,
        datum,
        quality: q,
        surface: { zs, oc, soil, ice, alb, z0, aer, kLf },
      };
      if (options.surfaceOnly) return env5;
      const M = createWeatherModel(st, p, env5, {
        rest: options.rest,
        noPert: options.noPert,
        TrF: options.TrF,
        bands: options.bands,
        exec: options.exec,
        spinupDays: options.spinupDays,
        params: options.params,
        dt: options.dt,
      });
      M.buildMs = performance.now() - started;
      M.season = +season.toFixed(2);
      if (options.model) return M;
      return M;
    }
    if (st.kind === 'water' && st.P >= 5000 && !options.legacy) {
      // soil moisture proxy: isotropic distance-to-coast blur (the transport simulation brings the actual vapour inland)
      let soil = Float32Array.from(ocean);
      for (let it = 0; it < 6; it++) {
        const t = soil.slice();
        for (let y = 0; y < ch; y++)
          for (let x = 0; x < cw; x++) {
            let a = 0;
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++)
                a += t[Math.min(ch - 1, Math.max(0, y + dy)) * cw + ((x + dx + cw) % cw)];
            soil[y * cw + x] = a / 9;
          }
      }
      for (let i = 0; i < cw * ch; i++) soil[i] = ocean[i] ? 1 : clamp(0.25 + 0.9 * soil[i]);
      const env = {
        W: w,
        H: h,
        rand,
        itcz,
        steps: options.steps || 84,
        time: 0,
        oceanAt: (la, lo) => at(ocean, la, lo),
        landMoistAt: (la, lo) => at(soil, la, lo),
        heightAt: (la, lo) => Math.max(0, at(hgt, la, lo) - (wetWorld ? sea : 0)),
        Tat: (la) => st.Ts + st.dT * (0.5 - Math.abs(Math.sin(la))),
      };
      const S = simulateWater(st, p, env);
      let cloudy = 0,
        minB = 1e9,
        maxT = 0;
      const zh = Math.max(0, sea / 1000);
      for (let y = 0; y < h; y++) {
        const la = ((y + 0.5) / h - 0.5) * PI;
        for (let x = 0; x < w; x++) {
          const i = y * w + x,
            k = i * 4,
            lo = ((x + 0.5) / w - 0.5) * 2 * PI,
            rh = S.rh[i],
            cn = 1 - Math.exp(-S.c[i] * 0.9),
            wv = S.w[i],
            Tk = S.T[i],
            o = S.oc[i],
            zs = Math.max(0, at(srefMax, la, lo));
          // sub-grid cloud fraction (Sundqvist): partial cover above a critical humidity, enhanced by resolved ascent and condensate
          const rc = (o > 0.5 ? 0.5 : 0.6) - 0.17 * sm(276, 258, Tk),
            re = Math.min(1, rh / (wv > 0 ? 1 - 0.25 * Math.min(2, wv) : 1 + 0.38 * Math.min(1.5, -wv)));
          let cov = clamp(
            Math.max(re > rc ? 1 - Math.sqrt(Math.max(0, 1 - re) / (1 - rc)) : 0, sm(0.03, 0.45, cn)),
          );
          const conv = clamp(sm(291, 302, Tk) * sm(0.6, 0.85, rh) * sm(0.1, 0.9, wv)),
            sc = o * sm(-0.02, -0.3, wv) * sm(297, 286, Tk) * sm(0.55, 0.8, rh);
          cov = Math.max(cov, sc * 0.88);
          const dTs = (S.teq[i] || env.Tat(la)) - Tk,
            cao = o * sm(1.2, 5, dTs) * sm(258, 266, Tk) * sm(0.55, 0.75, rh);
          cov = Math.max(cov, 0.5 * cao);
          const tcu = o * sm(283, 295, Tk) * sm(0.48, 0.66, rh) * (1 - sm(0.25, 0.7, wv)) * (1 - sc);
          cov = Math.max(cov, 0.55 * tcu);
          cov = mix(cov, sm(0.05, 0.95, cov), 0.6);
          const lcl = clamp(2.6 * (1 - Math.min(1, rh)), 0.25, 2.8) * st.sH * (sc > 0.3 ? 0.45 : 1),
            base = lcl;
          const top =
            conv > 0.35
              ? base + mix(1.2 * st.sH, Math.max(1.2 * st.sH, st.zTrop * 0.92 - base), sm(0.35, 1.2, wv))
              : wv > 0.25
                ? base + mix(1.4 * st.sH, st.zTrop * (wv > 0.8 ? 0.5 : 0.36), sm(0.25, 1.1, wv))
                : base +
                  (0.5 + 1.5 * cn) * st.sH * (sc > 0.3 ? 0.6 : 1) +
                  tcu * 0.15 * st.sH +
                  cao * 0.9 * st.sH;
          const tau = cov * (1.5 + 14 * cn + 18 * clamp(wv, 0, 1.5) + 15 * conv);
          // mid-level (altostratus / altocumulus, 0.25-0.6 z_trop): frontal ascent, warm conveyor belts and convective detrainment
          const mSrc = cn * sm(0.05, 0.5, wv) + 0.6 * S.qh[i] * sm(-0.25, 0.2, wv) + 0.35 * conv,
            covM = clamp(sm(0.04, 0.36, mSrc) * (1 - 0.55 * sm(-0.1, -0.5, wv))),
            mB = zh + st.zTrop * (0.24 + 0.12 * sm(0.1, 1, wv) + 0.06 * (1 - sm(0.2, 0.6, rh))),
            mT = mB + st.zTrop * (0.07 + 0.14 * covM + 0.08 * sm(0.3, 1.2, wv));
          mid[k] = covM * (1.2 + 6 * cn + 4 * clamp(wv, 0, 1));
          mid[k + 1] = mB;
          mid[k + 2] = mT;
          mid[k + 3] = covM;
          if (covM > 0.05) {
            minB = Math.min(minB, mB);
            maxT = Math.max(maxT, mT);
          }
          const ch_ = sm(0.05, 0.42, S.qh[i]),
            fog = o * sm(0.97, 1.02, rh) * (wv < 0 ? 1 : 0) * sm(292, 280, Tk);
          const regime =
              conv > 0.45 || (tcu > 0.5 && cov < 0.4)
                ? 2
                : wv > 0.25
                  ? 3
                  : sc > 0.3 || (cao > 0.4 && cov < 0.65)
                    ? 1
                    : 0,
            [uu, vv] = S.windAt(la, lo);
          map[k] = tau;
          map[k + 1] = zs + base;
          map[k + 2] = zs + Math.max(base + 0.25, top);
          map[k + 3] = cov;
          upper[k] = ch_ * (0.3 + 2.4 * ch_);
          upper[k + 1] = zh + st.high.base + (sm(-0.2, 0.9, wv) - 0.35) * 1.6;
          upper[k + 2] = zh + st.high.top + (sm(-0.2, 0.9, wv) - 0.35) * 1.2;
          upper[k + 3] = ch_;
          climate[k] = fog;
          climate[k + 1] = 1;
          climate[k + 2] = clamp(uu / 25, -2, 2);
          climate[k + 3] = clamp(vv / 25, -2, 2);
          diagnostics[k] = zs;
          diagnostics[k + 1] = Math.min(1, rh);
          diagnostics[k + 2] = Math.max(conv, 0.7 * tcu);
          diagnostics[k + 3] = regime;
          if (cov > 0.05) {
            cloudy++;
            minB = Math.min(minB, zs + base);
            maxT = Math.max(maxT, zs + top);
          }
          if (ch_ > 0.05) {
            minB = Math.min(minB, upper[k + 1]);
            maxT = Math.max(maxT, upper[k + 2]);
          }
        }
      }
      // remove grid-scale numerical noise of the transport scheme (the effective resolution of a semi-Lagrangian model is ~2-3 cells)
      const blur = (A, passes, keep) => {
        const t = new Float32Array(A.length);
        for (let it = 0; it < passes; it++) {
          t.set(A);
          for (let y = 0; y < h; y++) {
            const y0 = Math.max(0, y - 1),
              y1 = Math.min(h - 1, y + 1);
            for (let x = 0; x < w; x++) {
              const x0 = (x - 1 + w) % w,
                x1 = (x + 1) % w;
              for (let k = 0; k < 4; k++) {
                if (keep && keep[k]) continue;
                const v =
                  (t[(y * w + x) * 4 + k] * 4 +
                    (t[(y * w + x0) * 4 + k] +
                      t[(y * w + x1) * 4 + k] +
                      t[(y0 * w + x) * 4 + k] +
                      t[(y1 * w + x) * 4 + k]) *
                      2 +
                    t[(y0 * w + x0) * 4 + k] +
                    t[(y0 * w + x1) * 4 + k] +
                    t[(y1 * w + x0) * 4 + k] +
                    t[(y1 * w + x1) * 4 + k]) /
                  16;
                A[(y * w + x) * 4 + k] = v;
              }
            }
          }
        }
      };
      blur(map, 2);
      blur(upper, 2);
      blur(mid, 2);
      blur(diagnostics, 2, [false, false, false, true]);
      if (!cloudy) {
        minB = 0;
        maxT = 0;
      }
      return {
        w,
        h,
        map,
        upper,
        climate,
        diagnostics,
        mid,
        stats: {
          version: '2.1',
          state: 'ready',
          kind: 'water',
          model:
            'semi-Lagrangian transport (T, q, condensate, upper moisture) by circulation + travelling vortices',
          cloudKind: st.cloudKind,
          cells: st.cells,
          hadleyEdgeDeg: +((st.phiH * 180) / PI).toFixed(1),
          tropopauseKm: +st.zTrop.toFixed(1),
          rossbyRadiusKm: Math.round(st.LR),
          cyclones: S.vort.filter((v) => v.kind === 'cyc').length,
          jetWaves: S.jetWaves,
          anticyclones: S.vort.filter((v) => v.kind === 'anti').length,
          tropicalCyclones: S.vort.filter((v) => v.kind === 'tc').length,
          simulatedHours: env.steps,
          cloudFraction: cloudy / n,
          shellKm: [minB, maxT],
          haze: st.haze.kind,
          season: +season.toFixed(2),
          buildMs: performance.now() - started,
        },
      };
    }
    // storm systems: extratropical cyclones in the storm tracks, count from the Rossby radius
    const cyclones = [],
      tcs = [];
    if (st.cells >= 2 && (st.kind === 'water' || st.kind === 'methane' || st.kind === 'co2')) {
      const latST = st.cells >= 3 ? 2 * st.cellW : st.cellW * 1.35;
      for (const hemi of [1, -1]) {
        const circ = ((2 * PI * st.R) / 1000) * Math.cos(latST),
          N = clamp(Math.round(circ / (4.2 * st.LR)), 2, 14),
          ph = rand() * 2 * PI;
        for (let k = 0; k < N; k++) {
          const lo = ph + (k / N) * 2 * PI + (rand() - 0.5) * 0.6,
            la = hemi * clamp(latST + (rand() - 0.5) * 0.35, 0.25, 1.35),
            c = geo(la, lo),
            rc = clamp((st.LR * 1.25) / (st.R / 1000), 0.04, 0.6) * (0.7 + 0.6 * rand());
          cyclones.push({ c, la, lo, rc, hemi, str: 0.6 + 0.5 * rand(), age: rand() });
        }
      }
    }
    if (st.kind === 'water' && wetWorld) {
      for (let k = 0; k < 6; k++) {
        const hemi = rand() < 0.5 ? 1 : -1,
          la = hemi * (0.15 + 0.28 * rand()),
          lo = rand() * 2 * PI - PI;
        const Tloc = st.Ts + st.dT * (0.5 - Math.abs(Math.sin(la)));
        if (Tloc < 299 || at(ocean, la, lo) < 0.5 || rand() < 0.45) continue;
        tcs.push({
          c: geo(la, lo),
          la,
          lo,
          rc: clamp(500 / (st.R / 1000), 0.02, 0.25) * (0.7 + 0.6 * rand()),
          hemi,
        });
      }
    }
    const tangentAt = (c) => {
      const lon = Math.atan2(c[2], c[0]),
        e = [-Math.sin(lon), 0, Math.cos(lon)],
        nn = [-c[1] * Math.cos(lon), Math.hypot(c[0], c[2]), -c[1] * Math.sin(lon)];
      return { e, n: nn };
    };
    cyclones.forEach((cy) => Object.assign(cy, tangentAt(cy.c)));
    tcs.forEach((cy) => Object.assign(cy, tangentAt(cy.c)));
    function cycloneField(d) {
      let s = 0,
        clear = 0;
      for (const cy of cyclones) {
        const q = d[0] * cy.c[0] + d[1] * cy.c[1] + d[2] * cy.c[2];
        if (q < Math.cos(cy.rc * 3.4)) continue;
        // mirrored local frame: +Y poleward in both hemispheres, which also flips the sense of rotation correctly
        const wx = fbm(d, (14 / cy.rc) * 0.05, 3, S + 41) * 0.35,
          wy = fbm(d, (14 / cy.rc) * 0.05, 3, S + 42) * 0.35,
          X = (d[0] * cy.e[0] + d[1] * cy.e[1] + d[2] * cy.e[2]) / cy.rc + wx,
          Y = ((d[0] * cy.n[0] + d[1] * cy.n[1] + d[2] * cy.n[2]) / cy.rc) * cy.hemi + wy,
          r = Math.hypot(X, Y),
          th = Math.atan2(Y, X);
        // occluded spiral wrapping into the low centre
        let sp = 0;
        for (let k = 0; k < 3; k++) {
          const t = th + 2 * PI * k + PI * 0.5;
          const rs = 0.12 * Math.exp(0.3 * t);
          if (rs > 2.4) continue;
          sp = Math.max(sp, Math.exp(-Math.pow((r - rs) / (0.09 + 0.16 * rs), 2)) * sm(2.4, 1.3, rs) * 0.8);
        }
        // comma head: cloud shield poleward/east of the centre (warm conveyor belt)
        const head = Math.exp(-(Math.pow((X - 0.45) / 1.05, 2) + Math.pow((Y - 0.5) / 0.62, 2)));
        // cold front: curved band trailing equatorward and westward; warm front eastward
        const seg = (ax, ay, bx, by) => {
          const vx = bx - ax,
            vy = by - ay,
            u = clamp(((X - ax) * vx + (Y - ay) * vy) / (vx * vx + vy * vy));
          return [Math.hypot(X - ax - vx * u, Y - ay - vy * u), u];
        };
        let cf = 9,
          ct = 0;
        for (let j = 0; j < 12; j++) {
          const t0 = j / 12,
            t1 = (j + 1) / 12,
            [dd, u] = seg(
              0.25 - 1.5 * t0 - 0.5 * t0 * t0,
              -0.15 - 2.7 * t0,
              0.25 - 1.5 * t1 - 0.5 * t1 * t1,
              -0.15 - 2.7 * t1,
            ),
            t = t0 + u / 12,
            v = dd / (0.11 + 0.12 * t);
          if (v < cf) {
            cf = v;
            ct = t;
          }
        }
        let wf = 9;
        for (let j = 0; j < 8; j++) {
          const t0 = j / 8,
            t1 = (j + 1) / 8,
            [dd, u] = seg(0.2 + 1.7 * t0, 0.05 - 0.25 * t0 * t0, 0.2 + 1.7 * t1, 0.05 - 0.25 * t1 * t1);
          wf = Math.min(wf, dd / (0.18 + 0.1 * (t0 + u / 8)));
        }
        const front = Math.exp(-cf * cf) * (1 - 0.4 * ct),
          warmf = Math.exp(-wf * wf) * 0.75;
        // dry slot: descending air wrapping in behind the cold front
        const dry = Math.exp(-(Math.pow((X + 0.15) / 0.55, 2) + Math.pow((Y + 0.75) / 0.5, 2))) * (1 - front);
        s = Math.max(s, cy.str * Math.max(head * 0.9, sp * 0.95, front, warmf));
        clear = Math.max(clear, cy.str * Math.max(dry, Math.exp(-Math.pow((r - 2.4) / 0.6, 2)) * 0.35));
      }
      return { s, clear };
    }
    function tcField(d) {
      let s = 0;
      for (const cy of tcs) {
        const q = d[0] * cy.c[0] + d[1] * cy.c[1] + d[2] * cy.c[2];
        if (q < Math.cos(cy.rc * 1.3)) continue;
        const x = d[0] * cy.e[0] + d[1] * cy.e[1] + d[2] * cy.e[2],
          y = d[0] * cy.n[0] + d[1] * cy.n[1] + d[2] * cy.n[2],
          r = Math.hypot(x, y) / cy.rc,
          th = Math.atan2(y, x),
          eye = sm(0.05, 0.09, r),
          wall = Math.exp(-Math.pow((r - 0.12) / 0.06, 2)),
          bands =
            Math.pow(0.5 + 0.5 * Math.cos(cy.hemi * th + 4 * Math.log(r + 0.05)), 3) * Math.exp(-r * 1.4);
        s = Math.max(s, eye * Math.max(wall, bands * 0.9, (1 - sm(0.15, 0.45, r)) * 0.8));
      }
      return s;
    }
    let cloudy = 0,
      minBase = 1e9,
      maxTop = 0;
    const S = st.seed;
    for (let y = 0; y < h; y++) {
      const la = ((y + 0.5) / h - 0.5) * PI,
        phi = la - itcz,
        xc = Math.abs(phi) / st.cellW,
        vert = Math.cos(PI * xc),
        rising = Math.max(0, vert),
        sinking = Math.max(0, -vert),
        stormTrack =
          st.cells >= 2
            ? Math.exp(
                -Math.pow(
                  (Math.abs(phi) - (st.cells >= 3 ? 2 * st.cellW : st.cellW * 1.35)) / (st.cellW * 0.5),
                  2,
                ),
              )
            : 0,
        Tlat = st.Ts + st.dT * (0.5 - Math.abs(Math.sin(la)));
      const u0 = st.cells > 1 ? zonal(la) : st.rot > 20 * 86400 ? 1 : -0.3,
        polar = sm(0.9, 1.35, Math.abs(la));
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4,
          lo = ((x + 0.5) / w - 0.5) * 2 * PI,
          d = geo(la, lo),
          m = at(moist, la, lo),
          oc = at(ocean, la, lo),
          hg = at(hgt, la, lo);
        // orographic lift along the low-level wind; lee subsidence
        const dlo = (2 * PI) / cw,
          hE = at(hgt, la, lo + dlo),
          hW = at(hgt, la, lo - dlo),
          oro = clamp((u0 >= 0 ? hg - hW : hg - hE) / 1500, -1, 1) * Math.abs(u0) * (1 - oc);
        const nz = fbm(d, 3.2, 4, S + 11) * 0.5 + fbm(d, 9, 3, S + 12) * 0.35,
          nz2 = fbm(d, 6, 3, S + 13);
        let L = [0, 0, 0, 0],
          U = [0, 0, 0, 0],
          conv = 0,
          rh = 0,
          regime = 0,
          fog = 0,
          aer = 1;
        if (st.kind === 'water' && st.P >= 5000) {
          const cyc = cycloneField(d),
            tc = tcField(d),
            warm = sm(278, 300, Tlat),
            itczB = st.cells >= 2 ? Math.exp(-Math.pow(phi / (0.09 + 0.04 * st.cellW), 2)) : rising,
            trade =
              st.cells >= 2 ? sm(0.05, 0.2, Math.abs(phi)) * (1 - sm(0.7, 1, Math.abs(phi) / st.cellW)) : 0,
            subs =
              st.cells >= 2
                ? Math.exp(-Math.pow((Math.abs(phi) - st.cellW * 0.95) / 0.13, 2))
                : sinking * 0.6,
            stormNz = fbm([d[0] * 0.9, d[1] * 2.8, d[2] * 0.9], 4.2, 4, S + 14);
          conv = clamp(itczB * warm * m * 1.3 + (1 - oc) * 0.3 * itczB * warm + trade * 0.25 * warm + tc);
          rh = clamp(
            0.3 +
              0.24 * m +
              0.55 * itczB * m * warm +
              0.1 * trade -
              0.42 * subs * (1 - 0.3 * oc) +
              0.42 * stormTrack * (stormNz + 0.25) +
              0.62 * cyc.s -
              0.5 * cyc.clear +
              0.3 * Math.max(0, oro) -
              0.28 * Math.max(0, -oro) +
              0.18 * polar * m +
              nz * 0.26 +
              tc,
          );
          let cov = sm(0.54, 0.96, rh);
          const sc = oc * sm(0.35, 0.85, sinking) * sm(300, 284, Tlat) * sm(0.2, 0.6, m) * (1 - polar * 0.5);
          cov = Math.max(cov, sc * (0.55 + 0.3 * (nz2 + 0.5)));
          const deep = Math.max(conv, cyc.s * 0.6),
            strat = clamp(sc + polar * 0.6 + cyc.s * 0.5);
          const base = st.sH * (0.35 + 1.1 * (1 - m)) * (1 - 0.5 * sc),
            top =
              deep > 0.35
                ? mix(2.6 * st.sH, st.zTrop * 0.92, sm(0.35, 0.95, deep))
                : strat > 0.4
                  ? mix(1.4 * st.sH, st.zTrop * 0.55, cyc.s)
                  : mix(1.6 * st.sH, 3.2 * st.sH, nz2 + 0.5);
          L = [cov * (4 + 28 * deep + 12 * cyc.s + 8 * sc), base, Math.max(base + 0.3, top), cov];
          conv = clamp(conv * (1 - sc));
          const ci = sm(
            0.32,
            0.8,
            rising * 0.5 * m + cyc.s * 0.75 + tc * 0.8 + nz2 * 0.35 + stormTrack * 0.2,
          );
          U = [ci * (0.4 + 2.2 * ci), st.high.base, st.high.top, ci];
          fog =
            oc * sm(0.82, 0.97, rh) * sm(292, 276, Tlat) * 0.9 +
            (1 - oc) * sm(0.85, 0.98, rh) * sinking * 0.4;
          regime = cyc.s > 0.3 ? 3 : conv > 0.4 ? 2 : sc > 0.3 ? 1 : 0;
        } else if (st.kind === 'methane') {
          const summer = sm(0.6, 1.3, Math.abs(la)) * (la * season > 0 ? 1 : 0.35);
          rh = clamp(0.25 + 0.5 * summer + 0.35 * rising * m + nz * 0.4);
          const cov = sm(0.62, 0.95, rh) * 0.75;
          conv = sm(0.5, 0.9, rh);
          L = [cov * (2 + 10 * conv), st.low.base, mix(st.low.base + 3, st.low.top, conv), cov];
          const ci = sm(0.55, 0.9, summer * 0.6 + nz2 * 0.4);
          U = [ci * 0.6, st.high.base, st.high.top, ci * 0.6];
        } else if (st.kind === 'acid') {
          const band = 0.5 + 0.5 * Math.sin(la * 7 + fbm([d[0] * 3, d[1], d[2] * 3], 2, 3, S + 21) * 2.5),
            streak = fbm([d[0] * 0.4, d[1] * 6, d[2] * 0.4], 3, 4, S + 22);
          conv = sm(0.3, 0.9, Math.cos(la) * (0.5 + 0.5 * nz2));
          L = [24 + 14 * band + 8 * streak, st.low.base, st.low.top + 2 * streak, 1];
          U = [1.2 + 0.8 * band, st.high.base, st.high.top, 0.9];
          regime = 2;
        } else if (st.kind === 'co2' || (st.kind === 'water' && st.P < 5000)) {
          const hood = sm(1.0, 1.3, Math.abs(la)),
            belt = Math.exp(-Math.pow((la + 0.15 * season) / 0.35, 2));
          rh = clamp(0.2 + 0.6 * hood + 0.45 * belt * m + nz * 0.45);
          const cov = sm(0.55, 0.92, rh) * 0.7;
          L = [cov * (0.25 + 1.2 * hood), st.low.base, st.low.top, cov];
          U = [hood * 0.4, st.high.base, st.high.top, hood * 0.5];
        }
        if (st.haze.kind === 'dust') {
          const storm = sm(0.42, 0.62, fbm(d, 2.2, 3, S + 31) + 0.25 * (1 - Math.abs(Math.sin(la))));
          aer = 1 + storm * 6;
        }
        // cloud altitudes are above the local surface (sea level or terrain), stored as absolute heights above the reference radius
        const zs = Math.max(0, at(sref, la, lo)),
          zh = st.kind === 'acid' ? 0 : zs;
        L[1] += zs;
        L[2] += zs;
        U[1] += zh;
        U[2] += zh;
        map[i] = L[0];
        map[i + 1] = L[1];
        map[i + 2] = L[2];
        map[i + 3] = L[3];
        upper[i] = U[0];
        upper[i + 1] = U[1];
        upper[i + 2] = U[2];
        upper[i + 3] = U[3];
        const v0 =
          st.cells > 1 ? -0.35 * Math.sign(phi) * Math.sin(PI * xc) * (Math.floor(xc) % 2 === 0 ? 1 : -1) : 0;
        climate[i] = fog;
        climate[i + 1] = aer;
        climate[i + 2] = u0;
        climate[i + 3] = v0;
        diagnostics[i] = clamp((conv * L[0]) / 20);
        diagnostics[i + 1] = rh;
        diagnostics[i + 2] = conv;
        diagnostics[i + 3] = regime;
        if (L[3] > 0.05 || U[3] > 0.05) {
          cloudy++;
          if (L[3] > 0.05) {
            minBase = Math.min(minBase, L[1]);
            maxTop = Math.max(maxTop, L[2]);
          }
          if (U[3] > 0.05) {
            minBase = Math.min(minBase, U[1]);
            maxTop = Math.max(maxTop, U[2]);
          }
        }
      }
    }
    if (!cloudy) {
      minBase = 0;
      maxTop = 0;
    }
    return {
      w,
      h,
      map,
      upper,
      climate,
      diagnostics,
      mid,
      stats: {
        version: '2.0',
        state: 'ready',
        kind: st.kind === 'none' ? 'dry' : st.kind,
        cloudKind: st.cloudKind,
        cells: st.cells,
        hadleyEdgeDeg: +((st.phiH * 180) / PI).toFixed(1),
        tropopauseKm: +st.zTrop.toFixed(1),
        rossbyRadiusKm: Math.round(st.LR),
        cyclones: cyclones.length,
        tropicalCyclones: tcs.length,
        cloudFraction: cloudy / n,
        shellKm: [minBase, maxTop],
        haze: st.haze.kind,
        season: +season.toFixed(2),
        buildMs: performance.now() - started,
      },
    };
  }
  function reconstruct(data, w, h) {
    return { data, width: w, height: h };
  }
  // Worker source marker (exact text required): root.WetterSim1Core=
  root.WetterSim1Core = Object.freeze({
    version: '5.0',
    state,
    build,
    reconstruct,
    _sim: simulateWater,
    wxStatic,
    wxBand,
    WX_PARAMS,
  });
})(globalThis);
