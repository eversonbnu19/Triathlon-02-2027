// v26/v27 - Mapa e analise dos treinos do relogio (corrida e bike com GPS).
// Le a trilha (tabela atividades_trilha: ponto a cada 3 s com GPS, distancia, altitude, FC e
// velocidade) e mostra: mapa colorido por ritmo/FC/altitude, resumo, comparacao com o plano,
// grafico sincronizado com o mapa, parciais, zonas de FC, deriva cardiaca, melhores esforcos e
// comparacao com os treinos anteriores da mesma modalidade.
(function(){
  if(!window.TRAINING_DATA) return;

  var TRACK = 'atividades_trilha';
  var LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
  var LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
  var trackIds = {}, cache = {}, map = null, marker = null, current = null, colorMode = 'ritmo';

  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function client(){ try{ return (cloudReady && supabaseClient) ? supabaseClient : null; }catch(e){ return null; } }
  function nf(n, d){ return Number(n).toLocaleString('pt-BR', {minimumFractionDigits: d || 0, maximumFractionDigits: d || 0}); }
  function clock(sec){
    sec = Math.round(sec); var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') : m + ':' + String(s).padStart(2, '0');
  }
  function paceTxt(ms){ if(!ms || ms < 0.3) return '–'; var spk = 1000 / ms; return clock(spk) + '/km'; }
  function speedTxt(ms){ return ms ? nf(ms * 3.6, 1) + ' km/h' : '–'; }
  function isRun(mod){ return mod === 'corrida'; }
  function vTxt(mod, ms){ return isRun(mod) ? paceTxt(ms) : speedTxt(ms); }
  function rows(){ return (window.TRI_RELOGIO && window.TRI_RELOGIO.rows()) || []; }
  function modOf(row){ return window.TRI_RELOGIO ? window.TRI_RELOGIO.mod(row.tipo) : null; }
  function rowById(id){ return rows().filter(function(r){ return String(r.id) === String(id); })[0] || null; }
  function fmtDate(iso){
    var d = new Date(iso); if(isNaN(d)) return '';
    return d.toLocaleDateString('pt-BR', {weekday: 'long', day: '2-digit', month: '2-digit'}) + ' • ' + d.toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'});
  }

  // ---------- dados ----------
  async function loadTrackIds(){
    var c = client(); if(!c) return;
    try{
      var r = await c.from(TRACK).select('id').eq('device_id', CLOUD_DEVICE_ID).limit(5000);
      if(!r.error && Array.isArray(r.data)){ trackIds = {}; r.data.forEach(function(x){ trackIds[x.id] = true; }); decorate(); }
    }catch(e){}
  }
  async function loadTrack(id){
    if(cache[id]) return cache[id];
    var c = client(); if(!c) throw new Error('Sem conexão com a nuvem');
    var r = await c.from(TRACK).select('pontos').eq('id', id).limit(1);
    if(r.error || !r.data || !r.data[0]) throw new Error('Trilha não encontrada');
    return (cache[id] = prepare(r.data[0].pontos));
  }

  // Organiza a trilha: velocidade suavizada, distancia continua e pontos com GPS.
  function prepare(p){
    var n = (p.t || []).length, pts = [];
    for(var i = 0; i < n; i++){
      pts.push({t: p.t[i], d: p.d ? p.d[i] : null, lat: p.lat ? p.lat[i] : null, lng: p.lng ? p.lng[i] : null,
        alt: p.alt ? p.alt[i] : null, hr: p.hr ? p.hr[i] : null, cad: p.cad ? p.cad[i] : null, v: p.v ? p.v[i] : null});
    }
    // velocidade: usa a do relogio; se faltar, calcula pela distancia
    for(var j = 0; j < pts.length; j++){
      if(pts[j].v == null && j > 0 && pts[j].d != null && pts[j - 1].d != null){
        var dt = pts[j].t - pts[j - 1].t; pts[j].v = dt > 0 ? (pts[j].d - pts[j - 1].d) / dt : null;
      }
    }
    // suaviza a velocidade em janela de ~15 s para o mapa e o grafico
    var vs = pts.map(function(x){ return x.v; });
    pts.forEach(function(x, k){
      var sum = 0, cnt = 0;
      for(var q = Math.max(0, k - 2); q <= Math.min(pts.length - 1, k + 2); q++) if(vs[q] != null){ sum += vs[q]; cnt++; }
      x.vs = cnt ? sum / cnt : null;
    });
    return pts;
  }

  // ---------- calculos ----------
  function stats(pts, row){
    var last = pts[pts.length - 1] || {t: 0, d: 0};
    var hrs = pts.map(function(p){ return p.hr; }).filter(function(v){ return v > 0; });
    var moving = 0;
    for(var i = 1; i < pts.length; i++){ var dt = pts[i].t - pts[i - 1].t; if(pts[i].v != null && pts[i].v > 0.8 && dt < 30) moving += dt; }
    var dist = row && row.distancia_m ? Number(row.distancia_m) : (last.d || 0);
    var mov = row && row.tempo_movimento_s && Number(row.tempo_movimento_s) >= (row.duracao_s || 0) * 0.5 ? Number(row.tempo_movimento_s) : (moving || last.t);
    var gain = 0, prev = null;
    pts.forEach(function(p){ if(p.alt == null) return; if(prev == null){ prev = p.alt; return; } var dlt = p.alt - prev; if(Math.abs(dlt) >= 2){ if(dlt > 0) gain += dlt; prev = p.alt; } });
    var vmax = 0; pts.forEach(function(p){ if(p.vs != null && p.vs > vmax) vmax = p.vs; });
    return {dist: dist, total: row && row.duracao_s ? Number(row.duracao_s) : last.t, moving: mov, vavg: mov ? dist / mov : 0, vmax: vmax,
      hrAvg: row && row.fc_media ? Number(row.fc_media) : (hrs.length ? hrs.reduce(function(a, b){ return a + b; }, 0) / hrs.length : null),
      hrMax: row && row.fc_max ? Number(row.fc_max) : (hrs.length ? Math.max.apply(null, hrs) : null),
      gain: row && row.ganho_elevacao_m != null ? Number(row.ganho_elevacao_m) : gain, kcal: row && row.calorias, carga: row && row.carga,
      cad: row && row.dados_json && row.dados_json.cadencia_media};
  }

  // Parciais: a cada 1 km na corrida, 5 km na bike.
  function splits(pts, mod){
    var step = isRun(mod) ? 1000 : 5000, out = [], startI = 0, next = step;
    for(var i = 1; i < pts.length; i++){
      if(pts[i].d == null) continue;
      var end = i === pts.length - 1;
      if(pts[i].d >= next || end){
        var a = pts[startI], b = pts[i], dd = (b.d || 0) - (a.d || 0), dt = b.t - a.t;
        if(dd < step * 0.25 && end && out.length) break;
        var hr = [], up = 0, pa = null;
        for(var k = startI; k <= i; k++){ if(pts[k].hr > 0) hr.push(pts[k].hr); if(pts[k].alt != null){ if(pa != null && pts[k].alt - pa >= 2){ up += pts[k].alt - pa; pa = pts[k].alt; } else if(pa == null || pa - pts[k].alt >= 2) pa = pts[k].alt; } }
        out.push({n: out.length + 1, dist: dd, time: dt, v: dt ? dd / dt : 0, hr: hr.length ? hr.reduce(function(x, y){ return x + y; }, 0) / hr.length : null, up: up, partial: end && dd < step * 0.95});
        startI = i; next += step;
      }
    }
    return out;
  }

  // Melhor tempo para cobrir uma distancia (corrida) ou maior media em uma duracao (bike).
  function bestDistance(pts, meters){
    var best = null, j = 0;
    for(var i = 0; i < pts.length; i++){
      if(pts[i].d == null) continue;
      while(j < pts.length && (pts[j].d == null || pts[j].d - pts[i].d < meters)) j++;
      if(j >= pts.length) break;
      var t = pts[j].t - pts[i].t;
      if(best == null || t < best) best = t;
    }
    return best;
  }
  function bestDuration(pts, secs){
    var best = null, j = 0;
    for(var i = 0; i < pts.length; i++){
      if(pts[i].d == null) continue;
      while(j < pts.length && (pts[j].t - pts[i].t < secs)) j++;
      if(j >= pts.length) break;
      if(pts[j].d == null) continue;
      var v = (pts[j].d - pts[i].d) / (pts[j].t - pts[i].t);
      if(best == null || v > best) best = v;
    }
    return best;
  }

  function hrRef(){
    if(state.fcMaxRef) return Number(state.fcMaxRef);
    var m = 0; rows().forEach(function(r){ if(Number(r.fc_max) > m) m = Number(r.fc_max); });
    return m || null;
  }
  function zones(pts, ref){
    var lim = [0.6, 0.7, 0.8, 0.9], z = [0, 0, 0, 0, 0], tot = 0;
    for(var i = 1; i < pts.length; i++){
      var h = pts[i].hr, dt = pts[i].t - pts[i - 1].t;
      if(!(h > 0) || dt > 30) continue;
      var k = 0; while(k < 4 && h >= ref * lim[k]) k++;
      z[k] += dt; tot += dt;
    }
    return {z: z, tot: tot};
  }
  // Deriva cardiaca: relacao velocidade/FC na 1a metade x 2a metade (ignora os 10% iniciais).
  function drift(pts){
    var use = pts.filter(function(p){ return p.hr > 0 && p.vs != null && p.vs > 0.8; });
    if(use.length < 40 || (use[use.length - 1].t - use[0].t) < 20 * 60) return null;
    use = use.slice(Math.floor(use.length * 0.1));
    var half = Math.floor(use.length / 2);
    function ef(arr){ var v = 0, h = 0; arr.forEach(function(p){ v += p.vs; h += p.hr; }); return (v / arr.length) / (h / arr.length); }
    var a = ef(use.slice(0, half)), b = ef(use.slice(half));
    return (a - b) / a * 100;
  }

  // ---------- tela ----------
  function ensureLeaflet(){
    if(window.L) return Promise.resolve(window.L);
    return new Promise(function(ok, fail){
      if(!document.querySelector('link[data-leaflet]')){
        var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = LEAFLET_CSS; l.setAttribute('data-leaflet', '1'); document.head.appendChild(l);
      }
      var s = document.createElement('script'); s.src = LEAFLET_JS; s.async = true;
      s.onload = function(){ window.L ? ok(window.L) : fail(new Error('Leaflet')); };
      s.onerror = function(){ fail(new Error('Sem internet para carregar o mapa')); };
      document.head.appendChild(s);
    });
  }

  function overlay(){
    var el = document.getElementById('analiseOverlay');
    if(!el){
      el = document.createElement('div'); el.id = 'analiseOverlay'; el.className = 'an-overlay hidden';
      el.innerHTML = '<div class="an-top"><button type="button" class="an-back" data-an-close="1">← Voltar</button><strong class="an-title"></strong></div><div class="an-body"></div>';
      document.body.appendChild(el);
    }
    return el;
  }
  function close(){
    var el = overlay(); el.classList.add('hidden'); document.body.classList.remove('an-lock');
    if(map){ try{ map.remove(); }catch(e){} map = null; marker = null; }
    current = null;
  }

  function planMinutes(title){
    var m = String(title || '').match(/(\d+)\s*(?:-\s*(\d+))?\s*min/);
    return m ? Number(m[2] || m[1]) : null;
  }
  function plannedFor(mod, sess){
    var w = (data.plano25 || []).filter(function(x){ return String(x['Sem']) === String(sess && sess.semana); })[0];
    var title = sess && sess.treino;
    var p = planMinutes(title);
    if(sess && sess.modalidade === 'brick' && w) p = null;
    return {min: p, title: title, week: w};
  }

  function history(mod, id){
    return rows().filter(function(r){ return modOf(r) === mod && Number(r.distancia_m) > 0; })
      .map(function(r){
        var mov = Number(r.tempo_movimento_s) >= Number(r.duracao_s || 0) * 0.5 ? Number(r.tempo_movimento_s) : Number(r.duracao_s);
        return {id: String(r.id), data: String(r.data_treino).slice(0, 10), dist: Number(r.distancia_m), mov: mov, v: mov ? Number(r.distancia_m) / mov : 0, hr: r.fc_media != null ? Number(r.fc_media) : null};
      }).sort(function(a, b){ return b.data.localeCompare(a.data); }).slice(0, 6);
  }

  async function open(id, sess){
    var row = rowById(id), mod = row ? modOf(row) : null, el = overlay();
    current = {id: id, sess: sess, mod: mod, row: row};
    el.querySelector('.an-title').textContent = (sess && sess.treino) || (row && row.nome) || 'Treino';
    el.querySelector('.an-body').innerHTML = '<div class="card"><p class="muted">Carregando trilha…</p></div>';
    el.classList.remove('hidden'); document.body.classList.add('an-lock'); el.scrollTop = 0;
    var pts;
    try{ pts = await loadTrack(id); }
    catch(e){ el.querySelector('.an-body').innerHTML = '<div class="card warning"><p>' + esc(e.message) + '. Tente de novo com internet.</p></div>'; return; }
    if(!current || current.id !== id) return;
    current.pts = pts;
    render(pts, row, mod, sess);
  }

  function kpi(label, value, sub){ return '<div class="an-kpi"><span>' + label + '</span><strong>' + value + '</strong>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>'; }

  function render(pts, row, mod, sess){
    var el = overlay(), st = stats(pts, row), body = el.querySelector('.an-body');
    var hasGps = pts.some(function(p){ return p.lat != null; });
    var sp = splits(pts, mod), ref = hrRef(), zn = ref ? zones(pts, ref) : null, dr = drift(pts);
    var plan = plannedFor(mod, sess), hist = history(mod, row && row.id);
    var html = '';
    html += '<div class="an-date">' + esc(fmtDate(row ? row.inicio : '')) + (row && row.dados_json && row.dados_json.dispositivo ? ' • ' + esc(row.dados_json.dispositivo) : '') + '</div>';
    if(hasGps){
      html += '<div class="an-mapwrap"><div id="anMap" class="an-map"></div><div class="an-chips">' +
        ['ritmo', 'fc', 'altitude'].map(function(m){ return '<button type="button" class="an-chip' + (m === colorMode ? ' on' : '') + '" data-an-color="' + m + '">' + (m === 'ritmo' ? (isRun(mod) ? 'Ritmo' : 'Velocidade') : m === 'fc' ? 'FC' : 'Altitude') + '</button>'; }).join('') +
        '</div><div class="an-legend" id="anLegend"></div></div>';
    }
    // grafico logo abaixo do mapa: tocar no grafico mostra o ponto no mapa
    html += '<div class="card an-chartcard"><div class="an-readout" id="anReadout">Toque no gráfico para ver cada ponto' + (hasGps ? ' no mapa' : '') + '.</div><div id="anChart" class="an-chart"></div>' +
      '<div class="an-keys"><span class="k-alt">Altitude</span><span class="k-v">' + (isRun(mod) ? 'Ritmo' : 'Velocidade') + '</span><span class="k-hr">FC</span></div></div>';
    // resumo
    html += '<div class="an-kpis">' +
      kpi('Distância', nf(st.dist / 1000, 2) + ' km') +
      kpi('Tempo em movimento', clock(st.moving), st.total > st.moving + 60 ? 'total ' + clock(st.total) : '') +
      kpi(isRun(mod) ? 'Ritmo médio' : 'Velocidade média', vTxt(mod, st.vavg), isRun(mod) ? '' : 'máx ' + speedTxt(st.vmax)) +
      kpi('FC média', st.hrAvg ? Math.round(st.hrAvg) + ' bpm' : '–', st.hrMax ? 'máx ' + Math.round(st.hrMax) + ' bpm' : '') +
      kpi('Ganho de elevação', Math.round(st.gain || 0) + ' m') +
      kpi('Calorias', st.kcal ? Math.round(st.kcal) + ' kcal' : '–', st.carga ? 'carga ' + Math.round(st.carga) : '') +
      '</div>';
    // plano
    var planHtml = '';
    if(plan.min){
      var pct = Math.round(st.moving / 60 / plan.min * 100);
      var cls = pct >= 90 ? 'ok' : pct >= 70 ? 'warn' : 'danger';
      planHtml += '<div class="an-plan ' + cls + '"><div><span>Planejado</span><strong>' + plan.min + ' min</strong></div><div><span>Feito</span><strong>' + Math.round(st.moving / 60) + ' min</strong></div><div><span>Cumprido</span><strong>' + pct + '%</strong></div></div>';
    }
    var knee = sess && sess.dor_joelho;
    if(isRun(mod) && knee != null && knee >= 3) planHtml += '<p class="an-alert">Dor no joelho registrada: ' + knee + '/10. Pela regra do plano, acima de 3 troque a próxima corrida por bike leve ou natação técnica.</p>';
    if(planHtml) html += '<div class="card"><h2>No plano</h2>' + (plan.title ? '<p class="muted">' + esc(plan.title) + '</p>' : '') + planHtml + '</div>';
    // parciais
    if(sp.length){
      var vals = sp.filter(function(s){ return !s.partial; }).map(function(s){ return s.v; });
      var fast = Math.max.apply(null, vals.length ? vals : [0]), slow = Math.min.apply(null, vals.length ? vals : [0]);
      html += '<div class="card"><h2>Parciais por ' + (isRun(mod) ? 'km' : '5 km') + '</h2><div class="an-splits">' +
        '<div class="an-split head"><span>' + (isRun(mod) ? 'Km' : 'Trecho') + '</span><span>' + (isRun(mod) ? 'Ritmo' : 'Velocidade') + '</span><span>FC</span><span>Subida</span></div>' +
        sp.map(function(s){
          var w = fast ? Math.max(8, Math.round(s.v / fast * 100)) : 0;
          var tag = !s.partial && s.v === fast && vals.length > 1 ? ' best' : (!s.partial && s.v === slow && vals.length > 1 ? ' worst' : '');
          return '<div class="an-split' + tag + '"><span>' + (s.partial ? nf(s.dist / 1000, 2) : s.n * (isRun(mod) ? 1 : 5)) + '</span><span><i style="width:' + w + '%"></i><b>' + vTxt(mod, s.v) + '</b></span><span>' + (s.hr ? Math.round(s.hr) : '–') + '</span><span>' + Math.round(s.up) + ' m</span></div>';
        }).join('') + '</div><p class="muted an-foot">Verde: parcial mais rápida. Amarelo: mais lenta.</p></div>';
    }
    // zonas
    if(zn && zn.tot > 60){
      var names = ['Z1 Recuperação', 'Z2 Base aeróbica', 'Z3 Tempo', 'Z4 Limiar', 'Z5 Máximo'], pctOf = [' <60%', ' 60–70%', ' 70–80%', ' 80–90%', ' >90%'];
      html += '<div class="card"><h2>Zonas de FC</h2><div class="an-zones">' + zn.z.map(function(t, i){
        var p = Math.round(t / zn.tot * 100);
        return '<div class="an-zone z' + (i + 1) + '"><span>' + names[i] + '<small>' + pctOf[i] + '</small></span><i><b style="width:' + p + '%"></b></i><strong>' + p + '%</strong><em>' + clock(t) + '</em></div>';
      }).join('') + '</div><p class="muted an-foot">Referência: FC máx ' + Math.round(ref) + ' bpm' + (state.fcMaxRef ? '' : ' (maior valor registrado pelo relógio)') + '. <button type="button" class="an-link" data-an-fcmax="1">ajustar</button></p></div>';
    }
    // deriva + melhores esforcos
    var extra = '';
    if(dr != null){
      var dcls = dr < 5 ? 'ok' : dr < 10 ? 'warn' : 'danger';
      var dmsg = dr < 5 ? 'Base aeróbica segurando bem o ritmo até o fim.' : dr < 10 ? 'Alguma fadiga na segunda metade. Normal em treino longo ou calor.' : 'A FC subiu bem mais que o ritmo: cansaço, calor ou pouca hidratação. Vale um treino mais leve na sequência.';
      extra += '<div class="an-insight ' + dcls + '"><strong>Deriva cardíaca: ' + nf(dr, 1) + '%</strong><span>' + dmsg + '</span></div>';
    }
    var bests = [];
    if(isRun(mod)){
      [[1000, '1 km'], [5000, '5 km'], [10000, '10 km']].forEach(function(b){ var t = bestDistance(pts, b[0]); if(t) bests.push([b[1], clock(t), paceTxt(b[0] / t)]); });
    }else{
      [[300, '5 min'], [1200, '20 min'], [3600, '60 min']].forEach(function(b){ var v = bestDuration(pts, b[0]); if(v) bests.push([b[1], speedTxt(v), '']); });
    }
    if(bests.length) extra += '<div class="an-bests">' + bests.map(function(b){ return '<div><span>' + b[0] + '</span><strong>' + b[1] + '</strong>' + (b[2] ? '<small>' + b[2] + '</small>' : '') + '</div>'; }).join('') + '</div>';
    if(extra) html += '<div class="card"><h2>Esforço e resistência</h2>' + extra + '</div>';
    // historico
    if(hist.length > 1){
      var others = hist.filter(function(h){ return h.id !== String(row && row.id); });
      var avgV = others.length ? others.reduce(function(a, h){ return a + h.v; }, 0) / others.length : null;
      var diff = avgV ? (st.vavg - avgV) / avgV * 100 : null;
      html += '<div class="card"><h2>Comparação com os anteriores</h2>' +
        (diff != null ? '<p class="an-trend ' + (diff >= 0 ? 'up' : 'down') + '">' + (diff >= 0 ? '▲ ' : '▼ ') + nf(Math.abs(diff), 1) + '% ' + (diff >= 0 ? 'mais rápido' : 'mais lento') + (others.length === 1 ? ' que o treino anterior' : ' que a média dos ' + others.length + ' anteriores') + '</p>' : '') +
        '<div class="an-hist">' + hist.map(function(h){
          var me = h.id === String(row && row.id);
          return '<div class="' + (me ? 'me' : '') + '"><span>' + h.data.slice(8, 10) + '/' + h.data.slice(5, 7) + '</span><span>' + nf(h.dist / 1000, 1) + ' km</span><span>' + vTxt(mod, h.v) + '</span><span>' + (h.hr ? Math.round(h.hr) + ' bpm' : '–') + '</span></div>';
        }).join('') + '</div></div>';
    }
    body.innerHTML = html;
    drawChart(pts, mod);
    if(hasGps) drawMap(pts, mod);
  }

  // ---------- grafico ----------
  function drawChart(pts, mod){
    var box = document.getElementById('anChart'); if(!box) return;
    var W = 360, H = 170, pl = 6, pr = 6, pt = 10, pb = 18;
    var tmax = pts[pts.length - 1].t || 1;
    function X(t){ return pl + t / tmax * (W - pl - pr); }
    function series(key){ var a = pts.filter(function(p){ return p[key] != null; }); if(!a.length) return null; var v = a.map(function(p){ return p[key]; }); return {a: a, min: Math.min.apply(null, v), max: Math.max.apply(null, v)}; }
    function Y(v, s, lo, hi){ var r = (s.max - s.min) || 1; return pt + (hi - (v - s.min) / r * (hi - lo)) * (H - pt - pb); }
    var out = '';
    var alt = series('alt'), vs = series('vs'), hr = series('hr');
    if(alt){
      var d = 'M' + X(alt.a[0].t) + ' ' + (H - pb) + alt.a.map(function(p){ return ' L' + X(p.t).toFixed(1) + ' ' + Y(p.alt, alt, 0, 0.45).toFixed(1); }).join('') + ' L' + X(alt.a[alt.a.length - 1].t) + ' ' + (H - pb) + ' Z';
      out += '<path d="' + d + '" fill="rgba(148,163,184,.18)" stroke="rgba(148,163,184,.4)" stroke-width="1"/>';
    }
    if(vs){
      // na corrida o ritmo e desenhado como velocidade (mais alto = mais rapido)
      vs.max = Math.min(vs.max, isRun(mod) ? 6.5 : 18); vs.min = Math.max(0, vs.min);
      out += '<polyline fill="none" stroke="#38bdf8" stroke-width="1.6" points="' + vs.a.map(function(p){ return X(p.t).toFixed(1) + ',' + Y(Math.min(p.vs, vs.max), vs, 0, 1).toFixed(1); }).join(' ') + '"/>';
    }
    if(hr){
      out += '<polyline fill="none" stroke="#fb7185" stroke-width="1.4" points="' + hr.a.map(function(p){ return X(p.t).toFixed(1) + ',' + Y(p.hr, hr, 0, 1).toFixed(1); }).join(' ') + '"/>';
    }
    for(var m = 0; m <= 4; m++){ var tt = tmax * m / 4; out += '<text x="' + X(tt) + '" y="' + (H - 4) + '" text-anchor="' + (m === 0 ? 'start' : m === 4 ? 'end' : 'middle') + '" font-size="9" fill="#94a3b8">' + clock(tt) + '</text>'; }
    out += '<line id="anCursor" x1="0" x2="0" y1="' + pt + '" y2="' + (H - pb) + '" stroke="#e2e8f0" stroke-width="1" opacity="0"/>';
    box.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' + out + '</svg>';
    var svg = box.querySelector('svg');
    function pick(ev){
      var r = svg.getBoundingClientRect(), cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
      var t = (cx / r.width * W - pl) / (W - pl - pr) * tmax;
      var best = 0; for(var i = 1; i < pts.length; i++) if(Math.abs(pts[i].t - t) < Math.abs(pts[best].t - t)) best = i;
      show(best);
    }
    function show(i){
      var p = pts[i], cur = document.getElementById('anCursor');
      if(cur){ cur.setAttribute('x1', X(p.t)); cur.setAttribute('x2', X(p.t)); cur.setAttribute('opacity', '.8'); }
      var ro = document.getElementById('anReadout');
      if(ro) ro.innerHTML = '<b>' + clock(p.t) + '</b>' + (p.d != null ? ' • ' + nf(p.d / 1000, 2) + ' km' : '') + (p.vs != null ? ' • ' + vTxt(mod, p.vs) : '') + (p.hr ? ' • <span class="c-hr">' + Math.round(p.hr) + ' bpm</span>' : '') + (p.alt != null ? ' • ' + Math.round(p.alt) + ' m' : '');
      if(map && marker && p.lat != null){ marker.setLatLng([p.lat, p.lng]); marker.setStyle({opacity: 1, fillOpacity: 1}); }
    }
    svg.addEventListener('mousemove', pick);
    svg.addEventListener('touchstart', pick, {passive: true});
    svg.addEventListener('touchmove', pick, {passive: true});
  }

  // ---------- mapa ----------
  var PALETTE = ['#22d3ee', '#34d399', '#facc15', '#fb923c', '#f43f5e'];
  function valueOf(p, mode){ return mode === 'fc' ? p.hr : mode === 'altitude' ? p.alt : p.vs; }
  async function drawMap(pts, mod){
    var L;
    try{ L = await ensureLeaflet(); }
    catch(e){ var m0 = document.getElementById('anMap'); if(m0) m0.innerHTML = '<p class="an-nomap">' + esc(e.message) + '</p>'; return; }
    var el = document.getElementById('anMap'); if(!el || !current) return;
    if(map){ try{ map.remove(); }catch(e){} }
    map = L.map(el, {zoomControl: false, attributionControl: true});
    // Fundo: OpenStreetMap (gratuito, sem chave). A CARTO passou a exigir chave de API.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, className: 'an-tiles', attribution: '© OpenStreetMap'}).addTo(map);
    L.control.zoom({position: 'bottomright'}).addTo(map);
    var gps = pts.filter(function(p){ return p.lat != null && p.lng != null; });
    var line = L.polyline(gps.map(function(p){ return [p.lat, p.lng]; }));
    map.fitBounds(line.getBounds(), {padding: [24, 24]});
    current.layer = L.layerGroup().addTo(map);
    paint(L, gps, mod);
    L.circleMarker([gps[0].lat, gps[0].lng], {radius: 6, color: '#fff', weight: 2, fillColor: '#22c55e', fillOpacity: 1}).addTo(map).bindTooltip('Início');
    L.circleMarker([gps[gps.length - 1].lat, gps[gps.length - 1].lng], {radius: 6, color: '#fff', weight: 2, fillColor: '#f43f5e', fillOpacity: 1}).addTo(map).bindTooltip('Fim');
    // marcadores de km
    var step = isRun(mod) ? 1000 : 5000, nextKm = step;
    gps.forEach(function(p){ if(p.d != null && p.d >= nextKm){ L.marker([p.lat, p.lng], {icon: L.divIcon({className: 'an-km', html: String(Math.round(nextKm / 1000)), iconSize: [20, 20]})}).addTo(current.layer); nextKm += step; } });
    marker = L.circleMarker([gps[0].lat, gps[0].lng], {radius: 7, color: '#fff', weight: 2, fillColor: '#38bdf8', fillOpacity: 0, opacity: 0}).addTo(map);
    setTimeout(function(){ try{ map.invalidateSize(); }catch(e){} }, 150);
  }
  function paint(L, gps, mod){
    if(current.paint) current.paint.remove();
    var vals = gps.map(function(p){ return valueOf(p, colorMode); }).filter(function(v){ return v != null; }).sort(function(a, b){ return a - b; });
    var grp = L.layerGroup().addTo(map); current.paint = grp;
    var leg = document.getElementById('anLegend');
    if(!vals.length){ L.polyline(gps.map(function(p){ return [p.lat, p.lng]; }), {color: '#38bdf8', weight: 4}).addTo(grp); if(leg) leg.innerHTML = ''; return; }
    var q = [0.2, 0.4, 0.6, 0.8].map(function(f){ return vals[Math.floor(f * (vals.length - 1))]; });
    function cls(v){ if(v == null) return 0; var k = 0; while(k < 4 && v > q[k]) k++; return colorMode === 'ritmo' ? k : k; }
    var CH = 4;
    for(var i = 0; i < gps.length - 1; i += CH){
      var seg = gps.slice(i, Math.min(gps.length, i + CH + 1)), vv = seg.map(function(p){ return valueOf(p, colorMode); }).filter(function(v){ return v != null; });
      var avg = vv.length ? vv.reduce(function(a, b){ return a + b; }, 0) / vv.length : null;
      L.polyline(seg.map(function(p){ return [p.lat, p.lng]; }), {color: PALETTE[cls(avg)], weight: 5, opacity: .95, lineCap: 'round'}).addTo(grp);
    }
    if(leg){
      function lab(v){ return colorMode === 'fc' ? Math.round(v) + ' bpm' : colorMode === 'altitude' ? Math.round(v) + ' m' : vTxt(mod, v); }
      leg.innerHTML = '<span>' + (colorMode === 'ritmo' ? 'mais lento' : 'baixo') + '</span>' + PALETTE.map(function(c){ return '<i style="background:' + c + '"></i>'; }).join('') + '<span>' + (colorMode === 'ritmo' ? 'mais rápido' : 'alto') + '</span><small>' + lab(vals[0]) + ' – ' + lab(vals[vals.length - 1]) + '</small>';
    }
  }

  // ---------- botoes no checklist ----------
  function decorate(){
    document.querySelectorAll('#checklist .sess-box[data-sess-task]').forEach(function(box){
      var s = state.sessions[box.getAttribute('data-sess-task')];
      var rel = s && s.dados_json && Array.isArray(s.dados_json.relogio) ? s.dados_json.relogio : [];
      var withTrack = rel.filter(function(a){ return trackIds[a.id]; });
      var old = box.querySelector('.an-open-row'); if(old) old.remove();
      if(!withTrack.length) return;
      var row = document.createElement('div'); row.className = 'an-open-row';
      row.innerHTML = withTrack.map(function(a){
        var label = /swim/i.test(a.tipo) ? 'Natação' : /ride|bike/i.test(a.tipo) ? 'Bike' : 'Corrida';
        return '<button type="button" class="an-open" data-an-open="' + esc(a.id) + '" data-an-task="' + esc(box.getAttribute('data-sess-task')) + '">🗺️ Mapa e análise' + (withTrack.length > 1 ? ' • ' + label : '') + '</button>';
      }).join('');
      var buttons = box.querySelector('.sess-buttons');
      box.insertBefore(row, buttons || null);
    });
  }

  document.addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-an-open],[data-an-close],[data-an-color],[data-an-fcmax]') : null;
    if(!t) return;
    if(t.hasAttribute('data-an-open')){ open(t.getAttribute('data-an-open'), state.sessions[t.getAttribute('data-an-task')]); return; }
    if(t.hasAttribute('data-an-close')){ close(); return; }
    if(t.hasAttribute('data-an-color')){
      colorMode = t.getAttribute('data-an-color');
      document.querySelectorAll('.an-chip').forEach(function(c){ c.classList.toggle('on', c === t); });
      if(window.L && map && current && current.pts) paint(window.L, current.pts.filter(function(p){ return p.lat != null && p.lng != null; }), current.mod);
      return;
    }
    if(t.hasAttribute('data-an-fcmax')){
      var v = window.prompt('Sua FC máxima de referência (bpm). Deixe vazio para usar o maior valor registrado pelo relógio.', state.fcMaxRef || '');
      if(v === null) return;
      var n = Number(String(v).replace(',', '.'));
      if(String(v).trim() === '') delete state.fcMaxRef; else if(n > 120 && n < 230) state.fcMaxRef = Math.round(n); else return;
      save();
      if(current && current.pts) render(current.pts, current.row, current.mod, current.sess);
    }
  });
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && current) close(); });

  function addStyles(){
    if(document.getElementById('analise-styles')) return;
    var st = document.createElement('style'); st.id = 'analise-styles';
    st.textContent =
      'body.an-lock{overflow:hidden}' +
      '.an-overlay{position:fixed;inset:0;z-index:60;background:#0b1220;overflow-y:auto;-webkit-overflow-scrolling:touch}.an-overlay.hidden{display:none}' +
      '.an-top{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;padding:12px 16px;background:rgba(11,18,32,.95);backdrop-filter:blur(12px);border-bottom:1px solid rgba(255,255,255,.08)}' +
      '.an-top strong{font-size:.98rem;line-height:1.25}.an-back{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#e0f2fe;border-radius:999px;padding:8px 12px;font-weight:900;flex:0 0 auto}' +
      '.an-body{max-width:920px;margin:0 auto;padding:12px 16px 40px}.an-date{color:var(--muted);font-size:.84rem;margin:2px 0 10px;text-transform:capitalize}' +
      '.an-tiles{filter:invert(1) hue-rotate(200deg) brightness(.85) contrast(.9) saturate(.5)}' +
      '.an-mapwrap{position:relative;margin:0 -16px 14px;}.an-map{height:340px;background:#111827}.an-nomap{padding:24px;color:#94a3b8;text-align:center}' +
      '.an-chips{position:absolute;top:10px;left:12px;z-index:500;display:flex;gap:6px}.an-chip{border:1px solid rgba(255,255,255,.18);background:rgba(11,18,32,.85);color:#cbd5e1;border-radius:999px;padding:6px 10px;font-size:.76rem;font-weight:900}.an-chip.on{background:#38bdf8;color:#04111f;border-color:#38bdf8}' +
      '.an-legend{display:flex;align-items:center;gap:4px;flex-wrap:wrap;padding:8px 16px 0;font-size:.74rem;color:#94a3b8}.an-legend i{width:22px;height:6px;border-radius:3px;display:inline-block}.an-legend small{width:100%;margin-top:2px}' +
      '.an-km{background:#0b1220;border:2px solid #e2e8f0;border-radius:50%;color:#e2e8f0;font-size:10px;font-weight:900;display:grid!important;place-items:center}' +
      '.an-kpis{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-bottom:14px}.an-kpi{background:rgba(20,28,47,.92);border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:12px}' +
      '.an-kpi span{display:block;color:var(--muted);font-size:.76rem;font-weight:800}.an-kpi strong{display:block;font-size:1.3rem;margin-top:4px}.an-kpi small{display:block;color:#94a3b8;font-size:.74rem;margin-top:2px}' +
      '.an-plan{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px;padding:10px;border-radius:14px}.an-plan span{display:block;font-size:.72rem;color:var(--muted)}.an-plan strong{font-size:1.1rem}' +
      '.an-plan.ok{background:rgba(52,211,153,.1)}.an-plan.warn{background:rgba(251,191,36,.1)}.an-plan.danger{background:rgba(251,113,133,.1)}' +
      '.an-alert{margin-top:10px;color:#fde68a;font-weight:800;font-size:.88rem;line-height:1.4}' +
      '.an-chartcard{margin-top:-6px}.an-readout{font-size:.84rem;color:#cbd5e1;min-height:20px;margin-bottom:6px}.an-readout .c-hr{color:#fb7185}.an-chart svg{width:100%;height:180px;display:block;touch-action:pan-y}' +
      '.an-keys{display:flex;gap:14px;font-size:.74rem;color:#94a3b8;margin-top:4px}.an-keys span:before{content:"";display:inline-block;width:14px;height:3px;border-radius:2px;margin-right:5px;vertical-align:middle}.k-alt:before{background:#64748b}.k-v:before{background:#38bdf8}.k-hr:before{background:#fb7185}' +
      '.an-splits{display:grid;gap:4px;font-size:.84rem}.an-split{display:grid;grid-template-columns:44px 1fr 50px 56px;gap:8px;align-items:center;padding:6px 4px;border-radius:10px}.an-split.head{color:var(--muted);font-size:.72rem;font-weight:800}' +
      '.an-split span:nth-child(2){position:relative;height:22px;display:flex;align-items:center}.an-split i{position:absolute;left:0;top:3px;bottom:3px;border-radius:6px;background:rgba(56,189,248,.22)}.an-split b{position:relative;padding-left:8px}' +
      '.an-split.best i{background:rgba(52,211,153,.35)}.an-split.worst i{background:rgba(251,191,36,.3)}.an-foot{font-size:.78rem;margin-top:8px}' +
      '.an-zones{display:grid;gap:8px}.an-zone{display:grid;grid-template-columns:112px 1fr 40px 52px;gap:8px;align-items:center;font-size:.8rem}.an-zone span small{display:block;color:#94a3b8;font-size:.7rem}.an-zone i{height:10px;background:rgba(148,163,184,.15);border-radius:5px;overflow:hidden;display:block}.an-zone i b{display:block;height:100%;border-radius:5px}' +
      '.an-zone.z1 i b{background:#94a3b8}.an-zone.z2 i b{background:#22d3ee}.an-zone.z3 i b{background:#34d399}.an-zone.z4 i b{background:#fb923c}.an-zone.z5 i b{background:#f43f5e}.an-zone em{color:#94a3b8;font-style:normal;text-align:right}' +
      '.an-link{border:0;background:none;color:#7dd3fc;font-weight:800;padding:0}' +
      '.an-insight{padding:12px;border-radius:14px;margin-bottom:10px;line-height:1.4}.an-insight strong{display:block}.an-insight span{font-size:.86rem}.an-insight.ok{background:rgba(52,211,153,.1);color:#bbf7d0}.an-insight.warn{background:rgba(251,191,36,.1);color:#fde68a}.an-insight.danger{background:rgba(251,113,133,.1);color:#fecdd3}' +
      '.an-bests{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.an-bests div{background:rgba(255,255,255,.04);border-radius:14px;padding:10px}.an-bests span{display:block;font-size:.74rem;color:var(--muted)}.an-bests strong{display:block;font-size:1.05rem}.an-bests small{color:#94a3b8;font-size:.72rem}' +
      '.an-trend{font-weight:900;margin:4px 0 10px}.an-trend.up{color:#34d399}.an-trend.down{color:#fbbf24}' +
      '.an-hist{display:grid;gap:4px;font-size:.84rem}.an-hist div{display:grid;grid-template-columns:52px 1fr 1fr 64px;gap:8px;padding:7px 8px;border-radius:10px;background:rgba(255,255,255,.03)}.an-hist div.me{background:rgba(56,189,248,.14);font-weight:900}' +
      '.an-open-row{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px}.an-open{border:1px solid rgba(52,211,153,.35);background:rgba(52,211,153,.12);color:#bbf7d0;border-radius:12px;padding:9px 12px;font-weight:900;font-size:.84rem}' +
      '@media(min-width:740px){.an-kpis{grid-template-columns:repeat(3,1fr)}.an-mapwrap{margin:0 0 14px}.an-map{height:420px;border-radius:18px;overflow:hidden}}';
    document.head.appendChild(st);
  }

  // redesenha os botoes sempre que o checklist muda
  var orig = renderChecklist;
  renderChecklist = function(){ var r = orig.apply(this, arguments); try{ decorate(); }catch(e){} return r; };
  window.addEventListener('tri-relogio-aplicado', function(){ try{ decorate(); }catch(e){} });

  addStyles();
  window.TRI_ANALISE = {open: open, close: close};
  var tries = 0;
  (function wait(){
    if(client() || tries > 20){ setTimeout(loadTrackIds, 1800); return; }
    tries++; setTimeout(wait, 500);
  })();
  setInterval(loadTrackIds, 5 * 60 * 1000);
})();
