// src/lib/scraperWeb.js
//
// Chamadas do painel (tela Sentinel) para /api/cron/scrape-sources: coletar os
// sites, pesquisar a fila, cancelar uma pesquisa e enriquecer links de uma
// oportunidade. O mesmo endpoint roda sozinho uma vez por dia (cron, ver
// vercel.json); estes botões servem para rodar fora do horário.
import { isSupabaseConfigured, supabase } from './supabase';

// Mantenha esta lista igual aos "nome" em api/_lib/scraperSources.js — é só para
// mostrar os botões; a fonte de verdade de qual site realmente roda é o backend.
export const WEB_SOURCES = [
  'Opportunity Desk', 'Opportunities for Youth', 'OYAOP',
];

async function chamarScraper(body) {
  if (!isSupabaseConfigured) throw new Error('Supabase não configurado.');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Entre novamente para rodar o scraper.');
  const response = await fetch('/api/cron/scrape-sources', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const routeMissing = response.status === 404 && !result.error;
    throw new Error(result.error || (routeMissing ? 'A rota do scraper não está disponível neste servidor.' : `Scraper respondeu ${response.status}.`));
  }
  return result;
}

// Fase 1 — busca + filtro de palavra-chave (sem IA). `sites` vazio/omitido = todas as fontes.
export const collectSources = (sites) => chamarScraper({ action: 'collect', ...(sites && sites.length ? { sites } : {}) });

// Fase 2 — a etapa que custa: só roda pros itens escolhidos (`postIds`) ou pros
// N mais antigos da fila (`maxCandidates`, padrão 10). `onRunId`, se passado,
// é chamado assim que o id da execução existe (antes de esperar a pesquisa
// terminar) — é o que permite ao botão "Cancelar" existir, já que sem isso
// o navegador só saberia o runId depois que tudo já tivesse acabado.
export const researchCandidates = async ({ postIds, maxCandidates, onRunId } = {}) => {
  const { runId } = await chamarScraper({
    action: 'research_start', ...(postIds ? { postIds } : {}), ...(maxCandidates ? { maxCandidates } : {}),
  });
  onRunId?.(runId);
  return chamarScraper({
    action: 'research', runId, ...(postIds ? { postIds } : {}), ...(maxCandidates ? { maxCandidates } : {}),
  });
};

// Cancela uma pesquisa em andamento (cooperativo — ver comentário em
// pesquisarCandidatos no backend): os itens já em processamento terminam
// normalmente, mas nenhum item novo é iniciado, e o resto volta pra fila.
// Também libera na hora qualquer item dessa execução preso em "pending" —
// não existe mais um botão separado de "destravar pendentes" pra isso.
export const cancelResearch = (runId) => chamarScraper({ action: 'cancel_research', runId });

// Versão 100% automática (sem devolver lista pra revisão humana) — chamada
// assim que uma oportunidade é aprovada/publicada, pra já sair com os links
// extras (vídeo, cobertura, discussão) sem esperar nenhuma janela de tempo.
// Só entra em `resources` o que a IA marcar "sugerido" + "confiança alta";
// erro aqui nunca deve travar a aprovação em si — sempre chame com .catch.
export const enrichApprovedOpportunityNow = (opportunityId) => chamarScraper({
  action: 'enrich_auto', opportunityId,
});
