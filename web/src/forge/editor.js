'use strict';
// T0.1 Forge3D -> Three.js Abstraktionsschicht. Editor/Scene bleiben Forge3D-eigen.
class ForgeGeometry {
  constructor(native) {
    this.native = native;
  }
  static box(x = 2, y = 2, z = 2) {
    return new ForgeGeometry(new THREE.BoxGeometry(x, y, z));
  }
}
class ForgeMaterial {
  constructor(native) {
    this.native = native;
  }
  static standard(options = {}) {
    return new ForgeMaterial(new THREE.MeshStandardMaterial(options));
  }
  static shader(options = {}) {
    return new ForgeMaterial(new THREE.ShaderMaterial(options));
  }
}
class ForgeMesh {
  constructor(geometry, material) {
    this.geometry = geometry;
    this.material = material;
    this.native = new THREE.Mesh(geometry.native, material.native);
  }
}
class ForgeTexture {
  constructor(native) {
    this.native = native;
  }
  static data(data, w, h, format = THREE.RGBAFormat, type = THREE.UnsignedByteType) {
    return new ForgeTexture(new THREE.DataTexture(data, w, h, format, type));
  }
  static data3D(data, w, h, d) {
    return new ForgeTexture(new THREE.Data3DTexture(data, w, h, d));
  }
}
class ForgeRenderTarget {
  constructor(w, h, opts = {}) {
    this.native = new THREE.WebGLRenderTarget(w, h, opts);
  }
}
class ForgeThreeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x101720);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.05, 500);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.root = new THREE.Group();
    this.root.name = 'ForgeSceneRoot';
    this.scene.add(this.root);
    this.entityMap = new Map();
    this.lightMap = new Map();
    this.lightHelperMap = new Map();
    this.renderInfrastructure = null;
    this.grid = new THREE.GridHelper(30, 30, 0x5c6878, 0x303946);
    this.scene.add(this.grid);
    this.ambient = new THREE.HemisphereLight(0x9fc8ff, 0x20242d, 0.18);
    this.scene.add(this.ambient);
  }
  colorToHex(c) {
    return new THREE.Color(c?.[0] ?? 1, c?.[1] ?? 1, c?.[2] ?? 1);
  }
  ensureEntity(entity) {
    let mesh = this.entityMap.get(entity.id);
    if (!mesh) {
      const planet = entity.entityType === 'planet';
      if (planet) {
        PlanetSimTerrainSurface.build(entity);
        mesh = PlanetLODRenderer.build(entity);
      } else {
        const geom = ForgeGeometry.box().native,
          mat = ForgeMaterial.standard({
            color: this.colorToHex(entity.color),
            metalness: 0.12,
            roughness: 0.48,
          }).native;
        mesh = new THREE.Mesh(geom, mat);
      }
      mesh.name = entity.name;
      mesh.userData.forgeId = entity.id;
      mesh.userData.forgeEntityType = entity.entityType || 'mesh';
      this.root.add(mesh);
      this.entityMap.set(entity.id, mesh);
    }
    return mesh;
  }
  ensureLight(light) {
    let native = this.lightMap.get(light.id);
    const type = light.type || 'point';
    if (native && native.userData.forgeLightType !== type) {
      this.root.remove(native);
      native.dispose?.();
      this.lightMap.delete(light.id);
      native = null;
    }
    if (!native) {
      native = type === 'spot' ? new THREE.SpotLight(0xffffff, 1) : new THREE.PointLight(0xffffff, 1);
      native.name = light.name;
      native.userData.forgeId = light.id;
      native.userData.forgeLightType = type;
      if (type === 'spot') {
        native.target = new THREE.Object3D();
        this.root.add(native.target);
      }
      this.root.add(native);
      this.lightMap.set(light.id, native);
    }
    return native;
  }
  ensureLightHelper(light, native) {
    let helper = this.lightHelperMap.get(light.id),
      type = light.type || 'point';
    if (helper && helper.userData.forgeLightType !== type) {
      this.root.remove(helper);
      helper.dispose?.();
      this.lightHelperMap.delete(light.id);
      helper = null;
    }
    if (!helper) {
      helper =
        type === 'spot'
          ? new THREE.SpotLightHelper(native, 0xffcc55)
          : new THREE.PointLightHelper(native, 0.25, 0xffcc55);
      helper.userData.forgeLightType = type;
      helper.userData.forgeId = light.id;
      this.root.add(helper);
      this.lightHelperMap.set(light.id, helper);
    }
    return helper;
  }
  syncScene(forgeScene) {
    const live = new Set();
    for (const e of [...forgeScene.objects, ...(forgeScene.planets || [])]) {
      live.add(e.id);
      const m = this.ensureEntity(e);
      m.name = e.name;
      m.position.set(...e.position);
      m.rotation.set(...e.rotation.map((v) => THREE.MathUtils.degToRad(v)), 'XYZ');
      m.scale.set(...e.scale);
      m.visible = e.visible !== false;
      m.castShadow = e.castShadow !== false;
      m.receiveShadow = true;
      if (e.entityType !== 'planet') {
        m.material.color.setRGB(e.color[0], e.color[1], e.color[2]);
        m.material.metalness = Math.max(0, Math.min(1, e.metallic ?? 0.1));
        m.material.roughness = Math.max(0.02, Math.min(1, e.roughness ?? 0.5));
        const em = e.emissive || [0, 0, 0];
        m.material.emissive.setRGB(em[0], em[1], em[2]);
        m.material.emissiveIntensity = Math.max(0, e.emissiveIntensity ?? 0);
        m.material.needsUpdate = true;
      }
    }
    for (const [id, m] of this.entityMap)
      if (!live.has(id)) {
        this.root.remove(m);
        if (m.userData?.forgeEntityType === 'planetLODRepresentation') PlanetLODRenderer.dispose(m);
        else {
          m.geometry?.dispose();
          m.material?.dispose();
        }
        this.entityMap.delete(id);
      }
    const lightLive = new Set();
    for (const l of forgeScene.lights || []) {
      lightLive.add(l.id);
      const n = this.ensureLight(l);
      n.name = l.name;
      n.position.set(...l.position);
      n.visible = l.enabled !== false;
      const c = l.useTemperature ? kelvinRgb(l.temperature) : l.color;
      n.color.setRGB(c[0], c[1], c[2]);
      n.intensity = Math.max(0, l.intensity ?? 1);
      n.distance = Math.max(0.1, l.radius ?? 8);
      n.decay = l.falloff === 'linear' ? 1 : 2;
      n.castShadow = !!l.castShadow;
      if (n.shadow) {
        n.shadow.mapSize.width = 512;
        n.shadow.mapSize.height = 512;
        n.shadow.bias = -0.0005;
        n.shadow.normalBias = 0.02;
      }
      if (n.isSpotLight) {
        n.angle = THREE.MathUtils.degToRad(Math.max(1, l.outerCone || 35));
        const inner = Math.max(0, Math.min(l.innerCone || 22, (l.outerCone || 35) - 0.1));
        n.penumbra = Math.max(0, Math.min(1, 1 - inner / Math.max(1, l.outerCone || 35)));
        const dir = lightDirection(l),
          rr = l.rotation || [0, 0, 0];
        n.rotation.set(
          THREE.MathUtils.degToRad(rr[0]),
          THREE.MathUtils.degToRad(rr[1]),
          THREE.MathUtils.degToRad(rr[2]),
          'XYZ',
        );
        const aim = Math.max(2, l.radius || 8);
        n.target.position.set(
          l.position[0] + dir[0] * aim,
          l.position[1] + dir[1] * aim,
          l.position[2] + dir[2] * aim,
        );
        n.target.updateMatrixWorld(true);
      }
      if ('radius' in n) n.radius = Math.max(0, l.sourceRadius || 0);
      const helper = this.ensureLightHelper(l, n);
      helper.visible = forgeScene.selectedId === l.id;
      helper.update?.();
    }
    for (const [id, l] of this.lightMap)
      if (!lightLive.has(id)) {
        if (l.isSpotLight && l.target) this.root.remove(l.target);
        this.root.remove(l);
        this.lightMap.delete(id);
        const h = this.lightHelperMap.get(id);
        if (h) {
          this.root.remove(h);
          h.dispose?.();
          this.lightHelperMap.delete(id);
        }
      }
  }
  initRenderInfrastructure() {
    if (!this.renderInfrastructure) {
      this.renderInfrastructure = new ForgeRenderInfrastructure(this.renderer);
      this.renderInfrastructure.attachPreview(this.scene);
    }
    return this.renderInfrastructure;
  }
  getNativeObject(id) {
    return this.entityMap.get(id) || this.lightMap.get(id) || null;
  }
  syncSelectedFromNative(forgeScene) {
    const o =
      forgeScene.objects.find((x) => x.id === forgeScene.selectedId) ||
      (forgeScene.planets || []).find((x) => x.id === forgeScene.selectedId) ||
      forgeScene.lights.find((x) => x.id === forgeScene.selectedId);
    const n = this.getNativeObject(forgeScene.selectedId);
    if (!o || !n) return false;
    o.position = [n.position.x, n.position.y, n.position.z];
    if (o.intensity === undefined) {
      o.rotation = [
        THREE.MathUtils.radToDeg(n.rotation.x),
        THREE.MathUtils.radToDeg(n.rotation.y),
        THREE.MathUtils.radToDeg(n.rotation.z),
      ];
      o.scale = [n.scale.x, n.scale.y, n.scale.z];
      o.model = M4.transform(o.position, o.scale, o.rotation);
    } else if (n.isSpotLight) {
      const d = new THREE.Vector3().subVectors(n.target.position, n.position).normalize(),
        r = directionToRotation([d.x, d.y, d.z]);
      o.rotation = r;
    }
    return true;
  }
  syncEditorCamera(editorCamera) {
    const p = editorCamera.position,
      t = editorCamera.target;
    this.camera.position.set(p[0], p[1], p[2]);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(t[0], t[1], t[2]);
    this.camera.updateMatrixWorld();
  }
  render(editorCamera, forgeScene) {
    const r = this.canvas.getBoundingClientRect(),
      d = Math.min(devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(d);
    this.renderer.setSize(Math.max(1, r.width), Math.max(1, r.height), false);
    this.camera.aspect = Math.max(0.01, r.width / Math.max(1, r.height));
    this.camera.updateProjectionMatrix();
    this.syncEditorCamera(editorCamera);
    this.syncScene(forgeScene);
    for (const p of forgeScene.planets || []) {
      const g = this.entityMap.get(p.id);
      if (g?.userData?.forgeEntityType === 'planetLODRepresentation') {
        PlanetLODRenderer.updateSun(g, p);
        PlanetLODRenderer.update(g, p, this.camera);
      }
    }
    if (this.renderInfrastructure) this.renderInfrastructure.renderOffscreen(performance.now());
    this.renderer.render(this.scene, this.camera);
  }
  dispose() {
    this.renderInfrastructure?.dispose();
    for (const m of this.entityMap.values()) {
      if (m.userData?.forgeEntityType === 'planetLODRepresentation') PlanetLODRenderer.dispose(m);
      else {
        m.geometry?.dispose();
        m.material?.dispose();
      }
    }
    this.renderer.dispose();
  }
}
class ForgeRenderInfrastructure {
  constructor(renderer) {
    this.renderer = renderer;
    this.ready = false;
    this.previewScene = new THREE.Scene();
    this.previewCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    this.previewCamera.position.z = 1;
    this.dataTexture = this.makeDataTexture();
    this.data3DTexture = this.makeData3DTexture();
    this.shaderMaterial = this.makeShaderMaterial();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.shaderMaterial);
    this.previewScene.add(this.quad);
    this.target = new ForgeRenderTarget(256, 256, { depthBuffer: false });
    this.ready = true;
  }
  makeDataTexture() {
    const data = new Uint8Array([255, 68, 52, 255, 42, 150, 255, 255, 62, 220, 120, 255, 255, 202, 55, 255]);
    const t = ForgeTexture.data(data, 2, 2);
    t.native.needsUpdate = true;
    t.native.magFilter = THREE.NearestFilter;
    t.native.minFilter = THREE.NearestFilter;
    t.native.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  makeData3DTexture() {
    const n = 8,
      data = new Uint8Array(n * n * n);
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const dx = x - (n - 1) / 2,
            dy = y - (n - 1) / 2,
            dz = z - (n - 1) / 2,
            r = Math.sqrt(dx * dx + dy * dy + dz * dz);
          data[x + y * n + z * n * n] = Math.max(0, Math.min(255, 255 - r * 52));
        }
    const t = ForgeTexture.data3D(data, n, n, n);
    t.native.format = THREE.RedFormat;
    t.native.type = THREE.UnsignedByteType;
    t.native.minFilter = THREE.LinearFilter;
    t.native.magFilter = THREE.LinearFilter;
    t.native.unpackAlignment = 1;
    t.native.needsUpdate = true;
    return t;
  }
  makeShaderMaterial() {
    return ForgeMaterial.shader({
      uniforms: {
        map2D: { value: this.dataTexture.native },
        volume: { value: this.data3DTexture.native },
        time: { value: 0 },
      },
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}`,
      fragmentShader: `precision highp float;precision highp sampler3D;varying vec2 vUv;uniform sampler2D map2D;uniform sampler3D volume;uniform float time;void main(){vec3 base=texture2D(map2D,vUv).rgb;float z=.5+.25*sin(time);float density=texture(volume,vec3(vUv,z)).r;gl_FragColor=vec4(base*(.35+.9*density),1.0);}`,
    }).native;
  }
  renderOffscreen(time) {
    this.shaderMaterial.uniforms.time.value = time * 0.001;
    const old = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target.native);
    this.renderer.clear();
    this.renderer.render(this.previewScene, this.previewCamera);
    this.renderer.setRenderTarget(old);
  }
  attachPreview(scene) {
    if (this.previewMesh) return;
    const mat = new THREE.MeshBasicMaterial({ map: this.target.native.texture, toneMapped: false });
    this.previewMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), mat);
    this.previewMesh.position.set(-2.6, 1.2, -1.2);
    this.previewMesh.rotation.y = 0.35;
    this.previewMesh.name = 'T0.8 RenderTarget Preview';
    scene.add(this.previewMesh);
  }
  dispose() {
    this.dataTexture.native.dispose();
    this.data3DTexture.native.dispose();
    this.shaderMaterial.dispose();
    this.quad.geometry.dispose();
    this.target.native.dispose();
    this.previewMesh?.geometry.dispose();
    this.previewMesh?.material.dispose();
  }
}
class ForgePlanetSystem {
  constructor() {
    this.core = globalThis.PlanetSim3Core;
    this.instances = new Map();
    this.ready = !!(this.core && this.core.createPlanet && this.core.generateProfile);
  }
  getTypes() {
    return this.ready
      ? Object.entries(this.core.types || {}).map(([id, v]) => ({ id, name: v.name || id }))
      : [];
  }
  createProfile(seed = 240923, type = 'arid') {
    if (!this.ready) throw Error('PlanetSim3Core nicht verfügbar');
    return this.core.generateProfile(seed, type);
  }
  createPlanetAsset({ id = 'planet-earthlike', seed = 240923, type = 'arid' } = {}) {
    const profile = this.createProfile(seed, type),
      planet = this.core.createPlanet(profile),
      asset = {
        id,
        type: 'PlanetAsset',
        provider: 'PlanetSim3Core',
        coreVersion: this.core.version,
        seed,
        planetType: type,
        profile,
        planet,
      };
    this.instances.set(id, asset);
    return asset;
  }
  sampleDirection(id, direction) {
    const a = this.instances.get(id);
    if (!a) throw Error('Planet Asset nicht gefunden');
    const d = new THREE.Vector3(...direction).normalize();
    return a.planet.sample([d.x, d.y, d.z]);
  }
  sampleLatLon(id, latDeg, lonDeg) {
    const lat = THREE.MathUtils.degToRad(Math.max(-90, Math.min(90, Number(latDeg) || 0))),
      lon = THREE.MathUtils.degToRad((((((Number(lonDeg) || 0) + 180) % 360) + 360) % 360) - 180),
      cl = Math.cos(lat);
    return this.sampleDirection(id, [cl * Math.cos(lon), Math.sin(lat), cl * Math.sin(lon)]);
  }
  surfacePoint(id, latDeg, lonDeg, displayRadius = PlanetMeshBuilder?.displayRadius || 3) {
    const sample = this.sampleLatLon(id, latDeg, lonDeg),
      a = this.instances.get(id),
      h = PlanetMeshBuilder.height(sample),
      rel = Math.max(1, a?.profile?.reliefM || 1),
      offset = Math.max(-0.16, Math.min(0.16, (h / rel) * 0.14)),
      lat = THREE.MathUtils.degToRad(Number(latDeg) || 0),
      lon = THREE.MathUtils.degToRad(Number(lonDeg) || 0),
      r = displayRadius * (1 + offset),
      cl = Math.cos(lat);
    return {
      sample,
      heightM: h,
      position: [cl * Math.cos(lon) * r, Math.sin(lat) * r, cl * Math.sin(lon) * r],
    };
  }
  regenerate(id, seed, type) {
    if (!this.instances.has(id)) throw Error('Planet Asset nicht gefunden');
    return this.createPlanetAsset({ id, seed, type });
  }
  dispose(id) {
    this.instances.delete(id);
  }
}
const PlanetBridge = new ForgePlanetSystem();
const PlanetCubeSphere = {
  faces: ['px', 'nx', 'py', 'ny', 'pz', 'nz'],
  direction(face, u, v, target = new THREE.Vector3()) {
    switch (face) {
      case 'px':
        target.set(1, v, -u);
        break;
      case 'nx':
        target.set(-1, v, u);
        break;
      case 'py':
        target.set(u, 1, -v);
        break;
      case 'ny':
        target.set(u, -1, v);
        break;
      case 'pz':
        target.set(u, v, 1);
        break;
      default:
        target.set(-u, v, -1);
        break;
    }
    return target.normalize();
  },
};

/*
 * P3.4 TERRAIN OWNERSHIP
 * ----------------------
 * PlanetSim owns the terrain form. It evaluates geology exactly once into an
 * immutable, camera-independent surface model. Quadtree and LOD code may read
 * positions and normals from this model, but may not call PlanetSim sampling,
 * height conversion, relief shaping or terrain-generation functions.
 */
const PlanetSimTerrainSurface = {
  states: new Map(),
  revisionSerial: 0,
  displayRadius: 3,
  // The shared field is deliberately denser than the render patches. 192 made
  // the bilinear cell footprint visible at close planetary camera distances.
  resolution: 384,

  key(entity) {
    return entity.planetAssetId || entity.id;
  },
  height(sample) {
    for (const key of ['elevationM', 'heightM', 'surfaceElevationM', 'elevation', 'height']) {
      if (Number.isFinite(sample?.[key])) return sample[key];
    }
    return 0;
  },
  source(entity) {
    return PlanetBridge.instances.get(entity.planetAssetId) || null;
  },
  sampleSource(source, entity, direction) {
    if (source?.planet?.sample) return source.planet.sample([direction.x, direction.y, direction.z]);
    return PlanetBridge.sampleDirection(entity.planetAssetId, [direction.x, direction.y, direction.z]);
  },
  build(entity) {
    const id = this.key(entity),
      source = this.source(entity),
      old = this.states.get(id);
    if (old && old.source === source && old.ready) return old;

    const resolution = this.resolution,
      size = resolution + 1;
    const relief = Math.max(1, Number(source?.profile?.reliefM) || 1);
    const state = {
      id,
      source,
      revision: ++this.revisionSerial,
      resolution,
      size,
      relief,
      owner: 'PlanetSim',
      terrainOwner: 'PlanetSimTerrainSurface',
      cameraIndependent: true,
      lodIndependent: true,
      ready: false,
      faces: new Map(),
      minHeightM: Infinity,
      maxHeightM: -Infinity,
      createdAt: performance.now(),
    };

    const direction = new THREE.Vector3();
    for (const face of PlanetCubeSphere.faces) {
      const heights = new Float32Array(size * size);
      const positions = new Float32Array(size * size * 3);
      const normals = new Float32Array(size * size * 3);
      for (let y = 0; y < size; y++) {
        const v = -1 + (2 * y) / resolution;
        for (let x = 0; x < size; x++) {
          const u = -1 + (2 * x) / resolution,
            index = y * size + x,
            p = index * 3;
          PlanetCubeSphere.direction(face, u, v, direction);
          const sample = this.sampleSource(source, entity, direction);
          const height = this.height(sample);
          const radius = this.displayRadius * (1 + Math.max(-0.16, Math.min(0.16, (height / relief) * 0.14)));
          heights[index] = height;
          positions[p] = direction.x * radius;
          positions[p + 1] = direction.y * radius;
          positions[p + 2] = direction.z * radius;
          state.minHeightM = Math.min(state.minHeightM, height);
          state.maxHeightM = Math.max(state.maxHeightM, height);
        }
      }
      state.faces.set(face, { face, heights, positions, normals });
    }

    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      c = new THREE.Vector3(),
      d = new THREE.Vector3();
    const tangentU = new THREE.Vector3(),
      tangentV = new THREE.Vector3(),
      normal = new THREE.Vector3(),
      up = new THREE.Vector3();
    for (const face of PlanetCubeSphere.faces) {
      const field = state.faces.get(face),
        positions = field.positions,
        normals = field.normals;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const xl = Math.max(0, x - 1),
            xr = Math.min(resolution, x + 1),
            yb = Math.max(0, y - 1),
            yt = Math.min(resolution, y + 1);
          a.fromArray(positions, (y * size + xl) * 3);
          b.fromArray(positions, (y * size + xr) * 3);
          c.fromArray(positions, (yb * size + x) * 3);
          d.fromArray(positions, (yt * size + x) * 3);
          tangentU.subVectors(b, a);
          tangentV.subVectors(d, c);
          normal.crossVectors(tangentU, tangentV).normalize();
          up.fromArray(positions, (y * size + x) * 3).normalize();
          if (normal.dot(up) < 0) normal.negate();
          normal.toArray(normals, (y * size + x) * 3);
        }
    }

    state.ready = true;
    state.buildMilliseconds = performance.now() - state.createdAt;
    this.states.set(id, state);
    return state;
  },
  get(entity) {
    const state = this.states.get(this.key(entity));
    if (!state?.ready) throw new Error('PlanetSim terrain surface is not built');
    return state;
  },
  interpolate(array, state, u, v, target) {
    // Bicubic Catmull-Rom interpolation removes the visible cell boundaries
    // produced by bilinear interpolation of the finite PlanetSim surface field.
    // It only reconstructs the already-published field; it never resamples or
    // regenerates PlanetSim geology during LOD updates.
    const resolution = state.resolution,
      size = state.size;
    const px = Math.max(0, Math.min(resolution, (u + 1) * 0.5 * resolution));
    const py = Math.max(0, Math.min(resolution, (v + 1) * 0.5 * resolution));
    const x = Math.floor(px),
      y = Math.floor(py),
      tx = px - x,
      ty = py - y;
    const at = (ix, iy, c) =>
      array[(Math.max(0, Math.min(resolution, iy)) * size + Math.max(0, Math.min(resolution, ix))) * 3 + c];
    const cubic = (p0, p1, p2, p3, t) =>
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
    const out = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const r0 = cubic(at(x - 1, y - 1, c), at(x, y - 1, c), at(x + 1, y - 1, c), at(x + 2, y - 1, c), tx);
      const r1 = cubic(at(x - 1, y, c), at(x, y, c), at(x + 1, y, c), at(x + 2, y, c), tx);
      const r2 = cubic(at(x - 1, y + 1, c), at(x, y + 1, c), at(x + 1, y + 1, c), at(x + 2, y + 1, c), tx);
      const r3 = cubic(at(x - 1, y + 2, c), at(x, y + 2, c), at(x + 1, y + 2, c), at(x + 2, y + 2, c), tx);
      out[c] = cubic(r0, r1, r2, r3, ty);
    }
    return target.set(out[0], out[1], out[2]);
  },
  vertex(entity, face, u, v, position, normal) {
    const state = this.get(entity),
      field = state.faces.get(face);
    this.interpolate(field.positions, state, u, v, position);
    this.interpolate(field.normals, state, u, v, normal).normalize();
    return { position, normal };
  },
  invalidate(entity) {
    const id = this.key(entity);
    this.states.delete(id);
    ChunkGeometryCache.invalidatePlanet(id);
  },
  stats(entity) {
    const state = this.states.get(this.key(entity));
    return state
      ? {
          id: state.id,
          revision: state.revision,
          source: 'PlanetSimTerrainSurface',
          terrainOwner: 'PlanetSim',
          cameraIndependent: true,
          lodIndependent: true,
          resolution: state.resolution,
          ready: state.ready,
          buildMilliseconds: state.buildMilliseconds,
          minHeightM: state.minHeightM,
          maxHeightM: state.maxHeightM,
        }
      : { ready: false };
  },
};

const PlanetMeshBuilder = {
  displayRadius: 3,
  segments: 48,
  height(sample) {
    return PlanetSimTerrainSurface.height(sample);
  },
  build(entity) {
    const surface = PlanetSimTerrainSurface.build(entity);
    const geometry = new THREE.SphereGeometry(this.displayRadius, this.segments, 24);
    const positions = geometry.attributes.position,
      position = new THREE.Vector3(),
      normal = new THREE.Vector3();
    for (let i = 0; i < positions.count; i++) {
      position.fromBufferAttribute(positions, i).normalize();
      const ax = Math.abs(position.x),
        ay = Math.abs(position.y),
        az = Math.abs(position.z);
      let face, u, v;
      if (ax >= ay && ax >= az) {
        if (position.x >= 0) {
          face = 'px';
          u = -position.z / ax;
          v = position.y / ax;
        } else {
          face = 'nx';
          u = position.z / ax;
          v = position.y / ax;
        }
      } else if (ay >= ax && ay >= az) {
        if (position.y >= 0) {
          face = 'py';
          u = position.x / ay;
          v = -position.z / ay;
        } else {
          face = 'ny';
          u = position.x / ay;
          v = position.z / ay;
        }
      } else {
        if (position.z >= 0) {
          face = 'pz';
          u = position.x / az;
          v = position.y / az;
        } else {
          face = 'nz';
          u = -position.x / az;
          v = position.y / az;
        }
      }
      PlanetSimTerrainSurface.vertex(entity, face, u, v, position, normal);
      positions.setXYZ(i, position.x, position.y, position.z);
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    geometry.userData = {
      forgePlanet: true,
      terrainOwner: 'PlanetSim',
      representation: 'legacy-preview',
      surfaceRevision: surface.revision,
      minHeightM: surface.minHeightM,
      maxHeightM: surface.maxHeightM,
      segments: this.segments,
    };
    return geometry;
  },
};

const PlanetSimSurfaceState = {
  // Read-only access for the renderer: never build or regenerate terrain here.
  // The field is created explicitly before PlanetLODRenderer.build(); LOD updates
  // may only read the already-published surface revision.
  ensure(entity) {
    return PlanetSimTerrainSurface.get(entity);
  },
  sample() {
    throw new Error('LOD terrain sampling removed: use PlanetSimTerrainSurface.vertex()');
  },
  invalidate(entity) {
    PlanetSimTerrainSurface.invalidate(entity);
  },
  stats(entity) {
    return PlanetSimTerrainSurface.stats(entity);
  },
  audit(entity) {
    const state = PlanetSimTerrainSurface.get(entity);
    return { revisionStable: true, sampleStable: true, revision: state.revision, terrainOwner: 'PlanetSim' };
  },
};

const ChunkGeometryCache = {
  entries: new Map(),
  planetKey(entity) {
    return entity.planetAssetId || entity.id;
  },
  key(entity, node) {
    const state = PlanetSimTerrainSurface.get(entity);
    return (
      this.planetKey(entity) +
      '@' +
      state.revision +
      ':representation:' +
      node.face +
      ':' +
      node.depth +
      ':' +
      node.x +
      ':' +
      node.y
    );
  },
  get(entity, node, builder) {
    const key = this.key(entity, node);
    let geometry = this.entries.get(key);
    if (!geometry) {
      geometry = builder();
      geometry.userData.chunkGeometryCacheKey = key;
      geometry.userData.surfaceRevision = PlanetSimTerrainSurface.get(entity).revision;
      this.entries.set(key, geometry);
    }
    return geometry;
  },
  invalidatePlanet(id) {
    const prefix = id + '@';
    for (const [key, geometry] of this.entries)
      if (key.startsWith(prefix)) {
        geometry.dispose();
        this.entries.delete(key);
      }
  },
  stats(entity) {
    const prefix = this.planetKey(entity) + '@';
    let count = 0;
    for (const key of this.entries.keys()) if (key.startsWith(prefix)) count++;
    return { entries: count, owner: 'SimViewerRepresentationCache', surfaceOwner: 'PlanetSim' };
  },
};
const PlanetTerrainOwnership = {
  assertSurface(entity) {
    const state = PlanetSimTerrainSurface.get(entity);
    if (!state.ready || state.terrainOwner !== 'PlanetSimTerrainSurface')
      throw new Error('PlanetSim must own terrain before LOD representation');
    return state;
  },
  assertLODContract(renderer) {
    if (
      typeof renderer.sampleSource === 'function' ||
      typeof renderer.height === 'function' ||
      typeof renderer.surfaceRadius === 'function'
    )
      throw new Error('LOD renderer contains terrain-generation responsibility');
    return true;
  },
};

const PlanetLODRenderer = {
  displayRadius: 3,
  patchSegments: 24,
  maxDepth: 4,
  skirtDepth: 0.018,
  splitFactor: 8.5,
  mergeFactor: 10.5,
  maxLeaves: 180,
  maxSplitsPerFrame: 3,
  maxMergesPerFrame: 8,
  horizonMargin: 0.16,
  cullMergeDepth: 1,
  splitQueue: [],
  edgeIndexCache: new Map(),
  faces: PlanetCubeSphere.faces,
  dir(face, u, v) {
    return PlanetCubeSphere.direction(face, u, v);
  },
  material(entity) {
    const c = entity.planetSurfaceColor || [0.33, 0.48, 0.32],
      m = new THREE.ShaderMaterial({
        extensions: { derivatives: true },
        uniforms: {
          uBaseColor: { value: new THREE.Color(c[0], c[1], c[2]) },
          uSunDir: { value: new THREE.Vector3(0.45, 0.3, 0.84).normalize() },
          uSunColor: { value: new THREE.Color(1, 0.93, 0.78) },
          uSunIntensity: { value: 1.18 },
          uAmbient: { value: 0.14 },
          uTerminator: { value: 0.11 },
          uTerrainNormalStrength: { value: 0.62 },
          uBounceStrength: { value: 0.16 },
        },
        vertexShader: `varying vec3 vLocalPosition;void main(){vLocalPosition=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
        fragmentShader: `#extension GL_OES_standard_derivatives : enable
uniform vec3 uBaseColor;uniform vec3 uSunDir;uniform vec3 uSunColor;uniform float uSunIntensity;uniform float uAmbient;uniform float uTerminator;uniform float uTerrainNormalStrength;uniform float uBounceStrength;varying vec3 vLocalPosition;void main(){vec3 radialNormal=normalize(vLocalPosition);vec3 dx=dFdx(vLocalPosition),dy=dFdy(vLocalPosition);vec3 terrainNormal=normalize(cross(dx,dy));if(dot(terrainNormal,radialNormal)<0.0)terrainNormal=-terrainNormal;vec3 lightingNormal=normalize(mix(radialNormal,terrainNormal,uTerrainNormalStrength));vec3 lightDir=normalize(uSunDir);float ndl=dot(lightingNormal,lightDir);float planetNdl=dot(radialNormal,lightDir);float daylight=smoothstep(-uTerminator,uTerminator,planetNdl);float diffuse=max(ndl,0.0)*daylight;float skyVisibility=.35+.65*max(radialNormal.y*.5+.5,0.0);float bounce=max(dot(lightingNormal,-lightDir),0.0)*uBounceStrength*(1.0-daylight*.72);vec3 ambientLight=uBaseColor*uAmbient*skyVisibility;vec3 directLight=uBaseColor*uSunColor*diffuse*uSunIntensity;vec3 bounceLight=uBaseColor*uSunColor*bounce*uAmbient;vec3 lit=ambientLight+directLight+bounceLight;lit=lit/(lit+vec3(1.0));lit=pow(lit,vec3(.92));gl_FragColor=vec4(lit,1.0);}`,
      });
    m.side = THREE.DoubleSide;
    m.userData.planetSimSun = true;
    m.userData.terrainLighting = 'PlanetSim-v2';
    return m;
  },
  sunDirection(entity) {
    const a = PlanetBridge.instances.get(entity.planetAssetId),
      p = a?.profile || {};
    let tilt = Number(p.axialTiltDeg ?? p.axialTilt ?? 23.4),
      phase = Number(entity.planetSunPhase ?? 0);
    tilt = THREE.MathUtils.degToRad(tilt);
    phase = THREE.MathUtils.degToRad(phase);
    return new THREE.Vector3(
      Math.cos(phase) * Math.cos(tilt),
      Math.sin(tilt),
      Math.sin(phase) * Math.cos(tilt),
    ).normalize();
  },
  sunColor(entity) {
    const a = PlanetBridge.instances.get(entity.planetAssetId),
      t = Number(a?.profile?.temperatureK ?? a?.profile?.surfaceTemperatureK ?? 288);
    const warm = Math.max(0, Math.min(1, (330 - t) / 180));
    return new THREE.Color(1, 0.93 - 0.08 * warm, 0.78 - 0.13 * warm);
  },
  lightingParameters(entity) {
    const state = window.__planetSimLightingState || {},
      physical = this.sunColor(entity),
      custom = typeof state.sunColor === 'string' ? new THREE.Color(state.sunColor) : physical;
    return {
      intensity: Math.max(0, Number(state.sunIntensity ?? 1.18)),
      ambient: Math.max(0.02, Number(state.ambientIntensity ?? 1) * 0.14),
      terminator: 0.11,
      normalStrength: 0.62,
      bounce: 0.16,
      color: state.mode === 'custom' ? custom : physical,
      sunAngleDeg: Number(state.sunAngleDeg ?? entity.planetSunPhase ?? 0),
    };
  },
  updateSun(group, entity) {
    const lp = this.lightingParameters(entity),
      oldPhase = entity.planetSunPhase;
    entity.planetSunPhase = lp.sunAngleDeg;
    const dir = this.sunDirection(entity);
    entity.planetSunPhase = oldPhase;
    group.traverse((o) => {
      if (o.isMesh && o.material?.userData?.planetSimSun) {
        const u = o.material.uniforms;
        u.uSunDir.value.copy(dir);
        u.uSunColor.value.copy(lp.color);
        u.uSunIntensity.value = lp.intensity;
        u.uAmbient.value = lp.ambient;
        u.uTerminator.value = lp.terminator;
        u.uTerrainNormalStrength.value = lp.normalStrength;
        u.uBounceStrength.value = lp.bounce;
      }
    });
    group.userData.sunDirection = [dir.x, dir.y, dir.z];
    group.userData.terrainLightingV2 = {
      source: 'PlanetSim lighting:state',
      sunIntensity: lp.intensity,
      ambient: lp.ambient,
      sunAngleDeg: lp.sunAngleDeg,
      mode: (window.__planetSimLightingState || {}).mode || 'physical',
    };
    return dir;
  },
  representationGeometry(entity, node) {
    const n = this.patchSegments,
      positions = [],
      normals = [],
      indices = [];
    const position = new THREE.Vector3(),
      normal = new THREE.Vector3();
    for (let y = 0; y <= n; y++)
      for (let x = 0; x <= n; x++) {
        const u = node.u0 + ((node.u1 - node.u0) * x) / n,
          v = node.v0 + ((node.v1 - node.v0) * y) / n;
        PlanetSimTerrainSurface.vertex(entity, node.face, u, v, position, normal);
        positions.push(position.x, position.y, position.z);
        normals.push(normal.x, normal.y, normal.z);
      }
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const a = y * (n + 1) + x,
          b = a + 1,
          c = a + n + 1,
          d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    geometry.userData = {
      basePositions: new Float32Array(positions),
      surfaceVertexCount: (n + 1) * (n + 1),
      stitchMask: 'strict-read-only',
      forgePlanetChunk: true,
      face: node.face,
      depth: node.depth,
      x: node.x,
      y: node.y,
      segments: n,
      surfaceFieldId: entity.planetAssetId || entity.id,
      lodRole: 'gpu-representation-only',
      terrainOwner: 'PlanetSim',
      lodOwner: 'PlanetLODRenderer',
      terrainGeneration: false,
      representationOperations: [
        'select-detail',
        'subdivide-representation',
        'triangulate-representation',
        'cull-representation',
      ],
      chunkSeam: 'edge-index-topology',
      surfaceVerticesMutable: false,
      edgeTopologyMask: 0,
      edgeTopologyKey: 'L1R1B1T1',
    };
    return geometry;
  },
  makeNode(entity, face, depth, x, y, u0, u1, v0, v1) {
    const node = { face, depth, x, y, u0, u1, v0, v1, children: null, mesh: null };
    const geometry = ChunkGeometryCache.get(entity, node, () => this.representationGeometry(entity, node));
    node.mesh = new THREE.Mesh(geometry, this.material(entity));
    node.mesh.name = entity.name + ' ' + face + ' L' + depth + ' ' + x + ',' + y;
    node.mesh.userData.forgeId = entity.id;
    node.mesh.userData.forgeEntityType = 'planetChunk';
    node.mesh.userData.planetNode = node;
    node.mesh.castShadow = false;
    node.mesh.receiveShadow = false;
    return node;
  },
  centerDirection(node) {
    return this.dir(node.face, (node.u0 + node.u1) / 2, (node.v0 + node.v1) / 2);
  },
  centerWorld(group, node) {
    const d = this.centerDirection(node),
      local = d.multiplyScalar(this.displayRadius),
      world = local.applyMatrix4(group.matrixWorld);
    return world;
  },
  nodeDistance(group, node, camera) {
    return camera.position.distanceTo(this.centerWorld(group, node));
  },
  threshold(node) {
    return this.splitFactor * Math.pow(0.5, node.depth);
  },
  shouldSplit(group, node, camera) {
    return node.depth < this.maxDepth && this.nodeDistance(group, node, camera) < this.threshold(node);
  },
  split(group, node, entity) {
    if (node.children) return;
    const um = (node.u0 + node.u1) / 2,
      vm = (node.v0 + node.v1) / 2,
      d = node.depth + 1,
      x = node.x * 2,
      y = node.y * 2,
      spec = [
        [x, y, node.u0, um, node.v0, vm],
        [x + 1, y, um, node.u1, node.v0, vm],
        [x, y + 1, node.u0, um, vm, node.v1],
        [x + 1, y + 1, um, node.u1, vm, node.v1],
      ];
    const next = spec.map((a) => this.makeNode(entity, node.face, d, a[0], a[1], a[2], a[3], a[4], a[5]));
    for (const c of next) {
      c.mesh.visible = false;
      group.add(c.mesh);
    }
    const ready =
      next.length === 4 &&
      next.every(
        (c) =>
          c.mesh &&
          c.mesh.geometry &&
          c.mesh.geometry.getAttribute('position') &&
          c.mesh.geometry.getAttribute('normal'),
      );
    if (!ready) {
      for (const c of next) this.clearNode(group, c);
      return;
    }
    node.children = next;
    node.mesh.visible = false;
    for (const c of next) c.mesh.visible = true;
  },
  clearNode(group, node) {
    if (node.children) {
      for (const c of node.children) this.clearNode(group, c);
      node.children = null;
    }
    if (node.mesh?.parent === group) group.remove(node.mesh);
    node.mesh?.material?.dispose();
  },
  merge(group, node) {
    if (!node.children) return;
    for (const c of node.children) this.clearNode(group, c);
    node.children = null;
    node.mesh.visible = true;
  },
  nodeAngularRadius(node) {
    const size = Math.max(node.u1 - node.u0, node.v1 - node.v0);
    return Math.min(0.95, size * 0.48);
  },
  nodeWorldSphere(group, node) {
    const center = this.centerWorld(group, node),
      depthScale = Math.pow(0.5, node.depth),
      radius = Math.max(0.11, this.displayRadius * 1.18 * depthScale);
    return new THREE.Sphere(center, radius);
  },
  horizonVisible(group, node, camera) {
    const planet = new THREE.Vector3();
    group.getWorldPosition(planet);
    const camVec = new THREE.Vector3().subVectors(camera.position, planet),
      dist = camVec.length();
    if (dist <= this.displayRadius * 1.03) return true;
    const camDir = camVec.normalize(),
      dir = this.centerDirection(node),
      horizon = this.displayRadius / dist,
      margin = this.horizonMargin + this.nodeAngularRadius(node);
    return dir.dot(camDir) > horizon - margin;
  },
  frustumVisible(group, node, frustum) {
    return frustum.intersectsSphere(this.nodeWorldSphere(group, node));
  },
  visibility(group, node, camera, frustum) {
    const horizon = this.horizonVisible(group, node, camera),
      frustumOk = this.frustumVisible(group, node, frustum);
    return { visible: horizon && frustumOk, horizon, frustum: frustumOk };
  },
  setNodeVisible(node, visible) {
    if (node.children) {
      for (const c of node.children) this.setNodeVisible(c, visible);
    } else if (node.mesh) node.mesh.visible = visible;
  },
  collect(group, node, entity, camera, frustum, stats, ops) {
    stats.nodes++;
    const vis = this.visibility(group, node, camera, frustum);
    if (!vis.visible) {
      stats.culled++;
      if (!vis.horizon) stats.horizonCulled++;
      if (!vis.frustum) stats.frustumCulled++;
      this.setNodeVisible(node, false);
      if (node.children && node.depth >= this.cullMergeDepth)
        ops.merges.push({ node, distance: Infinity, culled: true });
      else this.countLeavesVisible(node, stats, false);
      return;
    }
    stats.visibleNodes++;
    const dist = this.nodeDistance(group, node, camera),
      want = this.shouldSplit(group, node, camera);
    if (want && !node.children) {
      node.mesh.visible = true;
      ops.splits.push({ node, distance: dist });
      stats.leaves++;
      stats.visibleLeaves++;
      stats.maxDepth = Math.max(stats.maxDepth, node.depth);
      return;
    }
    if (node.children) {
      if (!want && dist > (this.threshold(node) * this.mergeFactor) / this.splitFactor) {
        ops.merges.push({ node, distance: dist, culled: false });
        for (const c of node.children) this.countLeavesVisible(c, stats, true);
        return;
      }
      for (const c of node.children) this.collect(group, c, entity, camera, frustum, stats, ops);
    } else {
      node.mesh.visible = true;
      stats.leaves++;
      stats.visibleLeaves++;
      stats.maxDepth = Math.max(stats.maxDepth, node.depth);
    }
  },
  countLeavesVisible(node, stats, visible) {
    stats.nodes++;
    if (node.children) {
      for (const c of node.children) this.countLeavesVisible(c, stats, visible);
    } else {
      stats.leaves++;
      if (visible) stats.visibleLeaves++;
      node.mesh.visible = visible;
      stats.maxDepth = Math.max(stats.maxDepth, node.depth);
    }
  },
  countLeaves(node, stats) {
    stats.nodes++;
    if (node.children) {
      for (const c of node.children) this.countLeaves(c, stats);
    } else {
      stats.leaves++;
      stats.maxDepth = Math.max(stats.maxDepth, node.depth);
    }
  },
  recount(group) {
    const stats = { nodes: 0, leaves: 0, maxDepth: 0 };
    for (const r of group.userData.roots) this.countLeaves(r, stats);
    return stats;
  },
  collectLeaves(node, out) {
    if (node.children) {
      for (const c of node.children) this.collectLeaves(c, out);
    } else out.push(node);
  },
  edgeNeighbor(leaves, node, edge) {
    const eps = 1e-9;
    let best = null;
    for (const other of leaves) {
      if (other === node || other.face !== node.face) continue;
      let touch = false,
        overlap = false;
      if (edge === 'left') {
        touch = Math.abs(other.u1 - node.u0) < eps;
        overlap = Math.min(other.v1, node.v1) - Math.max(other.v0, node.v0) > eps;
      } else if (edge === 'right') {
        touch = Math.abs(other.u0 - node.u1) < eps;
        overlap = Math.min(other.v1, node.v1) - Math.max(other.v0, node.v0) > eps;
      } else if (edge === 'bottom') {
        touch = Math.abs(other.v1 - node.v0) < eps;
        overlap = Math.min(other.u1, node.u1) - Math.max(other.u0, node.u0) > eps;
      } else {
        touch = Math.abs(other.v0 - node.v1) < eps;
        overlap = Math.min(other.u1, node.u1) - Math.max(other.u0, node.u0) > eps;
      }
      if (touch && overlap && (!best || other.depth < best.depth)) best = other;
    }
    return best;
  },
  edgeTopologyIndices(steps) {
    const n = this.patchSegments,
      key = 'L' + steps.left + 'R' + steps.right + 'B' + steps.bottom + 'T' + steps.top;
    if (this.edgeIndexCache.has(key)) return this.edgeIndexCache.get(key);
    const remap = (index) => {
        let x = index % (n + 1),
          y = Math.floor(index / (n + 1));
        if (x === 0 && steps.left > 1) y = Math.floor(y / steps.left) * steps.left;
        else if (x === n && steps.right > 1) y = Math.floor(y / steps.right) * steps.right;
        if (y === 0 && steps.bottom > 1) x = Math.floor(x / steps.bottom) * steps.bottom;
        else if (y === n && steps.top > 1) x = Math.floor(x / steps.top) * steps.top;
        return y * (n + 1) + x;
      },
      indices = [];
    const emit = (a, b, c) => {
      a = remap(a);
      b = remap(b);
      c = remap(c);
      if (a !== b && b !== c && c !== a) indices.push(a, b, c);
    };
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const a = y * (n + 1) + x,
          b = a + 1,
          c = a + n + 1,
          d = c + 1;
        emit(a, c, b);
        emit(b, c, d);
      }
    const typed = (n + 1) * (n + 1) > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
    this.edgeIndexCache.set(key, typed);
    return typed;
  },
  applyEdgeTopology(node, steps) {
    const g = node.mesh.geometry,
      key = 'L' + steps.left + 'R' + steps.right + 'B' + steps.bottom + 'T' + steps.top;
    if (g.userData.edgeTopologyKey === key) return;
    const data = this.edgeTopologyIndices(steps);
    g.setIndex(new THREE.BufferAttribute(data, 1));
    g.userData.edgeTopologyKey = key;
    g.userData.edgeTopologyMask =
      (steps.left > 1 ? 1 : 0) |
      (steps.right > 1 ? 2 : 0) |
      (steps.bottom > 1 ? 4 : 0) |
      (steps.top > 1 ? 8 : 0);
    g.userData.edgeSteps = { ...steps };
    g.computeBoundingSphere();
  },
  updateNeighborStitching(group, entity) {
    const leaves = [];
    for (const root of group.userData.roots) this.collectLeaves(root, leaves);
    let stitched = 0;
    for (const node of leaves) {
      const steps = { left: 1, right: 1, bottom: 1, top: 1 };
      for (const edge of ['left', 'right', 'bottom', 'top']) {
        const nb = this.edgeNeighbor(leaves, node, edge);
        if (nb && nb.depth < node.depth) {
          steps[edge] = Math.min(this.patchSegments, Math.pow(2, node.depth - nb.depth));
          stitched++;
        }
      }
      this.applyEdgeTopology(node, steps);
      const g = node.mesh.geometry,
        pos = g.getAttribute('position'),
        base = g.userData.basePositions;
      if (base && pos && !pos.array.every((v, i) => v === base[i]))
        throw Error('P3.5R10 violation: topology path changed surface positions');
    }
    group.userData.neighborStitching = {
      mode: 'edge-index-topology',
      leaves: leaves.length,
      stitchedEdges: stitched,
      extraMeshes: 0,
      mutatedSurfaceVertices: 0,
      indexVariants: this.edgeIndexCache.size,
    };
  },
  applyBudget(group, entity, ops, current) {
    let splits = 0,
      merges = 0;
    ops.merges.sort((a, b) => b.distance - a.distance);
    for (const op of ops.merges) {
      if (merges >= this.maxMergesPerFrame) break;
      this.merge(group, op.node);
      merges++;
    }
    current = this.recount(group);
    let capacity = Math.max(0, this.maxLeaves - current.leaves);
    ops.splits.sort((a, b) => a.distance - b.distance);
    for (const op of ops.splits) {
      if (splits >= this.maxSplitsPerFrame || capacity < 3) break;
      this.split(group, op.node, entity);
      splits++;
      capacity -= 3;
    }
    return { splits, merges };
  },
  build(entity) {
    const surface = PlanetTerrainOwnership.assertSurface(entity);
    PlanetTerrainOwnership.assertLODContract(this);
    const group = new THREE.Group();
    group.name = entity.name + ' LOD Representation';
    group.userData.forgeId = entity.id;
    group.userData.forgeEntityType = 'planetLODRepresentation';
    group.userData.renderPipeline = 'PlanetSimSurface+LODRenderer';
    group.userData.surfaceRevision = surface.revision;
    group.userData.roots = [];
    group.userData.lodContract = {
      terrainSource: 'PlanetSimTerrainSurface',
      terrainOwner: 'PlanetSim',
      lodOwner: 'PlanetLODRenderer',
      chunkRole: 'gpu-representation-only',
      allowedOperations: [
        'select-detail',
        'subdivide-representation',
        'triangulate-representation',
        'cull-representation',
      ],
      forbiddenOperations: [
        'sample-geology',
        'create-heightfield',
        'shape-terrain',
        'change-relief',
        'mutate-surface-vertices',
        'stitch-surface-vertices',
        'render-seam-cover-mesh',
      ],
      indexAuthority: 'PlanetLODRenderer topology only',
      regeneratesLandscape: false,
      terrainBuildInLOD: false,
    };
    group.userData.surfaceFieldStats = PlanetSimSurfaceState.stats(entity);
    group.userData.chunkGeometryCacheStats = ChunkGeometryCache.stats(entity);
    group.userData.surfaceRevision = surface.revision;
    group.userData.quadtreeStats = { nodes: 6, leaves: 6, maxDepth: 0 };
    group.userData.budgetStats = {
      splits: 0,
      merges: 0,
      maxLeaves: this.maxLeaves,
      maxSplits: this.maxSplitsPerFrame,
    };
    group.userData.cullingStats = { visibleLeaves: 6, culled: 0, horizon: 0, frustum: 0 };
    for (const face of this.faces) {
      const root = this.makeNode(entity, face, 0, 0, 0, -1, 1, -1, 1);
      group.userData.roots.push(root);
      group.add(root.mesh);
    }
    this.updateSun(group, entity);
    return group;
  },
  update(group, entity, camera) {
    this.updateSun(group, entity);
    group.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const pv = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      frustum = new THREE.Frustum().setFromProjectionMatrix(pv),
      scan = {
        nodes: 0,
        leaves: 0,
        visibleLeaves: 0,
        visibleNodes: 0,
        culled: 0,
        horizonCulled: 0,
        frustumCulled: 0,
        maxDepth: 0,
      },
      ops = { splits: [], merges: [] };
    for (const root of group.userData.roots) this.collect(group, root, entity, camera, frustum, scan, ops);
    const surfaceRevisionBefore = PlanetSimSurfaceState.ensure(entity).revision,
      applied = this.applyBudget(group, entity, ops, scan);
    this.updateNeighborStitching(group, entity);
    const surfaceRevisionAfter = PlanetSimSurfaceState.ensure(entity).revision;
    if (surfaceRevisionAfter !== surfaceRevisionBefore)
      throw Error('P3.5R9 violation: LOD changed PlanetSim surface revision');
    const stats = this.recount(group);
    stats.visibleLeaves = scan.visibleLeaves;
    stats.culled = scan.culled;
    stats.horizonCulled = scan.horizonCulled;
    stats.frustumCulled = scan.frustumCulled;
    group.userData.quadtreeStats = stats;
    group.userData.surfaceFieldStats = PlanetSimSurfaceState.stats(entity);
    group.userData.chunkGeometryCacheStats = ChunkGeometryCache.stats(entity);
    group.userData.surfaceRevision = PlanetSimSurfaceState.ensure(entity).revision;
    group.userData.cullingStats = {
      visibleLeaves: scan.visibleLeaves,
      culled: scan.culled,
      horizon: scan.horizonCulled,
      frustum: scan.frustumCulled,
    };
    group.userData.budgetStats = {
      ...applied,
      pendingSplits: Math.max(0, ops.splits.length - applied.splits),
      pendingMerges: Math.max(0, ops.merges.length - applied.merges),
      maxLeaves: this.maxLeaves,
      maxSplits: this.maxSplitsPerFrame,
    };
    return stats;
  },
  dispose(group) {
    for (const root of group.userData.roots || []) this.clearNode(group, root);
    group.userData.roots = [];
    this.edgeIndexCache.clear();
  },
};
function planetSampleHeight(sample) {
  return PlanetMeshBuilder.height(sample);
}
function updatePlanetSampleInspector() {
  const o = selectedObject();
  if (!o || o.entityType !== 'planet') return;
  try {
    const lat = Number($('#planetSampleLat').value) || 0,
      lon = Number($('#planetSampleLon').value) || 0,
      r = PlanetBridge.surfacePoint(o.planetAssetId, lat, lon),
      keys = Object.keys(r.sample || {}).slice(0, 7);
    $('#planetSampleHeight').value = Math.round(r.heightM) + ' m';
    $('#planetSampleFields').value = keys.join(', ') || 'keine';
    PlanetDebug.setResult(PlanetBridge.instances.get(o.planetAssetId), r.sample);
  } catch (e) {
    $('#planetSampleHeight').value = 'Fehler';
    $('#planetSampleFields').value = e.message;
  }
}
const ForgeRenderMode = {
  mode: 'legacy',
  three: null,
  failReason: '',
  activate(camera) {
    try {
      if (!this.three) this.three = new ForgeThreeRenderer($('#threeMainCanvas'));
      this.mode = 'three';
      $('#gfx').style.visibility = 'hidden';
      $('#threeMainCanvas').style.display = 'block';
      $('#mainRendererBadge').textContent = 'Three.js aktiv';
      $('#mainRendererBadge').className = 'badge ok';
      return true;
    } catch (e) {
      this.fallback('Three Start: ' + e.message);
      return false;
    }
  },
  fallback(reason = 'Manueller Fallback') {
    this.failReason = reason;
    this.mode = 'legacy';
    $('#gfx').style.visibility = 'visible';
    $('#threeMainCanvas').style.display = 'none';
    $('#mainRendererBadge').textContent = 'Legacy aktiv';
    $('#mainRendererBadge').className = 'badge warn';
    log('Renderer-Fallback: ' + reason, 'warn');
  },
  toggle(camera) {
    this.mode === 'three' ? this.fallback() : this.activate(camera);
  },
  render(camera) {
    if (this.mode !== 'three' || !this.three) return false;
    try {
      this.three.render(camera, Scene);
      return true;
    } catch (e) {
      this.fallback('Renderfehler: ' + e.message);
      return false;
    }
  },
  stats() {
    if (!this.three) return null;
    const i = this.three.renderer.info;
    return {
      calls: i.render.calls,
      triangles: i.render.triangles,
      geometries: i.memory.geometries,
      textures: i.memory.textures,
    };
  },
};
function threePick(e, camera) {
  const r = ForgeRenderMode.three;
  if (!r) return null;
  const canvas = $('#threeMainCanvas'),
    rect = canvas.getBoundingClientRect(),
    mouse = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    ),
    ray = new THREE.Raycaster();
  ray.setFromCamera(mouse, r.camera);
  const hits = ray.intersectObjects([...r.entityMap.values()], true);
  if (hits.length) {
    const id = hits[0].object.userData.forgeId;
    return Scene.objects.find((o) => o.id === id) || Scene.planets.find((o) => o.id === id) || null;
  }
  const lh = ray.intersectObjects([...r.lightHelperMap.values()], true);
  if (lh.length) {
    let n = lh[0].object;
    while (n && !n.userData?.forgeId) n = n.parent;
    const id = n?.userData?.forgeId;
    return Scene.lights.find((l) => l.id === id) || null;
  }
  return null;
}
const ForgeThreeBridge = {
  activeRenderer: () => window.__forgeThreeRenderer || null,
  onForgeTransform() {
    const r = this.activeRenderer();
    if (r) r.syncScene(Scene);
  },
  onInspector() {
    const r = this.activeRenderer();
    if (r) r.syncScene(Scene);
  },
  select(id) {
    selectObject(id);
    const r = this.activeRenderer();
    if (r) r.syncScene(Scene);
  },
};
const ForgeThree = {
  version: () => THREE.REVISION,
  types: {
    BufferGeometry: THREE.BufferGeometry,
    Mesh: THREE.Mesh,
    DataTexture: THREE.DataTexture,
    Data3DTexture: THREE.Data3DTexture,
    ShaderMaterial: THREE.ShaderMaterial,
    WebGLRenderTarget: THREE.WebGLRenderTarget,
  },
};
const EngineConfig = Object.freeze({
  clear: [0.055, 0.075, 0.1, 1],
  fov: (55 * Math.PI) / 180,
  near: 0.05,
  far: 500,
  gridSize: 20,
  gridStep: 1,
});
const AppState = {
  backend: '',
  running: false,
  drawCalls: 0,
  lastTime: performance.now(),
  fpsSamples: [],
  frameSamples: [],
};
const $ = (s) => document.querySelector(s);
function log(msg, type = '') {
  const d = document.createElement('div');
  d.className = 'log-line ' + type;
  d.textContent = '› ' + msg;
  $('#log').appendChild(d);
  $('#log').scrollTop = 99999;
}

// 02 Mathematik: spaltenmajorig, passend zu WGSL/GLSL.
const V3 = {
  add: (a, b) => a.map((v, i) => v + b[i]),
  sub: (a, b) => a.map((v, i) => v - b[i]),
  scale: (a, s) => a.map((v) => v * s),
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(...a),
  norm: (a) => {
    let l = Math.hypot(...a) || 1;
    return a.map((v) => v / l);
  },
};
const M4 = {
  identity: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul: (a, b) => {
    let o = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++)
        o[c * 4 + r] =
          a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  perspective: (fov, aspect, n, f) => {
    let q = 1 / Math.tan(fov / 2),
      nf = 1 / (n - f);
    return new Float32Array([
      q / aspect,
      0,
      0,
      0,
      0,
      q,
      0,
      0,
      0,
      0,
      (f + n) * nf,
      -1,
      0,
      0,
      2 * f * n * nf,
      0,
    ]);
  },
  lookAt: (eye, target, up = [0, 1, 0]) => {
    let z = V3.norm(V3.sub(eye, target)),
      x = V3.norm(V3.cross(up, z)),
      y = V3.cross(z, x);
    return new Float32Array([
      x[0],
      y[0],
      z[0],
      0,
      x[1],
      y[1],
      z[1],
      0,
      x[2],
      y[2],
      z[2],
      0,
      -V3.dot(x, eye),
      -V3.dot(y, eye),
      -V3.dot(z, eye),
      1,
    ]);
  },
  transform: (p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) => {
    let x = (r[0] * Math.PI) / 180,
      y = (r[1] * Math.PI) / 180,
      z = (r[2] * Math.PI) / 180,
      cx = Math.cos(x),
      sx = Math.sin(x),
      cy = Math.cos(y),
      sy = Math.sin(y),
      cz = Math.cos(z),
      sz = Math.sin(z);
    return new Float32Array([
      cy * cz * s[0],
      (sx * sy * cz + cx * sz) * s[0],
      (-cx * sy * cz + sx * sz) * s[0],
      0,
      -cy * sz * s[1],
      (-sx * sy * sz + cx * cz) * s[1],
      (cx * sy * sz + sx * cz) * s[1],
      0,
      sy * s[2],
      -sx * cy * s[2],
      cx * cy * s[2],
      0,
      p[0],
      p[1],
      p[2],
      1,
    ]);
  },
};

// 03 Eingabe und Editor-Kamera.
class EditorCamera {
  constructor(canvas) {
    this.canvas = canvas;
    this.target = [0, 0.65, 0];
    this.yaw = 0.7;
    this.pitch = 0.48;
    this.distance = 8;
    this.drag = null;
    this.bind();
  }
  get position() {
    let cp = Math.cos(this.pitch);
    return [
      this.target[0] + Math.sin(this.yaw) * cp * this.distance,
      this.target[1] + Math.sin(this.pitch) * this.distance,
      this.target[2] + Math.cos(this.yaw) * cp * this.distance,
    ];
  }
  get view() {
    return M4.lookAt(this.position, this.target);
  }
  reset() {
    this.target = [0, 0.65, 0];
    this.yaw = 0.7;
    this.pitch = 0.48;
    this.distance = 8;
  }
  focus() {
    this.target = [0, 0.65, 0];
    this.distance = 6;
  }
  bind() {
    let c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.drag = {
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        button: e.button,
        moved: false,
      };
    });
    c.addEventListener('pointerup', (e) => {
      if (this.drag && this.drag.button === 0 && !this.drag.moved && this.onClick) this.onClick(e);
      this.drag = null;
    });
    c.addEventListener('pointercancel', () => (this.drag = null));
    c.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      let dx = e.clientX - this.drag.x,
        dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      if (Math.hypot(e.clientX - this.drag.startX, e.clientY - this.drag.startY) > 4) this.drag.moved = true;
      if (this.drag.button === 0 && !e.shiftKey) {
        this.yaw -= dx * 0.008;
        this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dy * 0.008));
      } else {
        let eye = this.position,
          forward = V3.norm(V3.sub(this.target, eye)),
          right = V3.norm(V3.cross(forward, [0, 1, 0])),
          up = V3.norm(V3.cross(right, forward)),
          k = this.distance * 0.0017;
        this.target = V3.add(this.target, V3.add(V3.scale(right, -dx * k), V3.scale(up, dy * k)));
      }
    });
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.distance = Math.max(0.5, Math.min(100, this.distance * Math.exp(e.deltaY * 0.001)));
      },
      { passive: false },
    );
  }
}

// 04 Gemeinsame Szenendaten. Renderer-spezifische Ressourcen bleiben im Backend.
function cubeMesh() {
  const p = [
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
      [1, -1, -1],
      [-1, -1, -1],
      [-1, 1, -1],
      [1, 1, -1],
      [-1, 1, 1],
      [1, 1, 1],
      [1, 1, -1],
      [-1, 1, -1],
      [-1, -1, -1],
      [1, -1, -1],
      [1, -1, 1],
      [-1, -1, 1],
      [1, -1, 1],
      [1, -1, -1],
      [1, 1, -1],
      [1, 1, 1],
      [-1, -1, -1],
      [-1, -1, 1],
      [-1, 1, 1],
      [-1, 1, -1],
    ],
    n = [
      [0, 0, 1],
      [0, 0, -1],
      [0, 1, 0],
      [0, -1, 0],
      [1, 0, 0],
      [-1, 0, 0],
    ],
    idx = [];
  for (let f = 0; f < 6; f++) {
    let b = f * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  let out = [];
  p.forEach((v, i) => out.push(...v, ...n[Math.floor(i / 4)]));
  return { vertices: new Float32Array(out), indices: new Uint16Array(idx), stride: 24 };
}
function lineScene() {
  let v = [],
    push = (a, b, c) => {
      v.push(...a, ...c, ...b, ...c);
    };
  for (let i = -EngineConfig.gridSize; i <= EngineConfig.gridSize; i += EngineConfig.gridStep) {
    let major = i === 0 ? [0.28, 0.34, 0.41] : [0.18, 0.22, 0.27];
    push([i, 0, -20], [i, 0, 20], major);
    push([-20, 0, i], [20, 0, i], major);
  }
  push([0, 0.012, 0], [3, 0.012, 0], [0.95, 0.18, 0.18]);
  push([0, 0.012, 0], [0, 3, 0], [0.2, 0.9, 0.35]);
  push([0, 0.012, 0], [0, 0.012, 3], [0.2, 0.45, 1]);
  return new Float32Array(v);
}
const Scene = {
  cube: cubeMesh(),
  lines: lineScene(),
  objects: [
    {
      id: 1,
      name: 'DemoCube',
      position: [0, 1, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: [0.12, 0.48, 0.9, 1],
      visible: true,
      castShadow: true,
      mesh: 'Cube',
      metallic: 0.15,
      roughness: 0.45,
      emissive: [0, 0, 0],
      emissiveIntensity: 0,
    },
    {
      id: 2,
      name: 'SideCube',
      position: [2.4, 0.55, -1.3],
      rotation: [0, 0, 0],
      scale: [0.55, 0.55, 0.55],
      color: [0.92, 0.43, 0.13, 1],
      visible: true,
      castShadow: true,
      mesh: 'Cube',
      metallic: 0.05,
      roughness: 0.62,
      emissive: [0, 0, 0],
      emissiveIntensity: 0,
    },
  ],
  planets: [],
  nextPlanetId: 2001,
  lights: [
    {
      id: 1001,
      name: 'PointLight',
      position: [-2.5, 3, 2],
      color: [1, 0.65, 0.3],
      intensity: 4,
      radius: 8,
      enabled: true,
      type: 'point',
      useTemperature: false,
      temperature: 3200,
      falloff: 'physical',
      sourceRadius: 0.15,
      innerCone: 22,
      outerCone: 35,
      affectDiffuse: true,
      affectSpecular: true,
      castShadow: false,
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    },
  ],
  selectedId: 1,
  nextId: 3,
  nextLightId: 1002,
};
function syncModels() {
  for (const o of Scene.objects) o.model = M4.transform(o.position, o.scale, o.rotation);
}
syncModels();
function selectedObject() {
  return (
    Scene.objects.find((o) => o.id === Scene.selectedId) ||
    Scene.lights.find((o) => o.id === Scene.selectedId) ||
    null
  );
}
function renderHierarchy() {
  const root = $('#sceneTree');
  root.innerHTML = '';
  for (const o of [...Scene.objects, ...Scene.lights]) {
    const d = document.createElement('div');
    d.className = 'tree-row' + (o.id === Scene.selectedId ? ' active' : '');
    d.dataset.objectId = o.id;
    d.innerHTML =
      o.entityType === 'planet'
        ? '<span>◉</span>'
        : o.intensity !== undefined
          ? '<span>✦</span>'
          : '<span>◆</span>';
    d.append(document.createTextNode(o.name));
    d.onclick = () => selectObject(o.id);
    root.appendChild(d);
  }
}
function selectObject(id) {
  Scene.selectedId = id;
  renderHierarchy();
  refreshInspector();
  const o = selectedObject();
  $('#selectionInfo').textContent = 'Auswahl: ' + (o ? o.name : 'Keine');
  if (o?.entityType === 'planet') {
    const a = PlanetBridge.instances.get(o.planetAssetId);
    if (a)
      try {
        updatePlanetSampleInspector();
      } catch {}
  }
  if (window.__forgeThreeRenderer) window.__forgeThreeRenderer.syncScene(Scene);
}
function rgbHex3(c) {
  return (
    '#' +
    c
      .slice(0, 3)
      .map((v) =>
        Math.round(Math.max(0, Math.min(1, v)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
function hexRgb3(h) {
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
function kelvinRgb(k) {
  let t = Math.max(1000, Math.min(12000, k)) / 100,
    r,
    g,
    b;
  if (t <= 66) {
    r = 255;
    g = 99.47 * Math.log(t) - 161.12;
    b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  } else {
    r = 329.7 * Math.pow(t - 60, -0.1332);
    g = 288.12 * Math.pow(t - 60, -0.0755);
    b = 255;
  }
  return [r, g, b].map((v) => Math.max(0, Math.min(255, v)) / 255);
}
function spotVisibility(show) {
  document.querySelectorAll('.spotOnly').forEach((e) => (e.style.display = show ? 'block' : 'none'));
}
function refreshInspector() {
  const o = selectedObject();
  if (!o) {
    $('#inspectorTitle').textContent = 'Keine Auswahl';
    $('#objectName').value = '';
    return;
  }
  $('#inspectorTitle').textContent = o.name;
  $('#objectName').value = o.name;
  for (const [pre, a] of [
    ['p', o.position],
    ['r', o.rotation],
    ['s', o.scale],
  ])
    ['x', 'y', 'z'].forEach((axis, i) => ($('#' + pre + axis).value = Number(a[i].toFixed(3))));
  const isPlanet = o.entityType === 'planet',
    isLight = o.intensity !== undefined;
  $('#objectOptions').style.display = !isLight && !isPlanet ? 'block' : 'none';
  $('#lightOptions').style.display = isLight ? 'block' : 'none';
  $('#planetOptions').style.display = isPlanet ? 'block' : 'none';
  if (isPlanet) {
    $('#planetProvider').value = o.provider || 'PlanetSim3Core';
    $('#planetCoreVersion').value = o.coreVersion || '';
    const typeSel = $('#planetType');
    if (!typeSel.options.length) {
      for (const t of PlanetBridge.getTypes()) {
        const op = document.createElement('option');
        op.value = t.id;
        op.textContent = t.name + ' (' + t.id + ')';
        typeSel.appendChild(op);
      }
    }
    $('#planetSeed').value = o.seed ?? 0;
    typeSel.value = o.planetType || '';
    $('#planetRadius').value = Math.round(o.profile?.radiusM || 0) + ' m';
    $('#planetGravity').value = Number(o.profile?.gravityMS2 || 0).toFixed(3) + ' m/s²';
    $('#planetTemperature').value = Math.round(o.profile?.meanTemperatureK || 0) + ' K';
    $('#planetPressure').value = Math.round(o.profile?.pressurePa || 0) + ' Pa';
    $('#planetRelief').value = Math.round(o.profile?.reliefM || 0) + ' m';
    const pm =
      ForgeRenderMode.three?.entityMap?.get(o.id) || window.__forgeThreeRenderer?.entityMap?.get(o.id);
    const qs = pm?.userData?.quadtreeStats;
    $('#planetMeshStatus').value =
      pm?.userData?.forgeEntityType === 'planetLODRepresentation'
        ? (qs?.leaves || 6) + ' aktive Terrain-Chunks'
        : ForgeRenderMode.mode === 'three'
          ? 'Terrain wird aufgebaut'
          : 'Three Hauptviewport aktivieren';
    $('#planetLodStatus').value =
      pm?.userData?.forgeEntityType === 'planetLODRepresentation'
        ? 'Tiefe 0-' +
          (qs?.maxDepth || 0) +
          ' · ' +
          PlanetLODRenderer.patchSegments +
          'x' +
          PlanetLODRenderer.patchSegments +
          ' je Patch'
        : 'Three Hauptviewport aktivieren';
    $('#planetSeamStatus').value =
      pm?.userData?.forgeEntityType === 'planetLODRepresentation'
        ? 'aktiv · Skirt ' + PlanetLODRenderer.skirtDepth.toFixed(3)
        : 'Three Hauptviewport aktivieren';
    $('#planetQuadtreeStatus').value =
      pm?.userData?.forgeEntityType === 'planetLODRepresentation'
        ? (qs?.nodes || 6) + ' Nodes · ' + (qs?.leaves || 6) + ' Leaves'
        : 'Three Hauptviewport aktivieren';
    const bs = pm?.userData?.budgetStats;
    $('#planetBudgetStatus').value =
      pm?.userData?.forgeEntityType === 'planetLODRepresentation'
        ? (qs?.leaves || 6) +
          '/' +
          (bs?.maxLeaves || PlanetLODRenderer.maxLeaves) +
          ' Leaves · ' +
          (bs?.splits || 0) +
          ' Splits/frame · ' +
          (bs?.pendingSplits || 0) +
          ' pending'
        : 'Three Hauptviewport aktivieren';
    const cs = pm?.userData?.cullingStats;
    $('#planetCullingStatus').value =
      pm?.userData?.forgeEntityType === 'planetLODRepresentation'
        ? (cs?.visibleLeaves || 0) +
          ' sichtbar · ' +
          (cs?.horizon || 0) +
          ' Horizont · ' +
          (cs?.frustum || 0) +
          ' Frustum'
        : 'Three Hauptviewport aktivieren';
    if ($('#planetSunStatus')) {
      const sd = pm?.userData?.sunDirection;
      $('#planetSunStatus').value = sd
        ? 'aktiv · Richtung ' + sd.map((v) => v.toFixed(2)).join(', ')
        : 'aktiv';
    }
    $('#planetRenderPipeline').value =
      pm?.userData?.renderPipeline === 'PlanetSim' ? 'PlanetSim Surface + LOD Renderer' : 'Noch nicht aktiv';
    $('#planetForgeLight').value = 'getrennt · keine Forge-Schatten';
  } else if (isLight) {
    $('#lightEnabled').checked = o.enabled !== false;
    $('#lightType').value = o.type || 'point';
    $('#lightColor').value = rgbHex3(o.color);
    $('#lightUseTemperature').checked = !!o.useTemperature;
    $('#lightTemperature').value = o.temperature || 3200;
    $('#lightIntensity').value = o.intensity;
    $('#lightRadius').value = o.radius;
    $('#lightFalloff').value = o.falloff || 'physical';
    $('#lightSourceRadius').value = o.sourceRadius || 0;
    $('#lightInnerCone').value = o.innerCone || 22;
    $('#lightOuterCone').value = o.outerCone || 35;
    $('#lightDiffuse').checked = o.affectDiffuse !== false;
    $('#lightSpecular').checked = o.affectSpecular !== false;
    $('#lightCastShadow').checked = !!o.castShadow;
    spotVisibility(o.type === 'spot');
  } else {
    $('#objectVisible').checked = o.visible !== false;
    $('#objectCastShadow').checked = o.castShadow !== false;
    $('#objectColor').value = rgbHex3(o.color);
    $('#objectMesh').value = o.mesh || 'Cube';
    $('#objectMetallic').value = o.metallic ?? 0.1;
    $('#objectRoughness').value = o.roughness ?? 0.5;
    $('#objectEmissive').value = rgbHex3(o.emissive || [0, 0, 0]);
    $('#objectEmissiveIntensity').value = o.emissiveIntensity ?? 0;
  }
}
function regenerateSelectedPlanet() {
  const o = selectedObject();
  if (!o || o.entityType !== 'planet') return false;
  const seed = Math.trunc(Number($('#planetSeed').value)),
    type = $('#planetType').value;
  if (!Number.isFinite(seed)) {
    $('#planetInspectorStatus').textContent = 'Ungültiger Seed';
    return false;
  }
  try {
    const a = PlanetBridge.regenerate(o.planetAssetId, seed, type);
    o.provider = a.provider;
    o.coreVersion = a.coreVersion;
    o.seed = a.seed;
    o.planetType = a.planetType;
    o.profile = a.profile;
    const sample = PlanetBridge.sampleDirection(o.planetAssetId, [0, 1, 0]);
    PlanetDebug.setResult(a, sample);
    $('#planetInspectorStatus').textContent = 'Regeneriert: ' + a.planetType + ' · Seed ' + a.seed;
    refreshInspector();
    log('Planet regeneriert: ' + o.name, 'ok');
    return true;
  } catch (e) {
    $('#planetInspectorStatus').textContent = 'Fehler: ' + e.message;
    log('Planet-Regeneration: ' + e.message, 'warn');
    return false;
  }
}
function applyInspector() {
  const o = selectedObject();
  if (!o) return;
  o.name = $('#objectName').value.trim() || o.name;
  const read = (pre, old, scale = false) =>
    ['x', 'y', 'z'].map((a, i) => {
      let v = parseFloat($('#' + pre + a).value);
      return Number.isFinite(v) ? (scale ? Math.max(0.01, v) : v) : old[i];
    });
  o.position = read('p', o.position);
  o.rotation = read('r', o.rotation);
  o.scale = read('s', o.scale, true);
  if (o.entityType !== 'planet') o.model = M4.transform(o.position, o.scale, o.rotation);
  $('#inspectorTitle').textContent = o.name;
  renderHierarchy();
  ForgeThreeBridge.onInspector();
}

function mulPoint(m, p) {
  const v = [p[0], p[1], p[2], 1],
    o = [0, 0, 0, 0];
  for (let r = 0; r < 4; r++) o[r] = m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3];
  return o;
}
function screenPoint(point, camera, canvas) {
  const vp = M4.mul(
      M4.perspective(EngineConfig.fov, canvas.width / canvas.height, EngineConfig.near, EngineConfig.far),
      camera.view,
    ),
    c = mulPoint(vp, point);
  if (c[3] <= 0.001) return null;
  const r = canvas.getBoundingClientRect();
  return {
    x: ((c[0] / c[3]) * 0.5 + 0.5) * r.width,
    y: ((-0.5 * c[1]) / c[3] + 0.5) * r.height,
    z: c[2] / c[3],
  };
}
function rayForEvent(e, camera, canvas) {
  const r = canvas.getBoundingClientRect(),
    nx = ((e.clientX - r.left) / r.width) * 2 - 1,
    ny = 1 - ((e.clientY - r.top) / r.height) * 2,
    eye = camera.position,
    f = V3.norm(V3.sub(camera.target, eye)),
    right = V3.norm(V3.cross(f, [0, 1, 0])),
    up = V3.norm(V3.cross(right, f)),
    t = Math.tan(EngineConfig.fov / 2);
  return {
    origin: eye,
    dir: V3.norm(V3.add(f, V3.add(V3.scale(right, (nx * t * r.width) / r.height), V3.scale(up, ny * t)))),
  };
}
function raySphere(ray, c, r) {
  const q = V3.sub(ray.origin, c),
    b = V3.dot(q, ray.dir),
    d = b * b - V3.dot(q, q) + r * r;
  if (d < 0) return Infinity;
  const t = -b - Math.sqrt(d);
  return t >= 0 ? t : Infinity;
}
function pickObject(e, camera, canvas) {
  const ray = rayForEvent(e, camera, canvas);
  let hit = null,
    best = Infinity;
  for (const o of [...Scene.objects, ...Scene.lights]) {
    const rad = o.intensity !== undefined ? 0.35 : Math.sqrt(3) * Math.max(...o.scale.map(Math.abs)),
      t = raySphere(ray, o.position, rad);
    if (t < best) {
      best = t;
      hit = o;
    }
  }
  return hit;
}
function lightDirection(l) {
  const r = l.rotation || [0, 0, 0],
    e = new THREE.Euler(
      THREE.MathUtils.degToRad(r[0]),
      THREE.MathUtils.degToRad(r[1]),
      THREE.MathUtils.degToRad(r[2]),
      'XYZ',
    ),
    v = new THREE.Vector3(0, 0, -1).applyEuler(e).normalize();
  return [v.x, v.y, v.z];
}
function directionToRotation(dir) {
  const n = new THREE.Vector3(...V3.norm(dir)),
    q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), n),
    e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  return [THREE.MathUtils.radToDeg(e.x), THREE.MathUtils.radToDeg(e.y), THREE.MathUtils.radToDeg(e.z)];
}
const Gizmo = {
  mode: 'move',
  drag: null,
  handles: [],
  colors: ['#ef4d4d', '#4fd56e', '#438bea'],
  setMode(mode) {
    this.mode = mode;
    for (const [id, m] of [
      ['modeMove', 'move'],
      ['modeRotate', 'rotate'],
      ['modeScale', 'scale'],
    ])
      $('#' + id).classList.toggle('active', m === mode);
    $('#modeStatus').textContent = { move: 'Verschieben', rotate: 'Rotieren', scale: 'Skalieren' }[mode];
  },
  resize(canvas) {
    const d = Math.min(devicePixelRatio || 1, 2),
      r = canvas.getBoundingClientRect(),
      g = $('#gizmoCanvas');
    if (g.width !== Math.floor(r.width * d) || g.height !== Math.floor(r.height * d)) {
      g.width = Math.floor(r.width * d);
      g.height = Math.floor(r.height * d);
      g.style.width = r.width + 'px';
      g.style.height = r.height + 'px';
    }
    return { g, d, r };
  },
  ringPoints(o, axis, radius, camera, canvas) {
    const pts = [];
    for (let n = 0; n <= 64; n++) {
      const a = (n / 64) * Math.PI * 2;
      let p;
      if (axis === 0)
        p = [o.position[0], o.position[1] + Math.cos(a) * radius, o.position[2] + Math.sin(a) * radius];
      else if (axis === 1)
        p = [o.position[0] + Math.cos(a) * radius, o.position[1], o.position[2] + Math.sin(a) * radius];
      else p = [o.position[0] + Math.cos(a) * radius, o.position[1] + Math.sin(a) * radius, o.position[2]];
      pts.push(screenPoint(p, camera, canvas));
    }
    return pts;
  },
  draw(camera, canvas) {
    const { g, d, r } = this.resize(canvas),
      ctx = g.getContext('2d');
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    for (const l of Scene.lights) {
      const lp = screenPoint(l.position, camera, canvas);
      if (lp) {
        ctx.strokeStyle = '#ffd36b';
        ctx.fillStyle = '#ffd36b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(lp.x, lp.y, l.type === 'spot' ? 6 : 7, 0, Math.PI * 2);
        ctx.stroke();
        for (let a = 0; a < (l.type === 'spot' ? 4 : 8); a++) {
          let q = (a * Math.PI) / 4;
          ctx.beginPath();
          ctx.moveTo(lp.x + Math.cos(q) * 10, lp.y + Math.sin(q) * 10);
          ctx.lineTo(lp.x + Math.cos(q) * 15, lp.y + Math.sin(q) * 15);
          ctx.stroke();
        }
      }
    }
    for (const l of Scene.lights) {
      if (l.type !== 'spot' || l.enabled === false) continue;
      const a = screenPoint(l.position, camera, canvas),
        dir = lightDirection(l),
        len = Math.max(1, l.radius * 0.42),
        tipWorld = V3.add(l.position, V3.scale(dir, len)),
        b = screenPoint(tipWorld, camera, canvas);
      if (!a || !b) continue;
      ctx.save();
      ctx.strokeStyle = '#ffd24f';
      ctx.fillStyle = '#ffd24f';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.translate(b.x, b.y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-7, -6);
      ctx.lineTo(-7, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      const outer = ((l.outerCone || 35) * Math.PI) / 180,
        spread = Math.tan(outer) * len,
        up = Math.abs(dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0],
        side = V3.norm(V3.cross(dir, up)),
        p1 = screenPoint(V3.add(tipWorld, V3.scale(side, spread)), camera, canvas),
        p2 = screenPoint(V3.add(tipWorld, V3.scale(side, -spread)), camera, canvas);
      if (p1 && p2) {
        ctx.strokeStyle = '#d9a92d99';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
    }
    this.handles = [];
    const o = selectedObject();
    if (!o) return;
    const origin = screenPoint(o.position, camera, canvas);
    if (!origin) return;
    const distance = V3.len(V3.sub(camera.position, o.position)),
      worldLen = Math.max(0.45, distance * 0.105),
      axes = [
        [worldLen, 0, 0],
        [0, worldLen, 0],
        [0, 0, worldLen],
      ];
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (this.mode === 'rotate') {
      const radius = worldLen * 0.72;
      for (let i = 0; i < 3; i++) {
        const pts = this.ringPoints(o, i, radius, camera, canvas);
        this.handles.push({ axis: i, points: pts });
        ctx.strokeStyle = this.colors[i];
        ctx.lineWidth = 4;
        ctx.beginPath();
        let begun = false;
        for (const p of pts) {
          if (!p) continue;
          if (!begun) {
            ctx.moveTo(p.x, p.y);
            begun = true;
          } else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
    } else
      for (let i = 0; i < 3; i++) {
        const end = screenPoint(V3.add(o.position, axes[i]), camera, canvas);
        if (!end) continue;
        this.handles.push({ axis: i, a: origin, b: end });
        ctx.strokeStyle = this.colors[i];
        ctx.fillStyle = this.colors[i];
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y);
        ctx.lineTo(end.x, end.y);
        ctx.stroke();
        const ang = Math.atan2(end.y - origin.y, end.x - origin.x);
        ctx.save();
        ctx.translate(end.x, end.y);
        ctx.rotate(ang);
        if (this.mode === 'move') {
          ctx.beginPath();
          ctx.moveTo(10, 0);
          ctx.lineTo(-7, -7);
          ctx.lineTo(-7, 7);
          ctx.closePath();
          ctx.fill();
        } else ctx.fillRect(-7, -7, 14, 14);
        ctx.restore();
      }
    ctx.fillStyle = '#f2f5f8';
    ctx.strokeStyle = '#10151c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(origin.x - 5, origin.y - 5, 10, 10);
    ctx.fill();
    ctx.stroke();
  },
  hit(e, canvas) {
    const r = canvas.getBoundingClientRect(),
      p = { x: e.clientX - r.left, y: e.clientY - r.top };
    let best = null,
      bestDist = 13;
    if (this.mode === 'rotate') {
      for (const h of this.handles) {
        for (let i = 1; i < h.points.length; i++) {
          const a = h.points[i - 1],
            b = h.points[i];
          if (!a || !b) continue;
          const vx = b.x - a.x,
            vy = b.y - a.y,
            l2 = vx * vx + vy * vy || 1,
            t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2)),
            dist = Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
          if (dist < bestDist) {
            bestDist = dist;
            best = h;
          }
        }
      }
      return best;
    }
    for (const h of this.handles) {
      const vx = h.b.x - h.a.x,
        vy = h.b.y - h.a.y,
        l2 = vx * vx + vy * vy || 1,
        t = Math.max(0, Math.min(1, ((p.x - h.a.x) * vx + (p.y - h.a.y) * vy) / l2)),
        dist = Math.hypot(p.x - (h.a.x + t * vx), p.y - (h.a.y + t * vy));
      if (dist < bestDist) {
        bestDist = dist;
        best = h;
      }
    }
    return best;
  },
  bind(camera, canvas) {
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0) return;
        const h = this.hit(e, canvas);
        if (!h) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        canvas.setPointerCapture(e.pointerId);
        const o = selectedObject(),
          origin = screenPoint(o.position, camera, canvas);
        let dir = { x: 1, y: 0 };
        if (this.mode !== 'rotate' && h.a && h.b) {
          const dx = h.b.x - h.a.x,
            dy = h.b.y - h.a.y,
            l = Math.hypot(dx, dy) || 1;
          dir = { x: dx / l, y: dy / l };
        }
        this.drag = {
          axis: h.axis,
          x: e.clientX,
          y: e.clientY,
          pos: [...o.position],
          rot: [...o.rotation],
          scale: [...o.scale],
          dir,
          origin,
        };
      },
      true,
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (!this.drag) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const d = this.drag,
          o = selectedObject(),
          mx = e.clientX - d.x,
          my = e.clientY - d.y;
        if (this.mode === 'move') {
          const signed = mx * d.dir.x + my * d.dir.y;
          o.position[d.axis] = d.pos[d.axis] + signed * camera.distance * 0.0032;
        } else if (this.mode === 'scale') {
          if (o.intensity === undefined) {
            const signed = mx * d.dir.x + my * d.dir.y;
            o.scale[d.axis] = Math.max(0.05, d.scale[d.axis] + signed * 0.012);
          }
        } else {
          const rect = canvas.getBoundingClientRect(),
            cx = rect.left + d.origin.x,
            cy = rect.top + d.origin.y,
            a0 = Math.atan2(d.y - cy, d.x - cx),
            a1 = Math.atan2(e.clientY - cy, e.clientX - cx);
          let da = ((a1 - a0) * 180) / Math.PI;
          if (da > 180) da -= 360;
          if (da < -180) da += 360;
          o.rotation[d.axis] = d.rot[d.axis] + da;
        }
        if (o.intensity === undefined) o.model = M4.transform(o.position, o.scale, o.rotation);
        refreshInspector();
        ForgeThreeBridge.onForgeTransform();
      },
      true,
    );
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (this.drag) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.drag = null;
        }
      },
      true,
    );
  },
};
class RendererBase {
  constructor(canvas) {
    this.canvas = canvas;
  }
  resize() {
    let d = Math.min(devicePixelRatio || 1, 2),
      w = Math.max(1, Math.floor(this.canvas.clientWidth * d)),
      h = Math.max(1, Math.floor(this.canvas.clientHeight * d));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      return true;
    }
    return false;
  }
  projection() {
    return M4.perspective(
      EngineConfig.fov,
      this.canvas.width / this.canvas.height,
      EngineConfig.near,
      EngineConfig.far,
    );
  }
  destroy() {}
}

// 06 WebGPU-Backend.
class WebGPURenderer extends RendererBase {
  async init() {
    if (!navigator.gpu) throw Error('WebGPU API nicht verfügbar');
    this.adapter = await navigator.gpu.requestAdapter();
    if (!this.adapter) throw Error('Kein WebGPU-Adapter gefunden');
    this.device = await this.adapter.requestDevice();
    this.context = this.canvas.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device: this.device, format: this.format, alphaMode: 'opaque' });
    this.bindLayout = this.device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform' },
        },
      ],
    });
    this.uniforms = Array.from({ length: 129 }, () =>
      this.device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
    );
    this.binds = this.uniforms.map((buffer) =>
      this.device.createBindGroup({
        layout: this.bindLayout,
        entries: [{ binding: 0, resource: { buffer } }],
      }),
    );
    const shader = this.device.createShaderModule({
      code: `struct U{vp:mat4x4f,model:mat4x4f,color:vec4f,eye:vec4f};@group(0) @binding(0)var<uniform>u:U;struct O{@builtin(position)p:vec4f,@location(0)n:vec3f,@location(1)w:vec3f};@vertex fn vs(@location(0)p:vec3f,@location(1)n:vec3f)->O{var o:O;let wp=u.model*vec4f(p,1);o.p=u.vp*wp;o.n=normalize((u.model*vec4f(n,0)).xyz);o.w=wp.xyz;return o}@fragment fn fs(i:O)->@location(0)vec4f{let l=normalize(vec3f(.45,.85,.3));let d=max(dot(i.n,l),0.0);let h=normalize(l+normalize(u.eye.xyz-i.w));let spec=pow(max(dot(i.n,h),0.0),32.0)*.25;return vec4f(u.color.rgb*(.22+d*.78)+spec,u.color.a)}@vertex fn linevs(@location(0)p:vec3f,@location(1)c:vec3f)->O{var o:O;o.p=u.vp*vec4f(p,1);o.n=c;o.w=p;return o}@fragment fn linefs(i:O)->@location(0)vec4f{return vec4f(i.n,1)}`,
    });
    this.pipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.bindLayout] }),
      vertex: {
        module: shader,
        entryPoint: 'vs',
        buffers: [
          {
            arrayStride: 24,
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x3' },
              { shaderLocation: 1, offset: 12, format: 'float32x3' },
            ],
          },
        ],
      },
      fragment: { module: shader, entryPoint: 'fs', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'back' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.linePipeline = this.device.createRenderPipeline({
      layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.bindLayout] }),
      vertex: {
        module: shader,
        entryPoint: 'linevs',
        buffers: [
          {
            arrayStride: 24,
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x3' },
              { shaderLocation: 1, offset: 12, format: 'float32x3' },
            ],
          },
        ],
      },
      fragment: { module: shader, entryPoint: 'linefs', targets: [{ format: this.format }] },
      primitive: { topology: 'line-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    });
    this.cubeVB = this.buf(Scene.cube.vertices, GPUBufferUsage.VERTEX);
    this.cubeIB = this.buf(Scene.cube.indices, GPUBufferUsage.INDEX);
    this.lineVB = this.buf(Scene.lines, GPUBufferUsage.VERTEX);
    this.resize();
    this.makeDepth();
    this.device.lost.then((i) => log('WebGPU-Gerät verloren: ' + i.message, 'warn'));
  }
  buf(data, usage) {
    let b = this.device.createBuffer({
      size: (data.byteLength + 3) & ~3,
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(b, 0, data);
    return b;
  }
  makeDepth() {
    this.depth?.destroy();
    this.depth = this.device.createTexture({
      size: [this.canvas.width, this.canvas.height],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
  }
  render(camera) {
    if (this.resize()) this.makeDepth();
    let vp = M4.mul(this.projection(), camera.view),
      eye = camera.position,
      enc = this.device.createCommandEncoder(),
      pass = enc.beginRenderPass({
        colorAttachments: [
          {
            view: this.context.getCurrentTexture().createView(),
            clearValue: {
              r: EngineConfig.clear[0],
              g: EngineConfig.clear[1],
              b: EngineConfig.clear[2],
              a: 1,
            },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: this.depth.createView(),
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      }),
      u = new Float32Array(40);
    u.set(vp, 0);
    u.set(M4.identity(), 16);
    u.set([1, 1, 1, 1], 32);
    u.set([...eye, 1], 36);
    this.device.queue.writeBuffer(this.uniforms[0], 0, u);
    pass.setPipeline(this.linePipeline);
    pass.setBindGroup(0, this.binds[0]);
    pass.setVertexBuffer(0, this.lineVB);
    pass.draw(Scene.lines.length / 6);
    let draws = 1;
    pass.setPipeline(this.pipeline);
    pass.setVertexBuffer(0, this.cubeVB);
    pass.setIndexBuffer(this.cubeIB, 'uint16');
    for (let i = 0; i < Scene.objects.length; i++) {
      const o = Scene.objects[i];
      u.set(o.model, 16);
      u.set(o.color, 32);
      this.device.queue.writeBuffer(this.uniforms[i + 1], 0, u);
      pass.setBindGroup(0, this.binds[i + 1]);
      pass.drawIndexed(Scene.cube.indices.length);
      draws++;
    }
    pass.end();
    this.device.queue.submit([enc.finish()]);
    AppState.drawCalls = draws;
  }
}

// 07 WebGL2-Fallback: gleiche Szene, Kamera und Zustände; separates Backend.
class WebGL2Renderer extends RendererBase {
  async init() {
    let g = this.canvas.getContext('webgl2', { antialias: true });
    if (!g) throw Error('WebGL 2 nicht verfügbar');
    this.g = g;
    const vs = `#version 300 es\nprecision highp float;layout(location=0)in vec3 p;layout(location=1)in vec3 n;uniform mat4 vp,model;out vec3 N,W;void main(){vec4 w=model*vec4(p,1);W=w.xyz;N=normalize(mat3(model)*n);gl_Position=vp*w;}`,
      fs = `#version 300 es\nprecision highp float;in vec3 N,W;uniform vec4 color;uniform vec3 eye;uniform int lightCount;uniform vec3 lightPos[8];uniform vec3 lightColor[8];uniform vec3 lightDir[8];uniform vec4 lightParams[8];uniform vec4 lightExtra[8];out vec4 O;void main(){vec3 n=normalize(N);vec3 lit=color.rgb*.055;for(int i=0;i<8;i++){if(i>=lightCount)break;vec3 dlt=lightPos[i]-W;float dist=length(dlt);vec3 l=dlt/max(dist,.001);float radius=max(lightParams[i].y,.001);float base=max(0.,1.-dist/radius);float att=lightParams[i].z>.5?base*base:base;if(lightParams[i].w>.5){float cd=dot(normalize(-lightDir[i]),l);att*=smoothstep(lightExtra[i].y,lightExtra[i].x,cd);}float ndl=max(dot(n,l),0.);vec3 h=normalize(l+normalize(eye-W));float soft=clamp(lightExtra[i].z/radius*8.,0.,1.);float sp=pow(max(dot(n,h),0.),mix(64.,8.,soft))*.18;vec3 c=vec3(0);if(lightExtra[i].w<1.5)c+=color.rgb*ndl;if(lightExtra[i].w<2.5)c+=sp;lit+=c*lightColor[i]*lightParams[i].x*att;}O=vec4(lit,color.a);}`,
      lvs = `#version 300 es\nprecision highp float;layout(location=0)in vec3 p;layout(location=1)in vec3 c;uniform mat4 vp;out vec3 C;void main(){C=c;gl_Position=vp*vec4(p,1);}`,
      lfs = `#version 300 es\nprecision highp float;in vec3 C;out vec4 O;void main(){O=vec4(C,1);}`;
    this.prog = this.program(vs, fs);
    this.lineProg = this.program(lvs, lfs);
    this.cubeVAO = g.createVertexArray();
    g.bindVertexArray(this.cubeVAO);
    this.buffer(g.ARRAY_BUFFER, Scene.cube.vertices);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 3, g.FLOAT, false, 24, 0);
    g.enableVertexAttribArray(1);
    g.vertexAttribPointer(1, 3, g.FLOAT, false, 24, 12);
    this.buffer(g.ELEMENT_ARRAY_BUFFER, Scene.cube.indices);
    this.lineVAO = g.createVertexArray();
    g.bindVertexArray(this.lineVAO);
    this.buffer(g.ARRAY_BUFFER, Scene.lines);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 3, g.FLOAT, false, 24, 0);
    g.enableVertexAttribArray(1);
    g.vertexAttribPointer(1, 3, g.FLOAT, false, 24, 12);
    g.bindVertexArray(null);
    g.enable(g.DEPTH_TEST);
    g.enable(g.CULL_FACE);
    g.clearColor(...EngineConfig.clear);
  }
  shader(type, src) {
    let g = this.g,
      s = g.createShader(type);
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw Error(g.getShaderInfoLog(s));
    return s;
  }
  program(v, f) {
    let g = this.g,
      p = g.createProgram();
    g.attachShader(p, this.shader(g.VERTEX_SHADER, v));
    g.attachShader(p, this.shader(g.FRAGMENT_SHADER, f));
    g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS)) throw Error(g.getProgramInfoLog(p));
    return p;
  }
  buffer(target, data) {
    let b = this.g.createBuffer();
    this.g.bindBuffer(target, b);
    this.g.bufferData(target, data, this.g.STATIC_DRAW);
    return b;
  }
  render(camera) {
    this.resize();
    let g = this.g;
    g.viewport(0, 0, this.canvas.width, this.canvas.height);
    g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
    let vp = M4.mul(this.projection(), camera.view);
    g.useProgram(this.lineProg);
    g.uniformMatrix4fv(g.getUniformLocation(this.lineProg, 'vp'), false, vp);
    g.bindVertexArray(this.lineVAO);
    g.drawArrays(g.LINES, 0, Scene.lines.length / 6);
    let draws = 1;
    g.useProgram(this.prog);
    g.uniformMatrix4fv(g.getUniformLocation(this.prog, 'vp'), false, vp);
    g.uniform3fv(g.getUniformLocation(this.prog, 'eye'), camera.position);
    const ls = Scene.lights.filter((l) => l.enabled !== false).slice(0, 8);
    g.uniform1i(g.getUniformLocation(this.prog, 'lightCount'), ls.length);
    for (let i = 0; i < ls.length; i++) {
      let l = ls[i],
        col = l.useTemperature ? kelvinRgb(l.temperature) : l.color,
        dir = lightDirection(l),
        flags = (l.affectDiffuse !== false ? 0 : 1) + (l.affectSpecular !== false ? 0 : 2);
      g.uniform3fv(g.getUniformLocation(this.prog, 'lightPos[' + i + ']'), l.position);
      g.uniform3fv(g.getUniformLocation(this.prog, 'lightColor[' + i + ']'), col);
      g.uniform3fv(g.getUniformLocation(this.prog, 'lightDir[' + i + ']'), dir);
      g.uniform4fv(g.getUniformLocation(this.prog, 'lightParams[' + i + ']'), [
        l.intensity,
        l.radius,
        l.falloff === 'physical' ? 1 : 0,
        l.type === 'spot' ? 1 : 0,
      ]);
      g.uniform4fv(g.getUniformLocation(this.prog, 'lightExtra[' + i + ']'), [
        Math.cos(((l.innerCone || 22) * Math.PI) / 180),
        Math.cos(((l.outerCone || 35) * Math.PI) / 180),
        l.sourceRadius || 0,
        flags,
      ]);
    }
    g.bindVertexArray(this.cubeVAO);
    for (const o of Scene.objects) {
      if (o.visible === false) continue;
      g.uniformMatrix4fv(g.getUniformLocation(this.prog, 'model'), false, o.model);
      g.uniform4fv(g.getUniformLocation(this.prog, 'color'), o.color);
      g.drawElements(g.TRIANGLES, Scene.cube.indices.length, g.UNSIGNED_SHORT, 0);
      draws++;
    }
    g.bindVertexArray(null);
    AppState.drawCalls = draws;
  }
}

// UE-inspirierte klassische Menueleiste. Nur vorhandene Funktionen sind aktiv.
const PlanetBuilderP1 = Object.freeze({
  phase: 'P1',
  schemaVersion: 1,
  mappingVersion: 'P1.0',
  sourceOfTruth: 'PlanetSim',
  writePolicy: 'compile-only-no-direct-terrain-mutation',
  macroMappings: Object.freeze({
    heightCharacter: ['roughnessM', 'crustThicknessM', 'strain'],
    ruggedness: ['roughnessM', 'strain'],
    regionScale: [],
    density: [],
    valleyCharacter: ['channelDepthM', 'sedimentM', 'volatileDepthM'],
    maturity: ['surfaceAgeMa', 'renewalAgeMa', 'sedimentM', 'channelDepthM'],
    tectonicActivity: ['regime', 'strain', 'crustThicknessM', 'heatFluxWm2'],
    volcanicActivity: ['lavaThicknessM', 'heatFluxWm2', 'renewalAgeMa'],
    impactCharacter: ['impactCount', 'surfaceAgeMa', 'renewalAgeMa'],
    sedimentMobility: ['sedimentM', 'grainM', 'windSpeedMs', 'pressurePa'],
    hydrology: ['liquid', 'volatileDepthM', 'channelDepthM'],
    cryotectonicActivity: ['material', 'regime', 'strain', 'heatFluxWm2'],
  }),
  planetSimExtensions: Object.freeze({
    regionScalePerArchetype: 'P3_REQUIRED',
    geologyCompositionWeights: 'P3_REQUIRED',
    internalSubformDensity: 'P3_AUDIT',
    regionTransitionWidth: 'P3_REQUIRED',
    topographicAspect: 'P4_OPTIONAL',
    localMoistureIndex: 'P4_REQUIRED',
    dynamicMaterialChannels: 'P5_REQUIRED',
  }),
  compilePlanetDefinition(definition, currentProfile) {
    return {
      ok: true,
      phase: 'P1',
      definition: definition || null,
      currentProfile: currentProfile || null,
      generatorPatch: null,
      resolverConfig: null,
      surfaceConfig: null,
      note: 'P1 mapping contract only; no PlanetSim write is performed.',
    };
  },
});

const PlanetBodyTruthP0 = Object.freeze({
  version: 1,
  clamp(v, a = 0, b = 1) {
    v = Number(v);
    return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : a;
  },
  fromScientific(p) {
    if (!p?.body) throw Error('P0 body missing');
    const b = p.body || {},
      i = p.interior || {},
      sh = p.shell || {},
      a = p.atmosphere || {},
      v = p.volatiles || {},
      t = p.thermal || {},
      d = p.derived || {},
      co = p.composition || {};
    return Object.freeze({
      schemaVersion: 1,
      identity: Object.freeze({
        seed: (p.generator?.seed ?? p.provenance?.seed ?? 0) >>> 0,
        generationRevision: p.modelVersion ?? 1,
      }),
      body: Object.freeze({
        massKg: Number(d.massKg) || 0,
        radiusM: Number(b.radiusM) || 0,
        ageMa: Number(b.ageMa) || 0,
        meanDensityKgM3: Number(b.bulkDensityKgM3) || 0,
        rotation: Object.freeze({
          periodS: Number(b.rotationPeriodS) || 0,
          axis: Object.freeze([0, 1, 0]),
          obliquityDeg: Number(b.axialTiltDeg) || 0,
        }),
        orbitEnvironment: Object.freeze({ stellarFluxRelative: Number(t.stellarFluxEarth) || 0 }),
      }),
      matter: Object.freeze({
        compositionState: Object.freeze({ ...co }),
        phaseState: Object.freeze({ dominantMobilePhase: v.dominantLiquidClass || 'none' }),
        densityStructure: Object.freeze({ bulkDensityKgM3: Number(b.bulkDensityKgM3) || 0 }),
      }),
      interior: Object.freeze({
        thermalState: Object.freeze({ surfaceHeatFluxWm2: Number(i.surfaceHeatFluxWm2) || 0 }),
        differentiationState: Number(i.differentiation) || 0,
        energyState: Object.freeze({ surfaceHeatFluxWm2: Number(i.surfaceHeatFluxWm2) || 0 }),
        mechanicalStructure: Object.freeze({ shellThicknessM: Number(sh.mechanicalThicknessM) || 0 }),
      }),
      exterior: Object.freeze({
        boundaryState: Object.freeze({ surfacePressurePa: Number(a.surfacePressurePa) || 0 }),
        thermalBoundary: Object.freeze({
          meanTemperatureK: Number(t.meanSurfaceTemperatureK) || 0,
          latitudinalContrastK: Number(t.latitudinalContrastK) || 0,
        }),
        pressureBoundary: Number(a.surfacePressurePa) || 0,
      }),
      reservoirs: Object.freeze({
        mobileMatter: Object.freeze({
          retainedFraction: Number(v.retainedFraction) || 0,
          equivalentLayerM: Number(v.globalEquivalentLayerM) || 0,
        }),
        accessibleMatter: Object.freeze({ retainedFraction: Number(v.retainedFraction) || 0 }),
      }),
      environment: Object.freeze({
        radiationState: Object.freeze({ stellarFluxRelative: Number(t.stellarFluxEarth) || 0 }),
        externalForcing: Object.freeze({ obliquityDeg: Number(b.axialTiltDeg) || 0 }),
      }),
      derived: Object.freeze({
        gravityMs2: Number(d.gravityMs2) || 0,
        escapeVelocityMs: Number(d.escapeVelocityMs) || 0,
        meanDensityKgM3: Number(b.bulkDensityKgM3) || 0,
      }),
    });
  },
});
const PlanetL0Potential = Object.freeze({
  version: 1,
  clamp(v) {
    return Math.max(0, Math.min(1, Number(v) || 0));
  },
  hash(...xs) {
    let h = 2166136261 >>> 0;
    for (const x of xs)
      for (const c of String(x)) {
        h ^= c.charCodeAt(0);
        h = Math.imul(h, 16777619);
      }
    return h >>> 0;
  },
  noise(seed, d, channel) {
    const x = Math.round((d?.[0] || 0) * 2048),
      y = Math.round((d?.[1] || 0) * 2048),
      z = Math.round((d?.[2] || 0) * 2048),
      h = this.hash(seed, channel, x, y, z);
    return (h >>> 0) / 4294967295;
  },
  derive(p0) {
    const c = this.clamp,
      b = p0.body,
      i = p0.interior,
      e = p0.exterior,
      r = p0.reservoirs,
      m = p0.matter,
      d = p0.derived,
      comp = m.compositionState || {},
      radius = c(b.radiusM / 12742000),
      age = c(b.ageMa / 10000),
      heat = c((i.thermalState.surfaceHeatFluxWm2 || 0) / 0.3),
      shell = c((i.mechanicalStructure.shellThicknessM || 0) / Math.max(1, b.radiusM) / 0.12),
      gravity = c((d.gravityMs2 || 0) / 20),
      pressure = c(Math.log10(1 + (e.boundaryState.surfacePressurePa || 0)) / 7),
      mobile = c((r.mobileMatter.retainedFraction || 0) * 4),
      diff = c(i.differentiationState),
      thermalActivity = c(heat * (0.45 + 0.55 * radius) * (0.45 + 0.55 * diff)),
      cooling = c(0.6 * age + 0.4 * (1 - thermalActivity)),
      lithosphereStrength = c(0.52 * shell + 0.28 * cooling + 0.2 * (1 - heat)),
      deformationCapacity = c(thermalActivity * (1 - lithosphereStrength) * (0.55 + 0.45 * gravity)),
      fractureCapacity = c(lithosphereStrength * (0.35 + 0.65 * deformationCapacity)),
      renewalCapacity = c(thermalActivity * (0.55 + 0.45 * (1 - lithosphereStrength))),
      preservationCapacity = c((1 - renewalCapacity) * (0.45 + 0.55 * cooling)),
      transportCapacity = c(mobile * (0.35 + 0.65 * pressure));
    return Object.freeze({
      thermal: Object.freeze({
        internalEnergyAvailability: thermalActivity,
        thermalGradientPotential: heat,
        coolingState: cooling,
      }),
      mechanical: Object.freeze({ lithosphereStrength, deformationCapacity, fractureCapacity }),
      surface: Object.freeze({ preservationCapacity, renewalCapacity, transportCapacity }),
      material: Object.freeze({ mobilityCapacity: mobile, differentiationExpression: diff }),
      forcing: Object.freeze({
        rotationalInfluence: c(Math.log10(1 + b.rotation.periodS / 3600) / 3),
        latitudeInfluence: 0,
        externalInfluence: c(b.orbitEnvironment.stellarFluxRelative / 2),
      }),
    });
  },
  build(p0) {
    const conditions = this.derive(p0),
      seed = this.hash(p0.identity.seed, 'P5.14A1-L0'),
      fieldDefs = Object.freeze({
        deformationPotential: {
          mean: conditions.mechanical.deformationCapacity,
          drivers: ['mechanical.deformationCapacity', 'thermal.internalEnergyAvailability'],
        },
        compressionPotential: {
          mean: this.clamp(
            conditions.mechanical.deformationCapacity *
              (0.55 + 0.45 * conditions.mechanical.lithosphereStrength),
          ),
          drivers: ['mechanical.deformationCapacity', 'mechanical.lithosphereStrength'],
        },
        extensionPotential: {
          mean: this.clamp(
            conditions.mechanical.deformationCapacity *
              (0.55 + 0.45 * (1 - conditions.mechanical.lithosphereStrength)),
          ),
          drivers: ['mechanical.deformationCapacity', 'mechanical.lithosphereStrength'],
        },
        thermalActivityPotential: {
          mean: conditions.thermal.internalEnergyAvailability,
          drivers: ['thermal.internalEnergyAvailability'],
        },
        surfaceRenewalPotential: {
          mean: conditions.surface.renewalCapacity,
          drivers: ['surface.renewalCapacity'],
        },
        surfacePreservationPotential: {
          mean: conditions.surface.preservationCapacity,
          drivers: ['surface.preservationCapacity'],
        },
        impactPreservationPotential: {
          mean: this.clamp(
            conditions.surface.preservationCapacity *
              (0.65 + 0.35 * conditions.mechanical.lithosphereStrength),
          ),
          drivers: ['surface.preservationCapacity', 'mechanical.lithosphereStrength'],
        },
        materialMobilityPotential: {
          mean: this.clamp(
            0.65 * conditions.material.mobilityCapacity + 0.35 * conditions.surface.transportCapacity,
          ),
          drivers: ['material.mobilityCapacity', 'surface.transportCapacity'],
        },
      }),
      constraints = Object.freeze({
        capabilities: Object.freeze({
          internalDeformation: conditions.mechanical.deformationCapacity,
          brittleDeformation: conditions.mechanical.fractureCapacity,
          thermalResurfacing: conditions.surface.renewalCapacity,
          impactModification: 1,
          materialTransport: conditions.surface.transportCapacity,
          volatileDrivenModification: conditions.material.mobilityCapacity,
        }),
        exclusions: Object.freeze([]),
      });
    return Object.freeze({
      schemaVersion: 1,
      sourceBodyRevision: p0.identity.generationRevision,
      seed,
      conditions,
      fieldDefs,
      constraints,
      diagnostics: Object.freeze({ source: 'PlanetBodyTruth', deterministic: true, terrainAuthority: false }),
    });
  },
  sample(state, direction) {
    const len = Math.hypot(...direction) || 1,
      d = direction.map((v) => v / len),
      lat = Math.asin(Math.max(-1, Math.min(1, d[1]))),
      latitudeInfluence = Math.abs(Math.sin(lat)),
      fields = {};
    for (const [id, def] of Object.entries(state.fieldDefs)) {
      const n = (this.noise(state.seed, d, id) - 0.5) * 2,
        latTerm =
          id === 'surfacePreservationPotential' || id === 'materialMobilityPotential'
            ? (latitudeInfluence - 0.5) * 0.16
            : 0,
        value = this.clamp(def.mean + n * 0.18 + latTerm);
      fields[id] = Object.freeze({
        id,
        value,
        globalMean: def.mean,
        confidence: 0.72,
        enabled: true,
        sourceFactors: Object.freeze(
          def.drivers.map((source) => Object.freeze({ source, contribution: null })),
        ),
      });
    }
    return Object.freeze({
      direction: Object.freeze(d),
      samplingContext: Object.freeze({
        latitudeRad: lat,
        longitudeRad: Math.atan2(d[2], d[0]),
        rotationalLatitudeRad: lat,
        distanceToEquator: latitudeInfluence,
        distanceToPole: 1 - latitudeInfluence,
      }),
      conditions: Object.freeze({
        ...state.conditions,
        forcing: Object.freeze({ ...state.conditions.forcing, latitudeInfluence }),
      }),
      fields: Object.freeze(fields),
      constraints: state.constraints,
    });
  },
});
const PlanetGeologyPotential = Object.freeze({
  version: 1,
  clamp(v) {
    return Math.max(0, Math.min(1, Number(v) || 0));
  },
  validate(p) {
    const errors = [],
      warnings = [];
    if (!p?.body) errors.push('body missing');
    if (!p?.composition) errors.push('composition missing');
    if (!p?.interior) errors.push('interior missing');
    if (!p?.shell) errors.push('shell missing');
    if (!p?.atmosphere) warnings.push('atmosphere missing');
    return { valid: !errors.length, errors, warnings };
  },
  evaluate(p) {
    const V = this.validate(p);
    if (!V.valid) throw Error(V.errors.join(', '));
    const c = this.clamp,
      b = p.body || {},
      co = p.composition || {},
      i = p.interior || {},
      sh = p.shell || {},
      a = p.atmosphere || {},
      v = p.volatiles || {},
      t = p.thermal || {},
      d = p.derived || {};
    const radiusRelative = (b.radiusM || 1) / 6371000,
      massRelative =
        (d.massKg || ((4 * Math.PI) / 3) * (b.radiusM || 1) ** 3 * (b.bulkDensityKgM3 || 1)) / 5.9722e24,
      gravityRelative = (d.gravityMs2 || (6.6743e-11 * (d.massKg || 1)) / (b.radiusM || 1) ** 2) / 9.80665,
      escapeVelocityRelative =
        (d.escapeVelocityMs || Math.sqrt((2 * 6.6743e-11 * (d.massKg || 1)) / (b.radiusM || 1))) / 11186,
      ageNormalized = c((b.ageMa || 0) / 9000),
      heat = c((i.surfaceHeatFluxWm2 || 0) / 0.25),
      shellRatio = c((sh.mechanicalThicknessM || 0) / Math.max(1, b.radiusM) / 0.08),
      pressure = c(Math.log10(1 + (a.surfacePressurePa || 0)) / 7),
      temp = c(((t.meanSurfaceTemperatureK || 150) - 30) / 820),
      rotation = c(Math.log10(1 + (b.rotationPeriodS || 86400) / 3600) / 3),
      tilt = c((b.axialTiltDeg || 0) / 90),
      ice = c(co.iceFraction),
      sil = c(co.silicateFraction),
      metal = c(co.metalFraction),
      retVol = c(v.retainedFraction ?? co.volatileFraction),
      diff = c(i.differentiation),
      hasAtmo = (a.surfacePressurePa || 0) > 1,
      hasLiquid = v.dominantLiquidClass && v.dominantLiquidClass !== 'none';
    const thermalActivity = c(
        heat * (0.55 + 0.45 * c(radiusRelative)) * (0.55 + 0.45 * diff) * (0.45 + 0.55 * sil),
      ),
      coolingState = c(0.55 * ageNormalized + 0.45 * (1 - thermalActivity)),
      shellRigidity = c(0.48 * shellRatio + 0.27 * coolingState + 0.18 * (1 - heat) + 0.07 * ice),
      lithosphereMobility = c((1 - shellRigidity) * (0.35 + 0.65 * thermalActivity)),
      overallTect = c(thermalActivity * lithosphereMobility * diff * c(0.45 + 0.55 * radiusRelative)),
      extension = c(overallTect * (0.55 + 0.45 * heat)),
      compression = c(overallTect * (0.45 + 0.35 * gravityRelative + 0.2 * coolingState)),
      contraction = c(coolingState * shellRigidity * (0.5 + 0.5 * ageNormalized)),
      stability = c(shellRigidity * coolingState * (1 - overallTect * 0.55)),
      resurfacing = c(Math.max(overallTect, thermalActivity * sil));
    const silVol = c(thermalActivity * sil * (0.45 + 0.55 * lithosphereMobility)),
      cryo = c(thermalActivity * ice * (0.35 + 0.65 * retVol)),
      atmShield = c(pressure),
      erosionBase = c(0.25 * pressure + 0.35 * (hasLiquid ? 1 : 0) + 0.2 * ice + 0.2 * temp),
      impactPres = c((1 - resurfacing) * (1 - erosionBase * 0.65) * (0.55 + 0.45 * stability)),
      formation = c(0.45 + 0.35 * ageNormalized + 0.2 * (1 - atmShield)),
      mechanical = c(0.35 + 0.3 * formation + 0.2 * gravityRelative + 0.15 * coolingState),
      thermalW = c((1 - pressure) * Math.abs(0.5 - temp) * 2),
      chemical = c(pressure * temp * (0.35 + 0.65 * retVol)),
      aeolian = c(pressure * (1 - (hasLiquid ? 1 : 0)) * (0.4 + 0.6 * temp)),
      fluvial = c((v.dominantLiquidClass === 'water' ? 1 : 0) * pressure * retVol),
      glacial = c(ice * (1 - temp) * (0.4 + 0.6 * pressure)),
      massW = c(gravityRelative * (0.4 + 0.6 * mechanical)),
      sedProd = c((mechanical + chemical + glacial) / 3),
      sedMob = c((aeolian + fluvial + glacial + massW) / 4);
    const potential = {
      version: 1,
      planetSeed: p.generator?.seed ?? p.provenance?.seed ?? 0,
      sourceModelVersion: p.modelVersion || 1,
      input: {
        radiusRelative,
        massRelative,
        gravityRelative,
        escapeVelocityRelative,
        ageNormalized,
        metalFraction: metal,
        silicateFraction: sil,
        iceFraction: ice,
        retainedVolatileFraction: retVol,
        differentiation: diff,
        normalizedHeatFlux: heat,
        shellThicknessRatio: shellRatio,
        pressureNormalized: pressure,
        surfaceTemperatureNormalized: temp,
        rotationNormalized: rotation,
        axialTiltNormalized: tilt,
        hasAtmosphere: hasAtmo,
        hasStableLiquid: !!hasLiquid,
        liquidClass: v.dominantLiquidClass || 'none',
      },
      interior: {
        thermalActivity,
        coolingState,
        differentiationStrength: diff,
        lithosphereMobility,
        shellRigidity,
      },
      tectonics: {
        overallActivity: overallTect,
        extensionPotential: extension,
        compressionPotential: compression,
        shearPotential: c(overallTect * (0.5 + 0.5 * rotation)),
        contractionPotential: contraction,
        crustalStability: stability,
        resurfacingPotential: resurfacing,
      },
      volcanism: {
        overallActivity: silVol,
        mantleMeltPotential: c(thermalActivity * sil),
        hotspotPotential: c(silVol * (0.7 + 0.3 * shellRigidity)),
        fissurePotential: c(silVol * extension),
        floodVolcanismPotential: c(silVol * resurfacing),
        cryovolcanicPotential: cryo,
        preservationPotential: c(1 - resurfacing * 0.6),
      },
      impacts: {
        formationPotential: formation,
        preservationPotential: impactPres,
        saturationPotential: c(formation * ageNormalized),
        craterRelaxationPotential: c(thermalActivity * (ice * 0.75 + sil * 0.25)),
        basinPotential: c(formation * gravityRelative),
        ejectaPreservation: c(impactPres * (1 - erosionBase * 0.45)),
      },
      weathering: { mechanical, thermal: thermalW, chemical, aeolian, fluvial, glacial, massWasting: massW },
      transport: {
        sedimentProduction: sedProd,
        sedimentMobility: sedMob,
        aeolianTransport: aeolian,
        liquidTransport: fluvial,
        iceTransport: glacial,
        basinDeposition: c(sedProd * (1 - gravityRelative * 0.25)),
        slopeTransport: massW,
      },
      hydrology: {
        availability: c(retVol * (v.dominantLiquidClass === 'water' ? 1 : 0) * 4),
        surfaceFlowPotential: fluvial,
        groundwaterPotential: c(fluvial * 0.55 + retVol * 0.2),
        standingLiquidPotential: c(hasLiquid ? retVol * 4 : 0),
        drainagePotential: c(fluvial * (0.5 + 0.5 * gravityRelative)),
      },
      cryology: {
        iceDominance: ice,
        glacierPotential: glacial,
        groundIcePotential: c(ice * (1 - temp)),
        shellFracturePotential: c(ice * extension + cryo * 0.4),
        cryovolcanicPotential: cryo,
      },
      chemistry: {
        maficPotential: c(sh.maficFraction ?? sil * 0.55),
        oxidationPotential: c(sh.oxidationState),
        volatileAlterationPotential: c(retVol * pressure),
        saltDepositPotential: c(fluvial * chemical),
        organicDepositPotential: c((v.dominantLiquidClass === 'methane' ? 1 : 0) * retVol),
      },
      diagnostics: { dominantDrivers: [], warnings: V.warnings, unsupportedStates: [] },
      confidence: { physics: 'derived', geology: 'procedural-approximation' },
    };
    const add = (process, value, drivers) =>
      potential.diagnostics.dominantDrivers.push({ process, value, drivers });
    add('volcanism.overallActivity', silVol, [
      heat > 0.55 ? 'highHeatFlux' : 'lowHeatFlux',
      sil > 0.55 ? 'highSilicateFraction' : 'lowSilicateFraction',
      shellRigidity < 0.45 ? 'mobileShell' : 'rigidShell',
    ]);
    add('tectonics.overallActivity', overallTect, [
      thermalActivity > 0.5 ? 'thermalActivity' : 'coolingState',
      lithosphereMobility > 0.5 ? 'mobileLithosphere' : 'stableLithosphere',
    ]);
    add('impacts.preservationPotential', impactPres, [
      stability > 0.5 ? 'stableCrust' : 'activeResurfacing',
      erosionBase > 0.5 ? 'strongErosion' : 'weakErosion',
    ]);
    return Object.freeze(potential);
  },
});
const GeologicalArchetypeLibrary = Object.freeze({
  version: 1,
  levels: Object.freeze({
    L0_DOMAIN: 'L0_DOMAIN',
    L1_PROVINCE: 'L1_PROVINCE',
    L2_LOCAL_REGION: 'L2_LOCAL_REGION',
    FEATURE: 'FEATURE',
  }),
  domains: Object.freeze([
    {
      id: 'stable-crust-domain',
      name: 'Stable Crust Domain',
      level: 'L0_DOMAIN',
      family: 'stable',
      requirements: {},
      preferences: { crustalStability: { optimum: 0.85, width: 0.5, weight: 1 } },
      spatial: { shape: 'clustered' },
      processSignature: { tectonics: 0.1, impacts: 0.7 },
    },
    {
      id: 'orogenic-domain',
      name: 'Orogenic Domain',
      level: 'L0_DOMAIN',
      family: 'orogenic',
      requirements: { tectonicActivity: { min: 0.2 } },
      preferences: { compressionPotential: { optimum: 0.8, width: 0.5, weight: 1 } },
      spatial: { shape: 'belt' },
      processSignature: { tectonics: 0.9, erosion: 0.5 },
    },
    {
      id: 'extensional-domain',
      name: 'Extensional Domain',
      level: 'L0_DOMAIN',
      family: 'extensional',
      requirements: { extensionPotential: { min: 0.15 } },
      preferences: { extensionPotential: { optimum: 0.8, width: 0.5, weight: 1 } },
      spatial: { shape: 'branching' },
      processSignature: { tectonics: 0.8, volcanism: 0.4 },
    },
    {
      id: 'volcanic-domain',
      name: 'Volcanic Domain',
      level: 'L0_DOMAIN',
      family: 'volcanic',
      requirements: { volcanicActivity: { min: 0.12 } },
      preferences: { volcanicActivity: { optimum: 0.85, width: 0.5, weight: 1 } },
      spatial: { shape: 'clustered' },
      processSignature: { volcanism: 1 },
    },
    {
      id: 'impact-dominated-domain',
      name: 'Impact Dominated Domain',
      level: 'L0_DOMAIN',
      family: 'impact',
      requirements: { impactPreservation: { min: 0.2 } },
      preferences: { impactPreservation: { optimum: 0.9, width: 0.6, weight: 1 } },
      spatial: { shape: 'clustered' },
      processSignature: { impacts: 1 },
    },
    {
      id: 'sedimentary-domain',
      name: 'Sedimentary Domain',
      level: 'L0_DOMAIN',
      family: 'sedimentary',
      requirements: { sedimentProduction: { min: 0.18 } },
      preferences: { basinDeposition: { optimum: 0.8, width: 0.5, weight: 1 } },
      spatial: { shape: 'basin' },
      processSignature: { sedimentation: 1, erosion: 0.5 },
    },
    {
      id: 'cryogeologic-domain',
      name: 'Cryogeologic Domain',
      level: 'L0_DOMAIN',
      family: 'cryogeologic',
      requirements: { iceDominance: { min: 0.2 } },
      preferences: { iceDominance: { optimum: 0.85, width: 0.6, weight: 1 } },
      spatial: { shape: 'clustered' },
      processSignature: { cryology: 1 },
    },
    {
      id: 'volatile-modified-domain',
      name: 'Volatile Modified Domain',
      level: 'L0_DOMAIN',
      family: 'volatile',
      requirements: { volatileAlteration: { min: 0.12 } },
      preferences: { volatileAlteration: { optimum: 0.8, width: 0.5, weight: 1 } },
      spatial: { shape: 'basin' },
      processSignature: { hydrology: 0.7, sedimentation: 0.5 },
    },
  ]),
  provinces: Object.freeze([
    {
      id: 'fold-mountain-province',
      name: 'Fold Mountain Province',
      level: 'L1_PROVINCE',
      family: 'orogenic',
      allowedParentIds: ['orogenic-domain'],
      requirements: { compressionPotential: { min: 0.2 } },
      spatial: { shape: 'belt', compactness: 0.35, elongation: 0.9 },
      fallbackChildId: 'mid-mountain-belt',
    },
    {
      id: 'ancient-eroded-orogen',
      name: 'Ancient Eroded Orogen',
      level: 'L1_PROVINCE',
      family: 'orogenic',
      allowedParentIds: ['orogenic-domain', 'stable-crust-domain'],
      requirements: { crustalStability: { min: 0.25 } },
      spatial: { shape: 'belt' },
      fallbackChildId: 'erosional-upland',
    },
    {
      id: 'rift-province',
      name: 'Rift Province',
      level: 'L1_PROVINCE',
      family: 'extensional',
      allowedParentIds: ['extensional-domain'],
      requirements: { extensionPotential: { min: 0.2 } },
      spatial: { shape: 'branching' },
      fallbackChildId: 'faulted-rift-terrain',
    },
    {
      id: 'shield-volcano-province',
      name: 'Shield Volcano Province',
      level: 'L1_PROVINCE',
      family: 'volcanic',
      allowedParentIds: ['volcanic-domain'],
      requirements: { volcanicActivity: { min: 0.15 } },
      spatial: { shape: 'radial' },
      fallbackChildId: 'volcanic-upland',
    },
    {
      id: 'impact-basin-province',
      name: 'Impact Basin Province',
      level: 'L1_PROVINCE',
      family: 'impact',
      allowedParentIds: ['impact-dominated-domain', 'stable-crust-domain'],
      requirements: { impactPreservation: { min: 0.18 } },
      spatial: { shape: 'annular' },
      fallbackChildId: 'crater-floor',
    },
    {
      id: 'sedimentary-basin-province',
      name: 'Sedimentary Basin Province',
      level: 'L1_PROVINCE',
      family: 'sedimentary',
      allowedParentIds: ['sedimentary-domain', 'volatile-modified-domain'],
      requirements: { basinDeposition: { min: 0.15 } },
      spatial: { shape: 'basin' },
      fallbackChildId: 'basin-floor',
    },
    {
      id: 'ice-shell-fracture-province',
      name: 'Ice Shell Fracture Province',
      level: 'L1_PROVINCE',
      family: 'cryogeologic',
      allowedParentIds: ['cryogeologic-domain'],
      requirements: { iceDominance: { min: 0.2 } },
      spatial: { shape: 'linear' },
      fallbackChildId: 'fractured-ice-terrain',
    },
  ]),
  localRegions: Object.freeze([
    {
      id: 'high-mountain-core',
      name: 'High Mountain Core',
      level: 'L2_LOCAL_REGION',
      family: 'mountain',
      allowedParentIds: ['fold-mountain-province'],
    },
    {
      id: 'mid-mountain-belt',
      name: 'Mid Mountain Belt',
      level: 'L2_LOCAL_REGION',
      family: 'mountain',
      allowedParentIds: ['fold-mountain-province'],
    },
    {
      id: 'foothills',
      name: 'Foothills',
      level: 'L2_LOCAL_REGION',
      family: 'mountain',
      allowedParentIds: ['fold-mountain-province', 'ancient-eroded-orogen'],
    },
    {
      id: 'intermontane-valley',
      name: 'Intermontane Valley',
      level: 'L2_LOCAL_REGION',
      family: 'valley',
      allowedParentIds: ['fold-mountain-province'],
    },
    {
      id: 'erosional-upland',
      name: 'Erosional Upland',
      level: 'L2_LOCAL_REGION',
      family: 'upland',
      allowedParentIds: ['ancient-eroded-orogen'],
    },
    {
      id: 'rift-axis',
      name: 'Rift Axis',
      level: 'L2_LOCAL_REGION',
      family: 'rift',
      allowedParentIds: ['rift-province'],
    },
    {
      id: 'graben-floor',
      name: 'Graben Floor',
      level: 'L2_LOCAL_REGION',
      family: 'rift',
      allowedParentIds: ['rift-province'],
    },
    {
      id: 'faulted-shoulder',
      name: 'Faulted Shoulder',
      level: 'L2_LOCAL_REGION',
      family: 'rift',
      allowedParentIds: ['rift-province'],
    },
    {
      id: 'faulted-rift-terrain',
      name: 'Faulted Rift Terrain',
      level: 'L2_LOCAL_REGION',
      family: 'rift',
      allowedParentIds: ['rift-province'],
    },
    {
      id: 'volcanic-upland',
      name: 'Volcanic Upland',
      level: 'L2_LOCAL_REGION',
      family: 'volcanic',
      allowedParentIds: ['shield-volcano-province'],
    },
    {
      id: 'crater-floor',
      name: 'Crater Floor',
      level: 'L2_LOCAL_REGION',
      family: 'impact',
      allowedParentIds: ['impact-basin-province'],
    },
    {
      id: 'central-uplift',
      name: 'Central Uplift',
      level: 'L2_LOCAL_REGION',
      family: 'impact',
      allowedParentIds: ['impact-basin-province'],
    },
    {
      id: 'rim-zone',
      name: 'Rim Zone',
      level: 'L2_LOCAL_REGION',
      family: 'impact',
      allowedParentIds: ['impact-basin-province'],
    },
    {
      id: 'ejecta-blanket',
      name: 'Ejecta Blanket',
      level: 'L2_LOCAL_REGION',
      family: 'impact',
      allowedParentIds: ['impact-basin-province'],
    },
    {
      id: 'basin-floor',
      name: 'Basin Floor',
      level: 'L2_LOCAL_REGION',
      family: 'sedimentary',
      allowedParentIds: ['sedimentary-basin-province'],
    },
    {
      id: 'fractured-ice-terrain',
      name: 'Fractured Ice Terrain',
      level: 'L2_LOCAL_REGION',
      family: 'cryogeologic',
      allowedParentIds: ['ice-shell-fracture-province'],
    },
    {
      id: 'denudational-lowland',
      name: 'Denudational Lowland',
      level: 'L2_LOCAL_REGION',
      family: 'orogenic',
      allowedParentIds: ['ancient-eroded-orogen'],
    },
    {
      id: 'volcanic-edifice',
      name: 'Volcanic Edifice',
      level: 'L2_LOCAL_REGION',
      family: 'volcanic',
      allowedParentIds: ['shield-volcano-province'],
    },
    {
      id: 'lava-plain',
      name: 'Lava Plain',
      level: 'L2_LOCAL_REGION',
      family: 'volcanic',
      allowedParentIds: ['shield-volcano-province'],
    },
    {
      id: 'volcanic-flank',
      name: 'Volcanic Flank',
      level: 'L2_LOCAL_REGION',
      family: 'volcanic',
      allowedParentIds: ['shield-volcano-province'],
    },
    {
      id: 'sediment-margin',
      name: 'Basin Margin',
      level: 'L2_LOCAL_REGION',
      family: 'sedimentary',
      allowedParentIds: ['sedimentary-basin-province'],
    },
    {
      id: 'depositional-plain',
      name: 'Depositional Plain',
      level: 'L2_LOCAL_REGION',
      family: 'sedimentary',
      allowedParentIds: ['sedimentary-basin-province'],
    },
    {
      id: 'ice-ridge-zone',
      name: 'Ice Ridge Zone',
      level: 'L2_LOCAL_REGION',
      family: 'cryogeologic',
      allowedParentIds: ['ice-shell-fracture-province'],
    },
    {
      id: 'ice-trough-zone',
      name: 'Ice Trough Zone',
      level: 'L2_LOCAL_REGION',
      family: 'cryogeologic',
      allowedParentIds: ['ice-shell-fracture-province'],
    },
    {
      id: 'chaos-ice-terrain',
      name: 'Disrupted Ice Terrain',
      level: 'L2_LOCAL_REGION',
      family: 'cryogeologic',
      allowedParentIds: ['ice-shell-fracture-province'],
    },
  ]),
  features: Object.freeze(
    [
      'fault',
      'channel',
      'lava-flow',
      'ejecta-ray',
      'glacier',
      'dune-field',
      'fracture',
      'ridge',
      'escarpment',
    ].map((id) => ({ id, name: id, level: 'FEATURE', family: 'feature' })),
  ),
  migrateLegacy(def) {
    const id = String(def?.id || '');
    let action = 'KEEP',
      level = 'L1_PROVINCE';
    if (/FoldMountains/i.test(id)) {
      action = 'SPLIT';
      level = 'L1_PROVINCE';
    } else if (/Hills|Valley|Plain|Regolith|Channel|Dunes|Sediment/i.test(id)) {
      action = 'DEMOTE';
      level = 'L2_LOCAL_REGION';
    } else if (/Rift|Shield|Lava|Basin|Highlands|Compression/i.test(id)) {
      level = 'L1_PROVINCE';
    } else if (/Fault|Fracture|Ridge|Escarpment/i.test(id)) {
      action = 'CONVERT';
      level = 'FEATURE';
    }
    return { legacyId: id, name: def?.name || id, action, level, source: def };
  },
});
const PlanetGeologyGrammar = Object.freeze({
  version: 2,
  rules: Object.freeze([
    {
      parentId: 'fold-mountain-province',
      shape: 'nested-belts',
      children: [
        { id: 'high-mountain-core', weight: 1.05, conditions: { interiorWeight: { min: 0.55 } } },
        {
          id: 'mid-mountain-belt',
          weight: 1,
          conditions: { normalizedDistanceToCenter: { min: 0.28, max: 0.72 } },
        },
        { id: 'foothills', weight: 0.9, conditions: { edgeWeight: { min: 0.48 } } },
        { id: 'intermontane-valley', weight: 0.72, conditions: { localDepressionPotential: { min: 0.58 } } },
      ],
      fallbackChildId: 'mid-mountain-belt',
    },
    {
      parentId: 'ancient-eroded-orogen',
      shape: 'denudational-mosaic',
      children: [
        { id: 'erosional-upland', weight: 1.05, conditions: { localElevationPotential: { min: 0.48 } } },
        { id: 'foothills', weight: 0.78, conditions: { edgeWeight: { min: 0.42 } } },
        { id: 'denudational-lowland', weight: 0.82, conditions: { localDepressionPotential: { min: 0.5 } } },
      ],
      fallbackChildId: 'erosional-upland',
    },
    {
      parentId: 'rift-province',
      shape: 'axial-corridor',
      children: [
        { id: 'rift-axis', weight: 1.1, conditions: { crossAxisCoordinate: { min: 0.68 } } },
        { id: 'graben-floor', weight: 0.92, conditions: { localDepressionPotential: { min: 0.5 } } },
        { id: 'faulted-shoulder', weight: 0.9, conditions: { axisCoordinate: { min: 0.15 } } },
        { id: 'faulted-rift-terrain', weight: 0.72, conditions: { edgeWeight: { min: 0.35 } } },
      ],
      fallbackChildId: 'faulted-rift-terrain',
    },
    {
      parentId: 'shield-volcano-province',
      shape: 'radial-zones',
      children: [
        { id: 'volcanic-edifice', weight: 1.08, conditions: { interiorWeight: { min: 0.5 } } },
        { id: 'volcanic-upland', weight: 0.95, conditions: { localElevationPotential: { min: 0.47 } } },
        {
          id: 'volcanic-flank',
          weight: 0.9,
          conditions: { normalizedDistanceToCenter: { min: 0.3, max: 0.78 } },
        },
        { id: 'lava-plain', weight: 0.78, conditions: { edgeWeight: { min: 0.5 } } },
      ],
      fallbackChildId: 'volcanic-flank',
    },
    {
      parentId: 'impact-basin-province',
      shape: 'concentric-zones',
      children: [
        {
          id: 'central-uplift',
          weight: 0.82,
          conditions: { interiorWeight: { min: 0.72 }, localElevationPotential: { min: 0.45 } },
        },
        {
          id: 'crater-floor',
          weight: 1.08,
          conditions: { interiorWeight: { min: 0.42 }, localDepressionPotential: { min: 0.35 } },
        },
        {
          id: 'rim-zone',
          weight: 1.02,
          conditions: { normalizedDistanceToCenter: { min: 0.62, max: 0.88 } },
        },
        { id: 'ejecta-blanket', weight: 0.75, conditions: { edgeWeight: { min: 0.72 } } },
      ],
      fallbackChildId: 'crater-floor',
    },
    {
      parentId: 'sedimentary-basin-province',
      shape: 'basin-zonation',
      children: [
        { id: 'basin-floor', weight: 1.08, conditions: { localDepressionPotential: { min: 0.4 } } },
        { id: 'depositional-plain', weight: 0.94, conditions: { interiorWeight: { min: 0.35 } } },
        { id: 'sediment-margin', weight: 0.82, conditions: { edgeWeight: { min: 0.55 } } },
      ],
      fallbackChildId: 'depositional-plain',
    },
    {
      parentId: 'ice-shell-fracture-province',
      shape: 'fracture-network',
      children: [
        { id: 'ice-ridge-zone', weight: 1.02, conditions: { localElevationPotential: { min: 0.55 } } },
        { id: 'ice-trough-zone', weight: 0.96, conditions: { localDepressionPotential: { min: 0.55 } } },
        { id: 'chaos-ice-terrain', weight: 0.84, conditions: { edgeWeight: { min: 0.38 } } },
        { id: 'fractured-ice-terrain', weight: 0.9, conditions: { interiorWeight: { min: 0.25 } } },
      ],
      fallbackChildId: 'fractured-ice-terrain',
    },
  ]),
  hash(...v) {
    let h = 2166136261 >>> 0;
    for (const x of v)
      for (const ch of String(x)) {
        h ^= ch.charCodeAt(0);
        h = Math.imul(h, 16777619);
      }
    return h >>> 0;
  },
  childrenOf(id) {
    return this.rules.find((r) => r.parentId === id)?.children || [];
  },
  validate(lib = GeologicalArchetypeLibrary) {
    const errors = [],
      warnings = [],
      ids = new Map();
    for (const group of [lib.domains, lib.provinces, lib.localRegions, lib.features])
      for (const a of group) {
        if (ids.has(a.id)) errors.push('duplicate ' + a.id);
        ids.set(a.id, a);
      }
    for (const p of lib.provinces) {
      for (const id of p.allowedParentIds || [])
        if (ids.get(id)?.level !== 'L0_DOMAIN') errors.push(p.id + ' invalid parent ' + id);
      if (!ids.has(p.fallbackChildId)) errors.push(p.id + ' missing fallback ' + p.fallbackChildId);
    }
    for (const l of lib.localRegions)
      for (const id of l.allowedParentIds || [])
        if (ids.get(id)?.level !== 'L1_PROVINCE') errors.push(l.id + ' invalid parent ' + id);
    return { valid: !errors.length, errors, warnings };
  },
  resolveChildren({ parent, geologicalPotential, localContext = {}, seed = 0 }) {
    const rule = this.rules.find((r) => r.parentId === (parent.id || parent.archetypeId));
    if (!rule) return { dominant: null, weights: [], fallback: null };
    const lc = {
        interiorWeight: 0.5,
        edgeWeight: 0.5,
        localDepressionPotential: 0,
        normalizedDistanceToCenter: 0.5,
        axisCoordinate: 0.5,
        ...localContext,
      },
      eligible = rule.children.filter((x) => {
        const c = x.conditions || {};
        return (
          (c.interiorMin == null || lc.interiorWeight >= c.interiorMin) &&
          (c.edgeMin == null || lc.edgeWeight >= c.edgeMin) &&
          (c.depressionMin == null || lc.localDepressionPotential >= c.depressionMin) &&
          (c.centerMax == null || lc.normalizedDistanceToCenter <= c.centerMax) &&
          (c.axisMax == null || Math.abs(lc.axisCoordinate) <= c.axisMax)
        );
      });
    const list = eligible.length ? eligible : [{ id: rule.fallbackChildId, weight: 1 }],
      scored = list.map((x, n) => ({
        id: x.id,
        score: Math.max(
          0.0001,
          x.weight *
            (0.82 + ((this.hash(seed, parent.id || parent.archetypeId, x.id, n) % 1000) / 1000) * 0.36),
        ),
      })),
      sum = scored.reduce((a, x) => a + x.score, 0);
    const weights = scored
      .map((x) => ({ id: x.id, weight: x.score / sum }))
      .sort((a, b) => b.weight - a.weight);
    return {
      dominant: weights[0]?.id || rule.fallbackChildId,
      weights,
      fallback: rule.fallbackChildId,
      shape: rule.shape,
    };
  },
});
const PlanetGeologyClassification = Object.freeze({
  version: 1,
  levels: {
    L0_DOMAIN: { de: 'Geologischer Großraum', en: 'Geological domain' },
    L1_PROVINCE: { de: 'Geologische Großprovinz', en: 'Major geological province' },
    L2_LOCAL_REGION: { de: 'Lokale geologische Einheit', en: 'Local geological unit' },
    FEATURE: { de: 'Geologisches Merkmal', en: 'Geological feature' },
  },
  terms: {
    'stable-crust-domain': {
      de: 'Stabiles altes Krustengebiet',
      en: 'Stable crustal terrain',
      short: 'Alte, mechanisch stabile Kruste',
      process: 'langfristige Krustenstabilität und geringe Überprägung',
    },
    'orogenic-domain': {
      de: 'Gebirgsbildungs- und Kompressionsgürtel',
      en: 'Orogenic / contractional terrain',
      short: 'Großraum mit kompressiver Deformation und Hebung',
      process: 'Kompression, Krustenverkürzung und Hebung',
    },
    'extensional-domain': {
      de: 'Dehnungs- und Riftgebiet',
      en: 'Extensional / rift terrain',
      short: 'Großraum mit Dehnung und Krustenbruch',
      process: 'Extension, Grabenbildung und Bruchtektonik',
    },
    'volcanic-domain': {
      de: 'Vulkanisch geprägtes Terrain',
      en: 'Volcanic terrain',
      short: 'Durch Vulkanismus und Überprägung dominierter Großraum',
      process: 'Vulkanismus und vulkanische Erneuerung',
    },
    'impact-dominated-domain': {
      de: 'Impaktgeprägtes Krustengebiet',
      en: 'Impact-dominated terrain',
      short: 'Großraum, dessen erhaltene Oberfläche stark von Einschlägen geprägt ist',
      process: 'Impakte und Impakterhaltung',
    },
    'sedimentary-domain': {
      de: 'Sedimentär geprägtes Ablagerungsgebiet',
      en: 'Sedimentary terrain',
      short: 'Großraum mit hoher Sedimentproduktion oder Ablagerung',
      process: 'Sedimenttransport und Ablagerung',
    },
    'cryogeologic-domain': {
      de: 'Kryogeologisch geprägtes Terrain',
      en: 'Cryogeologic terrain',
      short: 'Eisreiche Kruste mit kryogenen Prozessen',
      process: 'Eisdeformation und Kryogeologie',
    },
    'volatile-modified-domain': {
      de: 'Durch Volatile verändertes Terrain',
      en: 'Volatile-modified terrain',
      short: 'Durch mobile oder abgelagerte Volatile veränderte Oberfläche',
      process: 'volatile Modifikation und Transport',
    },
    'fold-mountain-province': {
      de: 'Falten- und Überschiebungsgürtel',
      en: 'Fold-and-thrust belt',
      short: 'Kompressiv deformierter Gebirgsgürtel',
      process: 'Faltung, Überschiebung und Hebung',
    },
    'ancient-eroded-orogen': {
      de: 'Altes erodiertes Orogen',
      en: 'Ancient eroded orogen',
      short: 'Alter, stark abgetragener Gebirgsgürtel',
      process: 'alte Orogenese mit späterer Abtragung',
    },
    'rift-province': {
      de: 'Rift- und Grabensystem',
      en: 'Rift province / graben system',
      short: 'Region aktiver oder fossiler Krustendehnung',
      process: 'Extension, Abschiebungen und Grabenbildung',
    },
    'shield-volcano-province': {
      de: 'Schildvulkan-Provinz',
      en: 'Shield-volcano province',
      short: 'Breit aufgebaute vulkanische Provinz',
      process: 'effusiver Vulkanismus',
    },
    'impact-basin-province': {
      de: 'Großes Impaktbecken',
      en: 'Impact-basin province',
      short: 'Großstruktur eines großen Einschlagbeckens',
      process: 'Großimpakt, Beckenbildung und spätere Überprägung',
    },
    'sedimentary-basin-province': {
      de: 'Sedimentbecken',
      en: 'Sedimentary basin',
      short: 'Region bevorzugter Sedimentakkumulation',
      process: 'Beckenbildung und Sedimentablagerung',
    },
    'ice-shell-fracture-province': {
      de: 'Bruchzone einer Eiskruste',
      en: 'Ice-shell fracture province',
      short: 'Großregion tektonisch beanspruchter Eiskruste',
      process: 'Eisbruch und kryotektonische Deformation',
    },
    'high-mountain-core': { de: 'Hochgebirgskern', en: 'High-relief mountain core' },
    'mid-mountain-belt': { de: 'Mittelgebirgsgürtel', en: 'Moderate-relief mountain belt' },
    foothills: { de: 'Vorgebirgszone', en: 'Foothills' },
    'intermontane-valley': { de: 'Intermontanes Tal', en: 'Intermontane valley' },
    'erosional-upland': { de: 'Erosionshochland', en: 'Erosional upland' },
    'rift-axis': { de: 'Riftachse', en: 'Rift axis' },
    'graben-floor': { de: 'Grabenboden', en: 'Graben floor' },
    'faulted-shoulder': { de: 'Verwerfungsbegrenzte Riftschulter', en: 'Faulted rift shoulder' },
    'faulted-rift-terrain': { de: 'Verwerfungsgeprägtes Riftterrain', en: 'Faulted rift terrain' },
    'volcanic-upland': { de: 'Vulkanisches Hochland', en: 'Volcanic upland' },
    'crater-floor': { de: 'Becken- / Kraterboden', en: 'Crater or basin floor' },
    'central-uplift': { de: 'Zentraler Aufbruch', en: 'Central uplift' },
    'rim-zone': { de: 'Beckenrandzone', en: 'Basin rim zone' },
    'ejecta-blanket': { de: 'Auswurfdecke', en: 'Ejecta blanket' },
    'basin-floor': { de: 'Sedimentbeckenboden', en: 'Sedimentary basin floor' },
    'fractured-ice-terrain': { de: 'Aufgebrochene Eiskruste', en: 'Fractured ice terrain' },
    'denudational-lowland': { de: 'Denudationsniederung', en: 'Denudational lowland' },
    'volcanic-edifice': { de: 'Vulkanbau', en: 'Volcanic edifice' },
    'lava-plain': { de: 'Lavadecke / Lavaebene', en: 'Lava plain' },
    'volcanic-flank': { de: 'Vulkanflanke', en: 'Volcanic flank' },
    'sediment-margin': { de: 'Sedimentbeckenrand', en: 'Sedimentary basin margin' },
    'depositional-plain': { de: 'Ablagerungsebene', en: 'Depositional plain' },
    'ice-ridge-zone': { de: 'Eisrückenzone', en: 'Ice ridge zone' },
    'ice-trough-zone': { de: 'Eisgrabenzone', en: 'Ice trough zone' },
    'chaos-ice-terrain': { de: 'Stark gestörtes Eisterrain', en: 'Disrupted ice terrain' },
  },
  term(id) {
    return this.terms[id] || { de: id, en: id, short: '', process: '' };
  },
  label(entity) {
    if (!entity) return '—';
    const t = this.term(entity.archetypeId || entity.id),
      n = entity.instanceIndex ? ` ${String(entity.instanceIndex).padStart(2, '0')}` : '';
    return t.de + n;
  },
  english(entity) {
    return this.term(entity?.archetypeId || entity?.id).en;
  },
  describe(entity) {
    const t = this.term(entity?.archetypeId || entity?.id);
    return { level: this.levels[entity?.level] || null, ...t };
  },
});
const PlanetL0Runtime = Object.freeze({
  version: 1,
  sampleL0(direction, state = PlanetBuilderP2?.state) {
    const gm = state?.geologyModel;
    if (!gm?.l0) throw Error('L0 state unavailable');
    return PlanetL0Potential.sample(gm.l0, direction);
  },
});
globalThis.PlanetL0Runtime = PlanetL0Runtime;
const PlanetGeologyDomains = Object.freeze({
  version: 2,
  hash(...parts) {
    let h = 2166136261 >>> 0;
    for (const x of parts)
      for (const ch of String(x)) {
        h ^= ch.charCodeAt(0);
        h = Math.imul(h, 16777619);
      }
    return h >>> 0;
  },
  rng(seed) {
    let x = seed >>> 0 || 1;
    return () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 4294967296;
    };
  },
  path(obj, path) {
    return path.split('.').reduce((v, k) => v?.[k], obj);
  },
  requirementsPass(a, p) {
    const map = {
      tectonicActivity: 'tectonics.overallActivity',
      extensionPotential: 'tectonics.extensionPotential',
      compressionPotential: 'tectonics.compressionPotential',
      crustalStability: 'tectonics.crustalStability',
      volcanicActivity: 'volcanism.overallActivity',
      impactPreservation: 'impacts.preservationPotential',
      sedimentProduction: 'transport.sedimentProduction',
      basinDeposition: 'transport.basinDeposition',
      iceDominance: 'cryology.iceDominance',
      volatileAlteration: 'chemistry.volatileAlterationPotential',
    };
    for (const [k, rule] of Object.entries(a.requirements || {})) {
      const v = Number(this.path(p, map[k] || k) ?? 0);
      if (rule?.min != null && v < rule.min * 0.72) return false;
      if (rule?.max != null && v > rule.max) return false;
    }
    return true;
  },
  score(a, p) {
    const q = {
      stable: 0.42 + 0.8 * (p.tectonics?.crustalStability || 0),
      orogenic:
        0.12 + 1.15 * (p.tectonics?.compressionPotential || 0) + 0.38 * (p.tectonics?.overallActivity || 0),
      extensional:
        0.1 + 1.18 * (p.tectonics?.extensionPotential || 0) + 0.28 * (p.volcanism?.fissurePotential || 0),
      volcanic:
        0.1 + 1.2 * (p.volcanism?.overallActivity || 0) + 0.32 * (p.volcanism?.cryovolcanicPotential || 0),
      impact:
        0.14 + 0.95 * (p.impacts?.preservationPotential || 0) + 0.32 * (p.impacts?.saturationPotential || 0),
      sedimentary:
        0.08 + 1.05 * (p.transport?.basinDeposition || 0) + 0.42 * (p.transport?.sedimentProduction || 0),
      cryogeologic:
        0.06 + 1.3 * (p.cryology?.iceDominance || 0) + 0.35 * (p.cryology?.cryovolcanicPotential || 0),
      volatile:
        0.06 + 1.1 * (p.chemistry?.volatileAlterationPotential || 0) + 0.5 * (p.hydrology?.availability || 0),
    };
    return Math.max(0.001, q[a.family] || 0.05);
  },
  unit(r) {
    const y = 2 * r() - 1,
      l = 2 * Math.PI * r(),
      q = Math.sqrt(Math.max(0, 1 - y * y));
    return [q * Math.cos(l), y, q * Math.sin(l)];
  },
  generate(scientific, potential, lib = GeologicalArchetypeLibrary) {
    const planetSeed = potential?.planetSeed ?? scientific?.generator?.seed ?? 0,
      geologySeed = this.hash(planetSeed, 'P5.11', 'domains'),
      eligible = lib.domains.filter((a) => this.requirementsPass(a, potential)),
      fallback = lib.domains.find((a) => a.id === 'stable-crust-domain') || lib.domains[0],
      ranked = (eligible.length ? eligible : [fallback])
        .map((a) => ({ a, score: this.score(a, potential) }))
        .sort((a, b) => b.score - a.score),
      activity =
        (potential.tectonics?.overallActivity || 0) +
        (potential.volcanism?.overallActivity || 0) +
        (potential.impacts?.preservationPotential || 0) +
        (potential.transport?.sedimentProduction || 0) +
        (potential.cryology?.iceDominance || 0),
      count = Math.max(4, Math.min(8, 4 + Math.round(activity * 1.25))),
      r = this.rng(geologySeed),
      instances = [],
      used = new Map();
    for (let n = 0; n < count; n++) {
      const choices = ranked.map((x) => ({ x, w: x.score })),
        total = choices.reduce((q, z) => q + z.w, 0);
      let pick = r() * total,
        chosen = choices[0].x;
      for (const z of choices) {
        pick -= z.w;
        if (pick <= 0) {
          chosen = z.x;
          break;
        }
      }
      const a = chosen.a,
        index = (used.get(a.id) || 0) + 1;
      used.set(a.id, index);
      instances.push(
        Object.freeze({
          id: 'L0-' + n + '-' + a.id,
          archetypeId: a.id,
          name: PlanetGeologyClassification.term(a.id).de + ' ' + String(index).padStart(2, '0'),
          scientificName: PlanetGeologyClassification.term(a.id).en,
          archetypeName: a.name,
          instanceIndex: index,
          family: a.family,
          level: 'L0_DOMAIN',
          seed: this.hash(geologySeed, n, a.id, index),
          shape: a.spatial?.shape || 'clustered',
          centerDirection: this.unit(r),
          axisDirection: this.unit(r),
          scale: 0.25 + r() * 0.34,
          boundaryRoughness: 0.18 + r() * 0.42,
          processScore: chosen.score,
          weight: chosen.score * (0.74 + r() * 0.42),
        }),
      );
    }
    return Object.freeze({
      version: 2,
      planetSeed,
      geologySeed,
      eligibleArchetypes: ranked.map((x) => ({ id: x.a.id, name: x.a.name, score: x.score })),
      instances,
      diagnostics: {
        count: instances.length,
        uniqueArchetypes: used.size,
        usage: Object.fromEntries(used),
        fallbackUsed: !eligible.length,
      },
    });
  },
  sample(state, d) {
    if (!state?.instances?.length) return null;
    const ranked = state.instances
        .map((i) => {
          const dot = Math.max(
              -1,
              Math.min(
                1,
                d[0] * i.centerDirection[0] + d[1] * i.centerDirection[1] + d[2] * i.centerDirection[2],
              ),
            ),
            distance = Math.acos(dot) / Math.PI,
            core = Math.max(0, 1 - distance / Math.max(0.07, i.scale)),
            axis = Math.abs(
              d[0] * i.axisDirection[0] + d[1] * i.axisDirection[1] + d[2] * i.axisDirection[2],
            ),
            shape = i.shape === 'belt' ? 0.19 * (1 - axis) : i.shape === 'branching' ? 0.13 * (1 - axis) : 0;
          return { instance: i, score: Math.max(0.00001, (core + shape) * i.weight) };
        })
        .sort((a, b) => b.score - a.score),
      top = ranked.slice(0, 3),
      sum = top.reduce((a, x) => a + x.score, 0) || 1;
    return {
      dominant: top[0].instance,
      weights: top.map((x) => ({
        id: x.instance.id,
        archetypeId: x.instance.archetypeId,
        weight: x.score / sum,
      })),
    };
  },
});
const PlanetGeologyProvinces = Object.freeze({
  version: 2,
  hash(...p) {
    return PlanetGeologyDomains.hash(...p);
  },
  rng(seed) {
    return PlanetGeologyDomains.rng(seed);
  },
  unit(r) {
    return PlanetGeologyDomains.unit(r);
  },
  path(o, p) {
    return p.split('.').reduce((v, k) => v?.[k], o);
  },
  req(a, p) {
    const map = {
      compressionPotential: 'tectonics.compressionPotential',
      extensionPotential: 'tectonics.extensionPotential',
      crustalStability: 'tectonics.crustalStability',
      volcanicActivity: 'volcanism.overallActivity',
      impactPreservation: 'impacts.preservationPotential',
      basinDeposition: 'transport.basinDeposition',
      iceDominance: 'cryology.iceDominance',
    };
    for (const [k, rule] of Object.entries(a.requirements || {})) {
      const v = Number(this.path(p, map[k] || k) ?? 0);
      if (rule.min != null && v < rule.min * 0.72) return false;
      if (rule.max != null && v > rule.max) return false;
    }
    return true;
  },
  score(a, p) {
    const f = a.family;
    return Math.max(
      0.02,
      f === 'orogenic'
        ? 0.12 + (p.tectonics?.compressionPotential || 0) + (p.tectonics?.crustalStability || 0) * 0.18
        : f === 'extensional'
          ? 0.1 + (p.tectonics?.extensionPotential || 0) + (p.volcanism?.fissurePotential || 0) * 0.3
          : f === 'volcanic'
            ? 0.1 + (p.volcanism?.overallActivity || 0) + 0.25 * (p.volcanism?.hotspotPotential || 0)
            : f === 'impact'
              ? 0.12 + (p.impacts?.preservationPotential || 0) + 0.25 * (p.impacts?.basinPotential || 0)
              : f === 'sedimentary'
                ? 0.08 + (p.transport?.basinDeposition || 0) + 0.4 * (p.transport?.sedimentProduction || 0)
                : f === 'cryogeologic'
                  ? 0.08 + (p.cryology?.iceDominance || 0) + 0.35 * (p.cryology?.shellFracturePotential || 0)
                  : 0.2,
    );
  },
  generate(domainState, potential, lib = GeologicalArchetypeLibrary) {
    const provinces = [],
      diagnostics = [],
      globalUsed = new Map();
    for (const domain of domainState?.instances || []) {
      const compatible = lib.provinces.filter((a) => (a.allowedParentIds || []).includes(domain.archetypeId)),
        eligible = compatible
          .filter((a) => this.req(a, potential))
          .map((a) => ({ a, score: this.score(a, potential) }))
          .sort((x, y) => y.score - x.score),
        pool = eligible.length ? eligible : compatible.map((a) => ({ a, score: this.score(a, potential) }));
      if (!pool.length) {
        diagnostics.push({ domainId: domain.id, generated: 0, reason: 'no-compatible-L1' });
        continue;
      }
      const seed = this.hash(domain.seed, 'P5.11', 'provinces'),
        r = this.rng(seed),
        count = Math.max(1, Math.min(4, 1 + Math.round(domain.processScore * 1.45 + r() * 1.2))),
        localUsed = new Map();
      for (let n = 0; n < count; n++) {
        const choices = pool.map((x) => ({ x, w: x.score })),
          total = choices.reduce((q, z) => q + z.w, 0);
        let pick = r() * total,
          chosen = choices[0].x;
        for (const z of choices) {
          pick -= z.w;
          if (pick <= 0) {
            chosen = z.x;
            break;
          }
        }
        const a = chosen.a,
          index = (globalUsed.get(a.id) || 0) + 1;
        globalUsed.set(a.id, index);
        localUsed.set(a.id, (localUsed.get(a.id) || 0) + 1);
        const jitter = this.unit(r),
          mix = 0.14 + r() * 0.28,
          c = [
            domain.centerDirection[0] * (1 - mix) + jitter[0] * mix,
            domain.centerDirection[1] * (1 - mix) + jitter[1] * mix,
            domain.centerDirection[2] * (1 - mix) + jitter[2] * mix,
          ],
          len = Math.hypot(...c) || 1,
          centerDirection = c.map((v) => v / len),
          shape = a.spatial?.shape || 'clustered',
          scale = Math.max(0.06, domain.scale * (0.18 + r() * 0.34));
        provinces.push(
          Object.freeze({
            id: 'L1-' + domain.id + '-' + n + '-' + a.id,
            level: 'L1_PROVINCE',
            archetypeId: a.id,
            name: PlanetGeologyClassification.term(a.id).de + ' ' + String(index).padStart(2, '0'),
            scientificName: PlanetGeologyClassification.term(a.id).en,
            archetypeName: a.name,
            instanceIndex: index,
            family: a.family,
            parentDomainId: domain.id,
            parentArchetypeId: domain.archetypeId,
            seed: this.hash(seed, n, a.id, index),
            shape,
            centerDirection,
            axisDirection: this.unit(r),
            scale,
            boundaryRoughness: 0.16 + r() * 0.38,
            processScore: chosen.score,
            weight: chosen.score * (0.78 + r() * 0.4),
            fallbackChildId: a.fallbackChildId,
          }),
        );
      }
      diagnostics.push({
        domainId: domain.id,
        generated: count,
        eligible: eligible.length,
        uniqueArchetypes: localUsed.size,
        fallbackUsed: !eligible.length,
      });
    }
    return Object.freeze({
      version: 2,
      geologySeed: this.hash(domainState?.geologySeed || 0, 'P5.11'),
      instances: provinces,
      diagnostics,
      usage: Object.fromEntries(globalUsed),
    });
  },
  sample(state, domainSample, d) {
    const parentId = domainSample?.dominant?.id;
    if (!parentId) return null;
    const list = (state?.instances || []).filter((x) => x.parentDomainId === parentId);
    if (!list.length) return null;
    const ranked = list
        .map((i) => {
          const dot = Math.max(
              -1,
              Math.min(
                1,
                d[0] * i.centerDirection[0] + d[1] * i.centerDirection[1] + d[2] * i.centerDirection[2],
              ),
            ),
            dist = Math.acos(dot) / Math.PI,
            core = Math.max(0, 1 - dist / Math.max(0.05, i.scale)),
            axis = Math.abs(
              d[0] * i.axisDirection[0] + d[1] * i.axisDirection[1] + d[2] * i.axisDirection[2],
            ),
            shape =
              i.shape === 'belt'
                ? 0.2 * (1 - axis)
                : i.shape === 'linear' || i.shape === 'branching'
                  ? 0.14 * (1 - axis)
                  : 0;
          return { instance: i, score: Math.max(0.00001, (core + shape) * i.weight) };
        })
        .sort((a, b) => b.score - a.score),
      top = ranked.slice(0, 3),
      sum = top.reduce((a, x) => a + x.score, 0) || 1;
    return {
      dominant: top[0].instance,
      weights: top.map((x) => ({
        id: x.instance.id,
        archetypeId: x.instance.archetypeId,
        weight: x.score / sum,
      })),
    };
  },
});
const PlanetGeologyLocalResolver = Object.freeze({
  version: 1,
  clamp(v) {
    return Math.max(0, Math.min(1, Number(v) || 0));
  },
  context(province, d) {
    const dot = Math.max(
        -1,
        Math.min(
          1,
          d[0] * province.centerDirection[0] +
            d[1] * province.centerDirection[1] +
            d[2] * province.centerDirection[2],
        ),
      ),
      dist = this.clamp(Math.acos(dot) / Math.PI / Math.max(0.04, province.scale)),
      axis = Math.abs(
        d[0] * province.axisDirection[0] +
          d[1] * province.axisDirection[1] +
          d[2] * province.axisDirection[2],
      ),
      seed = PlanetGeologyDomains.hash(
        province.seed,
        Math.round(d[0] * 8192),
        Math.round(d[1] * 8192),
        Math.round(d[2] * 8192),
      );
    return {
      centerDirection: province.centerDirection,
      normalizedDistanceToCenter: dist,
      normalizedDistanceToBoundary: this.clamp(1 - dist),
      axisCoordinate: axis * 2 - 1,
      crossAxisCoordinate: 1 - axis,
      interiorWeight: this.clamp(1 - dist),
      edgeWeight: dist,
      localElevationPotential: ((seed >>> 8) & 1023) / 1023,
      localDepressionPotential: ((seed >>> 18) & 1023) / 1023,
    };
  },
  resolve(provinceSample, d, potential) {
    const province = provinceSample?.dominant;
    if (!province) return null;
    const localContext = this.context(province, d),
      base = PlanetGeologyGrammar.resolveChildren({
        parent: province,
        geologicalPotential: potential,
        localContext,
        seed: province.seed,
      }),
      lib = new Map(GeologicalArchetypeLibrary.localRegions.map((x) => [x.id, x]));
    return Object.freeze({
      version: 1,
      parentProvinceId: province.id,
      parentArchetypeId: province.archetypeId,
      localContext,
      dominant: base.dominant ? lib.get(base.dominant) || { id: base.dominant, name: base.dominant } : null,
      weights: (base.weights || []).map((x) => ({
        id: x.id,
        name: PlanetGeologyClassification.term(x.id).de,
        scientificName: PlanetGeologyClassification.term(x.id).en,
        weight: x.weight,
      })),
      fallback: base.fallback,
      shape: base.shape,
    });
  },
  sample(provinceState, domainState, d, potential) {
    const domain = PlanetGeologyDomains.sample(domainState, d),
      province = PlanetGeologyProvinces.sample(provinceState, domain, d);
    return this.resolve(province, d, potential);
  },
});
const PlanetGeologyRuntime = Object.freeze({
  version: 1,
  normalizeDirection(direction) {
    if (!Array.isArray(direction) || direction.length < 3)
      throw Error('sampleGeology(direction): direction must be [x,y,z]');
    const x = Number(direction[0]),
      y = Number(direction[1]),
      z = Number(direction[2]),
      len = Math.hypot(x, y, z);
    if (!Number.isFinite(len) || len < 1e-9) throw Error('sampleGeology(direction): invalid direction');
    return [x / len, y / len, z / len];
  },
  sampleGeology(direction, state = PlanetBuilderP2?.state) {
    const d = this.normalizeDirection(direction),
      gm = state?.geologyModel;
    if (!gm?.potential || !gm?.domains || !gm?.provinces)
      throw Error('sampleGeology(direction): geology runtime not initialized');
    const domain = PlanetGeologyDomains.sample(gm.domains, d),
      province = PlanetGeologyProvinces.sample(gm.provinces, domain, d),
      local = PlanetGeologyLocalResolver.resolve(province, d, gm.potential);
    return Object.freeze({
      version: 1,
      direction: Object.freeze(d),
      domain: domain
        ? Object.freeze({ dominant: domain.dominant, weights: Object.freeze(domain.weights || []) })
        : null,
      majorProvince: province
        ? Object.freeze({ dominant: province.dominant, weights: Object.freeze(province.weights || []) })
        : null,
      localRegion: local,
      potential: gm.potential,
      seeds: Object.freeze({
        planet: gm.potential.planetSeed,
        geology: gm.domains.geologySeed,
        province: gm.provinces.geologySeed,
      }),
    });
  },
});
const PlanetBuilderP2 = {
  key: 'forge3d.planetbuilder.p2',
  el: null,
  tab: 'planet',
  geoView: 'potential',
  localResolverVersion: 1,
  generationBusy: false,
  generationRequestId: 0,
  generationTimer: null,
  lastGeneratedSeed: null,
  selected: { geology: 'AncientHighlands', biome: 'ExposedBedrock', surface: 'surface.ExposedBedrock' },
  state: null,
  defaults: () => ({
    schemaVersion: 1,
    generatorVersion: 'PlanetSim',
    mappingVersion: 'P1.0',
    seed: 240923,
    referenceFamily: 'arid',
    scientificGenerator: { mode: 'procedural', template: 'rocky', locks: {} },
    scientificPlanet: {
      modelVersion: 1,
      body: {
        radiusM: 3390000,
        bulkDensityKgM3: 3930,
        ageMa: 4500,
        rotationPeriodS: 88775,
        axialTiltDeg: 25.2,
      },
      composition: { metalFraction: 0.24, silicateFraction: 0.72, iceFraction: 0.02, volatileFraction: 0.02 },
      interior: { differentiation: 0.82, surfaceHeatFluxWm2: 0.03 },
      shell: { mechanicalThicknessM: 50000, maficFraction: 0.35, oxidationState: 0.72 },
      atmosphere: { surfacePressurePa: 650, meanMolarMassKgMol: 0.044 },
      volatiles: { dominantLiquidClass: 'none', globalEquivalentLayerM: 0 },
      thermal: { meanSurfaceTemperatureK: 215, latitudinalContrastK: 35 },
    },
    geologyModel: {
      version: 1,
      potential: null,
      legacyArchetypes: [],
      grammarValidation: null,
      domains: null,
      provinces: null,
    },
    planetProfile: {},
    geologyComposition: [],
    geologyDefinitions: [
      {
        id: 'AncientHighlands',
        name: 'Altes Kraterhochland',
        enabled: true,
        color: '#A87952',
        archetype: 'AncientHighlands',
        macro: {
          heightCharacter: 0.45,
          ruggedness: 0.6,
          regionScale: 0.75,
          density: 0.55,
          valleyCharacter: 0.35,
          maturity: 0.9,
          sedimentMobility: 0.25,
          tectonicActivity: 0.2,
          volcanicActivity: 0.85,
          impactCharacter: 0.15,
          hydrology: 0.1,
          transitionWidth: 0.22,
        },
        advanced: { provinceAffinity: { stableCrust: 1, impact: 0.72 }, hierarchyVersion: 'P3.3B' },
        mappingVersion: 'P1.0',
      },
      {
        id: 'FoldMountains',
        name: 'Junges Faltenhochgebirge',
        enabled: true,
        color: '#C64747',
        archetype: 'FoldMountains',
        macro: {
          heightCharacter: 0.9,
          ruggedness: 0.88,
          regionScale: 0.65,
          density: 0.78,
          valleyCharacter: 0.82,
          maturity: 0.25,
          sedimentMobility: 0.3,
          tectonicActivity: 0.95,
          volcanicActivity: 0.1,
          impactCharacter: 0.18,
          hydrology: 0.42,
          transitionWidth: 0.28,
        },
        advanced: { provinceAffinity: { orogenic: 1 }, hierarchyVersion: 'P3.3B' },
        mappingVersion: 'P1.0',
      },
      {
        id: 'ErodedMountains',
        name: 'Erodiertes Altgebirge',
        enabled: true,
        color: '#B3654C',
        archetype: 'ErodedMountains',
        macro: {
          heightCharacter: 0.66,
          ruggedness: 0.58,
          regionScale: 0.78,
          density: 0.64,
          valleyCharacter: 0.62,
          maturity: 0.82,
          sedimentMobility: 0.48,
          tectonicActivity: 0.45,
          volcanicActivity: 0.08,
          impactCharacter: 0.36,
          hydrology: 0.5,
          transitionWidth: 0.38,
        },
        advanced: { provinceAffinity: { orogenic: 0.68, stableCrust: 0.72 }, hierarchyVersion: 'P3.3B' },
        mappingVersion: 'P1.0',
      },
      {
        id: 'Hills',
        name: 'Hügelland',
        enabled: true,
        color: '#D18A45',
        archetype: 'Hills',
        macro: {
          heightCharacter: 0.38,
          ruggedness: 0.36,
          regionScale: 0.58,
          density: 0.72,
          valleyCharacter: 0.42,
          maturity: 0.62,
          sedimentMobility: 0.52,
          tectonicActivity: 0.2,
          volcanicActivity: 0.05,
          impactCharacter: 0.4,
          hydrology: 0.36,
          transitionWidth: 0.45,
        },
        advanced: {
          provinceAffinity: { stableCrust: 0.72, orogenic: 0.48, sedimentary: 0.42 },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'Plateau',
        name: 'Hochplateau',
        enabled: true,
        color: '#CCB15B',
        archetype: 'Plateau',
        macro: {
          heightCharacter: 0.62,
          ruggedness: 0.25,
          regionScale: 0.72,
          density: 0.42,
          valleyCharacter: 0.2,
          maturity: 0.5,
          sedimentMobility: 0.22,
          tectonicActivity: 0.25,
          volcanicActivity: 0.18,
          impactCharacter: 0.2,
          hydrology: 0.18,
          transitionWidth: 0.26,
        },
        advanced: {
          provinceAffinity: { stableCrust: 0.62, volcanic: 0.55, extensional: 0.42 },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'LowlandPlain',
        name: 'Flachland / Tiefebene',
        enabled: true,
        color: '#8FAE5D',
        archetype: 'LowlandPlain',
        macro: {
          heightCharacter: 0.14,
          ruggedness: 0.12,
          regionScale: 0.86,
          density: 0.72,
          valleyCharacter: 0.18,
          maturity: 0.68,
          sedimentMobility: 0.78,
          tectonicActivity: 0.12,
          volcanicActivity: 0.02,
          impactCharacter: 0.72,
          hydrology: 0.45,
          transitionWidth: 0.52,
        },
        advanced: {
          provinceAffinity: { lowlandBasin: 1, sedimentary: 0.72, impact: 0.28 },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'ValleySystem',
        name: 'Tal- und Nebentalsystem',
        enabled: true,
        color: '#4C82C3',
        archetype: 'ValleySystem',
        macro: {
          heightCharacter: 0.34,
          ruggedness: 0.46,
          regionScale: 0.6,
          density: 0.7,
          valleyCharacter: 0.78,
          maturity: 0.64,
          sedimentMobility: 0.72,
          tectonicActivity: 0.28,
          volcanicActivity: 0.04,
          impactCharacter: 0.66,
          hydrology: 0.82,
          transitionWidth: 0.38,
        },
        advanced: {
          provinceAffinity: { orogenic: 0.58, sedimentary: 0.72, lowlandBasin: 0.48 },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'CanyonSystem',
        name: 'Schlucht-/Canyon-System',
        enabled: true,
        color: '#34B9C8',
        archetype: 'CanyonSystem',
        macro: {
          heightCharacter: 0.58,
          ruggedness: 0.92,
          regionScale: 0.52,
          density: 0.62,
          valleyCharacter: 0.95,
          maturity: 0.54,
          sedimentMobility: 0.32,
          tectonicActivity: 0.24,
          volcanicActivity: 0.04,
          impactCharacter: 0.38,
          hydrology: 0.96,
          transitionWidth: 0.24,
        },
        advanced: {
          provinceAffinity: { stableCrust: 0.48, extensional: 0.64, sedimentary: 0.55 },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'RiftProvince',
        name: 'Rift-/Grabenprovinz',
        enabled: true,
        color: '#8357B8',
        archetype: 'RiftProvince',
        macro: {
          heightCharacter: 0.56,
          ruggedness: 0.78,
          regionScale: 0.68,
          density: 0.52,
          valleyCharacter: 0.66,
          maturity: 0.34,
          sedimentMobility: 0.24,
          tectonicActivity: 0.92,
          volcanicActivity: 0.18,
          impactCharacter: 0.18,
          hydrology: 0.3,
          transitionWidth: 0.3,
        },
        advanced: {
          provinceAffinity: { extensional: 1 },
          requirements: { extension: { min: 0.08, max: 1, feather: 0.05 } },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'CompressionBelt',
        name: 'Kompressions-/Faltengürtel',
        enabled: true,
        color: '#C35B86',
        archetype: 'CompressionBelt',
        macro: {
          heightCharacter: 0.74,
          ruggedness: 0.8,
          regionScale: 0.72,
          density: 0.68,
          valleyCharacter: 0.7,
          maturity: 0.32,
          sedimentMobility: 0.28,
          tectonicActivity: 0.96,
          volcanicActivity: 0.08,
          impactCharacter: 0.22,
          hydrology: 0.36,
          transitionWidth: 0.3,
        },
        advanced: {
          provinceAffinity: { orogenic: 1 },
          requirements: { compression: { min: 0.08, max: 1, feather: 0.05 } },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'VolcanicShield',
        name: 'Schildvulkanprovinz',
        enabled: true,
        color: '#B94635',
        archetype: 'VolcanicShield',
        macro: {
          heightCharacter: 0.62,
          ruggedness: 0.34,
          regionScale: 0.7,
          density: 0.42,
          valleyCharacter: 0.24,
          maturity: 0.18,
          sedimentMobility: 0.16,
          tectonicActivity: 0.38,
          volcanicActivity: 0.92,
          impactCharacter: 0.1,
          hydrology: 0.12,
          transitionWidth: 0.34,
        },
        advanced: {
          provinceAffinity: { volcanic: 1 },
          requirements: { volcanic: { min: 0.08, max: 1, feather: 0.06 } },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'LavaPlain',
        name: 'Lavaebene / Flutbasalt',
        enabled: true,
        color: '#823529',
        archetype: 'LavaPlain',
        macro: {
          heightCharacter: 0.2,
          ruggedness: 0.18,
          regionScale: 0.82,
          density: 0.6,
          valleyCharacter: 0.1,
          maturity: 0.12,
          sedimentMobility: 0.08,
          tectonicActivity: 0.18,
          volcanicActivity: 0.96,
          impactCharacter: 0.08,
          hydrology: 0.08,
          transitionWidth: 0.22,
        },
        advanced: {
          provinceAffinity: { volcanic: 1, lowlandBasin: 0.35 },
          requirements: { volcanic: { min: 0.06, max: 1, feather: 0.05 } },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'ImpactBasin',
        name: 'Einschlagbecken / Kraterboden',
        enabled: true,
        color: '#4E649C',
        archetype: 'ImpactBasin',
        macro: {
          heightCharacter: 0.18,
          ruggedness: 0.36,
          regionScale: 0.36,
          density: 0.22,
          valleyCharacter: 0.2,
          maturity: 0.62,
          sedimentMobility: 0.68,
          tectonicActivity: 0.06,
          volcanicActivity: 0.02,
          impactCharacter: 0.98,
          hydrology: 0.18,
          transitionWidth: 0.18,
        },
        advanced: {
          provinceAffinity: { impact: 1, lowlandBasin: 0.55 },
          requirements: { impact: { min: 0.08, max: 1, feather: 0.05 } },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'CraterRimEjecta',
        name: 'Kraterrand / Ejektadecke',
        enabled: true,
        color: '#D1A64E',
        archetype: 'CraterRimEjecta',
        macro: {
          heightCharacter: 0.54,
          ruggedness: 0.7,
          regionScale: 0.28,
          density: 0.24,
          valleyCharacter: 0.42,
          maturity: 0.34,
          sedimentMobility: 0.38,
          tectonicActivity: 0.08,
          volcanicActivity: 0.04,
          impactCharacter: 0.98,
          hydrology: 0.12,
          transitionWidth: 0.16,
        },
        advanced: {
          provinceAffinity: { impact: 1 },
          requirements: { impact: { min: 0.12, max: 1, feather: 0.05 } },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'SedimentaryBasin',
        name: 'Sedimentbecken / Fächer',
        enabled: true,
        color: '#A88B58',
        archetype: 'SedimentaryBasin',
        macro: {
          heightCharacter: 0.1,
          ruggedness: 0.1,
          regionScale: 0.58,
          density: 0.5,
          valleyCharacter: 0.18,
          maturity: 0.78,
          sedimentMobility: 0.98,
          tectonicActivity: 0.05,
          volcanicActivity: 0.02,
          impactCharacter: 0.78,
          hydrology: 0.72,
          transitionWidth: 0.5,
        },
        advanced: { provinceAffinity: { sedimentary: 1, lowlandBasin: 0.78 }, hierarchyVersion: 'P3.3B' },
        mappingVersion: 'P1.0',
      },
      {
        id: 'DuneSea',
        name: 'Dünenfeld / Erg',
        enabled: true,
        color: '#E3B968',
        archetype: 'DuneSea',
        macro: {
          heightCharacter: 0.18,
          ruggedness: 0.22,
          regionScale: 0.62,
          density: 0.82,
          valleyCharacter: 0.12,
          maturity: 0.44,
          sedimentMobility: 0.92,
          tectonicActivity: 0.02,
          volcanicActivity: 0.0,
          impactCharacter: 0.05,
          hydrology: 0.1,
          transitionWidth: 0.46,
        },
        advanced: {
          provinceAffinity: { sedimentary: 1, lowlandBasin: 0.58 },
          requirements: {
            sediment: { min: 0.12, max: 1, feather: 0.08 },
            windTransport: { min: 0.04, max: 1, feather: 0.04 },
          },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'ChannelPlain',
        name: 'Fluss-/Kanalebene',
        enabled: true,
        color: '#3E8DAE',
        archetype: 'ChannelPlain',
        macro: {
          heightCharacter: 0.12,
          ruggedness: 0.2,
          regionScale: 0.48,
          density: 0.54,
          valleyCharacter: 0.68,
          maturity: 0.6,
          sedimentMobility: 0.84,
          tectonicActivity: 0.04,
          volcanicActivity: 0.0,
          impactCharacter: 0.34,
          hydrology: 0.98,
          transitionWidth: 0.24,
        },
        advanced: { provinceAffinity: { sedimentary: 0.9, lowlandBasin: 0.82 }, hierarchyVersion: 'P3.3B' },
        mappingVersion: 'P1.0',
      },
      {
        id: 'CoastalShelf',
        name: 'Küsten-/Schelfzone',
        enabled: true,
        color: '#58A5A0',
        archetype: 'CoastalShelf',
        macro: {
          heightCharacter: 0.06,
          ruggedness: 0.08,
          regionScale: 0.7,
          density: 0.62,
          valleyCharacter: 0.14,
          maturity: 0.72,
          sedimentMobility: 0.88,
          tectonicActivity: 0.02,
          volcanicActivity: 0.0,
          impactCharacter: 0.32,
          hydrology: 0.96,
          transitionWidth: 0.62,
        },
        advanced: {
          provinceAffinity: { sedimentary: 0.9, lowlandBasin: 1 },
          requirements: {
            hydrology: { min: 0.42, max: 1, feather: 0.1 },
            lowSlope: { min: 0.5, max: 1, feather: 0.12 },
          },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'GlacialIcefield',
        name: 'Gletscher-/Eisfeld',
        enabled: true,
        color: '#B9DDE7',
        archetype: 'GlacialIcefield',
        macro: {
          heightCharacter: 0.34,
          ruggedness: 0.38,
          regionScale: 0.78,
          density: 0.62,
          valleyCharacter: 0.36,
          maturity: 0.52,
          sedimentMobility: 0.18,
          tectonicActivity: 0.18,
          volcanicActivity: 0.0,
          impactCharacter: 0.1,
          hydrology: 0.35,
          transitionWidth: 0.48,
        },
        advanced: {
          provinceAffinity: { cryosphere: 1 },
          requirements: {
            iceAvailability: { min: 0.1, max: 1, feather: 0.06 },
            temperatureK: { min: 30, max: 278, feather: 10 },
          },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'IceRidgeBands',
        name: 'Eisrücken / Deformationsbänder',
        enabled: true,
        color: '#6EC4D7',
        archetype: 'IceRidgeBands',
        macro: {
          heightCharacter: 0.52,
          ruggedness: 0.72,
          regionScale: 0.56,
          density: 0.58,
          valleyCharacter: 0.58,
          maturity: 0.24,
          sedimentMobility: 0.1,
          tectonicActivity: 0.82,
          volcanicActivity: 0.08,
          impactCharacter: 0.06,
          hydrology: 0.1,
          transitionWidth: 0.24,
        },
        advanced: {
          provinceAffinity: { cryosphere: 1, extensional: 0.35 },
          requirements: {
            iceAvailability: { min: 0.14, max: 1, feather: 0.07 },
            temperatureK: { min: 30, max: 285, feather: 12 },
          },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'VolatilePlain',
        name: 'Volatile Ebene',
        enabled: true,
        color: '#9FCB83',
        archetype: 'VolatilePlain',
        macro: {
          heightCharacter: 0.08,
          ruggedness: 0.08,
          regionScale: 0.82,
          density: 0.62,
          valleyCharacter: 0.08,
          maturity: 0.34,
          sedimentMobility: 0.76,
          tectonicActivity: 0.02,
          volcanicActivity: 0.0,
          impactCharacter: 0.04,
          hydrology: 0.14,
          transitionWidth: 0.5,
        },
        advanced: {
          provinceAffinity: { cryosphere: 1, lowlandBasin: 0.52 },
          requirements: {
            iceAvailability: { min: 0.12, max: 1, feather: 0.06 },
            temperatureK: { min: 30, max: 285, feather: 12 },
          },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
      {
        id: 'CryovolcanicProvince',
        name: 'Kryovulkanische Provinz',
        enabled: true,
        color: '#7EAFD2',
        archetype: 'CryovolcanicProvince',
        macro: {
          heightCharacter: 0.46,
          ruggedness: 0.6,
          regionScale: 0.45,
          density: 0.36,
          valleyCharacter: 0.42,
          maturity: 0.14,
          sedimentMobility: 0.08,
          tectonicActivity: 0.36,
          volcanicActivity: 0.88,
          impactCharacter: 0.04,
          hydrology: 0.22,
          transitionWidth: 0.24,
        },
        advanced: {
          provinceAffinity: { cryosphere: 1, volcanic: 0.82 },
          requirements: {
            iceAvailability: { min: 0.1, max: 1, feather: 0.06 },
            volcanic: { min: 0.05, max: 1, feather: 0.05 },
          },
          hierarchyVersion: 'P3.3B',
        },
        mappingVersion: 'P1.0',
      },
    ],
    biomeDefinitions: [
      {
        id: 'ExposedBedrock',
        name: 'ExposedBedrock',
        enabled: true,
        color: 'hsl(0 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.ExposedBedrock',
      },
      {
        id: 'FracturedRock',
        name: 'FracturedRock',
        enabled: true,
        color: 'hsl(47 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.FracturedRock',
      },
      {
        id: 'TalusSlope',
        name: 'TalusSlope',
        enabled: true,
        color: 'hsl(94 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.TalusSlope',
      },
      {
        id: 'RegolithPlain',
        name: 'RegolithPlain',
        enabled: true,
        color: 'hsl(141 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.RegolithPlain',
      },
      {
        id: 'MineralSedimentPlain',
        name: 'MineralSedimentPlain',
        enabled: true,
        color: 'hsl(188 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.MineralSedimentPlain',
      },
      {
        id: 'OrganicSedimentPlain',
        name: 'OrganicSedimentPlain',
        enabled: true,
        color: 'hsl(235 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.OrganicSedimentPlain',
      },
      {
        id: 'DuneField',
        name: 'DuneField',
        enabled: true,
        color: 'hsl(282 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.DuneField',
      },
      {
        id: 'ChannelBed',
        name: 'ChannelBed',
        enabled: true,
        color: 'hsl(329 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.ChannelBed',
      },
      {
        id: 'ShoreDeposit',
        name: 'ShoreDeposit',
        enabled: true,
        color: 'hsl(16 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.ShoreDeposit',
      },
      {
        id: 'SubmergedFloor',
        name: 'SubmergedFloor',
        enabled: true,
        color: 'hsl(63 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.SubmergedFloor',
      },
      {
        id: 'FreshLava',
        name: 'FreshLava',
        enabled: true,
        color: 'hsl(110 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.FreshLava',
      },
      {
        id: 'WeatheredBasalt',
        name: 'WeatheredBasalt',
        enabled: true,
        color: 'hsl(157 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.WeatheredBasalt',
      },
      {
        id: 'CraterEjecta',
        name: 'CraterEjecta',
        enabled: true,
        color: 'hsl(204 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.CraterEjecta',
      },
      {
        id: 'ImpactBasinFloor',
        name: 'ImpactBasinFloor',
        enabled: true,
        color: 'hsl(251 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.ImpactBasinFloor',
      },
      {
        id: 'FrostedGround',
        name: 'FrostedGround',
        enabled: true,
        color: 'hsl(298 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.FrostedGround',
      },
      {
        id: 'IceSheet',
        name: 'IceSheet',
        enabled: true,
        color: 'hsl(345 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.IceSheet',
      },
      {
        id: 'BrokenIce',
        name: 'BrokenIce',
        enabled: true,
        color: 'hsl(32 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.BrokenIce',
      },
      {
        id: 'VolatileIcePlain',
        name: 'VolatileIcePlain',
        enabled: true,
        color: 'hsl(79 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.VolatileIcePlain',
      },
      {
        id: 'DryCanyonFloor',
        name: 'DryCanyonFloor',
        enabled: true,
        color: 'hsl(126 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.DryCanyonFloor',
      },
      {
        id: 'WetValleyFloor',
        name: 'WetValleyFloor',
        enabled: true,
        color: 'hsl(173 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.WetValleyFloor',
      },
      {
        id: 'AridCliff',
        name: 'AridCliff',
        enabled: true,
        color: 'hsl(220 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.AridCliff',
      },
      {
        id: 'ColdShadowSlope',
        name: 'ColdShadowSlope',
        enabled: true,
        color: 'hsl(267 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.ColdShadowSlope',
      },
      {
        id: 'AlpineRock',
        name: 'AlpineRock',
        enabled: true,
        color: 'hsl(314 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.AlpineRock',
      },
      {
        id: 'HydrothermalSurface',
        name: 'HydrothermalSurface',
        enabled: true,
        color: 'hsl(1 55% 55%)',
        allowedGeology: [],
        priority: 0.5,
        transitionWidth: 0.3,
        biological: false,
        surfaceTruthId: 'surface.HydrothermalSurface',
      },
    ],
    surfaceTruthDefinitions: [
      {
        id: 'surface.ExposedBedrock',
        biomeId: 'ExposedBedrock',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.FracturedRock',
        biomeId: 'FracturedRock',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.TalusSlope',
        biomeId: 'TalusSlope',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.RegolithPlain',
        biomeId: 'RegolithPlain',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.MineralSedimentPlain',
        biomeId: 'MineralSedimentPlain',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.OrganicSedimentPlain',
        biomeId: 'OrganicSedimentPlain',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.DuneField',
        biomeId: 'DuneField',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.ChannelBed',
        biomeId: 'ChannelBed',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.ShoreDeposit',
        biomeId: 'ShoreDeposit',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.SubmergedFloor',
        biomeId: 'SubmergedFloor',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.FreshLava',
        biomeId: 'FreshLava',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.WeatheredBasalt',
        biomeId: 'WeatheredBasalt',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.CraterEjecta',
        biomeId: 'CraterEjecta',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.ImpactBasinFloor',
        biomeId: 'ImpactBasinFloor',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.FrostedGround',
        biomeId: 'FrostedGround',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.IceSheet',
        biomeId: 'IceSheet',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.BrokenIce',
        biomeId: 'BrokenIce',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.VolatileIcePlain',
        biomeId: 'VolatileIcePlain',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.DryCanyonFloor',
        biomeId: 'DryCanyonFloor',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.WetValleyFloor',
        biomeId: 'WetValleyFloor',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.AridCliff',
        biomeId: 'AridCliff',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.ColdShadowSlope',
        biomeId: 'ColdShadowSlope',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.AlpineRock',
        biomeId: 'AlpineRock',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
      {
        id: 'surface.HydrothermalSurface',
        biomeId: 'HydrothermalSurface',
        materials: [{ materialId: 'Rock.Neutral', weight: 1 }],
        wetnessResponse: 0,
        frostResponse: 0,
        scatterProfiles: [],
        blendWidth: 0.3,
        rendererFlags: {},
      },
    ],
    materialDefinitions: [
      { id: 'Rock.Neutral', enabled: true },
      { id: 'Rock.DarkMafic', enabled: true },
      { id: 'Rock.Oxidized', enabled: true },
      { id: 'Rock.LightCrust', enabled: true },
      { id: 'Rock.Volcanic', enabled: true },
      { id: 'Rock.Ejecta', enabled: true },
      { id: 'Fines.Dust', enabled: true },
      { id: 'Fines.SandLight', enabled: true },
      { id: 'Fines.SandRed', enabled: true },
      { id: 'Fines.VolcanicAsh', enabled: true },
      { id: 'Fines.Organic', enabled: true },
      { id: 'Sediment.Dry', enabled: true },
      { id: 'Sediment.Wet', enabled: true },
      { id: 'Gravel.Neutral', enabled: true },
      { id: 'Gravel.Mafic', enabled: true },
      { id: 'Gravel.Ice', enabled: true },
      { id: 'Ice.WaterSmooth', enabled: true },
      { id: 'Ice.WaterBroken', enabled: true },
      { id: 'Ice.Nitrogen', enabled: true },
      { id: 'Frost.Surface', enabled: true },
      { id: 'Coast.Deposit', enabled: true },
      { id: 'Dune.Mineral', enabled: true },
      { id: 'Dune.Organic', enabled: true },
      { id: 'Special.Hydrothermal', enabled: true },
    ],
    visualizationPreferences: {},
    metadata: { name: 'P2 Planet Definition' },
  }),
  beginPlanetGeneration(newSeed = true) {
    if (this.generationBusy) {
      const st = document.querySelector('#p2Status');
      if (st) st.textContent = 'P4.6A-1: PlanetSim-Rebuild läuft bereits. Bitte auf Bestätigung warten.';
      return false;
    }
    this.generationBusy = true;
    const requestId = ++this.generationRequestId;
    clearTimeout(this.generationTimer);
    this.render();
    const st = document.querySelector('#p2Status');
    if (st)
      st.textContent = 'P4.6A-1: Erzeuge Planet ' + requestId + ' und übergebe vollständig an PlanetSim …';
    this.generationTimer = setTimeout(() => {
      if (this.generationBusy && this.generationRequestId === requestId) {
        this.generationBusy = false;
        this.render();
        const q = document.querySelector('#p2Status');
        if (q) q.textContent = 'P4.6A-1 Timeout: PlanetSim hat den Rebuild nicht bestätigt.';
      }
    }, 20000);
    this.generateScientific(newSeed, requestId);
    return true;
  },
  finishPlanetGeneration(data) {
    if (!data || Number(data.requestId) !== this.generationRequestId) return;
    clearTimeout(this.generationTimer);
    this.generationBusy = false;
    this.render();
    const st = document.querySelector('#p2Status');
    if (st)
      st.textContent = data.ok
        ? 'Planet ' +
          this.generationRequestId +
          ' · ' +
          (this.lastGenesis?.classification?.name || '') +
          ' · Szenario ' +
          (this.lastGenesis?.scenario || '') +
          ' · Stern ' +
          (this.lastGenesis?.star?.spectralType || '') +
          ' · T ' +
          Math.round(this.state.scientificPlanet?.thermal?.meanSurfaceTemperatureK || 0) +
          ' K · ' +
          ((this.state.scientificPlanet?.atmosphere?.surfacePressurePa || 0) / 1e5).toPrecision(3) +
          ' bar · ' +
          (this.state.scientificPlanet?.volatiles?.dominantLiquidClass || '') +
          ' · Seed ' +
          this.state.seed +
          ' · im PlanetSim aufgebaut.'
        : 'P4.6A-1 Fehler: ' + (data.error || 'Viewer-Rebuild fehlgeschlagen');
  },
  init() {
    globalThis.PlanetSim = globalThis.PlanetSim || {};
    if (!this._generationAckBound) {
      this._generationAckBound = true;
      addEventListener('message', (e) => {
        const m = e.data || {};
        if (m.source === 'ForgePlanetSim' && m.type === 'planetBuilder:scientificWritten')
          this.finishPlanetGeneration(m.data);
        else if (m.source === 'ForgePlanetSim' && m.type === 'planetBuilder:gasCatalog') {
          this.gasCatalog = m.data;
          if (this.state?.bodyClass === 'gas' && this.tab === 'planet') this.render();
        } else if (m.source === 'ForgePlanetSim' && m.type === 'planetBuilder:gasWritten')
          this.finishGas(m.data);
        else if (m.source === 'ForgePlanetSim' && m.type === 'planetBuilder:starWritten')
          this.finishStar(m.data);
        else if (m.source === 'ForgePlanetSim' && m.type === 'planetBuilder:starCatalog') {
          this.starTemplates = m.data.templates;
          if (this.state?.bodyClass === 'star' && this.tab === 'planet') this.render();
        }
      });
    }
    globalThis.PlanetSim.sampleGeology = (direction) =>
      PlanetGeologyRuntime.sampleGeology(direction, this.state);
    this.el = document.querySelector('#planetBuilderP2');
    try {
      this.state = JSON.parse(localStorage.getItem(this.key)) || this.defaults();
    } catch (e) {
      this.state = this.defaults();
    }
    const fresh = this.defaults();
    if (!this.state.scientificPlanet) this.state.scientificPlanet = fresh.scientificPlanet;
    if (!this.state.scientificPlanet.modelVersion) this.state.scientificPlanet.modelVersion = 1;
    if (!this.state.scientificGenerator)
      this.state.scientificGenerator = { mode: 'procedural', template: 'rocky', locks: {} };
    if (!this.state.geologyModel)
      this.state.geologyModel = {
        version: 1,
        potential: null,
        legacyArchetypes: [],
        grammarValidation: null,
      };
    this.refreshGeologyFoundation();
    const pv = document.getElementById('planetSimViewer');
    if (pv)
      pv.addEventListener(
        'load',
        () => {
          const ok = !!pv.contentWindow?.PlanetSim3Core?.ScientificPlanetGenerator;
          if (this.state?.bodyClass === 'star' && !this.state.star?.busy) this.generateStar(false);
          if (this.tab === 'planet') this.render();
          const st = document.querySelector('#p2Status');
          if (st)
            st.textContent = ok
              ? 'P4.3H: Scientific Generator Runtime bereit.'
              : 'P4.3H: Generator Runtime fehlt.';
        },
        { once: true },
      );
    document.querySelector('#openPlanetBuilderP2').onclick = () => this.open();
    document.querySelector('#planetBuilderP2Close').onclick = () => this.close();
    document.querySelectorAll('[data-p2tab]').forEach(
      (b) =>
        (b.onclick = () => {
          this.tab = b.dataset.p2tab;
          this.render();
        }),
    );
    document.querySelector('#p2Save').onclick = () => this.save();
    document.querySelector('#p2Reset').onclick = () => {
      this.state = this.defaults();
      this.save('Lokaler P2-State zurückgesetzt.');
      this.render();
    };
    this.drag();
    this.render();
    setTimeout(() => this.pushGeologyDefinitions(false), 0);
  },
  open() {
    this.el.classList.add('open');
    this.render();
  },
  close() {
    this.el.classList.remove('open');
  },
  save(msg = 'P4.2 Scientific Planet gespeichert. Geologie-Definitionen bleiben unverändert angebunden.') {
    localStorage.setItem(this.key, JSON.stringify(this.state));
    document.querySelector('#p2Status').textContent = msg;
    this.pushGeologyDefinitions(true);
  },
  drag() {
    let d = null,
      bar = document.querySelector('#planetBuilderP2Title');
    bar.onpointerdown = (e) => {
      if (e.target.closest('button')) return;
      let r = this.el.getBoundingClientRect();
      d = [e.clientX - r.left, e.clientY - r.top];
      bar.setPointerCapture(e.pointerId);
    };
    bar.onpointermove = (e) => {
      if (!d) return;
      this.el.style.left = Math.max(0, e.clientX - d[0]) + 'px';
      this.el.style.top = Math.max(42, e.clientY - d[1]) + 'px';
    };
    bar.onpointerup = () => (d = null);
  },
  esc(v) {
    return String(v ?? '').replace(
      /[&<>"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
    );
  },
  listDefs(arr, type) {
    return (
      '<div class="p2-toolbar"><button class="p2-btn" data-act="new">+ Neu</button><button class="p2-btn" data-act="dup">Duplizieren</button></div>' +
      arr
        .map(
          (x) =>
            `<button class="p2-item ${this.selected[type] === x.id ? 'active' : ''}" data-sel="${this.esc(x.id)}"><span class="p2-swatch" style="background:${x.color || '#789'}"></span><span>${this.esc(x.name)}<small style="display:block;color:#6f879a">${this.esc(x.id)} · ${x.enabled ? 'aktiv' : 'inaktiv'}</small></span></button>`,
        )
        .join('')
    );
  },
  bindList(arr, type) {
    document.querySelectorAll('#p2List [data-sel]').forEach(
      (b) =>
        (b.onclick = () => {
          this.selected[type] = b.dataset.sel;
          this.render();
        }),
    );
    let n = document.querySelector('#p2List [data-act="new"]'),
      d = document.querySelector('#p2List [data-act="dup"]');
    if (n)
      n.onclick = () => {
        let id = (type === 'geology' ? 'CustomRegion' : 'CustomBiome') + Date.now().toString().slice(-5),
          base =
            type === 'geology'
              ? {
                  id,
                  name: 'Neue Region',
                  enabled: true,
                  color: '#7aa6c2',
                  archetype: 'custom',
                  macro: Object.fromEntries(
                    [
                      'heightCharacter',
                      'ruggedness',
                      'regionScale',
                      'density',
                      'valleyCharacter',
                      'maturity',
                      'sedimentMobility',
                      'tectonicActivity',
                      'volcanicActivity',
                      'impactCharacter',
                      'hydrology',
                      'transitionWidth',
                    ].map((k) => [k, 0.5]),
                  ),
                  advanced: {},
                  mappingVersion: 'P1.0',
                }
              : {
                  id,
                  name: 'Neues Biom',
                  enabled: true,
                  color: '#6aa88a',
                  allowedGeology: [],
                  priority: 0.5,
                  transitionWidth: 0.3,
                  biological: false,
                  surfaceTruthId: 'surface.' + id,
                };
        arr.push(base);
        this.selected[type] = id;
        this.render();
      };
    if (d)
      d.onclick = () => {
        let x = arr.find((v) => v.id === this.selected[type]);
        if (!x) return;
        let c = JSON.parse(JSON.stringify(x));
        c.id = x.id + '.copy' + Date.now().toString().slice(-3);
        c.name = x.name + ' Kopie';
        arr.push(c);
        this.selected[type] = c.id;
        this.render();
      };
  },
  refreshGeologyFoundation() {
    const gm = this.state.geologyModel || (this.state.geologyModel = { version: 1 });
    try {
      gm.p0 = PlanetBodyTruthP0.fromScientific(this.state.scientificPlanet);
      gm.l0 = PlanetL0Potential.build(gm.p0);
      gm.sampleL0 = (dir) => PlanetL0Potential.sample(gm.l0, dir);
      gm.potential = PlanetGeologyPotential.evaluate(this.state.scientificPlanet);
      gm.legacyArchetypes = (this.state.geologyDefinitions || []).map((x) =>
        GeologicalArchetypeLibrary.migrateLegacy(x),
      );
      gm.grammarValidation = PlanetGeologyGrammar.validate();
      gm.domains = PlanetGeologyDomains.generate(this.state.scientificPlanet, gm.potential);
      gm.provinces = PlanetGeologyProvinces.generate(gm.domains, gm.potential);
    } catch (e) {
      gm.error = e.message;
    }
    return gm;
  },
  render() {
    document
      .querySelectorAll('[data-p2tab]')
      .forEach((b) => b.classList.toggle('active', b.dataset.p2tab === this.tab));
    if (this.tab === 'planet') this.renderPlanet();
    if (this.tab === 'geology') this.renderGeo();
    if (this.tab === 'biome') this.renderBiome();
    if (this.tab === 'surface') this.renderSurface();
  },
  generateScientific(newSeed = false, requestId = 0) {
    this.state.seed = Math.max(0, Math.min(2147483647, Math.trunc(Number(this.state.seed) || 0)));
    const cfg =
        this.state.scientificGenerator ||
        (this.state.scientificGenerator = { mode: 'procedural', template: 'rocky', locks: {} }),
      rawSeed = newSeed
        ? (globalThis.crypto?.getRandomValues
            ? globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
            : Date.now()) >>> 0
        : (Number(this.state.seed) || 240923) >>> 0,
      modelSeed = rawSeed & 0x7fffffff,
      seed = newSeed && modelSeed === this.lastGeneratedSeed ? (modelSeed + 1) & 0x7fffffff : modelSeed,
      locks = cfg.locks || {},
      tpl = 'unconstrained';
    cfg.mode = 'procedural';
    this.state.referenceFamily = null;
    try {
      if (newSeed) {
        this.state.seed = seed;
        this.lastGeneratedSeed = seed;
      }
      let x = (seed ^ 0x9e3779b9) >>> 0;
      const rnd = () => {
          x += 0x6d2b79f5;
          let z = x;
          z = Math.imul(z ^ (z >>> 15), z | 1);
          z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
          return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
        },
        range = (lo, hi) => lo + (hi - lo) * rnd(),
        locked = (k, v) => (locks[k]?.locked ? Number(locks[k].value) : v),
        clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const GEN = PlanetGenesis.generate(seed, { template: cfg.template, locks }),
        sp = GEN.scientificPlanet;
      this.state.scientificPlanet = sp;
      this.lastGenesis = {
        classification: GEN.classification,
        plausibility: GEN.plausibility,
        scenario: sp.generator.scenarioName,
        star: sp.star,
      };
      const comp = sp.composition,
        radiusM = sp.body.radiusM,
        bulkDensityKgM3 = sp.body.bulkDensityKgM3,
        maficFraction = sp.shell.maficFraction,
        oxidationState = sp.shell.oxidationState,
        mechanicalThicknessM = sp.shell.mechanicalThicknessM,
        meanSurfaceTemperatureK = sp.thermal.meanSurfaceTemperatureK,
        latitudinalContrastK = sp.thermal.latitudinalContrastK,
        surfacePressurePa = sp.atmosphere.surfacePressurePa,
        meanMolarMassKgMol = sp.atmosphere.meanMolarMassKgMol,
        surfaceHeatFluxWm2 = sp.interior.surfaceHeatFluxWm2,
        dominantLiquidClass = sp.volatiles.dominantLiquidClass,
        globalEquivalentLayerM = sp.volatiles.globalEquivalentLayerM;
      this.refreshGeologyFoundation();
      localStorage.setItem(this.key, JSON.stringify(this.state));
      const nativeMaterial = sp.shell.surfaceMaterial || 'silicate',
        nativePatch = {
          seed,
          radiusM,
          densityKgM3: bulkDensityKgM3,
          material: nativeMaterial,
          basaltFraction: nativeMaterial === 'silicate' ? maficFraction : 0,
          oxideFraction: nativeMaterial === 'silicate' ? oxidationState : 0,
          crustThicknessM: mechanicalThicknessM,
          meanTemperatureK: meanSurfaceTemperatureK,
          thermalContrastK: latitudinalContrastK,
          pressurePa: surfacePressurePa,
          gasMolarMass: meanMolarMassKgMol,
          heatFluxWm2: surfaceHeatFluxWm2,
          liquid: dominantLiquidClass,
          volatileDepthM: dominantLiquidClass === 'none' ? 0 : globalEquivalentLayerM,
        };
      this.state.planetProfile = { ...this.state.planetProfile, ...nativePatch };
      this.render();
      this.pushGeologyDefinitions(true, requestId);
      document.querySelector('#p2Status').textContent =
        'R1 PlanetGenesis: ' +
        (this.lastGenesis?.classification?.name || '?') +
        ' (Szenario ' +
        (this.lastGenesis?.scenario || '?') +
        ', Stern ' +
        (this.lastGenesis?.star?.spectralType || '?') +
        ') · T ' +
        Math.round(meanSurfaceTemperatureK) +
        ' K · ' +
        (surfacePressurePa / 1e5).toPrecision(3) +
        ' bar · Flüssigkeit ' +
        dominantLiquidClass +
        ' · Seed ' +
        seed +
        ' · vollständige Authority gesendet · warte auf sichtbaren PlanetSim-Rebuild.';
    } catch (e) {
      clearTimeout(this.generationTimer);
      this.generationBusy = false;
      this.render();
      document.querySelector('#p2Status').textContent = 'P4.6A-1 Fehler: ' + e.message;
    }
  },
  toggleScientificLock(key, value) {
    const cfg =
      this.state.scientificGenerator ||
      (this.state.scientificGenerator = { mode: 'custom', template: 'rocky', locks: {} });
    cfg.locks[key] = cfg.locks[key]?.locked ? { locked: false } : { locked: true, value };
  },
  bodyClassSelectHtml() {
    const c = this.state.bodyClass || 'rocky';
    return (
      '<h3>Körperklasse</h3><select id="spBodyClass" style="width:calc(100% - 16px);margin:8px"><optgroup label="Planeten"><option value="rocky"' +
      (c === 'rocky' ? ' selected' : '') +
      '>Gesteinsplanet · Kruste, Geologie, Biome</option><option value="gas"' +
      (c === 'gas' ? ' selected' : '') +
      '>Gasplanet · GasPlanetSim (Gas- und Eisriesen)</option></optgroup><optgroup label="Astronomische Objekte"><option value="star"' +
      (c === 'star' ? ' selected' : '') +
      '>Stern · Hauptreihe O bis M (StarSim)</option></optgroup></select>'
    );
  },
  bindBodyClassSelect() {
    const el = document.querySelector('#spBodyClass');
    if (!el) return;
    el.onchange = (e) => {
      const v0 = e.target.value,
        next = v0 === 'gas' ? 'gas' : v0 === 'star' ? 'star' : 'rocky';
      if (next === (this.state.bodyClass || 'rocky')) return;
      this.state.bodyClass = next;
      localStorage.setItem(this.key, JSON.stringify(this.state));
      if (next === 'star') {
        this.requestStarCatalog();
        this.generateStar(true);
      } else if (next === 'gas') {
        const g = this.state.gas || (this.state.gas = { type: 'jupiter', seed: 240923, profile: null });
        this.requestGasCatalog();
        if (g.profile) this.postGas({ mode: 'apply', profile: g.profile });
        else this.generateGas(false);
      } else {
        this.render();
        this.beginPlanetGeneration(false);
      }
      this.render();
    };
  },
  requestGasCatalog() {
    document
      .getElementById('planetSimViewer')
      ?.contentWindow?.postMessage({ source: 'Forge3D', type: 'planetBuilder:gasCatalog:get' }, '*');
  },
  postGas(value) {
    this.gasBusy = true;
    this.gasRequestId = (this.gasRequestId || 0) + 1;
    const st = document.querySelector('#p2Status');
    if (st) st.textContent = 'GasPlanetSim: Planet wird im Viewer aufgebaut …';
    document
      .getElementById('planetSimViewer')
      ?.contentWindow?.postMessage(
        { source: 'Forge3D', type: 'planetBuilder:gas', requestId: this.gasRequestId, value },
        '*',
      );
    if (this.tab === 'planet') this.render();
  },
  generateGas(newSeed) {
    const g = this.state.gas || (this.state.gas = { type: 'jupiter', seed: 240923, profile: null });
    if (newSeed) {
      const r = globalThis.crypto?.getRandomValues
        ? globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
        : Date.now();
      g.seed = r & 0x7fffffff;
    }
    this.postGas({ mode: 'generate', seed: g.seed, type: g.type });
  },
  finishGas(d) {
    this.gasBusy = false;
    const st = document.querySelector('#p2Status'),
      g = this.state.gas || (this.state.gas = { type: 'jupiter', seed: 240923, profile: null });
    if (d && d.ok) {
      g.profile = d.profile;
      g.derived = d.derived;
      g.seed = d.profile.seed;
      g.edit = {};
      localStorage.setItem(this.key, JSON.stringify(this.state));
      if (st)
        st.textContent =
          'GasPlanetSim: ' +
          ((this.gasCatalog?.families || {})[d.profile.type]?.name || d.profile.type) +
          ' · Seed ' +
          d.profile.seed +
          ' im PlanetSim aufgebaut.';
    } else if (st)
      st.textContent = 'GasPlanetSim Fehler: ' + ((d && d.error) || 'Viewer hat nicht geantwortet');
    if (this.tab === 'planet') this.render();
  },
  renderGasPlanet() {
    const cat = this.gasCatalog,
      g = this.state.gas || (this.state.gas = { type: 'jupiter', seed: 240923, profile: null }),
      p = g.profile,
      d = g.derived || {},
      ed = g.edit || (g.edit = {}),
      fams = cat ? cat.families : {},
      busy = !!this.gasBusy;
    if (!cat) this.requestGasCatalog();
    const L = document.querySelector('#p2List'),
      M = document.querySelector('#p2Mid'),
      D = document.querySelector('#p2Detail'),
      fam = p ? fams[p.type] : null,
      num = (x, n) => (Number.isFinite(x) ? x.toLocaleString('de-DE', { maximumFractionDigits: n }) : '–');
    L.innerHTML =
      this.bodyClassSelectHtml() +
      '<h3>Gasplanet-Generator</h3><label class="p2-note">Familie</label><select id="gpFamily" style="width:calc(100% - 16px);margin:8px"><option value="random"' +
      (g.type === 'random' ? ' selected' : '') +
      '>Zufällig · alle Gasplaneten</option>' +
      Object.entries(fams)
        .map(
          ([id, f]) =>
            '<option value="' +
            id +
            '"' +
            (g.type === id ? ' selected' : '') +
            '>' +
            this.esc(f.name) +
            '</option>',
        )
        .join('') +
      '</select><button class="p2-btn primary" id="gpNew" style="margin:8px 4px 8px 8px"' +
      (busy ? ' disabled' : '') +
      '>' +
      (busy ? 'PLANET WIRD AUFGEBAUT …' : 'NEW PLANET') +
      '</button><button class="p2-btn" id="gpRegen" style="margin:8px 8px 8px 4px"' +
      (busy ? ' disabled' : '') +
      '>REGENERATE</button><div class="p2-note" style="padding:10px">' +
      (cat
        ? 'GasPlanetSim ' +
          this.esc(String(cat.version)) +
          '. NEW PLANET erzeugt einen neuen Seed, REGENERATE denselben. Andere Seeds variieren Radius, Masse, Temperatur und Wolken gekoppelt innerhalb der Familie.'
        : 'Verbindung zum Viewer wird aufgebaut …') +
      '</div>';
    M.innerHTML =
      '<div class="p2-section"><h3>Gasplanet' +
      (fam ? ' · ' + this.esc(fam.name) : '') +
      '</h3><div class="p2-section-body p2-note">' +
      (fam
        ? this.esc(fam.description) + (fam.colourNote ? '<br><br>' + this.esc(fam.colourNote) : '')
        : 'Noch kein Gasplanet aufgebaut.') +
      '<br><br>Der Radius bezieht sich auf das 1-bar-Niveau; es gibt keine feste Oberfläche. Geologie, Biome und Surface gelten nur für Gesteinsplaneten.</div></div>' +
      '<div class="p2-summary"><div class="p2-kpi"><b>' +
      (p ? num(p.massKg / 5.9722e24, 1) : '–') +
      '</b><span>Erdmassen</span></div><div class="p2-kpi"><b>' +
      num(d.gravityMs2, 2) +
      '</b><span>m/s² bei 1 bar</span></div><div class="p2-kpi"><b>' +
      (Number.isFinite(d.scaleHeightM) ? num(d.scaleHeightM / 1000, 1) : '–') +
      '</b><span>Skalenhöhe km</span></div></div>' +
      '<div class="p2-section"><h3>Derived · Read-only</h3><div class="p2-section-body p2-fields"><label>Typ</label><input value="' +
      (d.kind === 'iceGiant' ? 'Eisriese' : d.kind === 'gasGiant' ? 'Gasriese' : '–') +
      '" disabled><label>Mittlere Dichte</label><input value="' +
      num(d.meanDensityKgM3, 0) +
      ' kg/m³" disabled><label>Radius 1 bar</label><input value="' +
      (p ? num(p.radiusM / 1000, 0) + ' km' : '–') +
      '" disabled><label>Jets (Ergebnis)</label><input value="' +
      (Number.isFinite(d.jetCount) ? d.jetCount + ' prograde' : '–') +
      '" disabled><label>Metallizität</label><input value="' +
      (Number.isFinite(d.metallicity) ? num(d.metallicity, 1) + ' × solar' : '–') +
      '" disabled></div></div>' +
      '<div class="p2-section"><h3>Wolkenschichten (aus Sättigungskurven)</h3><div class="p2-section-body p2-fields">' +
      ((d.cloudLayers || [])
        .map(
          (c) =>
            '<label>' +
            this.esc(c.name) +
            '</label><input value="Basis ' +
            num(c.baseBar, 2) +
            ' bar · ' +
            num(c.baseM / 1000, 0) +
            ' km" disabled>',
        )
        .join('') || '<label>–</label><input value="keine" disabled>') +
      '</div></div>';
    const groups = {};
    for (const f of cat ? cat.fields : []) {
      if (f.key === 'seed') continue;
      (groups[f.group] = groups[f.group] || []).push(f);
    }
    const val = (f) => (ed[f.key] !== undefined ? ed[f.key] : p ? p[f.key] : undefined);
    D.innerHTML =
      '<div class="p2-section"><h3>Identität</h3><div class="p2-section-body p2-fields"><label>Name</label><input id="p2PlanetName" value="' +
      this.esc(this.state.metadata.name) +
      '"><label>Seed</label><input id="gpSeed" type="number" value="' +
      (g.seed ?? 240923) +
      '"></div></div>' +
      Object.entries(groups)
        .map(
          ([gn, fs]) =>
            '<div class="p2-section"><h3>' +
            this.esc(gn) +
            '</h3><div class="p2-section-body p2-fields">' +
            fs
              .map((f) => {
                const v = val(f);
                if (f.options)
                  return (
                    '<label>' +
                    this.esc(f.label) +
                    '</label><select data-gpkey="' +
                    f.key +
                    '">' +
                    Object.entries(f.options)
                      .map(
                        ([k, t]) =>
                          '<option value="' +
                          k +
                          '"' +
                          (v === k ? ' selected' : '') +
                          '>' +
                          this.esc(t) +
                          '</option>',
                      )
                      .join('') +
                    '</select>'
                  );
                const fa = f.factor || 1,
                  shown = Number.isFinite(v) ? +(v / fa).toPrecision(6) : '';
                return (
                  '<label title="' +
                  this.esc(f.min / fa + ' … ' + f.max / fa) +
                  '">' +
                  this.esc(f.label) +
                  ' · ' +
                  this.esc(f.unit) +
                  '</label><input type="number" data-gpkey="' +
                  f.key +
                  '" step="any" min="' +
                  f.min / fa +
                  '" max="' +
                  f.max / fa +
                  '" value="' +
                  shown +
                  '">'
                );
              })
              .join('') +
            '</div></div>',
        )
        .join('') +
      '<div class="p2-section"><div class="p2-section-body"><button class="p2-btn primary" id="gpApply"' +
      (busy || !p ? ' disabled' : '') +
      '>ANWENDEN</button><span class="p2-note" style="margin-left:8px">Werte werden im Viewer von GasPlanetSim geprüft (Dichte, Schwerkraft, Skalenhöhe).</span></div></div>';
    this.bindBodyClassSelect();
    const q = (s) => document.querySelector(s);
    q('#gpFamily').onchange = (e) => {
      g.type = e.target.value;
      localStorage.setItem(this.key, JSON.stringify(this.state));
    };
    q('#gpNew').onclick = () => this.generateGas(true);
    q('#gpRegen').onclick = () => this.generateGas(false);
    q('#gpSeed').oninput = (e) => {
      g.seed = Math.max(0, Math.min(2147483647, Math.trunc(Number(e.target.value) || 0)));
    };
    q('#p2PlanetName').oninput = (e) => (this.state.metadata.name = e.target.value);
    for (const el of D.querySelectorAll('[data-gpkey]')) {
      const f = cat.fields.find((x) => x.key === el.dataset.gpkey);
      el.oninput = el.onchange = (e) => {
        if (f.options) {
          ed[f.key] = e.target.value;
          return;
        }
        const n = Number(e.target.value);
        if (Number.isFinite(n))
          ed[f.key] = f.key === 'bandCount' ? Math.round(n * (f.factor || 1)) : n * (f.factor || 1);
      };
    }
    const ap = q('#gpApply');
    if (ap)
      ap.onclick = () =>
        this.postGas({ mode: 'apply', profile: { ...p, ...ed, type: p.type, seed: g.seed } });
  },
  requestStarCatalog() {
    document
      .getElementById('planetSimViewer')
      ?.contentWindow?.postMessage({ source: 'Forge3D', type: 'planetBuilder:starCatalog:get' }, '*');
  },
  starDefaults() {
    return {
      template: 'sun',
      massSun: 1,
      ageGyr: 4.57,
      feh: 0,
      seed: 240923,
      cls: '',
      companion: { on: false, q: 0.5, sepAU: 20 },
      opts: { eclipse: false, exposure: 0.8, boost: 1, filter: 'visible', plasma: 1 },
      derived: null,
      hr: null,
      busy: false,
      error: '',
    };
  },
  postStar(value) {
    const st = this.state.star || (this.state.star = this.starDefaults());
    st.busy = true;
    this.starReq = (this.starReq || 0) + 1;
    const s = document.querySelector('#p2Status');
    if (s) s.textContent = 'StarSim: Stern wird im Viewer aufgebaut …';
    const my = this.starReq,
      send = () =>
        document
          .getElementById('planetSimViewer')
          ?.contentWindow?.postMessage(
            { source: 'Forge3D', type: 'planetBuilder:star', requestId: my, value },
            '*',
          );
    send();
    clearTimeout(this.starRetry);
    let n = 0;
    const tick = () => {
      if (!st.busy || this.starReq !== my || n++ > 60) return;
      send();
      this.starRetry = setTimeout(tick, 700);
    };
    this.starRetry = setTimeout(tick, 700);
  },
  starCompanion() {
    return null;
  },
  generateStar(full) {
    const st = this.state.star || (this.state.star = this.starDefaults());
    this.postStar({
      mode: 'apply',
      massSun: st.massSun,
      ageGyr: st.ageGyr,
      feh: st.feh,
      seed: st.seed,
      companion: this.starCompanion(),
      keepView: !full,
    });
  },
  finishStar(d) {
    const st = this.state.star || (this.state.star = this.starDefaults());
    if (d && Number(d.requestId) !== this.starReq) return;
    st.busy = false;
    const s = document.querySelector('#p2Status');
    if (d && d.ok) {
      st.derived = d.profile;
      st.hr = d.hr;
      st.massSun = d.input.massSun;
      st.ageGyr = d.input.ageGyr;
      st.feh = d.input.feh;
      st.seed = d.input.seed;
      st.error = '';
      try {
        localStorage.setItem(this.key, JSON.stringify(this.state));
      } catch (e) {}
      document
        .getElementById('planetSimViewer')
        ?.contentWindow?.postMessage(
          { source: 'Forge3D', type: 'planetBuilder:starOpt', value: st.opts },
          '*',
        );
      if (s)
        s.textContent =
          'StarSim: ' +
          d.profile.spectralType +
          ' · ' +
          Math.round(d.profile.teffK) +
          ' K · ' +
          d.profile.radiusSun.toFixed(2) +
          ' R☉ · ' +
          d.profile.luminositySun.toPrecision(3) +
          ' L☉ · Seed ' +
          d.profile.seed;
    } else {
      st.error = String((d && d.error) || 'Stern abgelehnt');
      if (s) s.textContent = 'StarSim Fehler: ' + st.error;
    }
    if (this.tab === 'planet') {
      const a = document.activeElement;
      if (a && a.closest && a.closest('#p2List') && a.type === 'range') this.renderStarResults();
      else this.render();
    }
  },
  starFmt(x, n) {
    return Number.isFinite(x) ? Number(x).toLocaleString('de-DE', { maximumFractionDigits: n }) : '–';
  },
  starSci(x, n) {
    if (!Number.isFinite(x) || x === 0) return '0';
    const e = Math.floor(Math.log10(Math.abs(x)));
    return (x / Math.pow(10, e)).toLocaleString('de-DE', { maximumFractionDigits: n }) + '·10^' + e;
  },
  drawStarHR(cv, hr) {
    if (!cv || !hr) return;
    const g = cv.getContext('2d'),
      W = cv.width,
      H = cv.height,
      L0 = Math.log10(2000),
      L1 = Math.log10(60000),
      Y0 = -4.2,
      Y1 = 7;
    const X = (t) => (W - 30) * (1 - (Math.log10(t) - L0) / (L1 - L0)) + 22,
      Y = (l) => (H - 26) * (1 - (Math.log10(l) - Y0) / (Y1 - Y0)) + 6;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#0b1118';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#27323f';
    g.fillStyle = '#8896a6';
    g.font = '10px sans-serif';
    for (const t of [3000, 5000, 10000, 20000, 40000]) {
      g.beginPath();
      g.moveTo(X(t), 6);
      g.lineTo(X(t), H - 20);
      g.stroke();
      g.fillText(t >= 1000 ? t / 1000 + 'k' : t, X(t) - 8, H - 8);
    }
    for (const l of [1e-4, 1e-2, 1, 1e2, 1e4, 1e6]) {
      g.beginPath();
      g.moveTo(22, Y(l));
      g.lineTo(W - 8, Y(l));
      g.stroke();
      g.fillText('10^' + Math.round(Math.log10(l)), 0, Y(l) + 3);
    }
    g.fillStyle = '#8896a6';
    g.fillText('Teff (K)', W / 2 - 20, H - 1);
    g.save();
    g.translate(10, H / 2 + 20);
    g.rotate(-Math.PI / 2);
    g.fillText('L/L☉', 0, 0);
    g.restore();
    g.fillStyle = '#5b7287';
    for (const p of hr.zams) {
      g.beginPath();
      g.arc(X(p[0]), Y(p[1]), 2, 0, 6.3);
      g.fill();
    }
    g.strokeStyle = '#4dd0e1';
    g.lineWidth = 1.6;
    g.beginPath();
    hr.track.forEach((p, i) => {
      const x = X(p[0]),
        y = Y(p[1]);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    });
    g.stroke();
    const s = hr.star;
    g.fillStyle = '#ffd45c';
    g.strokeStyle = '#000';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(X(s[0]), Y(s[1]), 6, 0, 6.3);
    g.fill();
    g.stroke();
  },
  renderStarResults() {
    const st = this.state.star;
    if (!st) return;
    const M = document.querySelector('#p2Mid'),
      D = document.querySelector('#p2Detail');
    if (!M || !D) return;
    const d = st.derived,
      f = (x, n) => this.starFmt(x, n),
      sc = (x, n) => this.starSci(x, n),
      esc = (s) => (this.esc ? this.esc(String(s)) : String(s));
    M.innerHTML =
      '<h3>Hertzsprung-Russell-Diagramm</h3><canvas id="stHR" width="440" height="320" style="width:calc(100% - 16px);margin:8px;background:#0b1118;border-radius:4px"></canvas><div class="p2-note" style="margin:0 8px">Grau: Nullalter-Hauptreihe · Blau: Entwicklung dieser Masse über ihre Lebensdauer · Gelb: der Stern jetzt</div>' +
      (st.error ? '<div class="p2-note" style="margin:8px;color:#f08080">' + esc(st.error) + '</div>' : '');
    this.drawStarHR(M.querySelector('#stHR'), st.hr);
    if (!d) {
      D.innerHTML = '<h3>Datenblatt</h3><div class="p2-note" style="margin:8px">Warte auf den Viewer …</div>';
      return;
    }
    const row = (a, b) => '<tr><td>' + a + '</td><td style="text-align:right">' + b + '</td></tr>',
      sec = (t, rows) =>
        '<h3>' +
        t +
        '</h3><table style="width:calc(100% - 16px);margin:0 8px;font-size:12px">' +
        rows.join('') +
        '</table>',
      a = d.activity,
      w = d.wind,
      i = d.interior,
      c = d.composition,
      ph = d.photosphere,
      h = d.habitableZone,
      r = d.rotation;
    const els = Object.entries(c.elements)
      .sort((x, y) => y[1] - x[1])
      .map((e) => e[0] + ' ' + (e[1] >= 0.01 ? (e[1] * 100).toFixed(2) + ' %' : e[1].toExponential(2)))
      .join(' · ');
    let html =
      sec('Stern ' + esc(d.spectralType), [
        row('Masse', f(d.massSun, 3) + ' M☉'),
        row('Radius', f(d.radiusSun, 3) + ' R☉ (' + f(d.radiusM / 1e6, 0) + ' Mm)'),
        row('Leuchtkraft', f(d.luminositySun, d.luminositySun < 1 ? 5 : 2) + ' L☉'),
        row('Oberflächentemperatur', f(d.teffK, 0) + ' K'),
        row('Farbindex B−V', f(d.colourIndexBV, 2)),
        row('Schwerkraft log g', f(d.loggCgs, 2) + ' (cgs)'),
        row('Alter', f(d.ageGyr, 3) + ' Gyr'),
        row(
          'Lebensdauer Hauptreihe',
          f(d.lifetimeGyr, d.lifetimeGyr < 1 ? 3 : 1) +
            ' Gyr · jetzt ' +
            f(d.mainSequenceFraction * 100, 0) +
            ' %',
        ),
      ]) +
      sec('Zusammensetzung', [
        row('Wasserstoff X', f(c.X * 100, 2) + ' %'),
        row('Helium Y', f(c.Y * 100, 2) + ' %'),
        row('Metalle Z', f(c.Z * 100, 3) + ' %'),
        row('[Fe/H]', f(c.feh, 2)),
        row('Mittleres Molekulargewicht', f(i.meanMolecularWeight, 3)),
      ]) +
      '<div class="p2-note" style="margin:4px 8px;font-size:11px">' +
      els +
      '</div>' +
      sec('Innenaufbau', [
        row(
          'Konvektionshülle',
          i.fullyConvective ? 'ganz konvektiv' : f(i.envelopeDepthR * 100, 0) + ' % des Radius',
        ),
        row('Konvektiver Kern', f(i.coreMassFraction * 100, 0) + ' % der Masse'),
        row('Zentraltemperatur', f(i.centralTemperatureK / 1e6, 1) + ' MK'),
        row('Zentraldichte', f(i.centralDensityKgM3 / 1000, 0) + ' g/cm³'),
        row('Energie: pp / CNO', f(i.ppShare * 100, 0) + ' % / ' + f(i.cnoShare * 100, 0) + ' %'),
      ]) +
      sec('Rotation und Aktivität', [
        row('Rotationsperiode', f(r.periodD, r.periodD < 10 ? 2 : 1) + ' d'),
        row('Äquatorgeschwindigkeit', f(r.equatorialVelocityMs / 1000, 1) + ' km/s'),
        row(
          'Rossby-Zahl',
          a.rossby == null
            ? '– (keine Konvektionshülle)'
            : f(a.rossby, 2) + (a.saturated ? ' (gesättigt)' : ''),
        ),
        row('Röntgen / Gesamt', sc(a.xrayToBol, 1)),
        row(
          'Dipolfeld am Pol',
          f(a.dipoleFieldT * 1e4, a.dipoleFieldT * 1e4 < 10 ? 2 : 0) +
            ' G' +
            (a.fossilField ? ' (fossiles Feld)' : ''),
        ),
        row('Fleckenbedeckung (Modellwert)', f(a.spotFraction * 100, 2) + ' %'),
        row('Aktivitätszyklus', a.cycleYears ? f(a.cycleYears, 1) + ' Jahre' : 'unregelmäßig / keiner'),
        row('Flares (sichtbar)', f(a.flaresPerDay, 3) + ' pro Tag'),
      ]) +
      sec('Sternwind', [
        row('Massenverlust', sc(w.massLossSunPerYr, 1) + ' M☉/Jahr'),
        row('Endgeschwindigkeit', f(w.terminalVelocityMs / 1000, 0) + ' km/s'),
        row('Druck bei 1 AE', f(w.pressureAt1AuPa * 1e9, 3) + ' nPa'),
      ]) +
      sec('Photosphäre', [
        row('Druckskalenhöhe', f(ph.pressureScaleHeightM / 1000, 0) + ' km'),
        row('Granulengröße', f(ph.granuleSizeM / 1e6, 2) + ' Mm'),
        row('Granulenkontrast', f(ph.granuleContrast * 100, 1) + ' %'),
        row('Granulenlebensdauer', f(ph.granuleLifetimeS / 60, 1) + ' min'),
      ]) +
      sec('Planetensystem', [
        row('Habitable Zone', f(h.innerAU, 2) + ' bis ' + f(h.outerAU, 2) + ' AE'),
        row('Gezeitenbindung innerhalb', f(h.tidalLockAU, 2) + ' AE'),
        row('Eislinie', f(d.iceLineAU, 2) + ' AE'),
      ]);
    if (d.companion) {
      const k = d.companion;
      html += sec('Begleiter', [
        row('Typ', esc(k.spectralType)),
        row('Masse', f(k.massSun, 2) + ' M☉'),
        row('Abstand', f(k.separationAU, 1) + ' AE'),
        row('Umlaufzeit', f(k.periodYr, 2) + ' Jahre'),
      ]);
    }
    if (d.warnings && d.warnings.length)
      html +=
        '<h3>Hinweise</h3><div class="p2-note" style="margin:4px 8px;color:#e6c77a">' +
        d.warnings.map(esc).join('<br>') +
        '</div>';
    html +=
      '<div class="p2-note" style="margin:8px;font-size:11px">Modell StarPhysics v1: Anker der Nullalter-Hauptreihe aus typischen Modellwerten, nicht gegen die Primärquellen geprüft. Rotation: Barnes 2007, Aktivität: Wright et al. 2011, Wind: Wood 2005 und Vink 2001.</div>';
    D.innerHTML = html;
  },
  renderStar() {
    const st = this.state.star || (this.state.star = this.starDefaults());
    const L = document.querySelector('#p2List');
    if (!L) return;
    const TP = this.starTemplates || {},
      mS = Math.log(st.massSun / 0.08) / Math.log(100 / 0.08),
      aS = Math.log(Math.max(st.ageGyr, 0.001) / 0.001) / Math.log(13.5 / 0.001),
      f = (x, n) => this.starFmt(x, n);
    const sel = (id, opts, cur) =>
      '<select id="' +
      id +
      '" style="width:calc(100% - 16px);margin:8px">' +
      opts
        .map(
          (o) =>
            '<option value="' + o[0] + '"' + (cur === o[0] ? ' selected' : '') + '>' + o[1] + '</option>',
        )
        .join('') +
      '</select>';
    L.innerHTML =
      this.bodyClassSelectHtml() +
      '<h3>Stern-Generator</h3><label class="p2-note">Vorlage</label>' +
      sel(
        'stTpl',
        [['', '– eigene Werte –']].concat(Object.entries(TP).map(([k, v]) => [k, v.name])),
        st.template || '',
      ) +
      '<label class="p2-note">Masse <b id="stMv">' +
      f(st.massSun, 3) +
      '</b> M☉</label><input id="stM" type="range" min="0" max="1" step=".001" value="' +
      mS +
      '" style="width:calc(100% - 16px);margin:4px 8px">' +
      '<label class="p2-note">Alter <b id="stAv">' +
      f(st.ageGyr, 3) +
      '</b> Gyr</label><input id="stA" type="range" min="0" max="1" step=".001" value="' +
      aS +
      '" style="width:calc(100% - 16px);margin:4px 8px">' +
      '<label class="p2-note">Metallizität [Fe/H] <b id="stFv">' +
      f(st.feh, 2) +
      '</b></label><input id="stF" type="range" min="-1" max=".5" step=".01" value="' +
      st.feh +
      '" style="width:calc(100% - 16px);margin:4px 8px">' +
      '<label class="p2-note">Seed</label><input id="stSeed" type="number" value="' +
      st.seed +
      '" style="width:calc(100% - 16px);margin:4px 8px">' +
      '<button class="p2-btn primary" id="stNew" style="margin:8px 4px 8px 8px">NEUER STERN</button><button class="p2-btn" id="stRegen" style="margin:8px 8px 8px 4px">REGENERATE</button>' +
      '<label class="p2-note">Zufallsstern der Klasse</label><div style="margin:4px 8px">' +
      ['', 'O', 'B', 'A', 'F', 'G', 'K', 'M']
        .map(
          (c) =>
            '<button class="p2-btn" data-stc="' +
            c +
            '" style="margin:2px;padding:3px 8px">' +
            (c || '?') +
            '</button>',
        )
        .join('') +
      '</div>' +
      '<h3>Ansicht</h3><label class="p2-note">Filter</label><select id="stFil" style="width:calc(100% - 16px);margin:4px 8px">' +
      [
        ['composite', 'Komposit: Photosphäre, Chromosphäre und Plasma'],
        ['visible', 'Sichtbares Licht'],
        ['halpha', 'H-alpha 656 nm (Chromosphäre)'],
        ['euv', 'EUV 171/193/211 Å (heißes Plasma, Falschfarbe wie SDO)'],
      ]
        .map(
          (o) =>
            '<option value="' +
            o[0] +
            '"' +
            ((st.opts.filter || 'visible') === o[0] ? ' selected' : '') +
            '>' +
            o[1] +
            '</option>',
        )
        .join('') +
      '</select><label class="p2-note"><input type="checkbox" id="stEcl"' +
      (st.opts.eclipse ? ' checked' : '') +
      '> Finsternis (Korona sichtbar)</label><label class="p2-note">Belichtung <b id="stEv">' +
      f(st.opts.exposure, 2) +
      '</b></label><input id="stE" type="range" min=".4" max="4" step=".05" value="' +
      st.opts.exposure +
      '" style="width:calc(100% - 16px);margin:4px 8px">' +
      '<label class="p2-note">3D-Plasma im sichtbaren Licht</label>' +
      sel(
        'stPlasma',
        [
          ['0', 'Aus'],
          ['0.5', 'Dezent'],
          ['1', 'Normal'],
          ['2', 'Deutlich'],
        ],
        String(st.opts.plasma ?? 1),
      ) +
      '<div class="p2-note" style="margin:8px">Zeit: gemeinsame Zeitsteuerung unter Fenster → Zeitsteuerung.</div>' +
      '<button class="p2-btn" id="stFlare" style="margin:8px">Test: Ausbruch auslösen</button>';
    this.bindBodyClassSelect();
    this.renderStarResults();
    const q = (s) => L.querySelector(s),
      mapM = (v) => 0.08 * Math.pow(100 / 0.08, v),
      mapA = (v) => 0.001 * Math.pow(13.5 / 0.001, v),
      mapS = (v) => 0.05 * Math.pow(2000 / 0.05, v);
    let timer = null;
    const apply = (delay) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        st.template = '';
        this.generateStar(false);
      }, delay || 250);
    };
    q('#stTpl').onchange = (e) => {
      st.template = e.target.value;
      if (st.template)
        this.postStar({
          mode: 'template',
          template: st.template,
          seed: st.seed,
          companion: this.starCompanion(),
          keepView: false,
        });
    };
    q('#stM').oninput = (e) => {
      st.massSun = mapM(+e.target.value);
      q('#stMv').textContent = f(st.massSun, 3);
      apply();
    };
    q('#stA').oninput = (e) => {
      st.ageGyr = mapA(+e.target.value);
      q('#stAv').textContent = f(st.ageGyr, 3);
      apply();
    };
    q('#stF').oninput = (e) => {
      st.feh = +e.target.value;
      q('#stFv').textContent = f(st.feh, 2);
      apply();
    };
    q('#stSeed').onchange = (e) => {
      st.seed = (Number(e.target.value) || 1) >>> 0;
      this.generateStar(false);
    };
    q('#stNew').onclick = () => {
      const r =
        (globalThis.crypto?.getRandomValues
          ? globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
          : Date.now()) & 0x7fffffff;
      st.seed = r;
      st.template = '';
      this.postStar({
        mode: 'random',
        seed: r,
        cls: st.cls || '',
        companion: this.starCompanion(),
        keepView: false,
      });
    };
    q('#stRegen').onclick = () =>
      this.postStar({
        mode: 'apply',
        massSun: st.massSun,
        ageGyr: st.ageGyr,
        feh: st.feh,
        seed: st.seed,
        companion: this.starCompanion(),
        keepView: false,
      });
    L.querySelectorAll('[data-stc]').forEach(
      (b) =>
        (b.onclick = () => {
          st.cls = b.dataset.stc;
          const r =
            (globalThis.crypto?.getRandomValues
              ? globalThis.crypto.getRandomValues(new Uint32Array(1))[0]
              : Date.now()) & 0x7fffffff;
          st.seed = r;
          st.template = '';
          this.postStar({
            mode: 'random',
            seed: r,
            cls: st.cls,
            companion: this.starCompanion(),
            keepView: false,
          });
        }),
    );
    const opt = (v) => {
      try {
        localStorage.setItem(this.key, JSON.stringify(this.state));
      } catch (e) {}
      document
        .getElementById('planetSimViewer')
        ?.contentWindow?.postMessage({ source: 'Forge3D', type: 'planetBuilder:starOpt', value: v }, '*');
    };
    q('#stEcl').onchange = (e) => {
      st.opts.eclipse = e.target.checked;
      opt({ eclipse: st.opts.eclipse });
    };
    q('#stFil').onchange = (e) => {
      st.opts.filter = e.target.value;
      opt({ filter: st.opts.filter });
    };
    q('#stPlasma').onchange = (e) => {
      st.opts.plasma = +e.target.value;
      opt({ plasma: st.opts.plasma });
    };
    q('#stE').oninput = (e) => {
      st.opts.exposure = +e.target.value;
      q('#stEv').textContent = f(st.opts.exposure, 2);
      opt({ exposure: st.opts.exposure });
    };
    q('#stFlare').onclick = () => opt({ flare: true });
    opt({
      eclipse: st.opts.eclipse,
      exposure: st.opts.exposure,
      filter: st.opts.filter || 'visible',
      plasma: st.opts.plasma ?? 1,
    });
  },

  renderPlanet() {
    if (this.state.bodyClass === 'star') return this.renderStar();
    if (this.state.bodyClass === 'gas') return this.renderGasPlanet();
    const sp =
        this.state.scientificPlanet || (this.state.scientificPlanet = this.defaults().scientificPlanet),
      b = sp.body,
      c = sp.composition,
      i = sp.interior,
      sh = sp.shell,
      at = sp.atmosphere,
      v = sp.volatiles,
      t = sp.thermal,
      G = 6.6743e-11,
      mass = ((4 * Math.PI) / 3) * b.radiusM ** 3 * b.bulkDensityKgM3,
      g = (G * mass) / b.radiusM ** 2,
      area = 4 * Math.PI * b.radiusM ** 2,
      esc = Math.sqrt((2 * G * mass) / b.radiusM),
      sum = c.metalFraction + c.silicateFraction + c.iceFraction + c.volatileFraction;
    const gc =
        this.state.scientificGenerator ||
        (this.state.scientificGenerator = { mode: 'procedural', template: 'rocky', locks: {} }),
      templates = Object.assign(
        { random: { name: 'Zufällig · alle Weltentypen' } },
        Object.fromEntries(Object.entries(PlanetGenesis.scenarios).map(([k, v]) => [k, { name: v }])),
      );
    p2List.innerHTML =
      this.bodyClassSelectHtml() +
      '<h3>Scientific Generator</h3><label class="p2-note">Template</label><select id="spTemplate" style="width:calc(100% - 16px);margin:8px">' +
      Object.entries(templates)
        .map(
          ([id, x]) =>
            '<option value="' +
            id +
            '" ' +
            (gc.template === id ? 'selected' : '') +
            '>' +
            x.name +
            '</option>',
        )
        .join('') +
      '</select><button class="p2-btn primary" id="spGenerateNew" style="margin:8px 4px 8px 8px">NEW PLANET</button><button class="p2-btn" id="spRegenerate" style="margin:8px 8px 8px 4px">REGENERATE</button><div class="p2-note" style="padding:10px">NEW PLANET erzeugt automatisch einen neuen Seed. REGENERATE reproduziert denselben Seed. Templates setzen nur wissenschaftliche Priors, keine Geologie.</div>';
    p2Mid.innerHTML = `<div class="p2-section"><h3>Scientific Planet v1</h3><div class="p2-section-body p2-note">PLANET → später GEOLOGIE → BIOME → SURFACE<br><br>Geologie-, Biome- und Surface-Definitionen bleiben in P4.2 unverändert.</div></div><div class="p2-summary"><div class="p2-kpi"><b>${(() => {
      const em = mass / 5.9722e24;
      return em >= 0.01 ? em.toFixed(3) : em >= 0.0001 ? em.toFixed(5) : em.toExponential(3);
    })()}</b><span>Erdmassen</span></div><div class="p2-kpi"><b>${g.toFixed(2)}</b><span>m/s²</span></div><div class="p2-kpi"><b>${(esc / 1000).toFixed(2)}</b><span>Flucht km/s</span></div></div><div class="p2-section"><h3>Derived · Read-only</h3><div class="p2-section-body p2-fields"><label>Masse</label><input value="${mass.toExponential(4)} kg" disabled><label>Oberfläche</label><input value="${(area / 1e12).toFixed(2)} Mio. km²" disabled><label>Kompositionssumme</label><input value="${sum.toFixed(3)}" disabled><label>Modell</label><input value="${sp.generator?.model || 'P4.2 manual'}" disabled><label>Greenhouse</label><input value="${Number(t.greenhouseDeltaK ?? 0).toFixed(1)} K" disabled></div></div>`;
    p2Detail.innerHTML = `<div class="p2-section"><h3>Identity & Body</h3><div class="p2-section-body p2-fields"><label>Name</label><input id="p2PlanetName" value="${this.esc(this.state.metadata.name)}"><label>Seed</label><input id="p2Seed" type="number" value="${this.state.seed}"><label>Radius km</label><input id="spRadius" type="number" value="${b.radiusM / 1000}"><label>Dichte kg/m³</label><input id="spDensity" type="number" value="${b.bulkDensityKgM3}"><label>Körperalter Ma</label><input id="spAge" type="number" value="${b.ageMa}"><label>Rotation h</label><input id="spRotation" type="number" step="0.1" value="${b.rotationPeriodS / 3600}"><label>Achsneigung °</label><input id="spTilt" type="number" step="0.1" value="${b.axialTiltDeg}"></div></div><div class="p2-section"><h3>Bulk Composition</h3><div class="p2-section-body p2-fields"><label>Metall</label><input id="spMetal" type="number" min="0" max="1" step="0.01" value="${c.metalFraction}"><label>Silikat</label><input id="spSilicate" type="number" min="0" max="1" step="0.01" value="${c.silicateFraction}"><label>Eis</label><input id="spIce" type="number" min="0" max="1" step="0.01" value="${c.iceFraction}"><label>Volatile</label><input id="spVolatile" type="number" min="0" max="1" step="0.01" value="${c.volatileFraction}"></div></div><div class="p2-section"><h3>Interior & Shell</h3><div class="p2-section-body p2-fields"><label>Differenzierung</label><input id="spDiff" type="number" min="0" max="1" step="0.01" value="${i.differentiation}"><label>Wärmestrom W/m²</label><input id="spHeat" type="number" min="0" step="0.001" value="${i.surfaceHeatFluxWm2}"><label>Mechanische Schale km</label><input id="spShell" type="number" value="${sh.mechanicalThicknessM / 1000}"><label>Mafischer Anteil</label><input id="spMafic" type="number" min="0" max="1" step="0.01" value="${sh.maficFraction}"><label>Oxidation</label><input id="spOxide" type="number" min="0" max="1" step="0.01" value="${sh.oxidationState}"></div></div><div class="p2-section"><h3>Atmosphere · Volatiles · Thermal</h3><div class="p2-section-body p2-fields"><label>Druck Pa</label><input id="spPressure" type="number" min="0" value="${at.surfacePressurePa}"><label>Molmasse kg/mol</label><input id="spMolar" type="number" step="0.001" value="${at.meanMolarMassKgMol}"><label>Flüssigkeit</label><select id="spLiquid"><option value="none" ${v.dominantLiquidClass === 'none' ? 'selected' : ''}>Keine</option><option value="water" ${v.dominantLiquidClass === 'water' ? 'selected' : ''}>Wasser</option><option value="methane" ${v.dominantLiquidClass === 'methane' ? 'selected' : ''}>Methan/Ethan</option></select><label>Globaläquivalent m</label><input id="spVolDepth" type="number" min="0" value="${v.globalEquivalentLayerM}"><label>Mitteltemperatur K</label><input id="spTemp" type="number" value="${t.meanSurfaceTemperatureK}"><label>Äquator-Pol ΔK</label><input id="spContrast" type="number" min="0" value="${t.latitudinalContrastK}"><label>Stellarer Fluss ⊕</label><input id="spFlux" type="number" min="0.001" step="0.01" value="${t.stellarFluxEarth ?? 1}"><label>Gleichgewicht K</label><input value="${Number(t.equilibriumTemperatureK ?? t.meanSurfaceTemperatureK).toFixed(1)}" disabled><label>Treibhauseffekt ΔK</label><input value="${Number(t.greenhouseDeltaK ?? 0).toFixed(1)}" disabled></div></div>`;
    const bind = (id, obj, key, scale = 1) => {
      const el = document.querySelector('#' + id);
      if (el)
        el.oninput = (e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) obj[key] = n * scale;
        };
    };
    spTemplate.onchange = (e) => {
      gc.template = e.target.value;
    };
    spGenerateNew.disabled = this.generationBusy;
    spRegenerate.disabled = this.generationBusy;
    spGenerateNew.textContent = this.generationBusy ? 'PLANET WIRD AUFGEBAUT …' : 'NEW PLANET';
    spGenerateNew.onclick = () => this.beginPlanetGeneration(true);
    spRegenerate.onclick = () => this.beginPlanetGeneration(false);
    p2PlanetName.oninput = (e) => (this.state.metadata.name = e.target.value);
    p2Seed.oninput = (e) =>
      (this.state.seed = Math.max(0, Math.min(2147483647, Math.trunc(Number(e.target.value) || 0))));
    bind('spRadius', b, 'radiusM', 1000);
    bind('spDensity', b, 'bulkDensityKgM3');
    bind('spAge', b, 'ageMa');
    bind('spRotation', b, 'rotationPeriodS', 3600);
    bind('spTilt', b, 'axialTiltDeg');
    bind('spMetal', c, 'metalFraction');
    bind('spSilicate', c, 'silicateFraction');
    bind('spIce', c, 'iceFraction');
    bind('spVolatile', c, 'volatileFraction');
    bind('spDiff', i, 'differentiation');
    bind('spHeat', i, 'surfaceHeatFluxWm2');
    bind('spShell', sh, 'mechanicalThicknessM', 1000);
    bind('spMafic', sh, 'maficFraction');
    bind('spOxide', sh, 'oxidationState');
    bind('spPressure', at, 'surfacePressurePa');
    bind('spMolar', at, 'meanMolarMassKgMol');
    bind('spVolDepth', v, 'globalEquivalentLayerM');
    bind('spTemp', t, 'meanSurfaceTemperatureK');
    bind('spContrast', t, 'latitudinalContrastK');
    bind('spFlux', t, 'stellarFluxEarth');
    spLiquid.onchange = (e) => (v.dominantLiquidClass = e.target.value);
    this.bindBodyClassSelect();
    const lockMap = {
      spRadius: ['radiusM', () => b.radiusM],
      spDensity: ['bulkDensityKgM3', () => b.bulkDensityKgM3],
      spAge: ['ageMa', () => b.ageMa],
      spRotation: ['rotationPeriodS', () => b.rotationPeriodS],
      spTilt: ['axialTiltDeg', () => b.axialTiltDeg],
      spMetal: ['metalFraction', () => c.metalFraction],
      spSilicate: ['silicateFraction', () => c.silicateFraction],
      spIce: ['iceFraction', () => c.iceFraction],
      spVolatile: ['volatileFraction', () => c.volatileFraction],
      spDiff: ['differentiation', () => i.differentiation],
      spHeat: ['surfaceHeatFluxWm2', () => i.surfaceHeatFluxWm2],
      spShell: ['mechanicalThicknessM', () => sh.mechanicalThicknessM],
      spPressure: ['surfacePressurePa', () => at.surfacePressurePa],
      spTemp: ['meanSurfaceTemperatureK', () => t.meanSurfaceTemperatureK],
      spFlux: ['stellarFluxEarth', () => t.stellarFluxEarth ?? 1],
    };
    for (const [id, [key, get]] of Object.entries(lockMap)) {
      const el = document.querySelector('#' + id);
      if (el) {
        if (gc.locks[key]?.locked) el.style.outline = '1px solid #e4b04a';
        el.title = 'Doppelklick: Generator-Lock';
        el.ondblclick = () => {
          this.toggleScientificLock(key, get());
          this.render();
        };
      }
    }
  },
  pushGeologyDefinitions(rebuild = true, requestId = 0) {
    const defs = JSON.parse(JSON.stringify(this.state?.geologyDefinitions || []));
    const gm = this.refreshGeologyFoundation();
    this.state.mappingVersion = 'P4.5-unified-planet-authority';
    const clean = (v) => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'function' ? undefined : x)));
    const authority = {
      version: 'P4.5',
      seed: this.state.seed,
      p0: clean(gm.p0 || null),
      l0: clean(gm.l0 || null),
      potential: clean(gm.potential || null),
      hierarchy: { domains: clean(gm.domains || null), provinces: clean(gm.provinces || null) },
      geologyDefinitions: defs,
      biomes: clean(this.state.biomeDefinitions || []),
      surfaces: clean(this.state.surfaceTruth || this.state.surfaceDefinitions || []),
      templateAuthority: false,
      referenceFamilyAuthority: false,
    };
    const viewer = document.getElementById('planetSimViewer');
    viewer?.contentWindow?.postMessage(
      { source: 'Forge3D', type: 'planetBuilder:authority', requestId, value: authority },
      '*',
    );
    if (this.state?.bodyClass !== 'gas')
      viewer?.contentWindow?.postMessage(
        {
          source: 'Forge3D',
          type: 'planetBuilder:scientific',
          requestId,
          value: {
            seed: this.state.seed,
            p0: authority.p0,
            l0: authority.l0,
            scientificPlanet: clean(this.state.scientificPlanet),
          },
        },
        '*',
      );
    if (rebuild) {
      const st = document.querySelector('#p2Status');
      if (st)
        st.textContent =
          'P5.1–P5.3: Potential, Archetypbibliothek und Grammar aktualisiert · noch keine Regionskarte.';
    }
    return defs.length;
  },
  renderGeo() {
    const gm = this.refreshGeologyFoundation(),
      p = gm.potential || {},
      fmt = (v) => Number(v ?? 0).toFixed(3),
      domains = gm.domains?.instances || [],
      provinces = gm.provinces?.instances || [],
      selectedDomain =
        (this.selectedGeoDomain && domains.find((x) => x.id === this.selectedGeoDomain)) ||
        domains[0] ||
        null,
      domainProvinces = selectedDomain ? provinces.filter((x) => x.parentDomainId === selectedDomain.id) : [],
      selectedProvince =
        (this.selectedGeoProvince && domainProvinces.find((x) => x.id === this.selectedGeoProvince)) ||
        domainProvinces[0] ||
        null;
    this.selectedGeoDomain = selectedDomain?.id || null;
    this.selectedGeoProvince = selectedProvince?.id || null;
    p2List.innerHTML =
      '<h3>Geological Domains · L0</h3>' +
      (domains
        .map(
          (d) =>
            `<button class="p2-item ${d.id === this.selectedGeoDomain ? 'active' : ''}" data-domain="${this.esc(d.id)}"><span>${this.esc(d.name)}<small style="display:block;color:#6f879a">${this.esc(d.archetypeId)} · ${d.shape}</small></span></button>`,
        )
        .join('') || '<div class="p2-note" style="padding:10px">Keine L0-Domains erzeugt.</div>') +
      '<details class="p2-section p2-adv"><summary class="p2-section-body">Modell & Bibliotheken</summary><div class="p2-section-body"><button class="p2-btn" id="geoTechPotential">P5.1 Potential</button> <button class="p2-btn" id="geoTechLibrary">P5.2 Archetypen</button> <button class="p2-btn" id="geoTechGrammar">P5.3 Grammar</button></div></details>';
    p2Mid.innerHTML =
      `<div class="p2-section"><h3>${selectedDomain ? this.esc(selectedDomain.name) : 'L1 Major Provinces'}</h3><div class="p2-section-body p2-note">Major Provinces innerhalb der aktuell gewählten L0-Domain.</div></div>` +
      (domainProvinces
        .map(
          (x) =>
            `<button class="p2-item ${x.id === this.selectedGeoProvince ? 'active' : ''}" data-province="${this.esc(x.id)}"><span>${this.esc(x.name)}<small style="display:block;color:#6f879a">${this.esc(x.archetypeId)} · ${x.shape} · scale ${fmt(x.scale)}</small></span></button>`,
        )
        .join('') ||
        '<div class="p2-note" style="padding:10px">Keine kompatiblen L1-Provinzen in dieser Domain.</div>');
    const samples = selectedProvince
      ? [
          [selectedProvince.centerDirection, 'Zentrum'],
          [
            [
              selectedProvince.centerDirection[0] * 0.7 + selectedProvince.axisDirection[0] * 0.3,
              selectedProvince.centerDirection[1] * 0.7 + selectedProvince.axisDirection[1] * 0.3,
              selectedProvince.centerDirection[2] * 0.7 + selectedProvince.axisDirection[2] * 0.3,
            ],
            'Achse',
          ],
          [
            [
              selectedProvince.centerDirection[0] * 0.82 - selectedProvince.axisDirection[0] * 0.18,
              selectedProvince.centerDirection[1] * 0.82 - selectedProvince.axisDirection[1] * 0.18,
              selectedProvince.centerDirection[2] * 0.82 - selectedProvince.axisDirection[2] * 0.18,
            ],
            'Übergang',
          ],
        ].map(([d, label]) => {
          const n = Math.hypot(...d) || 1,
            dir = d.map((v) => v / n),
            provinceSample = {
              dominant: selectedProvince,
              weights: [{ id: selectedProvince.id, weight: 1 }],
            },
            local = PlanetGeologyLocalResolver.resolve(provinceSample, dir, p);
          return { label, dir, local };
        })
      : [];
    p2Detail.innerHTML =
      `<div class="p2-section"><h3>L2 Local Region Layer</h3><div class="p2-section-body p2-note">${selectedProvince ? 'Echte Runtime-Auflösung durch PlanetGeologyLocalResolver innerhalb ' + this.esc(selectedProvince.name) : 'Wähle eine L1-Provinz.'}</div></div>` +
      (() => {
        const byId = new Map();
        for (const x of samples) {
          for (const w of x.local?.weights || []) {
            const q = byId.get(w.id) || { id: w.id, name: w.name, weight: 0, hits: 0 };
            q.weight += w.weight;
            q.hits++;
            byId.set(w.id, q);
          }
        }
        return [...byId.values()]
          .sort((a, b) => b.weight - a.weight)
          .map(
            (x) =>
              `<div class="p2-section"><h3>${this.esc(x.name)}</h3><div class="p2-section-body p2-fields"><label>L2-ID</label><input value="${this.esc(x.id)}" disabled><label>Parent L1</label><input value="${this.esc(selectedProvince?.id || '')}" disabled><label>Probe-Gewicht</label><input value="${((x.weight / Math.max(1, x.hits)) * 100).toFixed(1)}%" disabled></div></div>`,
          )
          .join('');
      })() +
      samples
        .map(
          (x) =>
            `<div class="p2-section"><h3>Checkpoint · ${x.label}</h3><div class="p2-section-body p2-note"><b>${this.esc(x.local?.dominant?.id || 'Kein L2')}</b><br>L0 ${this.esc(selectedDomain?.id || '–')} → L1 ${this.esc(selectedProvince?.id || '–')} → L2 ${this.esc(x.local?.dominant?.id || '–')} → Terrain-Makro → planet.sample()</div></div></div>`,
        )
        .join('') +
      `<div class="p2-section"><h3>Hierarchy Runtime</h3><div class="p2-section-body p2-fields"><label>L0 Domains</label><input value="${domains.length}" disabled><label>L1 Provinces</label><input value="${provinces.length}" disabled><label>L2 Resolver</label><input value="PlanetGeologyLocalResolver.resolve()" disabled></div></div>`;
    document.querySelectorAll('#p2List [data-domain]').forEach(
      (x) =>
        (x.onclick = () => {
          this.selectedGeoDomain = x.dataset.domain;
          this.selectedGeoProvince = null;
          this.renderGeo();
        }),
    );
    document.querySelectorAll('#p2Mid [data-province]').forEach(
      (x) =>
        (x.onclick = () => {
          this.selectedGeoProvince = x.dataset.province;
          this.renderGeo();
        }),
    );
    const tech = (mode) => {
      const old = this.geoView;
      this.geoView = mode;
      this.renderGeoTechnical?.();
    };
    const bp = document.querySelector('#geoTechPotential'),
      bl = document.querySelector('#geoTechLibrary'),
      bg = document.querySelector('#geoTechGrammar');
    if (bp) bp.onclick = () => this.renderGeoTechnical('potential');
    if (bl) bl.onclick = () => this.renderGeoTechnical('library');
    if (bg) bg.onclick = () => this.renderGeoTechnical('grammar');
  },
  renderGeoTechnical(mode = 'potential') {
    const gm = this.refreshGeologyFoundation(),
      p = gm.potential || {},
      fmt = (v) => Number(v ?? 0).toFixed(3);
    p2List.innerHTML =
      '<h3>Geologie · Technik</h3><button class="p2-item" id="geoBackHierarchy">← Domain → Province → Local</button>';
    if (mode === 'potential') {
      p2Mid.innerHTML = [
        'Interior',
        'Tectonics',
        'Volcanism',
        'Impacts',
        'Weathering',
        'Transport',
        'Hydrology',
        'Cryology',
        'Chemistry',
      ]
        .map((t) => {
          const obj = p[t.toLowerCase()] || {};
          return `<div class="p2-section"><h3>${t}</h3><div class="p2-section-body p2-fields">${Object.entries(
            obj,
          )
            .map(([k, v]) => `<label>${this.esc(k)}</label><input value="${fmt(v)}" disabled>`)
            .join('')}</div></div>`;
        })
        .join('');
      p2Detail.innerHTML =
        '<div class="p2-section"><h3>P5.1</h3><div class="p2-section-body p2-note">Scientific Planet → Geological Potential</div></div>';
    } else if (mode === 'library') {
      const L = GeologicalArchetypeLibrary;
      p2Mid.innerHTML = [
        ['L0 Domains', L.domains],
        ['L1 Provinces', L.provinces],
        ['L2 Local', L.localRegions],
        ['Features', L.features],
      ]
        .map(
          ([t, a]) =>
            `<div class="p2-section"><h3>${t}</h3><div class="p2-section-body">${a.map((x) => `<div class="p2-note"><b>${this.esc(x.name)}</b><br>${this.esc(x.id)}</div>`).join('')}</div></div>`,
        )
        .join('');
      p2Detail.innerHTML =
        '<div class="p2-section"><h3>P5.2</h3><div class="p2-section-body p2-note">Archetype Library</div></div>';
    } else {
      p2Mid.innerHTML = PlanetGeologyGrammar.rules
        .map(
          (r) =>
            `<div class="p2-section"><h3>${this.esc(r.parentId)}</h3><div class="p2-section-body p2-note">${r.children.map((c) => this.esc(c.id)).join(' · ')}<br>Fallback: ${this.esc(r.fallbackChildId)}</div></div>`,
        )
        .join('');
      p2Detail.innerHTML =
        '<div class="p2-section"><h3>P5.3</h3><div class="p2-section-body p2-note">Parent/Child Geological Grammar</div></div>';
    }
    document.querySelector('#geoBackHierarchy').onclick = () => this.renderGeo();
  },
  renderBiome() {
    let a = this.state.biomeDefinitions,
      x = a.find((v) => v.id === this.selected.biome) || a[0];
    this.selected.biome = x.id;
    p2List.innerHTML = this.listDefs(a, 'biome');
    p2Mid.innerHTML = `<div class="p2-section"><h3>Biome-Bibliothek</h3><div class="p2-section-body p2-note">P2 stellt alle abiotischen Biome als editierbare Definitionen bereit. Resolver-Auswertung beginnt erst in P4.</div></div><div class="p2-section"><h3>Geologie-Eignung</h3><div class="p2-section-body">${x.allowedGeology.length ? x.allowedGeology.map((g) => `<span class="p2-chip">${g}</span>`).join('') : 'Alle / noch nicht eingeschränkt'}</div></div>`;
    p2Detail.innerHTML = `<div class="p2-section"><h3>BiomeDefinition</h3><div class="p2-section-body p2-fields"><label>Name</label><input id="p2Name" value="${this.esc(x.name)}"><label>Aktiv</label><input id="p2Enabled" type="checkbox" ${x.enabled ? 'checked' : ''}><label>Farbe</label><input id="p2Color" type="color" value="${x.color.startsWith('#') ? x.color : '#6a9a83'}"><label>Priorität</label><input id="p2Priority" type="number" min="0" max="1" step="0.01" value="${x.priority}"><label>Übergangsbreite</label><input id="p2Blend" type="number" min="0" max="1" step="0.01" value="${x.transitionWidth}"><label>Surface Truth</label><input value="${x.surfaceTruthId}" disabled></div></div><details class="p2-section p2-adv"><summary class="p2-section-body">Erweitert / Resolver</summary><div class="p2-section-body p2-note">climateRange, hydrology, topography und substrate sind vorbereitete Resolver-Schemas. Keine Auswertung in P2.</div></details>`;
    this.bindList(a, 'biome');
    p2Name.oninput = (e) => (x.name = e.target.value);
    p2Enabled.onchange = (e) => {
      x.enabled = e.target.checked;
      this.render();
    };
    p2Color.oninput = (e) => (x.color = e.target.value);
    p2Priority.oninput = (e) => (x.priority = Number(e.target.value));
    p2Blend.oninput = (e) => (x.transitionWidth = Number(e.target.value));
  },
  renderSurface() {
    let a = this.state.surfaceTruthDefinitions,
      x = a.find((v) => v.id === this.selected.surface) || a[0];
    this.selected.surface = x.id;
    p2List.innerHTML =
      '<h3>Surface Truth</h3>' +
      a
        .map(
          (v) =>
            `<button class="p2-item ${v.id === x.id ? 'active' : ''}" data-sel="${v.id}">${v.biomeId}</button>`,
        )
        .join('');
    p2Mid.innerHTML = `<div class="p2-section"><h3>Materialbibliothek</h3><div class="p2-section-body">${this.state.materialDefinitions.map((m) => `<span class="p2-chip">${m.id}</span>`).join('')}</div></div>`;
    p2Detail.innerHTML = `<div class="p2-section"><h3>SurfaceTruthDefinition</h3><div class="p2-section-body p2-fields"><label>Biome</label><input value="${x.biomeId}" disabled><label>Blendbreite</label><input id="p2SurfBlend" type="number" min="0" max="1" step="0.01" value="${x.blendWidth}"><label>Nässeantwort</label><input id="p2Wet" type="number" min="0" max="1" step="0.01" value="${x.wetnessResponse}"><label>Frostantwort</label><input id="p2Frost" type="number" min="0" max="1" step="0.01" value="${x.frostResponse}"></div></div><div class="p2-section"><h3>Materialmix</h3><div class="p2-section-body">${x.materials.map((m) => `<span class="p2-chip">${m.materialId} · ${m.weight}</span>`).join('')}</div></div>`;
    document.querySelectorAll('#p2List [data-sel]').forEach(
      (b) =>
        (b.onclick = () => {
          this.selected.surface = b.dataset.sel;
          this.render();
        }),
    );
    p2SurfBlend.oninput = (e) => (x.blendWidth = Number(e.target.value));
    p2Wet.oninput = (e) => (x.wetnessResponse = Number(e.target.value));
    p2Frost.oninput = (e) => (x.frostResponse = Number(e.target.value));
  },
};
const PlanetDebug = {
  last: null,
  el: null,
  minTop: 42,
  artifactMode: 'normal',
  artifactState: null,
  setArtifactMode(mode) {
    this.artifactMode = mode;
    const frame = document.getElementById('planetSimViewer');
    frame?.contentWindow?.postMessage(
      { source: 'Forge3D', type: 'terrainArtifact:setMode', value: mode },
      '*',
    );
    this.render();
  },
  init() {
    this.el = $('#planetDebugWindow');
    const open = () => this.open();
    $('#openPlanetDebug').onclick = open;
    $('#planetDebugClose').onclick = () => this.close();
    $('#planetDebugRefresh').onclick = () => this.render();
    document
      .getElementById('planetSimViewer')
      ?.addEventListener('load', () => this.setArtifactMode('normal'));
    document
      .getElementById('planetSimViewer')
      ?.addEventListener('load', () => setTimeout(() => PlanetBuilderP2.pushGeologyDefinitions(false), 0));
    document.getElementById('planetSimViewer')?.addEventListener('load', () =>
      setTimeout(() => {
        PlanetBuilderP2.requestGasCatalog();
        const g = PlanetBuilderP2.state?.gas;
        if (PlanetBuilderP2.state?.bodyClass === 'gas' && g?.profile)
          PlanetBuilderP2.postGas({ mode: 'apply', profile: g.profile });
        if (PlanetBuilderP2.state?.bodyClass === 'star') {
          PlanetBuilderP2.requestStarCatalog();
          PlanetBuilderP2.generateStar(true);
        }
      }, 50),
    );
    $('#planetDebugRetest').onclick = () => runPlanetBridgeTest(true);
    this.bindDrag();
    addEventListener('resize', () => this.clamp());
  },
  open() {
    this.el.classList.add('open');
    this.clamp();
    this.render();
  },
  close() {
    this.el.classList.remove('open');
  },
  bindDrag() {
    const bar = $('#planetDebugTitle');
    let d = null;
    bar.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = this.el.getBoundingClientRect();
      d = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      bar.setPointerCapture(e.pointerId);
    });
    bar.addEventListener('pointermove', (e) => {
      if (!d) return;
      this.el.style.left = e.clientX - d.dx + 'px';
      this.el.style.top = e.clientY - d.dy + 'px';
      this.clamp();
    });
    bar.addEventListener('pointerup', () => (d = null));
    bar.addEventListener('pointercancel', () => (d = null));
  },
  clamp() {
    if (!this.el) return;
    const r = this.el.getBoundingClientRect(),
      top = Math.max(this.minTop, Math.min(r.top, innerHeight - 80)),
      left = Math.max(0, Math.min(r.left, innerWidth - 120));
    this.el.style.top = top + 'px';
    this.el.style.left = left + 'px';
  },
  setResult(a, sample, error = null) {
    this.last = { asset: a, sample, error, time: new Date().toLocaleTimeString() };
    this.render();
  },
  render() {
    if (!this.el) return;
    const l = this.last,
      a = l?.asset,
      sm = l?.sample,
      rows = [];
    const add = (k, v) => rows.push(`<div class="k">${k}</div><div class="v">${v ?? '—'}</div>`);
    let html = '<div class="debug-section">Status</div><div class="debug-grid">';
    add('Math', globalThis.PlanetSim3Math ? 'OK' : 'FEHLT');
    add('Core', PlanetBridge.ready ? 'OK' : 'FEHLT');
    add('Core-Version', PlanetBridge.core?.version || '—');
    add('Forge Bridge', PlanetBridge.ready ? 'OK' : 'FEHLER');
    add('Provider', a?.provider || 'PlanetSim3Core');
    html +=
      rows.splice(0).join('') + '</div><div class="debug-section">Test Planet</div><div class="debug-grid">';
    add('Typ', a?.planetType || 'arid');
    add('Seed', a?.seed ?? 240923);
    add('Asset ID', a?.id || 'bridge-test');
    add('Letzter Test', l?.time || 'noch nicht ausgeführt');
    html +=
      rows.splice(0).join('') + '</div><div class="debug-section">Sampling</div><div class="debug-grid">';
    add('Direction', '0, 1, 0');
    for (const k of ['heightM', 'basementM', 'domain', 'ageMa', 'material', 'landform'])
      add(k, typeof sm?.[k] === 'object' ? JSON.stringify(sm[k]) : sm?.[k]);
    html +=
      rows.splice(0).join('') + '</div><div class="debug-section">Integration</div><div class="debug-grid">';
    add('generateProfile', PlanetBridge.core?.generateProfile ? 'OK' : 'FEHLT');
    add('createPlanet', PlanetBridge.core?.createPlanet ? 'OK' : 'FEHLT');
    add('planet.sample', sm ? 'OK' : 'noch nicht geprüft');
    if (l?.error) add('Fehler', l.error);
    html += rows.join('') + '</div>';
    const modes = [
      ['normal', 'Normal'],
      ['scatterOff', 'Scatter aus'],
      ['detailOff', 'Nahterrain aus'],
      ['shadowsOff', 'Schatten aus'],
      ['flatColor', 'Einfache Terrainfarbe'],
      ['atmosphereOff', 'Atmosphäre aus'],
      ['vertexOnly', 'Vertexfarben ohne Textur'],
      ['textureOnly', 'Textur ohne Vertexfarben'],
      ['masksOff', 'Materialmasken aus'],
      ['vertexRgb', 'Vertexfarben RGB-Diagnose'],
    ];
    html +=
      '<div class="debug-section">Terrain Artifact Isolation</div><div class="section-note">Nur ein Diagnosemodus ist gleichzeitig aktiv. Planet, Geologie und gespeicherte Profile bleiben unverändert.</div><div class="debug-actions">' +
      modes
        .map(
          ([id, label]) =>
            '<button class="tool ' +
            (this.artifactMode === id ? 'primary' : '') +
            '" data-artifact-mode="' +
            id +
            '">' +
            label +
            '</button>',
        )
        .join('') +
      '</div><div class="debug-grid"><div class="k">Aktiver Modus</div><div class="v">' +
      modes.find((x) => x[0] === this.artifactMode)[1] +
      '</div><div class="k">Viewer bestätigt</div><div class="v">' +
      (this.artifactState?.mode || 'warte auf Viewer') +
      '</div></div>';
    $('#planetDebugContent').innerHTML = html;
    document
      .querySelectorAll('[data-artifact-mode]')
      .forEach((b) => (b.onclick = () => this.setArtifactMode(b.dataset.artifactMode)));
  },
};
addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.source === 'ForgePlanetSim' && m.type === 'terrainArtifact:state') {
    PlanetDebug.artifactState = m.data || null;
    if (PlanetDebug.el?.classList.contains('open')) PlanetDebug.render();
  }
});
function runPlanetBridgeTest(openWindow = false) {
  try {
    PlanetBridge.dispose('bridge-test');
    const a = PlanetBridge.createPlanetAsset({ id: 'bridge-test', seed: 240923, type: 'arid' }),
      sample = PlanetBridge.sampleDirection('bridge-test', [0, 1, 0]);
    PlanetDebug.setResult(a, sample);
    log('PlanetSim Core Bridge erfolgreich', 'ok');
    if (openWindow) PlanetDebug.open();
    return true;
  } catch (e) {
    PlanetDebug.setResult(null, null, e.message);
    log(e.message, 'warn');
    if (openWindow) PlanetDebug.open();
    return false;
  }
}
function bindMenus() {
  const wraps = [...document.querySelectorAll('.menu-wrap')],
    close = () => wraps.forEach((w) => w.classList.remove('open'));
  for (const w of wraps) {
    w.querySelector('.menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      const was = w.classList.contains('open');
      close();
      if (!was) w.classList.add('open');
    });
  }
  addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.menu-wrap')) close();
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
}
function updateViewChecks() {
  const set = (id, on) => ($('#' + id).textContent = on ? '✓' : '');
  set('checkLeft', !Layout.state.hideLeft);
  set('checkRight', !Layout.state.hideRight);
  set('checkBottom', !Layout.state.hideBottom);
}
// Inspector hat einen eigenen, direkt an der linken Panelkante sitzenden Griff.
function bindInspectorGrip() {
  const grip = $('#inspectorGrip');
  let active = false,
    pid = null;
  const move = (e) => {
    if (!active) return;
    const w = document.documentElement.clientWidth,
      minView = 280,
      minRight = 190,
      maxRight = Math.max(minRight, w - Layout.state.left - minView);
    Layout.state.right = Math.max(minRight, Math.min(maxRight, w - e.clientX));
    Layout.apply();
  };
  const end = (e) => {
    if (!active) return;
    active = false;
    grip.classList.remove('active');
    try {
      if (pid !== null) grip.releasePointerCapture(pid);
    } catch {}
    pid = null;
    Layout.save();
    removeEventListener('pointermove', move, true);
    removeEventListener('pointerup', end, true);
    removeEventListener('pointercancel', end, true);
  };
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    active = true;
    pid = e.pointerId;
    grip.classList.add('active');
    grip.setPointerCapture(pid);
    addEventListener('pointermove', move, true);
    addEventListener('pointerup', end, true);
    addEventListener('pointercancel', end, true);
  });
}
// Editor-Layout: frei skalierbare Panels mit lokaler Speicherung.
const Layout = {
  defaults: { left: 230, right: 260, bottom: 150 },
  state: { left: 230, right: 260, bottom: 150, hideLeft: false, hideRight: false, hideBottom: false },
  apply() {
    const r = document.documentElement;
    r.style.setProperty('--left', this.state.left + 'px');
    r.style.setProperty('--right', this.state.right + 'px');
    r.style.setProperty('--bottom', this.state.bottom + 'px');
    document.body.classList.toggle('panel-hidden-left', this.state.hideLeft);
    document.body.classList.toggle('panel-hidden-right', this.state.hideRight);
    document.body.classList.toggle('panel-hidden-bottom', this.state.hideBottom);
  },
  save() {
    try {
      localStorage.setItem('forge3d.layout', JSON.stringify(this.state));
    } catch {}
  },
  load() {
    try {
      const v = JSON.parse(localStorage.getItem('forge3d.layout'));
      if (v) this.state = { ...this.state, ...v };
    } catch {}
    this.apply();
    if ($('#checkLeft')) updateViewChecks();
  },
  reset() {
    this.state = { ...this.defaults, hideLeft: false, hideRight: false, hideBottom: false };
    this.apply();
    this.save();
    if ($('#checkLeft')) updateViewChecks();
  },
  bind() {
    const app = $('#app'),
      drag = (el, type) => {
        if (!el) return;
        el.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          el.setPointerCapture(e.pointerId);
          el.classList.add('dragging');
          const move = (ev) => {
            const w = document.documentElement.clientWidth,
              h = document.documentElement.clientHeight,
              minView = 260;
            if (type === 'left')
              this.state.left = Math.max(120, Math.min(w - this.state.right - minView, ev.clientX));
            if (type === 'right')
              this.state.right = Math.max(180, Math.min(w - this.state.left - minView, w - ev.clientX));
            if (type === 'bottom') this.state.bottom = Math.max(80, Math.min(h - 150, h - ev.clientY));
            this.apply();
          };
          const up = () => {
            el.classList.remove('dragging');
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            this.save();
          };
          el.addEventListener('pointermove', move);
          el.addEventListener('pointerup', up);
          el.addEventListener('pointercancel', up, { once: true });
        });
      };
    drag($('#resizeLeft'), 'left');
    drag($('#resizeBottom'), 'bottom');
    $('#toggleLeft').onclick = () => {
      this.state.hideLeft = !this.state.hideLeft;
      this.apply();
      this.save();
      updateViewChecks();
    };
    $('#toggleRight').onclick = () => {
      this.state.hideRight = !this.state.hideRight;
      this.apply();
      this.save();
      updateViewChecks();
    };
    $('#toggleBottom').onclick = () => {
      this.state.hideBottom = !this.state.hideBottom;
      this.apply();
      this.save();
      updateViewChecks();
    };
    $('#resetLayout').onclick = () => this.reset();
    this.load();
  },
};
// 08/09 Editor-Boot und sichtbare Diagnose.
(async function boot() {
  bindMenus();
  PlanetBuilderP2.init();
  PlanetDebug.init();
  Layout.bind();
  bindInspectorGrip();
  updateViewChecks();
  const canvas = $('#gfx'),
    camera = new EditorCamera(canvas);
  try {
    $('#planetBridgeBadge').textContent = PlanetBridge.ready
      ? 'Planet Core ' + PlanetBridge.core.version
      : 'Planet Core Fehler';
    $('#planetBridgeBadge').className = PlanetBridge.ready ? 'badge ok' : 'badge warn';
  } catch {}
  $('#planetBridgeTest').onclick = () => runPlanetBridgeTest(true);
  $('#threeMainCanvas').addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    ForgeRenderMode.fallback('WebGL-Kontext verloren');
  });
  $('#threeMainCanvas').addEventListener('webglcontextrestored', () => ForgeRenderMode.activate(camera));
  let threeCompat = null;
  try {
    $('#threeBadge').textContent = 'THREE r' + ForgeThree.version();
    $('#threeBadge').className = 'badge ok';
  } catch (e) {
    $('#threeBadge').textContent = 'THREE Fehler';
    $('#threeBadge').className = 'badge warn';
  }
  function psNumeric(id, value, min, max, step) {
    return (
      '<div style="display:grid;grid-template-columns:72px 1fr;gap:6px;align-items:center"><input id="' +
      id +
      '" type="number" min="' +
      min +
      '" max="' +
      max +
      '" step="' +
      step +
      '" value="' +
      value +
      '"><input id="' +
      id +
      'Range" type="range" min="' +
      min +
      '" max="' +
      max +
      '" step="' +
      step +
      '" value="' +
      value +
      '"></div>'
    );
  }
  const PlanetSimMaterialAdapter = Object.freeze({
    version: 'P2.7b',
    fromSnapshot(snapshot) {
      if (!snapshot || snapshot.version !== 'P2.7a')
        return Object.freeze({ available: false, reason: 'snapshot-unavailable' });
      const md = (snapshot.materials && snapshot.materials.data) || null,
        ap = (snapshot.appearance && snapshot.appearance.data) || null;
      if (!md) return Object.freeze({ available: false, reason: 'materials-unavailable' });
      return Object.freeze({
        available: true,
        version: 'P2.7b',
        source: Object.freeze({ snapshotVersion: snapshot.version, materialsVersion: md.version || null }),
        surface: Object.freeze({ color: md.color || null, palette: md.palette || null }),
        water: Object.freeze({ color: md.water || null }),
        appearance: Object.freeze({ data: ap }),
      });
    },
  });
  const PlanetSimRendererDebugPreview = Object.seal({
    version: 'P2.7c',
    mode: 'surface',
    modes: Object.freeze(['surface', 'water', 'palette', 'appearance', 'habitat']),
    select(mode) {
      if (this.modes.includes(mode)) this.mode = mode;
    },
    build(snapshot, material) {
      if (!snapshot)
        return Object.freeze({ available: false, mode: this.mode, reason: 'snapshot-unavailable' });
      const m = material && material.available ? material : null,
        h = (snapshot.habitat && snapshot.habitat.data) || null;
      let value = null;
      if (this.mode === 'surface') value = (m && m.surface && m.surface.color) || null;
      else if (this.mode === 'water') value = (m && m.water && m.water.color) || null;
      else if (this.mode === 'palette') value = (m && m.surface && m.surface.palette) || null;
      else if (this.mode === 'appearance') value = (m && m.appearance && m.appearance.data) || null;
      else if (this.mode === 'habitat') value = h;
      return Object.freeze({ available: true, version: this.version, mode: this.mode, value });
    },
  });
  const PlanetSimAssetBridge = {
    systems: [
      { id: 'lighting', name: 'Beleuchtung', icon: '☀', evidence: 'id="sun",id="cycle"' },
      { id: 'atmosphere', name: 'Atmosphaere & Wolken', icon: '☁', evidence: 'id="atmoEnabled"' },
      {
        id: 'terrain',
        name: 'Terrain / Nahgeometrie',
        icon: '▦',
        evidence: 'id="tessellationEnabled",id="wire",id="lod"',
      },
      {
        id: 'model',
        name: 'Wissenschaftliches Modell',
        icon: '◈',
        evidence: 'id="scienceFields",id="applyGeology"',
      },
      { id: 'weather', name: 'Wetter', icon: '≋', evidence: 'id="weatherInfo"' },
      {
        id: 'geology',
        name: 'Geologie',
        icon: '◇',
        evidence: 'PlanetSim3Core terrain / landform / process fields',
      },
      {
        id: 'biome',
        name: 'Habitat / Biome',
        icon: '♣',
        evidence: 'PlanetSimLandscape.habitat() + id="biome"',
      },
      {
        id: 'materialstudio',
        name: 'Material / Textur',
        icon: '◫',
        evidence: 'Forge3D Material Studio · M1 preview only',
      },
    ],
    selected: null,
    renderHierarchy() {
      const root = $('#planetHierarchy');
      root.innerHTML = '';
      for (const a of this.systems) {
        const r = document.createElement('div');
        r.className = 'tree-row' + (this.selected === a.id ? ' active' : '');
        r.innerHTML = '<span>' + a.icon + '</span>';
        r.append(document.createTextNode(a.name));
        r.onclick = () => this.select(a.id);
        root.appendChild(r);
      }
    },
    lighting: null,
    atmosphere: null,
    terrain: null,
    surface: null,
    rendererSnapshot: null,
    rendererMaterialState: null,
    rendererDebugPreview: null,
    post(type, value) {
      const w = $('#planetSimViewer').contentWindow;
      if (w) w.postMessage({ source: 'Forge3D', type, value }, '*');
    },
    lightingInspector(a) {
      const v = this.lighting;
      if (!v) {
        this.post('lighting:get');
        return (
          '<div class="section"><h3>' +
          a.name +
          '</h3><div class="section-body">Licht-Bridge wird verbunden ...</div></div>'
        );
      }
      return (
        '<div class="section"><h3>' +
        a.name +
        '</h3><div class="section-body"><div class="inspector-grid"><label>Sonnenstand</label>' +
        psNumeric('psSunAngle', v.sunAngleDeg, v.sunMin, v.sunMax, v.sunStep) +
        '<label>Lichtumlauf</label><input id="psLightCycle" type="checkbox" ' +
        (v.cycleEnabled ? 'checked' : '') +
        '><label>Sonnenintensitaet</label>' +
        psNumeric('psSunIntensity', v.sunIntensity, 0, 8, 0.05) +
        '<label>Lichtmodus</label><select id="psLightMode"><option value="physical" ' +
        (v.mode === 'physical' ? 'selected' : '') +
        '>Physikalisch</option><option value="custom" ' +
        (v.mode === 'custom' ? 'selected' : '') +
        '>Benutzerdefiniert</option></select><label>Sonnenfarbe</label><input id="psSunColor" type="color" value="' +
        v.sunColor +
        '" ' +
        (v.mode === 'custom' ? '' : 'disabled') +
        '><label>Ambient-Multiplikator</label>' +
        psNumeric('psAmbientIntensity', v.ambientIntensity, 0, 4, 0.05) +
        '</div><div style="margin-top:8px;color:#8fa6bc">P2.3b Renderer-Hooks aktiv: Intensitaet und Ambient multiplizieren die vorhandene PlanetSim-Berechnung; benutzerdefinierte Sonnenfarbe wird mit der physikalischen Atmosphaeren-Transmission kombiniert.</div></div></div>'
      );
    },
    bindNumeric(id, type) {
      const n = $('#' + id),
        r = $('#' + id + 'Range');
      if (!n || !r) return;
      let dragging = false;
      const syncNumber = (v) => {
        n.value = v;
      };
      const commit = (v) => {
        n.value = v;
        r.value = v;
        this.post(type, v);
      };
      n.onchange = () => commit(n.value);
      r.onpointerdown = () => {
        dragging = true;
      };
      r.oninput = () => syncNumber(r.value);
      r.onchange = () => {
        dragging = false;
        commit(r.value);
      };
      r.onpointerup = () => {
        if (dragging) {
          dragging = false;
          commit(r.value);
        }
      };
      r.onpointercancel = () => {
        dragging = false;
      };
    },
    bindLighting() {
      const cycle = $('#psLightCycle'),
        color = $('#psSunColor'),
        mode = $('#psLightMode');
      this.bindNumeric('psSunAngle', 'lighting:setSun');
      this.bindNumeric('psSunIntensity', 'lighting:setIntensity');
      this.bindNumeric('psAmbientIntensity', 'lighting:setAmbient');
      if (cycle) cycle.onchange = () => this.post('lighting:setCycle', cycle.checked);
      if (color) color.onchange = () => this.post('lighting:setColor', color.value);
      if (mode) mode.onchange = () => this.post('lighting:setMode', mode.value);
    },
    terrainInspector(a) {
      const v = this.terrain;
      if (!v) {
        this.post('terrain:get');
        return (
          '<div class="section"><h3>' +
          a.name +
          '</h3><div class="section-body">Terrain-Bridge wird verbunden ...</div></div>'
        );
      }
      const fmt = (x) =>
        Number.isFinite(Number(x)) ? Number(x).toLocaleString('de-DE', { maximumFractionDigits: 2 }) : '—';
      return (
        '<div class="section"><h3>' +
        a.name +
        '</h3><div class="section-body"><div class="inspector-grid"><label>Nahgeometrie</label><input id="psTerrainTess" type="checkbox" ' +
        (v.tessellationEnabled ? 'checked' : '') +
        '><label>Qualitaet</label><select id="psTerrainQuality"><option value="eco" ' +
        (v.quality === 'eco' ? 'selected' : '') +
        '>Eco</option><option value="balanced" ' +
        (v.quality === 'balanced' ? 'selected' : '') +
        '>Balanced</option><option value="high" ' +
        (v.quality === 'high' ? 'selected' : '') +
        '>High</option></select><label>Drahtgitter</label><input id="psTerrainWire" type="checkbox" ' +
        (v.wireframe ? 'checked' : '') +
        '><label>LOD-Farben</label><input id="psTerrainLod" type="checkbox" ' +
        (v.lodColors ? 'checked' : '') +
        '></div><div style="margin-top:10px;border-top:1px solid #34404d;padding-top:8px;color:#8fa6bc"><b>Live-Diagnose</b><br>Tiles: ' +
        fmt(v.tiles) +
        ' / Budget ' +
        fmt(v.tileBudget) +
        '<br>Sichtbar: ' +
        fmt(v.visibleTiles) +
        ' · Pending ' +
        fmt(v.pendingTiles) +
        '<br>Max. LOD: ' +
        fmt(v.maxLevel) +
        ' · feinste Rasterweite ' +
        fmt(v.minSpacingM) +
        ' m<br>Max. sichtbarer Fehler: ' +
        fmt(v.maxVisibleErrorPx) +
        ' px<br>Dreiecke: ' +
        fmt(v.triangles) +
        ' · Drawcalls ' +
        fmt(v.drawCalls) +
        '</div><div style="margin-top:8px;color:#8fa6bc">P2.5 verwendet die vorhandenen PlanetSim-Schalter, Qualitaetsprofile und Snapshot-/LOD-Diagnose. Keine zweite Terrain-Engine.</div></div></div>'
      );
    },
    bindTerrain() {
      const tess = $('#psTerrainTess'),
        wire = $('#psTerrainWire'),
        lod = $('#psTerrainLod'),
        quality = $('#psTerrainQuality');
      if (tess) tess.onchange = () => this.post('terrain:setTessellation', tess.checked);
      if (wire) wire.onchange = () => this.post('terrain:setWire', wire.checked);
      if (lod) lod.onchange = () => this.post('terrain:setLodColors', lod.checked);
      if (quality) quality.onchange = () => this.post('terrain:setQuality', quality.value);
    },
    atmosphereInspector(a) {
      const v = this.atmosphere;
      if (!v) {
        this.post('atmosphere:get');
        return (
          '<div class="section"><h3>' +
          a.name +
          '</h3><div class="section-body">Atmosphaeren-Bridge wird verbunden ...</div></div>'
        );
      }
      return (
        '<div class="section"><h3>' +
        a.name +
        '</h3><div class="section-body"><div class="inspector-grid"><label>Aktiv</label><input id="psAtmoEnabled" type="checkbox" ' +
        (v.enabled ? 'checked' : '') +
        '><label>Dichte</label>' +
        psNumeric('psAtmoDensity', v.density, 0, 4, 0.05) +
        '<label>Rayleigh</label>' +
        psNumeric('psAtmoRayleigh', v.rayleigh, 0, 4, 0.05) +
        '<label>Mie / Aerosole</label>' +
        psNumeric('psAtmoMie', v.mie, 0, 4, 0.05) +
        '<label>Dunst-Hoehe</label>' +
        psNumeric('psAtmoHaze', v.haze, 0.1, 4, 0.05) +
        '<label>Absorption</label>' +
        psNumeric('psAtmoAbsorption', v.absorption, 0, 4, 0.05) +
        '<label>Skalenhoehe</label>' +
        psNumeric('psAtmoScaleHeight', v.scaleHeight, 0.1, 4, 0.05) +
        '<label>Rayleigh R</label>' +
        psNumeric('psAtmoRayleighR', v.rayleighR, 0, 4, 0.05) +
        '<label>Rayleigh G</label>' +
        psNumeric('psAtmoRayleighG', v.rayleighG, 0, 4, 0.05) +
        '<label>Rayleigh B</label>' +
        psNumeric('psAtmoRayleighB', v.rayleighB, 0, 4, 0.05) +
        '<label>Absorption R</label>' +
        psNumeric('psAtmoAbsorbR', v.absorbR, 0, 4, 0.05) +
        '<label>Absorption G</label>' +
        psNumeric('psAtmoAbsorbG', v.absorbG, 0, 4, 0.05) +
        '<label>Absorption B</label>' +
        psNumeric('psAtmoAbsorbB', v.absorbB, 0, 4, 0.05) +
        '<label>Aerosol R</label>' +
        psNumeric('psAtmoAerosolR', v.aerosolR, 0, 4, 0.05) +
        '<label>Aerosol G</label>' +
        psNumeric('psAtmoAerosolG', v.aerosolG, 0, 4, 0.05) +
        '<label>Aerosol B</label>' +
        psNumeric('psAtmoAerosolB', v.aerosolB, 0, 4, 0.05) +
        '</div><div style="margin-top:8px;color:#8fa6bc">Direkte PlanetSim-Atmosphaeren-Hooks. Die Faktoren modulieren die vorhandenen PlanetAtmoSim-Werte, statt ein zweites Atmosphaerenmodell einzufuehren.</div></div></div>'
      );
    },
    bindAtmosphere() {
      const enabled = $('#psAtmoEnabled');
      if (enabled) enabled.onchange = () => this.post('atmosphere:setEnabled', enabled.checked);
      for (const [id, type] of [
        ['psAtmoDensity', 'atmosphere:setDensity'],
        ['psAtmoRayleigh', 'atmosphere:setRayleigh'],
        ['psAtmoMie', 'atmosphere:setMie'],
        ['psAtmoHaze', 'atmosphere:setHaze'],
        ['psAtmoAbsorption', 'atmosphere:setAbsorption'],
        ['psAtmoScaleHeight', 'atmosphere:setScaleHeight'],
        ['psAtmoRayleighR', 'atmosphere:setRayleighR'],
        ['psAtmoRayleighG', 'atmosphere:setRayleighG'],
        ['psAtmoRayleighB', 'atmosphere:setRayleighB'],
        ['psAtmoAbsorbR', 'atmosphere:setAbsorbR'],
        ['psAtmoAbsorbG', 'atmosphere:setAbsorbG'],
        ['psAtmoAbsorbB', 'atmosphere:setAbsorbB'],
        ['psAtmoAerosolR', 'atmosphere:setAerosolR'],
        ['psAtmoAerosolG', 'atmosphere:setAerosolG'],
        ['psAtmoAerosolB', 'atmosphere:setAerosolB'],
      ])
        this.bindNumeric(id, type);
    },
    habitat: null,
    habitatPresets: null,
    habitatAppearance: null,
    habitatPending: {},
    habitatInspector(a) {
      const p = this.habitat && this.habitat.profile;
      if (!p) {
        this.post('profile:get');
        this.post('preset:get');
        return (
          '<div class="section"><h3>' +
          a.name +
          '</h3><div class="section-body">Habitat-Bridge wird verbunden ...</div></div>'
        );
      }
      const n = (id, label, key, min, max, step) =>
        '<label>' + label + '</label>' + psNumeric(id, p[key], min, max, step);
      const preset = this.habitatPresets,
        types = (preset && preset.types) || {};
      const presetOptions = Object.entries(types)
        .map(
          ([id, t]) =>
            '<option value="' + id + '" ' + (id === p.type ? 'selected' : '') + '>' + t.name + '</option>',
        )
        .join('');
      return (
        '<div class="section"><h3>' +
        a.name +
        '</h3><div class="section-body"><div style="color:#8fa6bc;margin-bottom:10px">Direkter PlanetSim-Profilinspektor · keine eigene Forge3D-Biome-Logik.</div><h3>Planetenvorlage</h3><div class="inspector-grid"><label>Referenzfamilie</label><select id="psHabPreset">' +
        presetOptions +
        '</select></div><button class="tool" id="psHabLoadPreset" style="margin-top:8px;margin-bottom:10px" ' +
        (Object.keys(types).length ? '' : 'disabled') +
        '>Vorlage laden</button><div id="psHabPresetInfo" style="color:#8fa6bc;margin-bottom:10px">' +
        ((types[p.type] && types[p.type].description) || 'PlanetSim-Referenzfamilien werden geladen ...') +
        '</div><h3>Umweltbedingungen</h3><div class="inspector-grid">' +
        n('psHabTemp', 'Mittlere Temperatur', 'meanTemperatureK', 30, 850, 1) +
        n('psHabContrast', 'Temperaturkontrast', 'thermalContrastK', 0, 100, 1) +
        n('psHabPressure', 'Oberflächendruck', 'pressurePa', 0, 10000000, 1) +
        '<label>Flüssigkeit</label><select id="psHabLiquid"><option value="none" ' +
        (p.liquid === 'none' ? 'selected' : '') +
        '>Keine</option><option value="water" ' +
        (p.liquid === 'water' ? 'selected' : '') +
        '>Wasser</option><option value="methane" ' +
        (p.liquid === 'methane' ? 'selected' : '') +
        '>Methan / Ethan</option></select>' +
        n('psHabVolatile', 'Flüssigkeitsvorrat', 'volatileDepthM', 0, 6000, 1) +
        '</div><h3>Oberfläche</h3><div class="inspector-grid"><label>Oberflächenmaterial</label><select id="psHabMaterial"><option value="silicate" ' +
        (p.material === 'silicate' ? 'selected' : '') +
        '>Silikatgestein</option><option value="waterIce" ' +
        (p.material === 'waterIce' ? 'selected' : '') +
        '>Wassereis</option><option value="nitrogenIce" ' +
        (p.material === 'nitrogenIce' ? 'selected' : '') +
        '>Stickstoffeis</option></select>' +
        n('psHabBasalt', 'Basaltanteil', 'basaltFraction', 0, 1, 0.01) +
        n('psHabOxide', 'Oxidierter Anteil', 'oxideFraction', 0, 1, 0.01) +
        n('psHabRegolith', 'Regolith', 'regolithM', 0, 200, 1) +
        n('psHabSediment', 'Sediment', 'sedimentM', 0, 200, 1) +
        '<label>Sedimentmaterial</label><select id="psHabSedimentMaterial"><option value="mineral" ' +
        (p.sedimentMaterial === 'mineral' ? 'selected' : '') +
        '>Mineralisch</option><option value="ice" ' +
        (p.sedimentMaterial === 'ice' ? 'selected' : '') +
        '>Eiskörner</option><option value="organic" ' +
        (p.sedimentMaterial === 'organic' ? 'selected' : '') +
        '>Organisch</option></select>' +
        n('psHabGrain', 'Korngröße mm', 'grainM', 0.05, 2, 0.01) +
        '</div><h3>Transport</h3><div class="inspector-grid">' +
        n('psHabWind', 'Wind m/s', 'windSpeedMs', 0, 60, 0.5) +
        n('psHabChannel', 'Fluvialer Einschnitt m', 'channelDepthM', 0, 300, 1) +
        '</div><button class="tool" id="psHabApply" style="margin-top:10px">Änderungen anwenden</button><div id="psHabStatus" style="margin-top:8px;color:#8fa6bc">Werte stammen aus dem aktiven PlanetSim-Profil.</div><div style="margin-top:14px;border-top:1px solid #26394a;padding-top:10px">' +
        this.biomeRuleInspector() +
        this.visualizationInspector('biome') +
        '</div></div></div>'
      );
    },
    bindHabitat() {
      const pending = {};
      const preset = $('#psHabPreset'),
        loadPreset = $('#psHabLoadPreset'),
        presetInfo = $('#psHabPresetInfo');
      if (preset) {
        preset.onchange = () => {
          const t =
            this.habitatPresets && this.habitatPresets.types && this.habitatPresets.types[preset.value];
          if (presetInfo) presetInfo.textContent = (t && t.description) || '';
        };
      }
      if (loadPreset)
        loadPreset.onclick = () => {
          const st = $('#psHabStatus');
          if (st) st.textContent = 'PlanetSim-Vorlage wird geladen ...';
          this.post('preset:set', preset.value);
        };
      const num = (id, key, factor = 1) => {
        const n = $('#' + id),
          r = $('#' + id + 'Range');
        if (!n || !r) return;
        const set = (v) => {
          n.value = v;
          r.value = v;
          pending[key] = Number(v) * factor;
        };
        n.onchange = () => set(n.value);
        r.oninput = () => {
          n.value = r.value;
        };
        r.onchange = () => set(r.value);
      };
      num('psHabTemp', 'meanTemperatureK');
      num('psHabContrast', 'thermalContrastK');
      num('psHabPressure', 'pressurePa');
      num('psHabVolatile', 'volatileDepthM');
      num('psHabBasalt', 'basaltFraction');
      num('psHabOxide', 'oxideFraction');
      num('psHabRegolith', 'regolithM');
      num('psHabSediment', 'sedimentM');
      num('psHabGrain', 'grainM', 0.001);
      num('psHabWind', 'windSpeedMs');
      num('psHabChannel', 'channelDepthM');
      for (const [id, key] of [
        ['psHabLiquid', 'liquid'],
        ['psHabMaterial', 'material'],
        ['psHabSedimentMaterial', 'sedimentMaterial'],
      ]) {
        const e = $('#' + id);
        if (e) e.onchange = () => (pending[key] = e.value);
      }
      const apply = $('#psHabApply');
      if (apply)
        apply.onclick = () => {
          const st = $('#psHabStatus');
          if (!Object.keys(pending).length) {
            if (st) st.textContent = 'Keine Änderungen.';
            return;
          }
          if (st) st.textContent = 'PlanetSim wird neu aufgebaut ...';
          this.post('profile:set', pending);
        };
    },
    biomeRules: {
      nextId: 2,
      selected: 'valley',
      items: [
        {
          id: 'valley',
          name: 'Talregion',
          source: 'valley',
          domain: 'any',
          min: 0.12,
          feather: 0.18,
          strength: 0.8,
          materialId: 'fines',
          enabled: true,
        },
        {
          id: 'mountain',
          name: 'Gebirgsregion',
          source: 'mountain',
          domain: 'any',
          min: 0.12,
          feather: 0.18,
          strength: 0.75,
          materialId: 'rock',
          enabled: true,
        },
      ],
    },
    materialChannel(id) {
      const m = this.materialStudio.materials.find((x) => x.id === id);
      return m && m.kind === 'fines' ? 1 : m && m.kind === 'gravel' ? 2 : m && m.kind === 'ice' ? 3 : 0;
    },
    biomeRuleInspector() {
      const st = this.biomeRules,
        r = st.items.find((x) => x.id === st.selected) || st.items[0],
        mats = this.materialStudio.materials
          .map(
            (m) =>
              '<option value="' +
              m.id +
              '" ' +
              (m.id === r.materialId ? 'selected' : '') +
              '>' +
              m.name +
              '</option>',
          )
          .join(''),
        rules = st.items
          .map(
            (x) =>
              '<option value="' +
              x.id +
              '" ' +
              (x.id === r.id ? 'selected' : '') +
              '>' +
              x.name +
              '</option>',
          )
          .join('');
      return (
        '<h3>Biome ↔ Material Resolver</h3><div style="color:#8fa6bc;margin-bottom:10px">G2 · Regionsregeln nutzen PlanetSim-Daten und mischen Materialien weich, ohne die Geologie zu verändern.</div><div class="inspector-grid"><label>Regionsregel</label><select id="brRule">' +
        rules +
        '</select></div><div style="display:flex;gap:6px;margin:8px 0"><button class="tool" id="brNew">+ Region</button><button class="tool" id="brDelete">Löschen</button></div><div class="inspector-grid"><label>Name</label><input id="brName" value="' +
        r.name +
        '"><label>Quelle</label><select id="brSource">' +
        [
          ['valley', 'Tal'],
          ['mountain', 'Gebirge'],
          ['plain', 'Ebene'],
          ['slope', 'Steigung'],
          ['sediment', 'Sediment'],
          ['lava', 'Lava'],
          ['rift', 'Rift / Extension'],
          ['convergence', 'Konvergenz'],
        ]
          .map(
            (x) =>
              '<option value="' +
              x[0] +
              '" ' +
              (r.source === x[0] ? 'selected' : '') +
              '>' +
              x[1] +
              '</option>',
          )
          .join('') +
        '</select><label>Prozessdomäne</label><select id="brDomain">' +
        [
          'any',
          'highland',
          'compression',
          'rift',
          'iceRidge',
          'basin',
          'ejecta',
          'lava',
          'volatilePlain',
          'sediment',
          'dunes',
          'channel',
        ]
          .map(
            (x) => '<option value="' + x + '" ' + (r.domain === x ? 'selected' : '') + '>' + x + '</option>',
          )
          .join('') +
        '</select><label>Schwelle</label>' +
        psNumeric('brMin', r.min, 0, 1, 0.01) +
        '<label>Übergang</label>' +
        psNumeric('brFeather', r.feather, 0.01, 0.8, 0.01) +
        '<label>Einfluss</label>' +
        psNumeric('brStrength', r.strength, 0, 1, 0.01) +
        '<label>Material</label><select id="brMaterial">' +
        mats +
        '</select><label>Aktiv</label><input id="brEnabled" type="checkbox" ' +
        (r.enabled ? 'checked' : '') +
        '></div><button class="tool" id="brApply" style="margin-top:8px">Biome-Regeln auf Planet anwenden</button><div id="brStatus" style="margin-top:8px;color:#8fa6bc">Noch nicht angewendet</div><h3>Aktuelle Region</h3>' +
        this.regionReadout()
      );
    },
    bindBiomeRules() {
      const st = this.biomeRules,
        get = () => st.items.find((x) => x.id === st.selected) || st.items[0],
        rr = () => {
          const a = this.systems.find((x) => x.id === 'biome'),
            box = $('#planetInspectorContent');
          box.innerHTML = this.habitatInspector(a);
          this.bindHabitat();
          this.bindBiomeRules();
        };
      $('#brRule').onchange = (e) => {
        st.selected = e.target.value;
        rr();
      };
      $('#brNew').onclick = () => {
        const id = 'region' + st.nextId++;
        st.items.push({
          id,
          name: 'Neue Region',
          source: 'valley',
          domain: 'any',
          min: 0.15,
          feather: 0.2,
          strength: 0.7,
          materialId: 'rock',
          enabled: true,
        });
        st.selected = id;
        rr();
      };
      $('#brDelete').onclick = () => {
        if (st.items.length <= 1) return;
        st.items = st.items.filter((x) => x.id !== st.selected);
        st.selected = st.items[0].id;
        rr();
      };
      for (const id of ['brMin', 'brFeather', 'brStrength']) {
        const n = $('#' + id),
          r = $('#' + id + 'Range');
        if (n && r) {
          r.oninput = () => (n.value = r.value);
          n.oninput = () => (r.value = n.value);
        }
      }
      $('#brApply').onclick = () => {
        const r = get();
        Object.assign(r, {
          name: $('#brName').value || r.name,
          source: $('#brSource').value,
          domain: $('#brDomain').value,
          min: Number($('#brMin').value),
          feather: Number($('#brFeather').value),
          strength: Number($('#brStrength').value),
          materialId: $('#brMaterial').value,
          enabled: $('#brEnabled').checked,
        });
        this.post('biomeRules:set', {
          rules: st.items.map((x) => ({ ...x, channel: this.materialChannel(x.materialId) })),
        });
        $('#brStatus').textContent = 'Resolver wird aktualisiert ...';
      };
      this.post('regions:get');
    },
    geology: null,
    regions: null,
    visualizationMode: 'natural',
    visualizationLegend(kind, mode = this.visualizationMode) {
      let items = [];
      const colors = [
        '#d65f5f',
        '#5f93d6',
        '#6ec17a',
        '#d6b45f',
        '#a66ed0',
        '#55c4c4',
        '#d67aa6',
        '#8fa35b',
        '#d8844f',
        '#718bd8',
      ];
      if (kind === 'geology' && mode === 'geodomains')
        items = (PlanetBuilderP2.state?.geologyModel?.domains?.instances || []).map((x, i) => [
          colors[i % colors.length],
          x.name,
        ]);
      else if (kind === 'geology' && mode === 'geoprovinces')
        items = (PlanetBuilderP2.state?.geologyModel?.provinces?.instances || []).map((x, i) => [
          colors[(i * 3 + 1) % colors.length],
          x.name,
        ]);
      else if (kind === 'geology' && mode === 'georegions')
        items = GeologicalArchetypeLibrary.localRegions.map((x, i) => [
          colors[(i * 7 + 2) % colors.length],
          x.name,
        ]);
      else if (kind === 'geology' && mode === 'geoweights')
        items = [
          ['#141824', 'Dominant'],
          ['#5aa2e8', 'Mixed'],
          ['#f3d35b', 'Transition'],
        ];
      else if (kind === 'geology' && mode.startsWith('l0-'))
        items = [
          ['#07101d', '0.0 · niedrig'],
          ['#255e9c', '0.5 · mittel'],
          ['#f4d35e', '1.0 · hoch'],
        ];
      else
        items = [
          ['#d1472e', 'Fels'],
          ['#e0b838', 'Fines / Sand'],
          ['#75706a', 'Geröll'],
          ['#59b8eb', 'Eis'],
        ];
      return (
        '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 10px;margin-top:8px;max-height:260px;overflow:auto">' +
        items
          .map(
            (x) =>
              '<div style="display:flex;align-items:center;gap:6px;color:#aebdca"><span style="width:11px;height:11px;border-radius:2px;background:' +
              x[0] +
              ';display:inline-block;border:1px solid #ffffff33"></span>' +
              x[1] +
              '</div>',
          )
          .join('') +
        '</div>'
      );
    },
    visualizationInspector(kind) {
      const geology = kind === 'geology',
        active = this.visualizationMode;
      let options =
        '<option value="natural" ' + (active === 'natural' ? 'selected' : '') + '>Normal</option>';
      if (geology)
        options +=
          '<option value="geodomains" ' +
          (active === 'geodomains' ? 'selected' : '') +
          '>P5 · L0 Domains</option><option value="geoprovinces" ' +
          (active === 'geoprovinces' ? 'selected' : '') +
          '>P5 · L1 Provinces</option><option value="georegions" ' +
          (active === 'georegions' ? 'selected' : '') +
          '>P5 · L2 Local Regions</option><option value="geoweights" ' +
          (active === 'geoweights' ? 'selected' : '') +
          '>P5 · L2 Transition Weights</option><option value="geo-l0M" ' +
          (active === 'geo-l0M' ? 'selected' : '') +
          '>P4.6D-2.3 · Geometry Influence L0</option><option value="geo-l1M" ' +
          (active === 'geo-l1M' ? 'selected' : '') +
          '>P4.6D-2.3 · Geometry Influence L1</option><option value="geo-l2M" ' +
          (active === 'geo-l2M' ? 'selected' : '') +
          '>P4.6D-2.3 · Geometry Influence L2</option><option value="geo-detailM" ' +
          (active === 'geo-detailM' ? 'selected' : '') +
          '>P4.6D-2.3 · Geometry Influence Detail</option><option value="geo-finalM" ' +
          (active === 'geo-finalM' ? 'selected' : '') +
          '>P4.6D-2.3 · Final Height</option><option value="l0-deformationPotential" ' +
          (active === 'l0-deformationPotential' ? 'selected' : '') +
          '>P5.14A · L0 Deformation Potential</option><option value="l0-compressionPotential" ' +
          (active === 'l0-compressionPotential' ? 'selected' : '') +
          '>P5.14A · L0 Compression Potential</option><option value="l0-extensionPotential" ' +
          (active === 'l0-extensionPotential' ? 'selected' : '') +
          '>P5.14A · L0 Extension Potential</option><option value="l0-thermalActivityPotential" ' +
          (active === 'l0-thermalActivityPotential' ? 'selected' : '') +
          '>P5.14A · L0 Thermal Activity</option><option value="l0-surfaceRenewalPotential" ' +
          (active === 'l0-surfaceRenewalPotential' ? 'selected' : '') +
          '>P5.14A · L0 Surface Renewal</option><option value="l0-surfacePreservationPotential" ' +
          (active === 'l0-surfacePreservationPotential' ? 'selected' : '') +
          '>P5.14A · L0 Surface Preservation</option><option value="l0-impactPreservationPotential" ' +
          (active === 'l0-impactPreservationPotential' ? 'selected' : '') +
          '>P5.14A · L0 Impact Preservation</option><option value="l0-materialMobilityPotential" ' +
          (active === 'l0-materialMobilityPotential' ? 'selected' : '') +
          '>P5.14A · L0 Material Mobility</option>';
      else
        options +=
          '<option value="biome" ' + (active === 'biome' ? 'selected' : '') + '>Biome / Regionen</option>';
      const valid = geology
        ? ['geodomains', 'geoprovinces', 'georegions', 'geoweights'].includes(active) ||
          active.startsWith('l0-')
        : active === 'biome';
      return (
        '<h3>Visualisierung</h3><div style="color:#8fa6bc;margin-bottom:8px">P5.10 · Hierarchische Geologie-Debug-Layer</div><div class="inspector-grid"><label>Planet-Layer</label><select id="psVizMode">' +
        options +
        '</select></div><div id="psVizLegend" style="margin-top:8px;padding:8px;border:1px solid #2a3b4a;border-radius:4px;background:#101820">' +
        (valid
          ? this.visualizationLegend(kind, active)
          : '<span style="color:#718598">Layer ist ausgeschaltet.</span>') +
        '</div>'
      );
    },
    bindVisualization(kind) {
      const el = $('#psVizMode');
      if (!el) return;
      el.onchange = () => {
        this.visualizationMode = el.value;
        globalThis.__P5GeologyDebugMode = el.value;
        this.post('visualization:setMode', el.value);
        const l = $('#psVizLegend'),
          valid =
            kind === 'geology'
              ? ['geodomains', 'geoprovinces', 'georegions', 'geoweights'].includes(el.value) ||
                el.value.startsWith('l0-')
              : el.value === 'biome';
        if (l)
          l.innerHTML = valid
            ? this.visualizationLegend(kind, el.value)
            : '<span style="color:#718598">Layer ist ausgeschaltet.</span>';
      };
    },
    geologyInspector(a) {
      const g = this.geology;
      if (!g) {
        this.post('geology:get');
        return (
          '<div class="section"><h3>' +
          a.name +
          '</h3><div class="section-body">PlanetSim-Geologie wird gelesen ...</div></div>'
        );
      }
      const p = g.profile || {},
        num = (id, key, min, max, step, label, unit = '') =>
          '<label>' +
          label +
          '</label>' +
          psNumeric(id, p[key] ?? 0, min, max, step) +
          (unit
            ? '<div style="grid-column:2;color:#7890a5;font-size:10px;margin-top:-7px">' + unit + '</div>'
            : '');
      return (
        '<div class="section"><h3>' +
        a.name +
        '</h3><div class="section-body"><div style="color:#8fa6bc;margin-bottom:10px">G1 · Generatorparameter bleiben PlanetSim-Profilwerte. Anwenden nutzt die bestehende profile:set → rebuild-Pipeline.</div><h3>Tektonik & Kruste</h3><div class="inspector-grid"><label>Regime</label><select id="geoRegime"><option value="stable" ' +
        (p.regime === 'stable' ? 'selected' : '') +
        '>Stabil</option><option value="compression" ' +
        (p.regime === 'compression' ? 'selected' : '') +
        '>Kompression</option><option value="extension" ' +
        (p.regime === 'extension' ? 'selected' : '') +
        '>Extension</option><option value="mixed" ' +
        (p.regime === 'mixed' ? 'selected' : '') +
        '>Gemischt</option></select>' +
        num('geoStrain', 'strain', 0, 0.2, 0.005, 'Deformation') +
        num('geoCrust', 'crustThicknessM', 1000, 100000, 1000, 'Krustendicke', 'm') +
        num('geoHeat', 'heatFluxWm2', 0, 3, 0.005, 'Wärmestrom', 'W/m²') +
        '</div><h3>Oberflächenprozesse</h3><div class="inspector-grid">' +
        num('geoLava', 'lavaThicknessM', 0, 10000, 50, 'Lavamächtigkeit', 'm') +
        num('geoImpacts', 'impactCount', 0, 500, 1, 'Ereigniszahl') +
        num('geoRegolith', 'regolithM', 0, 500, 1, 'Regolith', 'm') +
        num('geoSediment', 'sedimentM', 0, 500, 1, 'Sediment', 'm') +
        num('geoChannel', 'channelDepthM', 0, 1000, 5, 'Kanaltiefe', 'm') +
        '</div><button class="tool" id="geoApply" style="margin-top:10px">Geologie anwenden & Planet neu berechnen</button><div id="geoStatus" style="margin-top:8px;color:#8fa6bc">Noch keine Änderungen</div>' +
        this.visualizationInspector('geology') +
        '<h3>Regionsdaten · aktuelle Kameraregion</h3>' +
        this.regionReadout() +
        '<button class="tool" id="geoRefreshRegion" style="margin-top:8px">Regionsdaten aktualisieren</button></div></div>'
      );
    },
    regionReadout() {
      const r = this.regions;
      if (!r) return '<div style="color:#8fa6bc">Noch keine Regionsdaten gelesen.</div>';
      if (r.error) return '<div style="color:#d88">' + r.error + '</div>';
      const f = (x, d = 2) => (Number.isFinite(+x) ? Number(x).toFixed(d) : '—');
      return (
        '<div class="inspector-grid"><label>Prozessdomäne</label><input readonly value="' +
        (r.domain || '—') +
        '"><label>Großprovinz</label><input readonly value="' +
        (r.geoProvince?.name || '—') +
        '"><label>Landform</label><input readonly value="' +
        (r.landform || '—') +
        '"><label>PlanetSim-Biom</label><input readonly value="' +
        (r.biome || '—') +
        '"><label>Provinz</label><input readonly value="' +
        (r.provinceId ?? '—') +
        '"><label>Gebirge</label><input readonly value="' +
        f(r.mountainM, 1) +
        ' m"><label>Tal</label><input readonly value="' +
        f(r.valleyM, 1) +
        ' m"><label>Ebene</label><input readonly value="' +
        f(r.plainM, 1) +
        ' m"><label>Orogenese</label><input readonly value="' +
        f(r.orogenyM, 1) +
        ' m"><label>Rift</label><input readonly value="' +
        f(r.riftM, 1) +
        ' m"><label>Konvergenz</label><input readonly value="' +
        f(r.convergenceWeight, 3) +
        '"><label>Extension</label><input readonly value="' +
        f(r.extensionWeight, 3) +
        '"><label>Sediment</label><input readonly value="' +
        f(r.sedimentM, 1) +
        ' m"><label>Lava</label><input readonly value="' +
        f(r.lavaM, 1) +
        ' m"><label>Regolith</label><input readonly value="' +
        f(r.regolithM, 1) +
        ' m"><label>Steigung</label><input readonly value="' +
        f(r.slope, 3) +
        '"><label>Habitat</label><input readonly value="' +
        (r.habitat?.name || '—') +
        '"></div>'
      );
    },
    bindGeology() {
      const ids = [
        'geoStrain',
        'geoCrust',
        'geoHeat',
        'geoLava',
        'geoImpacts',
        'geoRegolith',
        'geoSediment',
        'geoChannel',
      ];
      for (const id of ids) {
        const n = $('#' + id),
          r = $('#' + id + 'Range');
        if (n && r) {
          r.oninput = () => (n.value = r.value);
          n.oninput = () => (r.value = n.value);
        }
      }
      $('#geoRefreshRegion').onclick = () => this.post('regions:get');
      $('#geoApply').onclick = () => {
        const patch = {
          regime: $('#geoRegime').value,
          strain: Number($('#geoStrain').value),
          crustThicknessM: Number($('#geoCrust').value),
          heatFluxWm2: Number($('#geoHeat').value),
          lavaThicknessM: Number($('#geoLava').value),
          impactCount: Math.round(Number($('#geoImpacts').value)),
          regolithM: Number($('#geoRegolith').value),
          sedimentM: Number($('#geoSediment').value),
          channelDepthM: Number($('#geoChannel').value),
        };
        $('#geoStatus').textContent = 'PlanetSim berechnet Geologie neu ...';
        this.post('profile:set', patch);
      };
      this.post('regions:get');
    },
    materialStudio: {
      selected: 'rock',
      nextId: 1,
      view: { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 },
      materials: [
        {
          id: 'rock',
          name: 'Fels',
          kind: 'rock',
          color: '#5f5b54',
          scale: 1,
          contrast: 1,
          variation: 0.55,
          relief: 0.65,
          roughness: 0.86,
          detail: 1,
        },
        {
          id: 'fines',
          name: 'Sand / Fines',
          kind: 'fines',
          color: '#a77d4d',
          scale: 0.8,
          contrast: 0.75,
          variation: 0.35,
          relief: 0.24,
          roughness: 0.98,
          detail: 1,
        },
        {
          id: 'gravel',
          name: 'Geröll',
          kind: 'gravel',
          color: '#6c6258',
          scale: 1.25,
          contrast: 1.15,
          variation: 0.8,
          relief: 0.78,
          roughness: 0.96,
          detail: 1,
        },
        {
          id: 'ice',
          name: 'Eis',
          kind: 'ice',
          color: '#9eb9c2',
          scale: 1,
          contrast: 0.7,
          variation: 0.3,
          relief: 0.35,
          roughness: 0.68,
          detail: 1,
        },
      ],
    },
    materialStudioInspector(a) {
      const st = this.materialStudio,
        m = st.materials.find((x) => x.id === st.selected) || st.materials[0];
      const opts = st.materials
        .map(
          (x) =>
            '<option value="' + x.id + '" ' + (x.id === m.id ? 'selected' : '') + '>' + x.name + '</option>',
        )
        .join('');
      return (
        '<div class="section"><h3>' +
        a.name +
        '</h3><div class="section-body"><div style="color:#8fa6bc;margin-bottom:10px">M2 · Vorschau bleibt lokal. Erst „Auf Planet anwenden“ schreibt in den gewählten PlanetSim-Materialslot.</div><div class="inspector-grid"><label>Material</label><select id="msMaterial">' +
        opts +
        '</select></div><div class="inspector-grid" style="margin-top:8px"><label>PlanetSim-Slot</label><select id="msSlot"><option value="rock">Fels / Rock</option><option value="fines">Sand / Fines</option><option value="gravel">Geröll / Gravel</option><option value="ice">Eis / Ice</option></select></div><div style="display:flex;gap:6px;margin:8px 0 10px"><button class="tool" id="msNew">+ Neues Material</button><button class="tool" id="msDuplicate">Duplizieren</button></div><canvas id="msPreview" width="360" height="250" style="width:100%;height:250px;border:1px solid #25384a;border-radius:6px;background:#071019;display:block"></canvas><div style="font-size:11px;color:#8fa6bc;margin:6px 0 12px">Live-Vorschau · Ziehen: drehen · Mausrad: zoomen · Shift/Rechtsziehen: verschieben · Doppelklick: Ansicht zurücksetzen</div><div class="inspector-grid"><label>Name</label><input id="msName" value="' +
        m.name.replace(/"/g, '&quot;') +
        '"><label>Farbe</label><input id="msColor" type="color" value="' +
        m.color +
        '"><label>Mustergröße</label>' +
        psNumeric('msScale', m.scale, 0.25, 3, 0.05) +
        '<label>Kontrast</label>' +
        psNumeric('msContrast', m.contrast, 0, 2, 0.05) +
        '<label>Variation</label>' +
        psNumeric('msVariation', m.variation, 0, 1, 0.05) +
        '<label>Relief</label>' +
        psNumeric('msRelief', m.relief, 0, 2, 0.05) +
        '<label>Rauheit</label>' +
        psNumeric('msRoughness', m.roughness, 0, 1, 0.02) +
        '<label>Detail</label>' +
        psNumeric('msDetail', m.detail, 0.25, 3, 0.05) +
        '</div><div style="display:flex;gap:6px;margin-top:10px"><button class="tool" id="msReset">Zurücksetzen</button><button class="tool" id="msApply">Auf Planet anwenden</button></div><div id="msStatus" style="margin-top:8px;color:#8fa6bc">Vorschau lokal · Planet unverändert</div></div></div>'
      );
    },
    bindMaterialStudio() {
      const st = this.materialStudio,
        get = () => st.materials.find((x) => x.id === st.selected) || st.materials[0],
        ids = ['msScale', 'msContrast', 'msVariation', 'msRelief', 'msRoughness', 'msDetail'];
      const defaults = {
        rock: {
          color: '#5f5b54',
          scale: 1,
          contrast: 1,
          variation: 0.55,
          relief: 0.65,
          roughness: 0.86,
          detail: 1,
        },
        fines: {
          color: '#a77d4d',
          scale: 0.8,
          contrast: 0.75,
          variation: 0.35,
          relief: 0.24,
          roughness: 0.98,
          detail: 1,
        },
        gravel: {
          color: '#6c6258',
          scale: 1.25,
          contrast: 1.15,
          variation: 0.8,
          relief: 0.78,
          roughness: 0.96,
          detail: 1,
        },
        ice: {
          color: '#9eb9c2',
          scale: 1,
          contrast: 0.7,
          variation: 0.3,
          relief: 0.35,
          roughness: 0.68,
          detail: 1,
        },
      };
      const read = () => {
        const m = get();
        m.name = $('#msName').value || m.name;
        m.color = $('#msColor').value;
        m.scale = Number($('#msScale').value);
        m.contrast = Number($('#msContrast').value);
        m.variation = Number($('#msVariation').value);
        m.relief = Number($('#msRelief').value);
        m.roughness = Number($('#msRoughness').value);
        m.detail = Number($('#msDetail').value);
        return m;
      };
      const hex = (h) => {
        const n = parseInt(h.slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      };
      const preview = () => {
        const c = $('#msPreview');
        if (!c) return;
        const x = c.getContext('2d'),
          m = read(),
          view = st.view,
          W = c.width,
          H = c.height,
          img = x.createImageData(W, H),
          rgb = hex(m.color),
          S = Math.max(0.25, m.scale),
          D = Math.max(0.25, m.detail),
          radius = H * 0.43 * view.zoom,
          cx = W / 2 + view.panX,
          cy = H / 2 + view.panY,
          cyaw = Math.cos(view.yaw),
          syaw = Math.sin(view.yaw),
          cp = Math.cos(view.pitch),
          sp = Math.sin(view.pitch);
        for (let py = 0; py < H; py++)
          for (let px = 0; px < W; px++) {
            let nx = (px - cx) / radius,
              ny = (py - cy) / radius,
              r2 = nx * nx + ny * ny,
              i = (py * W + px) * 4;
            if (r2 > 1) {
              img.data.set([7, 16, 25, 255], i);
              continue;
            }
            let nz = Math.sqrt(1 - r2);
            const y1 = ny * cp - nz * sp,
              z1 = ny * sp + nz * cp,
              x2 = nx * cyaw + z1 * syaw,
              z2 = -nx * syaw + z1 * cyaw,
              u = (x2 / S) * 5.7,
              v = (y1 / S) * 5.7,
              w = (z2 / S) * 5.7,
              n1 = Math.sin(u * 1.7 + Math.sin(v * 1.3)) * Math.cos(v * 1.9 + Math.sin(w * 1.1)),
              n2 = Math.sin((u + v) * 4.1 * D + w * 2.3) * 0.35,
              n3 = Math.sin(u * 9.3 * D - v * 7.7 * D + w * 5.1) * 0.16;
            let pat = 0.5 + (n1 * 0.34 + n2 + n3 * 0.35) * m.variation;
            pat = 0.5 + (pat - 0.5) * m.contrast;
            const light = Math.max(0.08, nx * -0.28 + ny * -0.45 + nz * 0.86),
              ridge = (pat - 0.5) * m.relief * 0.35,
              shade = Math.max(0.05, light + ridge),
              rough = 1 - m.roughness * 0.18;
            img.data[i] = Math.min(255, rgb[0] * shade * rough);
            img.data[i + 1] = Math.min(255, rgb[1] * shade * rough);
            img.data[i + 2] = Math.min(255, rgb[2] * shade * rough);
            img.data[i + 3] = 255;
          }
        x.putImageData(img, 0, 0);
      };
      const rerender = () => {
        const a = this.systems.find((x) => x.id === 'materialstudio'),
          box = $('#planetInspectorContent');
        box.innerHTML = this.materialStudioInspector(a);
        this.bindMaterialStudio();
      };
      $('#msMaterial').onchange = (e) => {
        st.selected = e.target.value;
        rerender();
      };
      $('#msNew').onclick = () => {
        const id = 'custom' + st.nextId++;
        st.materials.push({
          id,
          name: 'Neues Material ' + st.nextId,
          kind: 'custom',
          color: '#777777',
          scale: 1,
          contrast: 1,
          variation: 0.5,
          relief: 0.5,
          roughness: 0.8,
          detail: 1,
        });
        st.selected = id;
        rerender();
      };
      $('#msDuplicate').onclick = () => {
        const base = get(),
          id = 'custom' + st.nextId++;
        st.materials.push({ ...base, id, name: base.name + ' Kopie', kind: 'custom' });
        st.selected = id;
        rerender();
      };
      $('#msReset').onclick = () => {
        const m = get(),
          d = defaults[m.kind] || {
            color: '#777777',
            scale: 1,
            contrast: 1,
            variation: 0.5,
            relief: 0.5,
            roughness: 0.8,
            detail: 1,
          };
        Object.assign(m, d);
        rerender();
      };
      for (const id of ids) {
        const n = $('#' + id),
          r = $('#' + id + 'Range');
        if (n && r) {
          r.oninput = () => {
            n.value = r.value;
            preview();
          };
          n.oninput = () => {
            r.value = n.value;
            preview();
          };
        }
      }
      $('#msColor').oninput = preview;
      $('#msName').oninput = () => {
        get().name = $('#msName').value;
        this.renderHierarchy();
      };
      $('#msApply').onclick = () => {
        const mat = read(),
          stx = $('#msStatus');
        if (stx) stx.textContent = 'Wird angewendet ...';
        this.post('materialSlot:set', { slot: $('#msSlot').value, material: mat });
      };
      const pc = $('#msPreview');
      if (pc) {
        let drag = false,
          mode = 'rotate',
          lx = 0,
          ly = 0;
        pc.style.cursor = 'grab';
        pc.oncontextmenu = (e) => e.preventDefault();
        pc.onpointerdown = (e) => {
          drag = true;
          mode = e.button === 2 || e.shiftKey ? 'pan' : 'rotate';
          lx = e.clientX;
          ly = e.clientY;
          pc.setPointerCapture(e.pointerId);
          pc.style.cursor = 'grabbing';
        };
        pc.onpointermove = (e) => {
          if (!drag) return;
          const dx = e.clientX - lx,
            dy = e.clientY - ly;
          lx = e.clientX;
          ly = e.clientY;
          if (mode === 'pan') {
            st.view.panX += dx * (pc.width / pc.clientWidth);
            st.view.panY += dy * (pc.height / pc.clientHeight);
          } else {
            st.view.yaw += dx * 0.012;
            st.view.pitch = Math.max(-1.35, Math.min(1.35, st.view.pitch + dy * 0.012));
          }
          preview();
        };
        pc.onpointerup = pc.onpointercancel = (e) => {
          drag = false;
          pc.style.cursor = 'grab';
        };
        pc.onwheel = (e) => {
          e.preventDefault();
          st.view.zoom = Math.max(0.55, Math.min(2.7, st.view.zoom * Math.exp(-e.deltaY * 0.0012)));
          preview();
        };
        pc.ondblclick = () => {
          Object.assign(st.view, { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 });
          preview();
        };
      }
      preview();
    },
    select(id) {
      this.selected = id;
      const a = this.systems.find((x) => x.id === id);
      this.renderHierarchy();
      const box = $('#planetInspectorContent');
      if (!a) {
        box.innerHTML = '<div class="section"><h3>Keine Auswahl</h3></div>';
        return;
      }
      if (id === 'lighting') {
        box.innerHTML = this.lightingInspector(a);
        this.bindLighting();
        return;
      }
      if (id === 'atmosphere') {
        box.innerHTML = this.atmosphereInspector(a);
        this.bindAtmosphere();
        return;
      }
      if (id === 'terrain') {
        box.innerHTML = this.terrainInspector(a);
        this.bindTerrain();
        return;
      }
      if (id === 'biome') {
        if (!this.habitatPresets) this.post('preset:get');
        box.innerHTML = this.habitatInspector(a);
        this.bindHabitat();
        this.bindBiomeRules();
        this.bindVisualization('biome');
        return;
      }
      if (id === 'geology') {
        if (!this.geology) this.post('geology:get');
        box.innerHTML = this.geologyInspector(a);
        this.bindGeology();
        this.bindVisualization('geology');
        return;
      }
      if (id === 'materialstudio') {
        box.innerHTML = this.materialStudioInspector(a);
        this.bindMaterialStudio();
        return;
      }
      box.innerHTML =
        '<div class="section"><h3>' +
        a.name +
        '</h3><div class="section-body"><div class="inspector-grid"><label>Asset ID</label><input readonly value="' +
        a.id +
        '"><label>Quelle</label><input readonly value="PlanetSim-v3"><label>Status</label><input readonly value="Bridge erkannt"></div><div style="margin-top:8px;color:#8fa6bc">System-Asset erkannt. Eigenschafts-Bridge folgt schrittweise.</div></div></div>';
    },
    init() {
      this.renderHierarchy();
    },
  };
  PlanetSimAssetBridge.init();
  window.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'ForgePlanetSim') return;
    if (m.type === 'geologyDefinitions:written') {
      const st = document.querySelector('#p2Status');
      if (st)
        st.textContent =
          m.data && m.data.ok
            ? 'P3.1 aktiv: ' + m.data.count + ' geologische Regionen steuern die PlanetSim-Generierung.'
            : 'P3.1 Fehler: ' + String((m.data && m.data.error) || 'Regionsaustausch fehlgeschlagen');
      return;
    }
    if (m.type === 'profile:state') {
      PlanetSimAssetBridge.habitat = m.data || null;
      if (PlanetSimAssetBridge.selected === 'biome') PlanetSimAssetBridge.select('biome');
    }
    if (m.type === 'biomeRules:written') {
      const st = $('#brStatus');
      if (st)
        st.textContent =
          m.data && m.data.ok
            ? '✓ Resolver aktiv · Regionalmaterial wird neu aufgebaut'
            : 'Fehler: ' + String((m.data && m.data.error) || 'Resolver abgelehnt');
      if (m.data && m.data.ok) PlanetSimAssetBridge.post('regions:get');
    }
    if (m.type === 'geology:state') {
      PlanetSimAssetBridge.geology = m.data || null;
      if (PlanetSimAssetBridge.selected === 'geology') PlanetSimAssetBridge.select('geology');
    }
    if (m.type === 'regions:state') {
      PlanetSimAssetBridge.regions = m.data || null;
    }
    if (m.type === 'materialSlot:applied') {
      const st = $('#msStatus');
      if (st)
        st.textContent =
          m.data && m.data.ok
            ? '✓ Material angewendet'
            : 'Fehler: ' + String((m.data && m.data.error) || 'Material abgelehnt');
    }
    if (m.type === 'habitatAppearance:state') {
      PlanetSimAssetBridge.habitatAppearance = m.data || null;
      if (
        PlanetSimAssetBridge.selected === 'biome' &&
        !(document.activeElement && document.activeElement.tagName === 'SELECT')
      ) {
        const a = PlanetSimAssetBridge.systems.find((x) => x.id === 'biome'),
          box = $('#planetInspectorContent');
        if (a && box) {
          box.innerHTML = PlanetSimAssetBridge.habitatInspector(a);
          PlanetSimAssetBridge.bindHabitat();
        }
      }
    }
    if (m.type === 'preset:state') {
      PlanetSimAssetBridge.habitatPresets = m.data || null;
      if (
        PlanetSimAssetBridge.selected === 'biome' &&
        !(document.activeElement && document.activeElement.tagName === 'SELECT')
      ) {
        const a = PlanetSimAssetBridge.systems.find((x) => x.id === 'biome'),
          box = $('#planetInspectorContent');
        if (a && box) {
          box.innerHTML = PlanetSimAssetBridge.habitatInspector(a);
          PlanetSimAssetBridge.bindHabitat();
        }
      }
    }
    if (m.type === 'preset:written') {
      const st = $('#psHabStatus');
      if (m.data && m.data.ok) {
        PlanetSimAssetBridge.habitat = { profile: m.data.profile };
        PlanetSimAssetBridge.post('profile:get');
        if (st) st.textContent = '✓ PlanetSim-Vorlage geladen';
      } else if (st) st.textContent = 'Fehler: ' + String((m.data && m.data.error) || 'Vorlage abgelehnt');
    }
    if (m.type === 'profile:written') {
      if (m.data && m.data.ok) {
        PlanetSimAssetBridge.geology = { profile: m.data.profile };
        const gs = $('#geoStatus');
        if (gs) gs.textContent = '✓ PlanetSim-Geologie neu berechnet';
        if (PlanetSimAssetBridge.selected === 'geology')
          setTimeout(() => PlanetSimAssetBridge.post('regions:get'), 0);
      }
      const st = $('#psHabStatus');
      if (m.data && m.data.ok) {
        PlanetSimAssetBridge.habitat = { profile: m.data.profile };
        if (st) st.textContent = '✓ PlanetSim aktualisiert';
        PlanetSimAssetBridge.post('surface:get');
        setTimeout(() => {
          if (PlanetSimAssetBridge.selected === 'biome') PlanetSimAssetBridge.select('biome');
        }, 0);
      } else if (st) st.textContent = 'Fehler: ' + String((m.data && m.data.error) || 'Änderung abgelehnt');
    }
  });
  const ForgeViewerSwitch = {
    mode: 'forge',
    set(mode) {
      this.mode = mode === 'cloudlab' || mode === 'planetsim' ? mode : 'forge';
      const lab = this.mode === 'cloudlab',
        planet = this.mode !== 'forge';
      document.getElementById('viewMenu').classList.remove('open');
      const f = $('#planetSimViewer');
      const sync = () => f.contentWindow.CloudLab?.setActive(this.mode === 'cloudlab');
      if (f.contentWindow.CloudLab) sync();
      else f.addEventListener('load', sync, { once: true });
      $('#checkCloudLab').textContent = lab ? '✓' : '';
      $('#planetSimViewer').style.display = planet ? 'block' : 'none';
      $('#gfx').style.visibility = planet ? 'hidden' : 'visible';
      $('#threeMainCanvas').style.visibility = planet ? 'hidden' : 'visible';
      $('#gizmoCanvas').style.visibility = planet ? 'hidden' : 'visible';
      document.querySelector('.viewport-info').style.display = planet ? 'none' : '';
      document.querySelector('.stats').style.display = planet ? 'none' : '';
      document.querySelector('.hint').style.display = planet ? 'none' : '';
      $('#checkViewForge').textContent = planet ? '' : '✓';
      $('#checkViewPlanetSim').textContent = planet && !lab ? '✓' : '';
      $('#forgeHierarchy').style.display = planet ? 'none' : '';
      $('#planetHierarchy').style.display = planet ? '' : 'none';
      if (planet) PlanetSimAssetBridge.renderHierarchy();
      $('#hierarchyTitle').textContent = planet ? 'PlanetSim Assets' : 'Szenenhierarchie';
      $('#forgeInspector').style.display = planet ? 'none' : '';
      $('#planetInspector').style.display = planet ? '' : 'none';
      $('#inspectorPanelTitle').textContent = planet ? 'PlanetSim Inspector' : 'Inspector';
      log(
        'Viewer: ' + (planet ? 'PlanetSim Renderer · eigener Editor-Arbeitsbereich' : 'Forge3D Renderer'),
        'ok',
      );
    },
  };
  window.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'ForgePlanetSim') return;
    if (m.type === 'profile:resetDone') {
      const st = document.getElementById('r5Status');
      if (m.data && m.data.ok) {
        ['surface:get', 'lighting:get', 'atmosphere:get', 'terrain:get'].forEach((t) =>
          PlanetSimAssetBridge.post(t),
        );
        if (st) st.textContent = 'Reset erfolgreich · native PlanetSim-Ausgangswerte wiederhergestellt';
        setTimeout(() => {
          if (PlanetSimAssetBridge.selected === 'biome') PlanetSimAssetBridge.select('biome');
        }, 80);
      } else if (st) st.textContent = 'Reset fehlgeschlagen: ' + ((m.data && m.data.error) || 'unbekannt');
      return;
    }
    if (m.type === 'profile:state') {
      const r = window.__r5Regression,
        st = document.getElementById('r5Status');
      if (r) {
        r.checks.profile = !!(m.data && m.data.profile);
        r.checks.terrainRevision = Number.isFinite(m.data && m.data.terrainRevision);
        r.checks.surface = !!PlanetSimAssetBridge.surface;
        r.checks.material = !!PlanetSimAssetBridge.materialState;
        const bad = Object.entries(r.checks)
          .filter(([, v]) => !v)
          .map(([k]) => k);
        if (st)
          st.textContent = bad.length
            ? 'Regression: OFFEN · ' + bad.join(', ')
            : 'Regression: PASS · Bridge, Controls, Profil, Surface/Material und Terrain-Revision vorhanden';
        window.__r5Regression = null;
      }
      return;
    }
    if (m.type === 'profile:written') {
      if (m.data && m.data.ok) {
        ['surface:get', 'lighting:get', 'atmosphere:get', 'terrain:get'].forEach((t) =>
          PlanetSimAssetBridge.post(t),
        );
        log('PlanetSim neu berechnet · Terrain/Surface/Material/Appearance Refresh', 'ok');
        setTimeout(() => {
          if (PlanetSimAssetBridge.selected === 'biome') PlanetSimAssetBridge.select('biome');
        }, 80);
      } else log('PlanetSim Profilfehler: ' + ((m.data && m.data.error) || 'unbekannt'), 'bad');
      return;
    }
    if (m.type === 'bridge:ready') {
      PlanetSimAssetBridge.post('lighting:get');
      return;
    }
    if (m.type === 'atmosphere:ready') {
      PlanetSimAssetBridge.post('atmosphere:get');
      return;
    }
    if (m.type === 'terrain:ready') {
      PlanetSimAssetBridge.post('terrain:get');
      return;
    }
    if (m.type === 'renderer:snapshot') {
      PlanetSimAssetBridge.rendererSnapshot = m.data;
      PlanetSimAssetBridge.rendererMaterialState = PlanetSimMaterialAdapter.fromSnapshot(m.data);
      PlanetSimAssetBridge.rendererDebugPreview = PlanetSimRendererDebugPreview.build(
        m.data,
        PlanetSimAssetBridge.rendererMaterialState,
      );
      if (PlanetSimAssetBridge.selected === 'biome') PlanetSimAssetBridge.select('biome');
      return;
    }
    if (m.type === 'surface:ready') {
      PlanetSimAssetBridge.post('surface:get');
      return;
    }
    if (m.type === 'surface:state') {
      PlanetSimAssetBridge.surface = m.data;
      if (PlanetSimAssetBridge.selected === 'biome') PlanetSimAssetBridge.select('biome');
      return;
    }
    if (m.type === 'lighting:state') {
      PlanetSimAssetBridge.lighting = m.data;
      window.__planetSimLightingState = Object.freeze({ ...m.data });
      if (PlanetSimAssetBridge.selected === 'lighting') PlanetSimAssetBridge.select('lighting');
      return;
    }
    if (m.type === 'atmosphere:state') {
      PlanetSimAssetBridge.atmosphere = m.data;
      if (PlanetSimAssetBridge.selected === 'atmosphere') PlanetSimAssetBridge.select('atmosphere');
      return;
    }
    if (m.type === 'terrain:state') {
      PlanetSimAssetBridge.terrain = m.data;
      if (PlanetSimAssetBridge.selected === 'terrain' && !document.querySelector('#psTerrainQuality:focus'))
        PlanetSimAssetBridge.select('terrain');
    }
  });
  $('#planetSimViewer').addEventListener('load', () => {
    setTimeout(() => PlanetBuilderP2.pushGeologyDefinitions(false), 0);
    PlanetSimAssetBridge.post('lighting:get');
    PlanetSimAssetBridge.post('atmosphere:get');
    PlanetSimAssetBridge.post('terrain:get');
    if (PlanetSimAssetBridge.selected) PlanetSimAssetBridge.select(PlanetSimAssetBridge.selected);
  });
  $('#viewForge').onclick = () => ForgeViewerSwitch.set('forge');
  $('#viewCloudLab').onclick = () => ForgeViewerSwitch.set('cloudlab');
  $('#viewPlanetSim').onclick = () => ForgeViewerSwitch.set('planetsim');
  const debugCenter = $('#debugCenterWindow');
  function refreshDebugCenter() {
    if (!debugCenter || debugCenter.style.display === 'none') return;
    $('#debugBackend').textContent = $('#backendBadge')?.textContent || AppState.backend || '—';
    $('#debugMainRenderer').textContent = $('#mainRendererBadge')?.textContent || ForgeRenderMode.mode;
    $('#debugThree').textContent = $('#threeBadge')?.textContent || 'THREE r' + THREE.REVISION;
    $('#debugPlanetBridge').textContent =
      $('#planetBridgeBadge')?.textContent || (PlanetBridge.ready ? 'bereit' : 'nicht bereit');
    const st = ForgeRenderMode.stats();
    $('#debugFps').textContent = AppState.fpsSamples?.length
      ? Math.round(AppState.fpsSamples.reduce((a, b) => a + b, 0) / AppState.fpsSamples.length)
      : '—';
    $('#debugDrawCalls').textContent = st?.calls ?? AppState.drawCalls ?? '—';
    $('#debugTriangles').textContent = st?.triangles ?? '—';
    $('#debugGeometries').textContent = st?.geometries ?? '—';
  }
  $('#openDebugCenter').onclick = () => {
    debugCenter.style.display = 'block';
    refreshDebugCenter();
  };
  $('#debugCenterClose').onclick = () => (debugCenter.style.display = 'none');
  $('#debugToggleRenderer').onclick = () => {
    ForgeRenderMode.toggle(camera);
    refreshDebugCenter();
  };
  $('#debugThreeTest').onclick = () => {
    $('#threeTest').click();
    refreshDebugCenter();
  };
  $('#debugRenderInfra').onclick = () => {
    $('#renderInfraTest').click();
    refreshDebugCenter();
  };
  $('#debugPlanetBridgeTest').onclick = () => {
    $('#planetBridgeTest').click();
    refreshDebugCenter();
  };
  $('#debugPlanetDetails').onclick = () => {
    const w = $('#planetDebugWindow');
    if (w) w.style.display = 'block';
  };
  setInterval(refreshDebugCenter, 500);
  $('#toggleThreeMain').onclick = () => ForgeRenderMode.toggle(camera);
  $('#threeTest').onclick = () => {
    try {
      $('#threeTestPanel').style.display = 'block';
      if (!threeCompat) {
        threeCompat = new ForgeThreeRenderer($('#threeCanvas'));
        window.__forgeThreeRenderer = threeCompat;
      }
      $('#threeTestInfo').textContent =
        'Forge Gizmo + Inspector steuern dieselben Scene-Daten und Three-Objekte live';
    } catch (e) {
      $('#threeTestInfo').textContent = 'Fehler: ' + e.message;
    }
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'contextmenu'])
    $('#threeMainCanvas').addEventListener(
      type,
      (e) => {
        if (type === 'pointerup' && e.button === 0) {
          const hit = threePick(e, camera);
          if (hit) selectObject(hit.id);
        }
        const C = type === 'wheel' ? WheelEvent : PointerEvent;
        try {
          canvas.dispatchEvent(new C(type, e));
        } catch {}
      },
      { passive: false },
    );
  $('#threeClose').onclick = () => ($('#threeTestPanel').style.display = 'none');
  $('#renderInfraTest').onclick = () => {
    try {
      $('#threeTestPanel').style.display = 'block';
      if (!threeCompat) {
        threeCompat = new ForgeThreeRenderer($('#threeCanvas'));
        window.__forgeThreeRenderer = threeCompat;
      }
      const infra = threeCompat.initRenderInfrastructure();
      $('#renderInfraInfo').textContent = infra.ready
        ? 'OK: DataTexture + 3D Texture + Shader + Offscreen RenderTarget aktiv'
        : 'Nicht bereit';
      $('#threeTestInfo').textContent = 'T0.8 rendert eine Shader-Vorschau über WebGLRenderTarget';
    } catch (e) {
      $('#renderInfraInfo').textContent = 'Fehler: ' + e.message;
    }
  };
  let renderer;
  try {
    try {
      renderer = new WebGL2Renderer(canvas);
      await renderer.init();
      AppState.backend = 'WebGL 2 (stabil)';
      $('#backendBadge').className = 'badge ok';
      log('WebGL-2-Stabilitätsbackend aktiv', 'ok');
      log('WebGPU vorübergehend deaktiviert: schwarzer Viewport reproduziert', 'warn');
    } catch (e) {
      log('WebGL 2 nicht aktiv: ' + e.message, 'warn');
      renderer = new WebGPURenderer(canvas);
      await renderer.init();
      AppState.backend = 'WebGPU (Notfall)';
      $('#backendBadge').className = 'badge warn';
      log('WebGPU-Notfallbackend aktiv', 'warn');
    }
    $('#backendBadge').textContent = AppState.backend;
    $('#resetCamera').onclick = () => camera.reset();
    $('#focusScene').onclick = () => camera.focus();
    camera.onClick = (e) => {
      const hit = pickObject(e, camera, canvas);
      selectObject(hit ? hit.id : null);
    };
    Gizmo.bind(camera, canvas);
    $('#modeMove').onclick = () => Gizmo.setMode('move');
    $('#modeRotate').onclick = () => Gizmo.setMode('rotate');
    $('#modeScale').onclick = () => Gizmo.setMode('scale');
    addEventListener('keydown', (e) => {
      if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (e.key === 'Home') {
        e.preventDefault();
        camera.reset();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        camera.focus();
      } else if (e.key === 'w' || e.key === 'W') Gizmo.setMode('move');
      else if (e.key === 'e' || e.key === 'E') Gizmo.setMode('rotate');
      else if (e.key === 'r' || e.key === 'R') Gizmo.setMode('scale');
    });
    renderHierarchy();
    refreshInspector();
    Gizmo.setMode('move');
    ['objectName', 'px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz'].forEach((id) =>
      $('#' + id).addEventListener('input', applyInspector),
    );
    $('#objectMetallic').addEventListener('input', () => {
      const o = selectedObject(),
        v = parseFloat($('#objectMetallic').value);
      if (o && o.intensity === undefined && Number.isFinite(v)) o.metallic = Math.max(0, Math.min(1, v));
    });
    $('#objectRoughness').addEventListener('input', () => {
      const o = selectedObject(),
        v = parseFloat($('#objectRoughness').value);
      if (o && o.intensity === undefined && Number.isFinite(v)) o.roughness = Math.max(0.02, Math.min(1, v));
    });
    $('#objectEmissive').addEventListener('input', () => {
      const o = selectedObject();
      if (o && o.intensity === undefined && o.entityType !== 'planet')
        o.emissive = hexRgb3($('#objectEmissive').value);
    });
    $('#objectEmissiveIntensity').addEventListener('input', () => {
      const o = selectedObject(),
        v = parseFloat($('#objectEmissiveIntensity').value);
      if (o && o.intensity === undefined && Number.isFinite(v)) o.emissiveIntensity = Math.max(0, v);
    });
    $('#objectVisible').addEventListener('change', () => {
      const o = selectedObject();
      if (o && o.intensity === undefined && o.entityType !== 'planet')
        o.visible = $('#objectVisible').checked;
    });
    $('#objectCastShadow').addEventListener('change', () => {
      const o = selectedObject();
      if (o && o.intensity === undefined && o.entityType !== 'planet')
        o.castShadow = $('#objectCastShadow').checked;
    });
    $('#objectColor').addEventListener('input', () => {
      const o = selectedObject();
      if (o && o.intensity === undefined && o.entityType !== 'planet')
        o.color = [...hexRgb3($('#objectColor').value), 1];
    });
    $('#aimSpot').addEventListener('click', () => {
      const o = selectedObject();
      if (!o || o.intensity === undefined) return;
      const target = [0, 0.65, 0],
        r = directionToRotation(V3.sub(target, o.position));
      o.rotation = [r[0], r[1], 0];
      refreshInspector();
      log('Spot-Light auf Szenenzentrum ausgerichtet', 'ok');
    });
    $('#lightType').addEventListener('change', () => {
      const o = selectedObject();
      if (o && o.intensity !== undefined) {
        o.type = $('#lightType').value;
        spotVisibility(o.type === 'spot');
      }
    });
    $('#lightUseTemperature').addEventListener('change', () => {
      const o = selectedObject();
      if (o && o.intensity !== undefined) o.useTemperature = $('#lightUseTemperature').checked;
    });
    $('#lightTemperature').addEventListener('input', () => {
      const o = selectedObject(),
        v = parseFloat($('#lightTemperature').value);
      if (o && o.intensity !== undefined && Number.isFinite(v))
        o.temperature = Math.max(1000, Math.min(12000, v));
    });
    $('#lightFalloff').addEventListener('change', () => {
      const o = selectedObject();
      if (o && o.intensity !== undefined) o.falloff = $('#lightFalloff').value;
    });
    $('#lightSourceRadius').addEventListener('input', () => {
      const o = selectedObject(),
        v = parseFloat($('#lightSourceRadius').value);
      if (o && o.intensity !== undefined && Number.isFinite(v)) o.sourceRadius = Math.max(0, v);
    });
    $('#lightInnerCone').addEventListener('input', () => {
      const o = selectedObject(),
        v = parseFloat($('#lightInnerCone').value);
      if (o && o.intensity !== undefined && Number.isFinite(v))
        o.innerCone = Math.max(0, Math.min(v, o.outerCone - 1));
    });
    $('#lightOuterCone').addEventListener('input', () => {
      const o = selectedObject(),
        v = parseFloat($('#lightOuterCone').value);
      if (o && o.intensity !== undefined && Number.isFinite(v))
        o.outerCone = Math.max(o.innerCone + 1, Math.min(89, v));
    });
    $('#lightDiffuse').addEventListener('change', () => {
      const o = selectedObject();
      if (o && o.intensity !== undefined) o.affectDiffuse = $('#lightDiffuse').checked;
    });
    $('#lightSpecular').addEventListener('change', () => {
      const o = selectedObject();
      if (o && o.intensity !== undefined) o.affectSpecular = $('#lightSpecular').checked;
    });
    $('#lightCastShadow').addEventListener('change', () => {
      const o = selectedObject();
      if (o && o.intensity !== undefined) o.castShadow = $('#lightCastShadow').checked;
    });
    $('#lightEnabled').addEventListener('change', () => {
      const o = selectedObject();
      if (o && o.intensity !== undefined) o.enabled = $('#lightEnabled').checked;
    });
    $('#lightColor').addEventListener('input', () => {
      const o = selectedObject();
      if (o && o.intensity !== undefined) o.color = hexRgb3($('#lightColor').value);
    });
    $('#lightIntensity').addEventListener('input', () => {
      const o = selectedObject(),
        v = parseFloat($('#lightIntensity').value);
      if (o && o.intensity !== undefined && Number.isFinite(v)) o.intensity = Math.max(0, v);
    });
    $('#lightRadius').addEventListener('input', () => {
      const o = selectedObject(),
        v = parseFloat($('#lightRadius').value);
      if (o && o.intensity !== undefined && Number.isFinite(v)) o.radius = Math.max(0.1, v);
    });
    $('#planetRegenerate').onclick = regenerateSelectedPlanet;
    $('#planetRandomSeed').onclick = () => {
      const o = selectedObject();
      if (!o || o.entityType !== 'planet') return;
      $('#planetSeed').value = Math.floor(Math.random() * 2147483646) + 1;
      $('#planetInspectorStatus').textContent = 'Neuer Seed vorbereitet. Regenerieren zum Anwenden.';
    };
    $('#planetOpenDebug').onclick = () => PlanetDebug.open();
    $('#planetSeed').addEventListener('input', () => {
      $('#planetInspectorStatus').textContent = 'Seed geändert. Regenerieren zum Anwenden.';
    });
    $('#planetType').addEventListener('change', () => {
      $('#planetInspectorStatus').textContent = 'Planetentyp geändert. Regenerieren zum Anwenden.';
    });
    $('#planetSampleLat').addEventListener('input', updatePlanetSampleInspector);
    $('#planetSampleLon').addEventListener('input', updatePlanetSampleInspector);
    $('.inspector').addEventListener('input', () => ForgeThreeBridge.onInspector());
    $('.inspector').addEventListener('change', () => ForgeThreeBridge.onInspector());
    $('#addCube').onclick = () => {
      let id = Scene.nextId++;
      Scene.objects.push({
        id,
        name: 'Cube ' + id,
        position: [0, 1, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color: [0.32, 0.65, 0.88, 1],
        visible: true,
        castShadow: true,
        mesh: 'Cube',
        metallic: 0.1,
        roughness: 0.5,
        emissive: [0, 0, 0],
        emissiveIntensity: 0,
        model: M4.transform([0, 1, 0]),
      });
      selectObject(id);
      log('Objekt hinzugefügt: Cube ' + id, 'ok');
    };
    ($('#addPlanet') || document.createElement('button')).onclick = () => {
      try {
        const id = Scene.nextPlanetId++,
          assetId = 'planet-' + id,
          a = PlanetBridge.createPlanetAsset({ id: assetId, seed: 240923, type: 'arid' });
        Scene.planets.push({
          id,
          name: 'Planet ' + id,
          entityType: 'planet',
          planetAssetId: assetId,
          provider: a.provider,
          coreVersion: a.coreVersion,
          seed: a.seed,
          planetType: a.planetType,
          profile: a.profile,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          visible: true,
        });
        selectObject(id);
        PlanetDebug.setResult(a, PlanetBridge.sampleDirection(assetId, [0, 1, 0]));
        log('Planet Entity hinzugefügt: Planet ' + id, 'ok');
      } catch (e) {
        log('Planet Entity Fehler: ' + e.message, 'warn');
      }
    };
    $('#addLight').onclick = () => {
      let id = Scene.nextLightId++;
      Scene.lights.push({
        id,
        name: 'PointLight ' + id,
        position: [0, 3, 0],
        color: [1, 0.72, 0.4],
        intensity: 4,
        radius: 8,
        enabled: true,
        type: 'point',
        useTemperature: false,
        temperature: 3200,
        falloff: 'physical',
        sourceRadius: 0.15,
        innerCone: 22,
        outerCone: 35,
        affectDiffuse: true,
        affectSpecular: true,
        castShadow: false,
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      });
      selectObject(id);
      log('Dynamisches Punktlicht hinzugefügt', 'ok');
    };
    $('#removeObject').onclick = () => {
      let o = selectedObject();
      if (!o) return;
      Scene.objects = Scene.objects.filter((x) => x.id !== o.id);
      Scene.lights = Scene.lights.filter((x) => x.id !== o.id);
      if (o.entityType === 'planet') {
        PlanetBridge.dispose(o.planetAssetId);
        Scene.planets = Scene.planets.filter((x) => x.id !== o.id);
      }
      selectObject(Scene.objects[0]?.id ?? Scene.lights[0]?.id ?? Scene.planets[0]?.id ?? null);
      log('Objekt entfernt: ' + o.name, 'ok');
    };
    AppState.running = true;
    let statAt = performance.now(),
      frames = 0;
    function loop(t) {
      if (!AppState.running) return;
      let dt = Math.min(100, t - AppState.lastTime);
      AppState.lastTime = t;
      renderer.render(camera);
      ForgeRenderMode.render(camera);
      if (threeCompat && $('#threeTestPanel').style.display !== 'none') threeCompat.render(camera, Scene);
      Gizmo.draw(camera, canvas);
      frames++;
      AppState.frameSamples.push(dt);
      if (AppState.frameSamples.length > 90) AppState.frameSamples.shift();
      if (t - statAt > 400) {
        let avg =
          AppState.frameSamples.reduce((a, b) => a + b, 0) / Math.max(1, AppState.frameSamples.length);
        $('#fps').textContent = 'FPS ' + Math.round(1000 / avg);
        $('#frameTime').textContent = 'Frame ' + avg.toFixed(2) + ' ms';
        const ts = ForgeRenderMode.stats();
        $('#drawCalls').textContent =
          ForgeRenderMode.mode === 'three' && ts
            ? 'Draw ' + ts.calls + ' · Tri ' + ts.triangles
            : 'Draw Calls ' + AppState.drawCalls;
        let p = camera.position;
        $('#camPos').textContent = p.map((v) => v.toFixed(2)).join(', ');
        $('#camTarget').textContent = camera.target.map((v) => v.toFixed(2)).join(', ');
        $('#camDistance').textContent = camera.distance.toFixed(2);
        statAt = t;
        frames = 0;
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
    addEventListener('beforeunload', () => {
      try {
        ForgeRenderMode.three?.dispose();
        threeCompat?.dispose();
      } catch {}
    });
    log('Testszene und Editor-Kamera gestartet', 'ok');
  } catch (e) {
    console.error(e);
    $('#fatal').style.display = 'grid';
    $('#fatalText').textContent = e.message;
    $('#backendBadge').textContent = 'Kein Backend';
    $('#backendBadge').className = 'badge warn';
    log('Startfehler: ' + e.message, 'warn');
  }
})();
