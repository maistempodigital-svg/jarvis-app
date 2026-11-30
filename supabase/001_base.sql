-- JARVIS AGK — base de dados (etapa 2)
-- 1) docs: os mesmos "documentos" que o app já usa (caminho tipo "clientes/quiro", "memoria/jarvis"),
--    agora sincronizados entre celular, computador e link, e só o dono enxerga.
-- 2) fila: pedidos para os robôs na nuvem (vídeo, arte, postagem…).
-- 3) registro: erros e ações dos agentes, para auditoria.

create table if not exists public.docs (
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  caminho text not null,
  colecao text generated always as (regexp_replace(caminho, '/[^/]+$', '')) stored,
  dados jsonb not null default '{}'::jsonb,
  atualizado timestamptz not null default now(),
  primary key (dono, caminho)
);
create index if not exists docs_colecao on public.docs (dono, colecao);

create table if not exists public.fila (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tipo text not null,                 -- "video", "arte", "postagem", "relatorio"…
  cliente text,
  pedido jsonb not null default '{}'::jsonb,
  status text not null default 'na_fila' check (status in ('na_fila','trabalhando','pronto','erro','cancelado')),
  resultado jsonb,
  criado timestamptz not null default now(),
  atualizado timestamptz not null default now()
);
create index if not exists fila_status on public.fila (dono, status, criado);

create table if not exists public.registro (
  id bigint generated always as identity primary key,
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  quando timestamptz not null default now(),
  onde text,
  msg text,
  detalhe text
);

-- segurança: cada um só vê e mexe no que é seu
alter table public.docs enable row level security;
alter table public.fila enable row level security;
alter table public.registro enable row level security;

drop policy if exists "docs do dono" on public.docs;
create policy "docs do dono" on public.docs for all to authenticated using (dono = auth.uid()) with check (dono = auth.uid());
drop policy if exists "fila do dono" on public.fila;
create policy "fila do dono" on public.fila for all to authenticated using (dono = auth.uid()) with check (dono = auth.uid());
drop policy if exists "registro do dono" on public.registro;
create policy "registro do dono" on public.registro for all to authenticated using (dono = auth.uid()) with check (dono = auth.uid());

-- ninguém sem login acessa nada
revoke all on public.docs, public.fila, public.registro from anon;

-- atualizado automático
create or replace function public.tocar_atualizado() returns trigger language plpgsql as $$
begin new.atualizado := now(); return new; end $$;
drop trigger if exists docs_atualizado on public.docs;
create trigger docs_atualizado before update on public.docs for each row execute function public.tocar_atualizado();
drop trigger if exists fila_atualizado on public.fila;
create trigger fila_atualizado before update on public.fila for each row execute function public.tocar_atualizado();

-- avisos na hora (tempo real) para o app
do $$ begin
  begin alter publication supabase_realtime add table public.docs; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.fila; exception when duplicate_object then null; end;
end $$;
