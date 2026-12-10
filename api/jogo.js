// Robô da página de um jogo do Feira FC (2027 em diante): árbitro, transmissão e estatísticas.
//   /api/jogo?id=<id do jogo no 365>
// Como na vdb-next: árbitro e "onde passa" vêm do ge (bloco "referees" e "liveWatchSources" da página do jogo;
// a lista da rodada do Baianão também traz os canais), estatísticas do 365 (quando ele marca hasStats).
// O ge costuma publicar árbitro e canais só perto do jogo; sem dado, a página mostra "Não informado".
// Sem banco: lê na hora e a CDN da Vercel guarda (1 min com o jogo rolando, 10 min no resto).

const {  buscar: buscarGe, canais, urlGe  } = require('./baianao.js');
const {  estatisticas365  } = require('./_365.js');

const TIME = 69182; // Feira FC no 365 (ainda "Barcelona-BA" lá)
const PRIMEIRO_ANO = 2027;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const Q = 'appTypeId=5&langId=31&timezoneName=America/Bahia&userCountryId=21';
const txt = (s, n = 60) => String(s ?? '').replace(/[<>]/g, '').trim().slice(0, n);

async function get365(u) {
  const r = await fetch('https://webws.365scores.com' + u, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`365 ${r.status}`);
  return r.json();
}
async function pagina(u) {
  const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9' }, signal: AbortSignal.timeout(15000) });
  return r.ok ? r.text() : null;
}

// lê o objeto ou a lista JSON que começa depois de "chave": (null se ali vem null)
function blocoJson(html, chave) {
  const a = html.indexOf(`"${chave}":`);
  if (a < 0) return null;
  const ini = a + chave.length + 3, abre = html[ini];
  if (abre !== '{' && abre !== '[') return null;
  const fecha = abre === '{' ? '}' : ']';
  let nivel = 0, emTexto = false, escape = false;
  for (let i = ini; i < html.length; i++) {
    const c = html[i];
    if (emTexto) { if (escape) escape = false; else if (c === '\\') escape = true; else if (c === '"') emTexto = false; continue; }
    if (c === '"') emTexto = true;
    else if (c === abre) nivel++;
    else if (c === fecha && --nivel === 0) { try { return JSON.parse(html.slice(ini, i + 1)); } catch { return null; } }
  }
  return null;
}

/** Árbitro e canais na página do jogo no ge. */
async function doGe(casa, fora, data) {
  const ge = await buscarGe().catch(() => null);
  if (!ge) return {};
  // na rodada que o ge mostra agora: endereço da página e canais
  const r = ge.rodada.find((x) => x.m === casa && x.v === fora);
  let tv = r?.tv || null;
  // fora da rodada atual: o endereço segue o padrão do ge (data do jogo + slugs dos dois times)
  const slug = (nome) => ge.times.find((t) => t.nome === nome)?.slug;
  const [a, m, d] = (r?.data || data).split('-');
  const montado = slug(casa) && slug(fora) ? `https://ge.globo.com/ba/futebol/campeonato-baiano/jogo/${d}-${m}-${a}/${slug(casa)}-${slug(fora)}.ghtml` : null;
  const url = r?.url || urlGe(montado);
  if (!url) return { transmissao: tv };
  const html = await pagina(url).catch(() => null);
  if (!html) return { transmissao: tv };
  const p = lerPaginaGe(html);
  return { arbitro: p.arbitro, transmissao: tv || p.transmissao };
}
function lerPaginaGe(html) {
  const refs = blocoJson(html, 'referees');
  return { arbitro: txt(refs?.referee?.popularName || refs?.referee?.name, 60) || null, transmissao: canais(blocoJson(html, 'liveWatchSources')) };
}

/* Árbitro pelo ogol, quando o ge não traz (no Baianão de 2026 o ge não preencheu nenhum).
   O ogol ainda lista os jogos do Feira de 2027 como "Barcelona de Ilhéus" (equipe 255062): acha o jogo
   pela data (até 3 dias de diferença, a data do 365 às vezes é provisória) e lê o link /referee.php da ficha. */
const OGOL = 'https://www.ogol.com.br';
// temporada no ogol: epoca_id 155 = 2026, 156 = 2027 (um por ano)
const OGOL_TIME = (ano) => `/equipe/barcelona-de-ilheus/255062/todos-os-jogos?grp=1&epoca_id=${ano - 1871}`;
async function arbitroOgol(data) {
  const lista = await pagina(OGOL + OGOL_TIME(Number(data.slice(0, 4))));
  if (!lista) return null;
  const alvo = Date.parse(data);
  const links = [...new Set([...lista.matchAll(/href="(\/jogo\/(\d{4}-\d{2}-\d{2})-[a-z0-9-]+\/\d+)"/g)].map((m) => `${m[2]} ${m[1]}`))]
    .map((s) => s.split(' '))
    .filter(([d]) => Math.abs(Date.parse(d) - alvo) <= 3 * 864e5)
    .sort(([a], [b]) => Math.abs(Date.parse(a) - alvo) - Math.abs(Date.parse(b) - alvo));
  if (!links.length) return null;
  const ficha = await pagina(OGOL + links[0][1]);
  const m = ficha?.match(/href="\/referee\.php\?id=\d+">([^<]+)</);
  return m ? txt(m[1].replace(/&#039;|&apos;/g, "'").replace(/&amp;/g, '&'), 60) || null : null;
}

async function detalhes(id) {
  const { game: g } = await get365(`/web/game/?${Q}&gameId=${id}`);
  // só jogos do Feira de 2027 em diante (antes, o time 69182 era o Barcelona de Ilhéus)
  if (!g || ![g.homeCompetitor?.id, g.awayCompetitor?.id].includes(TIME)) return null;
  const data = String(g.startTime || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number(data.slice(0, 4)) < PRIMEIRO_ANO) return null;

  const nome = (c) => (c?.id === TIME ? 'Feira FC' : txt(c?.name, 40).replace(/^(?!Porto)(.+)-BA$/, '$1'));
  const casa = nome(g.homeCompetitor), fora = nome(g.awayCompetitor);
  const st = Number(g.statusGroup);
  const [estatisticas, ge] = await Promise.all([
    g.hasStats ? get365(`/web/game/stats/?${Q}&games=${id}`).then((s) => estatisticas365(s, g.homeCompetitor.id)).catch(() => []) : [],
    /baiano/i.test(g.competitionDisplayName || '') ? doGe(casa, fora, data).catch(() => ({})) : {},
  ]);
  // ogol: só a partir de uma semana antes (a FBF divulga a escala na semana do jogo)
  const perto = Date.parse(data) - Date.now() < 7 * 864e5;
  const arbitro = ge.arbitro || (perto ? await arbitroOgol(data).catch(() => null) : null);
  return {
    id365: Number(id),
    aoVivo: st === 3,
    arbitro,
    transmissao: ge.transmissao?.length ? ge.transmissao.join(', ') : null,
    estatisticas,
    atualizadoEm: new Date().toISOString(),
  };
}

async function handler(req, res) {
  const id = Number(req.query?.id);
  if (!Number.isInteger(id) || id <= 0 || id > 1e9) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ error: 'id_invalido' });
  }
  try {
    const d = await detalhes(id);
    if (!d) { res.setHeader('Cache-Control', 'public, s-maxage=3600'); return res.status(404).json({ error: 'jogo_nao_encontrado' }); }
    res.setHeader('Cache-Control', d.aoVivo ? 'public, s-maxage=60, stale-while-revalidate=60' : 'public, s-maxage=600, stale-while-revalidate=3600');
    res.status(200).json(d);
  } catch (e) {
    console.log(JSON.stringify({ rota: 'GET /api/jogo', id, erro: String(e.message || e) }));
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: 'jogo_indisponivel' });
  }
}

module.exports = handler;
module.exports.lerPaginaGe = lerPaginaGe;
module.exports.arbitroOgol = arbitroOgol;
module.exports.detalhes = detalhes;
