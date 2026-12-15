/* Renderer-only geological material library. Linear reflectance, not new mineral inventories. */
(function (root) {
  'use strict';
  const C = root.PlanetSim3Core,
    mix = (a, b, t) => a.map((v, i) => C.mix(v, b[i], C.clamp(t, 0, 1)));
  const cache = new WeakMap();
  function palette(p) {
    if (cache.has(p)) return cache.get(p);
    let rock = [0.29, 0.28, 0.26],
      dust = [0.36, 0.32, 0.26],
      grains = [0.11, 0.105, 0.095];
    if (p.material === 'silicate') {
      const basalt = C.smooth(0.28, 0.85, p.basaltFraction),
        oxide = p.oxideFraction;
      rock = mix([0.36, 0.355, 0.34], [0.047, 0.052, 0.059], basalt);
      grains = mix([0.17, 0.165, 0.15], [0.026, 0.03, 0.035], basalt);
      dust = mix([0.3, 0.285, 0.265], [0.14, 0.135, 0.13], basalt);
      if (p.pressurePa < 50) {
        dust = mix([0.28, 0.27, 0.25], [0.105, 0.11, 0.115], basalt);
        if (p.type === 'mercurian') {
          rock = [0.23, 0.225, 0.215];
          dust = [0.18, 0.175, 0.16];
        }
      }
      if (p.sedimentM > 5 && p.pressurePa > 50) {
        dust = p.liquid === 'water' ? [0.26, 0.245, 0.19] : [0.56, 0.43, 0.27];
        if (p.type === 'superrock') dust = [0.31, 0.29, 0.235];
      }
      dust = mix(dust, [0.47, 0.175, 0.075], oxide);
      rock = mix(rock, [0.285, 0.145, 0.09], oxide * 0.42);
    } else {
      rock = [0.26, 0.39, 0.44];
      dust = p.material === 'nitrogenIce' ? [0.73, 0.69, 0.6] : [0.73, 0.8, 0.82];
      grains = [0.14, 0.24, 0.29];
      if (p.sedimentMaterial === 'organic') {
        dust = [0.2, 0.105, 0.038];
        grains = [0.037, 0.025, 0.014];
        rock = [0.25, 0.3, 0.29];
      }
    }
    const result = { rock, dust, grains };
    cache.set(p, result);
    return result;
  }
  function color(p, s, footprint = 0) {
    if (s && s.regionBiome && Array.isArray(s.regionBiome.color)) {
      let c = s.regionBiome.color.slice();
      const ej = C.clamp(s.craterEjectaWeight || 0, 0, 1) * (1 - C.smooth(2000, 20000, footprint));
      c = mix(
        c,
        c.map((v) => Math.min(0.9, v * 1.5)),
        ej * 0.4,
      );
      if (p.water && p.liquid === 'water' && s.temperatureK > 273.15) {
        const wet = 1 - C.smooth(0, 40, Math.abs(s.heightM - p.seaLevelM));
        c = c.map((v) => v * (1 - wet * 0.3));
      }
      return c.map((v) => C.clamp(v, 0.012, 0.92));
    }
    const q = palette(p),
      cover = 1 - Math.exp(-Math.max(0, s.coverM) / 16),
      sediment = 1 - Math.exp(-Math.max(0, s.sedimentM) / 12);
    const fracture = C.clamp(s.structureWeight * 1.5 + s.craterRimWeight * 0.6, 0, 1),
      old = C.smooth(100, 4300, s.ageMa);
    const exposure = C.clamp(
      C.smooth(p.reliefM * 0.012, p.reliefM * 0.2, Math.max(0, s.mountainM)) * 0.7 + fracture * 0.45,
      0,
      1,
    );
    const shelter = C.smooth(0, p.reliefM * 0.1, Math.max(0, -s.valleyM));
    const mafic = C.smooth(
      Math.max(0, p.basaltFraction - 0.18),
      Math.min(1, p.basaltFraction + 0.18),
      s.mafic,
    );
    const pm = p.__scientific?.processState?.materials || null,
      scientificTint = pm
        ? [
            C.clamp(0.26 + pm.metal * 0.18 + pm.oxidation * 0.32, 0, 1),
            C.clamp(0.29 + pm.silicate * 0.18 + pm.ice * 0.42, 0, 1),
            C.clamp(0.32 + pm.ice * 0.5 + pm.volatile * 0.12, 0, 1),
          ]
        : null;
    let bed = mix(q.rock, q.grains, mafic * 0.5),
      fines = mix(q.dust, q.grains, mafic * 0.18 + old * 0.09);
    if (scientificTint) {
      bed = mix(bed, scientificTint, 0.18 + 0.42 * Math.max(pm.metal, pm.ice, pm.oxidation));
      fines = mix(fines, scientificTint, 0.12 + 0.28 * pm.maturity);
    }
    const scientificFines = C.clamp(s.scientificFinesPotential || 0, 0, 1),
      scientificBlocks = C.clamp(s.scientificBlockiness || 0, 0, 1),
      scientificFrost = C.clamp(s.scientificFrostPotential || 0, 0, 1);
    bed = bed.map((v) => C.clamp(v * (0.82 + scientificBlocks * 0.36), 0, 1));
    let c = mix(
      bed,
      fines,
      C.clamp(
        cover * 0.48 +
          sediment * 0.42 +
          shelter * 0.23 -
          exposure * 0.45 +
          scientificFines * 0.22 -
          scientificBlocks * 0.12,
        0,
        0.9,
      ),
    );
    c = mix(c, [0.72, 0.8, 0.86], scientificFrost * 0.42);
    const lava = C.smooth(1, Math.max(30, p.lavaThicknessM * 0.3), s.lavaM);
    if (p.material === 'silicate') c = mix(c, [0.024, 0.028, 0.033], lava * (1 - cover * 0.65));
    else {
      c = mix(q.dust, q.rock, old * 0.38 + fracture * 0.38);
      if (p.sedimentMaterial === 'organic') c = mix(c, q.dust, sediment);
    }
    const ejecta =
      C.clamp(s.craterEjectaWeight, 0, 1) * (1 - C.smooth(2000, 20000, footprint)) * (1 - cover * 0.7);
    c = mix(
      c,
      q.rock.map((v) => Math.min(0.88, v * 1.4)),
      ejecta * 0.48,
    );
    if (p.liquid === 'water' && p.volatileDepthM > 0) {
      const frost = 1 - C.smooth(246, 271, s.temperatureK);
      c = mix(c, [0.73, 0.8, 0.82], frost * 0.88);
      if (p.water && s.temperatureK > 273.15) {
        const wet = 1 - C.smooth(0, 55, Math.abs(s.heightM - p.seaLevelM));
        c = c.map((v) => v * (1 - wet * 0.3));
      }
    }
    return c.map((v) => C.clamp(v, 0.012, 0.9));
  }
  function water(p, s) {
    if (p.liquid === 'methane') return [0.045, 0.064, 0.065];
    return mix([0.012, 0.07, 0.115], [0.55, 0.67, 0.71], 1 - C.smooth(263, 273.15, s.temperatureK));
  }
  // Worker source marker (exact text required): root.PlanetSimMaterials=
  root.PlanetSimMaterials = Object.freeze({ version: '1.0', palette, color, water });
})(globalThis);
