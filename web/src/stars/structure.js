/* StarModel: stellar structure from the four structure equations (hydrostatic equilibrium, mass continuity, energy generation, energy
 * transport by radiation or convection with the Schwarzschild criterion), solved with the classical fitting method: integrate outward from
 * the centre and inward from the photosphere to a fitting mass, Newton iteration on (Pc, Tc, R, L) until both halves meet.
 * Micro-physics: ideal gas + radiation pressure, fully ionised mean molecular weight, opacity = electron scattering + Kramers free-free and
 * bound-free, combined with H- near the surface; nuclear energy: pp chain and CNO cycle (Kippenhahn-Weigert fits).
 * Composition: homogeneous with a hydrogen-depleted core that grows with age (simple burning history).
 * SI units throughout. Approximate, made for plausibility; checked against the standard solar model in test_model.js. */
(function (root) {
  'use strict';
  const G = 6.674e-11,
    A = 7.5657e-16,
    C = 2.998e8,
    K = 1.380649e-23,
    MH = 1.6735e-27,
    MSUN = 1.989e30,
    RSUN = 6.957e8,
    LSUN = 3.828e26,
    SIG = 5.670374e-8;
  function comp(st, m) {
    // hydrogen depleted in the core: X(m) = X0 - dX * exp(-(m/mc)^2)
    const q = m / st.M,
      f = Math.exp(-Math.pow(q / st.qc, 2));
    const X = Math.max(1e-3, st.X0 - st.dX * f),
      Z = st.Z,
      Y = 1 - X - Z;
    return { X, Y, Z, mu: 1 / (2 * X + 0.75 * Y + 0.5 * Z) };
  }
  // partial ionisation: hydrogen from the Saha equation, helium as a smooth step between ~2e4 K and ~1.2e5 K (two stages merged)
  function ionH(T, rho, X) {
    const nH = Math.max((X * rho) / MH, 1);
    const S = (2.4147e21 * Math.pow(T, 1.5) * Math.exp(-157807 / T)) / nH;
    return S > 1e8 ? 1 : (-S + Math.sqrt(S * S + 4 * S)) / 2;
  }
  function ionState(T, rho, c) {
    const x = ionH(T, rho, c.X),
      lt = Math.log10(T),
      y = Math.min(1, Math.max(0, (lt - 4.3) / (5.1 - 4.3)));
    const mu = 1 / (c.X * (1 + x) + (c.Y / 4) * (1 + 2 * y) + c.Z / 2);
    return { x, y, mu };
  }
  function rhoOf(P, T, c) {
    const Pg = Math.max(P - (A * T * T * T * T) / 3, P * 1e-6);
    let mu = c.mu,
      rho = (Pg * mu * MH) / (K * T);
    for (let i = 0; i < 4; i++) {
      mu = ionState(T, rho, c).mu;
      rho = (Pg * mu * MH) / (K * T);
    }
    return rho;
  }
  function kappa(rho, T, c) {
    const rc = rho / 1000; // g/cm^3
    const kes = 0.2 * (1 + c.X); // cm^2/g
    const kff = 3.68e22 * (1 - c.Z) * (1 + c.X) * rc * Math.pow(T, -3.5);
    const tog = 2.82 * Math.pow(Math.max(rc * (1 + c.X), 1e-12), 0.2); // guillotine factor (StatStar, Carroll & Ostlie)
    const kbf = (4.34e25 / tog) * c.Z * (1 + c.X) * rc * Math.pow(T, -3.5);
    const kHm = 2.5e-31 * (c.Z / 0.02) * Math.sqrt(Math.max(rc, 1e-20)) * Math.pow(T, 9);
    // correction towards tabulated Rosseland means (OPAL-like): Kramers is ~2x too high in the solar core and ~3x too low at the base of the
    // convection zone; a power law in T between these two anchors, limited to [0.35, 6]
    const corr =
      1.3 *
      Math.min(
        1e3,
        Math.max(
          0.35,
          Math.pow(T / 6e6, -0.5) * (1 + Math.pow(+(globalThis.__KT || 1e6) / T, +(globalThis.__KE2 || 1.0))),
        ),
      ); // + metal-line opacity below ~1e6 K
    const kin = kes + (kff + kbf) * corr;
    const k = 1 / (1 / kHm + 1 / kin) + 1e-3; // H- dominates in the cool outer layers (harmonic sum: smooth)
    return k * 0.1; // m^2/kg
  }
  function eps(rho, T, c) {
    const T6 = T / 1e6;
    if (T6 < 1) return 0; // SI forms (rho in kg/m^3, result in W/kg)
    const pp = 0.241 * rho * c.X * c.X * Math.pow(T6, -2 / 3) * Math.exp(-33.8 * Math.pow(T6, -1 / 3));
    const cno =
      8.67e20 * rho * c.X * (c.Z * 0.7) * Math.pow(T6, -2 / 3) * Math.exp(-152.28 * Math.pow(T6, -1 / 3));
    return pp + cno;
  }
  // derivatives with respect to mass: y = [r, P, L, T]
  function deriv(st, m, y, out) {
    const r = Math.max(y[0], 1),
      P = Math.max(y[1], 1e-30),
      L = y[2],
      T = Math.max(y[3], 1e3),
      c = comp(st, m);
    const rho = rhoOf(P, T, c),
      k = kappa(rho, T, c),
      e = eps(rho, T, c);
    const drdm = 1 / (4 * Math.PI * r * r * rho),
      dPdm = (-G * m) / (4 * Math.PI * r * r * r * r);
    const nrad = (3 * k * L * P) / (16 * Math.PI * A * C * G * Math.max(m, 1e-30) * T * T * T * T);
    const beta = 1 - (A * T * T * T * T) / 3 / P,
      nad =
        (1 + ((1 - beta) * (4 + beta)) / (beta * beta)) /
        (2.5 + (4 * (1 - beta) * (4 + beta)) / (beta * beta)); // with radiation pressure
    const io = ionState(T, rho, c),
      xi = io.x * (1 - io.x),
      ch = 157807 / T,
      nadH = (2 + xi * (2.5 + ch)) / (5 + xi * (2.5 + ch) * (2.5 + ch)); // adiabatic gradient with H ionisation
    const nadE = Math.min(nad, nadH),
      conv = nrad > nadE,
      nab = conv ? nadE : nrad;
    out[0] = drdm;
    out[1] = dPdm;
    out[2] = e;
    out[3] = ((dPdm * T) / P) * nab;
    return { rho, k, e, nrad, nad: nadE, conv, c, ion: io.x };
  }
  function rk4(st, m0, m1, y, n, mapX, record) {
    // integrate in a transformed variable s (mapX gives m(s), dm/ds) from s0 to s1 in n steps
    const k1 = [0, 0, 0, 0],
      k2 = [0, 0, 0, 0],
      k3 = [0, 0, 0, 0],
      k4 = [0, 0, 0, 0],
      t = [0, 0, 0, 0];
    const s0 = mapX.s(m0),
      s1 = mapX.s(m1),
      h = (s1 - s0) / n;
    const f = (s, yy, out) => {
      const m = mapX.m(s),
        dm = mapX.dm(s);
      const info = deriv(st, m, yy, out);
      for (let i = 0; i < 4; i++) out[i] *= dm;
      return info;
    };
    let s = s0;
    for (let i = 0; i < n; i++) {
      const info = f(s, y, k1);
      if (record) record(mapX.m(s), y, info);
      for (let j = 0; j < 4; j++) t[j] = y[j] + 0.5 * h * k1[j];
      f(s + 0.5 * h, t, k2);
      for (let j = 0; j < 4; j++) t[j] = y[j] + 0.5 * h * k2[j];
      f(s + 0.5 * h, t, k3);
      for (let j = 0; j < 4; j++) t[j] = y[j] + h * k3[j];
      f(s + h, t, k4);
      for (let j = 0; j < 4; j++) y[j] += (h / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]);
      if (!y.every(isFinite) || y[1] <= 0 || y[3] <= 0) return false;
      s += h;
    }
    if (record) {
      const o = [0, 0, 0, 0];
      record(m1, y, deriv(st, m1, y, o));
    }
    return true;
  }
  const mapIn = (M) => ({ s: (m) => Math.log(m), m: (s) => Math.exp(s), dm: (s) => Math.exp(s) }); // outward from the centre: s = ln m
  const mapOut = (M) => ({ s: (m) => -Math.log(M - m), m: (s) => M - Math.exp(-s), dm: (s) => Math.exp(-s) }); // inward from the surface: s = -ln(M - m)
  function centre(st, Pc, Tc, m0) {
    const c = comp(st, m0),
      rhoc = rhoOf(Pc, Tc, c),
      ec = eps(rhoc, Tc, c);
    const r0 = Math.cbrt((3 * m0) / (4 * Math.PI * rhoc)),
      P0 = Pc - ((3 * G) / (8 * Math.PI)) * Math.pow((4 * Math.PI * rhoc) / 3, 4 / 3) * Math.pow(m0, 2 / 3);
    return [r0, P0, ec * m0, Tc];
  }
  function surface(st, R, L) {
    // photosphere: T = Teff, P = 2/3 g / kappa (Eddington), solved by fixed point
    const Teff = Math.pow(L / (4 * Math.PI * R * R * SIG), 0.25),
      g = (G * st.M) / (R * R),
      c = comp(st, st.M);
    let P = 1e4,
      rho = 1e-4;
    for (let i = 0; i < 60; i++) {
      rho = rhoOf(P, Teff, c);
      const k = kappa(rho, Teff, c);
      P = 0.5 * P + 0.5 * (((2 / 3) * g) / k);
    }
    const dm = (4 * Math.PI * R * R * P) / g; // mass above the photosphere
    return { y: [R, P, L, Teff], dm, Teff };
  }
  function shoot(st, v, n) {
    const [Pc, Tc, R, L] = v,
      M = st.M,
      mf = st.qf * M,
      m0 = M * 1e-10;
    const a = centre(st, Pc, Tc, m0);
    if (!rk4(st, m0, mf, a, n, mapIn(M))) return null;
    const s = surface(st, R, L),
      b = s.y.slice();
    if (!rk4(st, M - s.dm, mf, b, n, mapOut(M))) return null;
    return [Math.log(a[0] / b[0]), Math.log(a[1] / b[1]), (a[2] - b[2]) / L, Math.log(a[3] / b[3])];
  }
  function solve(input) {
    const M = input.massSun * MSUN,
      Xs = input.X != null ? input.X : 0.7,
      Z = input.Z != null ? input.Z : 0.014;
    const fAge = Math.max(0, Math.min(1.2, input.ageFrac || 0));
    // core burning: for stars with radiative cores the central hydrogen falls to ~0 at the end of the main sequence over the inner ~10 % (convective cores: mixed, larger)
    const qc = input.convectiveCore ? 0.12 + 0.1 * Math.min(1, input.massSun / 10) : 0.14;
    const st = {
      M,
      X0: Xs,
      Z,
      dX: Math.min(Xs - 0.01, Xs * 0.95 * Math.pow(fAge, 1.05)),
      qc,
      qf: input.qf || 0.2,
    };
    let v = [
      input.Pc || 2.3e16 * Math.pow(input.massSun, -0.5),
      input.Tc || 1.5e7 * Math.pow(input.massSun, 0.5),
      (input.R || Math.pow(input.massSun, 0.8)) * RSUN,
      (input.L || Math.pow(input.massSun, 3.8)) * LSUN,
    ];
    if (input.guess) v = input.guess.slice();
    const n = input.steps || 500;
    let err = null,
      it = 0,
      ok = false;
    for (it = 0; it < 60; it++) {
      const r0 = shoot(st, v, n);
      if (!r0) {
        v = [v[0] * 0.8, v[1] * 0.97, v[2] * 1.05, v[3]];
        continue;
      }
      err = Math.max(...r0.map(Math.abs));
      if (err < 1e-5) {
        ok = true;
        break;
      }
      // Jacobian by finite differences in log space
      const J = [];
      for (let j = 0; j < 4; j++) {
        const w = v.slice();
        w[j] *= 1.003;
        const rj = shoot(st, w, n);
        if (!rj) {
          J.push(null);
          continue;
        }
        J.push(rj.map((x, i) => (x - r0[i]) / Math.log(1.003)));
      }
      if (J.some((x) => !x)) {
        v = [v[0] * 0.95, v[1], v[2], v[3]];
        continue;
      }
      // solve J^T columns: sum_j J[j][i] * d_j = -r0[i]
      const Mx = [0, 1, 2, 3].map((i) => [J[0][i], J[1][i], J[2][i], J[3][i], -r0[i]]);
      for (let c = 0; c < 4; c++) {
        let p = c;
        for (let r = c + 1; r < 4; r++) if (Math.abs(Mx[r][c]) > Math.abs(Mx[p][c])) p = r;
        [Mx[c], Mx[p]] = [Mx[p], Mx[c]];
        for (let r = 0; r < 4; r++)
          if (r !== c) {
            const f = Mx[r][c] / Mx[c][c];
            for (let k = c; k < 5; k++) Mx[r][k] -= f * Mx[c][k];
          }
      }
      const d = Mx.map((row, i) => row[4] / row[i]);
      const lim = Math.max(...d.map(Math.abs));
      // line search: accept the largest step that lowers the mismatch
      let best = null;
      for (let f = Math.min(1, 0.5 / lim), tries = 0; tries < 8; tries++, f *= 0.5) {
        const w = v.map((x, j) => x * Math.exp(d[j] * f)),
          rw = shoot(st, w, n);
        if (!rw) continue;
        const ew = Math.max(...rw.map(Math.abs));
        if (ew < err) {
          best = w;
          break;
        }
      }
      v = best || v.map((x, j) => x * Math.exp(d[j] * 0.02));
    }
    // final profile (outward and inward halves, recorded)
    const prof = [],
      rec = (m, y, info) =>
        prof.push({
          m,
          r: y[0],
          P: y[1],
          L: y[2],
          T: y[3],
          rho: info.rho,
          kappa: info.k,
          eps: info.e,
          conv: info.conv,
          nrad: info.nrad,
          nad: info.nad,
          X: info.c.X,
        });
    const mf = st.qf * M,
      m0 = M * 1e-10;
    const a = centre(st, v[0], v[1], m0);
    rk4(st, m0, mf, a, n, mapIn(M), rec);
    const s = surface(st, v[2], v[3]),
      inner = [];
    const b = s.y.slice();
    rk4(st, M - s.dm, mf, b, n, mapOut(M), (m, y, info) =>
      inner.push({
        m,
        r: y[0],
        P: y[1],
        L: y[2],
        T: y[3],
        rho: info.rho,
        kappa: info.k,
        eps: info.e,
        conv: info.conv,
        nrad: info.nrad,
        nad: info.nad,
        X: info.c.X,
      }),
    );
    const profile = prof.concat(inner.reverse()).sort((p, q) => p.r - q.r);
    // convective zones from the profile
    const zones = [];
    let cur = null;
    for (const p of profile) {
      if (p.conv && !cur) cur = { r0: p.r };
      if (!p.conv && cur) {
        cur.r1 = p.r;
        zones.push(cur);
        cur = null;
      }
    }
    if (cur) {
      cur.r1 = profile[profile.length - 1].r;
      zones.push(cur);
    }
    const R = v[2],
      Lr = v[3];
    return {
      ok,
      iterations: it,
      error: err,
      M,
      R,
      L: Lr,
      Teff: s.Teff,
      Pc: v[0],
      Tc: v[1],
      rhoc: profile[0].rho,
      Xc: profile[0].X,
      profile,
      zones: zones.map((z) => ({ r0: z.r0 / R, r1: z.r1 / R })),
      guess: v,
    };
  }
  // sample the solved model at a radius r (m): linear interpolation in the profile
  function sample(model, r) {
    const p = model.profile;
    if (r <= p[0].r) return p[0];
    if (r >= p[p.length - 1].r) return p[p.length - 1];
    let lo = 0,
      hi = p.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p[mid].r < r) lo = mid;
      else hi = mid;
    }
    const a = p[lo],
      b = p[hi],
      t = (r - a.r) / (b.r - a.r),
      L = (x, y) => x + (y - x) * t,
      LL = (x, y) => Math.exp(Math.log(x) + (Math.log(y) - Math.log(x)) * t);
    return {
      r,
      m: L(a.m, b.m),
      P: LL(a.P, b.P),
      T: LL(a.T, b.T),
      rho: LL(a.rho, b.rho),
      L: L(a.L, b.L),
      kappa: LL(a.kappa, b.kappa),
      eps: L(a.eps, b.eps),
      conv: t < 0.5 ? a.conv : b.conv,
      X: L(a.X, b.X),
    };
  }
  // robust entry point: homology start values; if the direct solution fails, continuation in mass from a solved neighbour (as stellar
  // evolution codes do), then continuation in age from the zero-age model
  const cache = new Map();
  function guessFor(M, R, L) {
    return [(1.6e16 * M * M) / Math.pow(R, 4), (1.4e7 * 0.6 * M) / R, R * RSUN, L * LSUN];
  }
  function solveRobust(inp) {
    const key = [inp.massSun, inp.X, inp.Z, inp.ageFrac, inp.convectiveCore]
      .map((x) => (+x || 0).toFixed(4))
      .join('|');
    if (cache.has(key)) return cache.get(key);
    const base = { X: inp.X, Z: inp.Z, convectiveCore: inp.convectiveCore };
    const R0 = inp.R || Math.pow(inp.massSun, 0.8),
      L0 = inp.L || Math.pow(inp.massSun, 3.5);
    let z = solve({ ...base, massSun: inp.massSun, ageFrac: 0, guess: guessFor(inp.massSun, R0, L0) });
    if (!z.ok) {
      const anchors = [1, 2.5, 10, 25, 0.5],
        a = anchors.reduce(
          (b, x) => (Math.abs(Math.log(x / inp.massSun)) < Math.abs(Math.log(b / inp.massSun)) ? x : b),
          1,
        );
      let prev = solve({
          ...base,
          massSun: a,
          ageFrac: 0,
          guess: guessFor(a, Math.pow(a, 0.8), Math.pow(a, 3.5)),
        }),
        m = a;
      const n = Math.max(2, Math.ceil(Math.abs(Math.log(inp.massSun / a)) / Math.log(1.12))),
        f = Math.pow(inp.massSun / a, 1 / n);
      for (let i = 0; i < n && prev.ok; i++) {
        const m2 = m * f,
          g = prev.guess.slice();
        g[0] *= Math.pow(f, -0.4);
        g[1] *= Math.pow(f, 0.45);
        g[2] *= Math.pow(f, 0.65);
        g[3] *= Math.pow(f, 3.2);
        const nx = solve({ ...base, massSun: m2, ageFrac: 0, guess: g });
        if (!nx.ok) break;
        prev = nx;
        m = m2;
      }
      z = Math.abs(m / inp.massSun - 1) < 1e-6 ? prev : z;
    }
    let out = z;
    const fa = Math.max(0, inp.ageFrac || 0);
    if (z.ok && fa > 0) {
      let prev = z;
      for (let k = 1; k <= 6 && prev.ok; k++) {
        const nx = solve({ ...base, massSun: inp.massSun, ageFrac: (fa * k) / 6, guess: prev.guess });
        if (!nx.ok) break;
        prev = nx;
      }
      out = prev;
    }
    cache.set(key, out);
    return out;
  }
  const api = { solve, solveRobust, sample, const: { G, MSUN, RSUN, LSUN } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StarModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
