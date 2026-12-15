const cloudLab = (() => {
  const panel = document.createElement('section');
  panel.id = 'cloudLab';
  panel.hidden = true;
  panel.style.cssText =
    'position:absolute;z-index:99;top:10px;right:10px;max-width:calc(100% - 20px);background:#11202cef;color:white;padding:10px;border-radius:5px;font:13px system-ui;line-height:1.6';
  panel.innerHTML = `<style>#cloudLab label{display:inline-flex;align-items:center;gap:4px;margin:2px}#cloudLab select{display:inline;width:auto;padding:2px;height:25px}#cloudLab input{margin:0}#cloudLab{max-width:min(420px,90%)!important}</style><strong>Wolkenlabor</strong>
      <label>Feld <select id="labField"><option value="weather">Planetenwetter</option><option value="bank">Glatte Testwolke</option></select></label>
      <label>Renderer <select id="labStyle"><option value="1">Meteoros-Port</option><option value="0">Bisherig</option><option value="2">Nur neue Form</option><option value="3">Nur neues Licht</option><option value="4">Wetterdichte</option></select></label><label>Bild <select id="labImage"><option>Beleuchtet</option><option>Wolkendeckkraft</option></select></label><br>
      <label>Blick <select id="labLook"><option value="side">Seitlich</option><option value="top">Von oben</option><option value="below">Von unten</option></select></label>
      <button type="button" id="labReset">Blick zurücksetzen</button> <label>Drehung <input id="labAngle" type="range" min="-180" max="180" value="0" style="width:85px"></label>
      <label>Schrittweite <select id="labStep"><option value="1">Standard</option><option value=".35">Fein</option></select></label><label><input type="checkbox" id="labFront"> Wolkenkanten verfeinern</label><button type="button" id="labApply">Für PlanetSim übernehmen</button><div>Ziehen zum Umsehen · Mausrad zum Anfliegen · WASD zum Fliegen · Q/E abwärts/aufwärts · Umschalt für Schnellflug</div><div id="labStatus" role="status"></div>`;
  stage.append(panel);
  const field = panel.querySelector('#labField'),
    image = panel.querySelector('#labImage'),
    look = panel.querySelector('#labLook'),
    angle = panel.querySelector('#labAngle'),
    step = panel.querySelector('#labStep'),
    status = panel.querySelector('#labStatus');
  const style = panel.querySelector('#labStyle');
  const scene = new T.Scene(),
    lens = new T.PerspectiveCamera(35, 1, 1, 1e9);
  const uniforms = {
    labOpacity: { value: 0 },
    labFixture: { value: 0 },
    uCloudStepScale: { value: 1 },
    uCloudStyle: { value: 1 },
    labCenter: { value: new T.Vector3() },
    labEast: { value: new T.Vector3() },
    labUp: { value: new T.Vector3() },
  };
  let active = false,
    view = null,
    profile = null,
    dirty = false,
    next = 0,
    scale = 1,
    borrowed = null,
    light = null,
    atLat,
    atLon,
    siteReady = false,
    failed = false;
  const navigation = document.createElement('div');
  navigation.tabIndex = 0;
  navigation.id = 'labFlight';
  navigation.hidden = true;
  navigation.setAttribute('aria-label', 'Freiflug im Wolkenlabor');
  navigation.style.cssText =
    'position:absolute;inset:0;z-index:98;cursor:grab;touch-action:none;outline-offset:-2px';
  stage.insertBefore(navigation, panel);
  const flightPosition = new T.Vector3(),
    pressed = new Set();
  let hasPose = false,
    free = false,
    drag = null,
    lastMotion = 0;
  function resetPose() {
    free = false;
    hasPose = false;
    pressed.clear();
    invalidate();
  }
  for (const control of [look, angle, field]) control.addEventListener('input', resetPose);
  panel.querySelector('#labReset').onclick = () => {
    resetPose();
    navigation.focus();
  };
  function endDrag() {
    if (drag && navigation.hasPointerCapture(drag.id)) navigation.releasePointerCapture(drag.id);
    drag = null;
    navigation.style.cursor = 'grab';
  }
  function stopMotion() {
    pressed.clear();
    endDrag();
    lastMotion = 0;
  }
  navigation.onpointerdown = (e) => {
    if (!hasPose || e.button !== 0 || drag) return;
    navigation.focus();
    navigation.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    navigation.style.cursor = 'grabbing';
  };
  navigation.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (!dx && !dy) return;
    const vertical = flightPosition.clone().normalize();
    lens.rotateOnWorldAxis(vertical, -dx * 0.004);
    const direction = lens.getWorldDirection(new T.Vector3());
    const pitch = Math.asin(C.clamp(direction.dot(vertical), -1, 1));
    lens.rotateX(C.clamp(pitch - dy * 0.004, -Math.PI * 0.499, Math.PI * 0.499) - pitch);
    free = true;
    invalidate();
  };
  navigation.onlostpointercapture = () => {
    drag = null;
    navigation.style.cursor = 'grab';
  };
  navigation.onpointerup = navigation.onpointercancel = endDrag;
  function travel(direction, meters) {
    flightPosition.addScaledVector(direction, meters);
    flightPosition.clampLength(profile.radiusM + 5, profile.radiusM * 31);
    free = true;
    invalidate();
  }
  function speed() {
    return C.clamp((flightPosition.length() - profile.radiusM) * 0.65, 450, 26000);
  }
  navigation.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (!hasPose) return;
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1);
      travel(lens.getWorldDirection(new T.Vector3()), -C.clamp(delta, -480, 480) * speed() * 0.0016);
    },
    { passive: false },
  );
  const flightKeys = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'];
  navigation.onkeydown = (e) => {
    if (!hasPose || !flightKeys.includes(e.code) || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    pressed.add(e.code);
  };
  navigation.onkeyup = (e) => pressed.delete(e.code);
  navigation.onblur = stopMotion;
  window.addEventListener('blur', stopMotion);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopMotion();
  });
  function advanceFlight(now) {
    const seconds = lastMotion ? Math.min(0.1, (now - lastMotion) / 1000) : 0;
    lastMotion = now;
    if (!hasPose || !pressed.size || !seconds) return;
    const axis = (a, b) => Number(pressed.has(a)) - Number(pressed.has(b));
    const forward = lens.getWorldDirection(new T.Vector3()),
      vertical = flightPosition.clone().normalize();
    const right = new T.Vector3(1, 0, 0).applyQuaternion(lens.quaternion);
    const move = forward
      .multiplyScalar(axis('KeyW', 'KeyS'))
      .addScaledVector(right, axis('KeyD', 'KeyA'))
      .addScaledVector(vertical, axis('KeyE', 'KeyQ'));
    if (move.lengthSq() > 0)
      travel(
        move.normalize(),
        speed() * seconds * (pressed.has('ShiftLeft') || pressed.has('ShiftRight') ? 4 : 1),
      );
  }
  function invalidate() {
    dirty = true;
  }
  panel.addEventListener('input', invalidate);
  panel.querySelector('#labApply').onclick = () => {
    planetAtmo.setCloudStyle(Number(style.value) === 4 ? 1 : Number(style.value));
    planetAtmo.setCloudStepScale(Number(step.value));
    planetAtmo.setRefinedEdges(panel.querySelector('#labFront').checked);
    status.textContent =
      'Für PlanetSim übernommen · Schrittweite ' +
      step.selectedOptions[0].textContent +
      ' · Kantenverfeinerung ' +
      (planetAtmo.refinedEdges ? 'ein' : 'aus');
  };
  new ResizeObserver(invalidate).observe(stage);
  function setActive(on) {
    if (active === on) return;
    active = on;
    panel.hidden = !on;
    navigation.hidden = !on;
    stopMotion();
    resetPose();
    if (!on) {
      if (borrowed) planetAtmo.setTimeScale(scale);
      view?.dispose();
      view = null;
      borrowed = null;
      resize();
      return;
    }
    profile =
      !isGas() && planet.profile.liquid === 'water' ? planet.profile : C.generateProfile(240923, 'temperate');
    borrowed = planetAtmo.weatherFor(profile);
    scale = planetAtmo.timeScale;
    if (borrowed) planetAtmo.setTimeScale(0);
    atLat = profile === planet.profile ? lat : 0;
    atLon = profile === planet.profile ? lon : 0;
    light = new T.Vector3(Math.cos(sunAngle), 0.32, Math.sin(sunAngle)).normalize();
    siteReady = false;
    failed = false;
    next = 0;
    dirty = true;
    status.textContent = 'Wetterfeld wird geladen …';
  }
  function draw() {
    if (!view) {
      view = PlanetAtmoSim.createView(T, renderer, {
        uniforms,
        borrowed,
        refine: () => panel.querySelector('#labFront').checked,
      });
      view.setTimeScale(0);
    }
    const bank = field.value === 'bank',
      entry = view.weatherFor(profile);
    if (!bank && !siteReady && entry?.data && entry?.model) {
      // Select a cloudy column close to the original camera, once per session.
      let best = -Infinity;
      const baseLat = atLat,
        baseLon = atLon;
      for (let j = -8; j <= 8; j++)
        for (let i = -8; i <= 8; i++) {
          const la = C.clamp(baseLat + j * 0.035, -1.53, 1.53),
            lo = baseLon + i * 0.035;
          const w = view.sampleWeather(la, lo);
          if (w?.state !== 'ready') continue;
          const score = -Math.abs(Math.log1p(w.opticalDepth) - Math.log(6)) - 0.025 * Math.hypot(i, j);
          if (score > best) {
            best = score;
            atLat = la;
            atLon = lo;
          }
        }
      siteReady = Number.isFinite(best);
    }
    const up = new T.Vector3(...C.geographic(atLat, atLon)),
      east = new T.Vector3(...C.tangent(up.toArray()).east),
      north = new T.Vector3().crossVectors(east, up).normalize();
    const weather = view.sampleWeather(atLat, atLon);
    const h = bank
      ? 5500
      : weather?.cloudTopM > weather?.cloudBaseM
        ? (weather.cloudBaseM + weather.cloudTopM) * 0.5
        : 5000;
    const target = up.clone().multiplyScalar(profile.radiusM + h);
    const theta = (Number(angle.value) * Math.PI) / 180,
      tangent = north.multiplyScalar(Math.cos(theta)).addScaledVector(east, Math.sin(theta));
    const side = look.value === 'side',
      below = look.value === 'below';
    const pos = target
      .clone()
      .addScaledVector(tangent, side ? 30000 : below ? 8800 : 4500)
      .addScaledVector(up, side ? 1700 : below ? -Math.max(0, h - 150) : 38000);
    const dir = target.clone().sub(pos).normalize();
    if (!free) {
      flightPosition.copy(pos);
      lens.position.set(0, 0, 0);
      lens.up.copy(up);
      lens.lookAt(dir);
      hasPose = true;
    }
    lens.updateMatrixWorld();
    const w = Math.max(1, stage.clientWidth),
      height = Math.max(1, stage.clientHeight),
      ratio = Math.min(1, 360 / w, 250 / height);
    renderer.setPixelRatio(1);
    renderer.setSize(Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(height * ratio)), false);
    lens.aspect = w / height;
    lens.updateProjectionMatrix();
    uniforms.labCenter.value.copy(target).multiplyScalar(0.001);
    uniforms.labUp.value.copy(up);
    uniforms.labEast.value.copy(east);
    uniforms.uCloudStyle.value = Number(style.value);
    uniforms.labFixture.value = +bank;
    uniforms.labOpacity.value = image.selectedIndex;
    uniforms.uCloudStepScale.value = Number(step.value);
    view.render(scene, lens, profile, flightPosition.toArray(), light, 'balanced', true);
    const stats = view.stats();
    if (stats.weather?.error && !stats.fineField && !bank) throw Error(stats.weather.error);
    const clock = view.timeState();
    status.textContent =
      (bank
        ? 'Testkörper'
        : profile === planet.profile
          ? 'Aktuelles Planetenprofil'
          : 'Erdähnliches Testprofil') +
      ' · ' +
      (stats.fineField || bank ? 'Sonne und Wetter fixiert' : 'Wetterfeld wird geladen …') +
      ' · ' +
      Math.round((flightPosition.length() - profile.radiusM) / 100) / 10 +
      ' km';
    panel.dataset.frame = String(1 + Number(panel.dataset.frame || 0));
    panel.dataset.ready = String(bank || (!!stats.fineField && siteReady));
    panel.dataset.time = String(clock.simTimeS ?? 0);
  }
  function tick(now) {
    advanceFlight(now);
    if (failed || now < next || (!dirty && (siteReady || (field.value === 'bank' && hasPose)))) return;
    next = now + (!dirty ? 600 : 32);
    dirty = false;
    try {
      draw();
    } catch (error) {
      failed = true;
      status.textContent = 'Wolkenlabor: ' + error.message;
      console.error(error);
    }
  }
  return {
    get active() {
      return active;
    },
    cameraPose: () => ({ position: flightPosition.toArray(), rotation: lens.quaternion.toArray(), free }),
    setActive,
    tick,
  };
})();
window.CloudLab = cloudLab;
