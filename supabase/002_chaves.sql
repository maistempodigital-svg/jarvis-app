-- Cofre de chaves na nuvem: cada pessoa só vê e mexe nas próprias chaves.
create table if not exists public.chaves (
  dono uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null,
  valor text not null,
  atualizado timestamptz not null default now(),
  primary key (dono, nome)
);
alter table public.chaves enable row level security;
drop policy if exists "chaves do dono" on public.chaves;
create policy "chaves do dono" on public.chaves for all to authenticated
  using (dono = auth.uid()) with check (dono = auth.uid());
revoke all on public.chaves from anon;
grant select, insert, update, delete on public.chaves to authenticated;
