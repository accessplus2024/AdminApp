import { isSupabaseConfigured, supabase } from './supabase';

export const SENTINEL_STATUS = {
  queued: { label: 'Na fila', variant: 'neutral' },
  pending: { label: 'Processando', variant: 'primary' },
  qualified: { label: 'Qualificada', variant: 'success' },
  duplicate: { label: 'Duplicada', variant: 'neutral' },
  rejected: { label: 'Rejeitada', variant: 'warning' },
  failed: { label: 'Falhou', variant: 'danger' },
};

export const RESEARCH_RUN_STATUS = {
  running: { label: 'Em andamento', variant: 'primary' },
  completed: { label: 'Concluída', variant: 'success' },
  partial: { label: 'Parcial', variant: 'warning' },
  failed: { label: 'Falhou', variant: 'danger' },
  cancelling: { label: 'Cancelando…', variant: 'warning' },
  cancelled: { label: 'Cancelada', variant: 'neutral' },
};

export const PROPOSAL_STATUS = {
  pending: { label: 'Aguardando revisão', variant: 'warning' },
  approved: { label: 'Aplicada', variant: 'success' },
  partially_approved: { label: 'Aplicada parcialmente', variant: 'primary' },
  rejected: { label: 'Descartada', variant: 'neutral' },
  no_changes: { label: 'Sem mudanças', variant: 'neutral' },
  failed: { label: 'Falhou', variant: 'danger' },
};

const RESEARCH_RUN_SELECT = [
  'id', 'run_type', 'status', 'requested_count', 'processed_count', 'succeeded_count',
  'failed_count', 'model', 'prompt_version', 'model_calls', 'page_fetches',
  'input_tokens', 'output_tokens', 'metadata', 'error', 'created_by', 'started_at',
  'completed_at', 'created_at',
].join(',');

export async function fetchSentinelPosts() {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('sentinel_posts')
    .select('*, opportunity:opportunities(id,title,status,qualification_status)')
    .order('created_at', { ascending: false })
    .limit(250);
  if (error) throw new Error(error.message);
  return data || [];
}

// Contagem de verdade por status — os cards "Na fila/Processando/
// Qualificadas/..." usavam os mesmos 250 posts mais recentes de
// fetchSentinelPosts, então com mais de 250 registros no total os números
// batidos (ex.: "17 Qualificadas" na tela vs. 23 reais no banco) ficavam
// errados só porque os mais antigos saíam da janela dos 250. Contagem exata
// por status, sem baixar as linhas inteiras.
export async function fetchSentinelPostCounts() {
  if (!isSupabaseConfigured) return {};
  const statuses = Object.keys(SENTINEL_STATUS);
  const entries = await Promise.all(statuses.map(async (status) => {
    const { count, error } = await supabase
      .from('sentinel_posts')
      .select('id', { count: 'exact', head: true })
      .eq('status', status);
    if (error) throw new Error(error.message);
    return [status, count || 0];
  }));
  return Object.fromEntries(entries);
}

// Descarta um post do Sentinel que ficou "qualificado" mas sem nenhuma
// oportunidade vinculada (opportunity_id nulo) — não tem o que aplicar nem
// rejeitar no catálogo, mas o registro continua poluindo "Resultados por
// fonte" pra sempre se ninguém puder tirá-lo de vista.
export async function dismissSentinelPost(postId, note) {
  if (!isSupabaseConfigured) throw new Error('Supabase não configurado (.env).');
  const { error } = await supabase
    .from('sentinel_posts')
    .update({ status: 'rejected', error: note || 'Descartado manualmente na revisão.' })
    .eq('id', postId);
  if (error) throw new Error(error.message);
}

export async function fetchResearchRuns(limit = 20) {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('sentinel_research_runs')
    .select(RESEARCH_RUN_SELECT)
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data || [];
}

export async function fetchResearchRun(runId) {
  if (!isSupabaseConfigured || !runId) return null;
  const { data, error } = await supabase
    .from('sentinel_research_runs')
    .select('*, proposals:sentinel_research_proposals(*, opportunity:opportunities(id,title,deadline,link,status)), posts:sentinel_posts(*, opportunity:opportunities(id,title,status))')
    .eq('id', runId)
    .single();
  if (error) throw new Error(error.message);
  return {
    ...data,
    proposals: (data.proposals || []).sort((a, b) => a.id - b.id),
    posts: (data.posts || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
  };
}

// Sugestões do Sentinel para UMA oportunidade, mais recentes primeiro — usada
// no painel lateral do detalhe da oportunidade.
export async function fetchOpportunityProposals(opportunityId, { status = 'pending' } = {}) {
  if (!isSupabaseConfigured || !opportunityId) return [];
  let query = supabase
    .from('sentinel_research_proposals')
    .select('*, opportunity:opportunities(id,title,deadline,link,status)')
    .eq('opportunity_id', opportunityId)
    .order('created_at', { ascending: false })
    .limit(10);
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data || [];
}

async function callSentinel(body) {
  if (!isSupabaseConfigured) throw new Error('Supabase não configurado.');
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Entre novamente para executar o Sentinel.');
  const response = await fetch('/api/sentinel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const routeMissing = response.status === 404 && !result.error;
    const error = new Error(result.error || (routeMissing
      ? 'A rota do Sentinel não está disponível neste servidor.'
      : `Sentinel respondeu ${response.status}.`));
    error.status = response.status;
    error.routeMissing = routeMissing;
    throw error;
  }
  return result;
}

export const runSentinel = ({ allQueued = false, maxCandidates = 10 } = {}) => callSentinel({ action: 'run', allQueued, maxCandidates });
export const addManualOpportunity = (url) => callSentinel({ action: 'add', url });
// Verificação anual barata de prazos (até 15 oportunidades por clique).
export const checkCatalogDeadlines = (opportunityIds = []) => callSentinel({ action: 'deadline-check', opportunityIds });

const chunks = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, index * size + size));

export async function researchCatalogOpportunities(opportunityIds, onProgress) {
  const run = await callSentinel({ action: 'review-start', opportunityIds });
  onProgress?.({ runId: run.id, processed: 0, total: opportunityIds.length, run });
  try {
    const batches = chunks(opportunityIds, 6);
    let processed = 0;
    for (const batch of batches) {
      const result = await callSentinel({ action: 'review-batch', runId: run.id, opportunityIds: batch });
      processed += result.processed || 0;
      onProgress?.({ runId: run.id, processed, total: opportunityIds.length, run: result.run });
    }
    return await callSentinel({ action: 'review-finish', runId: run.id });
  } catch (error) {
    error.runId = run.id;
    throw error;
  }
}

export async function resumeCatalogResearch(run, onProgress) {
  const selected = (run.metadata?.selected_ids || []).map(Number);
  const completed = new Set((run.proposals || []).map((proposal) => Number(proposal.opportunity_id)));
  const remaining = selected.filter((id) => !completed.has(id));
  let processed = run.processed_count || 0;
  for (const batch of chunks(remaining, 6)) {
    const result = await callSentinel({ action: 'review-batch', runId: run.id, opportunityIds: batch });
    processed += result.processed || 0;
    onProgress?.({ runId: run.id, processed, total: selected.length, run: result.run });
  }
  return callSentinel({ action: 'review-finish', runId: run.id });
}

const ARRAY_EDIT_FIELDS = new Set(['areas', 'level', 'keywords', 'audience']);

export function serializeResearchEdits(edits = {}) {
  return Object.fromEntries(Object.entries(edits).map(([field, value]) => [
    field,
    ARRAY_EDIT_FIELDS.has(field)
      ? String(value || '').split(/\r?\n|,/).map((item) => item.trim()).filter(Boolean)
      : value,
  ]));
}

export const applyResearchProposal = (proposalId, fields, edits = {}) => callSentinel({
  action: 'proposal-apply', proposalId, fields, edits: serializeResearchEdits(edits),
});
export const rejectResearchProposal = (proposalId) => callSentinel({ action: 'proposal-reject', proposalId });
