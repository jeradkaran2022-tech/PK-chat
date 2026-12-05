-- Unified PK Chat Primary Supabase Schema ("pkchat calls" — Zero Firebase)
-- Tables: public.profiles, public.user_profiles, public.messages, public.statuses, public.calls, public.rooms
-- Storage Buckets: chat-media, statuses, voice-messages
-- 100% idempotent: safe to run repeatedly on fresh or pre-existing Supabase projects.

-- ============================================================================
-- 1. public.profiles
-- ============================================================================
create table if not exists public.profiles (
  id text primary key,
  display_name text not null default 'PK Chat User',
  full_name text,
  phone_number text,
  avatar_url text,
  about text,
  bio text,
  status_message text,
  country text default 'Sri Lanka',
  dial_code text default '+94',
  preferred_language text default 'en',
  preferred_language_name text default 'English',
  discoverable boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.profiles add column if not exists display_name text not null default 'PK Chat User';
alter table if exists public.profiles add column if not exists full_name text;
alter table if exists public.profiles add column if not exists phone_number text;
alter table if exists public.profiles add column if not exists avatar_url text;
alter table if exists public.profiles add column if not exists about text;
alter table if exists public.profiles add column if not exists bio text;
alter table if exists public.profiles add column if not exists status_message text;
alter table if exists public.profiles add column if not exists country text default 'Sri Lanka';
alter table if exists public.profiles add column if not exists dial_code text default '+94';
alter table if exists public.profiles add column if not exists preferred_language text default 'en';
alter table if exists public.profiles add column if not exists preferred_language_name text default 'English';
alter table if exists public.profiles add column if not exists discoverable boolean not null default true;
alter table if exists public.profiles add column if not exists created_at timestamptz not null default now();
alter table if exists public.profiles add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_profiles_phone_number on public.profiles (phone_number);
create index if not exists idx_profiles_updated_at on public.profiles (updated_at desc);

-- ============================================================================
-- 2. public.user_profiles (reconciled phone discovery directory)
-- ============================================================================
create table if not exists public.user_profiles (
  uid text primary key,
  phone_number text,
  full_name text not null default 'PK Chat User',
  country text default 'Sri Lanka',
  dial_code text default '+94',
  preferred_language text default 'en',
  preferred_language_name text default 'English',
  discoverable boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.user_profiles add column if not exists phone_number text;
alter table if exists public.user_profiles add column if not exists full_name text not null default 'PK Chat User';
alter table if exists public.user_profiles add column if not exists country text default 'Sri Lanka';
alter table if exists public.user_profiles add column if not exists dial_code text default '+94';
alter table if exists public.user_profiles add column if not exists preferred_language text default 'en';
alter table if exists public.user_profiles add column if not exists preferred_language_name text default 'English';
alter table if exists public.user_profiles add column if not exists discoverable boolean not null default true;
alter table if exists public.user_profiles add column if not exists created_at timestamptz not null default now();
alter table if exists public.user_profiles add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_user_profiles_phone_discoverable on public.user_profiles (phone_number, discoverable);
create index if not exists idx_user_profiles_updated_at on public.user_profiles (updated_at desc);

-- ============================================================================
-- 3. public.messages
-- ============================================================================
create table if not exists public.messages (
  message_id text primary key,
  chat_id text not null,
  chat_type text not null default 'direct',
  participant_ids text[] not null default '{}',
  sender_id text not null,
  sender_name text not null default 'PK User',
  sender_language text not null default 'en',
  message_type text not null default 'text',
  original_text text not null default '',
  media_url text,
  media_name text,
  media_mime_type text,
  reply_to_id text,
  reply_to_text text,
  delivered_to text[] not null default '{}',
  read_by text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.messages add column if not exists chat_id text not null default '';
alter table if exists public.messages add column if not exists chat_type text not null default 'direct';
alter table if exists public.messages add column if not exists participant_ids text[] not null default '{}';
alter table if exists public.messages add column if not exists sender_id text not null default '';
alter table if exists public.messages add column if not exists sender_name text not null default 'PK User';
alter table if exists public.messages add column if not exists sender_language text not null default 'en';
alter table if exists public.messages add column if not exists message_type text not null default 'text';
alter table if exists public.messages add column if not exists original_text text not null default '';
alter table if exists public.messages add column if not exists media_url text;
alter table if exists public.messages add column if not exists media_name text;
alter table if exists public.messages add column if not exists media_mime_type text;
alter table if exists public.messages add column if not exists reply_to_id text;
alter table if exists public.messages add column if not exists reply_to_text text;
alter table if exists public.messages add column if not exists delivered_to text[] not null default '{}';
alter table if exists public.messages add column if not exists read_by text[] not null default '{}';
alter table if exists public.messages add column if not exists created_at timestamptz not null default now();
alter table if exists public.messages add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_messages_chat_created on public.messages (chat_id, created_at);
create index if not exists idx_messages_updated_at on public.messages (updated_at desc);

-- ============================================================================
-- 4. public.statuses
-- ============================================================================
create table if not exists public.statuses (
  status_id text primary key,
  user_id text not null,
  author_name text not null default 'PK Chat User',
  author_avatar text,
  media_type text not null default 'text',
  text_content text,
  background_color text default '#0284c7',
  font_style text default 'sans',
  media_url text,
  media_mime_type text,
  storage_path text,
  caption text,
  privacy_mode text not null default 'contacts',
  authorized_viewer_ids text[] not null default '{}',
  excluded_viewer_ids text[] not null default '{}',
  allowed_viewer_ids text[] not null default '{}',
  viewed_by_uids text[] not null default '{}',
  viewers jsonb not null default '[]'::jsonb,
  reactions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

alter table if exists public.statuses add column if not exists user_id text not null default '';
alter table if exists public.statuses add column if not exists author_name text not null default 'PK Chat User';
alter table if exists public.statuses add column if not exists author_avatar text;
alter table if exists public.statuses add column if not exists media_type text not null default 'text';
alter table if exists public.statuses add column if not exists text_content text;
alter table if exists public.statuses add column if not exists background_color text default '#0284c7';
alter table if exists public.statuses add column if not exists font_style text default 'sans';
alter table if exists public.statuses add column if not exists media_url text;
alter table if exists public.statuses add column if not exists media_mime_type text;
alter table if exists public.statuses add column if not exists storage_path text;
alter table if exists public.statuses add column if not exists caption text;
alter table if exists public.statuses add column if not exists privacy_mode text not null default 'contacts';
alter table if exists public.statuses add column if not exists authorized_viewer_ids text[] not null default '{}';
alter table if exists public.statuses add column if not exists excluded_viewer_ids text[] not null default '{}';
alter table if exists public.statuses add column if not exists allowed_viewer_ids text[] not null default '{}';
alter table if exists public.statuses add column if not exists viewed_by_uids text[] not null default '{}';
alter table if exists public.statuses add column if not exists viewers jsonb not null default '[]'::jsonb;
alter table if exists public.statuses add column if not exists reactions jsonb not null default '[]'::jsonb;
alter table if exists public.statuses add column if not exists created_at timestamptz not null default now();
alter table if exists public.statuses add column if not exists updated_at timestamptz not null default now();
alter table if exists public.statuses add column if not exists expires_at timestamptz not null default (now() + interval '24 hours');

create index if not exists idx_statuses_expires_at on public.statuses (expires_at);
create index if not exists idx_statuses_updated_at on public.statuses (updated_at desc);

-- ============================================================================
-- 5. public.calls
-- ============================================================================
create table if not exists public.calls (
  call_id text primary key,
  caller_id text not null,
  caller_name text not null default 'PK Chat User',
  caller_phone text,
  callee_id text,
  target_name text,
  target_phone text,
  participant_ids text[] not null default '{}',
  call_type text not null default 'audio',
  status text not null default 'ringing',
  source_language text default 'en',
  target_language text default 'en',
  duration_seconds integer not null default 0,
  offer_sdp text,
  answer_sdp text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.calls add column if not exists caller_id text not null default '';
alter table if exists public.calls add column if not exists caller_name text not null default 'PK Chat User';
alter table if exists public.calls add column if not exists caller_phone text;
alter table if exists public.calls add column if not exists callee_id text;
alter table if exists public.calls add column if not exists target_name text;
alter table if exists public.calls add column if not exists target_phone text;
alter table if exists public.calls add column if not exists participant_ids text[] not null default '{}';
alter table if exists public.calls add column if not exists call_type text not null default 'audio';
alter table if exists public.calls add column if not exists status text not null default 'ringing';
alter table if exists public.calls add column if not exists source_language text default 'en';
alter table if exists public.calls add column if not exists target_language text default 'en';
alter table if exists public.calls add column if not exists duration_seconds integer not null default 0;
alter table if exists public.calls add column if not exists offer_sdp text;
alter table if exists public.calls add column if not exists answer_sdp text;
alter table if exists public.calls add column if not exists created_at timestamptz not null default now();
alter table if exists public.calls add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_calls_updated_at on public.calls (updated_at desc);

-- ============================================================================
-- 6. public.rooms (legacy fallback room table)
-- ============================================================================
create table if not exists public.rooms (
  room_code text primary key,
  title text not null default 'PK Live Class',
  name text,
  host_id text not null,
  host_name text not null default 'PK Class Host',
  status text not null default 'active',
  participant_count integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.rooms add column if not exists title text not null default 'PK Live Class';
alter table if exists public.rooms add column if not exists name text;
alter table if exists public.rooms add column if not exists host_id text not null default '';
alter table if exists public.rooms add column if not exists host_name text not null default 'PK Class Host';
alter table if exists public.rooms add column if not exists status text not null default 'active';
alter table if exists public.rooms add column if not exists participant_count integer not null default 1;
alter table if exists public.rooms add column if not exists created_at timestamptz not null default now();
alter table if exists public.rooms add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_rooms_status_updated on public.rooms (status, updated_at desc);

-- ============================================================================
-- 7. Automatic updated_at Trigger Function & Per-Table Triggers
--    (Created strictly AFTER every table is guaranteed to have updated_at)
-- ============================================================================
create or replace function public.update_updated_at_column()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.update_updated_at_column();

drop trigger if exists trg_user_profiles_updated_at on public.user_profiles;
create trigger trg_user_profiles_updated_at
  before update on public.user_profiles
  for each row execute function public.update_updated_at_column();

drop trigger if exists trg_messages_updated_at on public.messages;
create trigger trg_messages_updated_at
  before update on public.messages
  for each row execute function public.update_updated_at_column();

drop trigger if exists trg_statuses_updated_at on public.statuses;
create trigger trg_statuses_updated_at
  before update on public.statuses
  for each row execute function public.update_updated_at_column();

drop trigger if exists trg_calls_updated_at on public.calls;
create trigger trg_calls_updated_at
  before update on public.calls
  for each row execute function public.update_updated_at_column();

drop trigger if exists trg_rooms_updated_at on public.rooms;
create trigger trg_rooms_updated_at
  before update on public.rooms
  for each row execute function public.update_updated_at_column();

-- ============================================================================
-- 8. Strict Row Level Security (RLS) Policies — Primary Tables
--    (Uses ::text casts so policies succeed on both text and uuid id columns)
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.user_profiles enable row level security;
alter table public.messages enable row level security;
alter table public.statuses enable row level security;
alter table public.calls enable row level security;
alter table public.rooms enable row level security;

-- profiles: authenticated users can read own profile or discoverable profiles; write own row only
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (auth.uid()::text = id::text or discoverable = true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid()::text = id::text);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid()::text = id::text)
  with check (auth.uid()::text = id::text);

-- user_profiles: owner can read/write own row; authenticated users can lookup discoverable rows
drop policy if exists "user_profiles_select_discoverable" on public.user_profiles;
create policy "user_profiles_select_discoverable"
  on public.user_profiles for select
  to authenticated
  using (auth.uid()::text = uid::text or discoverable = true);

drop policy if exists "user_profiles_insert_own" on public.user_profiles;
create policy "user_profiles_insert_own"
  on public.user_profiles for insert
  to authenticated
  with check (auth.uid()::text = uid::text);

drop policy if exists "user_profiles_update_own" on public.user_profiles;
create policy "user_profiles_update_own"
  on public.user_profiles for update
  to authenticated
  using (auth.uid()::text = uid::text)
  with check (auth.uid()::text = uid::text);

-- messages: only chat participants (or sender) can read, send, or update receipts
drop policy if exists "messages_select_participants" on public.messages;
create policy "messages_select_participants"
  on public.messages for select
  to authenticated
  using (auth.uid()::text = sender_id::text or auth.uid()::text = any(participant_ids));

drop policy if exists "messages_insert_sender" on public.messages;
create policy "messages_insert_sender"
  on public.messages for insert
  to authenticated
  with check (
    auth.uid()::text = sender_id::text
    and (cardinality(participant_ids) = 0 or auth.uid()::text = any(participant_ids))
  );

drop policy if exists "messages_update_participants" on public.messages;
create policy "messages_update_participants"
  on public.messages for update
  to authenticated
  using (auth.uid()::text = sender_id::text or auth.uid()::text = any(participant_ids))
  with check (auth.uid()::text = sender_id::text or auth.uid()::text = any(participant_ids));

drop policy if exists "messages_delete_sender" on public.messages;
create policy "messages_delete_sender"
  on public.messages for delete
  to authenticated
  using (auth.uid()::text = sender_id::text);

-- statuses: owner can manage own statuses; authorized non-excluded authenticated viewers can read active statuses
drop policy if exists "statuses_select_authorized" on public.statuses;
create policy "statuses_select_authorized"
  on public.statuses for select
  to authenticated
  using (
    auth.uid()::text = user_id::text
    or (
      expires_at > now()
      and not (auth.uid()::text = any(excluded_viewer_ids))
      and (
        cardinality(authorized_viewer_ids) = 0
        or auth.uid()::text = any(authorized_viewer_ids)
        or auth.uid()::text = any(allowed_viewer_ids)
      )
    )
  );

drop policy if exists "statuses_insert_own" on public.statuses;
create policy "statuses_insert_own"
  on public.statuses for insert
  to authenticated
  with check (auth.uid()::text = user_id::text);

drop policy if exists "statuses_update_authorized" on public.statuses;
create policy "statuses_update_authorized"
  on public.statuses for update
  to authenticated
  using (
    auth.uid()::text = user_id::text
    or (
      expires_at > now()
      and not (auth.uid()::text = any(excluded_viewer_ids))
    )
  );

drop policy if exists "statuses_delete_own" on public.statuses;
create policy "statuses_delete_own"
  on public.statuses for delete
  to authenticated
  using (auth.uid()::text = user_id::text);

-- calls: only caller, callee, or call participants can read/update call signaling rows
drop policy if exists "calls_select_participants" on public.calls;
create policy "calls_select_participants"
  on public.calls for select
  to authenticated
  using (
    auth.uid()::text = caller_id::text
    or auth.uid()::text = callee_id::text
    or auth.uid()::text = any(participant_ids)
  );

drop policy if exists "calls_insert_caller" on public.calls;
create policy "calls_insert_caller"
  on public.calls for insert
  to authenticated
  with check (auth.uid()::text = caller_id::text);

drop policy if exists "calls_update_participants" on public.calls;
create policy "calls_update_participants"
  on public.calls for update
  to authenticated
  using (
    auth.uid()::text = caller_id::text
    or auth.uid()::text = callee_id::text
    or auth.uid()::text = any(participant_ids)
  )
  with check (
    auth.uid()::text = caller_id::text
    or auth.uid()::text = callee_id::text
    or auth.uid()::text = any(participant_ids)
  );

-- rooms (legacy fallback table): authenticated users can view active rooms; only host can update/delete
drop policy if exists "rooms_select_authenticated" on public.rooms;
create policy "rooms_select_authenticated"
  on public.rooms for select
  to authenticated
  using (status = 'active' or auth.uid()::text = host_id::text);

drop policy if exists "rooms_insert_host" on public.rooms;
create policy "rooms_insert_host"
  on public.rooms for insert
  to authenticated
  with check (auth.uid()::text = host_id::text);

drop policy if exists "rooms_update_host" on public.rooms;
create policy "rooms_update_host"
  on public.rooms for update
  to authenticated
  using (auth.uid()::text = host_id::text)
  with check (auth.uid()::text = host_id::text);

drop policy if exists "rooms_delete_host" on public.rooms;
create policy "rooms_delete_host"
  on public.rooms for delete
  to authenticated
  using (auth.uid()::text = host_id::text);

-- ============================================================================
-- 9. Storage Buckets (chat-media, statuses, voice-messages) & Storage RLS
-- ============================================================================
insert into storage.buckets (id, name, public)
values
  ('chat-media', 'chat-media', true),
  ('statuses', 'statuses', true),
  ('voice-messages', 'voice-messages', true)
on conflict (id) do nothing;

drop policy if exists "pkchat_storage_select_authorized" on storage.objects;
create policy "pkchat_storage_select_authorized"
  on storage.objects for select
  to authenticated
  using (bucket_id in ('chat-media', 'statuses', 'voice-messages'));

drop policy if exists "pkchat_storage_insert_own" on storage.objects;
create policy "pkchat_storage_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id in ('chat-media', 'statuses', 'voice-messages')
    and (
      owner = auth.uid()
      or name like ('%/' || auth.uid()::text || '/%')
      or name like ('status_' || auth.uid()::text || '/%')
    )
  );

drop policy if exists "pkchat_storage_delete_own" on storage.objects;
create policy "pkchat_storage_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id in ('chat-media', 'statuses', 'voice-messages')
    and (
      owner = auth.uid()
      or name like ('%/' || auth.uid()::text || '/%')
      or name like ('status_' || auth.uid()::text || '/%')
    )
  );

-- ============================================================================
-- 10. Idempotent Supabase Realtime Publication Membership
-- ============================================================================
do $$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array['messages', 'statuses', 'calls', 'rooms'] loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end
$$;
