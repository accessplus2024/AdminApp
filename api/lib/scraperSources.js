// api/lib/scraperSources.js
//
// Config único das fontes web do scraper (ported from the old Scrapers/sources/config.json).
//
// Para adicionar uma fonte nova: se for um blog WordPress, basta um objeto aqui com
// metodo 'wp'. Se for RSS puro (sem REST), use metodo 'rss' e forneça `rss`. Se for
// uma SPA que só mostra conteúdo com JavaScript, use metodo 'js', tipo 'listagem' —
// essas rodam um Chromium de verdade (api/lib/scraperFetch.js#coletarJs) e depois
// pedem pra uma IA identificar quais links são de programas de verdade
// (api/lib/listingExtractor.js), já que a página inteira mistura menu/navegação
// com as oportunidades. São as fontes mais caras e menos confiáveis desta lista —
// foram tentadas de novo em 2026-08 (Stand Out Search, SnowDay, Pathspire) e
// removidas de vez logo depois: mesmo com Chromium de verdade, só trazem
// menu/catálogo, nunca as oportunidades (o conteúdo fica atrás de busca/filtro
// interativo que só existe depois de cliques do usuário). Ver comentário junto
// de FONTES abaixo antes de tentar religar qualquer uma delas.

// Removidas em 2026-08-17, checado ao vivo (fetch direto, fora do app):
// - Stand Out Search / Pathspire: a página bruta que o servidor entrega é só
//   a casca do app (734 e 94 caracteres de texto) — a lista de programas de
//   verdade só existe depois de JavaScript rodar no navegador do usuário e
//   chamar uma API própria. Mesmo com Chromium de verdade (já tentado antes,
//   ver histórico), só trazia menu/catálogo, nunca as oportunidades — não
//   vale o custo de manter ligado sem reescrever pra imitar cliques/filtros
//   de verdade dentro do navegador.
// - SnowDay: a própria URL configurada (/search/free) devolve HTTP 404 — o
//   site mudou de estrutura. Mesmo corrigindo pra /search, é a mesma
//   situação das outras duas (SPA sem conteúdo no HTML bruto).
// - Admissions Angle: a URL não é um feed que recebe posts novos — é UM
//   artigo específico ("melhores programas de matemática de verão"), sempre
//   com a mesma lista fixa. Reprocessar isso toda semana nunca traz nada
//   novo, só reencontra os mesmos itens de sempre.
export const FONTES = [
  { nome: 'Opportunity Desk', url: 'https://opportunitydesk.org', metodo: 'wp', tipo: 'feed', ativo: true },
  // Desligada em 2026-11-28: nunca gerou nenhum lead (0 em sentinel_posts).
  { nome: 'Bright Scholarship', url: 'https://brightscholarship.com', metodo: 'wp', tipo: 'feed', ativo: false },
  {
    nome: 'Opportunities for Youth',
    url: 'https://opportunitiesforyouth.org',
    metodo: 'wp',
    tipo: 'feed',
    ativo: true,
    // Este host (WordPress.com/a8c) faz rate-limit de rajada por IP (429), que libera em
    // ~30-60s. Config leve + paciente: sem 'content' (o campo mais pesado), per_page menor,
    // pausa entre páginas, e mais tentativas de backoff antes de cair no RSS.
    perPage: 50,
    semContent: true,
    pausaMs: 2000,
    tentativas: 6,
    esperaInicialMs: 10_000,
  },
  { nome: 'OYAOP', url: 'https://oyaop.com', metodo: 'wp', tipo: 'feed', ativo: true },

  // Reddit foi removido daqui (2026-08) a pedido: deixou de ser fonte de
  // DESCOBERTA automática. Continua disponível só no Enriquecimento (busca
  // manual e pontual por uma oportunidade já aprovada, ver api/lib/enrichment.js),
  // que é uma etapa separada com escopo e risco de ruído bem menores.
];

// Fontes que normalmente publicam com frequência. Se uma destas voltar com ZERO
// itens brutos numa rodada, é mais provável que tenha quebrado do que "não saiu
// nada essa semana" — vale registrar como aviso em vez de deixar passar em silêncio.
export const FONTES_SEMPRE_ATIVAS = new Set(['opportunity desk', 'oyaop']);

export const FILTROS = {
  // 7, não 30 — combina com o ritmo semanal de coleta manual (sem cron
  // diário automático, ver vercel.json): a cada rodada, só interessa o que
  // é novo desde a última vez, não reprocessar um mês inteiro toda semana.
  dias: 7,
  maxPorSite: 60,
  // Teto de leads NOVOS que cada site pode pôr na fila por rodada (os de maior
  // pontuação primeiro). Antes era ilimitado: uma coleta trazia ~100 e a fila
  // chegou a 185 esperando revisão (2026-11-28).
  maxNovosPorSite: 10,
  exigirNivel: true,
  // Rígido (decidido em 2026-11-28): só passa com sinal CLARO de ensino médio,
  // gap year ou graduação (nivelForte). Youth summits/fóruns não são público-alvo. "youth"/"young" sozinhos deixavam entrar muito programa
  // 18-35 — continuam valendo só para a pontuação.
  exigirNivelForte: true,
  exigirFinanceiro: true,
  exigirInternacional: false,

  // sinal CLARO de ensino médio / gap year
  nivelForte: [
    'high school', 'high-school', 'highschool', 'high schooler', 'high-schooler',
    'secondary school', 'secondary student', 'secondary education', 'grade 9', 'grade 10',
    'grade 11', 'grade 12', '9th grade', '10th grade', '11th grade', '12th grade', '9-12',
    'k-12', 'k12', 'sixth form', 'year 11', 'year 12', 'gap year', 'pre-college', 'pre college',
    'pre-university', 'pre university', 'precollege', 'senior year', 'rising senior',
    'rising junior', 'college-bound', 'teen', 'teens', 'teenager', 'adolescent', 'aged 13',
    'aged 14', 'aged 15', 'aged 16', 'aged 17', 'ages 13', 'ages 14', 'ages 15', 'ages 16',
    'ages 17', 'ages 18', '13-18', '14-18', '15-18', '16-18', 'under 18', 'under 19',
    'ensino médio', 'ensino medio',
    // Graduação (qualquer ano) também é público do Access+ (decidido em
    // 2026-11-28): alunos de gap year e universitários usam a plataforma.
    'undergraduate', 'undergraduates', 'undergraduate student', 'undergraduate students',
    'bachelor', 'bachelors', "bachelor's", 'freshman', 'freshmen', 'sophomore', 'sophomores',
    'first-year student', 'first-year students', 'first year students',
    'college student', 'college students', 'university student', 'university students',
    'graduação', 'graduacao', 'universitário', 'universitarios', 'universitários',
    // "international students" = estudantes (geralmente de graduação) de fora
    // do país-sede; pós-graduação continua barrada por `excluir`. Casos reais:
    // Lester B. Pearson Scholarship, Mitacs Globalink.
    'international student', 'international students',
  ],
  // sinal AMBÍGUO ('young'/'youth'/'18-30') — casa programa adulto também
  nivelFraco: [
    'young', 'youth', 'young people', 'young leader', 'young leaders', 'young changemaker',
    'young changemakers', 'aged 18', 'ages 18-', '18-30', '18-35', '18 to 30', '18 to 35',
    'under 30', 'under 35', 'jovens',
  ],
  // se SÓ bate nível fraco, e QUALQUER termo abaixo aparece junto, descarta (é programa
  // adulto/profissional que se chama "youth"). Não derruba item com sinal FORTE.
  adultoMarcadores: [
    'professional', 'professionals', 'career', 'careers', 'workforce', 'employee', 'employees',
    'working professional', 'job seeker', 'job-seeker', 'mid-career', 'early career',
    'aged 21', 'aged 22', 'aged 23', 'aged 24', 'aged 25', '21-35', '25-35', 'adults',
    'practitioner', 'practitioners', 'civil servant', 'policymaker', 'policymakers',
    'accelerator', 'incubator', 'venture', 'ventures', 'seed funding', 'pre-seed',
    'equity-free', 'equity free', 'early-stage', 'early stage', 'angel investor', 'scale-up',
    'sme', 'smes', 'business owner', 'business owners', 'co-founder', 'women in tech',
    'research associate', 'research fellow', 'research fellowship', 'research grant',
    'for organizations', 'for organisations', 'for nonprofits', 'nonprofit organizations',
    'for ngos', 'grantee', 'grantees', 'consortium', 'registered organization',
    'registered organisation',
  ],
  // 'waiver' sozinho saiu (casava "liability waiver"). 'grant(s)' e 'funded'
  // saíram e VOLTARAM no mesmo dia (2026-11-28): com o nível rígido, bolsa para
  // organização já cai por falta de público estudantil, e sem eles o filtro
  // perdia oportunidades boas (caso real: Rising Explorer Grant, para alunos
  // de ensino médio e graduação).
  financeiro: [
    'grant', 'grants', 'funded',
    'fully funded', 'fully-funded', 'fully sponsored', 'full scholarship', 'scholarship',
    'scholarships', 'financial aid', 'need-based', 'free', 'free of charge', 'free program',
    'no cost', 'cost-free', 'zero cost', 'no fee', 'no application fee', 'no participation fee',
    'fee waiver', 'stipend', 'bursary', 'tuition-free', 'tuition free',
    'all expenses', 'expenses paid', 'all costs covered', 'covers all costs', 'travel covered',
    'paid internship', 'paid opportunity', 'prize money', 'cash prize',
    'bolsa', 'gratuito', 'gratuita', 'financiado', 'totalmente financiado', 'isenção',
  ],
  internacional: [
    'international', 'worldwide', 'global', 'all countries', 'any country', 'open to all',
    'around the world', 'all nationalities', 'open to international', 'students from any',
  ],
  // nível superior/profissional inequívoco: derruba mesmo que bata nível+financeiro
  excluir: [
    'postdoc', 'postdoctoral', 'phd', 'ph.d', 'doctoral', 'doctorate', "master's", 'masters',
    "master's degree", 'master of', 'msc', 'm.sc', 'international master', 'joint master',
    'erasmus mundus', 'mba', 'postgraduate', 'post-graduate', 'graduate student',
    'graduate students', 'graduate programme', 'graduate program', 'faculty', 'professor',
    'tenure', 'early career', 'mid-career', 'young professional', 'young professionals',
    'working professional', 'phd candidate', 'master student', 'master students', 'million',
    // (termos de graduação saíram daqui em 2026-11-28 — graduação agora é público-alvo;
    // continua excluído só o que é pós-graduação ou profissional)
  ],
  // sinais de abertura que impedem o corte por nacionalidade
  aceitarNacionalidade: [
    'brazil', 'brasil', 'brazilian', 'brasileiro', 'brasileira', 'latin america',
    'latin american', 'américa latina', 'america latina', 'latam', 'latino', 'latina',
    'worldwide', 'global', 'international', 'internacional', 'all nationalities',
    'any nationality', 'all countries', 'any country', 'open to all', 'around the world',
    'students from any', 'all backgrounds', 'regardless of nationality',
  ],
};
