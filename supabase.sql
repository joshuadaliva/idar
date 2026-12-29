-- IDAR database setup.
-- Supabase > SQL Editor > New query > paste everything > Run. Safe to run again.

create table if not exists public.ids (
  slug text primary key check (slug ~ '^[a-z0-9]{10,20}$'),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 80),
  config jsonb not null check (octet_length(config::text) < 20000),
  created_at timestamptz not null default now()
);

-- Only the owner can list, add or delete their IDs.
alter table public.ids enable row level security;
revoke all on public.ids from anon, authenticated;
grant select, insert, delete on public.ids to authenticated;

drop policy if exists "owner reads own ids" on public.ids;
create policy "owner reads own ids" on public.ids
  for select to authenticated using (owner = (select auth.uid()));
drop policy if exists "owner adds own ids" on public.ids;
create policy "owner adds own ids" on public.ids
  for insert to authenticated with check (owner = (select auth.uid()));
drop policy if exists "owner deletes own ids" on public.ids;
create policy "owner deletes own ids" on public.ids
  for delete to authenticated using (owner = (select auth.uid()));

-- A guest can open one ID if they have its link, but can never list them all.
create or replace function public.get_id(p_slug text) returns jsonb
  language sql stable security definer set search_path = ''
  as $$ select config from public.ids where slug = p_slug $$;
revoke execute on function public.get_id(text) from public;
grant execute on function public.get_id(text) to anon, authenticated;

-- Pictures, voices and tracking files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ids', 'ids', true, 5242880, array['image/jpeg', 'image/png', 'audio/wav', 'application/octet-stream'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "owner reads own id files" on storage.objects;
create policy "owner reads own id files" on storage.objects
  for select to authenticated using (bucket_id = 'ids' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "owner adds own id files" on storage.objects;
create policy "owner adds own id files" on storage.objects
  for insert to authenticated with check (bucket_id = 'ids' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "owner deletes own id files" on storage.objects;
create policy "owner deletes own id files" on storage.objects
  for delete to authenticated using (bucket_id = 'ids' and (storage.foldername(name))[1] = (select auth.uid())::text);
