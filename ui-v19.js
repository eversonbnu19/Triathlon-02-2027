// v19 (ajustado na v23: fila de envio offline; v24: treino e checklist numa tela so) - Limpa campos do treino atual sem apagar o peso anterior.
// v24: ao concluir, o treino e marcado sozinho no checklist da semana (sessoes-v23.js / TRI_GYM).
// Carrega historico do Supabase e preserva a referencia do ultimo treino por exercicio.
(function(){
  if(!window.TRAINING_DATA || !window.TRAINING_DATA.academia) return;

  var TABLE = 'exercicios_registros';
  var VERSION_LABEL = 'v24';
  var startedAt = {}; // hora em que cada treino foi aberto, para medir a duracao
  var CFG = {
    A:{title:'Academia A',subtitle:'Pernas, joelho e quadril',desc:'Base para proteger joelho, melhorar corrida e sustentar o triathlon.',match:'A -',icon:'🏋️'},
    B:{title:'Academia B',subtitle:'Natação, costas e ombro',desc:'Costas, ombro, escápulas e core para melhorar a braçada.',match:'B -',icon:'🏊'},
    C:{title:'Academia C',subtitle:'Manutenção, core e estabilidade',desc:'Controle corporal, estabilidade, core e manutenção.',match:'C -',icon:'⚡'},
    // v32: treino em casa em Navegantes
    D:{title:'Treino D em casa',subtitle:'Navegantes, sem equipamento',desc:'Peso corporal, mochila com garrafas de água, cadeira e toalha.',match:'D -',icon:'🏠'}
  };

  if(!state.exerciseWeights) state.exerciseWeights = {};
  if(!state.gymDone) state.gymDone = {};
  if(!state.exerciseHistory) state.exerciseHistory = {};

  function normalize(v){return String(v||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'');}
  function rows(letter){return data.academia.filter(function(r){return String(r['Treino']||'').indexOf(CFG[letter].match)>=0;});}
  function week(){try{return data.plano25[selectedWeek]['Sem'];}catch(e){return null;}}
  function todayISO(){var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function gym(){return window.TRI_GYM || null;}
  // Para qual treino do checklist este treino vai contar (semana e item).
  function targetLine(letter, dateIso){
    var g=gym(); if(!g) return '';
    var t=g.target(letter, dateIso);
    if(!t) return 'Sem treino de academia no checklist desta semana. O treino fica registrado só no histórico de cargas.';
    return 'Vai marcar no checklist: <strong>Semana '+t.semana+' • '+t.day+' • '+t.title+'</strong>'+(t.status?' <span class="gym-target-status">'+t.status+'</span>':'');
  }
  function draft(key){return state.exerciseWeights[key] || {peso:'',series:'',reps:'',obs:''};}
  function setDraft(key,field,value){if(!state.exerciseWeights[key]) state.exerciseWeights[key]={}; state.exerciseWeights[key][field]=value; state.exerciseWeights[key].updatedAt=new Date().toISOString(); save();}
  function strip(html){var div=document.createElement('div'); div.innerHTML=String(html||''); return (div.textContent||div.innerText||'').replace('Ver referencia','').replace('Buscar video','').trim();}
  function yt(title){return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(String(title||'') + ' execução correta');}
  function n(v){var x=String(v||'').replace(',','.').trim(); return x==='' ? null : Number(x);}

  function sortHistory(key){
    if(!state.exerciseHistory[key]) state.exerciseHistory[key]=[];
    state.exerciseHistory[key].sort(function(a,b){return new Date(b.created_at||0)-new Date(a.created_at||0);});
  }

  function prevRow(key){
    sortHistory(key);
    var h=state.exerciseHistory[key] || [];
    for(var i=0;i<h.length;i++){
      if(h[i].peso_kg!==null && h[i].peso_kg!==undefined && h[i].peso_kg!=='') return h[i];
    }
    return h[0] || null;
  }

  function prev(key){
    var p=prevRow(key);
    if(!p) return '<strong>-</strong><small>Sem registro anterior</small>';
    var peso = (p.peso_kg!==null && p.peso_kg!==undefined && p.peso_kg!=='') ? p.peso_kg+' kg' : '-';
    var series = p.series ? p.series+' séries' : '';
    var reps = p.repeticoes ? ' • '+p.repeticoes+' reps' : '';
    return '<strong>'+peso+'</strong><small>'+series+reps+'</small>';
  }

  // v23: linhas antigas que ficaram so no celular (a nuvem falhou e nada reenviava) entram na fila.
  function queueLegacyLocalRows(){
    if(!window.TRI_OUTBOX) return;
    var legacy=[];
    Object.keys(state.exerciseHistory).forEach(function(key){
      (state.exerciseHistory[key]||[]).forEach(function(r){
        if(r && r.local===true && !r.queued && !r.id){
          var c=Object.assign({},r); delete c.local; delete c.queued;
          legacy.push(c); r.queued=true;
        }
      });
    });
    if(legacy.length){ window.TRI_OUTBOX.enqueue(TABLE,legacy,'Academia (registros antigos)'); save(); }
  }

  async function loadHistory(){
    queueLegacyLocalRows();
    if(!cloudReady || !supabaseClient) return;
    try{
      var res = await supabaseClient.from(TABLE).select('*').eq('device_id',CLOUD_DEVICE_ID).order('created_at',{ascending:false}).limit(500);
      if(res.error) throw res.error;
      var grouped = {};
      // Registros ainda na fila de envio continuam valendo como "peso anterior".
      var pending = window.TRI_OUTBOX ? window.TRI_OUTBOX.pendingRows(TABLE).map(function(r){return Object.assign({local:true,queued:true},r);}) : [];
      (res.data || []).concat(pending).forEach(function(row){
        var key=row.exercicio_key || normalize(row.exercicio||'');
        if(!grouped[key]) grouped[key]=[];
        grouped[key].push(row);
      });
      Object.keys(grouped).forEach(function(key){
        state.exerciseHistory[key]=grouped[key];
        sortHistory(key);
      });
      save();
    }catch(e){
      // Mantem historico local se a nuvem nao responder.
    }
  }

  function card(row,letter){
    var title=row['Exercício']||'';
    var key=normalize(title);
    var doneKey='gym-v19-'+letter+'-'+key;
    var d=draft(key);
    var done=!!state.gymDone[doneKey];
    var url=yt(title);
    return '<article class="exercise-card '+(done?'done':'')+'" data-exercise-key="'+key+'" data-done-key="'+doneKey+'">'+
      '<div class="exercise-photo youtube-photo-link">'+
        '<div class="youtube-link-card"><div class="youtube-play">▶</div><div><strong>Vídeo de referência</strong><span>'+title+'</span><small>Toque para pesquisar no YouTube</small></div></div>'+ 
        '<a class="youtube-big-link" target="_blank" rel="noopener" href="'+url+'">Abrir no YouTube</a>'+ 
      '</div>'+ 
      '<div class="exercise-body">'+
        '<div class="exercise-topline"><span class="exercise-tag">'+CFG[letter].title+'</span><span class="exercise-status">'+(done?'Feito':'Em aberto')+'</span></div>'+ 
        '<h3>'+title+'</h3>'+ 
        '<div class="exercise-grid"><div><span>Planejado</span><strong>'+(row['Séries x reps']||'-')+'</strong></div><div><span>Intensidade</span><strong>'+(row['Intensidade']||'-')+'</strong></div></div>'+ 
        '<div class="weight-box weight-box-v10">'+
          '<label>Peso hoje (kg)<input class="weight-input" inputmode="decimal" type="text" placeholder="ex: 16" value="'+(d.peso||'')+'" data-field="peso" data-ex-key="'+key+'"></label>'+ 
          '<label>Séries feitas<input class="weight-input" inputmode="numeric" type="number" min="0" placeholder="ex: 4" value="'+(d.series||'')+'" data-field="series" data-ex-key="'+key+'"></label>'+ 
          '<label>Reps médias<input class="weight-input" inputmode="numeric" type="number" min="0" placeholder="ex: 10" value="'+(d.reps||'')+'" data-field="reps" data-ex-key="'+key+'"></label>'+ 
          '<div class="previous-weight" data-prev-key="'+key+'"><span>Peso anterior</span>'+prev(key)+'</div>'+ 
        '</div>'+ 
        '<label class="exercise-note-input">Observação do exercício<textarea rows="2" placeholder="dor, facilidade, ajuste de carga..." data-field="obs" data-ex-key="'+key+'">'+(d.obs||'')+'</textarea></label>'+ 
        '<div class="coach-note"><strong>Ponto técnico</strong><p>'+ (strip(row['Ponto técnico'])||'-') +'</p></div>'+ 
        '<div class="coach-note knee-note"><strong>Se o joelho reclamar</strong><p>'+ (row['Substituição se joelho reclamar']||'-') +'</p></div>'+ 
        '<div class="exercise-actions"><label class="complete-toggle"><input type="checkbox" data-check-ex="'+doneKey+'" '+(done?'checked':'')+'><span>Marcar exercício feito</span></label><a class="video-link" target="_blank" rel="noopener" href="'+url+'">Abrir referência no YouTube</a></div>'+ 
      '</div></article>';
  }

  function home(){
    var el=document.getElementById('modalidadeList'); if(!el) return;
    if(gym()) gym().clearContext();
    el.innerHTML='<section class="v9-training-shell"><div class="v9-head card"><p class="eyebrow">Treinos de academia</p><h2>Escolha o treino</h2><p class="muted">Ao concluir, o treino é marcado sozinho no checklist da semana, com a data em que você treinou.</p></div><div class="training-home-grid">'+
      ['A','B','C','D'].map(function(l){var c=CFG[l]; return '<button type="button" class="training-home-card" data-open-v19="'+l+'"><div class="home-icon">'+c.icon+'</div><div><strong>'+c.title+'</strong><span>'+c.subtitle+'</span><small>'+rows(l).length+' exercícios</small></div></button>';}).join('')+
      '</div></section>';
  }

  function detail(letter){
    var el=document.getElementById('modalidadeList'); if(!el) return;
    var c=CFG[letter]; var list=rows(letter);
    startedAt[letter]=Date.now();
    var today=todayISO();
    el.innerHTML='<section class="v9-training-shell"><button class="back-training" type="button" data-back-v19="1">← Voltar aos treinos</button><div class="card workout-hero"><div class="home-icon large">'+c.icon+'</div><div><p class="eyebrow">'+c.title+'</p><h2>'+c.subtitle+'</h2><p class="muted">'+c.desc+'</p></div></div>'+
      '<div class="gym-target card" data-gym-target="'+letter+'">'+targetLine(letter, today)+'</div>'+
      '<div class="exercise-list">'+list.map(function(r){return card(r,letter);}).join('')+'</div>'+
      '<div class="card workout-complete-box"><h2>Finalizar treino</h2>'+
        '<p class="muted">Ao concluir, as cargas vão para o histórico e o treino é marcado no checklist. Treinou em outro dia? Ajuste a data.</p>'+
        '<div class="gym-finish-grid">'+
          '<label>Data do treino<input type="date" value="'+today+'" max="'+today+'" data-gym-date="'+letter+'"></label>'+
          '<label>RPE 1-10<input type="text" inputmode="decimal" placeholder="opcional" data-gym-rpe="'+letter+'"></label>'+
          '<label>Dor joelho 0-10<input type="text" inputmode="decimal" placeholder="opcional" data-gym-knee="'+letter+'"></label>'+
        '</div>'+
        '<button type="button" class="primary" data-complete-v19="'+letter+'">Concluir treino e enviar</button><div class="exercise-save-status"></div></div></section>';
  }

  function finishStyles(){
    if(document.getElementById('gym-v24-styles')) return;
    var st=document.createElement('style'); st.id='gym-v24-styles';
    st.textContent='.gym-target{margin:0 0 14px;padding:12px 14px;font-size:.88rem;line-height:1.4;border:1px solid rgba(56,189,248,.25);background:rgba(56,189,248,.07)}'+
      '.gym-target strong{color:#e0f2fe}.gym-target-status{display:block;margin-top:4px;color:#fde68a;font-weight:800}'+
      '.gym-finish-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin:12px 0}'+
      '.gym-finish-grid label{font-size:.8rem;font-weight:800;color:#dbeafe}.gym-finish-grid input{width:100%;padding:10px;border-radius:12px}'+
      '.gym-go-today{margin-top:10px;border:1px solid rgba(52,211,153,.35);background:rgba(52,211,153,.12);color:#bbf7d0;border-radius:12px;padding:10px 14px;font-weight:900}'+
      '@media(max-width:520px){.gym-finish-grid{grid-template-columns:1fr 1fr}.gym-finish-grid label:first-child{grid-column:1/-1}}';
    document.head.appendChild(st);
  }

  function payload(row,letter){
    var key=normalize(row['Exercício']||''); var d=draft(key);
    var t=gym()?gym().target(letter, currentDate(letter)):null;
    return {device_id:CLOUD_DEVICE_ID,semana:t?t.semana:week(),treino_tipo:letter,exercicio:row['Exercício']||'',exercicio_key:key,peso_kg:n(d.peso),series:d.series===''?null:Number(d.series),repeticoes:d.reps===''?null:Number(d.reps),observacoes:d.obs||null,dados_json:{treino:row['Treino']||'',series_planejadas:row['Séries x reps']||'',intensidade:row['Intensidade']||'',feito:!!state.gymDone['gym-v19-'+letter+'-'+key],app_version:VERSION_LABEL}};
  }

  function addToHistory(savedRows){
    savedRows.forEach(function(r){
      var k=r.exercicio_key;
      if(!state.exerciseHistory[k]) state.exerciseHistory[k]=[];
      state.exerciseHistory[k].unshift(Object.assign({created_at:new Date().toISOString()},r));
      sortHistory(k);
    });
  }

  function clearCurrentInputsOnly(letter){
    rows(letter).forEach(function(r){
      var key=normalize(r['Exercício']||'');
      delete state.exerciseWeights[key];
      delete state.gymDone['gym-v19-'+letter+'-'+key];
    });
    save();
    var el=document.getElementById('modalidadeList');
    if(!el) return;
    el.querySelectorAll('[data-ex-key][data-field]').forEach(function(input){input.value='';});
    el.querySelectorAll('[data-check-ex]').forEach(function(input){input.checked=false;});
    el.querySelectorAll('.exercise-card').forEach(function(cardEl){
      cardEl.classList.remove('done');
      var st=cardEl.querySelector('.exercise-status');
      if(st) st.textContent='Em aberto';
    });
    el.querySelectorAll('.previous-weight[data-prev-key]').forEach(function(box){
      var key=box.getAttribute('data-prev-key');
      box.innerHTML='<span>Peso anterior</span>'+prev(key);
    });
  }

  function currentDate(letter){
    var el=document.querySelector('[data-gym-date="'+letter+'"]');
    var v=el && el.value ? el.value : todayISO();
    return v > todayISO() ? todayISO() : v;
  }
  function numField(sel,min,max){
    var el=document.querySelector(sel); if(!el) return {v:null};
    var raw=String(el.value||'').trim().replace(',','.'); if(!raw) return {v:null};
    var x=Number(raw); if(!isFinite(x)||x<min||x>max) return {error:true};
    return {v:x};
  }

  async function complete(letter,btn){
    var box=btn.parentElement.querySelector('.exercise-save-status');
    var rpe=numField('[data-gym-rpe="'+letter+'"]',1,10), knee=numField('[data-gym-knee="'+letter+'"]',0,10);
    if(rpe.error||knee.error){box.textContent=rpe.error?'RPE deve ficar entre 1 e 10.':'Dor no joelho deve ficar entre 0 e 10.'; box.className='exercise-save-status warn visible'; return;}
    var dateIso=currentDate(letter);
    var dataRows=rows(letter).map(function(r){return payload(r,letter);}).filter(function(p){return p.peso_kg!==null||p.series!==null||p.repeticoes!==null||p.observacoes||p.dados_json.feito;});
    // Treino de outro dia: as cargas entram no historico com a data em que foi feito.
    dataRows.forEach(function(r){ r.dados_json.data_treino=dateIso; if(dateIso!==todayISO()) r.created_at=new Date(dateIso+'T12:00:00').toISOString(); });
    if(!dataRows.length){box.textContent='Preencha ou marque pelo menos um exercício antes de concluir.'; box.className='exercise-save-status warn visible'; return;}
    btn.disabled=true; btn.textContent='Enviando...'; box.textContent='Salvando treino...'; box.className='exercise-save-status visible';
    var sentOk=false;
    try{
      if(cloudReady && supabaseClient){
        var res=await supabaseClient.from(TABLE).insert(dataRows).select();
        if(res.error) throw res.error;
        addToHistory(res.data && res.data.length ? res.data : dataRows);
        sentOk=true;
      }
    }catch(e){ sentOk=false; }
    var cloudMsg;
    if(sentOk){
      cloudMsg='Cargas enviadas.';
      box.className='exercise-save-status ok visible';
    }else{
      // v23: sem confirmacao da nuvem, o treino vai para a fila e e reenviado sozinho.
      var stamp=new Date().toISOString();
      var queuedRows=dataRows.map(function(r){return Object.assign({created_at:stamp},r);});
      var queued=!!(window.TRI_OUTBOX && window.TRI_OUTBOX.enqueue(TABLE,queuedRows,'Academia '+letter));
      addToHistory(queuedRows.map(function(r){return Object.assign({local:true,queued:queued},r);}));
      cloudMsg=queued ? 'A nuvem não respondeu: cargas guardadas no celular e enviadas sozinhas quando a conexão voltar.' : 'Cargas salvas apenas no celular.';
      box.className='exercise-save-status warn visible';
    }
    // v24: marca no checklist da semana, com a data real do treino.
    var mark='';
    if(gym()){
      var elapsed=startedAt[letter] ? Math.round((Date.now()-startedAt[letter])/60000) : 0;
      var res2=await gym().record(letter,{date:dateIso, elapsed:elapsed, rpe:rpe.v, knee:knee.v, exercicios:dataRows.length});
      mark = res2 ? ' '+res2.message : ' Sem treino de academia no checklist desta semana; ficou só no histórico de cargas.';
    }
    clearCurrentInputsOnly(letter);
    ['rpe','knee'].forEach(function(k){var el=document.querySelector('[data-gym-'+k+'="'+letter+'"]'); if(el) el.value='';});
    startedAt[letter]=Date.now();
    box.innerHTML=cloudMsg+mark+'<br><button type="button" class="gym-go-today" data-gym-go-today="1">Ver checklist da semana</button>';
    var tl=document.querySelector('[data-gym-target="'+letter+'"]'); if(tl) tl.innerHTML=targetLine(letter, dateIso);
    renderDashboard();
    btn.disabled=false; btn.textContent='Concluir treino e enviar';
  }

  document.addEventListener('click',function(e){
    var open=e.target.closest('[data-open-v19]'); if(open){detail(open.getAttribute('data-open-v19')); return;}
    if(e.target.closest('[data-back-v19]')){home(); return;}
    if(e.target.closest('[data-gym-go-today]')){ if(gym()) gym().goToday(); return; }
    var completeBtn=e.target.closest('[data-complete-v19]'); if(completeBtn){complete(completeBtn.getAttribute('data-complete-v19'),completeBtn); return;}
  });
  document.addEventListener('change',function(e){
    if(e.target.matches('[data-check-ex]')){var k=e.target.getAttribute('data-check-ex'); var cardEl=e.target.closest('.exercise-card'); var st=cardEl?cardEl.querySelector('.exercise-status'):null; state.gymDone[k]=e.target.checked; save(); if(cardEl){cardEl.classList.toggle('done',e.target.checked); if(st) st.textContent=e.target.checked?'Feito':'Em aberto';} return;}
    if(e.target.matches('[data-gym-date]')){var l=e.target.getAttribute('data-gym-date'); var tl=document.querySelector('[data-gym-target="'+l+'"]'); if(tl) tl.innerHTML=targetLine(l, currentDate(l)); return;}
    if(e.target.matches('[data-ex-key][data-field]')){setDraft(e.target.getAttribute('data-ex-key'),e.target.getAttribute('data-field'),e.target.value); return;}
  });
  document.addEventListener('blur',function(e){if(e.target && e.target.matches && e.target.matches('[data-ex-key][data-field]')) setDraft(e.target.getAttribute('data-ex-key'),e.target.getAttribute('data-field'),e.target.value);},true);

  async function boot(){
    await loadHistory();
    window.renderModalidades = home;
    window.TRI_GYM_OPEN = detail;
    finishStyles();
    home();
  }
  setTimeout(boot,250);
})();
