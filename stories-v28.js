// v28 - Stories dos treinos (ideia do Strava, com a contagem para a prova).
// Gera uma imagem vertical 1080x1920 para o Instagram com o percurso (quando ha GPS), os numeros
// do treino e quantos dias faltam para o GP Triathlon Penha. Tres modelos:
//   Mapa: fundo escuro com o percurso desenhado.
//   Foto: uma foto sua de fundo com os numeros por cima.
//   Adesivo: PNG transparente para colar por cima de foto ou video no Instagram.
// Compartilha pelo menu do celular (Web Share API); sem suporte, baixa a imagem.
(function(){
  if(!window.TRAINING_DATA) return;

  var W = 1080, H = 1920;
  var RACE = new Date(2027, 1, 14);
  var MOD = {corrida: 'Corrida', bike: 'Bike', natacao: 'Natação', brick: 'Brick', forca: 'Academia', prova: 'Prova', outro: 'Treino'};
  var tracks = {}, sheet = null, cur = null, photo = null, template = 'mapa';

  function client(){ try{ return (cloudReady && supabaseClient) ? supabaseClient : null; }catch(e){ return null; } }
  function nf(n, d){ return Number(n).toLocaleString('pt-BR', {minimumFractionDigits: d || 0, maximumFractionDigits: d || 0}); }
  function clock(sec){
    sec = Math.round(sec); var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h ? h + 'h' + String(m).padStart(2, '0') : m + ':' + String(s).padStart(2, '0');
  }
  function dur(min){ var m = Math.round(min || 0); return m >= 60 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') : m + ' min'; }
  function daysToRace(){ var t = new Date(); t.setHours(0, 0, 0, 0); return Math.max(0, Math.ceil((RACE - t) / 86400000)); }
  function fmtDay(iso){
    var d = new Date(String(iso).slice(0, 10) + 'T12:00:00'); if(isNaN(d)) return '';
    var s = d.toLocaleDateString('pt-BR', {weekday: 'long', day: '2-digit', month: 'long'});
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function relRows(){ return (window.TRI_RELOGIO && window.TRI_RELOGIO.rows()) || []; }
  function rowById(id){ return relRows().filter(function(r){ return String(r.id) === String(id); })[0] || null; }

  // ---------- dados do treino ----------
  function gather(taskId){
    var s = state.sessions[taskId];
    if(!s) return null;
    var rel = (s.dados_json && Array.isArray(s.dados_json.relogio)) ? s.dados_json.relogio : [];
    var rows = rel.map(function(a){ return rowById(a.id); }).filter(Boolean);
    var gpsRow = rows.filter(function(r){ return /run|ride/i.test(r.tipo || ''); })[0] || null;
    var fcs = rel.map(function(a){ return Number(a.fc_media); }).filter(function(v){ return v > 0; });
    var p = s.dados_json && s.dados_json.partes;
    if(!fcs.length && p) Object.keys(p).forEach(function(l){ if(p[l].fc > 0) fcs.push(Number(p[l].fc)); });
    var d = {
      task: taskId, mod: s.modalidade, title: s.treino || MOD[s.modalidade] || 'Treino', data: s.data_treino,
      semana: s.semana, km: Number(s.distancia_km) || 0, min: Number(s.duracao_min) || 0,
      fc: fcs.length ? Math.round(fcs.reduce(function(a, b){ return a + b; }, 0) / fcs.length) : null,
      gain: gpsRow && gpsRow.ganho_elevacao_m != null ? Math.round(Number(gpsRow.ganho_elevacao_m)) : null,
      kcal: rows.reduce(function(n, r){ return n + (Number(r.calorias) || 0); }, 0) || null,
      rpe: s.rpe, trackId: gpsRow ? String(gpsRow.id) : null, partes: p || null, brick: s.modalidade === 'brick' ? s.dados_json : null
    };
    if(d.mod === 'forca') d.cargas = topLoads(p, s.data_treino);
    return d;
  }

  // Maiores cargas do treino de academia nas datas registradas.
  function topLoads(partes, data){
    var dates = {};
    if(partes) Object.keys(partes).forEach(function(l){ dates[String(partes[l].data).slice(0, 10)] = true; });
    else if(data) dates[String(data).slice(0, 10)] = true;
    var best = {}, h = state.exerciseHistory || {};
    Object.keys(h).forEach(function(k){
      (h[k] || []).forEach(function(r){
        if(!r || r.peso_kg == null || r.peso_kg === '') return;
        var dd = (r.dados_json && r.dados_json.data_treino) || (function(x){ var t = new Date(x); return isNaN(t) ? '' : t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); })(r.created_at);
        if(!dates[dd]) return;
        var kg = Number(r.peso_kg);
        if(!best[k] || kg > best[k].kg) best[k] = {nome: r.exercicio || k, kg: kg, series: r.series, reps: r.repeticoes};
      });
    });
    return Object.keys(best).map(function(k){ return best[k]; }).sort(function(a, b){ return b.kg - a.kg; }).slice(0, 4);
  }

  async function loadTrack(id){
    if(!id) return null;
    if(tracks[id]) return tracks[id];
    var c = client(); if(!c) return null;
    try{
      var r = await c.from('atividades_trilha').select('pontos').eq('id', id).limit(1);
      if(r.error || !r.data || !r.data[0]) return null;
      var p = r.data[0].pontos, pts = [];
      for(var i = 0; i < (p.lat || []).length; i++) if(p.lat[i] != null && p.lng[i] != null) pts.push([p.lat[i], p.lng[i]]);
      return (tracks[id] = pts.length > 1 ? pts : null);
    }catch(e){ return null; }
  }

  // Numeros principais conforme a modalidade.
  function mainStats(d){
    var out = [];
    if(d.mod === 'forca'){
      if(d.partes) out.push(['Treinos', Object.keys(d.partes).sort().join(' + ')]);
      out.push(['Tempo', dur(d.min)]);
      if(d.fc) out.push(['FC média', d.fc + ' bpm']);
      return out;
    }
    if(d.km) out.push(['Distância', d.mod === 'natacao' ? nf(d.km * 1000) + ' m' : nf(d.km, 2) + ' km']);
    out.push(['Tempo', dur(d.min)]);
    if(d.km && d.min){
      var sec = d.min * 60;
      if(d.mod === 'corrida') out.push(['Ritmo', clock(sec / d.km) + ' /km']);
      else if(d.mod === 'natacao') out.push(['Ritmo', clock(sec / (d.km * 10)) + ' /100m']);
      else out.push(['Velocidade', nf(d.km / (d.min / 60), 1) + ' km/h']);
    }
    return out.slice(0, 3);
  }
  function extraStats(d){
    var out = [];
    if(d.mod !== 'forca' && d.fc) out.push(['FC média', d.fc + ' bpm']);
    if(d.gain) out.push(['Subida', d.gain + ' m']);
    if(d.kcal) out.push(['Calorias', nf(d.kcal)]);
    if(d.rpe != null) out.push(['Esforço', 'RPE ' + nf(d.rpe, 0)]);
    if(d.brick && d.brick.bike_min && d.brick.corrida_min) out.unshift(['Bike + corrida', dur(d.brick.bike_min) + ' + ' + dur(d.brick.corrida_min)]);
    return out.slice(0, 3);
  }

  // ---------- desenho ----------
  function fitText(ctx, text, maxW, size, weight){
    var s = size;
    do { ctx.font = weight + ' ' + s + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'; s -= 2; } while(ctx.measureText(text).width > maxW && s > 18);
    return s + 2;
  }
  function text(ctx, str, x, y, size, color, weight, align, maxW){
    ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic';
    if(maxW) fitText(ctx, str, maxW, size, weight || 700);
    else ctx.font = (weight || 700) + ' ' + size + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(str, x, y);
  }
  function roundRect(ctx, x, y, w, h, r){
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // Percurso projetado dentro de uma caixa, mantendo a proporcao.
  function drawRoute(ctx, pts, box, opts){
    if(!pts || pts.length < 2) return false;
    var lat0 = pts[0][0] * Math.PI / 180, xs = [], ys = [];
    pts.forEach(function(p){ xs.push(p[1] * Math.cos(lat0)); ys.push(-p[0]); });
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs), minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    var sc = Math.min(box.w / ((maxX - minX) || 1e-6), box.h / ((maxY - minY) || 1e-6));
    var ox = box.x + (box.w - (maxX - minX) * sc) / 2, oy = box.y + (box.h - (maxY - minY) * sc) / 2;
    function P(i){ return [ox + (xs[i] - minX) * sc, oy + (ys[i] - minY) * sc]; }
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    function path(){ ctx.beginPath(); var a = P(0); ctx.moveTo(a[0], a[1]); for(var i = 1; i < pts.length; i++){ var b = P(i); ctx.lineTo(b[0], b[1]); } }
    if(opts.shadow){ ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 18; }
    if(opts.glow){ path(); ctx.strokeStyle = opts.glow; ctx.lineWidth = opts.width * 3.2; ctx.globalAlpha = .25; ctx.stroke(); ctx.globalAlpha = 1; }
    path();
    var a0 = P(0), a1 = P(pts.length - 1);
    if(opts.gradient){ var g = ctx.createLinearGradient(a0[0], a0[1], a1[0], a1[1]); g.addColorStop(0, opts.gradient[0]); g.addColorStop(1, opts.gradient[1]); ctx.strokeStyle = g; }
    else ctx.strokeStyle = opts.color;
    ctx.lineWidth = opts.width; ctx.stroke();
    ctx.shadowBlur = 0;
    [[a0, '#22c55e'], [a1, '#f43f5e']].forEach(function(m){ ctx.beginPath(); ctx.arc(m[0][0], m[0][1], opts.width * 1.6, 0, Math.PI * 2); ctx.fillStyle = m[1]; ctx.fill(); ctx.lineWidth = opts.width * .6; ctx.strokeStyle = '#fff'; ctx.stroke(); });
    ctx.restore();
    return true;
  }

  function statsBlock(ctx, d, y, color, sub, shadow){
    var main = mainStats(d), extra = extraStats(d), colW = (W - 160) / main.length;
    if(shadow){ ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 14; }
    main.forEach(function(s, i){
      var x = 80 + colW * i;
      text(ctx, s[0].toUpperCase(), x, y, 30, sub, 800);
      text(ctx, s[1], x, y + 82, 74, color, 900, 'left', colW - 20);
    });
    if(extra.length){
      var ew = (W - 160) / extra.length;
      extra.forEach(function(s, i){
        var x = 80 + ew * i;
        text(ctx, s[0].toUpperCase(), x, y + 170, 26, sub, 800);
        text(ctx, s[1], x, y + 222, 46, color, 800, 'left', ew - 20);
      });
    }
    if(shadow) ctx.restore();
  }

  function footer(ctx, d, color, sub, light){
    var days = daysToRace(), y = H - 360, sem = Number(d.semana) || 0;
    ctx.save();
    roundRect(ctx, 80, y, W - 160, 130, 34);
    ctx.fillStyle = light ? 'rgba(255,255,255,.14)' : 'rgba(56,189,248,.12)'; ctx.fill();
    text(ctx, 'GP TRIATHLON PENHA • 14/02/2027', 120, y + 50, 26, light ? '#e0f2fe' : '#7dd3fc', 900);
    text(ctx, days ? 'Faltam ' + days + ' dias' : 'Dia de prova!', 120, y + 102, 46, color, 900);
    if(sem){
      text(ctx, 'Semana ' + sem + ' de 25', W - 120, y + 50, 26, sub, 800, 'right');
      var bw = 300, bx = W - 120 - bw, by = y + 78;
      roundRect(ctx, bx, by, bw, 18, 9); ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fill();
      roundRect(ctx, bx, by, Math.max(18, bw * Math.min(1, sem / 25)), 18, 9);
      var g = ctx.createLinearGradient(bx, 0, bx + bw, 0); g.addColorStop(0, '#38bdf8'); g.addColorStop(1, '#34d399'); ctx.fillStyle = g; ctx.fill();
    }
    ctx.restore();
  }

  function header(ctx, d, color, sub, shadow){
    if(shadow){ ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 14; }
    // area segura dos stories: o Instagram cobre ~250 px no topo e ~250 px embaixo
    text(ctx, (MOD[d.mod] || 'Treino').toUpperCase() + (d.semana ? ' • SEMANA ' + d.semana : ''), 80, 300, 32, '#38bdf8', 900);
    text(ctx, d.title, 80, 380, 66, color, 900, 'left', W - 160);
    text(ctx, fmtDay(d.data), 80, 440, 34, sub, 700);
    if(shadow) ctx.restore();
  }

  function gymList(ctx, d, y, color, sub){
    if(!d.cargas || !d.cargas.length) return;
    text(ctx, 'MAIORES CARGAS', 80, y, 30, sub, 800);
    d.cargas.forEach(function(c, i){
      var yy = y + 70 + i * 92;
      roundRect(ctx, 80, yy - 52, W - 160, 76, 22); ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fill();
      text(ctx, c.nome, 110, yy, 34, color, 700, 'left', W - 420);
      text(ctx, nf(c.kg, c.kg % 1 ? 1 : 0) + ' kg', W - 110, yy, 40, '#34d399', 900, 'right');
    });
  }

  async function render(canvas){
    var ctx = canvas.getContext('2d'), d = cur;
    ctx.clearRect(0, 0, W, H);
    var pts = d.trackId ? await loadTrack(d.trackId) : null;
    if(template === 'mapa'){
      var bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#07101f'); bg.addColorStop(.5, '#0f1a30'); bg.addColorStop(1, '#0b1220');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      // grade sutil de fundo
      ctx.strokeStyle = 'rgba(148,163,184,.06)'; ctx.lineWidth = 2;
      for(var gx = 0; gx < W; gx += 90){ ctx.beginPath(); ctx.moveTo(gx, 490); ctx.lineTo(gx, 1230); ctx.stroke(); }
      for(var gy = 490; gy < 1230; gy += 90){ ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
      header(ctx, d, '#f8fafc', '#94a3b8');
      var drew = drawRoute(ctx, pts, {x: 110, y: 520, w: W - 220, h: 680}, {width: 14, glow: '#38bdf8', gradient: ['#22d3ee', '#34d399']});
      if(!drew){
        if(d.mod === 'forca') gymList(ctx, d, 580, '#f8fafc', '#94a3b8');
        else { text(ctx, (MOD[d.mod] || 'Treino'), W / 2, 860, 150, 'rgba(56,189,248,.14)', 900, 'center'); }
      }
      statsBlock(ctx, d, 1290, '#f8fafc', '#94a3b8');
      footer(ctx, d, '#f8fafc', '#94a3b8');
    }else if(template === 'foto'){
      ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, W, H);
      if(photo){
        var r = Math.max(W / photo.width, H / photo.height), pw = photo.width * r, ph = photo.height * r;
        ctx.drawImage(photo, (W - pw) / 2, (H - ph) / 2, pw, ph);
      }
      var g1 = ctx.createLinearGradient(0, 0, 0, 560); g1.addColorStop(0, 'rgba(0,0,0,.55)'); g1.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g1; ctx.fillRect(0, 0, W, 560);
      var g2 = ctx.createLinearGradient(0, 1050, 0, H); g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(.45, 'rgba(0,0,0,.6)'); g2.addColorStop(1, 'rgba(0,0,0,.85)'); ctx.fillStyle = g2; ctx.fillRect(0, 1050, W, H - 1050);
      header(ctx, d, '#ffffff', 'rgba(255,255,255,.8)', true);
      if(pts) drawRoute(ctx, pts, {x: W - 330, y: 500, w: 250, h: 250}, {width: 8, color: '#ffffff', shadow: true});
      if(!photo){ text(ctx, 'Toque em “Escolher foto”', W / 2, 860, 44, 'rgba(255,255,255,.5)', 800, 'center'); }
      statsBlock(ctx, d, 1290, '#ffffff', 'rgba(255,255,255,.75)', true);
      footer(ctx, d, '#ffffff', 'rgba(255,255,255,.75)', true);
    }else{ // adesivo transparente
      var drew2 = drawRoute(ctx, pts, {x: 190, y: 520, w: W - 380, h: 680}, {width: 14, color: '#ffffff', shadow: true});
      if(!drew2 && d.mod === 'forca'){ ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 14; gymList(ctx, d, 580, '#ffffff', 'rgba(255,255,255,.85)'); ctx.restore(); }
      header(ctx, d, '#ffffff', 'rgba(255,255,255,.85)', true);
      statsBlock(ctx, d, 1290, '#ffffff', 'rgba(255,255,255,.85)', true);
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 14;
      var days = daysToRace();
      text(ctx, (days ? 'Faltam ' + days + ' dias' : 'Dia de prova!') + ' • GP Triathlon Penha', W / 2, H - 290, 40, '#ffffff', 900, 'center');
      ctx.restore();
    }
  }

  // ---------- tela ----------
  function ensureSheet(){
    if(sheet) return sheet;
    sheet = document.createElement('div'); sheet.id = 'storySheet'; sheet.className = 'st-sheet hidden';
    sheet.innerHTML =
      '<div class="st-top"><button type="button" class="st-close" data-st-close="1">← Voltar</button><strong>Story do treino</strong></div>' +
      '<div class="st-body">' +
        '<div class="st-tabs"><button type="button" data-st-tpl="mapa" class="on">Mapa</button><button type="button" data-st-tpl="foto">Foto</button><button type="button" data-st-tpl="adesivo">Adesivo</button></div>' +
        '<div class="st-preview"><canvas width="' + W + '" height="' + H + '"></canvas></div>' +
        '<p class="st-hint" id="stHint"></p>' +
        '<input type="file" accept="image/*" id="stPhoto" hidden>' +
        '<div class="st-actions">' +
          '<button type="button" class="st-btn ghost" data-st-photo="1" id="stPhotoBtn">🖼️ Escolher foto</button>' +
          '<button type="button" class="st-btn" data-st-share="1">📤 Compartilhar no Instagram</button>' +
          '<button type="button" class="st-btn ghost" data-st-copy="1" id="stCopyBtn">📋 Copiar adesivo</button>' +
          '<button type="button" class="st-btn ghost" data-st-save="1">⬇️ Salvar imagem</button>' +
        '</div><p class="st-msg" id="stMsg"></p>' +
      '</div>';
    document.body.appendChild(sheet);
    sheet.querySelector('#stPhoto').addEventListener('change', function(e){
      var f = e.target.files && e.target.files[0]; if(!f) return;
      var img = new Image(); img.onload = function(){ photo = img; redraw(); URL.revokeObjectURL(img.src); };
      img.src = URL.createObjectURL(f);
    });
    return sheet;
  }
  function hints(){
    var h = {mapa: 'Fundo escuro com o percurso e os números do treino.', foto: 'Escolha uma foto sua do treino; os números ficam por cima.', adesivo: 'Fundo transparente: cole por cima de uma foto ou vídeo nos stories.'}[template];
    document.getElementById('stHint').textContent = h;
    document.getElementById('stPhotoBtn').style.display = template === 'foto' ? '' : 'none';
    document.getElementById('stCopyBtn').style.display = template === 'adesivo' ? '' : 'none';
    sheet.querySelector('.st-preview').classList.toggle('checker', template === 'adesivo');
  }
  async function redraw(){ hints(); await render(sheet.querySelector('canvas')); }
  async function open(taskId){
    cur = gather(taskId);
    if(!cur) return;
    ensureSheet(); template = 'mapa';
    sheet.querySelectorAll('[data-st-tpl]').forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-st-tpl') === template); });
    document.getElementById('stMsg').textContent = '';
    sheet.classList.remove('hidden'); document.body.classList.add('an-lock');
    await redraw();
  }
  function close(){ if(sheet){ sheet.classList.add('hidden'); } if(!document.querySelector('.an-overlay:not(.hidden)')) document.body.classList.remove('an-lock'); }
  function blob(){ return new Promise(function(ok){ sheet.querySelector('canvas').toBlob(function(b){ ok(b); }, 'image/png'); }); }
  function fileName(){ return 'treino-' + String(cur.data || '').slice(0, 10) + '-' + template + '.png'; }
  function msg(t){ document.getElementById('stMsg').textContent = t; }

  async function share(){
    var b = await blob(), f = new File([b], fileName(), {type: 'image/png'});
    var data = {files: [f], title: cur.title, text: 'Rumo ao GP Triathlon Penha 2027 🏊🚴🏃'};
    if(navigator.canShare && navigator.canShare({files: [f]})){
      try{ await navigator.share(data); msg('Escolha o Instagram e depois “Story”.'); }
      catch(e){ if(e && e.name !== 'AbortError') msg('Não foi possível abrir o compartilhamento. Use “Salvar imagem”.'); }
    }else{ download(b); msg('Este navegador não compartilha imagens direto. A imagem foi salva: abra o Instagram e escolha ela nos stories.'); }
  }
  function download(b){
    var url = URL.createObjectURL(b), a = document.createElement('a');
    a.href = url; a.download = fileName(); document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(url); a.remove(); }, 1000);
  }
  async function copy(){
    try{
      var b = await blob();
      await navigator.clipboard.write([new ClipboardItem({'image/png': b})]);
      msg('Adesivo copiado. No Instagram, abra o story, toque e segure na tela e escolha “Colar”.');
    }catch(e){ download(await blob()); msg('Não deu para copiar neste celular. A imagem foi salva: adicione como adesivo de foto no story.'); }
  }

  document.addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-story-open],[data-st-close],[data-st-tpl],[data-st-share],[data-st-save],[data-st-copy],[data-st-photo]') : null;
    if(!t) return;
    if(t.hasAttribute('data-story-open')){ open(t.getAttribute('data-story-open')); return; }
    if(t.hasAttribute('data-st-close')){ close(); return; }
    if(t.hasAttribute('data-st-tpl')){
      template = t.getAttribute('data-st-tpl');
      sheet.querySelectorAll('[data-st-tpl]').forEach(function(b){ b.classList.toggle('on', b === t); });
      if(template === 'foto' && !photo) document.getElementById('stPhoto').click();
      redraw(); return;
    }
    if(t.hasAttribute('data-st-photo')){ document.getElementById('stPhoto').click(); return; }
    if(t.hasAttribute('data-st-share')){ share(); return; }
    if(t.hasAttribute('data-st-save')){ blob().then(download); msg('Imagem salva.'); return; }
    if(t.hasAttribute('data-st-copy')){ copy(); return; }
  });

  // Botao no checklist (treino feito) e na tela de analise.
  var lastAnTask = null;
  document.addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-an-open]') : null;
    if(!t) return;
    lastAnTask = t.getAttribute('data-an-task');
    setTimeout(function(){
      var top = document.querySelector('#analiseOverlay .an-top');
      if(!top) return;
      var b = top.querySelector('.st-an'); if(!b){ b = document.createElement('button'); b.type = 'button'; b.className = 'st-an'; b.textContent = '📸 Story'; top.appendChild(b); }
      b.setAttribute('data-story-open', lastAnTask);
    }, 0);
  }, true);

  function decorate(){
    document.querySelectorAll('#checklist .sess-box[data-sess-task]').forEach(function(box){
      var id = box.getAttribute('data-sess-task'), s = state.sessions[id];
      var old = box.querySelector('.st-open'); if(old) old.remove();
      if(!s || !state.done[id]) return;
      var b = document.createElement('button'); b.type = 'button'; b.className = 'st-open'; b.setAttribute('data-story-open', id); b.textContent = '📸 Story';
      var row = box.querySelector('.sess-buttons');
      if(row) row.insertBefore(b, row.firstChild);
    });
  }
  var orig = renderChecklist;
  renderChecklist = function(){ var r = orig.apply(this, arguments); try{ decorate(); }catch(e){} return r; };
  window.addEventListener('tri-relogio-aplicado', function(){ setTimeout(function(){ try{ decorate(); }catch(e){} }, 0); });

  var st = document.createElement('style');
  st.textContent =
    '.st-sheet{position:fixed;inset:0;z-index:70;background:#0b1220;overflow-y:auto;-webkit-overflow-scrolling:touch}.st-sheet.hidden{display:none}' +
    '.st-top{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;padding:12px 16px;background:rgba(11,18,32,.95);backdrop-filter:blur(12px);border-bottom:1px solid rgba(255,255,255,.08)}' +
    '.st-close,.st-an{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#e0f2fe;border-radius:999px;padding:8px 12px;font-weight:900;flex:0 0 auto}.st-an{margin-left:auto;background:rgba(244,114,182,.16);border-color:rgba(244,114,182,.4);color:#fbcfe8}' +
    '.st-body{max-width:520px;margin:0 auto;padding:14px 16px 40px;display:grid;gap:12px}' +
    '.st-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:rgba(255,255,255,.05);padding:5px;border-radius:14px}.st-tabs button{border:0;background:transparent;color:#cbd5e1;border-radius:10px;padding:9px;font-weight:900}.st-tabs button.on{background:#38bdf8;color:#04111f}' +
    '.st-preview{border-radius:18px;overflow:hidden;box-shadow:0 18px 40px rgba(0,0,0,.4);aspect-ratio:9/16;max-height:62vh;margin:0 auto;width:auto}.st-preview canvas{width:100%;height:100%;display:block}' +
    '.st-preview.checker{background:repeating-conic-gradient(#334155 0 25%,#1e293b 0 50%) 0 0/24px 24px}' +
    '.st-hint{color:#94a3b8;font-size:.84rem;text-align:center}.st-actions{display:grid;gap:8px}' +
    '.st-btn{border:0;border-radius:14px;padding:13px;font-weight:900;font-size:.95rem;background:linear-gradient(135deg,#f472b6,#fb923c);color:#fff}.st-btn.ghost{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#e0f2fe}' +
    '.st-msg{color:#bbf7d0;font-size:.86rem;text-align:center;min-height:18px}' +
    '.st-open{border:1px solid rgba(244,114,182,.4);background:rgba(244,114,182,.12);color:#fbcfe8;border-radius:12px;padding:9px 12px;font-weight:900;font-size:.84rem}';
  document.head.appendChild(st);

  window.TRI_STORY = {open: open};
  setTimeout(function(){ try{ decorate(); }catch(e){} }, 3000);
})();
