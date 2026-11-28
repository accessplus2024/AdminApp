// api/_lib/deadlineCheck.js
//
// Verificação anual barata do catálogo: "a oportunidade ainda existe e qual é
// o prazo?". Ao contrário da revisão completa (até 8 páginas + 2-3 chamadas
// de modelo por oportunidade), aqui:
//
//   1. ESCOLHA (sem rede): só oportunidades com prazo passado, vazio ou só com
//      o mês, que não foram verificadas nos últimos CHECK_INTERVAL_DAYS dias.
//   2. BUSCA: só o link oficial + no máximo 1 página de inscrição/prazo.
//   3. DETECÇÃO (sem IA): prazo futuro com citação literal, inscrições
//      contínuas, inscrições encerradas, link quebrado. Página igual à da
//      última verificação (mesma impressão digital) → nada a fazer.
//   4. IA (só se precisar): página mudou e nenhum detector achou nada → o
//      modelo vê SÓ as frases com datas (~2.500 caracteres), e a citação
//      dele precisa existir literalmente na fonte.
//
// O que a detecção sem IA acha é aplicado direto no catálogo (decidido em
// 2026-11-28: alta confiança = citação literal da página oficial) e fica
// registrado como proposta "approved" (trilha de auditoria). O que vem da IA
// vira proposta pendente para um humano.
import { createHash } from 'node:crypto';
import {
  addMetrics, callStructuredModel, comparableEvidenceText, emptyMetrics, fetchPageText,
  findExplicitClosedApplications, findRelevantDeadlineEvidence, findRollingDeadlineEvidence,
  isPastDate, normalizeDeadlineOutput, parseDateParts,
} from '../sentinel.js';
import { refreshBucket } from '../../mcp/catalogTriage.js';

export const CHECK_INTERVAL_DAYS = 30;
export const MAX_PER_RUN = 15;
const MAX_AI_CALLS_PER_RUN = 5;
const CONCURRENCY = 3;
const SNIPPET_CHARS = 2500;
const DAY_MS = 24 * 60 * 60 * 1000;

// Buckets de catalogTriage que NÃO precisam de verificação: prazo futuro já
// confirmado.
const FRESH_BUCKETS = new Set(['future_beyond_window', 'in_window']);

export function needsDeadlineCheck(opportunity, today = new Date()) {
  if (!opportunity?.link) return false;
  if (!['Aprovada', 'Encerrada'].includes(opportunity.status)) return false;
  if (FRESH_BUCKETS.has(refreshBucket(opportunity.deadline, today))) return false;
  const checkedAt = opportunity.deadline_checked_at ? new Date(opportunity.deadline_checked_at) : null;
  return !checkedAt || today - checkedAt >= CHECK_INTERVAL_DAYS * DAY_MS;
}

export function pickForDeadlineCheck(rows = [], today = new Date(), limit = MAX_PER_RUN) {
  const rank = { month_in_window: 0, past_cycle_due: 1, empty: 2, month_soon: 3, rolling: 4, month_later: 5, past_later: 6 };
  return rows
    .filter((row) => needsDeadlineCheck(row, today))
    .sort((a, b) => (rank[refreshBucket(a.deadline, today)] ?? 9) - (rank[refreshBucket(b.deadline, today)] ?? 9) || Number(b.id) - Number(a.id))
    .slice(0, limit);
}

export function pageFingerprint(sources = []) {
  const text = sources.map((source) => comparableEvidenceText(source.text)).join('\n');
  return createHash('sha256').update(text).digest('hex').slice(0, 32);
}

// Escolhe no máximo 1 página adjacente que pareça de inscrição/prazo.
const DEADLINE_LINK_PATTERN = /\b(?:deadline|dates|timeline|calendar|apply|application|how-to-apply|admissions?|inscri|prazo|cronograma|calendario|edital|regulamento)/i;
export function pickDeadlinePage(links = [], primaryUrl = '') {
  return [...links]
    .filter((link) => link?.url && link.url !== primaryUrl && DEADLINE_LINK_PATTERN.test(`${link.url} ${link.label || ''}`))
    .sort((a, b) => (b.score || 0) - (a.score || 0))[0] || null;
}

// Decide o resultado SEM IA. Devolve { kind, patch?, evidence?, needsAi }.
//   kind: 'deadline' | 'rolling' | 'closed' | 'unchanged' | 'nothing'
export function decideDeadlineOutcome({ opportunity, sources, fingerprint, today = new Date() }) {
  if (opportunity.page_fingerprint && opportunity.page_fingerprint === fingerprint) {
    return { kind: 'unchanged', needsAi: false };
  }
  const deadline = findRelevantDeadlineEvidence(sources, today, opportunity);
  if (deadline && !isPastDate(deadline.value, today)) {
    if (deadline.value === opportunity.deadline && opportunity.inscricoes === 'Aberta') return { kind: 'nothing', needsAi: false };
    return { kind: 'deadline', evidence: deadline, patch: reopenPatch(opportunity, deadline.value), needsAi: false };
  }
  const rolling = findRollingDeadlineEvidence(sources);
  if (rolling) {
    if (opportunity.deadline === rolling.value && opportunity.inscricoes === 'Aberta') return { kind: 'nothing', needsAi: false };
    return { kind: 'rolling', evidence: rolling, patch: reopenPatch(opportunity, rolling.value), needsAi: false };
  }
  const closed = findExplicitClosedApplications(sources, opportunity);
  if (closed) {
    if (opportunity.inscricoes === 'Encerrada') return { kind: 'nothing', needsAi: false };
    return { kind: 'closed', evidence: closed, patch: { inscricoes: 'Encerrada' }, needsAi: false };
  }
  // Só um prazo PASSADO (o ciclo atual ainda não foi anunciado) não é novidade.
  return { kind: 'nothing', needsAi: true };
}

function reopenPatch(opportunity, deadline) {
  const patch = { deadline, inscricoes: 'Aberta' };
  // "Encerrada" no status é o legado de quando o status também dizia se as
  // inscrições estavam abertas; uma edição nova volta a ser Aprovada.
  if (opportunity.status === 'Encerrada') patch.status = 'Aprovada';
  return patch;
}

// Só as frases que falam de data/prazo — é isso que vai para a IA.
const DATE_HINT = /\b(?:20\d{2}|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|deadline|prazo|inscri|apply|applications?|rolling|closed|encerrad)\b/i;
export function dateSnippets(sources = [], maxChars = SNIPPET_CHARS) {
  const out = [];
  let used = 0;
  for (const source of sources) {
    const sentences = String(source.text || '').split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    for (const sentence of sentences) {
      if (!DATE_HINT.test(sentence)) continue;
      const line = `[${source.url}] ${sentence.slice(0, 300)}`;
      if (used + line.length > maxChars) return out.join('\n');
      out.push(line);
      used += line.length + 1;
    }
  }
  return out.join('\n');
}

const AI_SYSTEM = `Você verifica o PRAZO DE INSCRIÇÃO atual de uma oportunidade para estudantes. Recebe só frases de páginas oficiais que mencionam datas. Hoje é {{today}}.
Regras: deadline é só a data limite para se inscrever/candidatar (não data do evento, resultado ou início). Prefira o ciclo atual ou o próximo. Não invente: se não houver prazo explícito, use null.
Responda SOMENTE com JSON cru: {"deadline":"D de mês de YYYY" ou null,"rolling":true|false,"closed":true|false,"quote":"frase copiada literalmente","source_url":"url da frase"}`;

export function validateAiAnswer(answer, sources, today = new Date()) {
  const quote = String(answer?.quote || '').trim();
  const source = sources.find((item) => item.url === answer?.source_url) || null;
  if (!quote || !source || !comparableEvidenceText(source.text).includes(comparableEvidenceText(quote))) return null;
  if (answer.deadline) {
    const value = normalizeDeadlineOutput(answer.deadline);
    if (!value || !parseDateParts(value) || isPastDate(value, today)) return null;
    return { kind: 'deadline', value, quote, source_url: source.url };
  }
  if (answer.rolling) return { kind: 'rolling', value: 'Inscrições contínuas', quote, source_url: source.url };
  if (answer.closed) return { kind: 'closed', quote, source_url: source.url };
  return null;
}

async function fetchSources(link, deps) {
  const fetchPage = deps.fetchPage || fetchPageText;
  let pageFetches = 0;
  const primary = await fetchPage(link, { maxChars: 20_000, discoverLinks: true });
  pageFetches += primary.pageFetches || 1;
  const sources = [{ url: primary.url, text: primary.text }];
  const adjacent = pickDeadlinePage(primary.links, primary.url);
  if (adjacent) {
    try {
      const page = await fetchPage(adjacent.url, { maxChars: 12_000, discoverLinks: false });
      pageFetches += page.pageFetches || 1;
      sources.push({ url: page.url, text: page.text });
    } catch (error) { pageFetches += error.pageFetches || 1; }
  }
  return { sources, pageFetches };
}

// Verifica UMA oportunidade. Não grava nada; devolve o que gravar.
export async function checkOpportunityDeadline(opportunity, { today = new Date(), allowAi = true, deps = {} } = {}) {
  let metrics = emptyMetrics();
  let fetched;
  try {
    fetched = await fetchSources(opportunity.link, deps);
  } catch (error) {
    const dead = /HTTP (?:404|410)\b/.test(String(error.message || ''));
    return { kind: dead ? 'dead_link' : 'fetch_failed', error: String(error.message || error), metrics: addMetrics(metrics, { pageFetches: error.pageFetches || 1 }) };
  }
  metrics = addMetrics(metrics, { pageFetches: fetched.pageFetches });
  const fingerprint = pageFingerprint(fetched.sources);
  const outcome = decideDeadlineOutcome({ opportunity, sources: fetched.sources, fingerprint, today });
  if (!outcome.needsAi || !allowAi) return { ...outcome, fingerprint, metrics, aiSkipped: outcome.needsAi && !allowAi };

  const snippets = dateSnippets(fetched.sources);
  if (!snippets) return { kind: 'nothing', fingerprint, metrics };
  const model = deps.structuredModel || callStructuredModel;
  try {
    const response = await model(
      AI_SYSTEM.replace('{{today}}', today.toISOString().slice(0, 10)),
      `Oportunidade: ${opportunity.title}\nPrazo no catálogo: ${opportunity.deadline || '(vazio)'}\n\nFRASES:\n${snippets}`,
      { maxTokens: 400 },
    );
    metrics = addMetrics(metrics, response.metrics || {});
    const found = validateAiAnswer(response.parsed, fetched.sources, today);
    if (!found) return { kind: 'nothing', fingerprint, metrics, usedAi: true };
    return { kind: 'proposal', proposal: found, fingerprint, metrics, usedAi: true };
  } catch (error) {
    return { kind: 'nothing', fingerprint, metrics: addMetrics(metrics, error.metrics || {}), usedAi: true, error: String(error.message || error) };
  }
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }));
  return results;
}

// Executa um lote: escolhe, verifica, aplica o que é de alta confiança, cria
// propostas para o resto e devolve um resumo para a tela.
export async function runDeadlineCheck(supabase, { runId, userId, opportunityIds = null, today = new Date(), deps = {} } = {}) {
  const columns = 'id, title, link, deadline, status, inscricoes, deadline_checked_at, page_fingerprint';
  let query = supabase.from('opportunities').select(columns);
  query = opportunityIds?.length ? query.in('id', opportunityIds) : query.in('status', ['Aprovada', 'Encerrada']);
  const { data: rows, error } = await query;
  if (error) throw error;
  const picked = opportunityIds?.length ? rows : pickForDeadlineCheck(rows, today);

  let aiCalls = 0;
  let metrics = emptyMetrics();
  const results = await mapLimit(picked, CONCURRENCY, async (opportunity) => {
    const allowAi = aiCalls < MAX_AI_CALLS_PER_RUN;
    const result = await checkOpportunityDeadline(opportunity, { today, allowAi, deps });
    if (result.usedAi) aiCalls += 1;
    metrics = addMetrics(metrics, result.metrics || {});
    const now = new Date().toISOString();
    const base = { run_id: runId, opportunity_id: opportunity.id, source_url: opportunity.link, model_calls: result.usedAi ? 1 : 0, page_fetches: result.metrics?.pageFetches || 0, input_tokens: result.metrics?.inputTokens || 0, output_tokens: result.metrics?.outputTokens || 0 };
    const original = { deadline: opportunity.deadline ?? null, status: opportunity.status, inscricoes: opportunity.inscricoes ?? null };

    if (result.patch) {
      const { error: updateError } = await supabase.from('opportunities').update({ ...result.patch, deadline_checked_at: now, page_fingerprint: result.fingerprint }).eq('id', opportunity.id);
      if (updateError) return { id: opportunity.id, title: opportunity.title, kind: 'failed', error: updateError.message };
      const changes = Object.fromEntries(Object.entries(result.patch).map(([field, after]) => [field, { before: original[field] ?? null, after }]));
      await supabase.from('sentinel_research_proposals').insert({
        ...base, status: 'approved', original, proposed: { ...original, ...result.patch }, changes,
        evidence: { [result.patch.deadline ? 'deadline' : 'inscricoes']: result.evidence },
        approved_fields: Object.keys(result.patch), reviewed_by: userId || null, reviewed_at: now,
        notes: 'Aplicado automaticamente pela verificação anual de prazos (citação literal da página oficial, sem IA).',
      });
      return { id: opportunity.id, title: opportunity.title, kind: result.kind, applied: result.patch, quote: result.evidence?.quote };
    }

    if (result.kind === 'proposal' && result.proposal.value) {
      await supabase.from('sentinel_research_proposals').insert({
        ...base, status: 'pending', original, proposed: { ...original, deadline: result.proposal.value },
        changes: { deadline: { before: original.deadline, after: result.proposal.value } },
        evidence: { deadline: { quote: result.proposal.quote, source_url: result.proposal.source_url, kind: result.proposal.kind === 'rolling' ? 'rolling_deadline' : 'application_deadline' } },
        notes: 'Sugerido pela IA na verificação anual de prazos — confira a citação antes de aplicar.',
      });
    }

    const touch = { deadline_checked_at: now };
    if (result.fingerprint) touch.page_fingerprint = result.fingerprint;
    if (result.kind !== 'fetch_failed') await supabase.from('opportunities').update(touch).eq('id', opportunity.id);
    return { id: opportunity.id, title: opportunity.title, kind: result.kind, proposal: result.proposal || null, error: result.error || null };
  });

  const counts = {};
  for (const result of results) counts[result.kind] = (counts[result.kind] || 0) + 1;
  return { checked: results.length, counts, results, aiCalls, metrics };
}
