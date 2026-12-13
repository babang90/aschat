create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique,
  phone text unique,
  display_name text not null default 'Teman',
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists email text;
alter table public.profiles alter column phone drop not null;
update public.profiles p
set email = u.email
from auth.users u
where u.id = p.id and p.email is null and u.email is not null;
create unique index if not exists profiles_email_lower_idx
  on public.profiles (lower(email)) where email is not null;

do $$
begin
  alter table public.profiles
    add constraint profiles_contact_required check (email is not null or phone is not null);
exception
  when duplicate_object then null;
end $$;

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'direct' check (kind = 'direct'),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null default '',
  audio_path text,
  created_at timestamptz not null default now(),
  constraint messages_content_required check (length(body) > 0 or audio_path is not null)
);

create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at desc);
create index if not exists conversation_members_user_idx
  on public.conversation_members (user_id, conversation_id);

create table if not exists public.call_signals (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  event text not null check (event in ('offer', 'answer', 'candidate', 'hangup')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists call_signals_recipient_idx
  on public.call_signals (recipient_id, conversation_id, created_at);

create table if not exists public.direct_chat_lookup_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  attempt_count integer not null default 0
);
alter table public.direct_chat_lookup_limits enable row level security;
revoke all on public.direct_chat_lookup_limits from anon, authenticated;

create or replace function public.is_conversation_member(target_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.conversation_members
    where conversation_id = target_conversation
      and user_id = (select auth.uid())
  );
$$;

create or replace function public.can_view_profile(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.conversation_members mine
    join public.conversation_members peer using (conversation_id)
    where mine.user_id = (select auth.uid())
      and peer.user_id = target_user
  );
$$;

create or replace function public.handle_new_aschat_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, phone, display_name)
  values (
    new.id,
    new.email,
    new.phone,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), 'Teman')
  )
  on conflict (id) do update
    set email = excluded.email,
        phone = excluded.phone,
        display_name = case
          when public.profiles.display_name = 'Teman' then excluded.display_name
          else public.profiles.display_name
        end;
  return new;
end;
$$;

drop trigger if exists on_aschat_user_created on auth.users;
create trigger on_aschat_user_created
  after insert or update of email, phone on auth.users
  for each row execute procedure public.handle_new_aschat_user();

create or replace function public.get_my_conversations()
returns table (
  conversation_id uuid,
  peer_id uuid,
  peer_name text,
  last_message text,
  last_message_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id,
         peer.user_id,
         p.display_name,
         coalesce(last_msg.body, case when last_msg.audio_path is not null then '🎙 Voice note' end, ''),
         last_msg.created_at
  from public.conversations c
  join public.conversation_members mine
    on mine.conversation_id = c.id and mine.user_id = (select auth.uid())
  join public.conversation_members peer
    on peer.conversation_id = c.id and peer.user_id <> (select auth.uid())
  join public.profiles p on p.id = peer.user_id
  left join lateral (
    select m.body, m.audio_path, m.created_at
    from public.messages m
    where m.conversation_id = c.id
    order by m.created_at desc
    limit 1
  ) last_msg on true
  where c.kind = 'direct'
  order by coalesce(last_msg.created_at, c.created_at) desc;
$$;

drop function if exists public.start_direct_conversation(text);
create function public.start_direct_conversation(other_email text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  other_user_id uuid;
  result_id uuid;
  lookup_attempts integer;
begin
  if current_user_id is null then
    raise exception 'Sign in is required';
  end if;
  if other_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
    raise exception 'Enter a valid email address';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(current_user_id::text, 0));
  insert into public.direct_chat_lookup_limits (user_id, window_started_at, attempt_count)
  values (current_user_id, now(), 1)
  on conflict (user_id) do update
    set attempt_count = case
      when public.direct_chat_lookup_limits.window_started_at < now() - interval '5 minutes' then 1
      else public.direct_chat_lookup_limits.attempt_count + 1
    end,
    window_started_at = case
      when public.direct_chat_lookup_limits.window_started_at < now() - interval '5 minutes' then now()
      else public.direct_chat_lookup_limits.window_started_at
    end
  returning attempt_count into lookup_attempts;

  if lookup_attempts > 10 then
    raise exception 'Too many contact lookups. Please try again later';
  end if;

  select id into other_user_id
  from public.profiles
  where lower(email) = lower(other_email);

  if other_user_id is null then
    raise exception 'No Aschat account was found for this email';
  end if;
  if other_user_id = current_user_id then
    raise exception 'You cannot start a chat with your own email';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(least(current_user_id::text, other_user_id::text) || ':' ||
                     greatest(current_user_id::text, other_user_id::text), 0)
  );

  select c.id into result_id
  from public.conversations c
  where c.kind = 'direct'
    and (select count(*) from public.conversation_members cm
         where cm.conversation_id = c.id) = 2
    and exists (select 1 from public.conversation_members cm
                where cm.conversation_id = c.id and cm.user_id = current_user_id)
    and exists (select 1 from public.conversation_members cm
                where cm.conversation_id = c.id and cm.user_id = other_user_id)
  limit 1;

  if result_id is null then
    insert into public.conversations (created_by)
    values (current_user_id)
    returning id into result_id;

    insert into public.conversation_members (conversation_id, user_id)
    values (result_id, current_user_id), (result_id, other_user_id);
  end if;

  return result_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.call_signals enable row level security;

drop policy if exists "Users can view their own or chat peers' profiles" on public.profiles;
create policy "Users can view their own or chat peers' profiles"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.can_view_profile(id));

drop policy if exists "Members can view conversations" on public.conversations;
create policy "Members can view conversations"
  on public.conversations for select to authenticated
  using (public.is_conversation_member(id));

drop policy if exists "Members can view conversation participants" on public.conversation_members;
create policy "Members can view conversation participants"
  on public.conversation_members for select to authenticated
  using (public.is_conversation_member(conversation_id));

drop policy if exists "Members can view messages" on public.messages;
create policy "Members can view messages"
  on public.messages for select to authenticated
  using (public.is_conversation_member(conversation_id));

drop policy if exists "Members can send their own messages" on public.messages;
create policy "Members can send their own messages"
  on public.messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and public.is_conversation_member(conversation_id)
  );

drop policy if exists "Call participants can receive their signals" on public.call_signals;
create policy "Call participants can receive their signals"
  on public.call_signals for select to authenticated
  using (recipient_id = (select auth.uid()));

drop policy if exists "Members can send call signals" on public.call_signals;
create policy "Members can send call signals"
  on public.call_signals for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and recipient_id <> sender_id
    and public.is_conversation_member(conversation_id)
    and exists (
      select 1 from public.conversation_members peer
      where peer.conversation_id = call_signals.conversation_id
        and peer.user_id = call_signals.recipient_id
    )
  );

grant select on public.profiles, public.conversations,
  public.conversation_members, public.messages, public.call_signals to authenticated;
grant insert on public.messages, public.call_signals to authenticated;
grant usage, select on sequence public.call_signals_id_seq to authenticated;
grant execute on function public.get_my_conversations() to authenticated;
grant execute on function public.start_direct_conversation(text) to authenticated;
grant execute on function public.is_conversation_member(uuid) to authenticated;
grant execute on function public.can_view_profile(uuid) to authenticated;
revoke all on function public.get_my_conversations() from public, anon;
revoke all on function public.start_direct_conversation(text) from public, anon;
revoke all on function public.is_conversation_member(uuid) from public, anon;
revoke all on function public.can_view_profile(uuid) from public, anon;

insert into storage.buckets (id, name, public)
values ('aschat-voice', 'aschat-voice', false)
on conflict (id) do nothing;

drop policy if exists "Chat members can read voice notes" on storage.objects;
create policy "Chat members can read voice notes"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'aschat-voice'
    and public.is_conversation_member((storage.foldername(name))[1]::uuid)
  );

drop policy if exists "Chat members can upload voice notes" on storage.objects;
create policy "Chat members can upload voice notes"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'aschat-voice'
    and public.is_conversation_member((storage.foldername(name))[1]::uuid)
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'call_signals'
  ) then
    alter publication supabase_realtime add table public.call_signals;
  end if;
end $$;
