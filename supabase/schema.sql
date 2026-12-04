-- PK Chat (com.pkset.app) Supabase Schema for Instant Text Messages & Voice Recorder Storage
-- Run this once in the Supabase SQL Editor for project: https://qhyicdzlwtfhpacglxfs.supabase.co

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
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_chat_created
  on public.messages (chat_id, created_at asc);

-- Enable Supabase Realtime postgres_changes for instant 1-to-1 text & voice message sync
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- Row-Level Security policies for client messaging
alter table public.messages enable row level security;

drop policy if exists "pkchat_messages_select" on public.messages;
create policy "pkchat_messages_select"
  on public.messages
  for select
  using (true);

drop policy if exists "pkchat_messages_insert" on public.messages;
create policy "pkchat_messages_insert"
  on public.messages
  for insert
  with check (
    char_length(message_id) between 1 and 128
    and char_length(chat_id) between 1 and 128
    and char_length(sender_id) between 1 and 128
    and char_length(original_text) <= 10000
  );

-- Public Storage bucket `voice-messages` for clear audio recordings
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'voice-messages',
  'voice-messages',
  true,
  5242880,
  array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/aac']
)
on conflict (id) do update
set public = true,
    file_size_limit = 5242880,
    allowed_mime_types = array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/aac'];

drop policy if exists "pkchat_voice_public_read" on storage.objects;
create policy "pkchat_voice_public_read"
  on storage.objects
  for select
  using (bucket_id = 'voice-messages');

drop policy if exists "pkchat_voice_public_upload" on storage.objects;
create policy "pkchat_voice_public_upload"
  on storage.objects
  for insert
  with check (bucket_id = 'voice-messages');
