/* StarSimMag: the magnetic "weather" of a star.
 * A) Surface flux transport (SFT) of the radial field Br on the sphere (512 x 256, Carrington-like frame rotating with the mean rotation):
 *    emergence of bipolar magnetic regions following the activity cycle (butterfly latitudes, Hale polarity, Joy tilt, power-law fluxes),
 *    differential rotation, poleward meridional flow (conservative), supergranular diffusion (implicit in longitude, explicit in latitude),
 *    slow decay by radial diffusion. Polar fields and their reversal follow from tilt + flow + diffusion.
 * B) Potential field source surface (PFSS) model of the 3-D field from the Br map (spherical harmonics to lmax, source surface 2.5 R).
 * C) Coronal loops: closed field lines traced from footpoints weighted by |Br|, filled with plasma from the RTV scaling laws
 *    (Rosner, Tucker & Vaiana 1978) with a heating rate that grows with the footpoint field and falls with the loop length.
 * Units: Br in gauss, lengths in star radii unless noted, time in seconds. Approximate and fast enough for a worker. */
(function (root) {
  'use strict';
  const NL = 256,
    NB = 128,
    DPHI = Math.PI / NB,
    DLAM = (2 * Math.PI) / NL;
  const lat = new Float64Array(NB),
    cosl = new Float64Array(NB),
    sinl = new Float64Array(NB);
  for (let j = 0; j < NB; j++) {
    lat[j] = -Math.PI / 2 + (j + 0.5) * DPHI;
    cosl[j] = Math.cos(lat[j]);
    sinl[j] = Math.sin(lat[j]);
  }
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s ^= s << 13;
      s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5;
      s >>>= 0;
      return s / 4294967296;
    };
  }

  function createSFT(p) {
    // p: { radiusM, periodD, differential, activity (rel. sun), cycleYears|null, seed, merid (m/s), eta (m^2/s) }
    const B = new Float32Array(NL * NB),
      tmp = new Float32Array(NL * NB),
      R = p.radiusM,
      rnd = rng(p.seed || 1);
    const omegaEq = (2 * Math.PI) / (p.periodD * 86400),
      dOm = omegaEq * (p.differential ?? 0.2);
    const omega0 = omegaEq - dOm * 0.3; // frame: mean rotation
    const v0 = p.merid != null ? p.merid : 11,
      eta = p.eta != null ? p.eta : 2.5e8,
      tauDecay = (p.decayYears || 8) * 3.156e7;
    const act = Math.max(0.0, p.activity ?? 1),
      cyc = p.cycleYears ? p.cycleYears * 3.156e7 : 0;
    let t = 0,
      cycleIndex = 0,
      events = [];
    const st = {
      B,
      get t() {
        return t;
      },
      events,
      step,
      emerge,
      stats,
      NL,
      NB,
      lat,
    };
    function cyclePhase(tt) {
      if (!cyc) return { ph: 0.5, n: 0, amp: 1 };
      const x = tt / cyc + (p.cycleStart != null ? p.cycleStart : 0.15);
      const n = Math.floor(x),
        ph = x - n;
      return { ph, n, amp: Math.pow(Math.sin(Math.PI * Math.min(1, ph * 1.15)), 2) };
    }
    function addGauss(latc, lonc, sig, peak) {
      const jc = Math.round((latc + Math.PI / 2) / DPHI - 0.5),
        dj = Math.ceil((3 * sig) / DPHI) + 1;
      for (let j = Math.max(0, jc - dj); j <= Math.min(NB - 1, jc + dj); j++) {
        const di = Math.ceil((3 * sig) / (DLAM * Math.max(cosl[j], 0.05))) + 1,
          ic = Math.round(lonc / DLAM - 0.5);
        for (let ii = ic - di; ii <= ic + di; ii++) {
          const i = ((ii % NL) + NL) % NL,
            lo = (ii + 0.5) * DLAM;
          const c = sinl[j] * Math.sin(latc) + cosl[j] * Math.cos(latc) * Math.cos(lo - lonc),
            a = Math.acos(Math.max(-1, Math.min(1, c)));
          B[j * NL + i] += peak * Math.exp((-a * a) / (2 * sig * sig));
        }
      }
    }
    function emerge(flux, latc, lonc) {
      // bipolar region: Hale polarity (leading sign flips between hemispheres and cycles), Joy tilt, separation and size from the flux
      const cp = cyclePhase(t),
        hemi = latc >= 0 ? 1 : -1,
        lead = (cp.n % 2 === 0 ? 1 : -1) * hemi;
      const sep = 0.16 * Math.pow(flux / 1e22, 0.3),
        tilt = 0.55 * Math.sin(Math.abs(latc)) * hemi,
        sig = Math.max(DPHI * 0.9, sep * 0.22);
      const area = 2 * Math.PI * Math.pow(sig * R * 100, 2),
        peak = flux / area; // gauss (R in cm)
      const dl = (sep / 2) * Math.cos(tilt),
        db = (sep / 2) * Math.sin(tilt);
      addGauss(latc - db, lonc + dl / Math.max(Math.cos(latc), 0.2), sig, lead * peak); // leading spot: west, closer to the equator
      addGauss(latc + db, lonc - dl / Math.max(Math.cos(latc), 0.2), sig, -lead * peak);
      events.push({ t, lat: latc, lon: lonc, flux, lead });
      if (events.length > 4000) events.shift();
    }
    function emergeRandom(dt) {
      const cp = cyclePhase(t);
      const rate = (act * (cyc ? 0.15 + 3.6 * cp.amp : 2.5)) / 86400; // regions per second (sun: up to ~4 per day near maximum)
      let n = 0;
      const lam = rate * dt;
      let L = Math.exp(-lam),
        k = 0,
        pp = 1;
      do {
        k++;
        pp *= rnd();
      } while (pp > L);
      n = k - 1;
      for (let q = 0; q < n; q++) {
        const u = rnd(),
          flux = 3e20 * Math.pow(1 - u * (1 - Math.pow(100, -0.8)), -1 / 0.8) * Math.min(4, Math.sqrt(act)); // power law 3e20..3e22 Mx
        const lat0 = cyc ? ((32 - 26 * cp.ph) * Math.PI) / 180 : ((10 + 45 * rnd()) * Math.PI) / 180;
        const la =
          (rnd() < 0.5 ? 1 : -1) * Math.max((2 * Math.PI) / 180, lat0 + ((rnd() - 0.5) * 14 * Math.PI) / 180);
        emerge(flux, la, rnd() * 2 * Math.PI);
        events[events.length - 1].t = t + rnd() * dt;
      }
    }
    // cyclic tridiagonal solve (implicit longitudinal diffusion), Sherman-Morrison
    const ca = new Float64Array(NL),
      cb = new Float64Array(NL),
      cc = new Float64Array(NL),
      cd = new Float64Array(NL),
      cx = new Float64Array(NL),
      cz = new Float64Array(NL),
      cu = new Float64Array(NL);
    const cp2 = new Float64Array(NL),
      dp = new Float64Array(NL);
    function tri(a, b, c, d, x, n) {
      cp2[0] = c[0] / b[0];
      dp[0] = d[0] / b[0];
      for (let i = 1; i < n; i++) {
        const m = b[i] - a[i] * cp2[i - 1];
        cp2[i] = c[i] / m;
        dp[i] = (d[i] - a[i] * dp[i - 1]) / m;
      }
      x[n - 1] = dp[n - 1];
      for (let i = n - 2; i >= 0; i--) x[i] = dp[i] - cp2[i] * x[i + 1];
    }
    function cyclicDiff(row, k) {
      // (1 + 2k) x_i - k x_{i-1} - k x_{i+1} = row_i, periodic
      const n = NL,
        g = -(1 + 2 * k);
      for (let i = 0; i < n; i++) {
        ca[i] = -k;
        cb[i] = 1 + 2 * k;
        cc[i] = -k;
      }
      cb[0] -= g;
      cb[n - 1] -= (-k * -k) / g;
      for (let i = 0; i < n; i++) cd[i] = row[i];
      tri(ca, cb, cc, cd, cx, n);
      for (let i = 0; i < n; i++) cu[i] = 0;
      cu[0] = g;
      cu[n - 1] = -k;
      tri(ca, cb, cc, cu, cz, n);
      const fact = (cx[0] + (-k * cx[n - 1]) / g) / (1 + cz[0] + (-k * cz[n - 1]) / g);
      for (let i = 0; i < n; i++) row[i] = cx[i] - fact * cz[i];
    }
    const rowBuf = new Float64Array(NL);
    const faceCosNorth = Float64Array.from(lat, (l) => Math.cos(l + DPHI / 2));
    const faceCosSouth = Float64Array.from(lat, (l) => Math.cos(l - DPHI / 2));
    const faceVelocity = Float64Array.from(lat, (l) => v0 * Math.sin(2 * (l + DPHI / 2)));
    function step(dt) {
      emergeRandom(dt);
      // 1. differential rotation: shift each latitude row (semi-Lagrangian, linear)
      for (let j = 0; j < NB; j++) {
        const s2 = sinl[j] * sinl[j],
          om = omegaEq - dOm * (0.6 * s2 + 0.4 * s2 * s2);
        const sh = ((om - omega0) * dt) / DLAM;
        const fl = Math.floor(sh),
          fr = sh - fl,
          base = j * NL;
        for (let i = 0; i < NL; i++) {
          const i0 = (((i - fl) % NL) + NL) % NL,
            i1 = (((i - fl - 1) % NL) + NL) % NL;
          tmp[base + i] = B[base + i0] * (1 - fr) + B[base + i1] * fr;
        }
      }
      B.set(tmp);
      // 2. Conservative flow with CFL-limited substeps at every stellar radius.
      const flowSteps = Math.max(1, Math.ceil((dt * Math.abs(v0)) / (R * DPHI * 0.35))),
        flowDt = dt / flowSteps;
      for (let flowStep = 0; flowStep < flowSteps; flowStep++) {
        for (let i = 0; i < NL; i++) {
          let Fm = 0;
          for (let j = 0; j < NB; j++) {
            let Fp = 0;
            if (j < NB - 1) {
              const v = faceVelocity[j],
                cf = faceCosNorth[j];
              Fp = v * cf * (v > 0 ? B[j * NL + i] : B[(j + 1) * NL + i]);
            }
            tmp[j * NL + i] = B[j * NL + i] - (flowDt / (R * DPHI * cosl[j])) * (Fp - Fm);
            Fm = Fp;
          }
        }
        B.set(tmp);
      }
      // 3. diffusion: latitude explicit (substeps), longitude implicit per row
      const nsub = Math.max(1, Math.ceil((dt * eta) / (R * R * DPHI * DPHI) / 0.2)),
        dts = dt / nsub;
      for (let s = 0; s < nsub; s++) {
        for (let j = 0; j < NB; j++)
          for (let i = 0; i < NL; i++) {
            const c = B[j * NL + i],
              n = j < NB - 1 ? B[(j + 1) * NL + i] : c,
              so = j > 0 ? B[(j - 1) * NL + i] : c;
            const cn = faceCosNorth[j],
              cs = faceCosSouth[j];
            tmp[j * NL + i] =
              c + ((dts * eta) / (R * R * DPHI * DPHI * cosl[j])) * (cn * (n - c) - cs * (c - so));
          }
        B.set(tmp);
      }
      for (let j = 0; j < NB; j++) {
        const k = (eta * dt) / (R * R * Math.max(cosl[j], 0.02) ** 2 * DLAM * DLAM);
        for (let i = 0; i < NL; i++) rowBuf[i] = B[j * NL + i];
        cyclicDiff(rowBuf, k);
        for (let i = 0; i < NL; i++) B[j * NL + i] = rowBuf[i];
      }
      // 4. decay by radial diffusion
      const f = Math.exp(-dt / tauDecay);
      for (let q = 0; q < B.length; q++) B[q] *= f;
      t += dt;
    }
    function stats() {
      let north = 0,
        south = 0,
        wn = 0,
        ws = 0,
        unsigned = 0,
        spots = 0,
        area = 0;
      for (let j = 0; j < NB; j++) {
        const w = cosl[j];
        for (let i = 0; i < NL; i++) {
          const b = B[j * NL + i];
          unsigned += Math.abs(b) * w;
          area += w;
          if (Math.abs(b) > 600) spots++;
          if (lat[j] > (60 * Math.PI) / 180) {
            north += b * w;
            wn += w;
          }
          if (lat[j] < (-60 * Math.PI) / 180) {
            south += b * w;
            ws += w;
          }
        }
      }
      return {
        t,
        polarN: north / wn,
        polarS: south / ws,
        meanAbsB: unsigned / area,
        spotCells: spots,
        phase: cyclePhase(t).ph,
      };
    }
    return st;
  }

  // ---- PFSS: spherical harmonic coefficients of Br (real, Schmidt semi-normalised) and field evaluation ----
  const legendreConstants = new Map();
  function legendre(lmax, x, P, dP) {
    let factors = legendreConstants.get(lmax);
    if (!factors) {
      const diagonal = new Float64Array(lmax + 1),
        a = [],
        b = [],
        derivative = [];
      for (let l = 0; l <= lmax; l++) {
        diagonal[l] = l ? Math.sqrt((2 * l - 1) / (2 * l)) : 0;
        a[l] = new Float64Array(l + 1);
        b[l] = new Float64Array(l + 1);
        derivative[l] = new Float64Array(l + 1);
        for (let m = 0; m <= l; m++) {
          derivative[l][m] = Math.sqrt(l * l - m * m);
          if (m === l) continue;
          a[l][m] = (2 * l - 1) / derivative[l][m];
          b[l][m] = l - 1 >= m ? Math.sqrt(((l - 1) * (l - 1) - m * m) / (l * l - m * m)) : 0;
        }
      }
      factors = { diagonal, a, b, derivative };
      legendreConstants.set(lmax, factors);
    }
    // Schmidt semi-normalised associated Legendre functions P[l][m](x) and derivatives with respect to theta, x = cos(theta)
    const s = Math.sqrt(Math.max(1e-12, 1 - x * x));
    for (let l = 0; l <= lmax; l++)
      for (let m = 0; m <= l; m++) {
        P[l][m] = 0;
        dP[l][m] = 0;
      }
    P[0][0] = 1;
    for (let m = 1; m <= lmax; m++)
      P[m][m] = P[m - 1][m - 1] * s * factors.diagonal[m] * (m === 1 ? Math.SQRT2 : 1);
    for (let m = 0; m <= lmax; m++)
      for (let l = m + 1; l <= lmax; l++) {
        const a = factors.a[l][m],
          b = factors.b[l][m];
        P[l][m] = a * x * P[l - 1][m] - b * (l - 2 >= m ? P[l - 2][m] : 0);
      }
    // dP/dtheta = (l x P_l^m - sqrt(l^2 - m^2) P_{l-1}^m) / s  (Schmidt), guarded at the poles
    for (let l = 1; l <= lmax; l++)
      for (let m = 0; m <= l; m++)
        dP[l][m] = (l * x * P[l][m] - factors.derivative[l][m] * (l - 1 >= m ? P[l - 1][m] : 0)) / s;
  }
  function createPFSS(lmax, rss) {
    lmax = lmax || 24;
    rss = rss || 2.5;
    const g = [],
      h = [],
      P = [],
      dP = [];
    for (let l = 0; l <= lmax; l++) {
      g.push(new Float64Array(l + 1));
      h.push(new Float64Array(l + 1));
      P.push(new Float64Array(l + 1));
      dP.push(new Float64Array(l + 1));
    }
    const longitudeCos = [],
      longitudeSin = [];
    for (let i = 0; i < NL; i += 2) {
      const longitude = (i + 0.5) * DLAM;
      longitudeCos[i] = Float64Array.from({ length: lmax + 1 }, (_, m) => Math.cos(m * longitude));
      longitudeSin[i] = Float64Array.from({ length: lmax + 1 }, (_, m) => Math.sin(m * longitude));
    }
    const pointCos = new Float64Array(lmax + 1),
      pointSin = new Float64Array(lmax + 1);
    function fit(B) {
      // coefficients of Br at r = 1: Br = sum_l,m (g cos m phi + h sin m phi) P_l^m(cos theta), Schmidt orthogonality (2l+1)/(4 pi)
      for (let l = 0; l <= lmax; l++) {
        g[l].fill(0);
        h[l].fill(0);
      }
      const cm = new Float64Array(lmax + 1),
        sm = new Float64Array(lmax + 1);
      const step = 2; // every 2nd cell is enough for lmax <= 40
      for (let j = 0; j < NB; j += step) {
        const th = Math.PI / 2 - lat[j];
        legendre(lmax, Math.cos(th), P, dP);
        const w = Math.sin(th) * DPHI * DLAM * step * step;
        for (let m = 0; m <= lmax; m++) {
          cm[m] = 0;
          sm[m] = 0;
        }
        for (let i = 0; i < NL; i += step) {
          const b = B[j * NL + i],
            cs = longitudeCos[i],
            sn = longitudeSin[i];
          for (let m = 0; m <= lmax; m++) {
            cm[m] += b * cs[m];
            sm[m] += b * sn[m];
          }
        }
        for (let l = 1; l <= lmax; l++)
          for (let m = 0; m <= l; m++) {
            const f = ((2 * l + 1) / (4 * Math.PI)) * w * P[l][m];
            g[l][m] += f * cm[m];
            h[l][m] += f * sm[m];
          }
      }
    }
    // radial factors of the source-surface potential
    const rssPower = Float64Array.from({ length: lmax + 1 }, (_, l) => Math.pow(1 / rss, l + 2));
    const divisor = Float64Array.from(
      { length: lmax + 1 },
      (_, l) => l + 1 + l * Math.pow(1 / rss, 2 * l + 1),
    );
    const P2 = [],
      dP2 = [];
    for (let l = 0; l <= lmax; l++) {
      P2.push(new Float64Array(l + 1));
      dP2.push(new Float64Array(l + 1));
    }
    function field(r, th, ph, out) {
      legendre(lmax, Math.cos(th), P2, dP2);
      const s = Math.max(1e-6, Math.sin(th));
      for (let m = 0; m <= lmax; m++) {
        pointCos[m] = Math.cos(m * ph);
        pointSin[m] = Math.sin(m * ph);
      }
      let br = 0,
        bt = 0,
        bp = 0;
      for (let l = 1; l <= lmax; l++) {
        const decaying = Math.pow(r, -(l + 2)),
          rising = Math.pow(r / rss, l - 1);
        const a = ((l + 1) * decaying + l * rising * rssPower[l]) / divisor[l];
        const b = (decaying - rising * rssPower[l]) / divisor[l];
        for (let m = 0; m <= l; m++) {
          const c = pointCos[m],
            sn = pointSin[m],
            gc = g[l][m] * c + h[l][m] * sn,
            gs = -g[l][m] * sn + h[l][m] * c;
          br += a * gc * P2[l][m];
          bt -= b * gc * dP2[l][m];
          bp -= (b * m * gs * P2[l][m]) / s;
        }
      }
      out[0] = br;
      out[1] = bt;
      out[2] = bp;
      return out;
    }
    return { fit, field, lmax, rss, g, h };
  }
  // ---- field lines and loops ----
  function traceLoops(sft, pf, opt) {
    const N = (opt && opt.count) || 400,
      rnd = rng((opt && opt.seed) || 7),
      B = sft.B,
      minB = (opt && opt.minB) || 25;
    // footpoints weighted by |Br| above a threshold (rejection sampling)
    let maxB = 0;
    for (let q = 0; q < B.length; q++) maxB = Math.max(maxB, Math.abs(B[q]));
    const loops = [],
      open = [],
      o = [0, 0, 0];
    const toXYZ = (r, th, ph) => [
      r * Math.sin(th) * Math.cos(ph),
      r * Math.cos(th),
      r * Math.sin(th) * Math.sin(ph),
    ];
    let tries = 0;
    while (loops.length + open.length < N && tries++ < N * 60) {
      const j = Math.floor(rnd() * NB),
        i = Math.floor(rnd() * NL),
        b = B[j * NL + i];
      if (Math.abs(b) < minB || rnd() * Math.min(maxB, 400) > Math.abs(b) * cosl[j] * 1.0) continue;
      let r = 1.002,
        th = Math.PI / 2 - lat[j] + (rnd() - 0.5) * DPHI,
        ph = (i + rnd()) * DLAM;
      const dir = b > 0 ? 1 : -1;
      const pts = [toXYZ(r, th, ph)];
      let closed = false,
        len = 0;
      for (let k = 0; k < 400; k++) {
        pf.field(r, th, ph, o);
        const m = Math.hypot(o[0], o[1], o[2]) || 1e-9,
          ds = Math.min(0.02, 0.01 * r) * dir;
        // midpoint step in spherical coordinates
        const r1 = r + (0.5 * ds * o[0]) / m,
          t1 = th + (0.5 * ds * o[1]) / m / r,
          p1 = ph + (0.5 * ds * o[2]) / m / (r * Math.max(Math.sin(th), 1e-3));
        pf.field(r1, t1, p1, o);
        const m1 = Math.hypot(o[0], o[1], o[2]) || 1e-9;
        r += (ds * o[0]) / m1;
        th += (ds * o[1]) / m1 / r1;
        ph += (ds * o[2]) / m1 / (r1 * Math.max(Math.sin(t1), 1e-3));
        len += Math.abs(ds);
        if (k % 2 === 0 || r < 1.001) pts.push(toXYZ(Math.max(r, 1), th, ph));
        if (r < 1) {
          closed = true;
          break;
        }
        if (r > pf.rss) break;
      }
      const footB = Math.abs(b);
      if (closed && pts.length > 3) {
        // RTV scaling: T_max = 1400 (p L)^(1/3) K, E_H = 9.8e4 p^(7/6) L^(-5/6) (cgs); heating grows with the footpoint field, falls with length
        const Lcm = (len * sft.R100) / 2,
          EH = (4e-7 * Math.pow(footB, 1.0)) / Math.pow(Lcm / 1e10, 1.0);
        const p = Math.pow((EH * Math.pow(Lcm, 5 / 6)) / 9.8e4, 6 / 7),
          T = 1400 * Math.cbrt(p * Lcm),
          n = p / (2 * 1.38e-16 * T);
        loops.push({ pts, len, footB, T, n, p });
      } else if (!closed) open.push({ pts, footB });
    }
    return { loops, open };
  }
  // open/closed map: trace one field line per coarse cell from the surface; 1 = closed (stays below the source surface), 0 = open
  function openMap(pf, W, H) {
    W = W || 64;
    H = H || 32;
    const out = new Float32Array(W * H),
      o = [0, 0, 0];
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        let r = 1.003,
          th = Math.PI * (1 - (j + 0.5) / H),
          ph = ((i + 0.5) / W) * 2 * Math.PI;
        pf.field(r, th, ph, o);
        const dir = o[0] >= 0 ? 1 : -1;
        let closed = 0;
        for (let k = 0; k < 160; k++) {
          pf.field(r, th, ph, o);
          const m = Math.hypot(o[0], o[1], o[2]) || 1e-9,
            ds = Math.min(0.05, 0.03 * r) * dir;
          r += (ds * o[0]) / m;
          th += (ds * o[1]) / m / r;
          ph += (ds * o[2]) / m / (r * Math.max(Math.sin(th), 1e-3));
          if (r < 1) {
            closed = 1;
            break;
          }
          if (r > pf.rss) break;
        }
        out[j * W + i] = closed;
      }
    return out;
  }
  const api = { createSFT, createPFSS, traceLoops, openMap, NL, NB };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StarSimMag = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
