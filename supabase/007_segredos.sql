-- segredos gerados no próprio servidor (ninguém de fora lê: RLS ligado e sem regras)
create extension if not exists pgcrypto;
create table if not exists public.segredos_servidor (nome text primary key, valor text not null, criado timestamptz default now());
alter table public.segredos_servidor enable row level security;
insert into public.segredos_servidor (nome, valor) values
  ('ads', encode(gen_random_bytes(32), 'hex')),
  ('mcp', encode(gen_random_bytes(32), 'hex'))
on conflict (nome) do nothing;
