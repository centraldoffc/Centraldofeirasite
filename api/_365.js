// Estatísticas de um jogo no 365scores (/web/game/stats) no formato da página do jogo:
// [nome, mandante, visitante]. Usado pelo robô do jogo (api/jogo.js, 2027 em diante)
// e pelo robô de uma vez de 2026 (ferramentas/importar-estatisticas-2026-365.mjs).
// Cartões não entram: a página conta pelos lances.

// nome no 365 → nome na página (pelo texto, que é o que o 365 mantém igual entre os jogos)
const NOMES = [
  [/^posse/i, 'Posse de bola'],
  [/^total de (chutes|finaliza)/i, 'Total de finalizações'],
  [/^(chutes|finaliza[çc][õo]es) no (gol|alvo)/i, 'Finalizações no alvo'],
  [/^(chutes|finaliza[çc][õo]es) para fora/i, 'Finalizações para fora'],
  [/^chutes bloqueados/i, 'Finalizações bloqueadas'],
  [/^escanteios/i, 'Escanteios'],
  [/^defesas/i, 'Defesas do goleiro'],
  [/^faltas/i, 'Faltas cometidas'],
  [/^impedimentos/i, 'Impedimentos'],
  [/^(chutes|tiros) livres/i, 'Tiros livres'],
  [/^tiros de meta/i, 'Tiros de meta'],
  [/^laterais/i, 'Laterais'],
  [/^(total de )?passes$/i, 'Passes'],
  [/^passes (certos|completos)/i, 'Passes certos'],
  [/^desarmes/i, 'Desarmes'],
];
const numero = (v) => {
  const n = Number(String(v ?? '').replace('%', '').replace(',', '.').trim());
  return Number.isFinite(n) && n >= 0 && n < 100000 ? Math.round(n) : null;
};

function estatisticas365(json, idCasa) {
  const por = new Map(); // nome → [casa, fora]
  for (const s of json?.statistics || []) {
    const nome = NOMES.find(([re]) => re.test(String(s.name || '').trim()))?.[1];
    const v = numero(s.value);
    if (!nome || v == null) continue;
    const par = por.get(nome) || [null, null];
    par[Number(s.competitorId) === Number(idCasa) ? 0 : 1] = v;
    por.set(nome, par);
  }
  const saida = [...por].filter(([, [a, b]]) => a != null && b != null).map(([k, [a, b]]) => [k, a, b]);
  // posse que não fecha 100 por causa do arredondamento
  const posse = saida.find(([k]) => k === 'Posse de bola');
  if (posse && posse[1] + posse[2] !== 100) posse[2] = 100 - posse[1];
  return saida;
}

module.exports = { estatisticas365 };
