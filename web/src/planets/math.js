/* PlanetSim 3 — independent implementation. Units: metres, radians, seconds.
 * No Helios/PlanetSim 1/2 code or globals required. +Y north, longitude 0 = +X.
 */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const normalize = (a) => {
    const m = Math.hypot(...a);
    return a.map((v) => v / m);
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const scale = (a, s) => a.map((v) => v * s);
  // Continuous quintic value noise; integer lattice hash, never a hash of surface coordinates.
  function lattice(x, y, z, seed) {
    let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ seed) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return ((h >>> 0) / 4294967295) * 2 - 1;
  }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function noise(x, y, z, seed) {
    const ix = Math.floor(x),
      iy = Math.floor(y),
      iz = Math.floor(z);
    const u = fade(x - ix),
      v = fade(y - iy),
      w = fade(z - iz);
    const layer = (dz) =>
      mix(
        mix(lattice(ix, iy, iz + dz, seed), lattice(ix + 1, iy, iz + dz, seed), u),
        mix(lattice(ix, iy + 1, iz + dz, seed), lattice(ix + 1, iy + 1, iz + dz, seed), u),
        v,
      );
    return mix(layer(0), layer(1), w);
  }
  function random(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Cube faces share exactly the same continuous directional terrain provider.
  function cubeDirection(face, u, v) {
    const f = [
      [1, v, -u],
      [-1, v, u],
      [u, 1, -v],
      [u, -1, v],
      [u, v, 1],
      [-u, v, -1],
    ][face];
    if (!f) throw new RangeError('Ungültige Würfelseite');
    return normalize(f);
  }
  function tileBounds(t) {
    const s = 2 / 2 ** t.level;
    return { u: -1 + t.x * s, v: -1 + t.y * s, size: s };
  }
  function faceUv(d, face) {
    const [x, y, z] = d;
    if (face === undefined) {
      const ax = Math.abs(x),
        ay = Math.abs(y),
        az = Math.abs(z);
      face = ax >= ay && ax >= az ? (x >= 0 ? 0 : 1) : ay >= az ? (y >= 0 ? 2 : 3) : z >= 0 ? 4 : 5;
    }
    const a = face < 2 ? Math.abs(x) : face < 4 ? Math.abs(y) : Math.abs(z);
    const uv = [
      [-z, y],
      [z, y],
      [x, -z],
      [x, z],
      [x, y],
      [-x, y],
    ][face];
    return { face, u: uv[0] / a, v: uv[1] / a };
  }
  const tileKey = (t) => `${t.face}/${t.level}/${t.x}/${t.y}`;
  function children(t) {
    return [0, 1, 2, 3].map((i) => ({
      face: t.face,
      level: t.level + 1,
      x: t.x * 2 + (i % 2),
      y: t.y * 2 + Math.floor(i / 2),
    }));
  }
  function geographic(lat, lon) {
    const c = Math.cos(lat);
    return [c * Math.cos(lon), Math.sin(lat), c * Math.sin(lon)];
  }
  function tangent(d) {
    const lon = Math.atan2(d[2], d[0]);
    const east = [-Math.sin(lon), 0, Math.cos(lon)];
    const north = [-d[1] * Math.cos(lon), Math.hypot(d[0], d[2]), -d[1] * Math.sin(lon)];
    return { east, north, up: d };
  }
  function anchor(planet, lat, lon, offsetM = 0) {
    const dir = geographic(lat, lon);
    return {
      bodyFixedM: scale(dir, planet.profile.radiusM + planet.height(dir) + offsetM),
      latitudeRad: lat,
      longitudeRad: lon,
      offsetM,
    };
  }

  // Worker source marker (exact text required): root.PlanetSim3Math=
  root.PlanetSim3Math = {
    clamp,
    mix,
    smooth,
    normalize,
    dot,
    add,
    scale,
    noise,
    random,
    cubeDirection,
    faceUv,
    tileBounds,
    tileKey,
    children,
    geographic,
    tangent,
    anchor,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
