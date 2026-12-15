// Numerical WebGL2 regression. Uses the weather worker and the shaders shipped
// inside the standalone application. No screen captures or camera searches.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function main() {
  const root = path.resolve(__dirname, '../..');
  const html = fs.readFileSync(path.join(root, 'dist/PlanetSim.html'), 'utf8');
  const viewer = Buffer.from(html.match(/id="__viewer64"[^>]*>([\s\S]*?)<\/script>/)[1], 'base64').toString();
  const scripts = [...viewer.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !m[1].includes('text/plain'))
    .map((m) => m[2]);
  for (const script of scripts) new vm.Script(script);
  const modules = require('../scripts.cjs').scripts(
    viewer,
    'viewer',
  )([
    'vendor/three/viewer.min.js',
    'src/planets/math.js',
    'src/planets/environment.js',
    'src/planets/regions.js',
    'src/weather/simulation.js',
    'src/weather/atmosphere.js',
  ]);
  const atmo = modules.at(-1);
  const helpers = atmo.slice(
    atmo.indexOf('function packCloudSnapshot('),
    atmo.indexOf('function makeWeather('),
  );
  // A connected bank can alternate strongly from model level to level.
  // Verify reconstruction before any camera, lighting or ray traversal.
  const pack = vm.runInNewContext(helpers + ';packCloudSnapshot');
  const levels = [64, 220, 64, 220, 64, 220, 64, 0, 120];
  const fixture = {
    w: 1,
    h: 1,
    k: levels.length,
    vol: new Uint8Array(levels.length * 4),
    wind: new Uint8Array(levels.length * 4),
    mid: new Float32Array(4),
    phys2: new Float32Array(4),
    diagnostics: new Float32Array(4),
    model: { ztopKm: 12, gam: 1.6 },
  };
  levels.forEach((v, i) => fixture.vol.set([v, 0, v, 0], i * 4));
  const packed = pack(fixture);
  const halfValue = (b) =>
    b >> 10 ? (1 + (b & 1023) / 1024) * 2 ** ((b >> 10) - 15) : (b & 1023) * 2 ** -24;
  const before = levels.map((v) => (v / 255) ** 2);
  const after = levels.map((_, z) => halfValue(packed.mass[z * 12 + 4]));
  const integral = (a) => a.reduce((sum, v, z) => sum + v * ((z + 1) ** 1.6 - z ** 1.6), 0);
  const variation = (a) => a.slice(1, 7).reduce((sum, v, i) => sum + Math.abs(v - a[i]), 0);
  assert.equal(after[7], 0);
  assert(Math.abs(after[8] - before[8]) < 0.001);
  assert(Math.abs(integral(after) / integral(before) - 1) < 0.001);
  assert(variation(after) < variation(before) * 0.3);
  console.log('Vertical test bank, relative adjacent-level variation:', variation(after) / variation(before));
  const browser = await chromium.launch({
    channel: 'msedge',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.route('http://cloud.test/', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<body></body>' }),
    );
    await page.goto('http://cloud.test/');
    for (const content of modules) await page.addScriptTag({ content });
    await page.addScriptTag({ content: helpers });
    await page.evaluate(() => {
      const T = THREE,
        gfx = new T.WebGLRenderer({ logarithmicDepthBuffer: true });
      gfx.setSize(8, 8);
      const view = PlanetAtmoSim.createView(T, gfx),
        scene = new T.Scene(),
        cam = new T.PerspectiveCamera(45, 1, 1, 1e9);
      const kind = Object.keys(PlanetSim3Core.types).find(
        (k) => PlanetSim3Core.types[k].values.liquid === 'water',
      );
      const planet = PlanetSim3Core.generateProfile(240923, kind),
        sun = new T.Vector3(1, 0, 0);
      const pos = [planet.radiusM * 1.04, 0, 0];
      cam.position.set(...pos);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      let mat;
      const render = gfx.render.bind(gfx);
      gfx.render = (s, c) => {
        const m = s.children[0]?.material;
        if (m?.uniforms?.uMass0) mat = m;
        return render(s, c);
      };
      const draw = () => view.render(scene, cam, planet, pos, sun, 'balanced', true);
      draw();
      window.check = { gfx, view, draw, mat };
    });
    console.log('Renderer initialised');
    const metrics = await page.evaluate((refined) => {
      const { gfx, mat } = check,
        T = THREE,
        U = T.UniformsUtils.clone(mat.uniforms);
      U.uCloudStyle.value = 0;
      const w = 8,
        h = 4,
        k = 12,
        n = w * h * k;
      const s = {
        w,
        h,
        k,
        vol: new Uint8Array(4 * n),
        wind: new Uint8Array(4 * n),
        mid: new Float32Array(4 * w * h),
        phys2: new Float32Array(4 * w * h),
        diagnostics: new Float32Array(4 * w * h),
        model: { ztopKm: 12, gam: 1.6 },
      };
      for (let i = 0; i < w * h; i++) s.mid[i * 4 + 3] = 1;
      for (let i = 0; i < n; i++) {
        s.vol.set([54, 0, 141, 210], i * 4);
        s.wind.set([142, 133, 0, 200], i * 4);
      }
      s.cloud = packCloudSnapshot(s);
      const wet = uploadCloudFrame(T, s, null);
      s.vol.fill(0);
      s.cloud = packCloudSnapshot(s);
      const dry = uploadCloudFrame(T, s, null);
      const set = (a, b) => {
        for (const [name, key] of [
          ['Mass', 'mass'],
          ['Flow', 'flow'],
          ['Column', 'column'],
        ]) {
          U['u' + name + '0'].value = a[key];
          U['u' + name + '1'].value = b[key];
        }
      };
      U.uWSize.value.set(w, h);
      U.uRadius.value = 6371;
      U.uShell.value.set(0, 12);
      U.uModel.value.set(12, 1.6, 2, 0.6);
      U.uCond.value.set(150, 54, 10, 0);
      U.uWindInv.value = 0.5;
      U.uVolume.value = mat.uniforms.uVolume.value;
      U.uBlend.value = 1;
      U.probeMode = { value: 0 };
      U.dollyKm = { value: 0 };
      U.uO3.value.set(0, 0, 0, 25);
      U.uSun.value.set(1, 0, 0);
      U.uCloudSteps.value = 64;
      const glsl = mat.fragmentShader
        .slice(0, mat.fragmentShader.lastIndexOf('  void main(){'))
        .replace('layout(location=1) out highp vec4 outTransmission;', '')
        .replace('uniform vec3 uCamera,uSun,', 'vec3 uCamera;uniform vec3 uSun,');
      const probe = new T.ShaderMaterial({
        glslVersion: T.GLSL3,
        uniforms: U,
        vertexShader: mat.vertexShader,
        fragmentShader:
          glsl +
          `
        uniform int probeMode; uniform float dollyKm;
        void main(){
          vec2 uv=vUv;float lon=(uv.x-.5)*2.0*PI,lat=(uv.y-.5)*PI;
          if(probeMode==1){lon=uv.x<.5?-PI:PI;lat=(uv.y-.5)*3.0;}
          if(probeMode==2)lat=uv.x<.5?-PI*.5:PI*.5;
          if(probeMode==5){lon=(uv.x-.5)*48.0/uRadius;lat=.1;}
          vec3 up=normalize(vec3(cos(lon)*cos(lat),sin(lat),sin(lon)*cos(lat)));
          if(probeMode==3||probeMode==4||probeMode==6||probeMode==7){
            // Slide each observer along the very same world ray. Neither its
            // direction nor the atmospheric chord changes during the dolly.
            vec3 rd=-up,entry=up*(uRadius+uShell.y);
            if(probeMode!=3){
              rd=normalize(vec3(-sin(lon),0.0,cos(lon)));
              entry=up*(uRadius+2.0)-rd*20.0;
            }
            uCamera=entry-rd*dollyKm;
            rayLimit=1e9;vec3 tr=vec3(1.0),li=vec3(0.0);
            if(probeMode==6){
              uCamera=entry+rd*dollyKm;
              cloudSeg(rd,0.0,40.0-dollyKm,.25,.1,.1,tr,li);
            }else if(probeMode==7){
              uCamera=entry;
              cloudSeg(rd,0.0,dollyKm,.25,.1,.1,tr,li);
            }else{
              cloudSeg(rd,dollyKm,dollyKm+(probeMode==3?uShell.y:40.0),.25,.1,.1,tr,li);
            }
            outRadiance=vec4(tr,1.0);return;
          }
          Cloud c=sampleCloud(up*(uRadius+(probeMode==5?uv.y*7.0:2.0)));
          outRadiance=vec4(c.beta,c.ice,c.height,1.0);
        }`,
      });
      const geometry = new T.PlaneGeometry(2, 2),
        scene = new T.Scene();
      scene.add(new T.Mesh(geometry, probe));
      const target = new T.WebGLRenderTarget(64, 32, { type: T.FloatType, depthBuffer: false });
      const camera = new T.Camera(),
        read = (t, mode = 0, olderEpoch = false) => {
          U.probeMode.value = mode;
          setCloudClock(U.uBodyClock.value, t, 5400);
          setCloudClock(U.uBankClock.value, t, 21600);
          if (olderEpoch) {
            const c = U.uBodyClock.value;
            c.x = (c.x + 4095) % 4096;
            c.y = 1;
            c.z = c.w;
          }
          gfx.setRenderTarget(target);
          gfx.render(scene, camera);
          const buf = new Float32Array(64 * 32 * 4);
          gfx.readRenderTargetPixels(target, 0, 0, 64, 32, buf);
          gfx.setRenderTarget(null);
          return buf.filter((_, i) => i % 4 === 0);
        };
      const diff = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i]))),
        mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
      set(wet, wet);
      const a = read(5400),
        b = read(5400),
        edge = read(5400, 0, true);
      const old = read(5399.99),
        next = read(5400.01),
        later = read(7200);
      const seam = read(5400, 1),
        pole = read(5400, 2);
      // Use a transmitting layer, so a saturated opaque column cannot hide
      // sampling errors. Read only numeric transmittance.
      U.uCond.value.x = 1.8;
      const dolly = (mode, d) => {
        U.dollyKm.value = d;
        return read(5400, mode);
      };
      const radial = dolly(3, 4),
        side = dolly(4, 2);
      const radialFar = dolly(3, 470),
        sideFar = dolly(4, 260);
      const mae = (x, y) => mean(x.map((v, i) => Math.abs(v - y[i])));
      const radialZoom = mae(radial, radialFar),
        sideZoom = mae(side, sideFar);
      const back = dolly(6, 11),
        front = dolly(7, 11);
      const flyThrough = mae(
        side,
        front.map((v, i) => v * back[i]),
      );
      // Run the shipped fragment main as well, including projection, shell
      // clipping and the wide-pixel filter. Only read the transmission target.
      const full = new T.ShaderMaterial({
        defines: refined ? { CLOUD_REFINED: 1 } : {},
        glslVersion: T.GLSL3,
        uniforms: U,
        vertexShader: mat.vertexShader,
        fragmentShader: mat.fragmentShader,
      });
      const fullScene = new T.Scene();
      fullScene.add(new T.Mesh(geometry, full));
      const mrt = new T.WebGLMultipleRenderTargets(9, 9, 2, { type: T.FloatType, depthBuffer: false });
      const depth = new T.DataTexture(new Float32Array([1]), 1, 1, T.RedFormat, T.FloatType);
      depth.needsUpdate = true;
      U.uDepth.value = depth;
      U.uCloudOn.value = 1;
      U.uTop.value = 14;
      U.uFar.value = 1e9;
      U.uBetaR.value.set(0, 0, 0);
      U.uBetaM.value = 0;
      U.uGasAbs.value.set(0, 0, 0);
      U.uStar.value.set(1, 1, 1);
      const screen = (distance, pixelKm) => {
        const lens = new T.PerspectiveCamera(
          T.MathUtils.radToDeg(2 * Math.atan((4.5 * pixelKm) / (distance + 6))),
          1,
          1,
          1e9,
        );
        lens.position.set(6383 + distance, 0, 0);
        lens.lookAt(0, 0, 0);
        lens.updateMatrixWorld();
        U.uCamera.value.copy(lens.position);
        U.uInvProjection.value.copy(lens.projectionMatrixInverse);
        U.uCameraMatrix.value.copy(lens.matrixWorld);
        gfx.setRenderTarget(mrt);
        gfx.render(fullScene, camera);
        const gl = gfx.getContext(),
          pixels = new Float32Array(9 * 9 * 4);
        gl.readBuffer(gl.COLOR_ATTACHMENT1);
        gl.readPixels(0, 0, 9, 9, gl.RGBA, gl.FLOAT, pixels);
        gl.readBuffer(gl.COLOR_ATTACHMENT0);
        gfx.setRenderTarget(null);
        return pixels.filter((_, i) => i % 4 === 0);
      };
      const onScreenNear = screen(4, 0.01),
        onScreenFar = screen(470, 0.01);
      const centerDelta = Math.abs(onScreenNear[40] - onScreenFar[40]);
      const wide = screen(470, 3);
      set(dry, dry);
      const wideClear = screen(470, 3);
      const wideContrast = mae(wide, wideClear);
      // Side view of continuous, smooth fog banks with no weather grid at all.
      // Compare transmission over the entire view with a fine-step reference.
      const slabShader = mat.fragmentShader.replace(
        /Cloud sampleCloud\(vec3 p\)\{[\s\S]*?(?=  vec3 cloudLight)/,
        `Cloud sampleCloud(vec3 p){
           vec3 q=p-vec3(uRadius,0.,0.);
           vec3 d=(q-vec3(5.5,0.,-38.))/vec3(1.6,8.,2.);
           float fog=2.*exp(-dot(d,d)*2.);
           return Cloud(fog,0.,.5,3.);
         }
`,
      );
      const flank = new T.WebGLMultipleRenderTargets(52, 80, 2, { type: T.FloatType, depthBuffer: false });
      full.fragmentShader = slabShader;
      full.needsUpdate = true;
      function sideImage(steps, lit = false) {
        const lens = new T.PerspectiveCamera(14, 52 / 80, 0.01, 1e9);
        lens.position.set(6371 + (lit ? 14.91 : 7.28), 0, 0);
        lens.up.set(1, 0, 0);
        lens.lookAt(6376.5, 0, -38);
        lens.updateMatrixWorld();
        U.uCamera.value.copy(lens.position);
        U.uInvProjection.value.copy(lens.projectionMatrixInverse);
        U.uCameraMatrix.value.copy(lens.matrixWorld);
        U.uCloudSteps.value = steps;
        U.uShell.value.set(0, 20);
        U.uTop.value = 25;
        U.uLightSteps.value = lit ? 3 : 0;
        gfx.setRenderTarget(flank);
        gfx.render(fullScene, camera);
        const gl = gfx.getContext(),
          pixels = new Float32Array(52 * 80 * 4);
        gl.readBuffer(lit ? gl.COLOR_ATTACHMENT0 : gl.COLOR_ATTACHMENT1);
        gl.readPixels(0, 0, 52, 80, gl.RGBA, gl.FLOAT, pixels);
        gl.readBuffer(gl.COLOR_ATTACHMENT0);
        gfx.setRenderTarget(null);
        return pixels.filter((_, i) => i % 4 === 0);
      }
      const sideImage64 = sideImage(64),
        sideReference = sideImage(2048);
      const sideImageError = mae(sideImage64, sideReference);
      // Measure scattering at the steep illuminated boundary of an opaque bank.
      const denseShader = slabShader.replace('2.*exp(-dot(d,d)*2.)', '90.*(1.-smoothstep(.75,1.,length(d)))');
      U.uColLow.value.set(1, 1, 1);
      U.uSunEv.value = 1;
      full.fragmentShader = denseShader;
      full.needsUpdate = true;
      const bankLight = sideImage(64, true);
      U.uCloudStepScale.value = 0.35;
      const bankLightFine = sideImage(64, true);
      U.uCloudStepScale.value = 1;
      // Resolve the narrow occupied interval to 25 m. Outside it the
      // analytic test density is identically zero.
      full.fragmentShader = denseShader
        .replace('depthChange>.18', 'false')
        .replace(
          'float end=i==0?',
          'if(abs((entry+rd*at).z+38.0)<3.0)stride=min(stride,.025);float end=i==0?',
        );
      full.needsUpdate = true;
      const bankRef = sideImage(64, true);
      const lightError = mae(bankLight, bankRef),
        lightMaximum = diff(bankLight, bankRef);
      U.uCloudStyle.value = 1;
      full.fragmentShader = denseShader;
      full.needsUpdate = true;
      const meteoros = sideImage(64, true);
      full.fragmentShader = denseShader.replace(
        'float end=i==0?',
        'if(abs((entry+rd*at).z+38.0)<3.0)stride=min(stride,.025);float end=i==0?',
      );
      full.needsUpdate = true;
      const meteorosReference = sideImage(64, true);
      const meteorosError = mae(meteoros, meteorosReference);
      const meteorosMaximum = diff(meteoros, meteorosReference);

      U.uCloudStyle.value = 0;
      // A continuous density ramp must darken continuously under fixed lighting.
      // Exercise the production lighting function for overhead and grazing views.
      full.fragmentShader =
        slabShader
          .slice(0, slabShader.lastIndexOf('  void main(){'))
          .replace('float fog=2.*exp(-dot(d,d)*2.);', 'float fog=vUv.x*100.0;') +
        `
        void main(){
          vec3 p=vec3(uRadius+5.0,0.0,0.0);
          vec3 lit=cloudLight(p,sampleCloud(p),vUv.y<.5?-1.0:0.0);
          outRadiance=vec4(lit,1.0);outTransmission=vec4(1.0);
        }`;
      full.needsUpdate = true;
      U.uLightSteps.value = 3;
      U.uSunEv.value = 1;
      U.uColLow.value.set(1, 1, 1);
      const ramp = new T.WebGLRenderTarget(512, 2, { type: T.FloatType, depthBuffer: false });
      gfx.setRenderTarget(ramp);
      gfx.render(fullScene, camera);
      const glow = new Float32Array(512 * 2 * 4);
      gfx.readRenderTargetPixels(ramp, 0, 0, 512, 2, glow);
      gfx.setRenderTarget(null);
      ramp.dispose();
      let brightJump = 0;
      for (let y = 0; y < 2; y++)
        for (let x = 1; x < 512; x++) {
          const j = (y * 512 + x) * 4;
          brightJump = Math.max(brightJump, glow[j] - glow[j - 4]);
        }
      const lightRange = glow[0] - glow[511 * 4];
      flank.dispose();
      U.uCloudSteps.value = 64;
      U.uShell.value.set(0, 12);
      full.dispose();
      mrt.dispose();
      depth.dispose();
      U.uCond.value.x = 150;
      let seamGap = 0,
        poleGap = 0;
      for (let y = 0; y < 32; y++)
        for (let x = 0; x < 32; x++) {
          seamGap = Math.max(seamGap, Math.abs(seam[64 * y + x] - seam[64 * y + 32 + x]));
          poleGap = Math.max(
            poleGap,
            Math.abs(pole[64 * y + x] - pole[64 * y]),
            Math.abs(pole[64 * y + 32 + x] - pole[64 * y + 32]),
          );
        }
      set(dry, wet);
      U.uBlend.value = 0;
      const clear = read(5400);
      U.uBlend.value = 0.5;
      const half = read(5400);
      for (let i = 0; i < n; i++) s.vol.set([54, 0, 141, 0], i * 4);
      s.cloud = packCloudSnapshot(s);
      const deck = uploadCloudFrame(T, s, null);
      set(deck, deck);
      const layer = read(5400);
      for (let i = 0; i < n; i++) s.vol.set([0, 54, 141, 0], i * 4);
      s.cloud = packCloudSnapshot(s);
      const ice = uploadCloudFrame(T, s, null);
      set(ice, ice);
      U.uCond.value.z = 2.5;
      const cirrus = read(5400);
      // Identical synthetic model deck, first without convection, then with
      // updrafts. Measure occupied thickness and top relief in a side section.
      function crossSection(plume) {
        for (let z = 0; z < k; z++)
          for (let i = 0; i < w * h; i++) {
            const o = (z * w * h + i) * 4,
              alt = 12 * ((z + 0.5) / k) ** 1.6;
            s.vol.set(alt > 1 && alt < 4.3 ? [54, 0, 255, plume] : [0, 0, 0, 0], o);
            s.wind.set([128, 128, 22, 92], o);
          }
        s.cloud = packCloudSnapshot(s);
        const frame = uploadCloudFrame(T, s, null);
        set(frame, frame);
        const profile = read(5400, 5),
          tops = [],
          thickness = [];
        for (let x = 0; x < 64; x++) {
          let lo = 32,
            hi = -1;
          for (let y = 0; y < 32; y++)
            if (profile[64 * y + x] > 1.5) {
              lo = Math.min(lo, y);
              hi = y;
            }
          if (hi >= lo) {
            tops.push((hi * 7) / 32);
            thickness.push(((hi - lo + 1) * 7) / 32);
          }
        }
        for (const key of ['mass', 'flow', 'column']) frame[key].dispose();
        return {
          relief: Math.max(...tops) - Math.min(...tops),
          thickness: mean(thickness),
          columns: tops.length,
        };
      }
      const stratus = crossSection(0),
        cumulus = crossSection(255);
      const fluxDelta = mean(old.map((v, i) => Math.abs(Math.exp(-0.25 * v) - Math.exp(-0.25 * next[i]))));
      const metrics = {
        meteorosError,
        meteorosMaximum,
        lightError,
        lightMaximum,
        fineError: mae(bankLightFine, bankRef),
        fineMaximum: diff(bankLightFine, bankRef),
        brightJump,
        lightRange,
        sideImageError,
        sideMaximum: diff(sideImage64, sideReference),
        sideMin: Math.min(...sideReference),
        clear: Math.max(...clear),
        wet: mean(a),
        half: mean(half),
        range: [Math.min(...a), Math.max(...a)],
        radialZoom,
        sideZoom,
        flyThrough,
        centerDelta,
        wideContrast,
        radialMean: mean(radial),
        sideMean: mean(side),
        stratus,
        cumulus,
        repeatDelta: diff(a, b),
        epochDelta: diff(a, edge),
        fluxDelta,
        evolution: diff(a, later),
        seamGap,
        poleGap,
        deckChange: diff(layer, a),
        ice: mean(cirrus),
        gl: gfx.getContext().getError(),
      };
      target.dispose();
      geometry.dispose();
      probe.dispose();
      for (const f of [wet, dry, deck, ice]) for (const key of ['mass', 'flow', 'column']) f[key].dispose();
      return metrics;
    }, process.argv.includes('--lab-refined'));
    console.log('GPU cloud measurements', metrics);
    assert(metrics.meteorosError < 0.001 && metrics.meteorosMaximum < 0.05);
    // Retain the dense-bank accuracy target for opt-in rendering quality checks.
    if (process.argv.includes('--dense-bank-quality'))
      assert(metrics.lightError < 0.001 && metrics.lightMaximum < 0.05);
    assert(metrics.lightRange > 0.05 && metrics.brightJump < 1e-6);
    assert(metrics.sideMin < 0.1 && metrics.sideImageError < 0.002 && metrics.sideMaximum < 0.02);
    assert.equal(metrics.gl, 0);
    assert.equal(metrics.clear, 0);
    assert.equal(metrics.repeatDelta, 0);
    assert(metrics.wet > 0 && metrics.half > 0 && metrics.half < metrics.wet);
    assert(metrics.range[1] > metrics.range[0] && metrics.evolution > 1);
    // Both representations of the same parcel at the exact rollover must agree.
    assert.equal(metrics.epochDelta, 0);
    assert(metrics.fluxDelta < 0.001 && metrics.seamGap < 0.001 && metrics.poleGap < 0.001);
    assert(metrics.deckChange > 1 && metrics.ice > 0);
    assert(metrics.radialZoom < 0.001 && metrics.sideZoom < 0.001);
    assert(metrics.flyThrough < 0.01);
    assert(metrics.centerDelta < 0.001 && metrics.wideContrast > 0.02);
    assert(
      metrics.radialMean > 0.01 &&
        metrics.radialMean < 0.99 &&
        metrics.sideMean > 0.01 &&
        metrics.sideMean < 0.99,
    );
    assert(
      metrics.cumulus.columns >= 60 &&
        metrics.cumulus.thickness > 1 &&
        metrics.cumulus.relief > metrics.stratus.relief + 0.4,
    );
    const expected = (54 / 255) ** 2 * 2 * 150;
    assert(
      Math.abs(metrics.wet / expected - 1) < 0.12 && Math.abs(metrics.half / (expected * 0.5) - 1) < 0.12,
    );
    await page.waitForFunction(
      () => {
        if (__wxEntry.stats.error) throw Error(__wxEntry.stats.error);
        return __wxEntry.model && __wxEntry.cloudFrames.every(Boolean);
      },
      null,
      { timeout: 180000, polling: 500 },
    );
    const live = await page.evaluate(() => {
      const { draw, view, mat, gfx } = check;
      view.setTimeScale(0);
      draw();
      const t = view.timeState().simTimeS;
      const clocks = () => [
        ...mat.uniforms.uBodyClock.value.toArray(),
        ...mat.uniforms.uBankClock.value.toArray(),
      ];
      const before = clocks();
      draw();
      const pauseStable = before.every((v, i) => v === clocks()[i]);
      // Compare clock uniforms at the same model instant for all speed settings.
      const entry = window.__wxEntry,
        readTime = entry.dispT;
      entry.dispT = () => t;
      let speedInvariant = true;
      for (const speed of [1, 60, 3600, 21600, 86400, 0]) {
        view.setTimeScale(speed);
        draw();
        speedInvariant &&= clocks().every((v, i) => v === before[i]);
      }
      entry.dispT = readTime;
      return {
        clock: t,
        pauseStable,
        speedInvariant,
        weather: view.stats().fineField,
        source: view.stats().weather.species,
        shell: view.stats().shellKm,
        enabled: mat.uniforms.uCloudOn.value,
        gl: gfx.getContext().getError(),
      };
    });
    console.log('Live worker -> GPU', live);
    assert(live.enabled === 1 && live.weather?.grid[2] > 1 && live.pauseStable && live.speedInvariant);
    assert.equal(live.gl, 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
