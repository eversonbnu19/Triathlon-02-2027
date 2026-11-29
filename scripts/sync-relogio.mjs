// Sincroniza as atividades do relogio (Amazfit/Zepp -> intervals.icu) com o banco Neon do app.
// Roda no GitHub Actions (.github/workflows/sync-relogio.yml). A chave do intervals.icu fica no
// segredo INTERVALS_API_KEY do repositorio e nunca entra no codigo do app.
// Cada execucao grava uma linha em sync_relogio_log, para acompanhar se esta funcionando.

const KEY = (process.env.INTERVALS_API_KEY || '').trim();
const DIAS = Number(process.env.DIAS || 45);
const DEVICE_ID = 'everson-triathlon-penha-2027';
const DATA_API = 'https://ep-aged-recipe-bde6crpf.apirest.c-8.us-east-2.aws.neon.tech/neondb/rest/v1';
const AUTH_URL = 'https://ep-aged-recipe-bde6crpf.neonauth.c-8.us-east-2.aws.neon.tech/neondb/auth/token/anonymous';

async function neonToken() {
  const r = await fetch(AUTH_URL);
  if (!r.ok) throw new Error('Neon Auth HTTP ' + r.status);
  const j = await r.json();
  if (!j || !j.token) throw new Error('Neon Auth sem token');
  return j.token;
}

async function neon(path, opts = {}) {
  const token = await neonToken();
  const r = await fetch(DATA_API + '/' + path, {
    ...opts,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(opts.headers || {}) }
  });
  const text = await r.text();
  if (!r.ok) throw new Error('Neon HTTP ' + r.status + ': ' + text.slice(0, 200));
  return text ? JSON.parse(text) : null;
}

async function log(ok, novas, lidas, mensagem) {
  try {
    await neon('sync_relogio_log', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ ok, novas, total_lidas: lidas, mensagem: String(mensagem).slice(0, 500) })
    });
  } catch (e) {
    console.error('Falha ao gravar o log:', e.message);
  }
  console.log((ok ? 'OK' : 'ERRO') + ' | novas=' + novas + ' lidas=' + lidas + ' | ' + mensagem);
}

function isoDay(d) { return d.toISOString().slice(0, 10); }
function num(v) { return v === null || v === undefined || v === '' || !isFinite(Number(v)) ? null : Number(v); }

function toRow(a) {
  const inicio = a.start_date || null;
  const local = a.start_date_local || a.start_date || '';
  return {
    id: String(a.id),
    device_id: DEVICE_ID,
    inicio,
    data_treino: local ? String(local).slice(0, 10) : null,
    tipo: a.type || null,
    nome: a.name || null,
    duracao_s: num(a.elapsed_time),
    tempo_movimento_s: num(a.moving_time),
    distancia_m: num(a.distance),
    fc_media: num(a.average_heartrate),
    fc_max: num(a.max_heartrate),
    ganho_elevacao_m: num(a.total_elevation_gain),
    calorias: num(a.calories),
    velocidade_media_ms: num(a.average_speed),
    carga: num(a.icu_training_load),
    origem: a.source || null,
    dados_json: {
      inicio_local: a.start_date_local || null,
      dispositivo: a.device_name || null,
      ritmo_medio: num(a.pace),
      cadencia_media: num(a.average_cadence),
      potencia_media: num(a.icu_average_watts),
      rpe: num(a.icu_rpe),
      nota: a._note || null
    }
  };
}

async function main() {
  if (!KEY) {
    await log(false, 0, 0, 'Segredo INTERVALS_API_KEY não encontrado no GitHub (Settings > Secrets and variables > Actions).');
    process.exit(1);
  }
  const hoje = new Date();
  const desde = new Date(hoje.getTime() - DIAS * 86400000);
  const url = 'https://intervals.icu/api/v1/athlete/0/activities?oldest=' + isoDay(desde) + '&newest=' + isoDay(new Date(hoje.getTime() + 86400000));
  const r = await fetch(url, { headers: { Authorization: 'Basic ' + Buffer.from('API_KEY:' + KEY).toString('base64'), Accept: 'application/json' } });
  if (!r.ok) {
    const corpo = (await r.text()).slice(0, 200);
    const dica = r.status === 401 || r.status === 403 ? ' Confira se a chave do intervals.icu está certa no segredo INTERVALS_API_KEY.' : '';
    await log(false, 0, 0, 'intervals.icu respondeu HTTP ' + r.status + '.' + dica + ' ' + corpo);
    process.exit(1);
  }
  const lista = await r.json();
  if (!Array.isArray(lista)) {
    await log(false, 0, 0, 'Resposta inesperada do intervals.icu.');
    process.exit(1);
  }
  const rows = lista.filter(a => a && a.id).map(toRow);
  const existentes = await neon('atividades_relogio?select=id&device_id=eq.' + DEVICE_ID + '&limit=10000');
  const ja = new Set((existentes || []).map(x => String(x.id)));
  const novas = rows.filter(x => !ja.has(x.id));
  if (novas.length) {
    await neon('atividades_relogio', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(novas) });
  }
  const tipos = {};
  rows.forEach(x => { tipos[x.tipo || '?'] = (tipos[x.tipo || '?'] || 0) + 1; });
  const resumo = Object.keys(tipos).map(t => t + ': ' + tipos[t]).join(', ') || 'nenhuma atividade';
  await log(true, novas.length, rows.length, 'Últimos ' + DIAS + ' dias no intervals.icu — ' + resumo);
}

main().catch(async e => {
  await log(false, 0, 0, 'Falha: ' + (e && e.message ? e.message : String(e)));
  process.exit(1);
});
