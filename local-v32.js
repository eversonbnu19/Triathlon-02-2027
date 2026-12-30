// v32 - Onde treinar: Blumenau ou Navegantes (a partir da semana 19, 28/12/2026).
//   Blumenau:   academia (A/B/C), corrida, bike ergometrica e natacao na piscina.
//   Navegantes: academia em casa sem equipamento (treino D), corrida, natacao no mar e pedal de rua.
// O local e escolhido no app: "Onde voce esta agora" vale para todos os treinos em aberto, e cada
// treino pode ser trocado no botao 📍 do proprio item. Treino ja feito guarda o local em que foi feito.
// Os minutos do plano nao mudam: so o tipo e o local do treino.
(function(){
  if(!window.TRAINING_DATA || !window.TRAINING_DATA.plano25) return;

  var START = '2026-12-28'; // inicio da semana 19
  var LOCAL = {blu: 'Blumenau', nav: 'Navegantes'};

  if(!state.taskLocal) state.taskLocal = {};
  if(!state.localAtual) state.localAtual = 'blu';

  function norm(v){ return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function applies(w){ return !!w && String(w['Início']) >= START; }
  function minutes(title){
    var m = String(title).match(/(\d+\s*(?:-\s*\d+\s*)?min(?:\s*\+\s*\d+\s*min)?)/);
    return m ? ' ' + m[1].replace(/\s+/g, ' ') : '';
  }
  function kind(title){
    var t = norm(title);
    if(/prova|gp triathlon|race/.test(t)) return 'prova';
    if(/brick|transicao/.test(t)) return 'brick';
    if(/speed|bike|bicicleta|ciclismo/.test(t)) return 'bike';
    if(/natacao|piscina|praia/.test(t)) return 'natacao';
    if(/academia|forca|ativacao|manutencao|core/.test(t)) return 'forca';
    if(/corrida|longao/.test(t)) return 'corrida';
    return 'outro';
  }
  function localOf(id){
    var l = state.taskLocal[id];
    if(l) return l;
    // treino ja feito sem local escolhido: fica com o local atual na hora em que foi visto feito
    if(state.done[id]){ state.taskLocal[id] = state.localAtual; try{ save(); }catch(e){} return state.localAtual; }
    return state.localAtual;
  }
  function adapt(title, local){
    var min = minutes(title), k = kind(title);
    if(k === 'natacao') return local === 'nav' ? 'Natação no mar (Navegantes)' + min : 'Natação piscina (Blumenau)' + min;
    if(k === 'bike') return local === 'nav' ? 'Pedal de rua (Navegantes)' + min : 'Bike ergométrica (Blumenau)' + min;
    if(k === 'brick') return local === 'nav' ? 'Brick: pedal de rua + corrida' + min : 'Brick: bike ergométrica + corrida' + min;
    if(k === 'forca'){
      if(local === 'nav') return 'Academia em casa (sem equipamento)' + min;
      return /academia/.test(norm(title)) ? title : 'Academia ' + title.charAt(0).toLowerCase() + title.slice(1);
    }
    if(k === 'corrida') return title + ' • ' + LOCAL[local];
    return title;
  }

  var baseWeekTasks = weekTasks;
  weekTasks = function(w){
    var list = baseWeekTasks.apply(this, arguments);
    if(!applies(w)) return list;
    return list.map(function(t){
      var l = localOf(t.id);
      return Object.assign({}, t, {title: adapt(t.title, l), planTitle: t.title, local: l});
    });
  };

  // ---------- tela ----------
  function bar(){
    return '<div class="loc-bar" id="locBar"><span>📍 Onde você está agora</span>' +
      '<div class="loc-seg">' + ['blu', 'nav'].map(function(k){ return '<button type="button" data-loc-now="' + k + '" class="' + (state.localAtual === k ? 'on' : '') + '">' + LOCAL[k] + '</button>'; }).join('') + '</div>' +
      '<small>Vale para os treinos em aberto. Para trocar um treino só, toque no 📍 dele.</small></div>';
  }
  function decorate(){
    var box = document.getElementById('checklist');
    if(!box) return;
    var old = document.getElementById('locBar'); if(old) old.remove();
    var w = data.plano25[selectedWeek];
    if(!applies(w)) return;
    box.insertAdjacentHTML('beforebegin', bar());
    var tasks = weekTasks(w);
    box.querySelectorAll('.check-item').forEach(function(label, i){
      var t = tasks[i];
      if(!t || kind(t.planTitle) === 'prova' || kind(t.planTitle) === 'outro') return;
      var meta = label.querySelector('.task-meta');
      if(!meta || meta.querySelector('.loc-chip')) return;
      meta.insertAdjacentHTML('afterbegin', '<button type="button" class="loc-chip ' + t.local + '" data-loc-task="' + t.id + '">📍 ' + LOCAL[t.local] + ' ⇄</button> ');
    });
  }
  var origRender = renderChecklist;
  renderChecklist = function(){ var r = origRender.apply(this, arguments); try{ decorate(); }catch(e){} return r; };

  function rerender(){ try{ renderAll(); }catch(e){ try{ renderChecklist(); }catch(x){} } }
  document.addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-loc-now],[data-loc-task]') : null;
    if(!t) return;
    e.preventDefault(); e.stopPropagation();
    if(t.hasAttribute('data-loc-now')){
      state.localAtual = t.getAttribute('data-loc-now');
    }else{
      var id = t.getAttribute('data-loc-task');
      state.taskLocal[id] = localOf(id) === 'nav' ? 'blu' : 'nav';
      // o registro salvo passa a ter o nome novo do treino
      if(state.sessions && state.sessions[id]){
        var w = data.plano25[selectedWeek], list = weekTasks(w);
        for(var i = 0; i < list.length; i++) if(list[i].id === id) state.sessions[id].treino = list[i].title;
      }
    }
    save(); rerender();
  }, true);

  var st = document.createElement('style');
  st.textContent =
    '.loc-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 12px;padding:10px 12px;border-radius:14px;background:rgba(56,189,248,.07);border:1px solid rgba(56,189,248,.25)}' +
    '.loc-bar>span{font-weight:900;font-size:.9rem;color:#e0f2fe}.loc-bar small{flex-basis:100%;color:#94a3b8;font-size:.78rem}' +
    '.loc-seg{display:flex;gap:6px}.loc-seg button{border:1px solid rgba(255,255,255,.14);background:transparent;color:#cbd5e1;border-radius:10px;padding:7px 12px;font-weight:900;font-size:.84rem}' +
    '.loc-seg button.on{background:#38bdf8;border-color:#38bdf8;color:#082f49}' +
    '.loc-chip{border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.1);color:#bae6fd;border-radius:999px;padding:2px 8px;font-weight:800;font-size:.74rem;margin-right:4px}' +
    '.loc-chip.nav{border-color:rgba(52,211,153,.45);background:rgba(52,211,153,.1);color:#bbf7d0}';
  document.head.appendChild(st);

  window.TRI_LOCAL = {adapt: adapt, applies: applies};
  rerender();
})();
