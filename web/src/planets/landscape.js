/* Helios Landscape 2: visual ecology, independent of physical terrain and LOD. */
(function (root) {
  'use strict';
  const C = root.PlanetSim3Core,
    clamp = C.clamp;
  function habitat(p, s, slope = 0) {
    const iceBody = p.material !== 'silicate',
      organic = p.sedimentMaterial === 'organic';
    const submerged = p.water && s.heightM < p.seaLevelM;
    const wind = p.pressurePa > 0 && p.shearPa > p.thresholdPa;
    const cover = 1 - Math.exp(-Math.max(0, s.coverM) / 8);
    const sediment = 1 - Math.exp(-Math.max(0, s.sedimentM) / 5);
    const fractured = clamp(s.structureWeight * 1.7 + s.craterRimWeight * 0.7, 0, 1);
    const steep = C.smooth(0.04, 0.3, slope),
      freshLava = C.smooth(1, 80, s.lavaM) * (1 - cover);
    const waterInventory = p.liquid === 'water' && p.volatileDepthM > 0;
    const frost = waterInventory ? 1 - C.smooth(248, 273.15, s.temperatureK) : 0;
    const ice = iceBody ? (organic ? 1 - sediment : 1) : frost * 0.85;
    const shoreline = p.water ? 1 - C.smooth(0, 25, Math.abs(s.heightM - p.seaLevelM)) : 0;
    const wet = waterInventory && s.temperatureK > 273.15 ? shoreline : 0;
    // Environmental rules; these are appearance weights, not a transport solver.
    let fines =
      (0.14 + 0.72 * cover + 0.12 * sediment + 0.1 * wet) * (1 - 0.94 * steep) * (1 - 0.8 * freshLava);
    let gravel = (0.12 + 0.32 * fractured + 0.24 * steep) * (1 - 0.62 * sediment) * (1 - 0.7 * freshLava);
    let rock = Math.max(0.04, 1 - fines - gravel);
    const sum = fines + gravel + rock;
    fines /= sum;
    gravel /= sum;
    rock /= sum;
    const weights = [rock * (1 - ice), fines * (1 - ice), gravel * (1 - ice), ice];
    let name =
      ice > 0.6
        ? s.structureWeight > 0.3
          ? 'Gebrochenes Eis'
          : 'Eisdecke'
        : freshLava > 0.4
          ? 'Lavafels'
          : steep > 0.5
            ? 'Felsflanken und Hangschutt'
            : organic && sediment > 0.3
              ? 'Organische Sedimentebene'
              : wind && fines > 0.55
                ? 'Äolische Ablagerungen'
                : fines > 0.6
                  ? 'Regolith und feine Ablagerungen'
                  : fractured > 0.45
                    ? 'Gebrochener Fels und Blockfelder'
                    : 'Fels und Regolith';
    if (wet > 0.6) name = 'Uferablagerungen';
    if (submerged) name = p.liquid === 'methane' ? 'Unter Methan / Ethan' : 'Unter Wasser';
    const density = submerged
      ? 0
      : clamp(0.22 + rock * 0.42 + gravel * 0.52 + fractured * 0.18 - fines * 0.12, 0.06, 0.85);
    return {
      name,
      weights,
      density,
      wind,
      submerged,
      organic,
      fractured,
      ice,
      steep,
      wet,
      temperatureK: s.temperatureK,
    };
  }
  // Repeatable irregular cell candidates. Fixed planet grid, never mesh-tile IDs.
  function candidates(seed, face, x, y, count = 48) {
    const rng = C.random(
      (seed ^ Math.imul(face + 1, 73856093) ^ Math.imul(x, 19349663) ^ Math.imul(y, 83492791)) >>> 0,
    );
    return Array.from({ length: count }, (_, i) => ({
      u: rng(),
      v: rng(),
      accept: rng(),
      scale: rng(),
      yaw: rng() * Math.PI * 2,
      shape: Math.floor(rng() * 8),
    }));
  }
  function units(seed, face, x, y) {
    const rng = C.random(
      (seed ^ Math.imul(face + 11, 2971215073) ^ Math.imul(x, 433494437) ^ Math.imul(y, 1640531527)) >>> 0,
    );
    return Array.from({ length: 2 }, () => ({
      u: 0.15 + rng() * 0.7,
      v: 0.15 + rng() * 0.7,
      radius: 0.13 + rng() * 0.2,
      aspect: 0.4 + rng() * 0.45,
      angle: rng() * Math.PI,
      exposure: rng(),
      form: Math.floor(rng() * 8),
      scale: rng(),
      lean: (rng() - 0.5) * 0.35,
    }));
  }
  function unitInfluence(u, v, features) {
    let w = 0;
    for (const f of features) {
      const x = u - f.u,
        y = v - f.v,
        c = Math.cos(f.angle),
        s = Math.sin(f.angle),
        d = Math.hypot((x * c + y * s) / f.radius, (-x * s + y * c) / (f.radius * f.aspect));
      w = Math.max(w, 1 - C.smooth(0.4, 1.6, d));
    }
    return w;
  }
  function createTextures(T) {
    const size = 256,
      textures = [];
    for (let kind = 0; kind < 4; kind++) {
      const rng = C.random(9381 + kind * 71),
        count = kind === 2 ? 110 : kind === 1 ? 18 : 35;
      const sites = Array.from({ length: count }, () => [
        rng(),
        rng(),
        0.65 + rng() * 0.35,
        0.5 + rng() * 0.5,
      ]);
      const heights = new Float32Array(size * size),
        tones = new Float32Array(size * size);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = x / size,
            v = y / size;
          let first = 9,
            second = 9,
            site = sites[0];
          for (const q of sites) {
            let dx = Math.abs(u - q[0]),
              dy = Math.abs(v - q[1]);
            dx = Math.min(dx, 1 - dx);
            dy = Math.min(dy, 1 - dy);
            const dist = Math.hypot(dx, dy);
            if (dist < first) {
              second = first;
              first = dist;
              site = q;
            } else if (dist < second) second = dist;
          }
          const edge = C.smooth(0, 0.013, second - first),
            i = y * size + x;
          if (kind === 0) {
            heights[i] = edge * (0.35 + site[2] * 0.5);
            tones[i] = 0.64 + site[2] * 0.28 - 0.19 * (1 - edge);
          } else if (kind === 1) {
            const ripple = Math.sin(u * Math.PI * 12 + 0.42 * Math.sin(v * Math.PI * 2));
            heights[i] = 0.5 + ripple * 0.09;
            tones[i] = 0.89 + ripple * 0.035;
          } else if (kind === 2) {
            const clast = 1 - C.smooth(0.025, 0.06, first);
            heights[i] = clast * site[2];
            tones[i] = 0.6 + clast * (0.18 + site[3] * 0.22);
          } else {
            heights[i] = 0.45 + edge * 0.18;
            tones[i] = 0.78 + 0.16 * site[2] - 0.27 * (1 - edge);
          }
        }
      const bytes = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const i = y * size + x,
            dx = (heights[y * size + ((x + 1) % size)] - heights[y * size + ((x + size - 1) % size)]) * 2,
            dy = (heights[((y + 1) % size) * size + x] - heights[((y + size - 1) % size) * size + x]) * 2;
          bytes.set(
            [
              Math.round(tones[i] * 255),
              Math.round(clamp(0.5 + dx * 0.35, 0, 1) * 255),
              Math.round(clamp(0.5 + dy * 0.35, 0, 1) * 255),
              kind === 3 ? 174 : kind === 0 ? 217 : 248,
            ],
            i * 4,
          );
        }
      const tex = new T.DataTexture(bytes, size, size, T.RGBAFormat);
      tex.wrapS = tex.wrapT = T.RepeatWrapping;
      tex.magFilter = T.LinearFilter;
      tex.minFilter = T.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      textures.push(tex);
    }
    // Four material responses in one RGBA sheet: one filtered lookup per projection.
    const packed = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++)
      for (let k = 0; k < 4; k++) packed[i * 4 + k] = textures[k].image.data[i * 4];
    textures.forEach((t) => t.dispose());
    const tex = new T.DataTexture(packed, size, size, T.RGBAFormat);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return [tex];
  }
  function createScatter(T, scene, rockTexture) {
    const group = new T.Group();
    scene.add(group);
    const material = new T.MeshStandardMaterial({ roughness: 0.94, flatShading: false, vertexColors: true });
    if (rockTexture)
      material.onBeforeCompile = (shader) => {
        shader.uniforms.rockSheet = { value: rockTexture };
        shader.vertexShader =
          'varying vec3 rockPoint;varying vec3 rockNormal;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nrockPoint=position;rockNormal=normal;',
          );
        shader.fragmentShader =
          'uniform sampler2D rockSheet;varying vec3 rockPoint;varying vec3 rockNormal;\n' +
          shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>
     vec3 rw=pow(abs(normalize(rockNormal)),vec3(4.0));rw/=max(.001,rw.x+rw.y+rw.z);
     float plate=texture2D(rockSheet,rockPoint.yz*5.0).r*rw.x+texture2D(rockSheet,rockPoint.xz*5.0).r*rw.y+texture2D(rockSheet,rockPoint.xy*5.0).r*rw.z;
     float detail=1.0-smoothstep(.015,.065,max(length(dFdx(rockPoint)),length(dFdy(rockPoint))));
     diffuseColor.rgb*=mix(1.0,.62+plate*.46,detail*.7);
   `,
          );
      };
    function rockNormals(g) {
      g.computeVertexNormals();
      const p = g.attributes.position,
        n = g.attributes.normal,
        groups = new Map();
      for (let i = 0; i < p.count; i++) {
        const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join('/');
        let sum = groups.get(key);
        if (!sum) {
          sum = [0, 0, 0, []];
          groups.set(key, sum);
        }
        sum[0] += n.getX(i);
        sum[1] += n.getY(i);
        sum[2] += n.getZ(i);
        sum[3].push(i);
      }
      for (const sum of groups.values()) {
        const v = C.normalize(sum.slice(0, 3));
        for (const i of sum[3]) {
          const dot = n.getX(i) * v[0] + n.getY(i) * v[1] + n.getZ(i) * v[2];
          if (dot > 0.72)
            n.setXYZ(
              i,
              ...C.normalize([
                C.mix(n.getX(i), v[0], 0.7),
                C.mix(n.getY(i), v[1], 0.7),
                C.mix(n.getZ(i), v[2], 0.7),
              ]),
            );
        }
      }
      return g;
    }
    const meshes = [],
      geometries = [],
      capacity = 900,
      shapeCount = 16;
    // A bounded library of independently shaped, closed rocks. Large outcrops
    // have different fracture planes and proportions, not concentric shelf rings.
    for (let k = 0; k < shapeCount; k++) {
      const rng = C.random(47011 + k * 881),
        large = k >= 8,
        kind = k % 8;
      let g =
        kind === 5 && large
          ? new T.CylinderGeometry(0.4, 0.7, 1.6, 5 + (k % 3), 2, false)
          : new T.IcosahedronGeometry(1, kind === 0 || kind === 3 ? 1 : 2);
      if (g.index) g = g.toNonIndexed();
      const a = g.attributes.position,
        colors = [],
        phase = rng() * 6.28,
        stretch = [0.75 + rng() * 0.6, 0.65 + rng() * 0.6, 0.65 + rng() * 0.65];
      for (let i = 0; i < a.count; i++) {
        let x = a.getX(i),
          y = a.getY(i),
          z = a.getZ(i);
        // Identical input vertices get identical displacement; no cracks between faces.
        const weather =
          1 +
          0.18 * Math.sin(x * 3.7 + z * 2.1 + phase) * Math.cos(y * 4.1 - phase) +
          0.1 * Math.sin(z * 5.3 - x * 2.8 + phase);
        x *= weather * stretch[0];
        z *= weather * stretch[2];
        y *= stretch[1];
        if (kind === 1 || kind === 6) {
          y = Math.min(y, 0.43 + x * 0.22 - z * 0.13);
          y *= 0.54;
          x *= 1.2;
        }
        if (kind === 2) {
          x += y * 0.32;
          y *= 1.15;
        }
        if (kind === 3) {
          y = Math.min(y, 0.62 - z * 0.33);
          z *= 0.72;
        }
        if (kind === 4) {
          x = Math.min(x, 0.55 + y * 0.2);
          z += y * 0.22;
        }
        if (kind === 7) {
          y = Math.min(y, 0.42 + x * 0.3);
          x *= 1.36;
          z *= 0.7;
        }
        y = Math.max(-0.16, y * 0.7 + 0.2);
        a.setXYZ(i, x, y, z);
        const crust = 0.84 + 0.09 * Math.sin(x * 1.4 + z * 2.0 + phase) + 0.055 * Math.sin(y * 8 + phase);
        colors.push(crust, crust * (0.96 + 0.025 * Math.cos(phase)), crust * 0.92);
      }
      g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
      rockNormals(g);
      geometries.push(g);
      const mesh = new T.InstancedMesh(g, material, capacity);
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      meshes.push(mesh);
      group.add(mesh);
    }
    // Tessellated close-up meshes share the same parent form, seed and placement.
    for (let k = 0; k < shapeCount; k++) {
      let pos = Array.from(geometries[k].attributes.position.array),
        col = Array.from(geometries[k].attributes.color.array);
      for (let pass = 0; pass < 1; pass++) {
        const np = [],
          nc = [];
        for (let i = 0; i < pos.length; i += 9) {
          const P = [pos.slice(i, i + 3), pos.slice(i + 3, i + 6), pos.slice(i + 6, i + 9)],
            Q = [col.slice(i, i + 3), col.slice(i + 3, i + 6), col.slice(i + 6, i + 9)];
          for (const [a, b] of [
            [0, 1],
            [1, 2],
            [2, 0],
          ]) {
            P.push(P[a].map((v, j) => (v + P[b][j]) * 0.5));
            Q.push(Q[a].map((v, j) => (v + Q[b][j]) * 0.5));
          }
          for (const tri of [
            [0, 3, 5],
            [3, 1, 4],
            [5, 4, 2],
            [3, 4, 5],
          ])
            for (const j of tri) {
              np.push(...P[j]);
              nc.push(...Q[j]);
            }
        }
        pos = np;
        col = nc;
      }
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i],
          y = pos[i + 1],
          z = pos[i + 2],
          rad = C.normalize([x, y - 0.2, z]);
        const chip =
          C.noise(x * 9 + 3, y * 9 - 1, z * 9 + 5, k * 71 + 8301) * 0.025 * C.smooth(-0.12, 0.1, y);
        pos[i] += rad[0] * chip;
        pos[i + 1] += rad[1] * chip;
        pos[i + 2] += rad[2] * chip;
        const mineral = C.smooth(0.05, 0.42, C.noise(x * 2.3 + 8, y * 3.5, z * 2.3 - 4, k * 133 + 721));
        col[i] *= 1 + mineral * 0.15;
        col[i + 1] *= 1 + mineral * 0.18;
        col[i + 2] *= 1 + mineral * 0.21;
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      rockNormals(g);
      geometries.push(g);
      const mesh = new T.InstancedMesh(g, material, capacity);
      mesh.count = 0;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      meshes.push(mesh);
      group.add(mesh);
    }

    let planet = null,
      cells = new Map(),
      queue = [],
      origin = [0, 0, 0],
      lastKey = '',
      lastRevision = -1,
      dirty = true,
      lastUpload = 0;
    const obj = new T.Object3D(),
      color = new T.Color(),
      up = new T.Vector3(0, 1, 0),
      q = new T.Quaternion(),
      spin = new T.Quaternion();
    const stats = {
      cells: 0,
      pending: 0,
      instances: 0,
      buildMs: 0,
      maxBuildMs: 0,
      uploadMs: 0,
      maxUploadMs: 0,
      enabled: false,
      biome: '',
      capacity: capacity * shapeCount * 2,
      tessellatedInstances: 0,
      uploadSerial: 0,
    };
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = maskCanvas.height = 512;
    const maskCtx = maskCanvas.getContext('2d');
    const maskTexture = new T.CanvasTexture(maskCanvas);
    maskTexture.minFilter = T.LinearMipmapLinearFilter;
    maskTexture.wrapS = maskTexture.wrapT = T.ClampToEdgeWrapping;
    const mask = {
      texture: maskTexture,
      center: [0, 0, 0],
      east: [1, 0, 0],
      north: [0, 0, 1],
      span: 1600,
      ready: false,
    };
    let maskDirty = true,
      maskKey = '';
    function reset(p) {
      planet = p;
      cells.clear();
      queue = [];
      lastKey = '';
      dirty = true;
      lastRevision = -1;
      mask.ready = false;
      maskDirty = true;
      maskKey = '';
      meshes.forEach((m) => (m.count = 0));
    }
    function update(ctx) {
      const {
        planet: p,
        cameraPosition: cam,
        altitude,
        enabled,
        quality,
        revision,
        sample,
        renderPoint,
        tessellate = true,
      } = ctx;
      if (planet !== p) reset(p);
      group.visible = enabled && altitude < 2200;
      stats.enabled = group.visible;
      if (!group.visible) return;
      const start = performance.now(),
        R = p.profile.radiusM,
        level = Math.max(1, Math.ceil(Math.log2((2 * R) / 160))),
        n = 2 ** level,
        step = 2 / n;
      const dir = C.normalize(cam),
        f = C.faceUv(dir),
        ix = Math.floor((f.u + 1) / step),
        iy = Math.floor((f.v + 1) / step);
      const ring = quality === 'eco' ? 2 : quality === 'high' ? 5 : 4,
        key = [f.face, ix, iy, ring, tessellate].join('/');
      if (key !== lastKey) {
        lastKey = key;
        const needed = new Map();
        for (let y = -ring; y <= ring; y++)
          for (let x = -ring; x <= ring; x++) {
            const d = C.cubeDirection(f.face, -1 + (ix + x + 0.5) * step, -1 + (iy + y + 0.5) * step),
              a = C.faceUv(d);
            const cx = clamp(Math.floor((a.u + 1) / step), 0, n - 1),
              cy = clamp(Math.floor((a.v + 1) / step), 0, n - 1),
              id = [a.face, cx, cy].join('/');
            needed.set(id, { id, face: a.face, x: cx, y: cy, distance: x * x + y * y });
          }
        for (const [id, c] of cells)
          if (!needed.has(id) && C.dot(c.dir, dir) < Math.cos((160 * (ring + 3)) / R)) cells.delete(id);
        while (cells.size > 150) cells.delete(cells.keys().next().value);
        queue = [...needed.values()].filter((c) => !cells.has(c.id)).sort((a, b) => a.distance - b.distance);
        dirty = true;
      }
      // Each cell uses the same geology as its materials. Work stops between candidates.
      let operations = 0;
      while (queue.length && operations < 8 && performance.now() - start < 1.8) {
        const c = queue[0];
        if (!c.entries) {
          c.entries = [];
          c.cursor = 0;
          c.dir = C.cubeDirection(c.face, -1 + (c.x + 0.5) * step, -1 + (c.y + 0.5) * step);
          c.candidates = candidates(p.profile.seed, c.face, c.x, c.y);
          c.units = units(p.profile.seed, c.face, c.x, c.y);
          const basis = C.tangent(c.dir),
            base = sample(c.dir),
            east = sample(C.normalize(c.dir.map((v, i) => v + (basis.east[i] * 24) / R))),
            north = sample(C.normalize(c.dir.map((v, i) => v + (basis.north[i] * 24) / R)));
          c.slope =
            1 -
            1 /
              Math.sqrt(
                1 + ((east.heightM - base.heightM) / 24) ** 2 + ((north.heightM - base.heightM) / 24) ** 2,
              );
          c.habitat = habitat(p.profile, base, c.slope);
          c.height = base.heightM;
          c.exposure = C.smooth(
            -0.45,
            0.5,
            C.noise(...c.dir.map((v) => (v * R) / 1700), p.profile.seed + 918),
          );
          maskDirty = true;
        }
        const v = c.candidates[c.cursor++],
          d = C.cubeDirection(c.face, -1 + (c.x + v.u) * step, -1 + (c.y + v.v) * step),
          s = sample(d);
        // Fixed 24 m sampling makes placement independent of terrain tessellation and camera direction.
        const slope = c.slope,
          h = habitat(p.profile, s, slope),
          cluster = unitInfluence(v.u, v.v, c.units);
        if (
          v.accept < h.density * (0.08 + cluster * (0.6 + c.exposure * 1.3)) &&
          !h.submerged &&
          slope < 0.6
        ) {
          const size = v.scale > 0.94 ? 3 + (v.scale - 0.94) * 100 : 0.25 + v.scale * v.scale * 2.2;
          const rockTint = root.PlanetSimMaterials.palette(p.profile).rock;
          const tint = s.color.map(
            (a, i) =>
              C.mix(
                a,
                (s.regionBiome && s.regionBiome.surface ? s.regionBiome.surface.rockColor : rockTint)[i],
                0.65,
              ) *
              (0.74 + 0.3 * v.scale),
          );
          c.entries.push({
            d,
            height: s.heightM,
            size,
            yaw: v.yaw,
            lean: (v.accept - 0.5) * 0.36,
            scaleVec: [size * (0.7 + v.accept), size * (0.6 + v.scale * 0.65), size * (0.6 + v.accept * 0.7)],
            shape: v.shape,
            tint,
          });
          if (cluster > 0.2 && v.scale > 0.65) {
            const basis = C.tangent(d);
            for (let j = 0; j < 6; j++) {
              const angle = v.yaw + j * 2.39996323,
                offset = size * (1.4 + j * 0.38),
                child = C.normalize(
                  d.map(
                    (a, i) =>
                      a + ((basis.east[i] * Math.cos(angle) + basis.north[i] * Math.sin(angle)) * offset) / R,
                  ),
                );
              c.entries.push({
                d: child,
                height: s.heightM,
                size: 0.14 + 0.055 * j,
                yaw: angle,
                shape: (v.shape + j) % 8,
                tint: tint.map((a) => a * (0.85 + j * 0.035)),
              });
            }
          }
        }
        operations++;
        if (c.cursor === c.candidates.length) {
          if (!c.habitat.submerged && c.slope < 0.35) {
            const formations = c.units.slice(0, p.profile.material === 'silicate' ? 2 : 1);
            for (let j = 0; j < formations.length; j++) {
              const f = formations[j],
                d = C.cubeDirection(c.face, -1 + (c.x + f.u) * step, -1 + (c.y + f.v) * step),
                s = sample(d);
              if (p.profile.water && s.heightM < p.profile.seaLevelM) continue;
              const chance = 0.18 + c.exposure * 0.44 + c.habitat.fractured * 0.25 + c.habitat.steep * 0.2;
              if (f.exposure > chance) continue;
              const volcanic = s.lavaM > 20,
                ice = p.profile.material !== 'silicate';
              const width = (2.8 + f.scale * f.scale * 12) * (ice ? 0.85 : 1),
                height = width * (0.45 + f.exposure * 0.75 + c.habitat.fractured * 0.15);
              const rockTint = root.PlanetSimMaterials.palette(p.profile).rock.map(
                (v) => v * (volcanic ? 0.78 : 1),
              );
              const tint = s.color.map(
                (v, i) =>
                  C.mix(
                    v,
                    (s.regionBiome && s.regionBiome.surface ? s.regionBiome.surface.rockColor : rockTint)[i],
                    0.48 + f.exposure * 0.27,
                  ) *
                  (0.85 + f.scale * 0.24),
              );
              c.entries.push({
                d,
                height: s.heightM,
                size: width,
                scaleVec: [width, height, width * f.aspect],
                yaw: f.angle,
                lean: f.lean,
                shape: volcanic && f.form < 3 ? 13 : 8 + f.form,
                tint,
              });
            }
          }
          cells.set(c.id, c);
          queue.shift();
          dirty = true;
          maskDirty = true;
        }
      }
      stats.buildMs = performance.now() - start;
      stats.maxBuildMs = Math.max(stats.maxBuildMs, stats.buildMs);
      group.position.set(...origin.map((v, i) => v - cam[i]));
      // Re-upload only when cells/terrain change or camera translates, never for turning.
      const moved = Math.hypot(...origin.map((v, i) => v - cam[i])) > 40;
      if ((dirty || revision !== lastRevision || moved) && performance.now() - lastUpload > 100) {
        const uploadStart = performance.now();
        origin = cam.slice();
        group.position.set(0, 0, 0);
        const counts = Array(shapeCount * 2).fill(0);
        for (const c of cells.values())
          for (const e of c.entries) {
            const distance = Math.hypot(...e.d.map((v, i) => v * (R + e.height) - cam[i]));
            const maxDistance = e.size < 1 ? 210 : e.size < 3 ? 480 : 900;
            const fade = 1 - C.smooth(maxDistance * 0.72, maxDistance, distance);
            if (fade <= 0) continue;
            e.detailed = tessellate && quality !== 'eco' && e.size > 0.7 && distance < (e.detailed ? 95 : 70);
            const shape = e.shape + (e.detailed ? shapeCount : 0);
            if (counts[shape] >= capacity) continue;
            const ground = renderPoint(e.d);
            if (ground.spacing > Math.max(24, e.size * 12)) continue;
            const size = e.size * fade;
            // Rest on the currently rendered triangles. Physical anchors are not modified.
            obj.position.set(
              ...ground.point.map((v, i) => v - cam[i] - e.d[i] * (e.scaleVec ? e.scaleVec[1] : size) * 0.09),
            );
            q.setFromUnitVectors(up, new T.Vector3(...e.d));
            spin.setFromAxisAngle(up, e.yaw);
            obj.quaternion.copy(q).multiply(spin);
            if (e.lean) obj.rotateX(e.lean);
            if (e.scaleVec) obj.scale.set(...e.scaleVec.map((v) => v * fade));
            else obj.scale.set(size, size, size);
            obj.updateMatrix();
            const mesh = meshes[shape],
              i = counts[shape]++;
            mesh.setMatrixAt(i, obj.matrix);
            color.setRGB(...e.tint);
            mesh.setColorAt(i, color);
          }
        meshes.forEach((m, i) => {
          m.count = counts[i];
          m.instanceMatrix.needsUpdate = true;
          if (m.instanceColor) m.instanceColor.needsUpdate = true;
        });
        stats.tessellatedInstances = counts.slice(shapeCount).reduce((a, b) => a + b, 0);
        stats.uploadSerial++;
        stats.instances = counts.reduce((a, b) => a + b, 0);
        dirty = false;
        lastRevision = revision;
        lastUpload = performance.now();
        stats.uploadMs = lastUpload - uploadStart;
        stats.maxUploadMs = Math.max(stats.maxUploadMs, stats.uploadMs);
      }
      stats.cells = cells.size;
      stats.pending = queue.length;
      if (maskDirty || maskKey !== key) {
        const basis = C.tangent(dir);
        mask.center = C.scale(dir, R);
        mask.east = basis.east;
        mask.north = basis.north;
        maskKey = key;
        maskCtx.fillStyle = 'black';
        maskCtx.fillRect(0, 0, 512, 512);
        const pixels = 512 / mask.span;
        for (const c of cells.values())
          if (!c.habitat.submerged)
            for (const f of c.units) {
              const d = C.cubeDirection(c.face, -1 + (c.x + f.u) * step, -1 + (c.y + f.v) * step),
                offset = C.scale(d, R).map((v, i) => v - mask.center[i]);
              const x = 256 + C.dot(offset, mask.east) * pixels,
                y = 256 - C.dot(offset, mask.north) * pixels,
                rad = f.radius * step * R * pixels;
              const intensity = 0.45 + c.habitat.fractured * 0.3 + c.habitat.steep * 0.2;
              // Material islands and scree aprons share the exact feature anchors used by object placement.
              const tangentU = C.normalize(
                C.cubeDirection(c.face, -1 + (c.x + f.u + 0.001) * step, -1 + (c.y + f.v) * step).map(
                  (v, i) => v - d[i],
                ),
              );
              const rotation = Math.atan2(-C.dot(tangentU, mask.north), C.dot(tangentU, mask.east)) - f.angle;
              maskCtx.save();
              maskCtx.translate(x, y);
              maskCtx.rotate(rotation);
              maskCtx.scale(1, f.aspect);
              // Fixed fractured outlines and leeward debris, never nested radial colour rings.
              const rng = C.random(
                (p.profile.seed ^
                  Math.imul(c.x, 19349663) ^
                  Math.imul(c.y, 83492791) ^
                  Math.imul(c.face + 1, 73856093) ^
                  Math.floor(f.u * 65536)) >>>
                  0,
              );
              const outline = Array.from({ length: 13 }, (_, i) => ({
                angle: (i * Math.PI * 2) / 13,
                radius: 0.65 + rng() * 0.5,
              }));
              const polygon = (scale, dx, dy) => {
                maskCtx.beginPath();
                outline.forEach((v, i) => {
                  const x = Math.cos(v.angle) * v.radius * rad * scale + dx,
                    y = Math.sin(v.angle) * v.radius * rad * scale + dy;
                  i ? maskCtx.lineTo(x, y) : maskCtx.moveTo(x, y);
                });
                maskCtx.closePath();
              };
              maskCtx.shadowBlur = Math.max(1, rad * 0.12);
              maskCtx.shadowColor = `rgba(0,180,0,${intensity * 0.5})`;
              polygon(1.35, rad * 0.45, rad * 0.22);
              maskCtx.fillStyle = `rgba(0,180,0,${intensity * 0.45})`;
              maskCtx.fill();
              maskCtx.shadowColor = `rgba(220,0,0,${intensity * 0.5})`;
              polygon(0.92, 0, 0);
              maskCtx.fillStyle = `rgba(220,0,0,${intensity * 0.8})`;
              maskCtx.fill();
              maskCtx.restore();
            }
        maskTexture.needsUpdate = true;
        mask.ready = cells.size > 0;
        maskDirty = false;
      }
    }
    return {
      update,
      mask,
      stats: () => ({ ...stats }),
      reset,
      dispose() {
        scene.remove(group);
        geometries.forEach((g) => g.dispose());
        meshes.forEach((m) => m.dispose());
        material.dispose();
        maskTexture.dispose();
        cells.clear();
        queue = [];
      },
    };
  }
  root.PlanetSimLandscape = Object.freeze({
    version: 'landscape-3.4',
    habitat,
    candidates,
    units,
    unitInfluence,
    createTextures,
    createScatter,
  });
})(globalThis);
