import assert from 'node:assert/strict';
import { catalogMatchTokens, findCatalogMatch } from './catalogMatch.js';

// Casos reais de 2026-11 (consulta em sentinel_posts): programas que entraram
// na fila várias vezes porque o título vinha reescrito ou com o ano novo.
const catalogo = [
  'Japan Youth Summit 2026', 'YEDx 2026', 'Global Youth Climate Training Programme 2026',
  'Young Feminist AI School', 'MathILy-Er', 'Polygence', 'Hackathon',
];

// O ano não conta
assert.deepEqual(catalogMatchTokens('Japan Youth Summit 2027'), ['japan', 'youth', 'summit']);

// modo 'title' (posts de blog)
assert.equal(findCatalogMatch('Japan Youth Summit 2027 | Fully Funded', catalogo), 'Japan Youth Summit 2026');
assert.equal(findCatalogMatch('Global Youth Climate Training Programme 2027 (Fully Funded)', catalogo), 'Global Youth Climate Training Programme 2026');
assert.equal(findCatalogMatch('Young Feminist AI School 2026 is open for applications', catalogo), 'Young Feminist AI School');
assert.equal(findCatalogMatch('Apply now: YEDx 2027 in Paris', catalogo), 'YEDx 2026');
assert.equal(findCatalogMatch('MathILy-Er', catalogo), 'MathILy-Er');
console.log('ok: repeated programs are recognised');

// Não pode esconder oportunidade NOVA
assert.equal(findCatalogMatch('Youth Summit in Kenya', catalogo), null);
assert.equal(findCatalogMatch('Global Hackathon for teens', catalogo), null, 'token genérico sozinho não identifica programa');
assert.equal(findCatalogMatch('Japan Science Olympiad 2027', catalogo), null);
assert.equal(findCatalogMatch('Climate Training for Teachers', catalogo), null);
console.log('ok: new programs are not hidden');

// modo 'caption' (Instagram): todos os tokens do título do catálogo na legenda
assert.equal(findCatalogMatch('🌏 Japan Youth Summit 2027! Apply by Jan 10. Link in bio #japan #youth', catalogo, { mode: 'caption' }), 'Japan Youth Summit 2026');
assert.equal(findCatalogMatch('Summit for youth in Japan? Not this time — check the Korea Youth Forum', catalogo, { mode: 'caption' }), null, '3 palavras soltas numa legenda não bastam');
// Caso real (fila de 2026-11-28): outro programa cuja legenda cita as palavras do título do catálogo
assert.equal(findCatalogMatch('🌏 YSEALI PROFESSIONAL EXCHANGE 2026: Six-Week Professional Fellowship\n\nBuild community engagement skills through this exchange...', ['Community Engagement Exchange Program'], { mode: 'caption' }), null);
assert.equal(findCatalogMatch('🌍 Community Engagement Exchange Program 2027: Leadership & Service\n\nApply now', ['Community Engagement Exchange Program'], { mode: 'caption' }), 'Community Engagement Exchange Program');
assert.equal(findCatalogMatch('New youth summit in Brazil, apply now!', catalogo, { mode: 'caption' }), null);
console.log('ok: caption mode');

console.log('\nAll catalogMatch tests passed.');
