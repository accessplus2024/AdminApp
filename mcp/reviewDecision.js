// mcp/reviewDecision.js
//
// Travas determinísticas da revisão diária feita pelo Claude (ferramentas
// list_review_queue / decide_opportunity em mcp/server.js). O modelo decide,
// mas uma oportunidade só vira "Aprovada" se TODAS estas checagens passarem —
// o código recusa a aprovação e ela continua em "Revisar" para um humano.
//
// Regras (CLAUDE.md, "INCLUSION FILTER", decidido em 2026-11-28):
//   - link oficial (não Instagram nem agregador de terceiros);
//   - não desqualificada pelo Sentinel;
//   - custo Gratuito / Bolsa / Totalmente Financiado;
//   - nível preenchido (Ensino Médio, Fundamental, Gap ou Faculdade);
//   - prazo futuro ou inscrições contínuas;
//   - título e descrição preenchidos.
import { isRollingDeadline, parseCatalogDeadline } from '../src/lib/deadline.js';

export const ALLOWED_COST = ['Gratuito', 'Bolsa', 'Totalmente Financiado'];
export const ALLOWED_LEVEL = ['Ensino Médio', 'Fundamental', 'Gap', 'Faculdade'];

// Sites que repostam oportunidades de outros: servem para DESCOBRIR, mas o link
// publicado precisa ser o da organização.
const NON_OFFICIAL_HOSTS = [
  'instagram.com', 'facebook.com', 'linkedin.com', 'x.com', 'twitter.com', 'tiktok.com',
  'opportunitiescorners.com', 'opportunitiesforyouth.org', 'opportunitydesk.org', 'oyaop.com',
  'brightscholarship.com', 'youthop.com', 'wp.me', 'opd.to', 'bit.ly', 'linktr.ee',
];

const asList = (value) => (Array.isArray(value) ? value : String(value || '').split(/[,;]\s*/)).map((v) => String(v).trim()).filter(Boolean);

export function isOfficialLink(link) {
  let host;
  try { host = new URL(String(link || '')).hostname.toLowerCase().replace(/^www\./, ''); } catch { return false; }
  return !NON_OFFICIAL_HOSTS.some((bad) => host === bad || host.endsWith(`.${bad}`));
}

export function approvalChecks(opportunity = {}, today = new Date()) {
  const failures = [];
  if (!String(opportunity.title || '').trim()) failures.push('sem título');
  if (!String(opportunity.description || '').trim()) failures.push('sem descrição');
  if (!opportunity.link) failures.push('sem link');
  else if (!isOfficialLink(opportunity.link)) failures.push('link não é oficial (Instagram/agregador) — troque pelo site da organização');
  if (opportunity.qualification_status === 'unqualified') failures.push('o Sentinel marcou como fora do público');
  const cost = asList(opportunity.cost);
  if (!cost.some((c) => ALLOWED_COST.includes(c))) failures.push(`custo "${cost.join(', ') || 'vazio'}" não é Gratuito/Bolsa/Totalmente Financiado`);
  const level = asList(opportunity.level);
  if (!level.some((l) => ALLOWED_LEVEL.includes(l))) failures.push('nível vazio ou fora do público');
  const deadline = opportunity.deadline;
  if (!deadline || !String(deadline).trim()) failures.push('sem prazo');
  else if (!isRollingDeadline(deadline)) {
    const date = parseCatalogDeadline(deadline);
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (!date) failures.push(`prazo "${deadline}" não é uma data completa`);
    else if (date < start) failures.push(`prazo ${deadline} já passou`);
  }
  return { ok: failures.length === 0, failures };
}
