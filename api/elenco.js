// GET /api/elenco -> robô do elenco do Feira FC: ogol (elenco completo da temporada) + Transfermarkt (complemento).
// Usado no /scr-gerencie → Elenco ("Puxar do robô"): o admin escolhe quem entra no cadastro (tabela jogadores).
// ogol: página do time (lista com número e nome) e a página de cada jogador (nome completo, nascimento, posição).
// Transfermarkt: elenco do clube 140243 (Feira FC); traz quem o ogol não tem e completa o que faltar.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const OGOL = 'https://www.ogol.com.br';
const OGOL_TIME = '/equipe/feira-fc/386060';
const TM = 'https://tmapi.transfermarkt.technology';
const TM_CLUBE = '140243';

const limpa = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&euro;/g, '€').replace(/\s+/g, ' ').trim();
const corta = (s, n) => limpa(s).replace(/[<>]/g, '').slice(0, n);
const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
// para comparar nomes: sem acento, minúsculo, só letras
const chave = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Posição do ogol/Transfermarkt → as 5 do site (Goleiro, Lateral, Zagueiro, Meia, Atacante). */
function posicao(p) {
  const s = chave(p);
  if (!s) return null;
  if (/goleiro|goalkeeper|guarda redes/.test(s)) return 'Goleiro';
  if (/lateral|ala|back|full/.test(s) && !/centre back|center back/.test(s)) return 'Lateral';
  if (/zagueiro|defesa central|centre back|center back|defensor|defender/.test(s)) return 'Zagueiro';
  if (/volante|meia|medio|midfield|meio/.test(s)) return 'Meia';
  if (/atacante|ponta|centroavante|avancado|extremo|forward|striker|wing/.test(s)) return 'Atacante';
  return null;
}

// cabeçalhos de um navegador comum (o ogol recusa pedidos que não parecem de navegador)
const NAVEGADOR = {
  'User-Agent': UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
  'Cache-Control': 'no-cache',
  Referer: OGOL + '/',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'same-origin',
  'Upgrade-Insecure-Requests': '1',
};
async function ogol(u) {
  const r = await fetch(OGOL + u, { headers: NAVEGADOR, signal: AbortSignal.timeout(15000) });
  if (!r.ok) {
    const cf = r.headers.get('cf-mitigated') || r.headers.get('server') || '';
    throw new Error(`ogol ${r.status}${cf ? ' ' + cf : ''}`);
  }
  return r.text();
}
async function tm(path, params = []) {
  const url = new URL(path, TM);
  for (const [k, v] of params) url.searchParams.append(k, v);
  const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('tm ' + r.status);
  const b = await r.json();
  if (!b.success || !b.data) throw new Error('tm formato');
  return b.data;
}

/** Lista do elenco na página do time no ogol: seção (posição), número, nome e id. */
async function listaOgol() {
  const h = await ogol(OGOL_TIME);
  const i = h.indexOf('id="team_squad"');
  if (i < 0) return [];
  const fim = h.indexOf('equipe técnica', i);
  const s = h.slice(i, fim > 0 ? fim : i + 200000);
  const out = [];
  let secao = '';
  const re = /<div class="section">([^<]+)<\/div>|<div class="staff"><div class="number">([^<]*)<\/div>[\s\S]*?href="\/jogador\/([a-z0-9-]+)\/(\d+)[^"]*">([^<]+)<\/a>/g;
  for (const m of s.matchAll(re)) {
    if (m[1]) { secao = limpa(m[1]); continue; }
    const n = Number(m[2]);
    out.push({ ogol: m[4], url: `/jogador/${m[3]}/${m[4]}`, apelido: corta(m[5], 40), numero: Number.isInteger(n) && n >= 0 && n < 100 ? n : null, secao });
  }
  return out;
}

/** Ficha do jogador no ogol: nome completo, nascimento e posição detalhada. */
async function fichaOgol(p) {
  try {
    const h = await ogol(p.url);
    const campo = (rot) => {
      const j = h.indexOf('>' + rot + '<');
      return j < 0 ? '' : h.slice(j, j + 600);
    };
    const nome = /card-data__value">([^<]{3,80})</.exec(campo('Nome'))?.[1];
    const nasc = /(\d{4}-\d{2}-\d{2})/.exec(campo('Data de Nascimento'))?.[1];
    const pos = /alt="([^"]+)" src="\/img\/subposicao/.exec(campo('Posição'))?.[1];
    return { ...p, nome: corta(nome, 80) || null, nascimento: iso(nasc), posicao: posicao(pos) || posicao(p.secao) };
  } catch {
    return { ...p, nome: null, nascimento: null, posicao: posicao(p.secao) };
  }
}

/** Elenco do Feira FC no Transfermarkt. */
async function listaTm() {
  const sq = await tm(`/club/${TM_CLUBE}/squad`);
  const ids = (sq.squad || []).filter((x) => x.type === 'current').map((x) => x.playerId);
  if (!ids.length) return [];
  const num = new Map((sq.squad || []).map((x) => [String(x.playerId), x.shirtNumber]));
  const rows = await tm('/players', ids.map((i) => ['ids[]', i]));
  return rows.filter((p) => p.id && p.name).map((p) => {
    const n = num.get(String(p.id)) == null ? NaN : Number(num.get(String(p.id)));
    return {
      tm: String(p.id),
      apelido: corta(p.name, 40),
      nome: corta(p.displayName, 80) || null,
      numero: Number.isInteger(n) && n >= 0 && n < 100 ? n : null,
      nascimento: iso(p.lifeDates?.dateOfBirth),
      posicao: posicao(p.attributes?.position?.name || p.attributes?.positionGroupName),
    };
  });
}

/** Faz poucas requisições de cada vez para não sobrecarregar o ogol. */
async function aos(lista, n, fn) {
  const out = new Array(lista.length);
  let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (k < lista.length) { const i = k++; out[i] = await fn(lista[i]); }
  }));
  return out;
}

async function buscar() {
  const erros = {};
  const [og, tmL] = await Promise.all([
    listaOgol().then((l) => aos(l, 4, fichaOgol)).catch((e) => { console.error('elenco_ogol', e.message); erros.ogol = String(e.message).slice(0, 80); return null; }),
    listaTm().catch((e) => { console.error('elenco_tm', e.message); erros.transfermarkt = String(e.message).slice(0, 80); return null; }),
  ]);
  if (!og && !tmL) throw new Error('sem_fonte');
  const jogadores = (og || []).map(({ url, secao, ...p }) => ({ ...p, fontes: ['ogol'] }));
  // Transfermarkt: junta com o mesmo jogador do ogol (mesmo nascimento ou mesmo nome), senão entra como novo
  for (const t of tmL || []) {
    const igual = jogadores.find((p) => (t.nascimento && p.nascimento === t.nascimento) || chave(p.apelido) === chave(t.apelido) || (t.nome && chave(p.nome) === chave(t.nome)));
    if (igual) {
      igual.fontes.push('Transfermarkt');
      igual.tm = t.tm;
      for (const k of ['nome', 'numero', 'nascimento', 'posicao']) if (igual[k] == null && t[k] != null) igual[k] = t[k];
    } else jogadores.push({ ...t, fontes: ['Transfermarkt'] });
  }
  return { atualizado: new Date().toISOString(), fontes: { ogol: !!og, transfermarkt: !!tmL }, ...(Object.keys(erros).length ? { erros } : {}), jogadores };
}

async function handler(req, res) {
  if (req.method && req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'metodo' }); }
  try {
    const out = await buscar();
    // com uma fonte faltando, guarda só 1 minuto (para não ficar 1 hora com a lista pela metade)
    res.setHeader('Cache-Control', out.erros ? 'public, s-maxage=60' : 'public, s-maxage=3600, stale-while-revalidate=600');
    return res.status(200).json(out);
  } catch (e) {
    console.error('elenco_falhou', e.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Não foi possível consultar o ogol nem o Transfermarkt agora.' });
  }
}

module.exports = handler;
module.exports.chave = chave;
module.exports.posicao = posicao;
module.exports.buscar = buscar;
