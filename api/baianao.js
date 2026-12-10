// Robô do Baianão: tabela da primeira fase da edição que o ge mostra agora (sempre a do ano).
// Mesma fonte e mesma ideia de vdb-next/robo/baiano.mjs: a página do ge traz um JSON "tabela-context" com tudo.
// Não grava nada no banco: lê o ge na hora e a CDN da Vercel guarda a resposta por pouco tempo
// (30 s com jogo rolando ou para começar, 2 min no resto), então o ge recebe poucos pedidos.
//
// Ao vivo (como na vdb-next): o ge só mexe na tabela depois do jogo; durante a rodada, os placares dos jogos
// entram por cima da tabela oficial (pontos, gols e posições mudam a cada gol) e cada time em campo ganha "jogando".
//
// O Barcelona de Ilhéus virou Feira FC: na tabela do ge ele aparece com o nome antigo, e o robô troca
// o nome, a sigla e o escudo (o novo, em /escudo-feira.png).

const URL_GE = 'https://ge.globo.com/ba/futebol/campeonato-baiano/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const FUSO = 'America/Bahia';
const FEIRA = { nome: 'Feira FC', sigla: 'FFC', escudo: '/escudo-feira.png' };
// pelo código do ge (5573), pelo nome antigo ou, se um dia o ge trocar o nome, por "Feira FC" (sem pegar o Fluminense de Feira)
const eFeira = t => String(t?.id) === '5573' || /barcelona/i.test(`${t?.popularName || ''} ${t?.name || ''}`)
  || [t?.popularName, t?.name].some(n => /^feira( fc| futebol clube)?$/i.test(String(n || '').trim()));

// do site de fora só passam textos curtos, números pequenos e escudos do próprio ge
const txt = (s, n = 40) => String(s ?? '').replace(/[<>]/g, '').trim().slice(0, n);
const num = x => { const n = Number(x); return Number.isInteger(n) && n >= 0 && n < 1000 ? n : 0; };
const gol = x => { const n = Number(x); return x != null && x !== '' && Number.isInteger(n) && n >= 0 && n < 100 ? n : null; };
const escudo = u => {
  try {
    const url = new URL(String(u || ''));
    return url.protocol === 'https:' && url.hostname === 's.sde.globo.com' && /\.(svg|png)$/i.test(url.pathname) ? url.href : null; // href já vem com "é" codificado
  } catch { return null; }
};

// slug do ge (endereço da página do jogo: .../jogo/10-01-2027/<mandante>-<visitante>.ghtml)
const slugGe = s => (/^[a-z0-9-]{2,60}$/.test(String(s || '')) ? s : null);
function time(t) {
  if (!t?.id) return null;
  if (eFeira(t)) return { ...FEIRA, slug: slugGe(t.slug) };
  return { nome: txt(t.popularName || t.name), sigla: txt(t.abbreviation, 4).toUpperCase(), escudo: escudo(t.badge), slug: slugGe(t.slug) };
}

// onde passa (como na vdb-next): só TV e streaming; o ge mistura Cartola, ingressos e lojas na mesma lista
const NOME_CANAL = { globoplay: 'Globoplay', sportv: 'SporTV', 'ge tv': 'ge TV', 'prime vídeo': 'Prime Video', 'prime video': 'Prime Video', 'tv bahia': 'TV Bahia', 'tve': 'TVE Bahia' };
const canais = lista => {
  const c = (Array.isArray(lista) ? lista : []).map(x => txt(x?.name, 40)).filter(n => n && !/cartola|ingresso|loja|aposta|bet|assine/i.test(n))
    .map(n => NOME_CANAL[n.toLowerCase()] || n);
  return c.length ? [...new Set(c)].slice(0, 6) : null;
};
// página do jogo no ge: só endereços do próprio ge
const urlGe = u => {
  try {
    const url = new URL(String(u || ''));
    return url.protocol === 'https:' && url.hostname === 'ge.globo.com' && /\/jogo\//.test(url.pathname) ? url.href : null;
  } catch { return null; }
};

const ZONA = nome => (/rebaix/i.test(nome) ? { key: 'queda', label: 'Rebaixamento' } : { key: 'semi', label: 'Semifinal' });
const ZONAS_PADRAO = [{ key: 'semi', label: 'Semifinal', from: 1, to: 4 }, { key: 'queda', label: 'Rebaixamento', from: 9, to: 10 }];

function ler(html) {
  const m = html.match(/<script id="tabela-context" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('ge: a página do Baiano não trouxe a tabela');
  const ctx = JSON.parse(m[1]);
  const st = ctx.getStandingData?.body?.standings;
  const temporada = Number(String(st?.championshipEdition?.name || '').match(/(\d{4})/)?.[1]) || null;

  let times = [], zonas = [], fase = 'Primeira fase';
  const mataMata = [];
  for (const f of st?.multisportStandings || []) {
    const parte = f.standing?.[0];
    if (parte?.__typename === 'KnockoutStandingData') { mataMata.push(chaves(f, parte)); continue; }
    if (parte?.__typename !== 'RoundRobinStandingData' || times.length) continue;
    fase = txt(f.phase?.name, 60) || fase;
    const faixas = new Map();
    for (const [i, linha] of (parte.standings || []).entries()) {
      const t = time(linha.contestant?.contestantData);
      if (!t) continue;
      const col = Object.fromEntries((linha.standingColumns || []).map(c => [c.slug, num(c.value)]));
      times.push({ ...t, pos: i + 1, pts: col.pontos ?? 0, v: col.vitorias ?? 0, e: col.empates ?? 0, d: col.derrotas ?? 0, gp: col['gols-pro'] ?? 0, gc: col['gols-contra'] ?? 0 });
      const r = linha.classificationRange;
      if (r && r.initialPosition > 0 && !faixas.has(r.id)) faixas.set(r.id, { ...ZONA(r.name || ''), from: num(r.initialPosition), to: num(r.finalPosition) });
    }
    zonas = [...faixas.values()].sort((a, b) => a.from - b.from);
  }
  if (!zonas.length) zonas = ZONAS_PADRAO;
  const final = mataMata.at(-1)?.jogos?.[0];
  const campeao = final?.encerrado ? vencedor(final) : null;

  // jogos da rodada que o ge mostra: data, hora, placar e momento (FUTURE, NOW, PAST)
  const rodada = [];
  for (const bloco of ctx.getMatchListData?.body?.matches || []) {
    for (const it of bloco.items || []) {
      const x = it.match;
      const a = time(x?.firstContestant), b = time(x?.secondContestant);
      if (!a || !b) continue;
      const mo = String(x.moment || '');
      rodada.push({
        m: a.nome, v: b.nome,
        data: /^\d{4}-\d{2}-\d{2}$/.test(x.startDate || '') ? x.startDate : null,
        hora: /^\d{2}:\d{2}/.test(x.startHour || '') ? x.startHour.slice(0, 5) : null,
        momento: /NOW|LIVE|ANDAMENTO/i.test(mo) ? 'NOW' : /PAST|FINISH|ENCERRAD/i.test(mo) ? 'PAST' : 'FUTURE',
        rodada: num(x.round ?? bloco.round) || null,
        gm: gol(x.scoreboard?.home), gv: gol(x.scoreboard?.away),
        // página do jogo no ge (árbitro) e onde passa
        url: urlGe(x.transmission?.url), tv: canais(x.liveWatchSources),
      });
    }
  }
  return aoVivo({ temporada, fase, zonas, times, rodada, mataMata, campeao });
}

/* ---------- mata-mata (semifinal e final), como em vdb-next/robo/baiano.mjs ----------
   Cada confronto: a e b (times; null = vaga ainda sem time, com o rótulo do ge em aRot/bRot, "1º colocado"),
   placar sempre do ponto de vista de "a": unico (jogo único) ou ida/volta, pen (pênaltis), data do próximo jogo,
   vivo (rolando agora) e encerrado. */
const dataOk = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null);
function chaves(f, parte) {
  const jogos = [];
  for (const br of [...(parte.brackets || [])].sort((x, y) => x.order - y.order)) {
    const [c1, c2] = br.contestants || [];
    const a = time(c1?.contestantData), b = time(c2?.contestantData);
    const j = { a, b, ...(!a && c1?.label ? { aRot: txt(c1.label) } : {}), ...(!b && c2?.label ? { bRot: txt(c2.label) } : {}) };
    const evs = (br.events || []).map(e => e.match).filter(x => x && x.id);
    const doA = (x, h, w) => {
      const p = [gol(h), gol(w)];
      if (p.includes(null)) return null;
      return time(x.firstContestant)?.nome === a?.nome ? p : [p[1], p[0]];
    };
    const placar = x => (x ? doA(x, x.scoreboard?.home, x.scoreboard?.away) : null);
    const pens = x => (x?.scoreboard?.penalty ? doA(x, x.scoreboard.penalty.home, x.scoreboard.penalty.away) : null);
    if (evs.length <= 1) {
      j.unico = placar(evs[0]);
      if (dataOk(evs[0]?.startDate)) j.data = dataOk(evs[0].startDate);
      const pe = pens(evs[0]);
      if (pe) j.pen = pe;
    } else {
      j.ida = placar(evs[0]);
      j.volta = placar(evs[1]);
      const prox = !j.ida ? evs[0] : !j.volta ? evs[1] : null;
      if (dataOk(prox?.startDate)) j.data = dataOk(prox.startDate);
      const pe = pens(evs[1]);
      if (pe) j.pen = pe;
    }
    j.vivo = evs.some(x => /NOW|LIVE|ANDAMENTO/i.test(String(x.moment || '')));
    j.encerrado = !!(evs.length && evs.every(x => x.scoreboard?.home != null && /PAST|ENCERRAD|FINISH/i.test(String(x.moment || 'PAST'))));
    jogos.push(j);
  }
  return { fase: txt(f.phase?.name, 60) || 'Mata-mata', jogos };
}

const soma = (x, y) => (x && y ? [x[0] + y[0], x[1] + y[1]] : null);
function vencedor(j) {
  const t = j.unico || soma(j.ida, j.volta);
  if (!t || !j.a || !j.b) return null;
  if (t[0] !== t[1]) return (t[0] > t[1] ? j.a : j.b).nome;
  return j.pen ? (j.pen[0] > j.pen[1] ? j.a : j.b).nome : null;
}

// placares da rodada por cima da tabela oficial (só jogo que ainda não entrou nela)
function aoVivo(d) {
  const tabela = d.times.map(t => ({ ...t }));
  const por = Object.fromEntries(tabela.map(t => [t.nome, t]));
  let aplicados = 0;
  for (const g of d.rodada) {
    if (g.momento === 'FUTURE' || g.gm == null || g.gv == null || !g.rodada) continue;
    const [a, b] = [por[g.m], por[g.v]];
    if (!a || !b) continue;
    const jogos = t => t.v + t.e + t.d;
    if (jogos(a) >= g.rodada || jogos(b) >= g.rodada) continue; // já está na tabela oficial
    for (const [t, eu, ele, adv] of [[a, g.gm, g.gv, b.nome], [b, g.gv, g.gm, a.nome]]) {
      t.gp += eu; t.gc += ele;
      if (eu > ele) { t.v++; t.pts += 3; } else if (eu === ele) { t.e++; t.pts += 1; } else t.d++;
      t.jogando = { placar: [eu, ele], adv, fim: g.momento === 'PAST' };
    }
    aplicados++;
  }
  if (aplicados) {
    tabela.sort((x, y) => y.pts - x.pts || y.v - x.v || (y.gp - y.gc) - (x.gp - x.gc) || y.gp - x.gp || x.pos - y.pos);
    tabela.forEach((t, i) => { t.pos = i + 1; });
  }
  const vivoMata = (d.mataMata || []).some(f => f.jogos.some(j => j.vivo));
  return { ...d, times: tabela, aoVivo: vivoMata || d.rodada.some(g => g.momento === 'NOW') };
}

// jogo do Baianão rolando ou começando em até 15 min: a resposta vale só 30 s
function naHora(d) {
  if (d.aoVivo) return true;
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());
  const agora = new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  const min = h => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  return d.rodada.some(g => g.data === hoje && g.momento !== 'PAST' && (!g.hora || min(agora) >= min(g.hora) - 15));
}

let ultima = null; // última leitura boa (se o ge cair, o site continua com ela)

async function buscar() {
  const r = await fetch(`${URL_GE}?t=${Date.now()}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('ge ' + r.status);
  const d = ler(await r.text());
  if (!d.times.length) throw new Error('ge: tabela vazia');
  d.atualizadoEm = new Date().toISOString();
  ultima = d;
  return d;
}

async function handler(req, res) {
  try {
    const d = await buscar();
    res.setHeader('Cache-Control', naHora(d) ? 'public, s-maxage=30, stale-while-revalidate=30' : 'public, s-maxage=120, stale-while-revalidate=600');
    res.status(200).json(d);
  } catch (e) {
    console.log(JSON.stringify({ rota: 'GET /api/baianao', erro: String(e.message || e) }));
    if (ultima) { res.setHeader('Cache-Control', 'public, s-maxage=30'); return res.status(200).json({ ...ultima, atrasada: true }); }
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: 'tabela_indisponivel' });
  }
}

module.exports = handler;
module.exports.URL_GE = URL_GE;
module.exports.canais = canais;
module.exports.urlGe = urlGe;
module.exports.ler = ler;
module.exports.vencedor = vencedor;
module.exports.aoVivo = aoVivo;
module.exports.buscar = buscar;
