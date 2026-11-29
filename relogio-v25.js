// v25 - Treinos do relogio (Amazfit/Zepp -> intervals.icu -> Neon, tabela atividades_relogio).
// Corrida, bike, natacao e brick registrados no relogio marcam o checklist sozinhos, na semana
// da data do treino, com tempo, distancia, ritmo e frequencia cardiaca.
// Registro feito a mao no app sempre vale mais que o do relogio e nunca e sobrescrito.
(function(){
  if(!window.TRAINING_DATA || !window.TRAINING_DATA.plano25) return;

  var TABLE = 'atividades_relogio', LOG = 'sync_relogio_log';
  var DAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  var acts = null, lastLog = null, loading = false;

  if(!state.relogioIgnorados) state.relogioIgnorados = {};

  function norm(v){ return String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function fmtDay(iso){ var p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
  function round2(n){ return Math.round(n * 100) / 100; }
  function client(){ try{ return (cloudReady && supabaseClient) ? supabaseClient : null; }catch(e){ return null; } }

  // Mesmas regras do registro manual (sessoes-v23.js).
  function taskMod(title){
    var t = norm(title);
    if(/prova|gp triathlon|race/.test(t)) return 'prova';
    if(/brick|transicao/.test(t)) return 'brick';
    if(/speed|bike|bicicleta|ciclismo/.test(t)) return 'bike';
    if(/natacao|piscina|praia/.test(t)) return 'natacao';
    if(/academia|forca|ativacao|manutencao|core/.test(t)) return 'forca';
    if(/corrida|longao/.test(t)) return 'corrida';
    return 'outro';
  }
  function actMod(tipo){
    var t = norm(tipo);
    if(/swim/.test(t)) return 'natacao';
    if(/ride|bike|cycl/.test(t)) return 'bike';
    if(/run|walk|hike/.test(t)) return /walk|hike/.test(t) ? null : 'corrida';
    return null; // forca/HIIT ficam com o registro da academia
  }
  function weekIndexForDate(iso){
    var idx = -1;
    data.plano25.forEach(function(w, i){ if(String(w['Início']) <= String(iso).slice(0, 10)) idx = i; });
    if(idx < 0) return -1;
    var start = new Date(data.plano25[idx]['Início'] + 'T00:00:00'), d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
    return (d - start) / 86400000 < 7 ? idx : -1;
  }
  function weekday(iso){ return DAYS[new Date(String(iso).slice(0, 10) + 'T12:00:00').getDay()]; }

  // Tempo do treino: o "tempo em movimento" do Zepp as vezes sai muito baixo (pedal de 48 min
  // com 14 min em movimento). Abaixo de metade do tempo total, vale o tempo total.
  function minutes(r){
    var mov = Number(r.tempo_movimento_s) || 0, tot = Number(r.duracao_s) || 0;
    return (mov && (!tot || mov >= tot * 0.5) ? mov : (tot || mov)) / 60;
  }

  function cleanActs(rows){
    var list = (rows || []).map(function(r){
      return {id: String(r.id), data: String(r.data_treino || '').slice(0, 10), inicio: r.inicio || r.data_treino, tipo: r.tipo, mod: actMod(r.tipo),
        min: minutes(r), km: (Number(r.distancia_m) || 0) / 1000,
        fc: r.fc_media != null ? Number(r.fc_media) : null, fcMax: r.fc_max != null ? Number(r.fc_max) : null, nome: r.nome || ''};
    }).filter(function(a){ return a.mod && a.data && a.min > 0 && !state.relogioIgnorados[a.id]; })
      .sort(function(a, b){ return String(a.inicio).localeCompare(String(b.inicio)); });
    // O intervals.icu pode repetir a mesma atividade: mesma modalidade com inicio a menos de 3 min.
    var out = [];
    list.forEach(function(a){
      var dup = out.some(function(b){ return b.mod === a.mod && Math.abs(new Date(b.inicio) - new Date(a.inicio)) < 180000; });
      if(!dup) out.push(a);
    });
    return out;
  }

  function relogioInfo(list){
    return list.map(function(a){ return {id: a.id, tipo: a.tipo, fc_media: a.fc, fc_max: a.fcMax}; });
  }

  function sessionFor(task, w, list){
    var mod = taskMod(task.title), x = {relogio: relogioInfo(list)};
    var s = {semana: w['Sem'], tarefa_id: task.id, treino: task.title, modalidade: mod === 'prova' ? 'prova' : mod,
      data_treino: list[list.length - 1].data, rpe: null, dor_joelho: null, observacoes: '', origem: 'relogio',
      duracao_min: null, distancia_km: null, dados_json: x, savedAt: ''};
    if(mod === 'brick'){
      var bike = list.filter(function(a){ return a.mod === 'bike'; }), run = list.filter(function(a){ return a.mod === 'corrida'; });
      function sum(arr, k){ return arr.reduce(function(n, a){ return n + a[k]; }, 0); }
      x.bike_min = round2(sum(bike, 'min')); x.bike_km = round2(sum(bike, 'km'));
      x.corrida_min = round2(sum(run, 'min')); x.corrida_km = round2(sum(run, 'km'));
      s.duracao_min = round2(x.bike_min + x.corrida_min);
      s.distancia_km = round2(x.bike_km + x.corrida_km) || null;
    }else{
      s.duracao_min = round2(list.reduce(function(n, a){ return n + a.min; }, 0));
      var km = list.reduce(function(n, a){ return n + a.km; }, 0);
      s.distancia_km = km ? (mod === 'natacao' ? Math.round(km * 1000) / 1000 : round2(km)) : null;
    }
    return s;
  }

  // Distribui as atividades pelos itens do checklist de cada semana.
  function assign(list){
    var byWeek = {}, extras = [];
    list.forEach(function(a){
      var wi = weekIndexForDate(a.data);
      if(wi < 0){ extras.push(a); return; }
      (byWeek[wi] = byWeek[wi] || []).push(a);
    });
    var result = {}; // taskId -> {w, task, list}
    Object.keys(byWeek).forEach(function(wi){
      var w = data.plano25[wi], tasks = weekTasks(w), pending = byWeek[wi].slice();
      // Treino ja registrado a mao no mesmo dia e na mesma modalidade: e o mesmo treino, nao conta de novo.
      pending = pending.filter(function(a){
        return !tasks.some(function(t){
          var s = state.sessions[t.id];
          if(!s || s.origem === 'relogio' || String(s.data_treino).slice(0, 10) !== a.data) return false;
          return s.modalidade === a.mod || (s.modalidade === 'brick' && (a.mod === 'bike' || a.mod === 'corrida'));
        });
      });
      function free(t){ var s = state.sessions[t.id]; return !result[t.id] && !(s && s.origem !== 'relogio'); }
      function take(t, items){ result[t.id] = {w: w, task: t, list: items}; items.forEach(function(a){ pending.splice(pending.indexOf(a), 1); }); }
      // 1) bike + corrida no mesmo dia = brick
      tasks.filter(function(t){ return taskMod(t.title) === 'brick' && free(t); }).forEach(function(t){
        var dates = {};
        pending.forEach(function(a){ (dates[a.data] = dates[a.data] || {})[a.mod] = true; });
        var day = Object.keys(dates).filter(function(d){ return dates[d].bike && dates[d].corrida; })[0];
        if(day) take(t, pending.filter(function(a){ return a.data === day && (a.mod === 'bike' || a.mod === 'corrida'); }));
      });
      // 2) cada atividade no item da mesma modalidade, de preferencia o do mesmo dia da semana
      pending.slice().forEach(function(a){
        var cands = tasks.filter(function(t){ return taskMod(t.title) === a.mod && free(t); });
        var t = cands.filter(function(c){ return c.day === weekday(a.data); })[0] || cands[0];
        // 3) sem item livre: corrida longa ou bike pode fechar o brick ("bike + corrida OU longao")
        if(!t) t = tasks.filter(function(c){ return taskMod(c.title) === 'brick' && free(c) && (a.mod === 'bike' || /longao/.test(norm(c.title))); })[0];
        if(t) take(t, [a]); else extras.push(a);
      });
    });
    return {tasks: result, extras: extras};
  }

  var lastExtras = [];
  function apply(){
    if(!acts) return;
    var r = assign(cleanActs(acts)), changed = false;
    // Remove marcacoes antigas do relogio que nao valem mais.
    Object.keys(state.sessions).forEach(function(id){
      var s = state.sessions[id];
      if(s && s.origem === 'relogio' && !r.tasks[id]){ delete state.sessions[id]; state.done[id] = false; changed = true; }
    });
    Object.keys(r.tasks).forEach(function(id){
      var it = r.tasks[id], s = sessionFor(it.task, it.w, it.list), cur = state.sessions[id];
      if(cur && cur.origem === 'relogio' && JSON.stringify(cur) === JSON.stringify(s)) return;
      state.sessions[id] = s; state.done[id] = true; changed = true;
    });
    lastExtras = r.extras;
    if(changed){ save(); try{ renderChecklist(); renderDashboard(); }catch(e){} }
    else renderStatus();
  }

  async function load(){
    var c = client();
    if(!c || loading) return;
    loading = true;
    try{
      var res = await c.from(TABLE).select('*').eq('device_id', CLOUD_DEVICE_ID).order('inicio', {ascending: true}).limit(2000);
      if(!res.error && Array.isArray(res.data)) acts = res.data;
      var lg = await c.from(LOG).select('*').order('created_at', {ascending: false}).limit(1);
      if(!lg.error && lg.data && lg.data[0]) lastLog = lg.data[0];
    }catch(e){}
    loading = false;
    apply();
  }

  function renderStatus(){
    var card = document.getElementById('checklist');
    if(!card) return;
    var el = document.getElementById('relogioStatus');
    if(!el){ el = document.createElement('div'); el.id = 'relogioStatus'; card.parentNode.insertBefore(el, card); }
    if(!lastLog && !acts){ el.className = 'relogio-status hidden'; return; }
    var when = lastLog ? new Date(lastLog.created_at) : null;
    var whenTxt = when ? when.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'}) + ' ' + when.toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'}) : '';
    var ok = lastLog ? lastLog.ok : true;
    var ex = lastExtras.filter(function(a){ return weekIndexForDate(a.data) === selectedWeek; });
    el.className = 'relogio-status ' + (ok ? 'ok' : 'warn');
    el.innerHTML = '<strong>⌚ Relógio</strong> ' + (lastLog ? (ok ? 'sincronizado em ' + whenTxt : 'falha na última sincronização (' + whenTxt + '): ' + esc(lastLog.mensagem)) : 'aguardando a primeira sincronização') +
      (ex.length ? '<small>Sem item no checklist: ' + ex.map(function(a){ return esc(a.tipo) + ' ' + fmtDay(a.data) + ' (' + Math.round(a.min) + ' min)'; }).join(', ') + '</small>' : '');
  }

  // Mostra o relogio e a frequencia cardiaca nos itens marcados por ele.
  function decorateWatch(){
    document.querySelectorAll('#checklist .sess-box[data-sess-task]').forEach(function(box){
      var s = state.sessions[box.getAttribute('data-sess-task')];
      if(!s || s.origem !== 'relogio') return;
      var strong = box.querySelector('.sess-done strong');
      if(!strong || strong.getAttribute('data-relogio')) return;
      var fcs = ((s.dados_json && s.dados_json.relogio) || []).map(function(r){ return Number(r.fc_media); }).filter(function(v){ return v > 0; });
      var fc = fcs.length ? ' • FC ' + Math.round(fcs.reduce(function(a, b){ return a + b; }, 0) / fcs.length) + ' bpm' : '';
      strong.textContent = strong.textContent.replace(/^Feito/, '⌚ Feito') + fc;
      strong.setAttribute('data-relogio', '1');
    });
  }

  // Apagar um registro que veio do relogio: o app passa a ignorar aquela atividade.
  document.addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-sess-del]') : null;
    if(!t) return;
    var id = t.getAttribute('data-sess-del'), s = state.sessions[id];
    if(!s || s.origem !== 'relogio') return;
    var ids = ((s.dados_json && s.dados_json.relogio) || []).map(function(a){ return a.id; });
    setTimeout(function(){
      if(state.sessions[id]) return; // cancelou
      ids.forEach(function(a){ state.relogioIgnorados[a] = true; });
      save(); apply();
    }, 0);
  }, true);

  function addStyles(){
    if(document.getElementById('relogio-styles')) return;
    var st = document.createElement('style'); st.id = 'relogio-styles';
    st.textContent = '.relogio-status{margin:0 0 12px;padding:10px 12px;border-radius:14px;font-size:.84rem;line-height:1.4}.relogio-status.hidden{display:none}' +
      '.relogio-status.ok{background:rgba(56,189,248,.07);border:1px solid rgba(56,189,248,.2);color:#cbd5e1}.relogio-status.ok strong{color:#e0f2fe}' +
      '.relogio-status.warn{background:rgba(251,191,36,.08);border:1px solid rgba(251,191,36,.28);color:#fde68a}' +
      '.relogio-status small{display:block;margin-top:4px;color:#94a3b8}';
    document.head.appendChild(st);
  }

  // Mantem o aviso no checklist a cada redesenho.
  var orig = renderChecklist;
  renderChecklist = function(){ var r = orig.apply(this, arguments); try{ renderStatus(); decorateWatch(); }catch(e){} return r; };

  addStyles();
  window.TRI_RELOGIO = {reload: load};
  var tries = 0;
  (function wait(){
    if(client() || tries > 20){ setTimeout(load, 1500); return; }
    tries++; setTimeout(wait, 500);
  })();
  setInterval(load, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', function(){ if(!document.hidden) load(); });
})();
