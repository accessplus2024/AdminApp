-- Verificação anual barata de prazos (api/lib/deadlineCheck.js).
--   deadline_checked_at: quando a oportunidade foi verificada pela última vez
--     (a verificação pula quem foi visto nos últimos 30 dias).
--   page_fingerprint: impressão digital do texto da página oficial; se não
--     mudou desde a última verificação, não há nada novo para procurar.
alter table public.opportunities
  add column if not exists deadline_checked_at timestamptz,
  add column if not exists page_fingerprint text;

-- Novos tipos de execução no histórico do Sentinel: 'deadline_check'
-- (verificação anual de prazos) e 'claude_review' (revisão diária do Claude). A lista inclui todos os tipos
-- usados hoje pelo código ('web_scraper' tinha sumido da última versão desta
-- restrição, mas continua listado por segurança).
alter table public.sentinel_research_runs
  drop constraint if exists sentinel_research_runs_run_type_check;
alter table public.sentinel_research_runs
  add constraint sentinel_research_runs_run_type_check
  check (run_type in ('discovery', 'manual', 'catalog_review', 'enrichment', 'web_research', 'web_scraper', 'deadline_check', 'claude_review'));
