// Executed in the weather worker before a snapshot crosses the thread boundary.
// Linear condensate can be interpolated in space and between weather snapshots.
// A cap row represents each geographic pole, shared by all longitudes.
function packCloudSnapshot(s) {
  const { w, h, k, vol, wind, mid, phys2, diagnostics } = s;
  const plane = w * (h + 2) * 4;
  const mass = new Uint16Array(plane * k),
    flow = new Uint8Array(plane * k);
  const column = new Float32Array(plane);
  const half = (x) => {
    if (x <= 0) return 0;
    if (x < 2 ** -14) return Math.round(x * 2 ** 24);
    const e = Math.floor(Math.log2(x));
    return (e + 15) * 1024 + Math.round((x / 2 ** e - 1) * 1024);
  };
  let minGround = Infinity,
    maxGround = -Infinity,
    firstWet = k,
    lastWet = -1;
  for (let i = 0; i < w * h; i++) {
    const p = i * 4,
      q = w * 4 + p;
    column[q] = diagnostics[p];
    column[q + 1] = mid[p + 3];
    column[q + 2] = phys2[p + 1];
    column[q + 3] = phys2[p + 3];
    minGround = Math.min(minGround, column[q]);
    maxGround = Math.max(maxGround, column[q]);
  }
  const level = (z) => s.model.ztopKm * Math.max(0, Math.min(1, z / k)) ** s.model.gam;
  const dz = Array.from({ length: k }, (_, z) => level(z + 1) - level(z));
  const stride = w * h * 4;
  // Reconstruct unresolved vertical variation within each contiguous wet
  // interval. Exchange equal column integrals across a shared cell face.
  // A dry level is an impermeable boundary for this reconstruction.
  const values = new Float64Array(k * 4),
    delta = new Float64Array(k * 4);
  const wet = new Uint8Array(k);
  for (let col = 0; col < w * h; col++) {
    for (let z = 0; z < k; z++) {
      const i = z * stride + col * 4,
        q = z * 4;
      wet[z] = vol[i] || vol[i + 1] ? 1 : 0;
      if (wet[z]) {
        firstWet = Math.min(firstWet, z);
        lastWet = Math.max(lastWet, z);
      }
      values[q] = (vol[i] / 255) ** 2;
      values[q + 1] = (vol[i + 1] / 255) ** 2;
      values[q + 2] = vol[i + 2] / 255;
      values[q + 3] = vol[i + 3] / 255;
    }
    for (let pass = 0; pass < 3; pass++) {
      delta.fill(0);
      for (let z = 1; z < k; z++) {
        if (!wet[z] || !wet[z - 1]) continue;
        const q = z * 4,
          exchange = 0.24 * Math.min(dz[z - 1], dz[z]);
        for (let ch = 0; ch < 4; ch++) {
          const flux = exchange * (values[q + ch] - values[q - 4 + ch]);
          delta[q - 4 + ch] += flux / dz[z - 1];
          delta[q + ch] -= flux / dz[z];
        }
      }
      for (let i = 0; i < values.length; i++) values[i] += delta[i];
    }
    for (let z = 0; z < k; z++) {
      const j = z * plane + w * 4 + col * 4;
      for (let ch = 0; ch < 4; ch++) mass[j + ch] = half(values[z * 4 + ch]);
    }
  }
  for (let z = 0; z < k; z++) {
    const start = z * stride,
      end = start + stride,
      row = z * plane + w * 4;
    flow.set(wind.subarray(start, end), row);
    for (const north of [false, true]) {
      const src = start + (north ? h - 1 : 0) * w * 4,
        dst = z * plane + (north ? h + 1 : 0) * w * 4;
      const m = [0, 0, 0, 0],
        f = [128, 128, 0, 0],
        c = [0, 0, 0, 0];
      for (let x = 0; x < w; x++) {
        const i = src + x * 4;
        const q = row + i - start;
        for (let ch = 0; ch < 4; ch++) {
          const bits = mass[q + ch],
            exp = bits >> 10,
            mant = bits & 1023;
          m[ch] += exp ? (1 + mant / 1024) * 2 ** (exp - 15) : mant * 2 ** -24;
        }

        f[2] += wind[i + 2];
        f[3] += wind[i + 3];
        if (z === 0) for (let ch = 0; ch < 4; ch++) c[ch] += column[i + w * 4 + ch];
      }
      const cap = m.map((v) => half(v / w));
      f[2] = Math.round(f[2] / w);
      f[3] = Math.round(f[3] / w);
      const poleColumn = c.map((v) => v / w);
      for (let x = 0; x < w; x++) {
        const j = dst + x * 4;
        mass.set(cap, j);
        flow.set(f, j);
        if (z === 0) column.set(poleColumn, j);
      }
    }
  }
  // Terrain following (1.50 km), bank lift (.80 km), local crown (1.45 km).
  const margin = 3.75;
  const shell =
    lastWet < 0
      ? [0, 0]
      : [
          Math.max(0, minGround + level(firstWet - 0.5) - margin),
          Math.max(0.01, maxGround + level(lastWet + 1.5) + margin),
        ];
  return { mass, flow, column, shell };
}

function uploadCloudFrame(T, s, previous) {
  const width = s.w,
    height = s.h + 2,
    depth = s.k;
  function upload(old, data, type, volume) {
    if (
      old &&
      old.image.width === width &&
      old.image.height === height &&
      (!volume || old.image.depth === depth)
    ) {
      old.image.data = data;
      old.needsUpdate = true;
      return old;
    }
    if (old) old.dispose();
    const t = volume
      ? new T.Data3DTexture(data, width, height, depth)
      : new T.DataTexture(data, width, height);
    t.type = type;
    t.format = T.RGBAFormat;
    t.minFilter = t.magFilter = T.LinearFilter;
    t.wrapS = T.RepeatWrapping;
    t.wrapT = t.wrapR = T.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  }
  return {
    mass: upload(previous?.mass, s.cloud.mass, T.HalfFloatType, true),
    flow: upload(previous?.flow, s.cloud.flow, T.UnsignedByteType, true),
    column: upload(previous?.column, s.cloud.column, T.FloatType, false),
    shell: s.cloud.shell,
  };
}

// Two overlapping generations of advected material. A parcel keeps its seed
// across the boundary, when its successor starts with exactly zero weight.
function setCloudClock(out, time, span) {
  const epoch = Math.floor(time / span),
    age = time - epoch * span;
  out.set(((epoch % 4096) + 4096) % 4096, age / span, age * 0.001, span * 0.001);
}
