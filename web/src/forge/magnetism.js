(function () {
  const CMAP = [
    'linear-gradient(90deg,#450055,#21918c,#fde725)',
    'linear-gradient(90deg,#1f38b8,#f0f0f0,#c71f14)',
    'linear-gradient(90deg,#f5edd6,#4dad70,#1a3dbd)',
    'linear-gradient(90deg,#1447d9,#f7f7f7,#db1a14)',
  ];
  const LAYS = [
    ['', 'Aus'],
    ['magB', 'Betrag |B|'],
    ['magBr', 'Radialfeld'],
    ['magInc', 'Inklination'],
    ['magDec', 'Deklination'],
    ['magH', 'Feldrichtung (Pfeile)'],
    ['magCrust', 'Krustenfeld'],
  ];
  const WHY = {
    active: 'Dynamo aktiv: flüssiger, konvektierender, leitfähiger Kern in schneller Rotation.',
    'slow-rotation': 'Dynamo läuft, aber die Rotation ist sehr langsam: schwaches, unregelmäßiges Feld.',
    'core-solid': 'Kern erstarrt oder zu kühl: keine Konvektion, kein Dynamo.',
    'core-heat-flux-subadiabatic':
      'Der Wärmestrom aus dem Kern liegt unter dem adiabatischen Wert: keine thermische Konvektion, kein Dynamo.',
    'no-core': 'Kein nennenswerter Metallkern.',
    weak: 'Feld unter 5 nT: kein nutzbares globales Feld.',
  };
  const fmt = (v, d = 1) =>
    v == null || !isFinite(v)
      ? '—'
      : Number(v).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: 0 });
  const fT = (t) =>
    !isFinite(t) || t <= 0
      ? '0'
      : t >= 1e-3
        ? fmt(t * 1e3, 2) + ' mT'
        : t >= 1e-6
          ? fmt(t * 1e6, 2) + ' µT'
          : fmt(t * 1e9, 1) + ' nT';
  const fL = (v) =>
    !isFinite(v) || v <= 0
      ? '—'
      : v >= 1e22
        ? (v / 1e22).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + '·10²² A·m²'
        : v >= 1e18
          ? fmt(v / 1e18, 2) + '·10¹⁸ A·m²'
          : fmt(v, 0) + ' A·m²';
  const MI = {
    state: null,
    sel: false,
    el: null,
    post(type, value) {
      const f = document.getElementById('planetSimViewer');
      if (f && f.contentWindow) f.contentWindow.postMessage({ source: 'Forge3D', type, value }, '*');
    },
    init() {
      window.addEventListener('message', (e) => {
        const m = e.data || {};
        if (m.source !== 'ForgePlanetSim' || m.type !== 'magnet:state') return;
        this.state = m.data;
        if (this.sel && this.el && document.body.contains(this.el)) this.update();
      });
      const hook = () => {
        const root = document.getElementById('planetHierarchy'),
          box = document.getElementById('planetInspectorContent');
        if (!root || !box) {
          setTimeout(hook, 500);
          return;
        }
        root.addEventListener(
          'click',
          (e) => {
            const row = e.target.closest('.tree-row');
            if (!row) return;
            this.sel = /Wissenschaftliches Modell/.test(row.textContent);
            if (this.sel)
              setTimeout(() => {
                this.mount();
                this.post('magnet:get');
              }, 80);
          },
          true,
        );
        new MutationObserver(() => {
          if (this.sel && !(this.el && box.contains(this.el))) setTimeout(() => this.mount(), 0);
        }).observe(box, { childList: true });
      };
      hook();
    },
    mount() {
      const box = document.getElementById('planetInspectorContent');
      if (!box || !this.sel) return;
      if (this.el && box.contains(this.el)) return;
      const el = document.createElement('div');
      el.className = 'mg-i';
      this.el = el;
      box.appendChild(el);
      el.innerHTML =
        '<h4>Magnetfeld <span class="tag" id="mgTag">—</span></h4><div class="kv" id="mgKv"></div><div class="why" id="mgWhy"></div><div id="mgLaysBox"><div class="lays" id="mgLays"></div><div class="row" id="mgLevRow"><span>Höhe</span><input type="range" id="mgLev" min="0" max="1" step=".01" style="flex:1"><span id="mgLevV" style="min-width:90px;text-align:right">—</span></div><div id="mgLegend"></div></div><div class="row" id="mgLinesRow" style="flex-wrap:wrap"><label><input type="checkbox" id="mgLines"> Feldlinien <span style="color:#9aa7b6">(Farbe = Stärke, Pfeil = Richtung)</span></label><label><input type="checkbox" id="mgSphere"> Magnetosphäre <span style="color:#9aa7b6">(blau = Magnetopause, violett = Bugstoß)</span></label><label><input type="checkbox" id="mgBelts"> Strahlungsgürtel <span style="color:#9aa7b6">(L = 1,6 / 3,2 / 4,8)</span></label></div><div id="mgTime"><div class="row"><span>Epoche</span><input type="range" id="mgEp" min="-5000" max="5000" step="5" value="0" style="flex:1"><span id="mgEpV" style="min-width:64px;text-align:right">heute</span></div><div class="row"><span>Fein</span><input type="range" id="mgEf" min="-20" max="20" step="0.5" value="0" style="flex:1"><span id="mgEfV" style="min-width:64px;text-align:right">0 kyr</span></div><div class="row"><button id="mgPlay">▶ Abspielen</button><select id="mgSpd" style="background:#1f2833;color:#d7dee8;border:1px solid #33414f;border-radius:4px"><option value="50">50 kyr/s</option><option value="200" selected>200 kyr/s</option><option value="1000">1 Myr/s</option></select><button id="mgNow">heute</button></div><canvas id="mgTl" width="320" height="26" style="width:100%;height:26px;border-radius:3px;background:#1f2833"></canvas><div class="kv" id="mgTkv"></div></div><div class="note" id="mgNote"></div>';
      const lb = el.querySelector('#mgLays');
      lb.innerHTML = LAYS.map(([id, n]) => '<button data-l="' + id + '">' + n + '</button>').join('');
      lb.querySelectorAll('button').forEach(
        (b) => (b.onclick = () => this.post('magnet:setLayer', b.dataset.l || null)),
      );
      el.querySelector('#mgLev').oninput = (e) => this.post('magnet:setLevel', +e.target.value);
      el.querySelector('#mgLines').onchange = (e) => this.post('magnet:lines', e.target.checked);
      el.querySelector('#mgSphere').onchange = (e) => this.post('magnet:sphere', e.target.checked);
      el.querySelector('#mgBelts').onchange = (e) => this.post('magnet:belts', e.target.checked);
      const sendEp = () => {
        const t = +el.querySelector('#mgEp').value + +el.querySelector('#mgEf').value;
        const now = Date.now();
        if (now - (this._lastEp || 0) < 120) {
          clearTimeout(this._epT);
          this._epT = setTimeout(sendEp, 130);
          return;
        }
        this._lastEp = now;
        this.post('magnet:setEpoch', t);
      };
      el.querySelector('#mgEp').oninput = sendEp;
      el.querySelector('#mgEf').oninput = sendEp;
      el.querySelector('#mgNow').onclick = () => {
        el.querySelector('#mgEp').value = 0;
        el.querySelector('#mgEf').value = 0;
        this.post('magnet:setEpoch', 0);
      };
      el.querySelector('#mgPlay').onclick = (e) => {
        if (this._play) {
          clearInterval(this._play);
          this._play = null;
          e.target.textContent = '▶ Abspielen';
          return;
        }
        e.target.textContent = '⏸ Pause';
        let dir = 1;
        this._play = setInterval(() => {
          const sp = +el.querySelector('#mgSpd').value * 0.15,
            ep = el.querySelector('#mgEp');
          let v = +ep.value + dir * sp;
          if (v > 5000) {
            v = 5000;
            dir = -1;
          }
          if (v < -5000) {
            v = -5000;
            dir = 1;
          }
          ep.value = v;
          sendEp();
        }, 150);
      };
      this.update();
    },
    update() {
      const el = this.el,
        s = this.state;
      if (!el || !s) return;
      const q = (x) => el.querySelector(x),
        S = s.summary,
        f = S.facts,
        dbg = s.debug || {};
      const tag = q('#mgTag');
      tag.textContent =
        S.regime === 'dipolar' ? 'Dipol' : S.regime === 'multipolar' ? 'Multipol' : 'kein globales Feld';
      tag.className = 'tag' + (S.regime === 'none' ? ' no' : '');
      const rows = [
        ['Äquatorfeld (Oberfläche)', fT(f.equatorialSurfaceFieldT)],
        ['Dipolmoment', fL(f.dipoleMomentAm2)],
        ['Neigung zur Rotationsachse', S.regime === 'none' ? '—' : fmt(f.tiltDeg, 1) + '°'],
        ['Dipolversatz', S.regime === 'none' ? '—' : fmt(f.offsetRadii, 2) + ' R'],
        ['Dipolanteil', S.regime === 'none' ? '—' : fmt(f.dipoleFraction * 100, 0) + ' %'],
        ['Rossby-Zahl (lokal)', fmt(f.rossbyNumber, 3)],
        ['Magnetopause', f.magnetopauseStandoffRadii > 0 ? fmt(f.magnetopauseStandoffRadii, 1) + ' R' : '—'],
        [
          'Bugstoßwelle',
          f.magnetopauseStandoffRadii > 0 ? fmt(f.magnetopauseStandoffRadii * 1.3, 1) + ' R' : '—',
        ],
      ];
      if (S.class === 'solid') {
        rows.splice(
          5,
          0,
          ['Kernradius', f.coreRadiusFraction != null ? fmt(f.coreRadiusFraction * 100, 0) + ' % R' : '—'],
          [
            'Kernzustand',
            S.interior && S.interior.coreLiquid
              ? S.interior.innerCoreFrac > 0.02
                ? 'flüssig mit festem Innenkern (' + fmt(S.interior.innerCoreFrac * 100, 0) + ' %)'
                : 'flüssig'
              : 'fest',
          ],
          [
            'Kernwärmestrom',
            S.interior
              ? fmt(S.interior.qCmbWm2 * 1000, 1) +
                ' mW/m² (adiabatisch ' +
                fmt(S.interior.qAdWm2 * 1000, 1) +
                ')'
              : '—',
          ],
        );
        if (S.crust && S.crust.sources > 0)
          rows.push(['Krustenanomalien (max.)', fT(f.crustAnomalyAmplitudeT)]);
      } else
        rows.splice(
          5,
          0,
          [
            'Dynamozone',
            S.interior
              ? fmt(S.interior.rin / S.radiusM, 2) + ' – ' + fmt(S.interior.rout / S.radiusM, 2) + ' R'
              : '—',
          ],
          ['Innere Wärme', S.interior ? fmt(S.interior.qIntWm2, 2) + ' W/m²' : '—'],
        );
      q('#mgKv').innerHTML = rows.map((r) => '<span>' + r[0] + '</span><span>' + r[1] + '</span>').join('');
      const Mx = (S.inputs && S.inputs.massKg) || 0,
        oor = S.class === 'solid' && (Mx > 2.2 * 5.972e24 || Mx < 0.04 * 5.972e24);
      q('#mgWhy').textContent =
        (WHY[S.why] || '') +
        (oor
          ? ' Hinweis: Masse außerhalb des geeichten Bereichs (0,04 bis 2 Erdmassen), der Wert ist eine Extrapolation.'
          : '') +
        (S.stratifiedLayer
          ? ' Eine stabil geschichtete Schicht (Heliumregen) filtert das Feld: schwächer und fast achsensymmetrisch.'
          : '');
      const gas = !!s.gas;
      q('#mgLaysBox').style.display = '';
      q('#mgLinesRow').style.display = '';
      if (document.activeElement !== q('#mgLines')) q('#mgLines').checked = !!s.lines;
      if (document.activeElement !== q('#mgSphere')) q('#mgSphere').checked = !!s.sphere;
      if (document.activeElement !== q('#mgBelts')) q('#mgBelts').checked = !!s.belts;
      {
        const E = s.epoch;
        if (E) {
          const t = E.tKyr,
            fm = (v) => (Math.abs(v) >= 1000 ? fmt(v / 1000, 2) + ' Myr' : fmt(v, 1) + ' kyr');
          q('#mgEpV').textContent = Math.abs(+q('#mgEp').value) < 1 ? 'heute' : fm(+q('#mgEp').value);
          q('#mgEfV').textContent = fmt(+q('#mgEf').value, 1) + ' kyr';
          q('#mgTkv').innerHTML = [
            ['Zeitpunkt', t === 0 ? 'heute' : (t < 0 ? 'vor ' : 'in ') + fm(Math.abs(t))],
            ['Polarität', E.polarity > 0 ? 'wie heute' : 'invers' + (E.reversing ? ' (Umkehr läuft)' : '')],
            ['Dipolmoment', fmt(E.scale * 100, 0) + ' % von heute'],
            ['Neigung', fmt(E.tiltDeg, 1) + '°'],
            [
              'Umkehrungen',
              E.reversalsPerMyr > 0
                ? fmt(E.reversalsPerMyr, 1) + ' pro Myr (' + E.revs.length + ' im Fenster ±5 Myr)'
                : 'keine (Multipolfeld)',
            ],
          ]
            .map((r) => '<span>' + r[0] + '</span><span>' + r[1] + '</span>')
            .join('');
          const cv = q('#mgTl'),
            cx = cv.getContext('2d'),
            w = cv.width,
            h = cv.height,
            W5 = E.windowKyr;
          cx.clearRect(0, 0, w, h);
          let pol = E.pol0,
            x0 = 0;
          const xs = [...E.revs, W5];
          for (const r of xs) {
            const x1 = Math.round(((r + W5) / (2 * W5)) * w);
            cx.fillStyle = pol > 0 ? '#d8e0ea' : '#2f5d8a';
            cx.fillRect(x0, 0, Math.max(1, x1 - x0), h);
            x0 = x1;
            pol = -pol;
          }
          cx.fillStyle = '#ff6b4a';
          const xc = Math.round(((t + W5) / (2 * W5)) * w);
          cx.fillRect(xc - 1, 0, 2, h);
        }
      }
      const cb = el.querySelector('#mgLays button[data-l="magCrust"]');
      if (cb) cb.style.display = gas ? 'none' : '';
      const L = dbg.layer && /^mag/.test(dbg.layer) ? dbg.layer : '';
      el.querySelectorAll('#mgLays button').forEach((b) =>
        b.classList.toggle('on', (b.dataset.l || '') === L),
      );
      const lv = q('#mgLev'),
        on = !!L;
      q('#mgLevRow').style.display = on ? '' : 'none';
      if (document.activeElement !== lv && dbg.level != null) lv.value = dbg.level;
      const alt = (dbg.level || 0) ** 2 * 2 * S.radiusM;
      q('#mgLevV').textContent =
        alt < 1e3 ? fmt(alt, 0) + ' m' : alt < 1e6 ? fmt(alt / 1e3, 0) + ' km' : fmt(alt / 1e6, 2) + ' Mm';
      const info = on && dbg.info && !dbg.info.missing ? dbg.info : null;
      const noCrust = on && dbg.layer === 'magCrust' && !(S.crust && S.crust.sources > 0);
      q('#mgLegend').innerHTML = noCrust
        ? '<div class="note">Dieser Körper hat kein remanentes Krustenfeld (kein früherer Dynamo oder Kruste zu dünn).</div>'
        : info
          ? '<div style="margin-top:6px">' +
            info.name +
            '</div><div class="bar" style="background:' +
            CMAP[info.cmap || 0] +
            '"></div><div class="lg"><span>' +
            fmt(info.lo, 2) +
            '</span><span>' +
            (info.unit || '') +
            '</span><span>' +
            fmt(info.hi, 2) +
            '</span></div>'
          : '';
      const I = S.inputs || {};
      q('#mgNote').textContent =
        (gas
          ? 'Eingänge: Masse ' +
            fmt(I.massKg / 1.898e27, 2) +
            ' M_Jup · Rotation ' +
            fmt(I.rotationHours, 1) +
            ' h · ' +
            (I.temperature1BarK != null ? 'T(1 bar) ' + fmt(I.temperature1BarK, 0) + ' K · ' : '')
          : 'Eingänge: Alter ' +
            fmt((I.bodyAgeMa || 0) / 1000, 1) +
            ' Ga · Rotation ' +
            fmt((I.rotationPeriodS || 0) / 3600, 1) +
            ' h · Wärmefluss ' +
            fmt((I.heatFluxWm2 || 0) * 1000, 0) +
            ' mW/m² · Metallanteil ' +
            fmt((I.metalFraction || 0) * 100, 0) +
            ' % · Tektonik ' +
            (I.regime || '—') +
            ' · ') +
        'Das Feld ergibt sich beim Erzeugen aus diesen Werten (Skalierungsgesetze Christensen & Aubert 2006, auf Erde und Jupiter geeicht).';
    },
  };
  MI.init();
  window.PlanetMagnetismInspector = MI;
})();
