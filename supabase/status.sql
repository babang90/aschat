create table if not exists public.statuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text,
  media_path text,
  media_type text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  constraint statuses_content_length check (content is null or char_length(content) <= 700),
  constraint statuses_content_or_media check (
    nullif(trim(content), '') is not null or media_path is not null
  ),
  constraint statuses_media_pair check (
    (media_path is null and media_type is null)
    or (media_path is not null and media_type in (
      'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'
    ))
  )
);

create index if not exists statuses_active_user_created_idx
  on public.statuses (expires_at, user_id, created_at);

alter table public.statuses enable row level security;

drop policy if exists "Users can view their own or chat peers' active statuses" on public.statuses;
create policy "Users can view their own or chat peers' active statuses"
  on public.statuses for select to authenticated
  using (
    expires_at > now()
    and (user_id = (select auth.uid()) or public.can_view_profile(user_id))
  );

drop policy if exists "Users can create their own statuses" on public.statuses;
create policy "Users can create their own statuses"
  on public.statuses for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and expires_at > now()
    and expires_at <= now() + interval '24 hours 1 minute'
  );

drop policy if exists "Users can delete their own statuses" on public.statuses;
create policy "Users can delete their own statuses"
  on public.statuses for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, delete on public.statuses to authenticated;
revoke all on public.statuses from public, anon;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'aschat-status',
  'aschat-status',
  false,
  20971520,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Chat peers can view active status media" on storage.objects;
create policy "Chat peers can view active status media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'aschat-status'
    and exists (
      select 1 from public.statuses s
      where s.media_path = storage.objects.name
        and s.expires_at > now()
        and (s.user_id = (select auth.uid()) or public.can_view_profile(s.user_id))
    )
  );

drop policy if exists "Users can upload their own status media" on storage.objects;
create policy "Users can upload their own status media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'aschat-status'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users can delete their own status media" on storage.objects;
create policy "Users can delete their own status media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'aschat-status'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'statuses'
  ) then
    alter publication supabase_realtime add table public.statuses;
  end if;
end $$;
