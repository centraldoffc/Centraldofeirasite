// O que os robôs trouxeram, para o /gerenciar → Score mostrar ao lado das correções.
//   /api/score-base?ano=2026  → jogos e tabela guardados de 2026 (robôs de uma vez)
//   /api/score-base?ano=2027  → jogos do robô (/api/jogos) e tabela do Baianão (/api/baianao), se for o ano atual
// Só leitura de dados públicos (os mesmos que o site mostra); as correções ficam no banco (score_ajustes).
const JOGOS_2026 = require('./_dados/jogos-2026.json');
const TABELA_2026 = require('./_dados/tabela-2026.json');
const { buscar: buscarJogos } = require('./jogos.js');
const { buscar: buscarTabela } = require('./baianao.js');

const tabelaCurta = (t) => t && { temporada: t.temporada, times: t.times.map(({ nome, pts, v, e, d, gp, gc }) => ({ nome, pts, v, e, d, gp, gc })) };

async function base(ano) {
  if (ano === 2026) return { ano, jogos: JOGOS_2026, tabela: tabelaCurta(TABELA_2026) };
  const [j, t] = await Promise.all([buscarJogos().catch(() => null), buscarTabela().catch(() => null)]);
  return {
    ano,
    jogos: (j?.jogos || []).filter((x) => x.data.startsWith(String(ano))),
    tabela: t && t.temporada === ano ? tabelaCurta(t) : null,
  };
}

async function handler(req, res) {
  const ano = Number(req.query?.ano);
  if (!Number.isInteger(ano) || ano < 2026 || ano > 2100) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ error: 'ano_invalido' });
  }
  try {
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.status(200).json(await base(ano));
  } catch (e) {
    console.log(JSON.stringify({ rota: 'GET /api/score-base', ano, erro: String(e.message || e) }));
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: 'base_indisponivel' });
  }
}

module.exports = handler;
module.exports.base = base;
