// api/_lib/catalogMatch.js
//
// Reconhecer, SEM IA e sem rede, se um lead novo (título de post de blog ou
// legenda de Instagram) é uma oportunidade que já está no catálogo. Roda ANTES
// da pesquisa, para que repetições (ex.: "Japan Youth Summit" chegou 10 vezes,
// "YEDx" 8 vezes) não gastem fetch de página nem chamada de modelo.
//
// Funções puras — usadas pelo Sentinel (Instagram, api/sentinel.js) e pelo
// scraper de sites (api/cron/scrape-sources.js). O dedup "de verdade", depois
// da pesquisa, continua existindo em api/sentinel.js (isDuplicateOpportunity).

// Palavras que aparecem em variações do MESMO título sem mudar do que se
// trata ("Programa X" vs "X Program" vs "The X Scholarship") — tiradas antes
// de comparar, pra não contarem como diferença real.
const DISCOVERY_TITLE_NOISE = new Set([
  'apply', 'application', 'applications', 'conference', 'funded', 'fully', 'now',
  'open', 'opportunity', 'program', 'programme', 'programa', 'scholarship', 'bolsa',
  'the', 'a', 'an', 'of', 'for', 'in', 'on', 'at', 'to', 'and', 'with', 'by', 'from',
  'official', 'oficial', 'international', 'internacional', 'global', 'national', 'nacional',
  'e', 'de', 'da', 'do', 'das', 'dos', 'no', 'na', 'nos', 'nas', 'um', 'uma', 'uns', 'umas',
  'com', 'para', 'por', 'em', 'ao', 'aos',
]);

export function discoveryTitleTokens(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
    .filter((token) => token && !DISCOVERY_TITLE_NOISE.has(token));
}

export function discoveryTitleSimilarity(left, right) {
  const a = new Set(discoveryTitleTokens(left));
  const b = new Set(discoveryTitleTokens(right));
  if (!a.size || !b.size) return 0;
  const intersection = [...a].filter((token) => b.has(token)).length;
  return intersection / Math.min(a.size, b.size);
}

// Ano da edição não muda QUAL programa é ("Japan Youth Summit 2026" e "...2027"
// são o mesmo). Atualizar a edição é trabalho da revisão anual do catálogo,
// não de um lead novo — então o ano sai da comparação aqui.
const YEAR = /^(?:19|20)\d\d$/;

// Palavras comuns demais para identificar um programa SOZINHAS. Um título de
// catálogo com um token só ("YEDx", "Polygence") só serve para comparar se o
// token for distintivo — "Hackathon" ou "Summit" sozinhos não são.
const GENERIC_SINGLE = new Set([
  'summit', 'forum', 'camp', 'school', 'academy', 'fellowship', 'fellows', 'internship',
  'olympiad', 'olimpiada', 'challenge', 'competition', 'contest', 'award', 'awards', 'prize',
  'hackathon', 'exchange', 'research', 'youth', 'young', 'leaders', 'leadership', 'mentorship',
  'course', 'courses', 'online', 'summer', 'winter', 'students', 'student', 'jovens',
]);

export function catalogMatchTokens(value) {
  return [...new Set(discoveryTitleTokens(value).filter((token) => !YEAR.test(token)))];
}

// Procura no catálogo um título que pareça ser o mesmo programa.
//
//   mode 'title'   — `text` é um TÍTULO curto (post de blog). Bate quando os
//                    dois títulos têm ≥ 3 tokens relevantes, ≥ 80% do menor
//                    aparece no outro e o texto não é mais que ~2x o título; títulos de só 2 tokens só batem se
//                    forem idênticos.
//   mode 'caption' — `text` é uma LEGENDA longa (Instagram). A 1ª linha da
//                    legenda (a manchete) é comparada como um título (regra
//                    acima). No resto da legenda, só bate quando TODOS os
//                    tokens de um título do catálogo com ≥ 4 tokens aparecem —
//                    com 3 tokens soltos num texto longo dava falso positivo
//                    (caso real: "YSEALI Professional Exchange" batia com
//                    "Community Engagement Exchange Program").
//   Nos dois modos, um título de catálogo com UM token só bate se esse token
//   for distintivo (≥ 4 letras e fora de GENERIC_SINGLE) e aparecer no texto.
//
// Conservador de propósito: na dúvida, deixa passar (custa uma pesquisa) em vez
// de esconder uma oportunidade nova.
export function findCatalogMatch(text, catalogTitles, { mode = 'title' } = {}) {
  if (mode === 'caption') {
    const headline = String(text || '').split('\n').map((line) => line.trim()).find(Boolean) || '';
    const byHeadline = findCatalogMatch(headline, catalogTitles, { mode: 'title' });
    if (byHeadline) return byHeadline;
    const body = new Set(catalogMatchTokens(text));
    for (const title of catalogTitles || []) {
      const known = catalogMatchTokens(title);
      if (known.length >= 4 && known.every((token) => body.has(token))) return title;
    }
    return null;
  }
  const candidate = new Set(catalogMatchTokens(text));
  if (!candidate.size) return null;
  for (const title of catalogTitles || []) {
    const known = catalogMatchTokens(title);
    if (known.length === 1) {
      const [only] = known;
      if (only.length >= 4 && !GENERIC_SINGLE.has(only) && candidate.has(only)) return title;
      continue;
    }
    const shared = known.filter((token) => candidate.has(token)).length;
    const smaller = Math.min(known.length, candidate.size);
    // O texto não pode ser muito maior que o título conhecido: uma frase longa
    // que só cita as mesmas palavras soltas não é o mesmo programa.
    const closeInSize = candidate.size <= known.length * 2 + 1;
    if (smaller >= 3 && closeInSize && shared / smaller >= 0.8) return title;
    if (smaller === 2 && known.length === 2 && candidate.size === 2 && shared === 2) return title;
  }
  return null;
}
