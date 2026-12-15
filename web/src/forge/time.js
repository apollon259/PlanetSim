/* Forge3D · Zeitsteuerung (Fenster-Menü). Steuert die Simulationszeit des PlanetSim-Viewers: Pause, Tempo, Zeitsprung,
   Neustart der Wettersimulation und den Sonnenstand (folgt der Planetenrotation oder frei einstellbar). */
(function () {
  'use strict';
  const css = `#timeWindow{z-index:245;width:440px;height:auto;min-height:320px;left:130px;top:96px}
#timeWindow .tw-body{padding:12px 14px 14px;display:flex;flex-direction:column;gap:12px;font:12px/1.45 system-ui,Segoe UI,sans-serif;color:#d6dee8;overflow:auto}
#timeWindow .tw-clock{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}#timeWindow .tw-clock b{font-size:24px;font-variant-numeric:tabular-nums;color:#fff;letter-spacing:.01em}
#timeWindow .tw-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
#timeWindow .tw-row button{background:#223041;border:1px solid #3a4b60;color:#d6dee8;border-radius:4px;padding:5px 9px;cursor:pointer;font:inherit}
#timeWindow .tw-row button:hover{background:#2b3d53}#timeWindow .tw-row button.on{background:#2d6cdf;border-color:#2d6cdf;color:#fff}
#timeWindow .tw-lab{color:#8fa1b5;font-size:11px;text-transform:uppercase;letter-spacing:.05em;margin-bottom:-4px}
#timeWindow input[type=range]{flex:1;min-width:160px}#timeWindow .tw-muted{color:#8fa1b5}#timeWindow .tw-val{min-width:88px;text-align:right;font-variant-numeric:tabular-nums}
#timeWindow .tw-sep{height:1px;background:#2a3747;margin:2px 0}#timeWindow label.tw-check{display:flex;gap:8px;align-items:center;cursor:pointer}`;
  const html = `<div class="debug-titlebar" id="timeTitle"><b>Zeitsteuerung</b><div class="spacer"></div><button class="debug-close" id="timeClose" title="Schließen">×</button></div>
<div class="tw-body">
 <div class="tw-clock"><b id="twClock">—</b><span id="twState" class="tw-muted">Wetter wird vorbereitet</span></div>
 <div class="tw-row"><button id="twPlay">⏸ Pause</button><button data-adv="3600">+1 h</button><button data-adv="21600">+6 h</button><button data-adv="86400">+1 Tag</button><button id="twReset" title="Wettersimulation neu starten">Neu starten</button></div>
 <div class="tw-sep"></div>
 <div class="tw-lab">Tempo (Simulationszeit pro Sekunde)</div>
 <div class="tw-row"><button data-scale="1">Echtzeit</button><button data-scale="60">1 min/s</button><button data-scale="600">10 min/s</button><button data-scale="3600">1 h/s</button><button data-scale="21600">6 h/s</button><button data-scale="86400">1 Tag/s</button></div>
 <div class="tw-row"><input type="range" id="twScale" min="0" max="4.9365" step=".01" value="0"><span class="tw-val" id="twScaleVal">1 h/s</span></div>
 <div class="tw-sep"></div>
 <div class="tw-lab">Sonnenstand</div>
 <label class="tw-check"><input type="checkbox" id="twFollow" checked> Sonne folgt der Simulationszeit (Planetenrotation)</label>
 <div class="tw-row"><span class="tw-muted">Ortszeit</span><input type="range" id="twHour" min="0" max="24" step=".05" value="12"><span class="tw-val" id="twHourVal">12:00</span></div>
 <div class="tw-muted" id="twInfo"></div>
</div>`;
  const fmtScale = (v) =>
    v <= 0
      ? 'angehalten'
      : v < 60
        ? Math.round(v) + ' s/s'
        : v < 3600
          ? +(v / 60).toFixed(v < 600 ? 1 : 0) + ' min/s'
          : v < 86400
            ? +(v / 3600).toFixed(v < 36000 ? 1 : 0) + ' h/s'
            : +(v / 86400).toFixed(1) + ' Tage/s';
  const hhmm = (h) => {
    h = ((h % 24) + 24) % 24;
    const H = Math.floor(h),
      M = Math.floor((h - H) * 60);
    return String(H).padStart(2, '0') + ':' + String(M).padStart(2, '0');
  };
  const T = {
    el: null,
    state: null,
    scale: 1,
    lastScale: 1,
    send(cmd, value) {
      const f = document.getElementById('planetSimViewer');
      f?.contentWindow?.postMessage({ source: 'Forge3D', type: 'planetSim:time', cmd, value }, '*');
    },
    init() {
      const st = document.createElement('style');
      st.textContent = css;
      document.head.appendChild(st);
      const w = document.createElement('div');
      w.className = 'debug-window';
      w.id = 'timeWindow';
      w.innerHTML = html;
      document.body.appendChild(w);
      this.el = w;
      const q = (s) => w.querySelector(s);
      q('#timeClose').onclick = () => this.close();
      q('#twPlay').onclick = () => {
        if (this.scale > 0) {
          this.lastScale = this.scale;
          this.setScale(0);
        } else this.setScale(this.lastScale || 1);
      };
      w.querySelectorAll('[data-adv]').forEach(
        (b) => (b.onclick = () => this.send('advance', +b.dataset.adv)),
      );
      w.querySelectorAll('[data-scale]').forEach((b) => (b.onclick = () => this.setScale(+b.dataset.scale)));
      q('#twReset').onclick = () => this.send('reset');
      q('#twScale').oninput = (e) => this.setScale(Math.round(Math.pow(10, +e.target.value)));
      q('#twFollow').onchange = (e) => this.send('sunFollow', e.target.checked);
      q('#twHour').oninput = (e) => {
        q('#twFollow').checked = false;
        this.send('sunHour', +e.target.value);
        q('#twHourVal').textContent = hhmm(+e.target.value);
      };
      this.bindDrag();
      window.addEventListener('message', (e) => {
        const m = e.data || {};
        if (m.source === 'ForgePlanetSim' && m.type === 'time:state') {
          this.state = m.data;
          if (this.el.classList.contains('open')) this.render();
        }
      });
      const item = document.getElementById('openTimeControl');
      if (item) item.onclick = () => this.open();
    },
    setScale(v) {
      v = Math.min(86400, Math.max(0, +v || 0));
      this.scale = v;
      if (v > 0) this.lastScale = v;
      this.send('scale', v);
      this.render();
    },
    open() {
      this.el.classList.add('open');
      const r = this.el.getBoundingClientRect();
      if (r.right > innerWidth) this.el.style.left = Math.max(8, innerWidth - r.width - 8) + 'px';
      this.send('state');
      this.render();
    },
    close() {
      this.el.classList.remove('open');
    },
    bindDrag() {
      const bar = this.el.querySelector('#timeTitle');
      let d = null;
      bar.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        const r = this.el.getBoundingClientRect();
        d = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        bar.setPointerCapture(e.pointerId);
      });
      bar.addEventListener('pointermove', (e) => {
        if (!d) return;
        this.el.style.left = Math.max(0, Math.min(innerWidth - 80, e.clientX - d.dx)) + 'px';
        this.el.style.top = Math.max(28, Math.min(innerHeight - 40, e.clientY - d.dy)) + 'px';
      });
      bar.addEventListener('pointerup', () => (d = null));
    },
    render() {
      const s = this.state || {},
        q = (x) => this.el.querySelector(x),
        scale = s.scale != null ? s.scale : this.scale;
      if (s.scale != null) this.scale = s.scale;
      q('#twPlay').textContent = scale > 0 ? '⏸ Pause' : '▶ Start';
      q('#twPlay').classList.toggle('on', scale === 0);
      this.el
        .querySelectorAll('[data-scale]')
        .forEach((b) => b.classList.toggle('on', +b.dataset.scale === scale));
      if (document.activeElement !== q('#twScale') && scale > 0) q('#twScale').value = Math.log10(scale);
      q('#twScaleVal').textContent = fmtScale(scale);
      if (s.simTimeS == null) {
        q('#twClock').textContent = '—';
        q('#twState').textContent =
          s.state === 'error'
            ? 'Wetter konnte nicht erzeugt werden'
            : s.state === 'none'
              ? 'kein Wettermodell (luftlos/trocken)'
              : 'Wetter wird vorbereitet';
        return;
      }
      const day = s.solarDayS && s.solarDayS < 1e20 ? s.solarDayS : null,
        t = s.simTimeS;
      q('#twClock').textContent = day
        ? 'Tag ' +
          (Math.floor(t / day) + 1) +
          ' · ' +
          hhmm(s.localHour != null ? s.localHour : ((t % day) / day) * 24)
        : 'T+' + (t / 3600).toFixed(1) + ' h';
      q('#twState').textContent = (scale > 0 ? 'läuft · ' : 'pausiert · ') + fmtScale(scale);
      q('#twFollow').checked = !!s.follow;
      if (document.activeElement !== q('#twHour') && s.localHour != null) {
        q('#twHour').value = s.localHour;
        q('#twHourVal').textContent = hhmm(s.localHour);
      }
      q('#twFollow').disabled = s.body === 'star';
      q('#twHour').disabled = s.body === 'star';
      if (s.body === 'star') {
        q('#twInfo').textContent = 'Sternoberfläche und Plasma folgen dieser Simulationszeit.';
        return;
      }
      q('#twInfo').textContent =
        (day ? 'Sonnentag ' + (day / 3600).toFixed(1) + ' h' : 'Gebundene Rotation: die Sonne steht still') +
        ' · Modellschritt ' +
        Math.round((s.dtS || 0) / 60) +
        ' min · ' +
        (s.levels || 0) +
        ' Höhenstufen' +
        (s.chunk ? ' · Detail-Chunk: ' + s.chunk.plumes + ' Wolkenelemente' : '');
    },
  };
  window.ForgeTimeControl = T;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => T.init());
  else T.init();
})();
