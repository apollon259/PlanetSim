/* GasPlanetSim 3 · PlanetSim inspector for gas planets (outer Forge3D page).
 * Same pattern as the weather inspector: a capture listener on the PlanetSim asset list remembers the selected system; while the
 * viewer reports a gas planet, the systems that exist for gas planets get their own panels (live values from the viewer's
 * gas:state, editable profile fields sent as gas:set), rocky-only systems say so. Lighting stays with the existing inspector. */
(function () {
  'use strict';
  const GI = (window.ForgeGasInspector = { state: null, sel: null, error: null, editing: false });
  const $ = (id) => document.getElementById(id),
    esc = (s) =>
      String(s == null ? '' : s).replace(
        /[&<>"]/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
      );
  const num = (x, d = 1) =>
    Number.isFinite(+x) ? (+x).toLocaleString('de-DE', { maximumFractionDigits: d }) : '–';
  const post = (type, value) => {
    const f = $('planetSimViewer');
    if (f && f.contentWindow) f.contentWindow.postMessage({ source: 'Forge3D', type, value }, '*');
  };
  const sysOf = (row) => {
    const t = row.textContent || '';
    return /Beleuchtung/.test(t)
      ? 'light'
      : /Atmosph/.test(t)
        ? 'atmo'
        : /Wetter/.test(t)
          ? 'weather'
          : /Wissenschaft/.test(t)
            ? 'model'
            : 'rocky';
  };
  const css = `#gasInsp .gi-row{display:grid;grid-template-columns:118px 1fr;gap:6px;align-items:center;margin:3px 0}#gasInsp input,#gasInsp select{width:100%;box-sizing:border-box}
    #gasInsp table{width:100%;border-collapse:collapse;font-size:11px}#gasInsp td,#gasInsp th{padding:2px 4px;border-bottom:1px solid #2a3442;text-align:right}#gasInsp td:first-child,#gasInsp th:first-child{text-align:left}
    #gasInsp .gi-note{margin-top:6px;color:#8fa6bc;font-size:11px}#gasInsp .gi-err{color:#e4875a;margin:4px 0}#gasInsp .gi-v{color:#d8e2ec}#gasInsp button{margin-top:6px}
    #gasInsp .gi-grp{margin:6px 0 2px;color:#8fa6bc;font-size:11px}#gasInsp .gi-lays{display:flex;flex-wrap:wrap;gap:3px}#gasInsp .gi-lays button{margin:0;padding:2px 6px;font-size:11px}#gasInsp .gi-lays button.on{background:#2f6fb0;color:#fff;border-color:#4d8fd0}
    #gasInsp .gi-leg{height:10px;border-radius:2px;margin:4px 0 2px}#gasInsp .gi-ticks{display:flex;justify-content:space-between;font-size:11px;color:#c9d6e2}#gasInsp .gi-sw{display:inline-flex;align-items:center;gap:4px;margin:2px 8px 2px 0;font-size:11px}#gasInsp .gi-sw i{width:10px;height:10px;border-radius:2px;display:inline-block}
    #gasInsp .gi-line{display:flex;align-items:center;justify-content:flex-start;gap:6px;margin:4px 0}#gasInsp .gi-line input[type=range]{flex:1}#gasInsp input[type=checkbox]{width:auto;flex:none;margin:0}#gasInsp .gi-line button{margin:0}`;
  {
    const st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);
  }
  function field(key) {
    const s = GI.state;
    if (!s) return '';
    const f = (s.fields || []).find((x) => x.key === key);
    if (!f) return '';
    const v = s.profile[key];
    if (f.options)
      return (
        '<div class="gi-row"><label>' +
        esc(f.label) +
        '</label><select data-gikey="' +
        key +
        '">' +
        Object.entries(f.options)
          .map(
            ([k, t]) =>
              '<option value="' + k + '"' + (v === k ? ' selected' : '') + '>' + esc(t) + '</option>',
          )
          .join('') +
        '</select></div>'
      );
    const fa = f.factor || 1;
    return (
      '<div class="gi-row"><label title="' +
      esc(f.min / fa + ' … ' + f.max / fa + ' ' + f.unit) +
      '">' +
      esc(f.label) +
      ' · ' +
      esc(f.unit) +
      '</label><input type="number" step="any" data-gikey="' +
      key +
      '" min="' +
      f.min / fa +
      '" max="' +
      f.max / fa +
      '" value="' +
      +(v / fa).toPrecision(6) +
      '"></div>'
    );
  }
  const kv = (k, v) =>
    '<div class="gi-row"><label>' + esc(k) + '</label><span class="gi-v">' + v + '</span></div>';
  const sec = (t, body, note) =>
    '<div class="section"><h3>' +
    esc(t) +
    '</h3><div class="section-body">' +
    body +
    (note ? '<div class="gi-note">' + note + '</div>' : '') +
    '</div></div>';
  const days = (s) =>
    s >= 86400 ? num(s / 86400, 2) + ' d' : s >= 3600 ? num(s / 3600, 1) + ' h' : num(s, 0) + ' s';
  // debug layers (same idea as the weather inspector of rocky planets): the field comes from the 3-D simulation of the viewer
  const CMAP = [
    'linear-gradient(90deg,#450055,#21918c,#fde725)',
    'linear-gradient(90deg,#1f38b8,#f0f0f0,#c71f14)',
    'linear-gradient(90deg,#f5edd6,#4dad70,#1a3dbd)',
    'linear-gradient(90deg,#1447d9,#f7f7f7,#db1a14)',
  ];
  const NOTE = {
    wind: 'Jets (Rhines-Profil, klingen über der Tropopause ab) plus Wirbelströmung. Pfeile: Richtung, Länge ∝ Geschwindigkeit.',
    u: 'Ost-West-Komponente: prograde Jets rot, retrograde blau.',
    w: 'Hebung in Zonen (antizyklonale Scherung), Absinken in Bändern, Wirbelkerne und Gewitter-Aufwinde.',
    vort: 'Relative Vorticity ζ aus dem Windfeld; Vorzeichen so gedreht, dass zyklonal auf beiden Halbkugeln positiv ist.',
    cov: 'Säulenmaximum des Kondensats je Art.',
    ctop: 'Höchstes Niveau, in dem ein Kondensat 2 % seiner Tiefen-Häufigkeit übersteigt; durchsichtig = wolkenfrei.',
    storms: 'Kerne der simulierten Wirbel und aktive Gewitter auf dem Modellgitter (2,8° × 2,8°).',
  };
  const noteOf = (id) =>
    NOTE[id] ||
    (/^c\d$/.test(id)
      ? 'Kondensat als Molenbruch auf der gewählten Höhe; logarithmische Skala.'
      : /^rh\d$/.test(id)
        ? 'Dampf relativ zur Sättigungskurve; 100 % = Kondensation.'
        : '');
  const sig = (v) => {
    const a = Math.abs(v);
    return !Number.isFinite(v)
      ? '–'
      : a >= 100
        ? num(v, 0)
        : a >= 1
          ? num(v, 1)
          : a >= 0.01
            ? num(v, 3)
            : v === 0
              ? '0'
              : (+v.toPrecision(2)).toLocaleString('de-DE');
  };
  function dbgLive(g) {
    const info = g.info,
      L = (g.layers || []).find((l) => l.id === g.layer);
    if (!g.layer) return '<div class="gi-note">Kein Layer aktiv.</div>';
    let lev = '';
    if (L && L.level)
      lev =
        '<div class="gi-note" id="giLevV">' +
        (info && info.level
          ? 'Stufe ' +
            info.level.k +
            '/23 · ' +
            num(info.level.zKm, 1) +
            ' km · ' +
            sig(info.level.pBar) +
            ' bar · ' +
            info.level.T +
            ' K'
          : 'Stufe ' + Math.round(g.level * 23) + '/23') +
        '</div>';
    if (!info) return lev + '<div class="gi-note">Feld wird aus der Simulation geholt …</div>';
    if (info.missing)
      return lev + '<div class="gi-note">Dieses Feld gibt es auf diesem Planeten nicht.</div>';
    if (info.empty)
      return (
        lev +
        '<div class="gi-note">Auf dieser Höhe kein Kondensat (zu warm oder Dampf unter der Sättigung). Höhe ändern.</div>'
      );
    let leg;
    if (info.mode === 3)
      leg = [
        ['#ff8c33', 'Antizyklone'],
        ['#408cff', 'Zyklone'],
        ['#d91a26', 'Großer Fleck'],
        ['#ffe64d', 'Gewitter'],
      ]
        .map(([c, n]) => '<span class="gi-sw"><i style="background:' + c + '"></i>' + n + '</span>')
        .join('');
    else if (info.mode === 4)
      leg = (g.species || [])
        .map(
          (n, i) =>
            '<span class="gi-sw"><i style="background:' +
            ['#f33', '#3f3', '#36f'][i] +
            '"></i>' +
            esc(n) +
            '</span>',
        )
        .join('');
    else
      leg =
        '<div class="gi-leg" style="background:' +
        CMAP[info.cmap || 0] +
        '"></div><div class="gi-ticks"><span>' +
        sig(info.lo) +
        '</span><span>' +
        sig(info.mid) +
        (info.log ? ' (log)' : '') +
        '</span><span>' +
        sig(info.hi) +
        '</span></div><div class="gi-note">' +
        esc(info.unit) +
        '</div>';
    return lev + leg + '<div class="gi-note">' + esc(noteOf(g.layer)) + '</div>';
  }
  function dbgSec() {
    const g = GI.state.debug;
    if (!g || !(g.layers || []).length) return '';
    const L = g.layers.find((l) => l.id === g.layer),
      groups = [];
    for (const l of g.layers) {
      let gr = groups.find((x) => x[0] === l.group);
      if (!gr) groups.push((gr = [l.group, []]));
      gr[1].push(l);
    }
    const btn = (id, n) =>
      '<button data-gil="' +
      esc(id) +
      '" class="' +
      ((g.layer || '') === id ? 'on' : '') +
      '">' +
      esc(n) +
      '</button>';
    return sec(
      'Debug-Layer',
      '<div class="gi-lays">' +
        btn('', 'Aus') +
        '</div>' +
        groups
          .map(
            ([n, ls]) =>
              '<div class="gi-grp">' +
              esc(n) +
              '</div><div class="gi-lays">' +
              ls.map((l) => btn(l.id, l.name)).join('') +
              '</div>',
          )
          .join('') +
        (L && L.level
          ? '<div class="gi-line"><span>Höhe</span><input type="range" id="giLev" min="0" max="1" step="' +
            1 / 23 +
            '" value="' +
            g.level +
            '"></div>'
          : '') +
        '<label class="gi-line"><input type="checkbox" id="giHide"' +
        (g.hideClouds ? ' checked' : '') +
        '> Wolken ausblenden</label>' +
        '<div id="giDbgLive">' +
        dbgLive(g) +
        '</div>' +
        '<div class="gi-line"><button id="giSnapA">Zustand A speichern</button><label class="gi-line"><input type="checkbox" id="giCmp"' +
        (g.compare ? ' checked' : '') +
        (g.hasA && g.aLayer === g.layer ? '' : ' disabled') +
        '> Differenz zu A</label></div>' +
        (g.hasA
          ? '<div class="gi-note">A: ' +
            esc((g.names && g.names[g.aLayer]) || g.aLayer) +
            ' · Stufe ' +
            g.aK +
            ' · T+' +
            num(g.aSimHours, 1) +
            ' h</div>'
          : ''),
    );
  }
  function html() {
    const s = GI.state,
      d = s.derived || {},
      sim = s.sim || {},
      head =
        '<div class="section"><h3>Gasplanet · ' +
        esc(s.family) +
        '</h3><div class="section-body">GasPlanetSim ' +
        esc(s.version || '3') +
        ' · ' +
        (d.kind === 'iceGiant' ? 'Eisriese' : 'Gasriese') +
        ' · Seed ' +
        esc(s.profile.seed) +
        '</div></div>' +
        (GI.error ? '<div class="gi-err">' + esc(GI.error) + '</div>' : '');
    if (GI.sel === 'model')
      return (
        head +
        sec(
          'Körper',
          field('radiusM') +
            field('massKg') +
            field('rotationHours') +
            field('coreKind') +
            field('coreRadiusFraction'),
          'Änderungen werden im Viewer von GasPlanetSim geprüft (Dichte, Schwerkraft, Skalenhöhe).',
        ) +
        sec(
          'Abgeleitet',
          kv('Schwerkraft 1 bar', num(d.gravityMs2, 2) + ' m/s²') +
            kv('Skalenhöhe', num(d.scaleHeightM / 1000, 1) + ' km') +
            kv('Mittlere Dichte', num(d.meanDensityKgM3, 0) + ' kg/m³') +
            kv('Metallizität', num(d.metallicity, 1) + ' × solar') +
            kv('Tropopause', num(d.tropopauseKm, 0) + ' km (0,1 bar)'),
        ) +
        sec(
          'Temperatursäule (hydrostatisch)',
          '<table><tr><th>Druck</th><th>Temperatur</th><th>Höhe</th></tr>' +
            (d.column || [])
              .map(
                (c) =>
                  '<tr><td>' +
                  num(c.pBar, 2) +
                  ' bar</td><td>' +
                  num(c.T, 0) +
                  ' K</td><td>' +
                  num(c.zKm, 0) +
                  ' km</td></tr>',
              )
              .join('') +
            '</table>',
          'Trockene Adiabate unter einer Strahlungsschicht; Höhen über dem 1-bar-Niveau.',
        )
      );
    if (GI.sel === 'atmo')
      return (
        head +
        sec(
          'Atmosphäre',
          field('temperature1BarK') +
            field('molarMassKgMol') +
            field('methaneFraction') +
            field('cloudOpacity') +
            field('haze'),
        ) +
        sec(
          'Wolkenschichten (Sättigungskurven)',
          '<table><tr><th>Kondensat</th><th>Basis</th><th>Höhe</th><th>Bedeckung</th></tr>' +
            (d.cloudLayers || [])
              .map(
                (c, i) =>
                  '<tr><td>' +
                  esc(c.name) +
                  '</td><td>' +
                  num(c.baseBar, 2) +
                  ' bar</td><td>' +
                  num(c.baseM / 1000, 0) +
                  ' km</td><td>' +
                  (sim.clouds && sim.clouds[i] ? num(100 * sim.clouds[i].cover, 0) + ' %' : '–') +
                  '</td></tr>',
              )
              .join('') +
            '</table>' +
            ((d.allClouds || []).length > (d.cloudLayers || []).length
              ? '<div class="gi-note">Tiefer (nicht simuliert): ' +
                d.allClouds
                  .slice((d.cloudLayers || []).length)
                  .map((c) => esc(c.name) + ' ' + num(c.baseBar, 0) + ' bar')
                  .join(' · ') +
                '</div>'
              : ''),
          'Die drei obersten Kondensate werden in 3-D simuliert; Bedeckung = flächengewichtetes Säulenmaximum.',
        )
      );
    if (GI.sel === 'weather') {
      const t = s.time || {},
        v = (sim.vortices || [])
          .filter((x) => x.kind !== 'polar')
          .sort((a, b) => b.sizeKm - a.sizeKm)
          .slice(0, 10),
        pl = sim.plumes || [];
      return (
        head +
        sec(
          'Zeit',
          kv(
            'Zustand',
            sim.spinUp > 0
              ? 'Einschwingen (' + sim.spinUp + ' Schritte)'
              : t.state === 'live'
                ? 'läuft'
                : esc(t.state || '–'),
          ) +
            kv('Simulationszeit', days(t.simTimeS || 0)) +
            kv('Tempo', t.scale === 1 ? 'Echtzeit' : days(t.scale || 0) + ' / s') +
            kv('Schritt', num(sim.stepMs, 0) + ' ms · Δt ' + days(sim.dtS || 0)),
          'Die Zeitsteuerung (Fenster „Zeitsteuerung“) gilt auch für Gasplaneten.',
        ) +
        sec(
          'Dynamik',
          field('jetSpeedMs') +
            field('storminess') +
            kv('Prograde Jets', num(d.jetCount, 0) + ' (Rhines-Skala)') +
            kv('Äquatorjet-Breite', '± ' + num(d.eqWidthDeg, 1) + '°'),
        ) +
        dbgSec() +
        sec(
          '3-D-Simulation',
          kv('Gitter', (sim.grid || []).join(' × ') + ' Zellen') +
            kv('Schichtdicke', num((sim.layerM || 0) / 1000, 1) + ' km') +
            kv('Umwälzung W₀', num(sim.W0 * 1000, 1) + ' mm/s') +
            kv('Durchmischung K', num(sim.Kzz, 0) + ' m²/s') +
            '<button id="giReset">Wetter neu starten</button>',
        ) +
        sec(
          'Wirbel (' + (sim.vortices || []).length + ')',
          '<table><tr><th>Art</th><th>Breite</th><th>Größe</th><th>Wind</th><th>Alter</th></tr>' +
            v
              .map(
                (x) =>
                  '<tr><td>' +
                  ({
                    great: 'Großer Fleck',
                    oval: 'Antizyklone',
                    cyclone: 'Zyklone',
                    dark: 'Dunkler Fleck',
                    polar: 'Polar',
                  }[x.kind] || x.kind) +
                  '</td><td>' +
                  num(x.latDeg, 1) +
                  '°</td><td>' +
                  num(x.sizeKm, 0) +
                  ' km</td><td>' +
                  num(x.windMs, 0) +
                  ' m/s</td><td>' +
                  days(x.ageDays * 86400) +
                  '</td></tr>',
              )
              .join('') +
            '</table>',
          (sim.vortices || []).length > 10 ? 'Die 10 größten (ohne Polarwirbel).' : '',
        ) +
        sec(
          'Gewitter (' + pl.length + ')',
          pl.length
            ? '<table><tr><th>Breite</th><th>Größe</th><th>Aufwind</th><th>Alter</th></tr>' +
                pl
                  .map(
                    (x) =>
                      '<tr><td>' +
                      num(x.latDeg, 1) +
                      '°</td><td>' +
                      num(x.sizeKm, 0) +
                      ' km</td><td>' +
                      num(x.updraftMs, 0) +
                      ' m/s</td><td>' +
                      num(x.ageH, 1) +
                      ' h</td></tr>',
                  )
                  .join('') +
                '</table>'
            : 'Zurzeit keine aktive Konvektion.',
        )
      );
    }
    return (
      head +
      sec(
        'Nur für Gesteinsplaneten',
        'Dieses System (Terrain, Geologie, Biome, Material) gilt für feste Oberflächen. Ein Gasplanet hat beim 1-bar-Niveau keinen Landegrund.',
        'Für Gasplaneten: Wissenschaftliches Modell, Atmosphäre & Wolken, Wetter, Beleuchtung.',
      )
    );
  }
  function render(force) {
    const box = $('planetInspectorContent'),
      s = GI.state;
    if (!box || !s || !s.isGas || !GI.sel || GI.sel === 'light') return;
    const mine = box.querySelector('#gasInsp');
    if (mine && !force && (GI.editing || mine.contains(document.activeElement))) {
      const lv = mine.querySelector('#giDbgLive');
      if (lv && s.debug && GI.sel === 'weather') lv.innerHTML = dbgLive(s.debug);
      return;
    }
    box.innerHTML = '<div id="gasInsp">' + html() + '</div>';
    for (const el of box.querySelectorAll('[data-gikey]')) {
      const key = el.dataset.gikey;
      el.addEventListener('focus', () => (GI.editing = true));
      el.addEventListener('blur', () => {
        GI.editing = false;
      });
      el.addEventListener('change', () => {
        const f = (s.fields || []).find((x) => x.key === key);
        let v = f && f.options ? el.value : Number(el.value) * ((f && f.factor) || 1);
        GI.error = null;
        GI.editing = false;
        post('gas:set', { key, value: v });
      });
    }
    const r = box.querySelector('#giReset');
    if (r)
      r.onclick = () => {
        r.blur();
        post('gas:reset');
      };
    const dbg = (v) => post('gas:debug', v);
    box.querySelectorAll('[data-gil]').forEach(
      (b) =>
        (b.onclick = () => {
          b.blur();
          dbg({ layer: b.dataset.gil || null });
        }),
    );
    const lv = box.querySelector('#giLev');
    if (lv) {
      let tm = 0;
      lv.oninput = () => {
        const t = box.querySelector('#giLevV');
        if (t) t.textContent = 'Stufe ' + Math.round(lv.value * 23) + '/23 …';
        clearTimeout(tm);
        tm = setTimeout(() => dbg({ level: +lv.value }), 120);
      };
      lv.onchange = () => {
        clearTimeout(tm);
        dbg({ level: +lv.value });
        lv.blur();
      };
    }
    const hd = box.querySelector('#giHide');
    if (hd)
      hd.onchange = () => {
        hd.blur();
        dbg({ hideClouds: hd.checked });
      };
    const sa = box.querySelector('#giSnapA');
    if (sa)
      sa.onclick = () => {
        sa.blur();
        dbg({ snapshotA: true });
      };
    const cm = box.querySelector('#giCmp');
    if (cm)
      cm.onchange = () => {
        cm.blur();
        dbg({ compare: cm.checked });
      };
  }
  document.addEventListener(
    'click',
    (e) => {
      const row = e.target && e.target.closest && e.target.closest('#planetHierarchy .tree-row');
      if (!row) return;
      GI.sel = sysOf(row);
      setTimeout(() => render(true), 30);
    },
    true,
  );
  addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.source !== 'ForgePlanetSim') return;
    if (m.type === 'gas:state') {
      const was = GI.state && GI.state.isGas;
      GI.state = m.data;
      // back to a rocky planet: leave the gas panel, the regular inspectors take over on the next selection
      if (was && !GI.state.isGas) {
        const box = $('planetInspectorContent');
        if (box && box.querySelector('#gasInsp'))
          box.innerHTML =
            '<div class="section"><h3>Keine Auswahl</h3><div class="section-body">PlanetSim-System auswählen.</div></div>';
      }
      render(false);
    } else if (m.type === 'gas:error') {
      GI.error = String(m.data);
      render(true);
      clearTimeout(GI.errT);
      GI.errT = setTimeout(() => {
        GI.error = null;
        render(true);
      }, 6000);
    }
  });
  // the other inspectors re-render the panel on their own state messages: take it back while a gas planet is shown
  const watch = () => {
    const box = $('planetInspectorContent');
    if (!box) return setTimeout(watch, 500);
    new MutationObserver(() => {
      if (GI.state && GI.state.isGas && GI.sel && GI.sel !== 'light' && !box.querySelector('#gasInsp'))
        setTimeout(() => render(true), 0);
    }).observe(box, { childList: true });
  };
  watch();
})();
