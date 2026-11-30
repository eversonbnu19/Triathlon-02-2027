// v30 - Painel de analise no Dashboard.
// Filtros (periodo, etapa, datas, modalidade, origem) que valem para todo o painel e para as cargas.
// Secoes: Analise (indicadores com comparacao ao periodo anterior, leitura automatica e graficos),
// Semana (o painel antigo da semana selecionada), Cargas (evolucao da academia) e Treinos
// (lista de todos os treinos com busca, ordenacao, mapa e exportacao em CSV).
// Fonte: treinos registrados (state.sessions, ja combinados com o relogio) + atividades do relogio
// que nao entraram no checklist (treinos extras).
(function(){
  if(!window.TRAINING_DATA || !window.TRAINING_DATA.plano25) return;

  var PLAN = data.plano25;
  var MODS = {
    corrida: {l: 'Corrida', i: '🏃', c: '#f97316'},
    bike:    {l: 'Bike', i: '🚴', c: '#38bdf8'},
    natacao: {l: 'Natação', i: '🏊', c: '#a78bfa'},
    forca:   {l: 'Força', i: '🏋️', c: '#34d399'},
    outro:   {l: 'Outro', i: '✅', c: '#94a3b8'}
  };
  var MOD_KEYS = ['corrida', 'bike', 'natacao', 'forca', 'outro'];
  var PLAN_KEY = {corrida: 'Run min', bike: 'Bike min', natacao: 'Swim min', forca: 'Força min'};
  var WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  var WD_ORDER = [1, 2, 3, 4, 5, 6, 0];
  var SECOES = [['geral', '📊 Análise'], ['semana', '📅 Semana'], ['cargas', '🏋️ Cargas'], ['treinos', '📋 Treinos']];

  var DEF = {periodo: '8', mod: 'todas', origem: 'todas', de: '', ate: '', secao: 'geral', ordem: 'data', desc: true, ritmo: 'corrida', busca: ''};
  var F = Object.assign({}, DEF, state.painel || {});
  function persist(){ state.painel = F; save(); }

  // ---------- utilitarios ----------
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function norm(v){ return String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function nf(n, d){ return Number(n).toLocaleString('pt-BR', {minimumFractionDigits: d || 0, maximumFractionDigits: d || 0}); }
  function num(v){ if(v === null || v === undefined || v === '') return null; var x = Number(v); return isFinite(x) ? x : null; }
  function sum(a){ return a.reduce(function(n, x){ return n + x; }, 0); }
  function avg(a){ return a.length ? sum(a) / a.length : null; }
  function day(v){ return String(v || '').slice(0, 10); }
  function fmtDay(iso){ var p = day(iso).split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
  function fmtMin(min){ var m = Math.round(Number(min) || 0); return m >= 60 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') : m + ' min'; }
  function clock(min){ var t = Math.round(min * 60), m = Math.floor(t / 60), s = t % 60; return m + ':' + String(s).padStart(2, '0'); }
  function addDays(iso, n){ var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }
  function todayISO(){ var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function daysBetween(a, b){ return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000); }
  function nowWi(){ try{ return currentWeekIndex(); }catch(e){ return 0; } }
  function wiOfSem(sem){ for(var i = 0; i < PLAN.length; i++) if(String(PLAN[i]['Sem']) === String(sem)) return i; return -1; }
  function wiOfDate(iso){
    var idx = -1;
    PLAN.forEach(function(w, i){ if(String(w['Início']) <= day(iso)) idx = i; });
    if(idx < 0) return -1;
    return daysBetween(PLAN[idx]['Início'], day(iso)) < 7 ? idx : -1;
  }
  function weekEnd(wi){ return addDays(PLAN[wi]['Início'], 6); }

  function taskMod(title){
    var t = norm(title);
    if(/prova|gp triathlon|race/.test(t)) return 'outro';
    if(/brick|transicao/.test(t)) return 'brick';
    if(/speed|bike|bicicleta|ciclismo/.test(t)) return 'bike';
    if(/natacao|piscina|praia/.test(t)) return 'natacao';
    if(/academia|forca|ativacao|manutencao|core/.test(t)) return 'forca';
    if(/corrida|longao/.test(t)) return 'corrida';
    return 'outro';
  }
  function modOk(mod){
    if(F.mod === 'todas') return true;
    if(F.mod === 'aerobico') return mod === 'corrida' || mod === 'bike' || mod === 'natacao';
    return mod === F.mod;
  }
  function taskModOk(title){
    var m = taskMod(title);
    if(m === 'brick') return F.mod === 'todas' || F.mod === 'aerobico' || F.mod === 'bike' || F.mod === 'corrida';
    return modOk(m);
  }
  function pace(mod, min, km){
    if(!min || !km) return null;
    if(mod === 'corrida') return min / km;            // min/km
    if(mod === 'bike') return km / (min / 60);        // km/h
    if(mod === 'natacao') return min / (km * 10);     // min/100 m
    return null;
  }
  function paceTxt(mod, v){
    if(v == null) return '–';
    if(mod === 'bike') return nf(v, 1) + ' km/h';
    if(mod === 'corrida') return clock(v) + '/km';
    if(mod === 'natacao') return clock(v) + '/100 m';
    return '–';
  }
  function distTxt(mod, km){
    if(!km) return '–';
    return mod === 'natacao' ? nf(km * 1000, 0) + ' m' : nf(km, km >= 10 ? 1 : 2) + ' km';
  }

  // ---------- dados ----------
  function relRows(){ return (window.TRI_RELOGIO && window.TRI_RELOGIO.rows()) || []; }
  function relMod(r){ return window.TRI_RELOGIO ? window.TRI_RELOGIO.mod(r.tipo) : null; }
  function relMin(r){
    var mov = Number(r.tempo_movimento_s) || 0, tot = Number(r.duracao_s) || 0;
    return (mov && (!tot || mov >= tot * 0.5) ? mov : (tot || mov)) / 60;
  }

  function collect(){
    var out = [], used = {}, byId = {};
    relRows().forEach(function(r){ byId[String(r.id)] = r; });

    function finish(rec){
      if(!(rec.min > 0)) return;
      var acts = rec.acts || [];
      var hrW = 0, hrT = 0;
      acts.forEach(function(a){
        var f = num(a.fc_media), m = relMin(a);
        if(f){ hrW += f * m; hrT += m; }
        var fm = num(a.fc_max); if(fm && (!rec.fcMax || fm > rec.fcMax)) rec.fcMax = fm;
        if(num(a.calorias)) rec.kcal = (rec.kcal || 0) + num(a.calorias);
        if(num(a.ganho_elevacao_m)) rec.gain = (rec.gain || 0) + num(a.ganho_elevacao_m);
        if(!rec.mapa && (rec.mod === 'corrida' || rec.mod === 'bike') && Number(a.distancia_m) > 0) rec.mapa = String(a.id);
      });
      if(rec.fc == null && hrT) rec.fc = hrW / hrT;
      rec.wi = rec.semana ? wiOfSem(rec.semana) : -1;
      if(rec.wi < 0 && rec.data) rec.wi = wiOfDate(rec.data);
      if(!rec.data && rec.wi >= 0) rec.data = PLAN[rec.wi]['Início'];
      rec.ritmo = pace(rec.mod, rec.min, rec.km);
      rec.conta = rec.brick ? rec.sid : rec.key;
      out.push(rec);
    }

    Object.keys(state.sessions || {}).forEach(function(id){
      var s = state.sessions[id];
      if(!s) return;
      var x = s.dados_json || {};
      if(x.removido) return;
      var relIds = (Array.isArray(x.relogio) ? x.relogio : []).map(function(a){ return String(a.id); });
      relIds.forEach(function(i){ used[i] = true; });
      var base = {sid: id, semana: num(s.semana), treino: s.treino || '', rpe: num(s.rpe), joelho: num(s.dor_joelho),
        obs: s.observacoes || '', origem: s.origem === 'relogio' ? 'relogio' : 'manual', data: day(s.data_treino)};
      function acts(mod){ return relIds.map(function(i){ return byId[i]; }).filter(function(r){ return r && (!mod || relMod(r) === mod); }); }

      if(s.modalidade === 'brick'){
        var any = false;
        [['bike', 'bike_min', 'bike_km'], ['corrida', 'corrida_min', 'corrida_km']].forEach(function(p){
          var m = Number(x[p[1]]) || 0;
          if(!m) return;
          any = true;
          finish(Object.assign({}, base, {key: id + ':' + p[0], mod: p[0], brick: true, min: m, km: Number(x[p[2]]) || 0, acts: acts(p[0])}));
        });
        if(!any) finish(Object.assign({}, base, {key: id, mod: 'outro', brick: true, min: Number(s.duracao_min) || 0, km: Number(s.distancia_km) || 0, acts: acts()}));
        return;
      }
      var partes = x.partes && typeof x.partes === 'object' ? x.partes : null;
      if(s.modalidade === 'forca' && partes && Object.keys(partes).length){
        Object.keys(partes).sort().forEach(function(l){
          var p = partes[l] || {};
          if(p.relogio) used[String(p.relogio)] = true;
          var a = p.relogio && byId[String(p.relogio)] ? [byId[String(p.relogio)]] : [];
          finish(Object.assign({}, base, {key: id + ':' + l, mod: 'forca', treino: (s.treino || 'Academia') + ' • treino ' + l,
            data: day(p.data) || base.data, min: Number(p.min) || 0, km: 0, fc: num(p.fc), fcMax: num(p.fc_max),
            rpe: num(p.rpe) != null ? num(p.rpe) : base.rpe, joelho: num(p.joelho) != null ? num(p.joelho) : base.joelho, acts: a}));
        });
        return;
      }
      var mod = MODS[s.modalidade] ? s.modalidade : 'outro';
      finish(Object.assign({}, base, {key: id, mod: mod, min: Number(s.duracao_min) || 0, km: Number(s.distancia_km) || 0, acts: acts()}));
    });

    // Atividades do relogio que nao entraram no checklist.
    var ign = state.relogioIgnorados || {}, seen = [];
    relRows().slice().sort(function(a, b){ return String(a.inicio).localeCompare(String(b.inicio)); }).forEach(function(r){
      var id = String(r.id), mod = relMod(r);
      if(used[id] || ign[id] || !mod) return;
      var dup = seen.some(function(o){ return o.mod === mod && Math.abs(new Date(o.inicio) - new Date(r.inicio)) < 180000; });
      seen.push({mod: mod, inicio: r.inicio});
      if(dup) return;
      finish({key: 'rel:' + id, sid: null, extra: true, mod: mod, treino: (r.nome || r.tipo || 'Treino') + ' (fora do plano)', data: day(r.data_treino),
        min: relMin(r), km: (Number(r.distancia_m) || 0) / 1000, fc: num(r.fc_media), origem: 'relogio', rpe: null, joelho: null, obs: '', acts: [r], semana: null});
    });
    return out;
  }

  // ---------- periodo ----------
  function etapas(){
    var list = [];
    PLAN.forEach(function(w){ if(list.indexOf(w['Etapa']) < 0) list.push(w['Etapa']); });
    return list;
  }
  function range(p){
    p = p || F.periodo;
    var cur = nowWi();
    if(p === 'semana') return {a: cur, b: cur};
    if(/^\d+$/.test(p)){ var n = Number(p); return {a: Math.max(0, cur - n + 1), b: cur}; }
    if(p.indexOf('etapa:') === 0){
      var name = p.slice(6), idx = [];
      PLAN.forEach(function(w, i){ if(w['Etapa'] === name) idx.push(i); });
      if(idx.length) return {a: idx[0], b: idx[idx.length - 1]};
      return {a: cur, b: cur};
    }
    if(p === 'datas') return {dates: true, de: F.de || '', ate: F.ate || ''};
    return {all: true, a: 0, b: PLAN.length - 1};
  }
  function prevRange(r){
    if(r.all) return null;
    if(r.dates){
      if(!r.de || !r.ate) return null;
      var len = daysBetween(r.de, r.ate) + 1;
      return {dates: true, de: addDays(r.de, -len), ate: addDays(r.de, -1)};
    }
    var n = r.b - r.a + 1, a = r.a - n, b = r.a - 1;
    if(b < 0) return null;
    return {a: Math.max(0, a), b: b};
  }
  function inRange(rec, r){
    if(r.all) return true;
    if(r.dates){
      if(!rec.data) return false;
      if(r.de && rec.data < r.de) return false;
      if(r.ate && rec.data > r.ate) return false;
      return true;
    }
    return rec.wi >= r.a && rec.wi <= r.b;
  }
  // Semanas do plano cobertas pelo periodo (para graficos e plano). So conta semanas ja iniciadas.
  function weeksOf(r){
    var cur = nowWi(), out = [];
    PLAN.forEach(function(w, i){
      if(i > cur) return;
      if(r.dates){
        var ws = w['Início'], we = weekEnd(i);
        if((r.de && we < r.de) || (r.ate && ws > r.ate)) return;
        out.push(i);
      }else if(i >= r.a && i <= r.b) out.push(i);
    });
    return out;
  }
  function semanaOk(sem){
    var r = range(), wi = wiOfSem(sem);
    if(r.all) return true;
    if(wi < 0) return false;
    if(r.dates) return weeksOf(r).indexOf(wi) >= 0;
    return wi >= r.a && wi <= r.b;
  }
  function rangeLabel(r){
    r = r || range();
    if(r.all) return 'Todo o plano';
    if(r.dates){
      if(!r.de && !r.ate) return 'Todas as datas';
      return (r.de ? fmtDay(r.de) : 'início') + ' a ' + (r.ate ? fmtDay(r.ate) : 'hoje');
    }
    var a = PLAN[r.a], b = PLAN[r.b];
    return (r.a === r.b ? 'Semana ' + a['Sem'] : 'Semanas ' + a['Sem'] + '–' + b['Sem']) + ' • ' + fmtDay(a['Início']) + ' a ' + fmtDay(weekEnd(r.b));
  }

  function filtered(all, r){
    return all.filter(function(x){
      return inRange(x, r) && modOk(x.mod) && (F.origem === 'todas' || x.origem === F.origem);
    });
  }

  // Semana em andamento: o planejado conta proporcional aos dias ja passados.
  function planFactor(wi){
    if(wi !== nowWi()) return 1;
    var d = daysBetween(PLAN[wi]['Início'], todayISO()) + 1;
    return Math.max(1 / 7, Math.min(1, d / 7));
  }
  function planMod(wi, k){ return (Number(PLAN[wi][PLAN_KEY[k]]) || 0) * planFactor(wi); }
  function planMin(wi, full){
    return planMinFull(wi) * (full ? 1 : planFactor(wi));
  }
  function planMinFull(wi){
    var w = PLAN[wi];
    if(F.mod === 'todas') return Number(w['Total min']) || 0;
    if(F.mod === 'aerobico') return (Number(w['Run min']) || 0) + (Number(w['Bike min']) || 0) + (Number(w['Swim min']) || 0);
    return PLAN_KEY[F.mod] ? Number(w[PLAN_KEY[F.mod]]) || 0 : 0;
  }

  function summarize(recs, r){
    var weeks = r ? weeksOf(r) : [];
    var units = {}, days = {}, wk = {};
    recs.forEach(function(x){ units[x.conta] = true; if(x.data) days[x.data] = true; if(x.wi >= 0) wk[x.wi] = true; });
    var byMod = {};
    MOD_KEYS.forEach(function(m){ byMod[m] = {min: 0, km: 0, n: 0, mov: 0}; });
    recs.forEach(function(x){
      var b = byMod[x.mod]; b.min += x.min; b.n++;
      if(x.km){ b.km += x.km; b.mov += x.min; }
    });
    var hrW = 0, hrT = 0, fcMax = null;
    recs.forEach(function(x){ if(x.fc){ hrW += x.fc * x.min; hrT += x.min; } if(x.fcMax && (!fcMax || x.fcMax > fcMax)) fcMax = x.fcMax; });
    var rpes = recs.map(function(x){ return x.rpe; }).filter(function(v){ return v != null; });
    var knees = recs.map(function(x){ return x.joelho; }).filter(function(v){ return v != null; });
    var ctrl = [], sleep = [];
    weeks.forEach(function(wi){
      var c = state.control && state.control[PLAN[wi]['Sem']];
      if(!c) return;
      if(num(c.kneePain) != null) ctrl.push(num(c.kneePain));
      var sl = typeof sleepToHours === 'function' ? sleepToHours(c.sleep) : 0;
      if(sl > 0) sleep.push(sl);
      if(num(c.rpe) != null) rpes.push(num(c.rpe));
    });
    var allKnee = knees.concat(ctrl);
    var plan = sum(weeks.map(planMin));
    var tasks = 0, done = 0;
    weeks.forEach(function(wi){
      weekTasks(PLAN[wi]).forEach(function(t){ if(!taskModOk(t.title)) return; tasks++; if(state.done[t.id]) done++; });
    });
    var total = sum(recs.map(function(x){ return x.min; }));
    return {
      n: Object.keys(units).length, dias: Object.keys(days).length, semanasAtivas: Object.keys(wk).length, semanas: weeks.length,
      total: total, plan: plan, tasks: tasks, done: done, byMod: byMod,
      fc: hrT ? hrW / hrT : null, fcMax: fcMax, rpe: avg(rpes), nRpe: rpes.length,
      joelho: avg(allKnee), joelhoMax: allKnee.length ? Math.max.apply(null, allKnee) : null, nJoelho: allKnee.length,
      sono: avg(sleep), kcal: sum(recs.map(function(x){ return x.kcal || 0; })), gain: sum(recs.map(function(x){ return x.gain || 0; })),
      ultimo: recs.map(function(x){ return x.data; }).filter(Boolean).sort().pop() || null
    };
  }

  // ---------- pecas visuais ----------
  function delta(cur, prev, invert){
    if(prev == null || cur == null || !isFinite(prev) || prev === 0) return '';
    var p = Math.round((cur - prev) / prev * 100);
    if(!p) return '<em class="pn-d flat">= anterior</em>';
    var good = invert ? p < 0 : p > 0;
    return '<em class="pn-d ' + (good ? 'up' : 'down') + '">' + (p > 0 ? '▲ +' : '▼ ') + p + '%</em>';
  }
  function kpi(label, value, sub, d, cls){
    return '<div class="card dash-card pn-kpi' + (cls ? ' ' + cls : '') + '"><span>' + label + '</span><strong>' + value + '</strong>' +
      (d ? '<div class="pn-dl">' + d + '</div>' : '') + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
  }
  function empty(msg){ return '<p class="muted pn-empty">' + msg + '</p>'; }
  function legend(items){ return '<div class="pn-legend">' + items.map(function(i){ return '<span><i style="background:' + i[1] + '"></i>' + i[0] + '</span>'; }).join('') + '</div>'; }

  function chartWeeks(recs, r){
    var weeks = weeksOf(r);
    if(!weeks.length) return empty('Nenhuma semana do plano já começou neste período.');
    if(weeks.length > 26) weeks = weeks.slice(-26);
    var rows = weeks.map(function(wi){
      var m = {};
      MOD_KEYS.forEach(function(k){ m[k] = 0; });
      recs.forEach(function(x){ if(x.wi === wi) m[x.mod] += x.min; });
      return {wi: wi, sem: PLAN[wi]['Sem'], m: m, done: sum(MOD_KEYS.map(function(k){ return m[k]; })), plan: planMin(wi, true)};
    });
    var W = 420, H = 210, pl = 34, pr = 8, pt = 22, pb = 26;
    var max = Math.max.apply(null, rows.map(function(x){ return Math.max(x.done, x.plan); }).concat([30])) * 1.15;
    var slot = (W - pl - pr) / rows.length, bw = Math.min(34, slot * 0.62), out = '';
    for(var i = 0; i <= 3; i++){
      var gv = max * i / 3, gy = pt + (1 - gv / max) * (H - pt - pb);
      out += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + gy + '" y2="' + gy + '" stroke="rgba(255,255,255,.07)"/>' +
        '<text x="' + (pl - 6) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="11" fill="#94a3b8">' + Math.round(gv) + '</text>';
    }
    var every = Math.ceil(rows.length / 13);
    rows.forEach(function(x, j){
      var bx = pl + slot * j + (slot - bw) / 2, y = H - pb, tip = 'Semana ' + x.sem + ': ' + Math.round(x.done) + ' de ' + x.plan + ' min';
      MOD_KEYS.forEach(function(k){
        if(!x.m[k]) return;
        var h = x.m[k] / max * (H - pt - pb); y -= h;
        tip += '\n' + MODS[k].l + ': ' + Math.round(x.m[k]) + ' min';
        out += '<rect x="' + bx + '" y="' + y + '" width="' + bw + '" height="' + h + '" fill="' + MODS[k].c + '" opacity=".85"/>';
      });
      var py = pt + (1 - x.plan / max) * (H - pt - pb);
      if(x.plan) out += '<line x1="' + (bx - 3) + '" x2="' + (bx + bw + 3) + '" y1="' + py + '" y2="' + py + '" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round"/>';
      out += '<rect x="' + (pl + slot * j) + '" y="' + pt + '" width="' + slot + '" height="' + (H - pt - pb) + '" fill="transparent"><title>' + esc(tip) + '</title></rect>';
      if(x.done && rows.length <= 14) out += '<text x="' + (bx + bw / 2) + '" y="' + (Math.min(y, py) - 5) + '" text-anchor="middle" font-size="10" font-weight="800" fill="#e0f2fe">' + Math.round(x.done) + '</text>';
      if(j % every === 0) out += '<text x="' + (bx + bw / 2) + '" y="' + (H - 9) + '" text-anchor="middle" font-size="11" fill="#94a3b8">S' + x.sem + '</text>';
    });
    var used = MOD_KEYS.filter(function(k){ return rows.some(function(x){ return x.m[k]; }); });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="pn-chart" role="img" aria-label="Minutos por semana">' + out + '</svg>' +
      legend(used.map(function(k){ return [MODS[k].l, MODS[k].c]; }).concat([['Planejado', '#fbbf24']]));
  }

  function modBars(s, r){
    var weeks = weeksOf(r);
    var keys = MOD_KEYS.filter(function(k){ return modOk(k) && (s.byMod[k].min || (PLAN_KEY[k] && sum(weeks.map(function(wi){ return planMod(wi, k); })))); });
    if(!keys.length) return empty('Sem treinos neste filtro.');
    var tot = s.total || 1;
    return keys.map(function(k){
      var b = s.byMod[k], plan = PLAN_KEY[k] ? sum(weeks.map(function(wi){ return planMod(wi, k); })) : 0;
      var pct = plan ? Math.round(b.min / plan * 100) : null;
      var share = Math.round(b.min / tot * 100);
      var extra = [];
      if(b.n) extra.push(b.n + ' treino' + (b.n > 1 ? 's' : ''));
      if(b.km) extra.push(distTxt(k, b.km));
      if(b.km && b.mov) extra.push(paceTxt(k, pace(k, b.mov, b.km)));
      return '<div class="pn-mrow"><div class="pn-mtop"><span>' + MODS[k].i + ' ' + MODS[k].l + ' <small>' + share + '% do tempo</small></span>' +
        '<strong>' + fmtMin(b.min) + (plan ? ' / ' + fmtMin(plan) : '') + (pct != null ? ' <em class="' + (pct >= 90 ? 'ok' : pct >= 60 ? 'mid' : 'low') + '">' + pct + '%</em>' : '') + '</strong></div>' +
        '<div class="pn-bar"><div style="width:' + Math.min(100, plan ? b.min / plan * 100 : (b.min ? 100 : 0)) + '%;background:' + MODS[k].c + '"></div></div>' +
        (extra.length ? '<small class="pn-mx">' + extra.join(' • ') + '</small>' : '') + '</div>';
    }).join('');
  }

  function chartRitmo(recs){
    var mod = F.ritmo;
    var pts = recs.filter(function(x){ return x.mod === mod && x.ritmo != null && x.km >= (mod === 'natacao' ? 0.1 : 1); })
      .sort(function(a, b){ return String(a.data).localeCompare(String(b.data)); });
    var chips = ['corrida', 'bike', 'natacao'].map(function(k){ return '<button type="button" class="pn-chip' + (k === mod ? ' on' : '') + '" data-pn-ritmo="' + k + '">' + MODS[k].i + ' ' + MODS[k].l + '</button>'; }).join('');
    var head = '<div class="pn-chips">' + chips + '</div>';
    if(pts.length < 1) return head + empty('Sem ' + MODS[mod].l.toLowerCase() + ' com distância registrada no período.');
    var W = 420, H = 210, pl = 44, pr = 36, pt = 22, pb = 26;
    var vs = pts.map(function(p){ return p.ritmo; }), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    var pad = (hi - lo) * 0.2 || hi * 0.1 || 1; lo = Math.max(0, lo - pad); hi += pad;
    var better = mod === 'bike' ? 'up' : 'down'; // bike: maior e melhor; corrida/natacao: menor e melhor
    function X(i){ return pts.length === 1 ? (pl + (W - pl - pr) / 2) : pl + i / (pts.length - 1) * (W - pl - pr); }
    // corrida/natacao: eixo invertido para "subir" quando melhora
    function Y(v){ var f = (v - lo) / (hi - lo); return better === 'up' ? pt + (1 - f) * (H - pt - pb) : pt + f * (H - pt - pb); }
    var hrs = pts.map(function(p){ return p.fc; }).filter(Boolean), hlo = hrs.length ? Math.min.apply(null, hrs) - 8 : 0, hhi = hrs.length ? Math.max.apply(null, hrs) + 8 : 1;
    function YH(v){ return pt + (1 - (v - hlo) / ((hhi - hlo) || 1)) * (H - pt - pb); }
    var out = '';
    for(var i = 0; i <= 3; i++){
      var gv = lo + (hi - lo) * i / 3, gy = Y(gv);
      out += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + gy + '" y2="' + gy + '" stroke="rgba(255,255,255,.07)"/>' +
        '<text x="' + (pl - 6) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10" fill="#94a3b8">' + (mod === 'bike' ? nf(gv, 0) : clock(gv)) + '</text>';
    }
    if(hrs.length){
      var hp = pts.map(function(p, j){ return p.fc ? [X(j), YH(p.fc)] : null; }).filter(Boolean);
      out += '<path d="' + hp.map(function(q, j){ return (j ? 'L' : 'M') + q[0] + ' ' + q[1]; }).join(' ') + '" fill="none" stroke="#fb7185" stroke-width="1.8" stroke-dasharray="4 4" opacity=".8"/>';
      hp.forEach(function(q){ out += '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="3" fill="#fb7185"/>'; });
      out += '<text x="' + (W - pr + 4) + '" y="' + (YH(hhi - 8) + 4) + '" font-size="10" fill="#fb7185">' + Math.round(hhi - 8) + '</text>' +
        '<text x="' + (W - pr + 4) + '" y="' + (YH(hlo + 8) + 4) + '" font-size="10" fill="#fb7185">' + Math.round(hlo + 8) + '</text>';
    }
    var path = pts.map(function(p, j){ return (j ? 'L' : 'M') + X(j) + ' ' + Y(p.ritmo); }).join(' ');
    out += '<path d="' + path + '" fill="none" stroke="' + MODS[mod].c + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>';
    var every = Math.ceil(pts.length / 10);
    pts.forEach(function(p, j){
      var tip = fmtDay(p.data) + ' • ' + distTxt(mod, p.km) + ' em ' + fmtMin(p.min) + ' • ' + paceTxt(mod, p.ritmo) + (p.fc ? ' • FC ' + Math.round(p.fc) + ' bpm' : '');
      out += '<circle cx="' + X(j) + '" cy="' + Y(p.ritmo) + '" r="5" fill="' + MODS[mod].c + '" stroke="#0b1220" stroke-width="2"><title>' + esc(tip) + '</title></circle>';
      if(pts.length <= 10) out += '<text x="' + X(j) + '" y="' + (Y(p.ritmo) - 10) + '" text-anchor="middle" font-size="10" font-weight="800" fill="#e0f2fe">' + (mod === 'bike' ? nf(p.ritmo, 1) : clock(p.ritmo)) + '</text>';
      if(j % every === 0) out += '<text x="' + X(j) + '" y="' + (H - 9) + '" text-anchor="middle" font-size="10" fill="#94a3b8">' + fmtDay(p.data) + '</text>';
    });
    var first = pts[0], last = pts[pts.length - 1], note = '';
    if(pts.length > 1){
      var diff = last.ritmo - first.ritmo, improved = better === 'up' ? diff > 0 : diff < 0;
      note = 'Do primeiro (' + fmtDay(first.data) + ') ao último (' + fmtDay(last.data) + '): ' + paceTxt(mod, first.ritmo) + ' → ' + paceTxt(mod, last.ritmo) +
        (Math.abs(diff) > 0.001 ? (improved ? ' — melhorou.' : ' — ficou mais lento; compare com a FC e o tipo de treino.') : '.');
    }
    return head + '<svg viewBox="0 0 ' + W + ' ' + H + '" class="pn-chart" role="img" aria-label="Evolução do ritmo">' + out + '</svg>' +
      legend([[mod === 'bike' ? 'Velocidade média (km/h)' : 'Ritmo (' + (mod === 'corrida' ? 'min/km' : 'min/100 m') + ')', MODS[mod].c]].concat(hrs.length ? [['FC média (bpm)', '#fb7185']] : [])) +
      '<p class="muted pn-foot">' + (mod === 'bike' ? 'Mais alto = mais rápido.' : 'O eixo é invertido: mais alto = mais rápido.') + (note ? ' ' + note : '') + '</p>';
  }

  function chartJoelho(recs, r){
    var weeks = weeksOf(r);
    if(weeks.length > 26) weeks = weeks.slice(-26);
    var rows = weeks.map(function(wi){
      var sem = PLAN[wi]['Sem'], run = 0, ks = [];
      recs.forEach(function(x){ if(x.wi !== wi) return; if(x.mod === 'corrida') run += x.min; if(x.joelho != null) ks.push(x.joelho); });
      var c = state.control && state.control[sem];
      if(c && num(c.kneePain) != null) ks.push(num(c.kneePain));
      return {sem: sem, run: run, knee: ks.length ? Math.max.apply(null, ks) : null};
    });
    if(!rows.some(function(x){ return x.knee != null; })) return empty('Sem dor no joelho registrada no período. Lance a dor no registro do treino ou no Controle da semana para ver a relação com o volume de corrida.');
    var W = 420, H = 190, pl = 34, pr = 26, pt = 18, pb = 26;
    var max = Math.max.apply(null, rows.map(function(x){ return x.run; }).concat([30])) * 1.15;
    var slot = (W - pl - pr) / rows.length, bw = Math.min(30, slot * 0.55), out = '';
    function YK(v){ return pt + (1 - v / 10) * (H - pt - pb); }
    [0, 3, 6, 10].forEach(function(v){
      out += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + YK(v) + '" y2="' + YK(v) + '" stroke="' + (v === 3 ? 'rgba(251,191,36,.35)' : 'rgba(255,255,255,.06)') + '"' + (v === 3 ? ' stroke-dasharray="5 4"' : '') + '/>' +
        '<text x="' + (W - pr + 4) + '" y="' + (YK(v) + 4) + '" font-size="10" fill="#fb7185">' + v + '</text>';
    });
    out += '<text x="' + (pl - 6) + '" y="' + (pt + 4) + '" text-anchor="end" font-size="10" fill="#94a3b8">' + Math.round(max) + '</text>';
    var line = [];
    rows.forEach(function(x, j){
      var bx = pl + slot * j + (slot - bw) / 2, h = x.run / max * (H - pt - pb);
      out += '<rect x="' + bx + '" y="' + (H - pb - h) + '" width="' + bw + '" height="' + h + '" rx="4" fill="' + MODS.corrida.c + '" opacity=".55"><title>Semana ' + x.sem + ': ' + Math.round(x.run) + ' min de corrida</title></rect>';
      if(x.knee != null) line.push([bx + bw / 2, YK(x.knee), x]);
      out += '<text x="' + (bx + bw / 2) + '" y="' + (H - 9) + '" text-anchor="middle" font-size="10" fill="#94a3b8">S' + x.sem + '</text>';
    });
    if(line.length > 1) out += '<path d="' + line.map(function(q, j){ return (j ? 'L' : 'M') + q[0] + ' ' + q[1]; }).join(' ') + '" fill="none" stroke="#fb7185" stroke-width="2.5"/>';
    line.forEach(function(q){ out += '<circle cx="' + q[0] + '" cy="' + q[1] + '" r="5" fill="' + (q[2].knee >= 4 ? '#fb7185' : q[2].knee >= 3 ? '#fbbf24' : '#34d399') + '" stroke="#0b1220" stroke-width="2"><title>Semana ' + q[2].sem + ': dor ' + q[2].knee + '/10</title></circle>'; });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="pn-chart" role="img" aria-label="Dor no joelho e corrida">' + out + '</svg>' +
      legend([['Minutos de corrida', MODS.corrida.c], ['Maior dor da semana (0-10)', '#fb7185'], ['Limite 3/10', '#fbbf24']]);
  }

  function weekdayChart(recs){
    if(!recs.length) return empty('Sem treinos no período.');
    var c = {}, m = {};
    recs.forEach(function(x){ if(!x.data) return; var d = new Date(x.data + 'T12:00:00').getDay(); c[d] = (c[d] || 0) + 1; m[d] = (m[d] || 0) + x.min; });
    var max = Math.max.apply(null, WD_ORDER.map(function(d){ return m[d] || 0; }).concat([1]));
    return '<div class="pn-wd">' + WD_ORDER.map(function(d){
      var h = Math.round((m[d] || 0) / max * 100);
      return '<div class="pn-wdc"><div class="pn-wdb"><div style="height:' + h + '%"></div></div><strong>' + WD[d] + '</strong><small>' + (c[d] ? c[d] + '× • ' + fmtMin(m[d]) : '–') + '</small></div>';
    }).join('') + '</div>';
  }

  function recordes(recs){
    var items = [];
    function best(list, f, cmp){ return list.slice().sort(function(a, b){ return cmp(f(a), f(b)); })[0]; }
    var desc = function(a, b){ return b - a; }, asc = function(a, b){ return a - b; };
    ['corrida', 'bike', 'natacao'].forEach(function(k){
      var l = recs.filter(function(x){ return x.mod === k && x.km > 0; });
      if(!l.length) return;
      var d = best(l, function(x){ return x.km; }, desc);
      items.push([MODS[k].i + ' ' + (k === 'natacao' ? 'Natação mais longa' : k === 'bike' ? 'Maior pedal' : 'Maior corrida'), distTxt(k, d.km), fmtDay(d.data) + ' • ' + fmtMin(d.min)]);
      var minKm = k === 'corrida' ? 3 : k === 'bike' ? 10 : 0.4;
      var q = l.filter(function(x){ return x.km >= minKm && x.ritmo != null; });
      if(q.length){
        var p = best(q, function(x){ return x.ritmo; }, k === 'bike' ? desc : asc);
        items.push([MODS[k].i + ' ' + (k === 'bike' ? 'Maior velocidade média' : 'Melhor ritmo'), paceTxt(k, p.ritmo), fmtDay(p.data) + ' • ' + distTxt(k, p.km) + ' (mín. ' + distTxt(k, minKm) + ')']);
      }
    });
    if(recs.length){
      var lg = best(recs, function(x){ return x.min; }, desc);
      items.push(['⏱️ Treino mais longo', fmtMin(lg.min), MODS[lg.mod].l + ' • ' + fmtDay(lg.data)]);
    }
    var hr = recs.filter(function(x){ return x.fcMax; });
    if(hr.length){
      var h = best(hr, function(x){ return x.fcMax; }, desc);
      items.push(['❤️ Maior FC', Math.round(h.fcMax) + ' bpm', MODS[h.mod].l + ' • ' + fmtDay(h.data)]);
    }
    var wk = {};
    recs.forEach(function(x){ if(x.wi >= 0) wk[x.wi] = (wk[x.wi] || 0) + x.min; });
    var bw = Object.keys(wk).sort(function(a, b){ return wk[b] - wk[a]; })[0];
    if(bw != null) items.push(['📈 Semana mais forte', fmtMin(wk[bw]), 'Semana ' + PLAN[bw]['Sem'] + ' • ' + fmtDay(PLAN[bw]['Início'])]);
    if(!items.length) return empty('Sem recordes no período.');
    return '<div class="pn-recs">' + items.map(function(i){ return '<div class="pn-rec"><span>' + i[0] + '</span><strong>' + i[1] + '</strong><small>' + esc(i[2]) + '</small></div>'; }).join('') + '</div>';
  }

  function leitura(recs, s, prev, r){
    var out = [];
    var pct = s.plan ? s.total / s.plan * 100 : null;
    if(pct != null && s.semanas){
      if(pct >= 90) out.push(['ok', 'Cumpriu ' + Math.round(pct) + '% dos minutos planejados. Consistência boa — mantenha.']);
      else if(pct >= 60) out.push(['warn', 'Cumpriu ' + Math.round(pct) + '% do planejado (' + fmtMin(s.total) + ' de ' + fmtMin(s.plan) + ').']);
      else out.push(['danger', 'Só ' + Math.round(pct) + '% do planejado. Priorize versões curtas dos treinos antes de aumentar carga.']);
    }
    var weeks = weeksOf(r), worst = null;
    ['corrida', 'bike', 'natacao', 'forca'].forEach(function(k){
      if(!modOk(k)) return;
      var plan = sum(weeks.map(function(wi){ return planMod(wi, k); }));
      if(plan < 30) return;
      var p = s.byMod[k].min / plan;
      if(!worst || p < worst.p) worst = {k: k, p: p, plan: plan};
    });
    if(worst && worst.p < 0.7) out.push(['warn', MODS[worst.k].l + ' é a modalidade mais atrasada: ' + Math.round(worst.p * 100) + '% do planejado (' + fmtMin(s.byMod[worst.k].min) + ' de ' + fmtMin(worst.plan) + ').']);
    if(s.joelhoMax != null){
      if(s.joelhoMax >= 4) out.push(['danger', 'Dor no joelho chegou a ' + nf(s.joelhoMax, 0) + '/10. Reduza impacto: troque corrida por bike leve ou natação até voltar a ≤ 3.']);
      else if(s.joelhoMax <= 3) out.push(['ok', 'Joelho sob controle: dor máxima de ' + nf(s.joelhoMax, 0) + '/10 no período.']);
    }
    if(s.rpe != null && s.rpe >= 7) out.push(['warn', 'Esforço médio alto (RPE ' + nf(s.rpe, 1) + '). Na fase de base, a maior parte deve ficar entre 3 e 6.']);
    // salto de volume entre as duas ultimas semanas com treino
    var wk = weeks.map(function(wi){ return {sem: PLAN[wi]['Sem'], min: sum(recs.filter(function(x){ return x.wi === wi; }).map(function(x){ return x.min; }))}; }).filter(function(x){ return x.min > 0; });
    if(wk.length >= 2){
      var a = wk[wk.length - 2], b = wk[wk.length - 1], j = (b.min - a.min) / a.min;
      if(j > 0.3 && b.min - a.min > 40 && a.min >= 90) out.push(['warn', 'Volume subiu ' + Math.round(j * 100) + '% da semana ' + a.sem + ' para a ' + b.sem + '. Aumentos acima de ~30% elevam o risco de lesão.']);
    }
    if(s.ultimo){
      var gap = daysBetween(s.ultimo, todayISO());
      if(gap >= 4 && (r.all || r.dates || r.b >= nowWi())) out.push(['warn', 'Último treino registrado há ' + gap + ' dias (' + fmtDay(s.ultimo) + ').']);
    }
    if(prev && prev.total && s.total){
      var dv = Math.round((s.total - prev.total) / prev.total * 100);
      if(Math.abs(dv) >= 10) out.push([dv > 0 ? 'ok' : 'warn', 'Tempo total ' + (dv > 0 ? 'subiu ' : 'caiu ') + Math.abs(dv) + '% em relação ao período anterior (' + fmtMin(prev.total) + ').']);
    }
    var semRel = recs.filter(function(x){ return x.origem === 'manual' && !x.fc; }).length;
    if(semRel && recs.length && semRel / recs.length > 0.5) out.push(['info', semRel + ' treino(s) lançados à mão sem dados do relógio — ritmo e FC ficam incompletos.']);
    if(!out.length) out.push(['info', 'Sem alertas no período. Continue registrando para a análise ficar mais precisa.']);
    return out.map(function(o){ return '<div class="pn-tip ' + o[0] + '">' + esc(o[1]) + '</div>'; }).join('');
  }

  // ---------- lista de treinos ----------
  var COLS = [
    ['data', 'Data'], ['mod', 'Tipo'], ['treino', 'Treino'], ['min', 'Tempo'], ['km', 'Dist.'],
    ['ritmo', 'Ritmo'], ['fc', 'FC'], ['rpe', 'RPE'], ['joelho', 'Joelho'], ['origem', 'Origem']
  ];
  function sortVal(x, k){
    if(k === 'ritmo') return x.ritmo == null ? null : (x.mod === 'bike' ? -x.ritmo : x.ritmo); // menor = melhor
    if(k === 'mod') return MODS[x.mod].l;
    return x[k] == null || x[k] === '' ? null : x[k];
  }
  function tabela(recs){
    var q = norm(F.busca).trim();
    var list = recs.filter(function(x){ return !q || norm(x.treino + ' ' + MODS[x.mod].l + ' ' + x.obs + ' ' + fmtDay(x.data)).indexOf(q) >= 0; });
    var k = F.ordem;
    list.sort(function(a, b){
      var va = sortVal(a, k), vb = sortVal(b, k);
      if(va == null && vb == null) return 0;
      if(va == null) return 1;
      if(vb == null) return -1;
      var c = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
      return F.desc ? -c : c;
    });
    var head = COLS.map(function(c){ return '<th data-pn-sort="' + c[0] + '"' + (c[0] === k ? ' class="on"' : '') + '>' + c[1] + (c[0] === k ? (F.desc ? ' ▼' : ' ▲') : '') + '</th>'; }).join('');
    var body = list.map(function(x){
      return '<tr>' +
        '<td>' + fmtDay(x.data) + (x.semana ? '<small>S' + x.semana + '</small>' : '') + '</td>' +
        '<td><span class="pn-dot" style="background:' + MODS[x.mod].c + '"></span>' + MODS[x.mod].l + '</td>' +
        '<td class="pn-tl">' + esc(x.treino) + (x.obs ? '<small>' + esc(x.obs) + '</small>' : '') + (x.mapa ? '<button type="button" class="pn-map" data-pn-map="' + esc(x.mapa) + '" data-pn-sid="' + esc(x.sid || '') + '">🗺️ mapa</button>' : '') + '</td>' +
        '<td>' + fmtMin(x.min) + '</td><td>' + distTxt(x.mod, x.km) + '</td><td>' + paceTxt(x.mod, x.ritmo) + '</td>' +
        '<td>' + (x.fc ? Math.round(x.fc) : '–') + (x.fcMax ? '<small>máx ' + Math.round(x.fcMax) + '</small>' : '') + '</td>' +
        '<td>' + (x.rpe != null ? nf(x.rpe, 0) : '–') + '</td>' +
        '<td' + (x.joelho >= 4 ? ' class="bad"' : '') + '>' + (x.joelho != null ? nf(x.joelho, 0) : '–') + '</td>' +
        '<td>' + (x.origem === 'relogio' ? '⌚' : '✍️') + (x.extra ? '<small>extra</small>' : '') + '</td></tr>';
    }).join('');
    var tot = sum(list.map(function(x){ return x.min; }));
    return '<div class="pn-tools"><input type="search" id="pnBusca" placeholder="Buscar treino, observação ou data" value="' + esc(F.busca) + '"/>' +
      '<button type="button" class="pn-btn" data-pn-csv>⬇️ Exportar CSV</button></div>' +
      '<p class="muted pn-foot">' + list.length + ' registro(s) • ' + fmtMin(tot) + ' • toque no título da coluna para ordenar. ⌚ relógio • ✍️ manual • "extra" = fora do checklist.</p>' +
      (list.length ? '<div class="pn-tw"><table class="pn-table"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>' : empty('Nenhum treino neste filtro.'));
  }
  function csv(recs){
    var lines = [['data', 'semana', 'modalidade', 'treino', 'minutos', 'distancia_km', 'ritmo', 'fc_media', 'fc_max', 'rpe', 'dor_joelho', 'calorias', 'elevacao_m', 'origem', 'observacoes'].join(';')];
    recs.slice().sort(function(a, b){ return String(a.data).localeCompare(String(b.data)); }).forEach(function(x){
      lines.push([x.data, x.semana || '', MODS[x.mod].l, x.treino, nf(x.min, 1), x.km ? nf(x.km, 3) : '', x.ritmo != null ? paceTxt(x.mod, x.ritmo) : '',
        x.fc ? Math.round(x.fc) : '', x.fcMax ? Math.round(x.fcMax) : '', x.rpe != null ? x.rpe : '', x.joelho != null ? x.joelho : '',
        x.kcal || '', x.gain || '', x.origem === 'relogio' ? 'relógio' : 'manual', x.obs]
        .map(function(v){ v = String(v == null ? '' : v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';'));
    });
    var blob = new Blob(['﻿' + lines.join('\n')], {type: 'text/csv;charset=utf-8'});
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'treinos-triathlon-' + todayISO() + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------- montagem ----------
  function ensure(){
    var view = document.getElementById('view-dashboard');
    if(!view) return null;
    var nav = document.getElementById('painelFiltros');
    if(!nav){
      nav = document.createElement('div'); nav.id = 'painelFiltros';
      var head = view.querySelector('.card');
      view.insertBefore(nav, head ? head.nextSibling : view.firstChild);
      var g = document.createElement('div'); g.id = 'painelGeral'; g.setAttribute('data-pn-part', 'geral');
      var t = document.createElement('div'); t.id = 'painelTreinos'; t.setAttribute('data-pn-part', 'treinos');
      view.insertBefore(t, nav.nextSibling); view.insertBefore(g, nav.nextSibling);
    }
    return view;
  }

  function filtrosHtml(){
    var per = [['semana', 'Semana atual'], ['4', 'Últimas 4 semanas'], ['8', 'Últimas 8 semanas'], ['12', 'Últimas 12 semanas']]
      .concat(etapas().map(function(e){ return ['etapa:' + e, 'Etapa ' + e]; }))
      .concat([['tudo', 'Todo o plano'], ['datas', 'Escolher datas…']]);
    var mods = [['todas', 'Todas'], ['corrida', '🏃 Corrida'], ['bike', '🚴 Bike'], ['natacao', '🏊 Natação'], ['forca', '🏋️ Força'], ['aerobico', 'Só aeróbico (sem força)']];
    var ors = [['todas', 'Todas'], ['relogio', '⌚ Relógio'], ['manual', '✍️ Manual']];
    function sel(id, opts, v){ return '<select id="' + id + '">' + opts.map(function(o){ return '<option value="' + esc(o[0]) + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; }
    var changed = F.periodo !== DEF.periodo || F.mod !== DEF.mod || F.origem !== DEF.origem;
    return '<div class="pn-nav">' + SECOES.map(function(s){ return '<button type="button" class="pn-sec' + (F.secao === s[0] ? ' on' : '') + '" data-pn-sec="' + s[0] + '">' + s[1] + '</button>'; }).join('') + '</div>' +
      '<div class="card pn-filters" data-pn-part="filtros">' +
        '<div class="pn-fgrid"><label>Período' + sel('pnPeriodo', per, F.periodo) + '</label>' +
        '<label>Modalidade' + sel('pnMod', mods, F.mod) + '</label>' +
        '<label>Origem' + sel('pnOrigem', ors, F.origem) + '</label></div>' +
        (F.periodo === 'datas' ? '<div class="pn-fgrid two"><label>De<input type="date" id="pnDe" value="' + esc(F.de) + '"/></label><label>Até<input type="date" id="pnAte" value="' + esc(F.ate) + '"/></label></div>' : '') +
        '<div class="pn-fsum"><span>📆 ' + esc(rangeLabel()) + '</span>' + (changed ? '<button type="button" class="linkbtn" data-pn-reset>limpar filtros</button>' : '') + '</div>' +
      '</div>';
  }

  function renderGeral(all){
    var r = range(), recs = filtered(all, r), s = summarize(recs, r);
    var pr = prevRange(r), prev = pr ? summarize(filtered(all, pr), pr) : null;
    var avgWeek = s.semanas ? s.total / s.semanas : null, prevAvg = prev && prev.semanas ? prev.total / prev.semanas : null;
    var pct = s.plan ? Math.round(s.total / s.plan * 100) : null;
    var kp = [];
    kp.push(kpi('Treinos', s.n, s.dias + ' dia(s) treinado(s) • ' + s.semanasAtivas + ' de ' + s.semanas + ' semana(s) ativas', prev ? delta(s.n, prev.n) : ''));
    kp.push(kpi('Tempo total', fmtMin(s.total), avgWeek != null ? 'Média de ' + fmtMin(avgWeek) + ' por semana' : '', prev ? delta(s.total, prev.total) : ''));
    kp.push(kpi('Cumprimento do plano', pct != null ? pct + '%' : '–', s.plan ? fmtMin(s.total) + ' de ' + fmtMin(s.plan) + ' planejados' + (weeksOf(r).indexOf(nowWi()) >= 0 ? ' (semana atual até hoje)' : '') : 'Sem plano para este filtro', prev && prev.plan ? delta(pct, Math.round(prev.total / prev.plan * 100)) : '', pct == null ? '' : pct >= 90 ? 'good' : pct >= 60 ? 'mid' : 'bad'));
    kp.push(kpi('Checklist', s.tasks ? Math.round(s.done / s.tasks * 100) + '%' : '–', s.done + ' de ' + s.tasks + ' itens marcados'));
    ['corrida', 'bike', 'natacao'].forEach(function(k){
      if(!modOk(k)) return;
      var b = s.byMod[k], pb = prev ? prev.byMod[k] : null;
      if(!b.km && !(pb && pb.km) && F.mod === 'todas') return;
      kp.push(kpi(MODS[k].i + ' ' + MODS[k].l, distTxt(k, b.km), (b.n ? b.n + ' treino(s)' : 'sem treinos') + (b.km && b.mov ? ' • ' + paceTxt(k, pace(k, b.mov, b.km)) : ''), pb ? delta(b.km, pb.km) : ''));
    });
    kp.push(kpi('FC média', s.fc ? Math.round(s.fc) + ' bpm' : '–', s.fcMax ? 'Máxima ' + Math.round(s.fcMax) + ' bpm' : 'Precisa de treinos do relógio', prev && prev.fc ? delta(s.fc, prev.fc, true) : ''));
    kp.push(kpi('Esforço (RPE)', s.rpe != null ? nf(s.rpe, 1) + '/10' : '–', s.nRpe ? s.nRpe + ' registro(s) • meta 3 a 6' : 'Lance o RPE ao registrar o treino', prev && prev.rpe != null ? delta(s.rpe, prev.rpe, true) : '', s.rpe >= 7 ? 'bad' : ''));
    kp.push(kpi('Dor no joelho', s.joelho != null ? nf(s.joelho, 1) + '/10' : '–', s.joelhoMax != null ? 'Máxima ' + nf(s.joelhoMax, 0) + '/10 • meta ≤ 3' : 'Sem registros no período', prev && prev.joelho != null ? delta(s.joelho, prev.joelho, true) : '', s.joelhoMax >= 4 ? 'bad' : s.joelhoMax != null && s.joelhoMax <= 3 ? 'good' : ''));
    if(s.kcal || s.gain) kp.push(kpi('Gasto e subida', s.kcal ? nf(s.kcal, 0) + ' kcal' : '–', s.gain ? '+' + nf(s.gain, 0) + ' m de elevação' : 'Dados do relógio', prev && prev.kcal ? delta(s.kcal, prev.kcal) : ''));
    if(s.sono != null) kp.push(kpi('Sono médio', nf(s.sono, 1) + 'h', 'Do Controle semanal • meta 7h+', prev && prev.sono ? delta(s.sono, prev.sono) : ''));

    var cmp = pr ? '<p class="muted pn-foot">Setas comparam com o período anterior equivalente (' + esc(rangeLabel(pr)) + ').</p>' : '';
    return '<div class="dashboard-grid pn-kpis">' + kp.join('') + '</div>' + cmp +
      '<div class="card"><h2>Leitura do período</h2><div class="pn-tips">' + leitura(recs, s, prev, r) + '</div></div>' +
      '<div class="card"><h2>Minutos por semana e modalidade</h2>' + chartWeeks(recs, r) + '<p class="muted pn-foot">Barras empilhadas: tempo feito por modalidade. Traço amarelo: minutos planejados. Passe o dedo/mouse na barra para ver o detalhe.</p></div>' +
      '<div class="card"><h2>Feito × planejado por modalidade</h2>' + modBars(s, r) + '</div>' +
      '<div class="card"><h2>Evolução de ritmo e frequência cardíaca</h2>' + chartRitmo(recs) + '</div>' +
      (modOk('corrida') ? '<div class="card"><h2>Joelho × volume de corrida</h2>' + chartJoelho(recs, r) + '</div>' : '') +
      '<div class="grid pn-two"><div class="card"><h2>Dias da semana</h2>' + weekdayChart(recs) + '</div>' +
      '<div class="card"><h2>Recordes do período</h2>' + recordes(recs) + '</div></div>';
  }

  var lastAll = [];
  function render(){
    var view = ensure();
    if(!view) return;
    lastAll = collect();
    var nav = document.getElementById('painelFiltros');
    nav.innerHTML = filtrosHtml();
    if(F.secao === 'geral') document.getElementById('painelGeral').innerHTML = renderGeral(lastAll);
    if(F.secao === 'treinos') document.getElementById('painelTreinos').innerHTML = '<div class="card"><div class="section-head"><h2>Todos os treinos</h2></div>' + tabela(filtered(lastAll, range())) + '</div>';
    tag(view);
    applySection(view);
  }

  // Marca as partes antigas do dashboard para mostrar so a secao escolhida.
  function tag(view){
    function mark(el, p){ if(el) el.setAttribute('data-pn-part', p); }
    mark(document.getElementById('dashboardMetrics'), 'semana');
    var ins = document.getElementById('dashboardInsight'); mark(ins && ins.closest('.card'), 'semana');
    var his = document.getElementById('dashboardHistory'); mark(his && his.closest('.card'), 'semana');
    mark(document.getElementById('sessoesDashboard'), 'semana');
    mark(document.getElementById('cargasDashboard'), 'cargas');
  }
  function applySection(view){
    view = view || document.getElementById('view-dashboard');
    if(!view) return;
    view.querySelectorAll('[data-pn-part]').forEach(function(el){
      var p = el.getAttribute('data-pn-part');
      var show = p === F.secao || (p === 'filtros' && F.secao !== 'semana');
      el.style.display = show ? '' : 'none';
    });
  }

  function rerender(){ try{ renderDashboard(); }catch(e){ render(); } }

  document.addEventListener('change', function(e){
    var id = e.target && e.target.id;
    if(id === 'pnPeriodo'){
      F.periodo = e.target.value;
      if(F.periodo === 'datas' && !F.de && !F.ate){ F.ate = todayISO(); F.de = addDays(F.ate, -29); }
    }else if(id === 'pnMod'){
      F.mod = e.target.value;
      if(['corrida', 'bike', 'natacao'].indexOf(F.mod) >= 0) F.ritmo = F.mod;
    }else if(id === 'pnOrigem') F.origem = e.target.value;
    else if(id === 'pnDe') F.de = e.target.value;
    else if(id === 'pnAte') F.ate = e.target.value;
    else return;
    persist(); rerender();
  });
  var buscaTimer = null;
  document.addEventListener('input', function(e){
    if(!e.target || e.target.id !== 'pnBusca') return;
    F.busca = e.target.value;
    clearTimeout(buscaTimer);
    buscaTimer = setTimeout(function(){
      persist();
      var box = document.getElementById('painelTreinos');
      if(!box) return;
      var pos = e.target.selectionStart;
      box.innerHTML = '<div class="card"><div class="section-head"><h2>Todos os treinos</h2></div>' + tabela(filtered(lastAll, range())) + '</div>';
      var inp = document.getElementById('pnBusca');
      if(inp){ inp.focus(); try{ inp.setSelectionRange(pos, pos); }catch(_){} }
    }, 250);
  });
  document.addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-pn-sec],[data-pn-reset],[data-pn-ritmo],[data-pn-sort],[data-pn-csv],[data-pn-map]') : null;
    if(!t) return;
    if(t.hasAttribute('data-pn-sec')){
      F.secao = t.getAttribute('data-pn-sec'); persist();
      render();
      if(F.secao === 'cargas' || F.secao === 'semana') rerender();
      return;
    }
    if(t.hasAttribute('data-pn-reset')){ F.periodo = DEF.periodo; F.mod = DEF.mod; F.origem = DEF.origem; F.de = ''; F.ate = ''; persist(); rerender(); return; }
    if(t.hasAttribute('data-pn-ritmo')){ F.ritmo = t.getAttribute('data-pn-ritmo'); persist(); render(); return; }
    if(t.hasAttribute('data-pn-sort')){
      var k = t.getAttribute('data-pn-sort');
      if(F.ordem === k) F.desc = !F.desc; else { F.ordem = k; F.desc = (k === 'data' || k === 'min' || k === 'km' || k === 'fc' || k === 'rpe' || k === 'joelho'); }
      persist(); render(); return;
    }
    if(t.hasAttribute('data-pn-csv')){ csv(filtered(lastAll, range()).filter(function(x){ var q = norm(F.busca).trim(); return !q || norm(x.treino + ' ' + MODS[x.mod].l + ' ' + x.obs + ' ' + fmtDay(x.data)).indexOf(q) >= 0; })); return; }
    if(t.hasAttribute('data-pn-map')){
      if(window.TRI_ANALISE){ var sid = t.getAttribute('data-pn-sid'); window.TRI_ANALISE.open(t.getAttribute('data-pn-map'), sid ? state.sessions[sid] : null); }
    }
  });

  function addStyles(){
    if(document.getElementById('pn-styles')) return;
    var st = document.createElement('style'); st.id = 'pn-styles';
    st.textContent =
      '.pn-nav{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:0 0 12px}' +
      '.pn-sec{border:1px solid rgba(255,255,255,.1);background:rgba(20,28,47,.92);color:var(--muted);border-radius:14px;padding:10px 4px;font-weight:900;font-size:.8rem}' +
      '.pn-sec.on{background:rgba(56,189,248,.18);border-color:rgba(56,189,248,.45);color:#e0f2fe}' +
      '.pn-filters{padding:12px 14px}.pn-fgrid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}.pn-fgrid.two{grid-template-columns:1fr 1fr;margin-top:10px}' +
      '.pn-fgrid label{display:grid;gap:4px;font-size:.76rem;font-weight:800;color:var(--muted)}' +
      '.pn-fgrid select,.pn-fgrid input{width:100%;padding:9px 10px;border-radius:12px;font-size:.86rem}' +
      '.pn-fsum{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:10px;font-size:.82rem;color:#cbd5e1;font-weight:700;flex-wrap:wrap}' +
      '.pn-kpis{margin-bottom:6px}.pn-kpi .pn-dl{margin-top:2px}.pn-kpi.good strong{color:#86efac}.pn-kpi.mid strong{color:#fde68a}.pn-kpi.bad strong{color:#fda4af}' +
      '.pn-d{font-style:normal;font-size:.74rem;font-weight:900;border-radius:999px;padding:2px 7px;display:inline-block}' +
      '.pn-d.up{color:#bbf7d0;background:rgba(52,211,153,.12)}.pn-d.down{color:#fecdd3;background:rgba(251,113,133,.12)}.pn-d.flat{color:#cbd5e1;background:rgba(255,255,255,.06)}' +
      '.pn-foot{font-size:.8rem;margin:6px 2px 12px;line-height:1.4}.card .pn-foot{margin:8px 0 0}.pn-empty{font-size:.88rem;line-height:1.45;padding:6px 0}' +
      '.pn-chart{width:100%;height:auto;max-height:320px;display:block;margin-top:6px}' +
      '.pn-legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px;font-size:.76rem;color:var(--muted);font-weight:700}.pn-legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}' +
      '.pn-tips{display:grid;gap:8px}.pn-tip{padding:10px 12px;border-radius:12px;font-size:.88rem;line-height:1.4;border:1px solid}' +
      '.pn-tip.ok{background:rgba(52,211,153,.08);border-color:rgba(52,211,153,.25);color:#d1fae5}.pn-tip.warn{background:rgba(251,191,36,.08);border-color:rgba(251,191,36,.28);color:#fef3c7}' +
      '.pn-tip.danger{background:rgba(251,113,133,.1);border-color:rgba(251,113,133,.32);color:#ffe4e6}.pn-tip.info{background:rgba(56,189,248,.07);border-color:rgba(56,189,248,.2);color:#e0f2fe}' +
      '.pn-mrow{margin-top:12px}.pn-mtop{display:flex;justify-content:space-between;gap:10px;font-size:.88rem;align-items:baseline}.pn-mtop span{font-weight:800}.pn-mtop small{color:var(--muted);font-weight:700;margin-left:4px}' +
      '.pn-mtop em{font-style:normal;font-size:.76rem;border-radius:999px;padding:2px 6px;margin-left:4px}.pn-mtop em.ok{background:rgba(52,211,153,.14);color:#bbf7d0}.pn-mtop em.mid{background:rgba(251,191,36,.14);color:#fde68a}.pn-mtop em.low{background:rgba(251,113,133,.14);color:#fecdd3}' +
      '.pn-bar{height:10px;border-radius:999px;background:rgba(148,163,184,.18);overflow:hidden;margin-top:6px}.pn-bar>div{height:100%;border-radius:999px}.pn-mx{display:block;color:var(--muted);font-size:.76rem;margin-top:4px}' +
      '.pn-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:4px}.pn-chip{border:1px solid rgba(255,255,255,.12);background:transparent;color:var(--muted);border-radius:999px;padding:6px 11px;font-weight:800;font-size:.8rem}.pn-chip.on{background:rgba(56,189,248,.16);border-color:rgba(56,189,248,.4);color:#e0f2fe}' +
      '.pn-two{display:grid;grid-template-columns:1fr;gap:0 14px}' +
      '.pn-wd{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;text-align:center}.pn-wdb{height:90px;border-radius:10px;background:rgba(148,163,184,.1);display:flex;align-items:flex-end;overflow:hidden}' +
      '.pn-wdb>div{width:100%;background:linear-gradient(180deg,#38bdf8,#0ea5e9);border-radius:10px 10px 0 0}.pn-wdc strong{display:block;font-size:.8rem;margin-top:6px}.pn-wdc small{display:block;color:var(--muted);font-size:.66rem;line-height:1.25}' +
      '.pn-recs{display:grid;gap:8px}.pn-rec{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:9px 11px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06)}' +
      '.pn-rec span{font-size:.82rem;font-weight:800;color:#cbd5e1}.pn-rec strong{font-size:.95rem;text-align:right}.pn-rec small{grid-column:1/-1;color:var(--muted);font-size:.74rem}' +
      '.pn-tools{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px}.pn-tools input{flex:1;min-width:180px;padding:9px 11px;border-radius:12px}' +
      '.pn-btn{border:1px solid rgba(56,189,248,.3);background:rgba(56,189,248,.1);color:#e0f2fe;border-radius:12px;padding:9px 12px;font-weight:900;font-size:.84rem}' +
      '.pn-tw{overflow-x:auto;margin-top:6px}.pn-table{width:100%;border-collapse:collapse;font-size:.84rem;min-width:720px}' +
      '.pn-table th{text-align:left;color:var(--muted);font-size:.72rem;font-weight:800;padding:8px 6px;border-bottom:1px solid var(--line);cursor:pointer;white-space:nowrap;user-select:none}.pn-table th.on{color:#e0f2fe}' +
      '.pn-table td{padding:9px 6px;border-bottom:1px solid rgba(255,255,255,.05);font-variant-numeric:tabular-nums;vertical-align:top;white-space:nowrap}' +
      '.pn-table td small{display:block;color:var(--muted);font-size:.7rem;margin-top:2px;white-space:normal}.pn-table td.pn-tl{white-space:normal;min-width:180px}.pn-table td.bad{color:#fda4af;font-weight:900}' +
      '.pn-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}' +
      '.pn-map{display:inline-block;margin-top:4px;border:1px solid rgba(56,189,248,.3);background:rgba(56,189,248,.08);color:#bae6fd;border-radius:999px;padding:3px 9px;font-size:.72rem;font-weight:800}' +
      '@media(max-width:560px){.pn-fgrid{grid-template-columns:1fr 1fr}.pn-fgrid label:first-child{grid-column:1/-1}.pn-sec{font-size:.72rem}}' +
      '@media(min-width:740px){.pn-two{grid-template-columns:1fr 1fr}}';
    document.head.appendChild(st);
  }

  // ---------- ligacoes ----------
  window.TRI_PAINEL = {semanaOk: semanaOk, label: function(){ return rangeLabel(); }, registros: function(){ return collect(); }};
  addStyles();
  var orig = renderDashboard;
  renderDashboard = function(){
    var r = orig.apply(this, arguments);
    try{ render(); }catch(e){ try{ console.error('painel v30', e); }catch(_){} }
    return r;
  };
  window.addEventListener('tri-relogio-aplicado', function(){ try{ render(); }catch(e){} });
  window.addEventListener('tri-outbox-sent', function(){ try{ render(); }catch(e){} });
  try{ render(); }catch(e){ try{ console.error('painel v30', e); }catch(_){} }
})();
