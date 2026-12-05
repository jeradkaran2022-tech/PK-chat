-- Dedicated PK Live Class Supabase Schema (Separate Live Class Server)
-- Tables: public.live_classes, public.live_class_participants, public.live_class_messages
-- 100% idempotent: safe to run repeatedly on fresh or pre-existing Supabase projects.

-- ============================================================================
-- 1. public.live_classes
-- ============================================================================
create table if not exists public.live_classes (
  room_code text primary key,
  title text not null default 'PK Live Class',
  host_id text not null,
  host_name text not null default 'PK Class Host',
  status text not null default 'active' check (status in ('active', 'ended')),
  participant_count integer not null default 1 check (participant_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.live_classes add column if not exists room_code text;
alter table if exists public.live_classes add column if not exists title text not null default 'PK Live Class';
alter table if exists public.live_classes add column if not exists host_id text not null default '';
alter table if exists public.live_classes add column if not exists host_name text not null default 'PK Class Host';
alter table if exists public.live_classes add column if not exists status text not null default 'active' check (status in ('active', 'ended'));
alter table if exists public.live_classes add column if not exists participant_count integer not null default 1 check (participant_count >= 0);
alter table if exists public.live_classes add column if not exists created_at timestamptz not null default now();
alter table if exists public.live_classes add column if not exists updated_at timestamptz not null default now();

-- Ensure room_code has a unique or primary key constraint on pre-existing live_classes tables
do $$
declare
  col_type text;
begin
  select data_type into col_type
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'live_classes'
    and column_name = 'room_code';

  if col_type in ('text', 'character varying') then
    update public.live_classes
      set room_code = 'pkc-' || substr(md5(ctid::text || clock_timestamp()::text), 1, 12)
    where room_code is null or btrim(room_code) = '';
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
    where nsp.nspname = 'public'
      and rel.relname = 'live_classes'
      and con.contype in ('p', 'u')
      and array_length(con.conkey, 1) = 1
      and att.attname = 'room_code'
  ) then
    alter table public.live_classes
      add constraint live_classes_room_code_unique unique (room_code);
  end if;
end
$$;

create index if not exists idx_live_classes_status_updated
  on public.live_classes (status, updated_at desc);

-- ============================================================================
-- 2. public.live_class_participants
-- ============================================================================
create table if not exists public.live_class_participants (
  id text primary key,
  room_code text not null references public.live_classes (room_code) on delete cascade,
  user_id text not null,
  display_name text not null default 'Student',
  role text not null default 'participant' check (role in ('host', 'participant')),
  hand_raised boolean not null default false,
  is_muted boolean not null default false,
  camera_on boolean not null default false,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.live_class_participants add column if not exists room_code text not null default '';
alter table if exists public.live_class_participants add column if not exists user_id text not null default '';
alter table if exists public.live_class_participants add column if not exists display_name text not null default 'Student';
alter table if exists public.live_class_participants add column if not exists role text not null default 'participant' check (role in ('host', 'participant'));
alter table if exists public.live_class_participants add column if not exists hand_raised boolean not null default false;
alter table if exists public.live_class_participants add column if not exists is_muted boolean not null default false;
alter table if exists public.live_class_participants add column if not exists camera_on boolean not null default false;
alter table if exists public.live_class_participants add column if not exists joined_at timestamptz not null default now();
alter table if exists public.live_class_participants add column if not exists left_at timestamptz;
alter table if exists public.live_class_participants add column if not exists created_at timestamptz not null default now();
alter table if exists public.live_class_participants add column if not exists updated_at timestamptz not null default now();

create unique index if not exists idx_live_class_participants_room_user
  on public.live_class_participants (room_code, user_id);

create index if not exists idx_live_class_participants_active
  on public.live_class_participants (room_code, left_at);

create index if not exists idx_live_class_participants_updated_at
  on public.live_class_participants (updated_at desc);

-- ============================================================================
-- 3. public.live_class_messages
-- ============================================================================
create table if not exists public.live_class_messages (
  id text primary key,
  room_code text not null references public.live_classes (room_code) on delete cascade,
  sender_id text not null,
  sender_name text not null default 'Student',
  sender_role text not null default 'participant' check (sender_role in ('host', 'participant')),
  message_text text not null,
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.live_class_messages add column if not exists room_code text not null default '';
alter table if exists public.live_class_messages add column if not exists sender_id text not null default '';
alter table if exists public.live_class_messages add column if not exists sender_name text not null default 'Student';
alter table if exists public.live_class_messages add column if not exists sender_role text not null default 'participant' check (sender_role in ('host', 'participant'));
alter table if exists public.live_class_messages add column if not exists message_text text not null default '';
alter table if exists public.live_class_messages add column if not exists sent_at timestamptz not null default now();
alter table if exists public.live_class_messages add column if not exists created_at timestamptz not null default now();
alter table if exists public.live_class_messages add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_live_class_messages_room_sent
  on public.live_class_messages (room_code, sent_at asc);

create index if not exists idx_live_class_messages_updated_at
  on public.live_class_messages (updated_at desc);

-- ============================================================================
-- 4. Automatic updated_at Trigger Function & Per-Table Triggers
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

drop trigger if exists trg_live_classes_updated_at on public.live_classes;
create trigger trg_live_classes_updated_at
  before update on public.live_classes
  for each row execute function public.update_updated_at_column();

drop trigger if exists trg_live_class_participants_updated_at on public.live_class_participants;
create trigger trg_live_class_participants_updated_at
  before update on public.live_class_participants
  for each row execute function public.update_updated_at_column();

drop trigger if exists trg_live_class_messages_updated_at on public.live_class_messages;
create trigger trg_live_class_messages_updated_at
  before update on public.live_class_messages
  for each row execute function public.update_updated_at_column();

-- ============================================================================
-- 5. Strict Row Level Security (RLS) Policies — PK Live Class Server
--    (Uses ::text casts so policies succeed on both text and uuid id columns)
-- ============================================================================
alter table public.live_classes enable row level security;
alter table public.live_class_participants enable row level security;
alter table public.live_class_messages enable row level security;

-- live_classes: authenticated users can view active classes (or classes they host); only host creates/updates/deletes
drop policy if exists "live_classes_select_active" on public.live_classes;
create policy "live_classes_select_active"
  on public.live_classes for select
  to authenticated
  using (status = 'active' or auth.uid()::text = host_id::text);

drop policy if exists "live_classes_insert_host" on public.live_classes;
create policy "live_classes_insert_host"
  on public.live_classes for insert
  to authenticated
  with check (auth.uid()::text = host_id::text);

drop policy if exists "live_classes_update_host" on public.live_classes;
create policy "live_classes_update_host"
  on public.live_classes for update
  to authenticated
  using (auth.uid()::text = host_id::text)
  with check (auth.uid()::text = host_id::text);

drop policy if exists "live_classes_delete_host" on public.live_classes;
create policy "live_classes_delete_host"
  on public.live_classes for delete
  to authenticated
  using (auth.uid()::text = host_id::text);

-- live_class_participants: authenticated users in an active class can read roster; users manage only their own row (or host can moderate)
drop policy if exists "live_class_participants_select_active_room" on public.live_class_participants;
create policy "live_class_participants_select_active_room"
  on public.live_class_participants for select
  to authenticated
  using (
    auth.uid()::text = user_id::text
    or exists (
      select 1 from public.live_classes c
      where c.room_code::text = live_class_participants.room_code::text
        and (c.status = 'active' or c.host_id::text = auth.uid()::text)
    )
  );

drop policy if exists "live_class_participants_insert_own" on public.live_class_participants;
create policy "live_class_participants_insert_own"
  on public.live_class_participants for insert
  to authenticated
  with check (auth.uid()::text = user_id::text);

drop policy if exists "live_class_participants_update_own_or_host" on public.live_class_participants;
create policy "live_class_participants_update_own_or_host"
  on public.live_class_participants for update
  to authenticated
  using (
    auth.uid()::text = user_id::text
    or exists (
      select 1 from public.live_classes c
      where c.room_code::text = live_class_participants.room_code::text
        and c.host_id::text = auth.uid()::text
    )
  )
  with check (
    auth.uid()::text = user_id::text
    or exists (
      select 1 from public.live_classes c
      where c.room_code::text = live_class_participants.room_code::text
        and c.host_id::text = auth.uid()::text
    )
  );

drop policy if exists "live_class_participants_delete_own_or_host" on public.live_class_participants;
create policy "live_class_participants_delete_own_or_host"
  on public.live_class_participants for delete
  to authenticated
  using (
    auth.uid()::text = user_id::text
    or exists (
      select 1 from public.live_classes c
      where c.room_code::text = live_class_participants.room_code::text
        and c.host_id::text = auth.uid()::text
    )
  );

-- live_class_messages: participants in an active class can read/send messages; sender or host can delete
drop policy if exists "live_class_messages_select_active_room" on public.live_class_messages;
create policy "live_class_messages_select_active_room"
  on public.live_class_messages for select
  to authenticated
  using (
    auth.uid()::text = sender_id::text
    or exists (
      select 1 from public.live_classes c
      where c.room_code::text = live_class_messages.room_code::text
        and (c.status = 'active' or c.host_id::text = auth.uid()::text)
    )
  );

drop policy if exists "live_class_messages_insert_sender" on public.live_class_messages;
create policy "live_class_messages_insert_sender"
  on public.live_class_messages for insert
  to authenticated
  with check (
    auth.uid()::text = sender_id::text
    and exists (
      select 1 from public.live_classes c
      where c.room_code::text = live_class_messages.room_code::text
        and c.status = 'active'
    )
  );

drop policy if exists "live_class_messages_delete_sender_or_host" on public.live_class_messages;
create policy "live_class_messages_delete_sender_or_host"
  on public.live_class_messages for delete
  to authenticated
  using (
    auth.uid()::text = sender_id::text
    or exists (
      select 1 from public.live_classes c
      where c.room_code::text = live_class_messages.room_code::text
        and c.host_id::text = auth.uid()::text
    )
  );

-- ============================================================================
-- 6. Idempotent Supabase Realtime Publication Membership
-- ============================================================================
do $$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array['live_classes', 'live_class_participants', 'live_class_messages'] loop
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
