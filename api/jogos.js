// Robô de jogos: calendário, resultados e placar ao vivo do Feira FC, pelo 365scores.
// O Feira FC de 2027 em diante é o time que o 365 ainda chama de "Barcelona-BA" (id 69182): o robô troca o nome
// e o escudo. Os jogos dele antes de 2027 são do Barcelona de Ilhéus, então ficam de fora
// (os de 2026 do Feira são outro time no 365 e estão guardados em src/data/jogos-2026.json).
//
// Temporadas, como na vdb-next (robo/jogos.mjs): sempre o que o 365 mostra agora, próximos jogos e resultados,
// voltando as páginas até 2027. Virou 2028? Os jogos de 2028 aparecem sozinhos e o site ganha o ano novo.
// Sem banco: lê o 365 na hora e a CDN da Vercel guarda a resposta (1 min em dia de jogo, 10 min no resto).

const {  buscar: buscarGe  } = require('./baianao.js');

const TIME = 69182;
const PRIMEIRO_ANO = 2027;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const BASE = 'https://webws.365scores.com';
const Q = 'appTypeId=5&langId=31&timezoneName=America/Bahia&userCountryId=21';
const FUSO = 'America/Bahia';

async function get(u) {
  const r = await fetch(u.startsWith('http') ? u : BASE + u, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`365 ${r.status}`);
  return r.json();
}

// do site de fora só passam textos curtos, números pequenos e datas
const txt = (s, n = 60) => String(s ?? '').replace(/[<>]/g, '').trim().slice(0, n);
const gol = (x) => { const n = Number(x); return Number.isInteger(n) && n >= 0 && n < 100 ? n : null; };
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// nomes do 365 no jeito do ge (a tabela): "Juazeirense-BA" vira "Juazeirense"; "Porto-BA" fica
const nomeDe = (c) => (c?.id === TIME ? 'Feira FC' : txt(c?.name, 40).replace(/^(?!Porto)(.+)-BA$/, '$1'));
const escudoDe = (c) => (c?.id === TIME ? '/escudo-feira.png'
  : Number.isInteger(c?.id) ? `https://imagecache.365scores.com/image/upload/f_png,w_96,h_96,c_limit,q_auto:eco,d_Competitors:default1.png/v${Number(c.imageVersion) || 1}/Competitors/${c.id}` : null);
const COMP = (nome) => (/^baiano$/i.test(nome) ? 'Baianão' : txt(nome, 40));

function jogo(g) {
  const quando = String(g.startTime || '');
  const data = /^\d{4}-\d{2}-\d{2}/.test(quando) ? quando.slice(0, 10) : null;
  if (!data || Number(data.slice(0, 4)) < PRIMEIRO_ANO) return null;
  const casa = nomeDe(g.homeCompetitor), fora = nomeDe(g.awayCompetitor);
  const st = Number(g.statusGroup);
  const status = st === 3 ? 'ao_vivo' : st === 4 ? 'encerrado' : st === 2 ? 'agendado' : /adiad/i.test(g.statusText || '') ? 'adiado' : /cancel/i.test(g.statusText || '') ? 'cancelado' : 'agendado';
  const comp = COMP(g.competitionDisplayName || '');
  const fase = g.roundNum ? `${Number(g.roundNum)}ª rodada` : txt(g.roundName || g.stageName || '', 40);
  return {
    // endereço da página do jogo: não usa a data (ela pode mudar quando o ge confirmar)
    key: `${slug(casa)}-${slug(fora)}-${Number(g.id)}`,
    id365: Number(g.id),
    data,
    hora: /T\d{2}:\d{2}/.test(quando) ? quando.slice(11, 16) : null,
    casa,
    fora,
    escudoCasa: escudoDe(g.homeCompetitor),
    escudoFora: escudoDe(g.awayCompetitor),
    golsCasa: status === 'agendado' ? null : gol(g.homeCompetitor?.score),
    golsFora: status === 'agendado' ? null : gol(g.awayCompetitor?.score),
    status,
    // ao vivo: minuto e intervalo
    minuto: status === 'ao_vivo' ? gol(Math.floor(Number(g.gameTime))) : null,
    intervalo: status === 'ao_vivo' && /interv|half/i.test(`${g.statusText} ${g.shortStatusText}`),
    competicao: comp,
    fase,
    estadio: txt(g.venue?.name, 60) || null,
  };
}

async function buscar() {
  const vistos = new Map();
  const junta = (lista) => { let novos = 0; for (const g of lista || []) { const j = jogo(g); if (j && !vistos.has(j.id365)) { vistos.set(j.id365, j); novos++; } } return novos; };

  // próximos (e o ao vivo), indo para a frente
  let p = await get(`/web/games/fixtures/?${Q}&competitors=${TIME}`);
  for (let i = 0; i < 5 && p; i++) {
    if (!junta(p.games) || !p.paging?.nextPage) break;
    p = await get(p.paging.nextPage).catch(() => null);
  }
  // resultados, voltando até 2027
  p = await get(`/web/games/results/?${Q}&competitors=${TIME}`);
  for (let i = 0; i < 12 && p; i++) {
    const antes = (p.games || []).some((g) => Number(String(g.startTime).slice(0, 4)) < PRIMEIRO_ANO);
    junta(p.games);
    if (antes || !p.paging?.previousPage) break;
    p = await get(p.paging.previousPage).catch(() => null);
  }
  const jogos = [...vistos.values()];

  // data e hora: como na vdb-next, o ge manda quando já tem o jogo (a rodada que ele mostra do Baianão);
  // sem hora no ge = "A definir". Fora disso, o 365 põe 14h como horário provisório: vira "A definir" também.
  const ge = await buscarGe().catch(() => null);
  for (const j of jogos) {
    if (j.status !== 'agendado') continue;
    const g = ge?.rodada?.find((x) => x.m === j.casa && x.v === j.fora);
    if (g) {
      if (g.data) j.data = g.data;
      j.hora = g.hora || null;
    } else if (j.hora === '14:00') j.hora = null;
  }
  jogos.sort((a, b) => `${a.data}${a.hora || ''}`.localeCompare(`${b.data}${b.hora || ''}`));
  return { jogos, atualizadoEm: new Date().toISOString() };
}

// jogo rolando ou no dia: a resposta vale 1 min; senão 10 min
function diaDeJogo(d) {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());
  return d.jogos.some((j) => j.status === 'ao_vivo' || (j.data === hoje && j.status !== 'encerrado'));
}

let ultima = null; // se o 365 cair, o site continua com a última leitura boa

async function handler(req, res) {
  try {
    const d = await buscar();
    ultima = d;
    res.setHeader('Cache-Control', diaDeJogo(d) ? 'public, s-maxage=60, stale-while-revalidate=60' : 'public, s-maxage=600, stale-while-revalidate=3600');
    res.status(200).json(d);
  } catch (e) {
    console.log(JSON.stringify({ rota: 'GET /api/jogos', erro: String(e.message || e) }));
    if (ultima) { res.setHeader('Cache-Control', 'public, s-maxage=60'); return res.status(200).json({ ...ultima, atrasada: true }); }
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: 'jogos_indisponiveis' });
  }
}

module.exports = handler;
module.exports.buscar = buscar;
