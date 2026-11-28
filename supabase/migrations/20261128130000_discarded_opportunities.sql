-- Oportunidades descartadas (fora do público) saem do catálogo, mas o título
-- e o link ficam guardados aqui. Assim a coleta diária reconhece o programa e
-- não o traz de volta (api/lib/catalogMatch.js compara com o catálogo E com
-- esta tabela). Pedido de 2026-11-28: "desqualificadas devem ser apagadas".
create table if not exists public.discarded_opportunities (
  id bigint generated always as identity primary key,
  opportunity_id bigint,            -- id antigo, só para referência (a linha foi apagada)
  title text not null,
  link text,
  reason text,
  source text not null default 'painel'
    check (source in ('painel', 'claude', 'limpeza')),
  discarded_at timestamptz not null default now()
);

create index if not exists discarded_opportunities_discarded_at_idx
  on public.discarded_opportunities (discarded_at desc);

alter table public.discarded_opportunities enable row level security;

drop policy if exists "team reads discarded opportunities" on public.discarded_opportunities;
create policy "team reads discarded opportunities"
  on public.discarded_opportunities for select to authenticated
  using ((select public.my_role()) is not null);
drop policy if exists "editors add discarded opportunities" on public.discarded_opportunities;
create policy "editors add discarded opportunities"
  on public.discarded_opportunities for insert to authenticated
  with check ((select public.my_role()) = any (array['Admin', 'Editor']));

revoke all on public.discarded_opportunities from anon;
revoke all on public.discarded_opportunities from authenticated;
grant select, insert on public.discarded_opportunities to authenticated;
grant usage, select on sequence public.discarded_opportunities_id_seq to authenticated;
