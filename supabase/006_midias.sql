-- pasta de arquivos do Jarvis (vídeos e fotos dos clientes): leitura pública (Instagram/Facebook puxam daqui),
-- gravação só pelo servidor (conector e funções) ou pelo app logado na pasta "entrada".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('midias', 'midias', true, 524288000, array['video/mp4','video/quicktime','image/jpeg','image/png','image/webp','audio/mpeg','audio/wav'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "jarvis envia entrada" on storage.objects;
create policy "jarvis envia entrada" on storage.objects for insert to authenticated
  with check (bucket_id = 'midias' and (storage.foldername(name))[2] = 'entrada');
drop policy if exists "jarvis lista midias" on storage.objects;
create policy "jarvis lista midias" on storage.objects for select to authenticated using (bucket_id = 'midias');
