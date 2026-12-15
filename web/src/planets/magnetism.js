/* PlanetMagnetism v1: simplified but physically derived planetary magnetic fields.
 * Everything follows from the planet profile (mass, radius, composition, age, rotation, heat flux, tectonic regime):
 *  1 interior: core radius from the metal mass fraction and a compressed core density (two-layer model)
 *  2 dynamo condition: core heat flux (fraction of the surface heat flow) must exceed the adiabatic conduction flux of the core
 *    (thermally driven) and the core must be liquid; rotation sets the Rossby number and with it dipolar or multipolar fields
 *  3 field strength: Christensen & Aubert (2006) / Christensen (2010) scaling laws, Lorentz number Lo ~ Ra_Q*^0.34,
 *    constant calibrated once on Earth (Ra_Q* about 4e-13, Ro_l about 0.09, equatorial surface field 30.4 microtesla)
 *  4 geometry: dipole moment from the dipolar fraction of the field at the dynamo-region boundary, tilt, offset, quadrupole when multipolar
 *  5 crust: remanent magnetisation from a former dynamo (Mars/Moon like anomalies) as buried dipoles
 *  6 magnetosphere: Chapman-Ferraro standoff from stellar-wind pressure at the orbit
 * Pure, deterministic (seeded hash), no Math.random. Units SI; angles in radians; planet-fixed frame (z = rotation axis).
 * Sources: Christensen & Aubert 2006 GJI 166; Christensen 2010 Space Sci Rev 152; Olson & Christensen 2006 EPSL 250; Stevenson 2003;
 * Connerney 1993 (field models of the giants), Anderson 2012 (Mercury), Acuna 1999 (Mars crust). */
(function (root) {
  'use strict';
  const MU0 = 4e-7 * Math.PI,
    ME = 5.972e24,
    RE = 6.371e6,
    MJ = 1.898e27,
    G = 6.674e-11;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  function hash(seed, k) {
    let h = (seed >>> 0) ^ Math.imul(k + 0x9e3779b9, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  const CAL = { Ra: 3.9e-13, Ro: 0.09, Lo: null };

  /* ---------- 1 interior of a terrestrial / icy body ---------- */
  function interiorRocky(p) {
    const R = p.radiusM,
      M = p.massKg,
      fm = clamp(
        (p.metalFraction || 0) * clamp(p.differentiation == null ? 1 : p.differentiation, 0, 1),
        0,
        0.9,
      );
    const mE = M / ME;
    const rhoC = 7000 + 4000 * Math.pow(Math.max(mE, 0.01), 0.6); // compressed iron-alloy core density (Earth 11000)
    const Mc = fm * M,
      rc = Math.min(Math.cbrt((3 * Mc) / (4 * Math.PI * rhoC)), 0.95 * R);
    const gc = rc > 0 ? (G * Mc) / (rc * rc) : 0; // gravity at the core-mantle boundary
    return { R, M, Mc, rc, rhoC, rcFrac: rc / R, gSurf: (G * M) / (R * R), gCmb: gc };
  }

  /* ---------- 2/3 dynamo model, shared for solid-surface planets and fluid giants ---------- */
  function scaling(reg) {
    // reg: {rin, rout (dynamo shell), rho, g, alpha, cp, q (convective flux at outer boundary, W/m2), omega}
    const D = Math.max(reg.rout - reg.rin, 1);
    const Fb = (reg.alpha * reg.g * reg.q) / (reg.rho * reg.cp); // buoyancy flux per unit mass, m2/s3
    const Ra = Fb / (Math.pow(reg.omega, 3) * D * D);
    const Ro = CAL.Ro * Math.pow(Ra / CAL.Ra, 0.41);
    const LoRaw = Math.pow(Ra, 0.34);
    return { D, Fb, Ra, Ro, LoRaw };
  }
  const EARTH_REF = {
    rin: 1.22e6,
    rout: 3.48e6,
    rho: 11000,
    g: 10.7,
    alpha: 1.5e-5,
    cp: 800,
    q: 0.043,
    omega: 7.292e-5,
  };
  (function calibrate() {
    const s = scaling(EARTH_REF);
    CAL.Ra = s.Ra;
    // equatorial surface dipole field of Earth 30.4 microtesla = fdip/sqrt2 * Brms_cmb * (rc/R)^3 with fdip 0.35 -> Brms at the boundary
    const Brms = 30.4e-6 / ((0.35 / Math.SQRT2) * Math.pow(EARTH_REF.rout / RE, 3));
    CAL.Lo = Brms / (Math.sqrt(EARTH_REF.rho * MU0) * EARTH_REF.omega * s.D * s.LoRaw);
  })();
  function dynamoField(reg, R) {
    const s = scaling(reg);
    const Brms = CAL.Lo * s.LoRaw * Math.sqrt(reg.rho * MU0) * reg.omega * s.D; // rms field in the shell, T
    const thin = reg.rin / reg.rout;
    let fdip;
    if (s.Ro < 0.12 && thin < 0.75)
      fdip = 0.35; // dipole dominated regime
    else
      fdip = clamp(0.35 * Math.pow(0.12 / Math.max(s.Ro, 0.12), 0.5) * (thin >= 0.75 ? 0.6 : 1), 0.04, 0.35); // multipolar
    const dipolar = fdip >= 0.3;
    const Beq = (fdip / Math.SQRT2) * Brms * Math.pow(reg.rout / R, 3); // equatorial surface dipole field, T
    return { ...s, Brms, fdip, dipolar, Beq, thin };
  }

  /* ---------- derive for a profile ---------- */
  function derive(p) {
    const seed = p.seed >>> 0 || 1,
      kind = p.kind || p.type || 'rocky';
    const gas =
      /gas|ice|giant|jovian|neptun/i.test(String(kind)) ||
      (p.coreRadiusFraction != null && p.rotationHours != null);
    const out = { version: 1, seed, class: gas ? 'fluid' : 'solid' };
    const R = p.radiusM,
      M = p.massKg;
    if (gas) {
      const Omega = (2 * Math.PI) / ((p.rotationHours || 10) * 3600);
      const mJ = M / MJ,
        iceGiant = /ice|neptun|uranus/i.test(String(kind)) || mJ < 0.12;
      const rout = (iceGiant ? 0.78 : 0.84 * Math.pow(Math.max(mJ, 0.05), 0.25)) * R; // metallic hydrogen / ionic ocean outer radius
      // ice giants: thin dynamo shell (ionic ocean) around a stably stratified interior -> multipolar; gas giants: metallic hydrogen down to the core
      const rin = iceGiant
        ? 0.7 * R
        : Math.min(clamp(p.coreRadiusFraction || 0.2, 0.05, 0.6) * R, 0.8 * rout);
      const age = (p.bodyAgeMa || 4500) / 4500;
      let qInt = 5.4 * mJ * Math.pow(71.49e6 / R, 2) * Math.pow(age, -0.5) * (iceGiant ? 0.1 : 1); // Kelvin-Helmholtz cooling, fitted J/S, ice giants low
      qInt = Math.max(qInt, 0.01);
      const qAtDyn = qInt * Math.pow(R / rout, 2);
      const rho = (M / ((4 / 3) * Math.PI * R * R * R)) * (iceGiant ? 1.6 : 0.55);
      const g = ((G * M) / (R * R)) * (iceGiant ? 1 : 1.1);
      const reg = {
        rin,
        rout,
        rho,
        g,
        alpha: iceGiant ? 3e-4 : 2e-4,
        cp: iceGiant ? 4e3 : 1.3e4,
        q: qAtDyn,
        omega: Omega,
      };
      out.interior = { rin, rout, rhoDyn: rho, qIntWm2: qInt, iceGiant };
      const f = dynamoField(reg, R);
      // fluid dynamo efficiency, calibrated once on Jupiter (observed 428 microtesla), same constant for all giants
      f.Beq *= 0.31;
      f.Brms *= 0.31;
      // helium rain below about 150 K at 1 bar creates a stably stratified layer above the dynamo region (Stevenson 1982 skin effect):
      // non-axisymmetric parts are filtered out, the field is weaker and nearly axisymmetric (Saturn)
      const stratified = !iceGiant && p.temperature1BarK != null && p.temperature1BarK < 150;
      if (stratified) {
        f.Beq *= 0.26;
        out.stratifiedLayer = true;
      }
      return finishDipole(out, p, f, reg, true, seed, null);
    }
    // rocky / icy solid body
    const ci = interiorRocky(p);
    const Omega = (2 * Math.PI) / Math.max(p.rotationPeriodS || 86400, 3600);
    const ageGa = (p.bodyAgeMa || 4500) / 1000;
    const stagnant = /stable|stagnant|lid|none/i.test(String(p.regime || 'plate'));
    // CMB heat flow as a fraction of the surface heat flow: efficient mantle cooling with plate tectonics, strongly reduced under a stagnant lid
    // (Stevenson 2003, Nimmo 2002)
    const qS = p.heatFluxWm2 != null ? p.heatFluxWm2 : 0.06,
      phi = stagnant ? 0.05 : 0.22;
    const qCmb = ci.rc > 0 ? phi * qS * Math.pow(ci.R / ci.rc, 2) : 0;
    // adiabatic conduction flux at the CMB: k alpha g T / cp
    // pressure at the CMB from the mantle column (mean mantle density 3500-4500, mean gravity between surface and CMB)
    const rhoMantle = (M - ci.Mc) / ((4 / 3) * Math.PI * (Math.pow(R, 3) - Math.pow(ci.rc, 3)) || 1),
      gMean = 0.5 * (ci.gSurf + ci.gCmb);
    const Pcmb = rhoMantle * gMean * (R - ci.rc) * 0.95;
    const ageF = 1 + 0.1 * clamp((4.5 - ageGa) / 4.5, -0.5, 1); // young bodies are hotter
    const Tnow = (1500 + 1.8e-8 * Pcmb) * ageF,
      kCore = 40; // CMB temperature: Earth about 4000 K, Mars about 1900 K
    const qAd = (kCore * 1.5e-5 * ci.gCmb * Tnow) / 800;
    const TliqCmb = 1400 + 1.5e-8 * Pcmb; // Fe-alloy liquidus with light elements at the CMB
    const coreLiquid = Tnow > TliqCmb && ci.Mc > 0;
    // inner core: it exists when the adiabat of the liquid core reaches the (pressure dependent) liquidus before the centre (Fe: about 5400 K at 330 GPa)
    const Pcen = 0.85 * ci.rhoC * ci.gCmb * ci.rc,
      TliqC = 1800 + 1.0e-8 * Pcen,
      Tcen = Tnow * 1.37;
    const fic = coreLiquid ? clamp(Math.sqrt(Math.max(0, TliqC - Tcen) / (TliqC * 0.2)), 0, 0.8) : 0;
    const qThermal = Math.max(0, qCmb - qAd),
      qConv = qThermal + 0.5 * qCmb * fic;
    const reg = {
      rin: ci.rc * fic,
      rout: Math.max(ci.rc, 1),
      rho: ci.rhoC,
      g: ci.gCmb,
      alpha: 1.5e-5,
      cp: 800,
      q: Math.max(qConv, 1e-6),
      omega: Omega,
    };
    out.interior = {
      ...ci,
      qCmbWm2: qCmb,
      qAdWm2: qAd,
      TcmbK: Tnow,
      TliqK: TliqCmb,
      coreLiquid,
      innerCoreFrac: fic,
      stagnantLid: stagnant,
    };
    const dynamoNow = coreLiquid && qConv > 1e-4;
    const f = dynamoField(reg, R);
    // thin mantle over a very large core: a stably stratified layer on top of the dynamo region filters the field (Christensen 2006, Mercury), calibrated on Mercury
    if (ci.rcFrac > 0.7) {
      f.Beq *= 0.3;
      out.stratifiedLayer = true;
    }
    // very slow rotation (Rossby number above 1): the scaling laws no longer hold and the field collapses (Mercury, Venus-like): B ~ Ro^-1.5
    if (f.Ro > 1) {
      const att = Math.pow(f.Ro, -1.5);
      f.Beq *= att;
      f.Brms *= att;
    }
    // a past dynamo (early hot core) magnetised the crust: paleo field scales with the early core heat flux
    const early = {
      ...reg,
      rin: 0,
      omega: Math.max(Omega, 7e-5),
      q: Math.max(0.1 * Math.pow(ci.R / Math.max(ci.rc, 1), 2) * 0.22 * (qS * 3 + 0.04), qAd * 1.5),
    };
    const fPaleo = dynamoField(early, R);
    const hadDynamo = ci.Mc > 0 && ci.rc > 0.15e6;
    const why = dynamoNow
      ? f.Ro > 1
        ? 'slow-rotation'
        : 'active'
      : ci.Mc <= 0
        ? 'no-core'
        : !coreLiquid
          ? 'core-solid'
          : 'core-heat-flux-subadiabatic';
    return finishDipole(out, p, f, reg, dynamoNow, seed, { hadDynamo, fPaleo, ci, ageGa, why });
  }

  function finishDipole(out, p, f, reg, active, seed, extra) {
    const R = p.radiusM,
      solid = out.class === 'solid';
    if (active && f.Beq < 5e-9) {
      active = false;
      if (extra) extra.why = 'weak';
    } // below 5 nT: no usable global field
    out.why = extra && extra.why ? extra.why : 'active';
    out.dynamoActive = !!active;
    out.rossby = f.Ro;
    out.raQ = f.Ra;
    out.dipoleFraction = f.fdip;
    const BeqS = active ? f.Beq : 0;
    const u1 = hash(seed, 1),
      u2 = hash(seed, 2),
      u3 = hash(seed, 3),
      u4 = hash(seed, 4),
      u5 = hash(seed, 5);
    let tilt = 0,
      offset = 0,
      quad = 0;
    if (active) {
      if (f.dipolar) {
        tilt = (u1 * u1 * 16 * Math.PI) / 180;
        offset = 0.03 + 0.06 * u2;
        quad = 0.1 + 0.15 * u4;
        if (out.stratifiedLayer) {
          tilt *= 0.05;
          offset = 0.01;
          quad = 0.05;
        }
      } else {
        tilt = ((25 + 45 * u1) * Math.PI) / 180;
        offset = 0.1 + 0.3 * u2;
        quad = 0.7 + 0.5 * u4;
      }
      if (solid && reg.rout / R > 0.7) offset = Math.max(offset, 0.12 + 0.1 * u2); // thin shell around a big core (Mercury)
    }
    const polarity = u5 < 0.8 ? 1 : -1; // 1 = like today's Earth (field points north at the equator)
    const moment = (BeqS * 4 * Math.PI * Math.pow(R, 3)) / MU0; // A m2
    out.dipole = {
      equatorialSurfaceT: BeqS,
      momentAm2: moment,
      tiltRad: tilt,
      tiltDeg: (tilt * 180) / Math.PI,
      offsetR: offset,
      offsetAzimuthRad: u3 * 2 * Math.PI,
      polarity,
      quadrupoleRatio: quad,
    };
    out.regime = !active ? 'none' : f.dipolar ? 'dipolar' : 'multipolar';
    let crust = null;
    if (solid && extra) {
      const paleoBeq = extra.hadDynamo ? Math.min(extra.fPaleo.Beq, 6e-5) : 0;
      const mafic = p.basaltFraction != null ? p.basaltFraction : 0.4,
        th = p.crustThicknessM || 30000;
      const crustAgeFactor = clamp((p.surfaceAgeMa || 3000) / 3500, 0.1, 1.2);
      const amp =
        (active ? 0.004 : 1) * paleoBeq * 0.35 * mafic * crustAgeFactor * clamp(th / 40000, 0.3, 1.5); // T at the surface, strongest sources
      crust = {
        sources: amp > 1e-10 ? 48 : 0,
        amplitudeT: amp,
        depthM: Math.max(th * 0.5, 0.05 * R),
        paleoEquatorialT: paleoBeq,
      };
    }
    out.crust = crust;
    // magnetosphere: Chapman-Ferraro standoff with solar-wind pressure scaled by orbit distance
    const au = (p.orbitAU != null ? p.orbitAU : p.formationState && p.formationState.orbitAU) || 1;
    const Psw = (p.windPressure1AU > 0 ? p.windPressure1AU : 2e-9) / (au * au),
      fnose = 2; // stellar wind pressure from the star model when known
    out.magnetosphere =
      BeqS > 0
        ? { standoffR: Math.pow((fnose * fnose * BeqS * BeqS) / (2 * MU0 * Psw), 1 / 6), solarWindPa: Psw }
        : { standoffR: 0, solarWindPa: Psw, note: 'kein globales Feld: induzierte Magnetosphaere' };
    out.radiusM = R;
    return out;
  }

  /* ---------- field evaluation ---------- */
  function sources(m) {
    if (m._src) return m._src;
    const R = m.radiusM,
      src = [];
    const c = m.crust;
    if (c && c.sources > 0) {
      const seed = m.seed,
        N = c.sources,
        golden = Math.PI * (3 - Math.sqrt(5));
      const bias = hash(seed, 77) * 2 * Math.PI,
        bl = hash(seed, 78) * 2 - 1;
      for (let i = 0; i < N; i++) {
        const y = 1 - (2 * (i + 0.5)) / N,
          rr = Math.sqrt(1 - y * y),
          th = golden * i + hash(seed, 100 + i) * 0.6;
        const x = Math.cos(th) * rr,
          z = Math.sin(th) * rr;
        const hemi = x * Math.cos(bias) + z * Math.sin(bias); // old highland hemisphere magnetised stronger
        const w =
          (0.25 + 0.75 / (1 + Math.exp(-3 * hemi * (bl > 0 ? 1 : -1)))) *
          Math.exp(3 * (hash(seed, 200 + i) - 0.5));
        const depth = c.depthM * (0.6 + 0.8 * hash(seed, 300 + i)),
          r0 = R - depth;
        const dT = hash(seed, 400 + i) * Math.PI,
          dP = hash(seed, 500 + i) * 2 * Math.PI;
        const mom = ((c.amplitudeT * 4 * Math.PI * Math.pow(depth + 0.4 * c.depthM, 3)) / MU0) * w * 0.6;
        src.push({
          p: [x * r0, y * r0, z * r0],
          m: [mom * Math.sin(dT) * Math.cos(dP), mom * Math.cos(dT), mom * Math.sin(dT) * Math.sin(dP)],
        });
      }
    }
    m._src = src;
    return src;
  }

  /* ---------- time evolution: secular variation and polarity reversals (time in kyr relative to the present) ----------
   * Reversals: Poisson process, rate per kyr = 0.004 (Earth: about 4 per Myr) scaled with (Ro/Ro_Earth)^2 for dipole dominated dynamos
   * (Driscoll & Olson 2009, Olson & Amit 2014), none for multipolar fields. During a reversal (about 8 kyr, Merrill & McFadden 1999)
   * the dipole moment falls to about 15 percent, the dipole tilts strongly and the non-dipole part persists.
   * Secular variation: dipole moment varies by about 18 percent and the tilt by about 6 degrees with periods of a few kyr (archaeomagnetic
   * records), the tilt azimuth drifts westward by about 0.05 degrees per year. The present (t = 0) is the base state of the model. */
  function chronology(m) {
    if (m._chr) return m._chr;
    const W = 5000,
      lam = m.regime === 'dipolar' ? 0.004 * clamp(Math.pow((m.rossby || 0.09) / 0.09, 2), 0.1, 20) : 0,
      revs = [];
    if (lam > 0) {
      let t = -W,
        i = 0;
      while (i < 600) {
        const u = clamp(hash(m.seed, 1000 + i), 1e-6, 1 - 1e-6);
        t += -Math.log(u) / lam;
        i++;
        if (t >= W) break;
        if (Math.abs(t) > 20) revs.push(t);
      }
    }
    let nb = 0;
    for (const r of revs) if (r <= 0) nb++;
    m._chr = {
      revs,
      windowKyr: W,
      pol0: (m.dipole.polarity || 1) * (nb % 2 ? -1 : 1),
      reversalsPerMyr: lam * 1000,
    };
    return m._chr;
  }
  function epochState(m, tKyr) {
    tKyr = tKyr || 0;
    const c = chronology(m),
      d = m.dipole;
    let n = 0,
      near = 1e9;
    for (let i = 0; i < c.revs.length; i++) {
      const r = c.revs[i];
      if (r <= tKyr) n++;
      const dd = Math.abs(tKyr - r);
      if (dd < near) near = dd;
    }
    const pol = c.pol0 * (n % 2 ? -1 : 1),
      half = 4,
      trans = near < half ? 1 - (near / half) * (near / half) : 0,
      k = m.seed % 97;
    const sv = (t) =>
      0.5 * Math.sin((2 * Math.PI * t) / 3.1 + (k % 7)) +
      0.3 * Math.sin((2 * Math.PI * t) / 8.7 + (k % 11)) +
      0.2 * Math.sin((2 * Math.PI * t) / 21.3 + (k % 13));
    const tv = (t) =>
      Math.sin((2 * Math.PI * t) / 2.3 + 1) +
      0.6 * Math.sin((2 * Math.PI * t) / 6.1 + 2) +
      0.4 * Math.sin((2 * Math.PI * t) / 14 + 3);
    const scale = Math.max(0.05, (1 + 0.18 * sv(tKyr)) / (1 + 0.18 * sv(0))) * (1 - 0.85 * trans);
    const tilt = Math.max(0, d.tiltRad + (d.tiltRad > 0.01 ? 0.1 * (tv(tKyr) - tv(0)) : 0) + 0.7 * trans);
    return {
      tKyr,
      polarity: pol,
      scale,
      tiltRad: tilt,
      azRad: -0.87 * tKyr,
      transition: trans,
      quadBoost: 1 / Math.max(scale, 0.15),
      reversing: trans > 0.05,
    };
  }

  function dipoleB(out, r, p, mv) {
    const dx = r[0] - p[0],
      dy = r[1] - p[1],
      dz = r[2] - p[2],
      d2 = dx * dx + dy * dy + dz * dz,
      d = Math.sqrt(d2),
      d5 = d2 * d2 * d,
      d3 = d2 * d,
      md = mv[0] * dx + mv[1] * dy + mv[2] * dz,
      k = MU0 / (4 * Math.PI);
    out[0] += k * ((3 * md * dx) / d5 - mv[0] / d3);
    out[1] += k * ((3 * md * dy) / d5 - mv[1] / d3);
    out[2] += k * ((3 * md * dz) / d5 - mv[2] / d3);
  }
  /** Cartesian field (T) in the planet-fixed frame (z = rotation axis) at position r (m); st = epoch state (default: present) */
  function fieldCartesian(m, r, st) {
    const out = [0, 0, 0],
      src = sources(m),
      d = m.dipole;
    st = st || m._ep0 || (m._ep0 = epochState(m, 0));
    if (d.momentAm2 > 0) {
      const R = m.radiusM,
        az = (m.seed % 628) / 100 + st.azRad,
        sT = Math.sin(st.tiltRad),
        cT = Math.cos(st.tiltRad),
        oa = d.offsetAzimuthRad;
      const mm = -d.momentAm2 * st.polarity * st.scale,
        c = [d.offsetR * R * 0.5 * Math.cos(oa), d.offsetR * R * 0.5 * Math.sin(oa), d.offsetR * R * 0.85];
      dipoleB(out, r, c, [mm * sT * Math.cos(az), mm * sT * Math.sin(az), mm * cT]);
      if (d.quadrupoleRatio > 0.05) {
        const qs = d.quadrupoleRatio * d.momentAm2 * 0.5 * st.scale * st.quadBoost,
          qa = (m.seed % 628) / 100 + 1.1,
          qt = d.tiltRad * 0.7 + 0.3;
        const sx = Math.sin(qt) * Math.cos(qa),
          sy = Math.sin(qt) * Math.sin(qa),
          sz = Math.cos(qt),
          off = 0.12 * R;
        dipoleB(out, r, [c[0] + sx * off, c[1] + sy * off, c[2] + sz * off], [qs * sx, qs * sy, qs * sz]);
        dipoleB(out, r, [c[0] - sx * off, c[1] - sy * off, c[2] - sz * off], [-qs * sx, -qs * sy, -qs * sz]);
      }
    }
    for (let i = 0; i < src.length; i++) dipoleB(out, r, src[i].p, src[i].m);
    return out;
  }
  /** geographic field: lat, lon (rad), alt (m), optional time tKyr -> {north, east, down, total, inclination, declination, radial, horizontal} in tesla / rad */
  function fieldAt(m, lat, lon, alt, tKyr) {
    const R = m.radiusM + (alt || 0),
      cl = Math.cos(lat),
      sl = Math.sin(lat),
      co = Math.cos(lon),
      so = Math.sin(lon);
    const st = tKyr ? (m._epc && m._epc.tKyr === tKyr ? m._epc : (m._epc = epochState(m, tKyr))) : null;
    const r = [R * cl * co, R * cl * so, R * sl],
      B = fieldCartesian(m, r, st);
    const Br = B[0] * cl * co + B[1] * cl * so + B[2] * sl;
    const Bn = -B[0] * sl * co - B[1] * sl * so + B[2] * cl;
    const Be = -B[0] * so + B[1] * co;
    const H = Math.hypot(Bn, Be),
      tot = Math.hypot(Bn, Be, Br);
    return {
      north: Bn,
      east: Be,
      down: -Br,
      radial: Br,
      total: tot,
      horizontal: H,
      inclination: Math.atan2(-Br, H),
      declination: Math.atan2(Be, Bn),
    };
  }
  /** field lines: seeds on rings around the outward-field pole, traced through the full model (RK2) until they re-enter the planet or leave 40 radii.
   *  Returns polylines as flat arrays [x,y,z,...] in the planet frame (z = rotation axis), metres. */
  function fieldLines(m, tKyr, rings, perRing) {
    const R = m.radiusM,
      st = tKyr ? epochState(m, tKyr) : null,
      out = [];
    if (!(m.dipole.momentAm2 > 0)) return out;
    perRing = perRing || 8;
    if (!rings) {
      rings = [];
      const N = 7;
      for (let k = 0; k < N; k++)
        rings.push((Math.asin(Math.sqrt((0.8 * (k + 0.5)) / N)) * 180) / Math.PI + 4 * (k === 0 ? 1 : 0));
    } // equal magnetic flux between the rings
    const probe = fieldCartesian(m, [0, 0, R * 1.01], st),
      north = fieldCartesian(m, [0, 0, -R * 1.01], st);
    // outward pole: direction of the dipole moment as built for this epoch
    const d = m.dipole,
      az = (m.seed % 628) / 100 + (st ? st.azRad : 0),
      tl = st ? st.tiltRad : d.tiltRad,
      pol = st ? st.polarity : m._ep0 ? m._ep0.polarity : d.polarity;
    const sgn = -pol * -1; // moment = -pol * z-ish: outward region lies on the side of the moment vector
    const ax = [Math.sin(tl) * Math.cos(az), Math.sin(tl) * Math.sin(az), Math.cos(tl)].map(
      (v) => v * -pol * -1 * -1,
    );
    const un = (v) => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    const A = un(ax),
      t1 = un(Math.abs(A[2]) < 0.9 ? [-A[1], A[0], 0] : [0, -A[2], A[1]]),
      t2 = [A[1] * t1[2] - A[2] * t1[1], A[2] * t1[0] - A[0] * t1[2], A[0] * t1[1] - A[1] * t1[0]];
    for (const deg of rings) {
      const th = (deg * Math.PI) / 180;
      for (let k = 0; k < perRing; k++) {
        const ph = ((k + 0.5 * (rings.indexOf(deg) % 2)) / perRing) * 2 * Math.PI,
          c = Math.cos(ph),
          s_ = Math.sin(ph);
        const dir = [
          A[0] * Math.cos(th) + (t1[0] * c + t2[0] * s_) * Math.sin(th),
          A[1] * Math.cos(th) + (t1[1] * c + t2[1] * s_) * Math.sin(th),
          A[2] * Math.cos(th) + (t1[2] * c + t2[2] * s_) * Math.sin(th),
        ];
        let p = [dir[0] * R * 1.002, dir[1] * R * 1.002, dir[2] * R * 1.002];
        const B0 = fieldCartesian(m, p, st);
        let sign = B0[0] * dir[0] + B0[1] * dir[1] + B0[2] * dir[2] >= 0 ? 1 : -1;
        const pts = [p[0], p[1], p[2]],
          bs = [Math.hypot(B0[0], B0[1], B0[2])];
        for (let i = 0; i < 700; i++) {
          const r = Math.hypot(p[0], p[1], p[2]),
            h = Math.max(0.02 * r, 0.01 * R);
          const b1 = fieldCartesian(m, p, st),
            l1 = Math.hypot(b1[0], b1[1], b1[2]) || 1;
          const q = [
            p[0] + (sign * h * 0.5 * b1[0]) / l1,
            p[1] + (sign * h * 0.5 * b1[1]) / l1,
            p[2] + (sign * h * 0.5 * b1[2]) / l1,
          ];
          const b2 = fieldCartesian(m, q, st),
            l2 = Math.hypot(b2[0], b2[1], b2[2]) || 1;
          p = [
            p[0] + (sign * h * b2[0]) / l2,
            p[1] + (sign * h * b2[1]) / l2,
            p[2] + (sign * h * b2[2]) / l2,
          ];
          pts.push(p[0], p[1], p[2]);
          bs.push(l2);
          const rr = Math.hypot(p[0], p[1], p[2]);
          if (rr < R * 0.999 || rr > 40 * R) break;
        }
        pts.b = bs;
        pts.sign = sign;
        out.push(pts);
      }
    }
    return out;
  }
  /** unit vector of the dipole moment at epoch tKyr in the planet frame (z = rotation axis) */
  function dipoleAxis(m, tKyr) {
    const st = epochState(m, tKyr || 0),
      az = (m.seed % 628) / 100 + st.azRad,
      sT = Math.sin(st.tiltRad),
      cT = Math.cos(st.tiltRad),
      sg = -st.polarity;
    return [sg * sT * Math.cos(az), sg * sT * Math.sin(az), sg * cT];
  }
  function facts(m) {
    return {
      regime: m.regime,
      why: m.why,
      dynamoActive: m.dynamoActive,
      equatorialSurfaceFieldT: m.dipole.equatorialSurfaceT,
      dipoleMomentAm2: m.dipole.momentAm2,
      tiltDeg: m.dipole.tiltDeg,
      offsetRadii: m.dipole.offsetR,
      rossbyNumber: m.rossby,
      dipoleFraction: m.dipoleFraction,
      magnetopauseStandoffRadii: m.magnetosphere.standoffR,
      crustAnomalyAmplitudeT: m.crust ? m.crust.amplitudeT : 0,
      coreRadiusFraction: m.interior && (m.interior.rcFrac != null ? m.interior.rcFrac : null),
      coreLiquid: m.interior && m.interior.coreLiquid,
    };
  }
  const api = {
    version: 1,
    derive,
    fieldAt,
    fieldCartesian,
    fieldLines,
    dipoleAxis,
    chronology,
    epochState,
    facts,
    MU0,
    _cal: CAL,
    hash,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PlanetMagnetism = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
