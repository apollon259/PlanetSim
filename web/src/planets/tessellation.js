/* Local terrain tessellation: refine the existing physical field, retain coarse edges. */
(function (root) {
  'use strict';
  const C = root.PlanetSim3Core;
  function upsample(T, g, S, k, spacingM) {
    const M = S * k,
      V = (M + 1) * (M + 1),
      out = new T.BufferGeometry();
    for (const name of Object.keys(g.attributes)) {
      const a = g.attributes[name],
        c = a.itemSize,
        src = a.array,
        dst = new Float32Array(V * c);
      for (let j = 0; j <= M; j++)
        for (let i = 0; i <= M; i++) {
          const x = i / k,
            y = j / k,
            x0 = Math.min(S - 1, Math.floor(x)),
            y0 = Math.min(S - 1, Math.floor(y)),
            fx = x - x0,
            fy = y - y0,
            a0 = (y0 * (S + 1) + x0) * c,
            a1 = a0 + c,
            a2 = a0 + (S + 1) * c,
            a3 = a2 + c,
            o = (j * (M + 1) + i) * c;
          for (let q = 0; q < c; q++)
            dst[o + q] =
              (src[a0 + q] * (1 - fx) + src[a1 + q] * fx) * (1 - fy) +
              (src[a2 + q] * (1 - fx) + src[a3 + q] * fx) * fy;
        }
      out.setAttribute(name, new T.Float32BufferAttribute(dst, c));
    }
    const nrm = out.attributes.normal;
    if (nrm) {
      const n = nrm.array;
      for (let v = 0; v < V; v++) {
        const l = Math.hypot(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]) || 1;
        n[v * 3] /= l;
        n[v * 3 + 1] /= l;
        n[v * 3 + 2] /= l;
      }
    }
    const md = new Float32Array(V * 2);
    for (let j = 0; j <= M; j++)
      for (let i = 0; i <= M; i++) {
        const e = Math.min(i, j, M - i, M - j),
          o = (j * (M + 1) + i) * 2;
        md[o] = C.smooth(0, k * 3, e);
        md[o + 1] = spacingM / k;
      }
    out.setAttribute('microDisp', new T.Float32BufferAttribute(md, 2));
    const ix = new Uint32Array(M * M * 6),
      P = out.attributes.position.array,
      R = out.attributes.radialDirection.array;
    let n = 0;
    for (let j = 0; j < M; j++)
      for (let i = 0; i < M; i++) {
        const a = j * (M + 1) + i,
          b = a + 1,
          c = a + M + 1,
          d = c + 1;
        // same winding rule as the coarse grid (outward normal)
        const ux = P[b * 3] - P[a * 3],
          uy = P[b * 3 + 1] - P[a * 3 + 1],
          uz = P[b * 3 + 2] - P[a * 3 + 2],
          vx = P[c * 3] - P[a * 3],
          vy = P[c * 3 + 1] - P[a * 3 + 1],
          vz = P[c * 3 + 2] - P[a * 3 + 2],
          cx = uy * vz - uz * vy,
          cy = uz * vx - ux * vz,
          cz = ux * vy - uy * vx,
          flip = cx * R[a * 3] + cy * R[a * 3 + 1] + cz * R[a * 3 + 2] < 0;
        if (flip) {
          ix[n++] = a;
          ix[n++] = c;
          ix[n++] = b;
          ix[n++] = b;
          ix[n++] = c;
          ix[n++] = d;
        } else {
          ix[n++] = a;
          ix[n++] = b;
          ix[n++] = c;
          ix[n++] = b;
          ix[n++] = d;
          ix[n++] = c;
        }
      }
    out.setIndex(new T.BufferAttribute(ix, 1));
    return out;
  }
  function create(T, scene, material, N) {
    const entries = new Map();
    let current = null,
      job = null,
      serial = 0;
    const stats = {
      enabled: false,
      tiles: 0,
      vertices: 0,
      triangles: 0,
      pending: 0,
      buildMs: 0,
      maxBuildMs: 0,
      edgeErrorM: 0,
    };
    function remove(n) {
      const e = entries.get(n);
      if (e?.mesh) {
        scene.remove(e.mesh);
        e.mesh.geometry.dispose();
      }
      n.detailMesh = null;
      entries.delete(n);
      if (job?.n === n) job = null;
    }
    function reset() {
      for (const n of [...entries.keys()]) remove(n);
      job = null;
    }
    function interpolate(n, i, j) {
      const x = i / 2,
        y = j / 2,
        ix = Math.min(N - 1, Math.floor(x)),
        iy = Math.min(N - 1, Math.floor(y)),
        fx = x - ix,
        fy = y - iy;
      const vs = n.mesh.geometry.userData.renderWorld,
        k = iy * (N + 1) + ix,
        A = vs[k],
        B = vs[k + 1],
        D = vs[k + N + 1],
        E = vs[k + N + 2];
      return fx + fy <= 1
        ? A.map((v, k) => v + (B[k] - v) * fx + (D[k] - v) * fy)
        : E.map((v, k) => v + (D[k] - v) * (1 - fx) + (B[k] - v) * (1 - fy));
    }
    function update({ planet, cameraPosition, altitude, quality, nodes, sample, enabled }) {
      if (current !== planet) {
        reset();
        current = planet;
      }
      stats.enabled = enabled && quality !== 'eco' && altitude < 650;
      const limit = quality === 'high' ? 40 : 24,
        radius = quality === 'high' ? 180 : 110;
      const near = stats.enabled
        ? nodes
            .filter(
              (n) =>
                n.mesh &&
                !n.children &&
                n.spacing < 22 &&
                Math.hypot(...n.origin.map((v, i) => v - cameraPosition[i])) < radius + n.spacing * N * 0.7,
            )
            .sort(
              (a, b) =>
                Math.hypot(...a.origin.map((v, i) => v - cameraPosition[i])) -
                Math.hypot(...b.origin.map((v, i) => v - cameraPosition[i])),
            )
            .slice(0, limit)
        : [];
      const wanted = new Set(near);
      for (const [n, e] of [...entries]) {
        if (!wanted.has(n) || e.generation !== (n.stitchGeneration || 0)) remove(n);
      }
      for (const n of near)
        if (!entries.has(n)) entries.set(n, { generation: n.stitchGeneration || 0, mesh: null });
      if (!job) {
        const n = near.find((n) => !entries.get(n).mesh);
        if (n)
          job = {
            n,
            cursor: 0,
            S: N * 2,
            b: C.tileBounds(n.address),
            position: [],
            color: [],
            heat: [],
            radialDirection: [],
            surfaceDetail: [],
            terrainElevation: [],
            habitatWeights: [],
            surfA: [],
            surfB: [],
            surfC: [],
            surfV: [],
            surfRock: [],
            surfLoose: [],
            world: [],
            samples: [],
          };
      }
      const start = performance.now();
      let count = 0;
      if (job) {
        const q = job,
          p = planet.profile,
          S = q.S;
        while (q.cursor < (S + 1) * (S + 1) && count < 40 && performance.now() - start < 1.5) {
          const i = q.cursor % (S + 1),
            j = Math.floor(q.cursor / (S + 1)),
            d = C.cubeDirection(q.n.address.face, q.b.u + (q.b.size * i) / S, q.b.v + (q.b.size * j) / S),
            s = sample(d);
          const coarse = interpolate(q.n, i, j),
            exact = C.scale(d, p.radiusM + s.heightM),
            weight = C.smooth(0, 2, Math.min(i, j, S - i, S - j));
          const point = coarse.map((v, k) => C.mix(v, exact[k], weight));
          q.world.push(point);
          q.samples.push(s);
          q.position.push(...point.map((v, k) => v - q.n.origin[k]));
          {
            const mode = document.getElementById('mapMode')?.value || 'natural';
            q.color.push(...(ForgePlanetViz.color(p, s, 0, mode) || planet.diagnosticColor(s, mode)));
          }
          q.heat.push(s.emission || 0);
          q.radialDirection.push(...d);
          {
            const lf = window.ForgeLandform(s, p);
            q.surfaceDetail.push(lf[0], lf[1], s.surfaceDetail[2]);
          }
          q.terrainElevation.push(s.heightM);
          if (weight === 0)
            stats.edgeErrorM = Math.max(stats.edgeErrorM, Math.hypot(...point.map((v, k) => v - coarse[k])));
          q.cursor++;
          count++;
        }
        if (q.cursor === (S + 1) * (S + 1)) {
          const g = new T.BufferGeometry(),
            ix = [];
          window.ForgeTPI(q.surfaceDetail, q.terrainElevation, S + 1, (q.n.spacing * N) / S);
          for (const name of ['position', 'color', 'radialDirection', 'surfaceDetail'])
            g.setAttribute(name, new T.Float32BufferAttribute(q[name], 3));
          for (const name of ['heat', 'terrainElevation'])
            g.setAttribute(name, new T.Float32BufferAttribute(q[name], 1));
          function tri(a, b, c) {
            const A = q.world[a],
              B = q.world[b],
              D = q.world[c],
              u = B.map((v, i) => v - A[i]),
              v = D.map((v, i) => v - A[i]);
            if (
              C.dot([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], A) < 0
            )
              ix.push(a, c, b);
            else ix.push(a, b, c);
          }
          for (let j = 0; j < S; j++)
            for (let i = 0; i < S; i++) {
              const a = j * (S + 1) + i;
              tri(a, a + 1, a + S + 1);
              tri(a + 1, a + S + 2, a + S + 1);
            }
          g.setIndex(ix);
          g.computeVertexNormals();
          const normals = g.attributes.normal,
            base = q.n.mesh.geometry.attributes.normal;
          for (let j = 0; j <= S; j++)
            for (let i = 0; i <= S; i++) {
              const k = j * (S + 1) + i,
                edge = Math.min(i, j, S - i, S - j),
                x = i / 2,
                y = j / 2,
                bi = Math.min(N - 1, Math.floor(x)),
                bj = Math.min(N - 1, Math.floor(y)),
                fx = x - bi,
                fy = y - bj;
              const a = bj * (N + 1) + bi,
                ids = [a, a + 1, a + N + 1, a + N + 2],
                ws = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy];
              if (edge < 3) {
                const t = C.smooth(0, 3, edge),
                  v = [0, 1, 2].map((c) =>
                    C.mix(
                      ids.reduce((v, a, i) => v + base.array[a * 3 + c] * ws[i], 0),
                      normals.array[k * 3 + c],
                      t,
                    ),
                  ),
                  v2 = C.normalize(v);
                normals.setXYZ(k, ...v2);
              }
              const d = q.radialDirection.slice(k * 3, k * 3 + 3),
                slope = 1 - Math.abs(C.dot(d, [normals.getX(k), normals.getY(k), normals.getZ(k)]));
              q.habitatWeights.push(
                ...(root.ForgeBiomeResolver
                  ? root.ForgeBiomeResolver.resolve(p, q.samples[k], slope).weights
                  : root.PlanetSimLandscape.habitat(p, q.samples[k], slope).weights),
              );
            }
          g.setAttribute('habitatWeights', new T.Float32BufferAttribute(q.habitatWeights, 4));
          const microK =
            root.ForgeMicroTessellation !== false &&
            q.n.spacing < 14 &&
            Math.hypot(...q.n.origin.map((v, i) => v - cameraPosition[i])) < q.n.spacing * N * 0.5 + 160
              ? 3
              : 1;
          if (root.ForgeSurfaceAttrs) {
            for (const s of q.samples) {
              const f = root.ForgeSurfaceAttrs(s);
              q.surfA.push(f[0], f[1], f[2], f[3]);
              q.surfB.push(f[4], f[5], f[6], f[7]);
              q.surfC.push(f[8], f[9], f[10], f[11]);
              q.surfRock.push(f[12], f[13], f[14]);
              q.surfLoose.push(f[15], f[16], f[17]);
              q.surfV.push(f[18], f[19], f[20], f[21]);
            }
            for (const n of ['surfA', 'surfB', 'surfC', 'surfV'])
              g.setAttribute(n, new T.Float32BufferAttribute(q[n], 4));
            for (const n of ['surfRock', 'surfLoose'])
              g.setAttribute(n, new T.Float32BufferAttribute(q[n], 3));
          }
          let gr = g;
          if (microK > 1) {
            gr = upsample(T, g, S, microK, q.n.spacing / 2);
            g.dispose();
          } else {
            const md = new Float32Array((S + 1) * (S + 1) * 2);
            g.setAttribute('microDisp', new T.Float32BufferAttribute(md, 2));
          }
          gr.userData = { renderWorld: q.world, gridN: S, micro: microK };
          gr.computeBoundingSphere();
          const mesh = new T.Mesh(gr, material);
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          scene.add(mesh);
          q.n.detailMesh = mesh;
          mesh.userData.capNode = q.n;
          mesh.userData.capDetail = true;
          entries.get(q.n).mesh = mesh;
          serial++;
          job = null;
        }
      }
      stats.buildMs = performance.now() - start;
      stats.maxBuildMs = Math.max(stats.maxBuildMs, stats.buildMs);
      let tiles = 0;
      for (const [n, e] of entries)
        if (e.mesh) {
          e.mesh.position.set(...n.origin.map((v, i) => v - cameraPosition[i]));
          e.mesh.visible = n.visible && !n.children;
          if (e.mesh.visible) n.mesh.visible = false;
          tiles++;
        }
      stats.tiles = tiles;
      stats.pending = near.length - tiles;
      let vtx = 0,
        triN = 0,
        micro = 0;
      for (const [n, e] of entries)
        if (e.mesh) {
          vtx += e.mesh.geometry.attributes.position.count;
          triN += e.mesh.geometry.index.count / 3;
          if (e.mesh.geometry.userData.micro > 1) micro++;
        }
      stats.vertices = vtx;
      stats.triangles = triN;
      stats.microTiles = micro;
    }
    return { update, reset, stats: () => ({ ...stats, serial }), dispose: reset };
  }
  root.PlanetTerrainDetail = Object.freeze({
    version: '1.0-P3.5R10',
    edgeContract: 'detail border equals immutable parent surface; topology owned by visible base renderer',
    create,
  });
})(globalThis);
