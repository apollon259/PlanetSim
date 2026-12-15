/* Forge3D · Wetter-Inspector (PlanetSim Assets → Wetter): Bedienung des Wettersystems und Debug-Layer der Modellfelder. */
(function () {
  'use strict';
  const css = `.wx-i{display:flex;flex-direction:column;gap:10px;font:12px/1.45 system-ui,Segoe UI,sans-serif;color:#d6dee8}
.wx-i .sec{border:1px solid #2c3a4a;border-radius:6px;background:#17212c}.wx-i .sec h4{margin:0;padding:7px 10px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#9fb2c6;border-bottom:1px solid #2c3a4a;display:flex;align-items:center;gap:8px}
.wx-i .bd{padding:8px 10px;display:flex;flex-direction:column;gap:7px}.wx-i .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.wx-i button{background:#223041;border:1px solid #3a4b60;color:#d6dee8;border-radius:4px;padding:4px 8px;cursor:pointer;font:inherit}.wx-i button:hover{background:#2b3d53}.wx-i button.on{background:#2d6cdf;border-color:#2d6cdf;color:#fff}
.wx-i .kv{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;color:#aab8c7}.wx-i .kv b{color:#e7eef6;font-weight:500;font-variant-numeric:tabular-nums}
.wx-i .prm{display:grid;grid-template-columns:118px 1fr 52px 18px;gap:6px;align-items:center}.wx-i .prm input[type=range]{width:100%}.wx-i .prm .v{text-align:right;font-variant-numeric:tabular-nums}
.wx-i .tag{font-size:10px;padding:1px 6px;border-radius:9px;background:#1f3b2a;color:#8fe0a8;border:1px solid #2f5a3f}.wx-i .tag.ov{background:#4a3317;color:#ffc27a;border-color:#6d4a1e}
.wx-i .rs{background:none;border:none;color:#7f93a8;padding:0;cursor:pointer}.wx-i .rs:hover{color:#fff}
.wx-i .grp{color:#7f93a8;font-size:10px;text-transform:uppercase;letter-spacing:.06em;margin-top:4px}.wx-i .lays{display:flex;flex-wrap:wrap;gap:4px}.wx-i .lays button{padding:3px 7px;font-size:11px}
.wx-i .leg{height:10px;border-radius:3px;border:1px solid #33465a}.wx-i .legl{display:flex;justify-content:space-between;color:#9fb2c6;font-variant-numeric:tabular-nums}
.wx-i .sw{display:inline-flex;align-items:center;gap:4px;margin-right:8px}.wx-i .sw i{width:10px;height:10px;border-radius:2px;display:inline-block}
.wx-i select{background:#1b2633;color:#d6dee8;border:1px solid #3a4b60;border-radius:4px;padding:3px 5px;font:inherit}.wx-i .muted{color:#8394a6}`;
  const PARAMS = [
    ['evap', 'Verdunstung', 0, 3, 0.05],
    ['rhCrit', 'Feuchteschwelle Wolken', 0.8, 1.15, 0.01],
    ['conv', 'Konvektionsstärke', 0, 3, 0.05],
    ['precip', 'Niederschlagseffizienz', 0.2, 3, 0.05],
    ['ccn', 'Aerosol / CCN', 0.2, 4, 0.05],
    ['friction', 'Bodenreibung', 0.2, 4, 0.05],
    ['radiation', 'Strahlungsantrieb', 0.3, 2, 0.02],
    ['sstOffset', 'Meerestemperatur ±K', -6, 6, 0.1],
  ];
  const GROUPS = [
    ['Dynamik', ['wind', 'jet', 'slp', 'w500', 'wlev', 'front']],
    ['Temperatur & Feuchte', ['tsurf', 't850', 'tlev', 'rh']],
    ['Wolken', ['cloudLMH', 'ctype', 'ctop']],
    ['Niederschlag & Labilität', ['precip', 'cape', 'pbl', 'inv']],
    ['Regionen (Randbedingungen)', ['z0', 'albedo', 'soil', 'aerosol']],
  ];
  const SHORT = {
    wind: 'Wind',
    jet: 'Jetstream',
    slp: 'Druck + Isobaren',
    w500: 'Hebung/Absinken',
    wlev: 'Vertikalwind (Höhe)',
    front: 'Fronten',
    tsurf: 'Oberfläche',
    t850: 'Untere Troposphäre',
    tlev: 'Temperatur (Höhe)',
    rh: 'Rel. Feuchte (Höhe)',
    cloudLMH: 'Bedeckung T/M/H',
    ctype: 'Wolkentyp',
    ctop: 'Wolkenobergrenze',
    precip: 'Niederschlag',
    cape: 'CAPE',
    pbl: 'Grenzschicht',
    inv: 'Inversion',
    z0: 'Rauigkeit',
    albedo: 'Albedo',
    soil: 'Bodenfeuchte',
    aerosol: 'Aerosolquellen',
  };
  const CMAP = [
    'linear-gradient(90deg,#450055,#21918c,#fde725)',
    'linear-gradient(90deg,#1f38b8,#f0f0f0,#c71f14)',
    'linear-gradient(90deg,#f5edd6,#4dad70,#1a3dbd)',
    'linear-gradient(90deg,#1447d9,#f7f7f7,#db1a14)',
  ];
  const TYPES = [
    ['Wolkenlos', '#1a1a1f'],
    ['Cumulus', '#ffd940'],
    ['Cumulonimbus', '#d91a26'],
    ['Stratocumulus', '#409af2'],
    ['Offene Zellen', '#59e6d9'],
    ['Stratus/Nebel', '#b3b3b3'],
    ['Nimbostratus', '#334da6'],
    ['Alto', '#9973d9'],
    ['Cirrus', '#f2f2ff'],
  ];
  const fmt = (v, d = 1) =>
    v == null || !isFinite(v)
      ? '—'
      : Number(v).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: 0 });
  const WI = {
    state: null,
    built: false,
    el: null,
    post(type, value) {
      const f = document.getElementById('planetSimViewer');
      f?.contentWindow?.postMessage({ source: 'Forge3D', type, value }, '*');
    },
    init() {
      const st = document.createElement('style');
      st.textContent = css;
      document.head.appendChild(st);
      window.addEventListener('message', (e) => {
        const m = e.data || {};
        if (m.source !== 'ForgePlanetSim' || m.type !== 'weather:state') return;
        this.state = m.data;
        if (this.active()) this.update();
      });
      // the asset bridge is module-local: follow the hierarchy clicks and take over the inspector panel for "Wetter"
      const hook = () => {
        const root = document.getElementById('planetHierarchy');
        if (!root) {
          setTimeout(hook, 500);
          return;
        }
        root.addEventListener(
          'click',
          (e) => {
            const row = e.target.closest('.tree-row');
            if (!row) return;
            const isW = /Wetter/.test(row.textContent);
            this.sel = isW;
            if (isW)
              setTimeout(() => {
                this.render();
                this.post('weather:get');
              }, 0);
          },
          true,
        );
      };
      hook();
    },
    active() {
      return this.sel && this.el && document.body.contains(this.el);
    },
    render() {
      const box = document.getElementById('planetInspectorContent');
      if (!box) return;
      box.innerHTML = '';
      const el = document.createElement('div');
      el.className = 'wx-i';
      this.el = el;
      box.appendChild(el);
      el.innerHTML = `<div class="sec"><h4>Wetter <span class="tag" id="wxState">—</span></h4><div class="bd"><div class="kv" id="wxKv"></div></div></div>
  <div class="sec"><h4>Simulation</h4><div class="bd"><div class="row"><button id="wxPlay">⏸ Pause</button><button data-adv="3600">+1 h</button><button data-adv="21600">+6 h</button><button data-adv="86400">+1 Tag</button><button id="wxReset">Neu starten</button><button id="wxTime">Zeitsteuerung</button></div>
   <div class="row"><span class="muted">Tempo</span><select id="wxScale"><option value="60">1 min/s</option><option value="600">10 min/s</option><option value="1800">30 min/s</option><option value="3600">1 h/s</option><option value="21600">6 h/s</option><option value="86400">1 Tag/s</option></select>
   <span class="muted">Qualität</span><select id="wxQual"><option value="eco">Eco</option><option value="balanced">Ausgewogen</option><option value="high">Hoch</option></select></div></div></div>
  <div class="sec"><h4>Physik <span class="tag" id="wxPhysTag">physikalisch</span><span style="flex:1"></span><button class="rs" id="wxResetAll" title="Alle zurücksetzen">↺</button></h4><div class="bd" id="wxParams"></div></div>
  <div class="sec"><h4>Debug-Layer</h4><div class="bd"><div id="wxLayers"></div>
   <div class="row" id="wxLevRow" style="display:none"><span class="muted">Höhe</span><input type="range" id="wxLev" min="0" max="1" step=".01" style="flex:1"><span id="wxLevV" class="muted" style="min-width:58px;text-align:right">—</span></div>
   <label class="row"><input type="checkbox" id="wxHide"> Wolken ausblenden</label>
   <div id="wxLegend"></div>
   <div class="row"><button id="wxSnapA">Zustand A speichern</button><label class="row"><input type="checkbox" id="wxCmp"> Differenz zu A</label><span class="muted" id="wxAInfo"></span></div></div></div>`;
      const q = (s) => el.querySelector(s);
      // physics sliders
      const pb = q('#wxParams');
      for (const [k, n, a, b, s] of PARAMS) {
        const r = document.createElement('div');
        r.className = 'prm';
        r.innerHTML = `<span>${n}</span><input type="range" min="${a}" max="${b}" step="${s}" data-k="${k}"><span class="v" data-v="${k}">—</span><button class="rs" data-r="${k}" title="zurücksetzen">↺</button>`;
        pb.appendChild(r);
      }
      pb.querySelectorAll('input[type=range]').forEach((inp) => {
        inp.oninput = () => {
          pb.querySelector(`[data-v="${inp.dataset.k}"]`).textContent = fmt(+inp.value, 2);
        };
        inp.onchange = () => this.post('weather:setParam', { [inp.dataset.k]: +inp.value });
      });
      pb.querySelectorAll('[data-r]').forEach(
        (b) => (b.onclick = () => this.post('weather:resetParams', { key: b.dataset.r })),
      );
      q('#wxResetAll').onclick = () => this.post('weather:resetParams', null);
      // layers
      const lb = q('#wxLayers');
      lb.innerHTML =
        '<div class="lays"><button data-l="">Aus</button></div>' +
        GROUPS.map(
          ([g, ids]) =>
            `<div class="grp">${g}</div><div class="lays">${ids.map((id) => `<button data-l="${id}">${SHORT[id]}</button>`).join('')}</div>`,
        ).join('');
      lb.querySelectorAll('[data-l]').forEach(
        (b) => (b.onclick = () => this.post('weather:setLayer', b.dataset.l || null)),
      );
      q('#wxLev').oninput = (e) => this.post('weather:setLevel', +e.target.value);
      q('#wxHide').onchange = (e) => this.post('weather:hideClouds', e.target.checked);
      q('#wxSnapA').onclick = () => this.post('weather:snapshotA');
      q('#wxCmp').onchange = (e) => this.post('weather:compare', e.target.checked);
      // simulation
      const T = window.ForgeTimeControl;
      q('#wxPlay').onclick = () => {
        if (!T) return;
        if ((this.state?.time?.scale || 0) > 0) {
          T.lastScale = this.state.time.scale;
          T.setScale(0);
        } else T.setScale(T.lastScale || 3600);
      };
      el.querySelectorAll('[data-adv]').forEach(
        (b) => (b.onclick = () => T && T.send('advance', +b.dataset.adv)),
      );
      q('#wxReset').onclick = () => T && T.send('reset');
      q('#wxTime').onclick = () => T && T.open();
      q('#wxScale').onchange = (e) => T && T.setScale(+e.target.value);
      q('#wxQual').onchange = (e) => this.post('weather:quality', e.target.value);
      this.built = true;
      this.update();
    },
    update() {
      if (!this.el) return;
      const s = this.state || {},
        st = s.stats || {},
        q = (x) => this.el.querySelector(x),
        ts = s.time || {},
        dbg = s.debug || {};
      q('#wxState').textContent =
        st.state === 'ready'
          ? ts.scale > 0
            ? 'läuft'
            : 'pausiert'
          : st.state === 'error'
            ? 'Fehler'
            : st.state
              ? 'wird vorbereitet'
              : '—';
      q('#wxState').className = 'tag' + (st.state === 'error' ? ' ov' : '');
      const day = ts.solarDayS && ts.solarDayS < 1e20 ? ts.solarDayS : null,
        t = st.simulatedHours != null ? st.simulatedHours * 3600 : null;
      const kv = [
        ['Modell', st.version ? 'WetterSim ' + st.version : '—'],
        ['Gitter', st.grid ? st.grid.join(' × ') + ' · ' + fmt(st.dxKm, 0) + ' km' : '—'],
        ['Schichten', st.layers ? st.layers + ' Dynamik · ' + st.levels + ' Physik' : '—'],
        ['Zeitschritt', st.dtS ? fmt(st.dtS / 60, 1) + ' min' : '—'],
        [
          'Simulationszeit',
          t == null
            ? '—'
            : day
              ? 'Tag ' + (Math.floor(t / day) + 1) + ' · ' + fmt(t / 3600, 1) + ' h'
              : fmt(t / 3600, 1) + ' h',
        ],
        ['Tempo erreicht', st.simRate ? fmt(st.simRate / 60, 1) + ' min/s' : '—'],
        [
          'Rechenzeit',
          st.msPerStep
            ? fmt(st.msPerStep.dyn, 0) +
              ' ms Dynamik · ' +
              fmt(st.msPerStep.phys, 0) +
              ' ms Physik (' +
              (st.threads || 1) +
              ' Threads)'
            : '—',
        ],
        ['Kondensat', st.species || '—'],
        ['Bedeckung', st.cloudFraction != null ? fmt(st.cloudFraction * 100, 0) + ' %' : '—'],
        ['Druckzentren', st.pressureCentres != null ? st.pressureCentres : '—'],
        ['Strahlungszeit', st.radiativeTimeDays != null ? fmt(st.radiativeTimeDays, 1) + ' d' : '—'],
        ['Tag-Nacht-Antrieb', st.dayNightForcing != null ? fmt(st.dayNightForcing * 100, 0) + ' %' : '—'],
      ];
      q('#wxKv').innerHTML =
        kv.map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('') +
        (st.error
          ? `<span>Meldung</span><b style="color:#ffb27a">${String(st.error).slice(0, 160)}</b>`
          : '');
      q('#wxPlay').textContent = ts.scale > 0 ? '⏸ Pause' : '▶ Start';
      if (st.quality && document.activeElement !== q('#wxQual')) q('#wxQual').value = st.quality;
      const sc = q('#wxScale');
      if (document.activeElement !== sc && ts.scale > 0) {
        const o = [...sc.options].find((o) => +o.value === ts.scale);
        if (o) sc.value = o.value;
      }
      // parameters: value, physical vs. overridden
      const P = s.params || {},
        Dd = s.defaults || {};
      let ov = 0;
      for (const [k] of PARAMS) {
        const inp = q(`input[data-k="${k}"]`),
          v = P[k] ?? Dd[k];
        if (inp && document.activeElement !== inp && v != null) inp.value = v;
        const vv = q(`[data-v="${k}"]`);
        if (vv && document.activeElement !== inp) vv.textContent = fmt(v, 2);
        const isO = v != null && Dd[k] != null && Math.abs(v - Dd[k]) > 1e-9;
        if (isO) ov++;
        const rb = q(`[data-r="${k}"]`);
        if (rb) rb.style.visibility = isO ? 'visible' : 'hidden';
      }
      q('#wxPhysTag').textContent = ov ? ov + ' übersteuert' : 'physikalisch';
      q('#wxPhysTag').className = 'tag' + (ov ? ' ov' : '');
      // layers
      this.el
        .querySelectorAll('[data-l]')
        .forEach((b) => b.classList.toggle('on', (b.dataset.l || null) === (dbg.layer || null)));
      const info = dbg.info && dbg.info.layer === dbg.layer ? dbg.info : null,
        lvl = (dbg.layers || []).find((l) => l.id === dbg.layer);
      q('#wxLevRow').style.display = lvl && lvl.level ? 'flex' : 'none';
      if (lvl && lvl.level) {
        const z = dbg.level || 0,
          zt = st.modelTopKm || 0;
        if (document.activeElement !== q('#wxLev')) q('#wxLev').value = z;
        q('#wxLevV').textContent = zt ? fmt(Math.pow(z, 1.6) * zt, 1) + ' km' : fmt(z * 100, 0) + ' %';
      }
      q('#wxHide').checked = !!dbg.hideClouds;
      q('#wxCmp').checked = !!dbg.compare;
      q('#wxCmp').disabled = !dbg.hasA || dbg.aLayer !== dbg.layer;
      q('#wxAInfo').textContent = dbg.hasA
        ? 'A: ' + (SHORT[dbg.aLayer] || dbg.aLayer) + ' · T+' + fmt(dbg.aSimHours, 1) + ' h'
        : '';
      const lg = q('#wxLegend');
      if (!dbg.layer) {
        lg.innerHTML = '';
        return;
      }
      if (!info) {
        lg.innerHTML = '<span class="muted">Daten werden geladen …</span>';
        return;
      }
      if (info.missing) {
        lg.innerHTML = '<span class="muted">Feld wird mit dem nächsten Modellschritt geliefert …</span>';
        return;
      }
      if (info.mode === 2) {
        lg.innerHTML = TYPES.map(
          ([n, c]) => `<span class="sw"><i style="background:${c}"></i>${n}</span>`,
        ).join('');
        return;
      }
      if (info.mode === 4) {
        lg.innerHTML =
          '<span class="sw"><i style="background:#f33"></i>tief</span><span class="sw"><i style="background:#3f3"></i>mittel</span><span class="sw"><i style="background:#36f"></i>hoch</span>';
        return;
      }
      if (info.mode === 5) {
        lg.innerHTML =
          '<span class="sw"><i style="background:#2666ff"></i>Kaltfront</span><span class="sw"><i style="background:#ff3820"></i>Warmfront</span>';
        return;
      }
      const inv = (v) => (info.log ? Math.expm1(v) : v);
      lg.innerHTML =
        `<div class="leg" style="background:${CMAP[info.cmap || 0]}"></div><div class="legl"><span>${fmt(inv(info.lo), 1)}</span><span>${info.unit || ''}</span><span>${fmt(inv(info.hi), 1)}</span></div>` +
        (info.layer === 'slp'
          ? `<div class="muted">Isobaren alle 4 hPa · H Hoch · T Tief (${info.centres || 0})</div>`
          : '');
    },
  };
  window.ForgeWeatherInspector = WI;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => WI.init());
  else WI.init();
})();
