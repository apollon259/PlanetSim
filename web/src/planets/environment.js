/* PlanetEnvironment 1.0 — persistent environment fields for biomes: climatology (from a background WetterSim run) and
 * hydrology (drainage on a fixed latitude-longitude work grid). Pure and deterministic; identical in the viewer, the
 * appearance worker and the weather worker. Grids are body-fixed: x = longitude (-pi..pi), y = latitude (south..north).
 * Units: K, mm/day, m, km. */
(function (root) {
  'use strict';
  const PI = Math.PI,
    clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  // bilinear lookup of all 4 channels of an RGBA float grid {w,h,data} at a unit direction
  function at(g, d, out) {
    out = out || [0, 0, 0, 0];
    if (!g || !g.data) {
      out.fill(0);
      return out;
    }
    const w = g.w,
      h = g.h,
      lat = Math.asin(clamp(d[1], -1, 1)),
      lon = Math.atan2(d[2], d[0]),
      x = ((lon / (2 * PI) + 0.5) * w - 0.5 + w) % w,
      y = clamp((lat / PI + 0.5) * h - 0.5, 0, h - 1),
      x0 = Math.floor(x),
      y0 = Math.floor(y),
      fx = x - x0,
      fy = y - y0,
      x1 = (x0 + 1) % w,
      y1 = Math.min(h - 1, y0 + 1),
      D = g.data,
      a = (y0 * w + x0) * 4,
      b = (y0 * w + x1) * 4,
      c = (y1 * w + x0) * 4,
      e = (y1 * w + x1) * 4;
    for (let k = 0; k < 4; k++)
      out[k] = (D[a + k] * (1 - fx) + D[b + k] * fx) * (1 - fy) + (D[c + k] * (1 - fx) + D[e + k] * fx) * fy;
    return out;
  }
  // minimal binary heap keyed by float priority (lowest first)
  function Heap(n) {
    const key = new Float64Array(n),
      val = new Int32Array(n);
    let size = 0;
    return {
      get size() {
        return size;
      },
      push(k, v) {
        if (size >= n) return;
        let i = size++;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (key[p] <= k) break;
          key[i] = key[p];
          val[i] = val[p];
          i = p;
        }
        key[i] = k;
        val[i] = v;
      },
      pop() {
        const top = val[0],
          k = key[--size],
          v = val[size];
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= size) break;
          if (c + 1 < size && key[c + 1] < key[c]) c++;
          if (key[c] >= k) break;
          key[i] = key[c];
          val[i] = val[c];
          i = c;
        }
        key[i] = k;
        val[i] = v;
        return top;
      },
    };
  }
  /* Drainage on a lat-lon height grid.
   * h: Float32 heights (m) nx*ny, sea: liquid level (m) or -Infinity, runoff: Float32 (mm/day) per cell or null (=1), R: radius (m).
   * Priority-flood depression filling from the sea (or, on dry worlds, from each basin's lowest outlet = endorheic basins),
   * steepest-descent (D8) flow on the filled surface, discharge accumulation, wetness index, distance to water.
   * Output RGBA: [log10 discharge proxy (km²·mm/day), basin fill depth m, wetness 0..1, distance to water km]. */
  function hydrology(h, nx, ny, sea, runoff, R) {
    const N = nx * ny,
      fill = new Float64Array(N),
      done = new Uint8Array(N),
      down = new Int32Array(N).fill(-1),
      order = new Int32Array(N),
      heap = Heap(N * 2);
    const area = new Float64Array(ny),
      dxk = new Float64Array(ny),
      dyk = (PI * R) / ny / 1000;
    for (let y = 0; y < ny; y++) {
      const c = Math.cos(((y + 0.5) / ny - 0.5) * PI);
      area[y] = Math.max(1e-6, c) * ((2 * PI * R) / nx / 1000) * dyk;
      dxk[y] = (Math.max(0.02, c) * 2 * PI * R) / nx / 1000;
    }
    const wet = Number.isFinite(sea);
    let n = 0;
    // seeds: sea cells; on a dry world the global minimum (the remaining closed basins are found from their spill points)
    if (wet) {
      for (let i = 0; i < N; i++)
        if (h[i] <= sea) {
          fill[i] = h[i];
          done[i] = 1;
          heap.push(h[i], i);
        }
    }
    if (!heap.size) {
      let m = 0;
      for (let i = 1; i < N; i++) if (h[i] < h[m]) m = i;
      fill[m] = h[m];
      done[m] = 1;
      heap.push(h[m], m);
    }
    const nb = (i, k) => {
      const y = (i / nx) | 0,
        x = i - y * nx,
        dx = (k % 3) - 1,
        dy = ((k / 3) | 0) - 1;
      if (!dx && !dy) return -1;
      const yy = y + dy;
      if (yy < 0 || yy >= ny) return -1;
      return yy * nx + ((x + dx + nx) % nx);
    };
    while (heap.size) {
      const i = heap.pop();
      order[n++] = i;
      const fi = fill[i];
      for (let k = 0; k < 9; k++) {
        const j = nb(i, k);
        if (j < 0 || done[j]) continue;
        done[j] = 1;
        // the neighbour drains into i; a cell lower than the spill level is a depression (filled, tiny gradient keeps flow defined)
        fill[j] = Math.max(h[j], fi + 1e-3);
        down[j] = i;
        heap.push(fill[j], j);
      }
    }
    // accumulation from the highest filled cells downward (reverse flood order is a valid topological order)
    const acc = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const y = (i / nx) | 0;
      acc[i] = area[y] * (runoff ? Math.max(0, runoff[i]) : 1);
    }
    for (let q = n - 1; q >= 0; q--) {
      const i = order[q],
        j = down[i];
      if (j >= 0 && !(wet && h[i] <= sea)) acc[j] += acc[i];
    }
    // local slope on the original terrain (for the wetness index)
    const out = new Float32Array(N * 4),
      dist = new Float64Array(N).fill(1e9),
      dh = Heap(N * 4),
      aRef = Math.max(1, Math.sqrt(area[ny >> 1]) * 1e3);
    let qmax = 0;
    for (let i = 0; i < N; i++) if (!(wet && h[i] <= sea)) qmax = Math.max(qmax, acc[i]);
    const riverT = qmax * 0.003;
    for (let i = 0; i < N; i++) {
      const y = (i / nx) | 0,
        x = i - y * nx,
        e = y * nx + ((x + 1) % nx),
        w = y * nx + ((x - 1 + nx) % nx),
        nn = y < ny - 1 ? i + nx : i,
        s = y > 0 ? i - nx : i,
        gx = (h[e] - h[w]) / (2 * dxk[y] * 1000),
        gy = (h[nn] - h[s]) / (((nn - s) / nx) * dyk * 1000 || 1),
        sl = Math.max(1e-4, Math.hypot(gx, gy));
      const sea_ = wet && h[i] <= sea,
        depth = fill[i] - h[i];
      out[i * 4] = sea_ ? 0 : Math.log10(1 + acc[i]);
      out[i * 4 + 1] = sea_ ? 0 : Math.max(0, depth);
      // topographic wetness index ln(a / tan b), mapped to 0..1 (~4 dry ridge, ~16 valley floor / basin)
      out[i * 4 + 2] = sea_
        ? 1
        : clamp((Math.log(((acc[i] / Math.max(1e-6, dxk[y])) * 1e3) / aRef + 1) - Math.log(sl) - 4) / 12);
      if (sea_ || acc[i] > riverT || depth > 2) dist[i] = 0;
    }
    // closed basins: only connected depressions of a few cells count (single-cell pits are terrain noise, not lake basins)
    {
      const lab = new Int32Array(N).fill(-1),
        stack = new Int32Array(N);
      let id = 0;
      for (let s0 = 0; s0 < N; s0++) {
        if (lab[s0] >= 0 || out[s0 * 4 + 1] < 1) continue;
        let sp = 0,
          cnt = 0,
          mx = 0;
        stack[sp++] = s0;
        lab[s0] = id;
        const members = [];
        while (sp) {
          const i = stack[--sp];
          members.push(i);
          cnt++;
          mx = Math.max(mx, out[i * 4 + 1]);
          const y = (i / nx) | 0,
            x = i - y * nx;
          for (const j of [
            y * nx + ((x + 1) % nx),
            y * nx + ((x - 1 + nx) % nx),
            y < ny - 1 ? i + nx : -1,
            y > 0 ? i - nx : -1,
          ]) {
            if (j < 0 || lab[j] >= 0 || out[j * 4 + 1] < 1) continue;
            lab[j] = id;
            stack[sp++] = j;
          }
        }
        if (cnt < 12 || mx < 40)
          for (const i of members) {
            out[i * 4 + 1] = 0;
            if (dist[i] === 0 && !(wet && h[i] <= sea) && acc[i] <= riverT) dist[i] = 1e9;
          }
        id++;
      }
    }
    for (let i = 0; i < N; i++) if (dist[i] === 0) dh.push(0, i);
    // distance to water (sea, rivers, filled basins): Dijkstra over the 8-neighbourhood
    while (dh.size) {
      const i = dh.pop(),
        y = (i / nx) | 0,
        di = dist[i];
      for (let k = 0; k < 9; k++) {
        const j = nb(i, k);
        if (j < 0) continue;
        const dx = (k % 3) - 1,
          dy = ((k / 3) | 0) - 1,
          yj = (j / nx) | 0,
          step = Math.hypot(dx * 0.5 * (dxk[y] + dxk[yj]), dy * dyk),
          nd = di + step;
        if (nd < dist[j] - 1e-9) {
          dist[j] = nd;
          dh.push(nd, j);
        }
      }
    }
    for (let i = 0; i < N; i++) out[i * 4 + 3] = Math.min(dist[i], 2e4);
    return {
      w: nx,
      h: ny,
      data: out,
      riverThreshold: Math.log10(1 + riverT),
      maxDischarge: Math.log10(1 + qmax),
    };
  }
  // Worker source marker (exact text required): root.PlanetEnvironment=
  root.PlanetEnvironment = Object.freeze({ version: '1.0', at, hydrology });
})(typeof globalThis !== 'undefined' ? globalThis : this);
