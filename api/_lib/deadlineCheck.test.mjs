import assert from 'node:assert/strict';
import { checkOpportunityDeadline, pageFingerprint, pickForDeadlineCheck, validateAiAnswer } from './deadlineCheck.js';

const today = new Date('2026-11-28T12:00:00Z');
const page = (url, text, links = []) => ({ url, text, links, pageFetches: 1 });
const fetcher = (pages) => async (url) => {
  if (!(url in pages)) throw Object.assign(new Error(`Não foi possível ler ${url} (HTTP 404).`), { pageFetches: 1 });
  return pages[url];
};
const noModel = async () => { throw new Error('a IA não deveria ser chamada'); };

// 1. Prazo futuro com citação literal → aplicado sem IA; "Encerrada" volta a "Aprovada"
{
  const opp = { id: 1, title: 'Programa X', link: 'https://x.org', deadline: '15 de março de 2026', status: 'Encerrada', inscricoes: 'Encerrada' };
  const r = await checkOpportunityDeadline(opp, { today, deps: {
    fetchPage: fetcher({ 'https://x.org': page('https://x.org', 'Welcome to Programa X. Application deadline: March 15, 2027.') }),
    structuredModel: noModel,
  } });
  assert.equal(r.kind, 'deadline');
  assert.deepEqual(r.patch, { deadline: '15 de março de 2027', inscricoes: 'Aberta', status: 'Aprovada' });
  assert.equal(r.metrics.modelCalls, 0);
}
console.log('ok: new deadline applied without AI');

// 2. Página igual à da última verificação → nada, sem IA
{
  const text = 'Programa Y. See you next year!';
  const opp = { id: 2, title: 'Y', link: 'https://y.org', deadline: '1 de maio de 2026', status: 'Aprovada', page_fingerprint: pageFingerprint([{ url: 'https://y.org', text }]) };
  const r = await checkOpportunityDeadline(opp, { today, deps: { fetchPage: fetcher({ 'https://y.org': page('https://y.org', text) }), structuredModel: noModel } });
  assert.equal(r.kind, 'unchanged');
}
console.log('ok: unchanged page skips everything');

// 3. Inscrições encerradas (caso real: Programa Bloomer)
{
  const opp = { id: 3, title: 'Programa Bloomer', link: 'https://www.institutoblooma.org.br/bloomer', deadline: null, status: 'Aprovada', inscricoes: 'Aberta' };
  const r = await checkOpportunityDeadline(opp, { today, deps: {
    fetchPage: fetcher({ [opp.link]: page(opp.link, 'Processo seletivo 2027. A inscrições do Processo Seletivo 2027 já acabaram. Fique de olho nas nossas redes.') }),
    structuredModel: noModel,
  } });
  assert.equal(r.kind, 'closed');
  assert.deepEqual(r.patch, { inscricoes: 'Encerrada' });
}
console.log('ok: closed applications detected');

// 4. IA só quando os detectores não acham nada, e só com citação literal
{
  const text = 'The 2027 summer cohort welcomes students. Send your materials before the fifteenth of March 2027 via the portal.';
  const opp = { id: 4, title: 'Z', link: 'https://z.org', deadline: 'Março', status: 'Aprovada' };
  const pages = { 'https://z.org': page('https://z.org', text) };
  let seen = '';
  const good = await checkOpportunityDeadline(opp, { today, deps: { fetchPage: fetcher(pages), structuredModel: async (_s, user) => {
    seen = user;
    return { parsed: { deadline: '15 de março de 2027', quote: 'Send your materials before the fifteenth of March 2027 via the portal.', source_url: 'https://z.org' }, metrics: { modelCalls: 1, inputTokens: 300, outputTokens: 40 } };
  } } });
  assert.equal(good.kind, 'proposal');
  assert.equal(good.proposal.value, '15 de março de 2027');
  assert.ok(seen.length < 1000, 'a IA recebe só as frases com datas');
  const invented = await checkOpportunityDeadline(opp, { today, deps: { fetchPage: fetcher(pages), structuredModel: async () => ({ parsed: { deadline: '15 de março de 2027', quote: 'Deadline is March 15, 2027', source_url: 'https://z.org' }, metrics: {} }) } });
  assert.equal(invented.kind, 'nothing', 'citação inventada é descartada');
}
console.log('ok: AI fallback needs a literal quote');

// 5. Link quebrado
{
  const r = await checkOpportunityDeadline({ id: 5, title: 'W', link: 'https://gone.org', status: 'Aprovada' }, { today, deps: { fetchPage: fetcher({}), structuredModel: noModel } });
  assert.equal(r.kind, 'dead_link');
}
console.log('ok: dead link reported');

// 6. Escolha: pula prazo futuro já confirmado e quem foi verificado há pouco
{
  const rows = [
    { id: 10, link: 'https://a', status: 'Aprovada', deadline: '10 de maio de 2026' },
    { id: 11, link: 'https://b', status: 'Aprovada', deadline: '10 de maio de 2027' },
    { id: 12, link: 'https://c', status: 'Aprovada', deadline: null, deadline_checked_at: '2026-11-20T00:00:00Z' },
    { id: 13, link: 'https://d', status: 'Revisar', deadline: null },
    { id: 14, link: 'https://e', status: 'Encerrada', deadline: '' },
  ];
  assert.deepEqual(pickForDeadlineCheck(rows, today).map((r) => r.id).sort(), [10, 14]);
}
console.log('ok: picks only what needs a check');

assert.equal(validateAiAnswer({ deadline: '1 de janeiro de 2020', quote: 'x', source_url: 'u' }, [{ url: 'u', text: 'x' }], today), null, 'prazo passado da IA é descartado');
console.log('\nAll deadlineCheck tests passed.');
