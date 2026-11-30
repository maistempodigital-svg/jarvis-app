-- Contador de limites que o usuário NÃO consegue mexer (só o servidor, com a chave de serviço).
create table if not exists public.limites (
  dono uuid not null references auth.users(id) on delete cascade,
  nome text not null,
  dia date not null,
  usados int not null default 0,
  primary key (dono, nome, dia)
);
alter table public.limites enable row level security;  -- sem políticas: app e anon não leem nem gravam
revoke all on public.limites from anon, authenticated;

-- soma 1 de forma atômica e devolve o total; se passar do máximo, não soma e devolve -1
create or replace function public.usar_limite(p_dono uuid, p_nome text, p_max int)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into public.limites (dono, nome, dia, usados) values (p_dono, p_nome, (now() at time zone 'America/Sao_Paulo')::date, 1)
  on conflict (dono, nome, dia) do update set usados = public.limites.usados + 1
  where public.limites.usados < p_max
  returning usados into v;
  return coalesce(v, -1);
end $$;
revoke all on function public.usar_limite(uuid, text, int) from public, anon, authenticated;
