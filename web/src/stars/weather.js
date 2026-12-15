// Reduced stellar atmosphere, not an MHD or EBTEL solver.
// Units: seconds, stellar radii, MK; energy and mass are normalized reservoirs.
function stellarVolumeTools() {
  const voxelCount = 128 ** 3;
  let volumeScratch = null;
  const hash = (x) => {
    const y = Math.sin(x * 12.9898 + 78.233) * 43758.5453;
    return y - Math.floor(y);
  };
  const norm = (v) => {
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  };
  // Trace local potential field from buried bipolar sources plus an offset
  // satellite bipole. Different seed, flux and footpoints change topology.
  function trace(seed, strand, resolution = 17) {
    const spread = 0.4 + 0.65 * hash(seed + 2),
      skew = (hash(seed + 4) - 0.5) * 0.8;
    const sources = [
      [spread, 0, -0.18, 1],
      [-spread, skew, -0.18, -1],
      [0.2, 0.7, -0.25, 0.15 + 0.5 * hash(seed + 5)],
      [-0.45, -0.6, -0.25, -(0.15 + 0.5 * hash(seed + 5))],
    ];
    function field(p) {
      let f = [0, 0, 0];
      for (const s of sources) {
        const d = p.map((v, k) => v - s[k]),
          r = Math.max(0.015, Math.hypot(...d));
        for (let k = 0; k < 3; k++) f[k] += (s[3] * d[k]) / (r * r * r);
      }
      return norm(f);
    }
    let p = [
        spread - 0.055 - (strand % 4) * 0.055,
        (((strand / 4) | 0) - 1) * 0.075 + (hash(seed + strand * 31) - 0.5) * 0.025,
        0.002,
      ],
      path = [p.slice()];
    for (let k = 0; k < 480; k++) {
      const f = field(p),
        mid = p.map((v, j) => v + f[j] * 0.015),
        g = field(mid);
      const next = p.map((v, j) => v + g[j] * 0.03);
      if (next[2] <= 0) {
        const a = p[2] / (p[2] - next[2]);
        path.push(p.map((v, j) => v + (next[j] - v) * a));
        break;
      }
      if (Math.hypot(...next) > 5) return null;
      path.push(next);
      p = next;
    }
    if (path.length < 5 || path.at(-1)[2] > 0.001) return null;
    const lengths = [0];
    for (let i = 1; i < path.length; i++)
      lengths.push(lengths[i - 1] + Math.hypot(...path[i].map((v, j) => v - path[i - 1][j])));
    return Array.from({ length: resolution }, (_, i) => {
      const target = (lengths.at(-1) * i) / (resolution - 1);
      let k = 1;
      while (k < lengths.length - 1 && lengths[k] < target) k++;
      const f = (target - lengths[k - 1]) / (lengths[k] - lengths[k - 1] || 1);
      return path[k].map((v, j) => path[k - 1][j] + (v - path[k - 1][j]) * f);
    });
  }
  // A field-aligned 3-D density atlas, not a set of emissive line primitives.
  // Each region contains many overlapping irregular flux threads. The atlas
  // is rebuilt only when a magnetic region is admitted, never each frame.
  function buildVolume(s) {
    const curves = [];
    const prominence = s.footHeating > 0.55;
    const lean = (hash(s.seed + 371) - 0.5) * 0.63;
    for (let t = 0; t < 96; t++) {
      const group = Math.floor(t / 3),
        family = hash(s.seed + group * 151);
      const secondary = prominence && group % 5 === 0;
      const source = prominence
        ? (secondary ? 4.4 + family * 2.7 : 8.0 + family * 1.65) + (t % 3) * 0.018
        : t / 8;
      const p = trace(s.seed, source, 129);
      if (p) {
        if (prominence)
          for (let k = 0; k < p.length; k++) {
            const arch = Math.sin((Math.PI * k) / (p.length - 1));
            const u = k / (p.length - 1),
              phase = hash(s.seed + group * 53) * Math.PI * 2;
            const envelope = Math.pow(Math.max(0, arch), 0.7);
            p[k][1] += envelope * ((family - 0.5) * 0.48 + 0.045 * Math.sin(u * 19 + phase));
            p[k][2] += envelope * (0.035 * Math.cos(u * 23 + phase) + 0.06 * Math.sin(u * 7 + phase));
            p[k][0] += envelope * (lean + 0.05 * Math.sin(u * 15 + phase));
            const tilt = lean * Math.sin(u * Math.PI * 2);
            p[k][2] *= (1 + tilt - 0.1 * Math.pow(arch, 4) * s.footHeating) * (secondary ? 0.72 : 1);
          }
        curves.push({ p, t });
      }
    }
    const lo = [Infinity, Infinity, 0],
      hi = [-Infinity, -Infinity, 0];
    for (const { p } of curves)
      for (const v of p)
        for (let j = 0; j < 3; j++) {
          lo[j] = Math.min(lo[j], v[j]);
          hi[j] = Math.max(hi[j], v[j]);
        }
    if (!curves.length) return null;
    // Align the two bundle roots to the worker's magnetic poles. Retain the
    // footprint and the differences between neighbouring field lines.
    if (s.anchored) {
      const roots = [0, 1].map((end) =>
        [0, 1].map((j) => curves.reduce((sum, { p }) => sum + (end ? p.at(-1) : p[0])[j], 0) / curves.length),
      );
      const dx = roots[0][0] - roots[1][0],
        dy = roots[0][1] - roots[1][1];
      const length2 = dx * dx + dy * dy;
      if (length2 > 1e-8) {
        lo.fill(Infinity);
        hi.fill(-Infinity);
        lo[2] = hi[2] = 0;
        for (const { p } of curves)
          for (const point of p) {
            const x = point[0] - (roots[0][0] + roots[1][0]) * 0.5,
              y = point[1] - (roots[0][1] + roots[1][1]) * 0.5;
            point[0] = (x * dx + y * dy) / length2;
            point[1] = (y * dx - x * dy) / length2;
            point[2] /= Math.sqrt(length2);
            for (let j = 0; j < 3; j++) {
              lo[j] = Math.min(lo[j], point[j]);
              hi[j] = Math.max(hi[j], point[j]);
            }
          }
      }
    }
    for (let j = 0; j < 3; j++) {
      lo[j] -= 0.09;
      hi[j] += 0.09;
    }
    const span = hi.map((v, j) => v - lo[j]);
    if (!volumeScratch) volumeScratch = Array.from({ length: 3 }, () => new Float32Array(voxelCount));
    const [sum, along, lane] = volumeScratch;
    for (const field of volumeScratch) field.fill(0);
    for (const { p, t } of curves)
      for (let k = 0; k < p.length; k++) {
        const u = k / (p.length - 1),
          arch = Math.sin(Math.PI * u),
          v = p[k].slice();
        // Small field-aligned wrinkles and a thick, uneven plasma envelope.
        v[1] += arch * 0.028 * Math.sin(u * 27 + t * 0.39);
        v[2] += arch * 0.016 * Math.sin(u * 41 + t * 0.71);
        const c = v.map((x, j) => ((x - lo[j]) / span[j]) * 127);
        const strength = 0.4 + 0.6 * hash(s.seed + t * 13),
          radius = 0.7 + 0.5 * hash(s.seed + t * 7);
        for (let dz = -3; dz <= 3; dz++)
          for (let dy = -3; dy <= 3; dy++)
            for (let dx = -3; dx <= 3; dx++) {
              const x = Math.round(c[0]) + dx,
                y = Math.round(c[1]) + dy,
                z = Math.round(c[2]) + dz;
              if (x < 0 || y < 0 || z < 0 || x > 127 || y > 127 || z > 127) continue;
              const d = ((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) / (radius * radius);
              if (d > 5) continue;
              const w = Math.exp(-d * 1.6) * strength,
                q = (z * 128 + y) * 128 + x;
              sum[q] += w;
              along[q] += w * u;
              lane[q] += w * (t / 96);
            }
      }
    const data = new Uint8Array(voxelCount * 4);
    for (let q = 0; q < sum.length; q++) {
      const d = sum[q],
        o = q * 4;
      data[o] = Math.round(255 * (1 - Math.exp(-d * 0.7)));
      data[o + 1] = d ? Math.round((255 * along[q]) / d) : 0;
      data[o + 2] = d ? Math.round((255 * lane[q]) / d) : 0;
      data[o + 3] = 255;
    }
    return { bounds: { lo, span }, data };
  }
  return { hash, norm, trace, buildVolume };
}

function createStellarWeather(
  profile,
  { rendering = true, asyncVolumes = rendering && typeof Worker === 'function' } = {},
) {
  const DAY = 86400,
    clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const { hash, norm, trace, buildVolume } = stellarVolumeTools();
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const slots = new Array(8).fill(null),
    retired = new Set();
  const regionsById = new Map();
  const points = new Float32Array(rendering ? 204 * 8 * 4 : 0),
    plasma = new Float32Array(rendering ? 204 * 8 * 4 : 0);
  const heat = new Float32Array(rendering ? 64 * 32 * 4 : 0),
    volume = new Uint8Array(rendering && !asyncVolumes ? 128 ** 3 * 8 * 4 : 0);
  const bounds = new Array(8).fill(null);
  const cachedVoxels = new Array(8).fill(null),
    unrenderable = new Set();
  const slotVersions = new Uint32Array(slots.length);
  const voxelCount = 128 ** 3;
  let volumeVersion = 0,
    pendingVolume = null,
    volumeWorker = null;
  function commitVolume(slot, region, result) {
    if (regionsById.get(region.id) !== region) return;
    if (!result) {
      unrenderable.add(region.id);
      return;
    }
    if (asyncVolumes) cachedVoxels[slot] = result.data;
    else volume.set(result.data, slot * voxelCount * 4);
    slots[slot] = region;
    bounds[slot] = result.bounds;
    slotVersions[slot] = ++volumeVersion;
  }
  function scheduleVolume(slot, region) {
    const input = { seed: region.seed, footHeating: region.footHeating, anchored: !!region.r.footpoints };
    if (asyncVolumes && volumeWorker === null) {
      try {
        const source = `const {buildVolume}=(${stellarVolumeTools.toString()})();self.onmessage=({data})=>{
          const result=buildVolume(data);self.postMessage(result,result?[result.data.buffer]:[]);
        };`;
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        try {
          volumeWorker = new Worker(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        volumeWorker.onmessage = ({ data }) => {
          const job = pendingVolume;
          pendingVolume = null;
          if (job) commitVolume(job.slot, job.region, data);
        };
        volumeWorker.onerror = () => {
          volumeWorker.terminate();
          volumeWorker = false;
          pendingVolume = null;
        };
      } catch {
        volumeWorker = false;
      }
    }
    if (volumeWorker) {
      pendingVolume = { slot, region };
      volumeWorker.postMessage(input);
    } else commitVolume(slot, region, buildVolume(input));
  }
  function dispose() {
    if (volumeWorker) volumeWorker.terminate();
    volumeWorker = false;
    pendingVolume = null;
  }
  let clock = 0,
    surfaceTime = 0;
  // Coupled low-order convection cells (Lorenz thermal/buoyancy closure).
  // This supplies evolving coarse temperature and upflow, not resolved granules.
  const cells = Array.from({ length: rendering ? 64 * 32 : 0 }, (_, i) => [
    1 + hash(i + profile.seed) * 8,
    2 + hash(i * 3 + profile.seed) * 8,
    18 + hash(i * 7 + profile.seed) * 8,
  ]);
  const activity = clamp(Math.sqrt((profile.activity.xrayToBol || 6e-7) / 6e-7), 0.2, 5);
  const shearRate = (0.15 + Math.abs(profile.rotation.differential) * 3) * (25 / profile.rotation.periodD);
  const gravityScale = Math.sqrt(
    Math.max(0.1, (profile.massSun || 1) * Math.pow(6.957e8 / profile.radiusM, 2)),
  );
  const bins = Array.from({ length: 17 }, (_, k) => {
    const u = k / 16,
      feet = Math.exp(-Math.min(u, 1 - u) * 13);
    return { feet, sign: u < 0.5 ? 1 : -1, condensation: 2 * Math.exp(-(((u - 0.5) / 0.2) ** 2)) };
  });
  function surfaceStep(dt) {
    const h = (dt / Math.max(1800, profile.photosphere.granuleLifetimeS * 24)) * 0.25;
    const sub = Math.max(1, Math.ceil(h / 0.008)),
      ds = h / sub;
    for (let k = 0; k < sub; k++)
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i],
          x = c[0],
          y = c[1],
          z = c[2];
        const row = Math.floor(i / 64) * 64,
          left = cells[row + ((i + 63) % 64)][2],
          right = cells[row + ((i + 1) % 64)][2];
        c[0] += ds * 10 * (y - x);
        c[1] += ds * (x * (28 - z) - y);
        c[2] += ds * (x * y - (8 / 3) * z + 0.12 * (left + right - 2 * z));
      }
    for (let j = 0; j < 32; j++)
      for (let i = 0; i < 64; i++) {
        const q = j * 64 + i,
          c = cells[q],
          left = cells[j * 64 + ((i + 63) % 64)],
          right = cells[j * 64 + ((i + 1) % 64)];
        heat[q * 4] = clamp(0.5 + (c[2] - 24) / 50, 0, 1);
        heat[q * 4 + 1] = clamp(0.5 + c[0] / 40, 0, 1);
        heat[q * 4 + 2] = clamp(0.5 + (left[2] + right[2] - 48) / 100, 0, 1);
        heat[q * 4 + 3] = 1;
      }
    // One common value at each pole avoids a longitude-dependent pole seam.
    for (const row of [0, 31])
      for (let ch = 0; ch < 3; ch++) {
        let avg = 0;
        for (let i = 0; i < 64; i++) avg += heat[(row * 64 + i) * 4 + ch] / 64;
        for (let i = 0; i < 64; i++) heat[(row * 64 + i) * 4 + ch] = avg;
      }
  }
  function make(r, birthS) {
    const seed = (r.seed || 0) * 197 + profile.seed * 0.001,
      flux = Math.max(1e20, r.flux || 1e21);
    const paths = Array.from({ length: 12 }, (_, i) => trace(seed, i)).filter(Boolean);
    if (!paths.length) return null;
    const [a, b] = r.footpoints || [];
    const halfAngle =
      a && b
        ? 0.5 *
          Math.acos(
            clamp(
              a.reduce((sum, v, j) => sum + v * b[j], 0),
              -1,
              1,
            ),
          )
        : 0;
    const size =
      halfAngle > 0
        ? 2 * Math.tan(halfAngle)
        : clamp(0.035 * Math.sqrt(flux / 1e21) * Math.pow(6.957e8 / profile.radiusM, 0.35), 0.018, 0.32);
    const channels = Array.from({ length: 12 }, (_, i) => ({
      phase: hash(seed + i * 43),
      weight: 0.2 + 1.4 * hash(seed + i * 71),
    }));
    return {
      id: r.id ?? r.seed,
      r,
      seed,
      paths,
      size,
      birthS,
      integratedS: birthS,
      age: 0,
      fieldIndex: Number.isFinite(r.fieldSampleS) ? 0 : r.n,
      fieldQueue: [],
      channels,
      travelS: Math.max(600, (Math.sqrt(size / 0.06) * 3600) / gravityScale),
      life: clamp((1.2 + 2.0 * Math.log10(1 + flux / 1e21)) * (0.7 + hash(seed + 9)), 1, 8) * DAY,
      density: new Float32Array(204),
      thermal: new Float32Array(204).fill(0.02),
      nextDensity: new Float32Array(204),
      nextThermal: new Float32Array(204),
      energy: 0,
      temp: 0.02,
      mass: 0.015,
      height: 0.015,
      shear: 0,
      eruptAge: -1,
      released: 0,
      // A cool sheared prominence and a hot arcade differ in heating location,
      // drainage and strand packing, rather than a random display colour.
      footHeating: hash(seed + 13),
      heatRate: 0.16 + 0.42 * hash(seed + 16),
      retiring: false,
    };
  }
  function evolve(s, dt) {
    const a = s.age,
      flux = Math.max(1e20, s.r.flux || 1e21),
      tBuild = Math.max(1800, s.r.buildDuration || DAY);
    const driving = clamp(a / tBuild, 0, 1) * clamp((s.life - a) / (s.life * 0.25), 0, 1);
    s.energy += ((driving * activity * s.heatRate - s.energy * 0.35) * dt) / DAY;
    s.shear += ((driving * shearRate - s.shear * 0.28) * dt) / DAY;
    // A sufficient free-energy reservoir AND loss of magnetic confinement are
    // required. Most regions cool and drain without an ejection.
    const manual = Number.isFinite(s.r.manualReleaseS) && s.integratedS >= s.r.manualReleaseS;
    if (
      s.eruptAge < 0 &&
      (manual || (s.fieldIndex > 1.5 && s.energy > 1.1 + hash(s.seed + 8) && s.shear > 0.6))
    ) {
      s.eruptAge = 0;
      s.released = s.energy;
      const share = clamp(0.28 + Math.sqrt(s.energy) * 0.24, 0.28, 0.78);
      const baseSpeed = s.r.v || 450000 / profile.radiusM;
      s.release = {
        timeS: s.integratedS,
        cause: manual ? 'manual' : 'field',
        mass: s.mass * share,
        height: s.size * s.height * 0.7,
        width: s.size * 0.28,
        speedRps: baseSpeed * clamp(0.4 + 0.32 * Math.sqrt(s.energy), 0.4, 1.25),
        aspect: 1.45 + 0.9 * clamp(s.shear / 2, 0, 1) + 0.45 * (1 - s.footHeating),
        skew: (hash(s.seed + 32) - 0.5) * clamp(s.shear, 0.25, 1.4),
      };
      s.energy *= 1 - share;
    }
    if (s.eruptAge >= 0) s.eruptAge += dt;
    const flare = s.eruptAge < 0 ? 0 : s.released * Math.exp(-s.eruptAge / 1800);
    const heating = driving * (0.3 + s.energy) * (1 - 0.75 * s.footHeating) + flare * 4;
    // Relaxation closure for conduction/radiative cooling and evaporation.
    // Coefficients are calibrated visual scales, not a scientific plasma law.
    const coolTime = clamp(1800 * Math.sqrt(flux / 1e21), 900, 14400);
    const targetT = 0.015 + (2.8 * heating) / (1 + 0.6 * s.mass);
    s.temp += (targetT - s.temp) * (1 - Math.exp(-dt / coolTime));
    const targetMass =
      driving *
      (0.15 + 0.75 * s.footHeating + 0.3 * heating) *
      (s.eruptAge < 0 ? 1 : 0.38 + 0.62 * Math.exp(-s.eruptAge / 2400));
    s.mass += (targetMass - s.mass) * (1 - Math.exp(-dt / (s.temp < 0.2 ? 1800 : 5400)));
    if (s.release && s.eruptAge <= 600) s.mass = Math.max(0, s.mass - (s.release.mass * dt) / 600);
    const targetHeight = 0.015 + driving * (0.3 + 0.45 * Math.sqrt(Math.max(0, s.energy)) + 0.2 * s.shear);
    s.height += (targetHeight - s.height) * (1 - Math.exp(-dt / (1800 + tBuild * 0.15)));
    // Field-aligned transport closure. Hot evaporation rises from both feet;
    // cool condensations drain under gravity. Semi-Lagrangian advection is
    // stable at the fixed 60 s step even for short loops and compact stars.
    const old = s.density,
      oldT = s.thermal,
      next = s.nextDensity,
      nextT = s.nextThermal;
    const injection = 1 - Math.exp(-dt / 600),
      transport = 1 - Math.exp(-dt / 5400);
    for (let strand = 0; strand < 12; strand++) {
      const { phase: ph, weight } = s.channels[strand],
        offset = strand * 17;
      const pulse = 0.45 + 0.55 * Math.sin(s.age / (1600 + ph * 2800) + ph * 6.283) ** 2;
      const target = s.mass * weight;
      for (let k = 0; k < 17; k++) {
        const q = offset + k,
          { feet: heatingAtFeet, sign, condensation } = bins[k];
        const cold = clamp((0.65 - oldT[q]) / 0.5, 0, 1);
        const velocity = (sign * (1 - 2 * cold) * 16) / s.travelS;
        const back = clamp(k - velocity * dt, 0, 16),
          lo = Math.floor(back),
          hi = Math.min(16, lo + 1),
          f = back - lo;
        const adv = old[offset + lo] * (1 - f) + old[offset + hi] * f;
        const advT = oldT[offset + lo] * (1 - f) + oldT[offset + hi] * f;
        const source = target * (0.12 + heatingAtFeet * 2.4) * pulse;
        next[q] = Math.max(
          0,
          adv + (source * (1 + cold * condensation) - adv) * (heatingAtFeet > 0.4 ? injection : transport),
        );
        const localTarget = s.temp * (0.4 + 0.6 * (1 - s.footHeating * heatingAtFeet));
        nextT[q] = Math.max(
          0.015,
          advT + (localTarget - advT) * (1 - Math.exp(-dt / (900 + 3600 * next[q]))),
        );
      }
    }
    s.density = next;
    s.thermal = nextT;
    s.nextDensity = old;
    s.nextThermal = oldT;
    s.age += dt;
  }
  function ingest(regions, time) {
    for (const r of regions) {
      const id = r.id ?? r.seed;
      if (retired.has(id)) continue;
      let s = regionsById.get(id);
      if (!s) {
        const birthS = Number.isFinite(r.birthS) ? r.birthS : time - Math.max(0, r.buildAge || 0);
        s = make(r, birthS);
        if (!s) {
          retired.add(id);
          continue;
        }
        // The worker's initial field is the estimate available for the
        // prehistory of already emerging regions. Reconstruct their phases
        // before zero rather than suddenly enabling loss of confinement.
        if (birthS < 0 && r.fieldSampleS === 0) s.fieldIndex = r.n;
        regionsById.set(id, s);
      }
      if (r !== s.r && r.geometrySampleS < s.r.geometrySampleS) continue;
      s.r = r;
      if (Number.isFinite(r.fieldSampleS) && r.fieldSampleS > (s.lastFieldS ?? -Infinity)) {
        s.fieldQueue.push({ time: r.fieldSampleS, index: r.n });
        s.lastFieldS = r.fieldSampleS;
      } else if (!Number.isFinite(r.geometrySampleS)) s.fieldIndex = r.n;
    }
  }
  function regionFrame(s, time) {
    const r = s.r;
    if (!r.footpoints) return { center: r.c, axis: norm(r.ax), footpoints: null };
    const delta = (r.driftRadS || 0) * (time - r.geometrySampleS),
      cos = Math.cos(delta),
      sin = Math.sin(delta);
    const footpoints = r.footpoints.map(([x, y, z]) => [cos * x - sin * z, y, sin * x + cos * z]);
    const [a, b] = footpoints;
    return { center: norm(a.map((v, j) => v + b[j])), axis: norm(a.map((v, j) => v - b[j])), footpoints };
  }
  function ejectaAt(s, time) {
    if (!s.release) return null;
    const age = Math.max(0, time - s.release.timeS),
      e = s.release;
    if (age >= 6 * 3600) return null;
    // Smooth acceleration and lateral expansion. Optical density decreases
    // with area and depth, while the remaining arcade stays on the star.
    const accelerated = age - 480 * -Math.expm1(-age / 480);
    const travel = e.speedRps * accelerated;
    const width = e.width + travel * 0.23;
    const height = e.height + travel;
    const transfer = clamp(age / 600, 0, 1);
    const density = e.mass * transfer * Math.pow(e.width / width, 2.2) * Math.exp(-age / 7200);
    const root = regionFrame(s, e.timeS);
    const angle =
      ((-age * 2 * Math.PI) / (profile.rotation.periodD * DAY)) * (1 - 0.3 * profile.rotation.differential);
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    const rotate = ([x, y, z]) => [cos * x - sin * z, y, sin * x + cos * z];
    const aspect = 1 + (e.aspect - 1) * Math.exp(-age / 9000);
    return {
      releaseS: e.timeS,
      cause: e.cause,
      ageS: age,
      heightR: height,
      widthR: width,
      density,
      aspect,
      skew: e.skew,
      direction: rotate(root.center),
      axis: rotate(root.axis),
      heightM: height * profile.radiusM,
      widthM: width * profile.radiusM,
    };
  }
  function volumePriority(s, time, view) {
    if (!view) return (s.r.flux || 0) / (1 + s.age / DAY);
    const direction = regionFrame(s, time).center;
    const extent = s.size * clamp(s.height * 0.6, 0.08, 1.4);
    const relative = direction.map((v, j) => v * (1 + extent * 0.55) - view.origin[j]);
    const distance = Math.hypot(...relative);
    const alignment =
      relative.reduce((sum, v, j) => sum + v * view.forward[j], 0) / Math.max(0.001, distance);
    const outside = Math.max(
      0,
      Math.acos(clamp(alignment, -1, 1)) - view.halfFov - Math.atan2(s.size, distance),
    );
    const screenWeight = Math.exp(-8 * outside);
    return (screenWeight * s.size * s.size * (0.04 + s.mass)) / Math.max(0.007, distance * distance);
  }
  function advance(time, regions, stepBudget = Infinity, view = null) {
    if (time < clock) throw Error('stellar clock must be reset with its profile');
    ingest(regions, time);
    clock = time;
    const surfaceSteps = Math.min(stepBudget, Math.floor((time - surfaceTime) / 60));
    if (rendering) for (let k = 0; k < surfaceSteps; k++) surfaceStep(60);
    surfaceTime += surfaceSteps * 60;
    for (const s of regionsById.values()) {
      const steps = Math.min(stepBudget, Math.floor((time - s.integratedS) / 60));
      for (let k = 0; k < steps; k++) {
        while (s.fieldQueue[0]?.time <= s.integratedS) s.fieldIndex = s.fieldQueue.shift().index;
        s.previous = {
          height: s.height,
          temp: s.temp,
          mass: s.mass,
          shear: s.shear,
          age: s.age,
          eruptAge: s.eruptAge,
          density: s.density,
          thermal: s.thermal,
        };
        evolve(s, 60);
        s.integratedS = s.birthS + s.age;
        if (s.mass < 0.001 && s.age > s.life && (!s.release || s.eruptAge >= 6 * 3600)) {
          regionsById.delete(s.id);
          retired.add(s.id);
          const slot = slots.indexOf(s);
          if (slot >= 0) slots[slot] = null;
          break;
        }
      }
    }
    if (!rendering) return [];
    // Render slots cache only the visible geometry. Every region advances
    // while waiting for a slot, on the same ticks counted from its birth.
    const candidates = pendingVolume
      ? []
      : [...regionsById.values()].filter(
          (s) =>
            s.birthS <= time && time - s.integratedS < 60 && !slots.includes(s) && !unrenderable.has(s.id),
        );
    const priority = (s) => volumePriority(s, time, view);
    candidates.sort((a, b) => priority(b) - priority(a));
    for (const s of candidates.slice(0, Number.isFinite(stepBudget) ? 1 : 8)) {
      let slot = slots.indexOf(null);
      if (slot < 0 && view) {
        let weakest = 0;
        for (let i = 1; i < slots.length; i++) if (priority(slots[i]) < priority(slots[weakest])) weakest = i;
        // Retain existing volumes while their on-screen weight is comparable.
        if (priority(s) > priority(slots[weakest]) * 2.0) slot = weakest;
      }
      if (slot < 0) break;
      scheduleVolume(slot, s);
    }
    points.fill(0);
    plasma.fill(0);
    const states = [];
    for (let i = 0; i < 8; i++) {
      let s = slots[i];
      if (!s) {
        states.push(null);
        continue;
      }
      const sampleS = Math.min(time, s.integratedS + 60),
        accumulator = sampleS - s.integratedS;
      // Interpolate the last physical step, not a fade of an entire arch.
      // The one-minute integration latency is independent of clock speed.
      if (s.previous) {
        const f = accumulator / 60,
          p = s.previous;
        s = { ...s };
        for (const key of ['height', 'temp', 'mass', 'shear', 'age']) s[key] = p[key] + (s[key] - p[key]) * f;
        if (p.eruptAge >= 0 && s.eruptAge >= 0) s.eruptAge = p.eruptAge + (s.eruptAge - p.eruptAge) * f;
      }
      const { center: C, axis: Tx, footpoints } = regionFrame(s, sampleS),
        N = norm(cross(C, Tx));
      for (let strand = 0; strand < 12; strand++) {
        const path = s.paths[strand % s.paths.length];
        for (let k = 0; k < 17; k++) {
          const p = path[k],
            u = k / 16,
            arch = Math.sin(Math.PI * u);
          const phase = hash(s.seed + strand * 43),
            packing = 0.65 + 0.7 * hash(s.seed + strand * 17);
          // The traced field is expanded by the integrated magnetic reservoir.
          // Anchored ends remain fixed while shear, tension and the ejecting apex evolve.
          const emergence = clamp(
            s.age / (Math.max(1800, s.r.buildDuration || DAY) * (0.3 + 0.45 * phase)),
            0,
            1,
          );
          const growth = emergence * emergence * (3 - 2 * emergence);
          const height = k === 0 || k === 16 ? 0 : p[2] * s.size * s.height * packing * growth;
          const twist = s.shear * 0.22 * arch;
          const ripple =
            arch * arch * s.size * 0.018 * Math.sin(u * 19 + phase * 6.28 + s.age / (1800 + phase * 2400));
          const x = p[0] * s.size + twist * s.size * arch * (phase - 0.5);
          const y =
            p[1] * s.size * (0.8 + 1.8 * s.footHeating) +
            twist * s.size +
            Math.cos(u * 11 + phase * 6.28) * ripple;
          const d = norm(C.map((v, j) => v + Tx[j] * x + N[j] * y));
          const q = (i * 204 + strand * 17 + k) * 4;
          for (let j = 0; j < 3; j++) points[q + j] = d[j] * (1 + Math.max(0, height + ripple));
          const blend = accumulator / 60,
            old = s.previous;
          plasma[q] = old
            ? old.density[strand * 17 + k] * (1 - blend) + s.density[strand * 17 + k] * blend
            : s.density[strand * 17 + k];
          plasma[q + 1] = old
            ? old.thermal[strand * 17 + k] * (1 - blend) + s.thermal[strand * 17 + k] * blend
            : s.thermal[strand * 17 + k];
          plasma[q + 2] = growth;
          plasma[q + 3] = 1;
          // Resolved bright cores and softer surrounding emission are rendered separately.
          points[q + 3] =
            s.size *
            (0.006 + 0.008 * hash(s.seed + strand * 71)) *
            (1 + 0.2 * Math.sqrt(s.temp)) *
            (0.7 + 0.3 * Math.sin(u * 13 + phase * 6.28) ** 2);
        }
      }
      const arc = 2 * Math.atan(s.size * 0.5);
      const top = bounds[i] ? bounds[i].lo[2] + bounds[i].span[2] - 0.09 : 0;
      states.push({
        id: s.id,
        temperatureMK: s.temp,
        mass: s.mass,
        energy: s.energy,
        height: s.height,
        shear: s.shear,
        birthS: s.birthS,
        fieldSampleS: s.r.fieldSampleS ?? null,
        integratedS: s.integratedS,
        fluxWb: s.r.fluxWb ?? (s.r.flux || 0) * 1e-8,
        footpoints,
        leadPolarity: s.r.leadPolarity ?? null,
        footpointSeparationM: footpoints ? arc * profile.radiusM : null,
        confinedHeightM: top * s.size * s.height * profile.radiusM,
        ejecta: ejectaAt(s, sampleS),
        ageS: s.age,
        eruptAge: s.eruptAge,
        size: s.size,
        direction: C,
        axis: Tx,
        footHeating: s.footHeating,
        thermalChannels: 12,
        fieldThreads: 96,
      });
    }
    return states;
  }
  function regionSnapshot() {
    return [...regionsById.values()]
      .filter((s) => s.birthS <= clock)
      .map((s) => {
        const time = Math.min(clock, s.integratedS + 60),
          frame = regionFrame(s, time);
        return {
          id: s.id,
          birthS: s.birthS,
          integratedS: s.integratedS,
          energy: s.energy,
          fieldIndex: s.fieldIndex,
          shear: s.shear,
          lifeS: s.life,
          temperatureMK: s.temp,
          mass: s.mass,
          height: s.height,
          footpoints: frame.footpoints,
          direction: frame.center,
          ejecta: ejectaAt(s, time),
        };
      });
  }
  function visibleEjecta(camera) {
    const out = [];
    for (const s of regionsById.values()) {
      if (!s.release) continue;
      const model = ejectaAt(s, Math.min(clock, s.integratedS + 60));
      if (!model || model.density < 0.000025) continue;
      const [x, y, z] = model.direction,
        radial = 1 + model.heightR;
      const distance2 =
        (camera[0] - x * radial) ** 2 + (camera[1] - y * radial) ** 2 + (camera[2] - z * radial) ** 2;
      out.push({
        id: s.id,
        ...model,
        importance: (model.density * model.widthR * model.widthR) / Math.max(0.05, distance2),
      });
    }
    return out.sort((a, b) => b.importance - a.importance || a.id - b.id).slice(0, 8);
  }
  if (rendering) surfaceStep(0);
  const volumeSlice = (slot) =>
    asyncVolumes ? cachedVoxels[slot] : volume.subarray(slot * voxelCount * 4, (slot + 1) * voxelCount * 4);
  return {
    advance,
    dispose,
    regionSnapshot,
    visibleEjecta,
    points,
    plasma,
    heat,
    volume,
    bounds,
    slotVersions,
    volumeSlice,
    get volumeVersion() {
      return volumeVersion;
    },
    get volumeBuildPending() {
      return pendingVolume !== null;
    },
    get clock() {
      return clock;
    },
  };
}
