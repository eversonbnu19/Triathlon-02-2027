// v29 - Posts para o Instagram: tres modelos, em feed (4:5, 1080x1350) e story (9:16, 1080x1920).
//   1. Contagem regressiva: "Faltam N dias" para o GP Triathlon Penha + percurso ao fundo + numeros.
//   2. Resumo da semana: treinos feitos x faltando e feito x planejado por modalidade.
//   3. Ficha tecnica: percurso, numeros, altimetria e zonas de FC (corrida e bike com GPS).
// No story o desenho do feed fica centralizado: as faixas que o Instagram cobre (topo e rodape)
// recebem so o fundo.
(function(){
  if(!window.TRAINING_DATA) return;

  var W = 1080, FEED_H = 1350, STORY_H = 1920;
  var RACE = new Date(2027, 1, 14);
  var FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  var MOD = {corrida: 'Corrida', bike: 'Bike', natacao: 'Natação', brick: 'Brick', forca: 'Academia', prova: 'Prova', outro: 'Treino'};
  var MOD_COLOR = {natacao: '#22d3ee', bike: '#fbbf24', corrida: '#fb7185', forca: '#a78bfa'};
  var tracks = {}, sheet = null, ctxData = null, model = 'contagem', format = 'feed';

  function client(){ try{ return (cloudReady && supabaseClient) ? supabaseClient : null; }catch(e){ return null; } }
  function nf(n, d){ return Number(n).toLocaleString('pt-BR', {minimumFractionDigits: d || 0, maximumFractionDigits: d || 0}); }
  function clock(sec){ sec = Math.round(sec); var m = Math.floor(sec / 60), s = sec % 60; return m + ':' + String(s).padStart(2, '0'); }
  function dur(min){ var m = Math.round(min || 0); return m >= 60 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') : m + ' min'; }
  function daysToRace(){ var t = new Date(); t.setHours(0, 0, 0, 0); return Math.max(0, Math.ceil((RACE - t) / 86400000)); }
  function dm(iso){ var p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
  function weekdayLong(iso){ var d = new Date(String(iso).slice(0, 10) + 'T12:00:00'); if(isNaN(d)) return ''; var s = d.toLocaleDateString('pt-BR', {weekday: 'long'}); return s.charAt(0).toUpperCase() + s.slice(1); }
  function relRows(){ return (window.TRI_RELOGIO && window.TRI_RELOGIO.rows()) || []; }
  function rowById(id){ return relRows().filter(function(r){ return String(r.id) === String(id); })[0] || null; }
  function hrRef(){ if(state.fcMaxRef) return Number(state.fcMaxRef); var m = 0; relRows().forEach(function(r){ if(Number(r.fc_max) > m) m = Number(r.fc_max); }); return m || null; }
  function localDay(iso){ var t = new Date(iso); return isNaN(t) ? '' : t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }

  // ---------- dados ----------
  function sessionData(taskId){
    var s = state.sessions[taskId];
    if(!s) return null;
    var rel = (s.dados_json && Array.isArray(s.dados_json.relogio)) ? s.dados_json.relogio : [];
    var rows = rel.map(function(a){ return rowById(a.id); }).filter(Boolean);
    var gps = rows.filter(function(r){ return /run|ride/i.test(r.tipo || ''); })[0] || null;
    var p = s.dados_json && s.dados_json.partes;
    var fcs = rel.map(function(a){ return Number(a.fc_media); }).filter(function(v){ return v > 0; });
    if(!fcs.length && p) Object.keys(p).forEach(function(l){ if(p[l].fc > 0) fcs.push(Number(p[l].fc)); });
    var fcMax = rows.reduce(function(m, r){ return Math.max(m, Number(r.fc_max) || 0); }, 0) || null;
    var start = gps && gps.dados_json && gps.dados_json.inicio_local ? String(gps.dados_json.inicio_local).slice(11, 16) : '';
    return {task: taskId, mod: s.modalidade, title: s.treino || MOD[s.modalidade] || 'Treino', data: s.data_treino, start: start,
      semana: s.semana, km: Number(s.distancia_km) || 0, min: Number(s.duracao_min) || 0,
      fc: fcs.length ? Math.round(fcs.reduce(function(a, b){ return a + b; }, 0) / fcs.length) : null, fcMax: fcMax,
      gain: gps && gps.ganho_elevacao_m != null ? Math.round(Number(gps.ganho_elevacao_m)) : null,
      kcal: rows.reduce(function(n, r){ return n + (Number(r.calorias) || 0); }, 0) || null,
      trackId: gps ? String(gps.id) : null, partes: p || null, cargas: s.modalidade === 'forca' ? topLoads(p, s.data_treino) : null};
  }
  function topLoads(partes, data){
    var dates = {};
    if(partes) Object.keys(partes).forEach(function(l){ dates[String(partes[l].data).slice(0, 10)] = true; });
    else if(data) dates[String(data).slice(0, 10)] = true;
    var best = {}, h = state.exerciseHistory || {};
    Object.keys(h).forEach(function(k){
      (h[k] || []).forEach(function(r){
        if(!r || r.peso_kg == null || r.peso_kg === '') return;
        var dd = (r.dados_json && r.dados_json.data_treino) || localDay(r.created_at);
        if(!dates[dd]) return;
        var kg = Number(r.peso_kg);
        if(!best[k] || kg > best[k].kg) best[k] = {nome: r.exercicio || k, kg: kg};
      });
    });
    return Object.keys(best).map(function(k){ return best[k]; }).sort(function(a, b){ return b.kg - a.kg; }).slice(0, 4);
  }

  function weekData(wi){
    var w = data.plano25[wi];
    if(!w) return null;
    var tasks = weekTasks(w), done = 0, mins = {corrida: 0, bike: 0, natacao: 0, forca: 0}, total = 0;
    var items = tasks.map(function(t){
      var s = state.sessions[t.id], ok = !!state.done[t.id];
      if(ok) done++;
      var line = '';
      if(s){
        var x = s.dados_json || {};
        if(s.modalidade === 'brick'){ mins.bike += Number(x.bike_min) || 0; mins.corrida += Number(x.corrida_min) || 0; }
        else if(mins[s.modalidade] !== undefined) mins[s.modalidade] += Number(s.duracao_min) || 0;
        total += Number(s.duracao_min) || 0;
        if(x.partes) line = Object.keys(x.partes).sort().map(function(l){ return l + ' ' + dm(x.partes[l].data); }).join(' • ') + ' • ' + dur(s.duracao_min);
        else line = [dm(s.data_treino), s.distancia_km ? (s.modalidade === 'natacao' ? nf(s.distancia_km * 1000) + ' m' : nf(s.distancia_km, 2) + ' km') : '', s.duracao_min ? dur(s.duracao_min) : ''].filter(Boolean).join(' • ');
      }else line = (t.optional ? 'opcional • ' : '') + (ok ? 'feito' : 'não feito');
      return {title: t.title, ok: ok, line: line};
    });
    var ini = new Date(w['Início'] + 'T12:00:00'), fim = new Date(ini.getTime() + 6 * 86400000);
    function d(x){ return x.toLocaleDateString('pt-BR', {day: 'numeric', month: 'long'}); }
    var range = ini.getMonth() === fim.getMonth() ? ini.getDate() + ' a ' + d(fim) : d(ini) + ' a ' + d(fim);
    return {wi: wi, semana: w['Sem'], etapa: w['Etapa'], range: range, items: items, done: done, count: tasks.length,
      total: total, plan: Number(w['Total min']) || 0,
      mods: [['Natação', mins.natacao, Number(w['Swim min']) || 0, MOD_COLOR.natacao], ['Bike', mins.bike, Number(w['Bike min']) || 0, MOD_COLOR.bike],
        ['Corrida', mins.corrida, Number(w['Run min']) || 0, MOD_COLOR.corrida], ['Força', mins.forca, Number(w['Força min']) || 0, MOD_COLOR.forca]]};
  }

  async function loadTrack(id){
    if(!id) return null;
    if(tracks[id]) return tracks[id];
    var c = client(); if(!c) return null;
    try{
      var r = await c.from('atividades_trilha').select('pontos').eq('id', id).limit(1);
      if(r.error || !r.data || !r.data[0]) return null;
      var p = r.data[0].pontos, pts = [];
      for(var i = 0; i < (p.t || []).length; i++) pts.push({t: p.t[i], d: p.d ? p.d[i] : null, lat: p.lat ? p.lat[i] : null, lng: p.lng ? p.lng[i] : null, alt: p.alt ? p.alt[i] : null, hr: p.hr ? p.hr[i] : null});
      return (tracks[id] = pts);
    }catch(e){ return null; }
  }

  // ---------- desenho ----------
  function txt(c, s, x, y, size, color, weight, align, maxW){
    var sz = size;
    c.textAlign = align || 'left'; c.fillStyle = color;
    do { c.font = (weight || 800) + ' ' + sz + 'px ' + FONT; sz -= 2; } while(maxW && c.measureText(s).width > maxW && sz > 16);
    c.fillText(s, x, y);
  }
  function rr(c, x, y, w, h, r){ r = Math.min(r, h / 2, w / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function route(c, pts, box, o){
    var g = (pts || []).filter(function(p){ return p.lat != null && p.lng != null; });
    if(g.length < 2) return false;
    var l0 = g[0].lat * Math.PI / 180, xs = g.map(function(p){ return p.lng * Math.cos(l0); }), ys = g.map(function(p){ return -p.lat; });
    var mx = Math.min.apply(null, xs), Mx = Math.max.apply(null, xs), my = Math.min.apply(null, ys), My = Math.max.apply(null, ys);
    var sc = Math.min(box.w / ((Mx - mx) || 1e-6), box.h / ((My - my) || 1e-6));
    var ox = box.x + (box.w - (Mx - mx) * sc) / 2, oy = box.y + (box.h - (My - my) * sc) / 2;
    function P(i){ return [ox + (xs[i] - mx) * sc, oy + (ys[i] - my) * sc]; }
    c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
    function path(){ c.beginPath(); var a = P(0); c.moveTo(a[0], a[1]); for(var i = 1; i < g.length; i++){ var b = P(i); c.lineTo(b[0], b[1]); } }
    if(o.glow){ path(); c.strokeStyle = o.glow; c.globalAlpha = .22; c.lineWidth = o.w * 3.4; c.stroke(); c.globalAlpha = 1; }
    path(); c.strokeStyle = o.col; c.lineWidth = o.w; c.stroke();
    if(o.dots !== false) [[P(0), '#22c55e'], [P(g.length - 1), '#f43f5e']].forEach(function(m){ c.beginPath(); c.arc(m[0][0], m[0][1], o.w * 1.5, 0, 7); c.fillStyle = m[1]; c.fill(); c.lineWidth = o.w * .5; c.strokeStyle = '#fff'; c.stroke(); });
    c.restore();
    return true;
  }
  function mainStats(d){
    if(d.mod === 'forca'){
      var out = [];
      if(d.partes) out.push([Object.keys(d.partes).sort().join(' + '), 'treinos']);
      out.push([dur(d.min), 'tempo']);
      if(d.fc) out.push([d.fc + ' bpm', 'FC média']);
      return out;
    }
    var s = [];
    if(d.km) s.push([d.mod === 'natacao' ? nf(d.km * 1000) + ' m' : nf(d.km, 2) + ' km', 'distância']);
    s.push([dur(d.min), 'tempo']);
    if(d.km && d.min){
      if(d.mod === 'corrida') s.push([clock(d.min * 60 / d.km) + '/km', 'ritmo']);
      else if(d.mod === 'natacao') s.push([clock(d.min * 60 / (d.km * 10)) + '/100m', 'ritmo']);
      else s.push([nf(d.km / (d.min / 60), 1) + ' km/h', 'média']);
    }
    if(d.fc) s.push([d.fc + ' bpm', 'FC média']);
    return s.slice(0, 4);
  }
  function grad(c, x0, y0, x1, y1, a, b){ var g = c.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, a); g.addColorStop(1, b); return g; }

  // 1. Contagem regressiva
  function drawContagem(c, d, pts, H, oy){
    c.fillStyle = grad(c, 0, 0, W, H, '#04111f', '#0f2a3d'); c.fillRect(0, 0, W, H);
    var drew = route(c, pts, {x: 120, y: oy + 120, w: 840, h: 820}, {w: 10, col: 'rgba(56,189,248,.35)', dots: false});
    if(!drew) txt(c, (MOD[d.mod] || 'Treino').toUpperCase(), W / 2, oy + 470, 150, 'rgba(56,189,248,.1)', 900, 'center', W - 120);
    var g = c.createLinearGradient(0, oy + 620, 0, oy + FEED_H); g.addColorStop(0, 'rgba(4,17,31,0)'); g.addColorStop(.5, 'rgba(4,17,31,.85)'); g.addColorStop(1, '#04111f');
    c.fillStyle = g; c.fillRect(0, oy + 620, W, H - oy - 620);
    var days = daysToRace();
    txt(c, 'GP TRIATHLON PENHA • 14/02/2027', 80, oy + 110, 30, '#7dd3fc', 900);
    if(days){
      txt(c, 'FALTAM', 80, oy + 560, 44, '#e2e8f0', 900);
      c.font = '900 330px ' + FONT; c.textAlign = 'left'; c.fillStyle = grad(c, 80, oy + 600, 700, oy + 900, '#38bdf8', '#34d399');
      c.fillText(String(days), 62, oy + 860);
      var nw = c.measureText(String(days)).width;
      txt(c, days === 1 ? 'DIA' : 'DIAS', 62 + nw + 30, oy + 860, 90, '#e2e8f0', 900);
    }else txt(c, 'DIA DE PROVA', 80, oy + 840, 140, '#34d399', 900, 'left', W - 160);
    var sem = Number(d.semana) || 0;
    rr(c, 80, oy + 930, W - 160, 6, 3); c.fillStyle = 'rgba(255,255,255,.12)'; c.fill();
    if(sem){ rr(c, 80, oy + 930, (W - 160) * Math.min(1, sem / 25), 6, 3); c.fillStyle = '#34d399'; c.fill(); }
    var w = data.plano25.filter(function(x){ return String(x['Sem']) === String(sem); })[0];
    txt(c, (sem ? 'Semana ' + sem + ' de 25' : '') + (w ? ' • ' + String(w['Etapa']).replace(/^\d+\.\s*/, '') : ''), 80, oy + 985, 30, '#94a3b8', 700, 'left', W - 160);
    txt(c, (dm(d.data) ? dm(d.data) + ' • ' : '') + String(d.title).toUpperCase(), 80, oy + 1080, 28, '#38bdf8', 900, 'left', W - 160);
    var st = mainStats(d), cw = (W - 160) / st.length;
    st.forEach(function(s, i){ var x = 80 + i * cw; txt(c, s[0], x, oy + 1160, 46, '#f8fafc', 900, 'left', cw - 16); txt(c, s[1], x, oy + 1202, 26, '#94a3b8', 700); });
    txt(c, 'Projeto Triathlon • Blumenau → Penha', 80, oy + 1290, 28, 'rgba(226,232,240,.5)', 700);
  }

  // 2. Resumo da semana
  function drawSemana(c, wk, H, oy){
    c.fillStyle = grad(c, 0, 0, W, H, '#0b1220', '#13213a'); c.fillRect(0, 0, W, H);
    txt(c, 'SEMANA ' + wk.semana + ' DE 25', 80, oy + 120, 32, '#38bdf8', 900);
    txt(c, wk.done + ' de ' + wk.count + ' treinos', 80, oy + 210, 84, '#f8fafc', 900, 'left', W - 160);
    txt(c, wk.range + ' • ' + dur(wk.total) + ' de ' + dur(wk.plan) + ' planejadas', 80, oy + 262, 32, '#94a3b8', 700, 'left', W - 160);
    var n = wk.items.length, rowH = n > 5 ? 94 : 112, boxH = rowH - 16;
    wk.items.forEach(function(it, i){
      var y = oy + 330 + i * rowH;
      rr(c, 80, y, W - 160, boxH, 26); c.fillStyle = it.ok ? 'rgba(52,211,153,.08)' : 'rgba(255,255,255,.04)'; c.fill();
      if(it.ok){ c.save(); c.strokeStyle = '#34d399'; c.lineWidth = 8; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(110, y + boxH / 2); c.lineTo(124, y + boxH / 2 + 14); c.lineTo(146, y + boxH / 2 - 14); c.stroke(); c.restore(); }
      else { c.beginPath(); c.arc(128, y + boxH / 2, 16, 0, 7); c.strokeStyle = '#64748b'; c.lineWidth = 5; c.stroke(); }
      txt(c, it.title, 180, y + boxH / 2 - 4, 36, it.ok ? '#f8fafc' : '#94a3b8', 900, 'left', W - 300);
      txt(c, it.line, 180, y + boxH / 2 + 30, 26, '#94a3b8', 700, 'left', W - 300);
    });
    var top = oy + 330 + n * rowH + 40;
    txt(c, 'FEITO × PLANEJADO', 80, top, 28, '#94a3b8', 900);
    wk.mods.forEach(function(m, i){
      var y = top + 50 + i * 62;
      txt(c, m[0], 80, y + 22, 30, '#e2e8f0', 800);
      rr(c, 280, y, 520, 24, 12); c.fillStyle = 'rgba(255,255,255,.08)'; c.fill();
      if(m[1] > 0){ rr(c, 280, y, Math.max(24, 520 * Math.min(1, m[2] ? m[1] / m[2] : 1)), 24, 12); c.fillStyle = m[3]; c.fill(); }
      txt(c, Math.round(m[1]) + '/' + m[2] + ' min', W - 80, y + 22, 28, '#cbd5e1', 800, 'right');
    });
    var days = daysToRace();
    txt(c, 'GP Triathlon Penha • ' + (days ? 'faltam ' + days + ' dias' : 'dia de prova!'), W / 2, oy + FEED_H - 50, 30, '#7dd3fc', 900, 'center');
  }

  // 3. Ficha tecnica
  function drawFicha(c, d, pts, H, oy){
    c.fillStyle = '#f8fafc'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#0f172a'; c.fillRect(0, oy + FEED_H - 110, W, H - (oy + FEED_H - 110));
    txt(c, String(d.title).toUpperCase(), 80, oy + 110, 30, '#0284c7', 900, 'left', 600);
    txt(c, weekdayLong(d.data) + ', ' + dm(d.data) + (d.start ? ' • ' + d.start : ''), W - 80, oy + 110, 28, '#64748b', 700, 'right');
    route(c, pts, {x: 90, y: oy + 150, w: 560, h: 520}, {w: 9, col: '#0f172a', glow: '#38bdf8'});
    var st = [[d.km ? nf(d.km, 2) : '–', 'km'], [dur(d.min), 'tempo']];
    if(d.km && d.min) st.push(d.mod === 'corrida' ? [clock(d.min * 60 / d.km), 'min/km'] : [nf(d.km / (d.min / 60), 1), 'km/h']);
    if(d.gain != null) st.push([String(d.gain), 'm subida']); else if(d.fc) st.push([String(d.fc), 'bpm']);
    st.forEach(function(s, i){ var y = oy + 210 + i * 120; txt(c, s[0], 700, y + 40, 70, '#0f172a', 900, 'left', 300); txt(c, s[1], 700, y + 78, 26, '#64748b', 800); });
    // altimetria (o Zepp manda a altitude deslocada: so o desenho do sobe e desce)
    var al = (pts || []).filter(function(p){ return p.alt != null && p.d != null; });
    var top = oy + 760, hh = 200;
    txt(c, 'ALTIMETRIA', 80, oy + 730, 26, '#64748b', 900);
    if(al.length > 2){
      var dmax = al[al.length - 1].d || 1, amin = Math.min.apply(null, al.map(function(p){ return p.alt; })), amax = Math.max.apply(null, al.map(function(p){ return p.alt; }));
      c.beginPath(); c.moveTo(80, top + hh);
      al.forEach(function(p){ c.lineTo(80 + p.d / dmax * (W - 160), top + hh - (p.alt - amin) / ((amax - amin) || 1) * hh); });
      c.lineTo(W - 80, top + hh); c.closePath();
      c.fillStyle = grad(c, 0, top, 0, top + hh, 'rgba(2,132,199,.55)', 'rgba(2,132,199,.05)'); c.fill();
      var km = dmax / 1000, step = km > 30 ? 10 : km > 12 ? 5 : km > 5 ? 2.5 : 1;
      for(var k = 0; k <= km + 1e-6; k += step) txt(c, nf(k, k % 1 ? 1 : 0) + ' km', 80 + k * 1000 / dmax * (W - 160), top + hh + 36, 22, '#94a3b8', 700, 'center');
    }else txt(c, 'Sem altimetria neste treino', 80, top + 100, 28, '#94a3b8', 700);
    // zonas de FC
    var ref = hrRef(), zt = [0, 0, 0, 0, 0], tot = 0;
    if(ref && pts) for(var i = 1; i < pts.length; i++){ var h = pts[i].hr, dt = pts[i].t - pts[i - 1].t; if(!(h > 0) || dt > 30) continue; var z = 0; while(z < 4 && h >= ref * [0.6, 0.7, 0.8, 0.9][z]) z++; zt[z] += dt; tot += dt; }
    txt(c, 'ZONAS DE FC', 80, oy + 1060, 26, '#64748b', 900);
    if(tot > 60){
      var cols = ['#94a3b8', '#22d3ee', '#34d399', '#fb923c', '#f43f5e'], x = 80;
      zt.forEach(function(t, q){
        var p = Math.round(t / tot * 100), w = (W - 160) * t / tot;
        if(w < 1) return;
        c.fillStyle = cols[q]; c.fillRect(x, oy + 1080, Math.max(1, w - 4), 40);
        if(p >= 5) txt(c, p >= 10 ? 'Z' + (q + 1) + ' ' + p + '%' : 'Z' + (q + 1), x + 12, oy + 1110, 22, '#0f172a', 900);
        x += w;
      });
    }else txt(c, 'Sem FC registrada', 80, oy + 1110, 28, '#94a3b8', 700);
    txt(c, [d.fc ? 'FC média ' + d.fc + ' bpm' : '', d.fcMax ? 'máx ' + Math.round(d.fcMax) + ' bpm' : '', d.kcal ? nf(d.kcal) + ' kcal' : ''].filter(Boolean).join(' • '), 80, oy + 1170, 28, '#0f172a', 800, 'left', W - 160);
    var days = daysToRace();
    txt(c, 'Rumo ao GP Triathlon Penha • ' + (days ? 'faltam ' + days + ' dias' : 'dia de prova!'), 80, oy + FEED_H - 45, 30, '#f8fafc', 900, 'left', W - 260);
    if(d.semana) txt(c, d.semana + '/25', W - 80, oy + FEED_H - 45, 30, '#38bdf8', 900, 'right');
  }

  async function render(canvas){
    var H = format === 'story' ? STORY_H : FEED_H, oy = (H - FEED_H) / 2;
    canvas.width = W; canvas.height = H;
    var c = canvas.getContext('2d');
    if(model === 'semana'){ drawSemana(c, ctxData.week, H, oy); return; }
    var d = ctxData.session, pts = d && d.trackId ? await loadTrack(d.trackId) : null;
    if(model === 'ficha') drawFicha(c, d, pts, H, oy);
    else drawContagem(c, d, pts, H, oy);
  }

  // ---------- tela ----------
  function ensureSheet(){
    if(sheet) return sheet;
    sheet = document.createElement('div'); sheet.id = 'postSheet'; sheet.className = 'st-sheet hidden';
    sheet.innerHTML =
      '<div class="st-top"><button type="button" class="st-close" data-po-close="1">← Voltar</button><strong>Post para o Instagram</strong></div>' +
      '<div class="st-body">' +
        '<div class="st-tabs"><button type="button" data-po-model="contagem">Contagem</button><button type="button" data-po-model="semana">Semana</button><button type="button" data-po-model="ficha">Ficha</button></div>' +
        '<div class="po-format"><button type="button" data-po-format="feed">Feed 4:5</button><button type="button" data-po-format="story">Story 9:16</button></div>' +
        '<div class="po-preview"><canvas></canvas></div>' +
        '<p class="st-hint" id="poHint"></p>' +
        '<div class="st-actions"><button type="button" class="st-btn" data-po-share="1">📤 Compartilhar no Instagram</button><button type="button" class="st-btn ghost" data-po-save="1">⬇️ Salvar imagem</button></div>' +
        '<p class="st-msg" id="poMsg"></p>' +
      '</div>';
    document.body.appendChild(sheet);
    return sheet;
  }
  function available(m){
    if(m === 'semana') return !!ctxData.week;
    if(!ctxData.session) return false;
    if(m === 'ficha') return !!ctxData.session.trackId;
    return true;
  }
  async function redraw(){
    sheet.querySelectorAll('[data-po-model]').forEach(function(b){ var m = b.getAttribute('data-po-model'); b.classList.toggle('on', m === model); b.disabled = !available(m); });
    sheet.querySelectorAll('[data-po-format]').forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-po-format') === format); });
    sheet.querySelector('.po-preview').classList.toggle('story', format === 'story');
    var h = {contagem: 'Contagem para a prova com o treino do dia.', semana: 'Resumo da semana: feitos, faltando e feito × planejado.', ficha: 'Ficha técnica: percurso, altimetria e zonas de FC.'}[model];
    if(!ctxData.session || !ctxData.session.trackId) h += (model !== 'semana' ? '' : '') + (ctxData.session && !ctxData.session.trackId ? ' A ficha técnica precisa de um treino com GPS do relógio.' : '');
    document.getElementById('poHint').textContent = h;
    await render(sheet.querySelector('canvas'));
  }
  async function open(opts){
    var sess = opts.task ? sessionData(opts.task) : null;
    var wi = opts.week != null ? opts.week : (sess ? data.plano25.findIndex(function(x){ return String(x['Sem']) === String(sess.semana); }) : selectedWeek);
    ctxData = {session: sess, week: weekData(wi < 0 ? selectedWeek : wi)};
    model = opts.model || (sess ? 'contagem' : 'semana');
    if(!available(model)) model = sess ? 'contagem' : 'semana';
    ensureSheet();
    document.getElementById('poMsg').textContent = '';
    sheet.classList.remove('hidden'); document.body.classList.add('an-lock');
    await redraw();
  }
  function close(){ if(sheet) sheet.classList.add('hidden'); if(!document.querySelector('.an-overlay:not(.hidden)')) document.body.classList.remove('an-lock'); }
  function blob(){ return new Promise(function(ok){ sheet.querySelector('canvas').toBlob(function(b){ ok(b); }, 'image/png'); }); }
  function fileName(){ return 'post-' + model + '-' + format + '-' + (ctxData.session ? String(ctxData.session.data || '').slice(0, 10) : 'semana-' + ctxData.week.semana) + '.png'; }
  function msg(t){ document.getElementById('poMsg').textContent = t; }
  function download(b){ var u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = fileName(); document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(u); a.remove(); }, 1000); }
  async function share(){
    var b = await blob(), f = new File([b], fileName(), {type: 'image/png'});
    if(navigator.canShare && navigator.canShare({files: [f]})){
      try{ await navigator.share({files: [f], text: 'Rumo ao GP Triathlon Penha 2027 🏊🚴🏃'}); msg(format === 'story' ? 'Escolha o Instagram e depois “Story”.' : 'Escolha o Instagram e depois “Feed”.'); }
      catch(e){ if(e && e.name !== 'AbortError') msg('Não foi possível abrir o compartilhamento. Use “Salvar imagem”.'); }
    }else{ download(b); msg('Imagem salva. Abra o Instagram e escolha ela na galeria.'); }
  }

  document.addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-post-open],[data-post-week],[data-po-close],[data-po-model],[data-po-format],[data-po-share],[data-po-save]') : null;
    if(!t) return;
    if(t.hasAttribute('data-post-open')){ open({task: t.getAttribute('data-post-open')}); return; }
    if(t.hasAttribute('data-post-week')){ open({week: selectedWeek, model: 'semana'}); return; }
    if(t.hasAttribute('data-po-close')){ close(); return; }
    if(t.hasAttribute('data-po-model')){ if(!t.disabled){ model = t.getAttribute('data-po-model'); redraw(); } return; }
    if(t.hasAttribute('data-po-format')){ format = t.getAttribute('data-po-format'); redraw(); return; }
    if(t.hasAttribute('data-po-share')){ share(); return; }
    if(t.hasAttribute('data-po-save')){ blob().then(download); msg('Imagem salva.'); return; }
  });

  // Botoes: "Post" em cada treino feito (ao lado do Story) e "Post da semana" no topo do checklist.
  function decorate(){
    document.querySelectorAll('#checklist .sess-box[data-sess-task]').forEach(function(box){
      var id = box.getAttribute('data-sess-task');
      var old = box.querySelector('.po-open'); if(old) old.remove();
      if(!state.sessions[id] || !state.done[id]) return;
      var row = box.querySelector('.sess-buttons'); if(!row) return;
      var b = document.createElement('button'); b.type = 'button'; b.className = 'po-open'; b.setAttribute('data-post-open', id); b.textContent = '🖼️ Post';
      var story = row.querySelector('.st-open');
      row.insertBefore(b, story ? story.nextSibling : row.firstChild);
    });
    var list = document.getElementById('checklist');
    if(list && !document.getElementById('postWeekBtn')){
      var wb = document.createElement('button'); wb.type = 'button'; wb.id = 'postWeekBtn'; wb.className = 'po-week'; wb.setAttribute('data-post-week', '1'); wb.textContent = '🖼️ Post da semana';
      list.parentNode.insertBefore(wb, list);
    }
  }
  var orig = renderChecklist;
  renderChecklist = function(){ var r = orig.apply(this, arguments); try{ decorate(); }catch(e){} return r; };
  window.addEventListener('tri-relogio-aplicado', function(){ setTimeout(function(){ try{ decorate(); }catch(e){} }, 0); });

  var st = document.createElement('style');
  st.textContent =
    '.po-format{display:grid;grid-template-columns:1fr 1fr;gap:6px}.po-format button{border:1px solid rgba(255,255,255,.12);background:transparent;color:#cbd5e1;border-radius:12px;padding:8px;font-weight:900;font-size:.86rem}.po-format button.on{background:rgba(56,189,248,.16);border-color:#38bdf8;color:#e0f2fe}' +
    '.st-tabs button:disabled{opacity:.35}' +
    '.po-preview{border-radius:16px;overflow:hidden;box-shadow:0 18px 40px rgba(0,0,0,.4);aspect-ratio:4/5;max-height:60vh;margin:0 auto;width:auto}.po-preview.story{aspect-ratio:9/16}.po-preview canvas{width:100%;height:100%;display:block}' +
    '.po-open{border:1px solid rgba(167,139,250,.45);background:rgba(167,139,250,.14);color:#ddd6fe;border-radius:12px;padding:9px 12px;font-weight:900;font-size:.84rem}' +
    '.po-week{width:100%;margin:0 0 12px;border:1px solid rgba(167,139,250,.45);background:rgba(167,139,250,.12);color:#ddd6fe;border-radius:14px;padding:11px;font-weight:900;font-size:.9rem}';
  document.head.appendChild(st);

  window.TRI_POST = {open: open};
  setTimeout(function(){ try{ decorate(); }catch(e){} }, 3000);
})();
