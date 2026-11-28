import assert from 'node:assert/strict';
import { batePalavras, restritoAOutroPais, passaFiltro, slugTitulo } from './scraperFilters.js';
import { FILTROS } from './scraperSources.js';

// batePalavras: limite de palavra (não casa substring dentro de outra palavra)
assert.equal(batePalavras('this is for teen students', ['teen']), true);
assert.equal(batePalavras('this is for teens', ['teen']), false); // 'teen' != 'teens' (whole-word only, same as the word list having both)
assert.equal(batePalavras('eighteen candidates in the canteen', ['teen']), false);
assert.equal(batePalavras('ages 13-18 welcome', ['ages 13']), true);
assert.equal(batePalavras('ages 130 welcome', ['ages 13']), false);
console.log('ok: batePalavras respects word boundaries');

// restritoAOutroPais: sinal de abertura (Brasil/Latam/global) sempre vence a trava
assert.equal(restritoAOutroPais('Open to Brazilian citizens only', FILTROS), false);
assert.equal(restritoAOutroPais('Applicants must be a resident of the United States', FILTROS), true);
assert.equal(restritoAOutroPais('Open only to US nationals', FILTROS), true);
assert.equal(restritoAOutroPais('A great program for high schoolers everywhere', FILTROS), false);
console.log('ok: restritoAOutroPais');

// passaFiltro: caso real esperado a passar (ensino médio + financeiro + sem exclusão)
const passa = passaFiltro({
  texto: 'Fully funded summer program for high school students aged 15-18, open to all nationalities.',
}, FILTROS);
assert.equal(passa.passou, true, `esperava passar: ${passa.motivo}`);

// caso real esperado a NÃO passar (é pós-graduação, mesmo mencionando "high school" de passagem)
const naoPassa = passaFiltro({
  texto: 'Fully funded PhD program, open to all nationalities, some participants come from high school outreach.',
}, FILTROS);
assert.equal(naoPassa.passou, false, 'PhD program deveria ser excluído mesmo mencionando high school');

// caso "youth" ambíguo + marcador adulto -> derruba
const youthAdulto = passaFiltro({
  texto: 'A fully funded accelerator for young entrepreneurs aged 18-30, open to all countries.',
}, FILTROS);
assert.equal(youthAdulto.passou, false, 'accelerator adulto não deve passar só por causa de "young"');

// caso "youth" ambíguo SEM marcador adulto -> passa (gap year, por exemplo)
const youthOk = passaFiltro({
  texto: 'A free gap year program for young people aged 18-19, open to all nationalities, fully funded.',
}, FILTROS);
assert.equal(youthOk.passou, true, `gap year deveria passar: ${youthOk.motivo}`);
// Regra rígida (2026-11-28): "youth"/"young" sozinhos NÃO bastam — mesmo sem
// marcador adulto. Antes isso passava e enchia a fila de programas 18-35.
const youthSemSinalForte = passaFiltro({
  texto: 'Fully funded youth leadership summit for young changemakers, open to all nationalities.',
}, FILTROS);
assert.equal(youthSemSinalForte.passou, false, 'youth sem sinal claro de ensino médio não deve passar');

// ...mas com sinal claro de ensino médio, passa.
const youthComSinalForte = passaFiltro({
  texto: 'Fully funded youth leadership summit for high school students, open to all nationalities.',
}, FILTROS);
assert.equal(youthComSinalForte.passou, true, `deveria passar: ${youthComSinalForte.motivo}`);

// Financeiro sem termos ambíguos: bolsa para ORGANIZAÇÕES ("grant") e "funded by"
// não contam mais como sinal de que é grátis para o aluno.
// "grant" volta a contar (caso real: Rising Explorer Grant) — bolsa para
// organização cai pelo nível, não pelo financeiro.
const risingExplorer = passaFiltro({ texto: 'Rising Explorer Grant 2027: Are you a high school or undergraduate student with a research idea? Win up to $2,000.' }, FILTROS);
assert.equal(risingExplorer.passou, true, `grant para estudantes deveria passar: ${risingExplorer.motivo}`);
const grantOrg = passaFiltro({ texto: 'Grant opportunity for Canadian charities and qualified donees, up to $50,000.' }, FILTROS);
assert.equal(grantOrg.passou, false, 'grant para organizações continua fora (sem público estudantil)');
const intl = passaFiltro({ texto: 'Lester B. Pearson International Scholarship, the most prestigious award for international students. Fully funded.' }, FILTROS);
assert.equal(intl.passou, true, `"international students" deveria contar como nível: ${intl.motivo}`);
const feeWaiver = passaFiltro({ texto: 'Summer camp for high school students with a fee waiver available.' }, FILTROS);
assert.equal(feeWaiver.passou, true, `"fee waiver" deveria contar: ${feeWaiver.motivo}`);

// Graduação (qualquer ano) é público-alvo desde 2026-11-28; pós e profissional não.
const graduacao = passaFiltro({ texto: 'Fully funded summer research internship for undergraduate students from any country.' }, FILTROS);
assert.equal(graduacao.passou, true, `graduação deveria passar: ${graduacao.motivo}`);
const mestrado = passaFiltro({ texto: "Fully funded master's scholarship for international students." }, FILTROS);
assert.equal(mestrado.passou, false, 'mestrado continua fora');
const profissional = passaFiltro({ texto: 'Young Professionals Programme, fully funded, for undergraduate degree holders.' }, FILTROS);
assert.equal(profissional.passou, false, 'programa para jovens profissionais continua fora');

// Teto da fila e fonte desligada
assert.equal(FILTROS.maxNovosPorSite, 10);
console.log('ok: passaFiltro');

// slugTitulo: mesma oportunidade escrita com artigo/pontuação/ordem diferentes
// -> mesmo slug. O ano e siglas CONTAM de propósito (ver SLUG_STOP em
// scraperFilters.js: a mesma olimpíada em 2025 e 2026 não pode virar o mesmo
// slug); títulos reescritos de outro jeito são pegos por catalogMatch.js.
assert.equal(
  slugTitulo('The Global Youth Leadership Summit 2026'),
  slugTitulo('Global Youth Leadership Summit, 2026'),
);
assert.notEqual(slugTitulo('Math Olympiad 2025'), slugTitulo('Math Olympiad 2026'));
assert.notEqual(slugTitulo('Ocean Science Bowl'), slugTitulo('Math Olympiad'));
console.log('ok: slugTitulo groups equivalent titles');

console.log('\nAll scraperFilters tests passed.');
