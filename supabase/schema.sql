-- =====================================================================
-- KPT – Polymer sample tracker: database schema for Supabase
-- ---------------------------------------------------------------------
-- Run this whole file once in the Supabase dashboard:
--   SQL Editor  ->  New query  ->  paste  ->  Run
-- Then set the lab passcode (see the bottom of this file).
--
-- Security model
--   There are no user accounts. Every request from the app carries the
--   lab passcode in an HTTP header (x-lab-passcode). Row-level security
--   on every table checks that header against a bcrypt hash stored in a
--   private schema the app cannot read. Without the passcode, the public
--   "anon" key in the web page can neither read nor change anything.
--
-- The file is safe to re-run: it only creates what is missing.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Passcode
-- ---------------------------------------------------------------------
create schema if not exists app_private;
revoke all on schema app_private from public;

create table if not exists app_private.settings (
  id            int primary key default 1 check (id = 1),
  passcode_hash text not null
);

-- True when the request carries the correct lab passcode.
create or replace function public.passcode_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.passcode_hash = extensions.crypt(
              coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-lab-passcode', ''),
              s.passcode_hash)
       from app_private.settings s
      where s.id = 1),
    false);
$$;

-- Called by the app's sign-in screen.
create or replace function public.check_passcode()
returns boolean
language sql
stable
as $$ select public.passcode_ok(); $$;

-- Called by the keep-awake GitHub job. Reveals nothing.
create or replace function public.ping()
returns text
language sql
stable
as $$ select 'ok'::text; $$;

-- Set or change the passcode. Only runnable from the SQL editor.
create or replace function public.set_passcode(new_passcode text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if length(coalesce(new_passcode, '')) < 6 then
    raise exception 'Passcode must be at least 6 characters';
  end if;
  insert into app_private.settings (id, passcode_hash)
  values (1, extensions.crypt(new_passcode, extensions.gen_salt('bf', 8)))
  on conflict (id) do update set passcode_hash = excluded.passcode_hash;
end;
$$;
revoke all on function public.set_passcode(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.set_passcode(text) from anon, authenticated';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Lookup lists (all grow as people use the app)
-- ---------------------------------------------------------------------
create table if not exists public.institutions (
  id         bigint generated always as identity primary key,
  name       text not null unique check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

create table if not exists public.collaborators (
  id             bigint generated always as identity primary key,
  name           text not null unique check (btrim(name) <> ''),
  institution_id bigint references public.institutions (id) on delete set null,
  email          text,
  created_at     timestamptz not null default now()
);

create table if not exists public.tags (
  id         bigint generated always as identity primary key,
  name       text not null unique check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

create table if not exists public.solvents (
  id         bigint generated always as identity primary key,
  name       text not null unique check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

-- Storage locations form a tree: Cupboard > Left > Bottom shelf > Blue tray
create table if not exists public.locations (
  id         bigint generated always as identity primary key,
  name       text not null check (btrim(name) <> ''),
  parent_id  bigint references public.locations (id) on delete restrict,
  created_at timestamptz not null default now(),
  unique nulls not distinct (parent_id, name)
);

-- ---------------------------------------------------------------------
-- Polymer samples
-- ---------------------------------------------------------------------
create table if not exists public.polymers (
  id               bigint generated always as identity primary key,
  sample_id        text not null unique,          -- e.g. P3HT-0326, set automatically
  short_code       text not null check (short_code ~ '^[A-Za-z0-9]{1,12}$'),
  name             text not null check (btrim(name) <> ''),
  date_delivered   date not null,
  question         text,
  question_status  text not null default 'open'
                   check (question_status in ('open', 'in_progress', 'answered')),
  location_id      bigint references public.locations (id) on delete set null,
  quantity_value   numeric check (quantity_value is null or quantity_value >= 0),
  quantity_unit    text not null default 'mg',
  mn               numeric check (mn is null or mn > 0),          -- kg/mol
  mw               numeric check (mw is null or mw > 0),          -- kg/mol
  dispersity       numeric check (dispersity is null or dispersity >= 1),
  notes            text,
  status           text not null default 'active'
                   check (status in ('active', 'used_up', 'archived')),
  last_deposition_seq int not null default 0,     -- deposition numbers are never reused
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz                    -- set = in the recycle bin
);

alter table public.polymers add column if not exists last_deposition_seq int not null default 0;

create table if not exists public.polymer_collaborators (
  polymer_id      bigint not null references public.polymers (id) on delete cascade,
  collaborator_id bigint not null references public.collaborators (id) on delete restrict,
  institution_id  bigint references public.institutions (id) on delete set null, -- override for this sample
  position        int not null default 0,
  primary key (polymer_id, collaborator_id)
);

create table if not exists public.polymer_tags (
  polymer_id bigint not null references public.polymers (id) on delete cascade,
  tag_id     bigint not null references public.tags (id) on delete restrict,
  primary key (polymer_id, tag_id)
);

-- Structure files, preview images and attachments, stored in the database
-- (base64) so that the passcode protects them too.
create table if not exists public.files (
  id          bigint generated always as identity primary key,
  polymer_id  bigint not null references public.polymers (id) on delete cascade,
  role        text not null check (role in ('structure', 'preview', 'attachment')),
  filename    text not null,
  mime_type   text,
  size_bytes  int not null check (size_bytes <= 10485760),   -- 10 MB
  data_base64 text not null,
  created_at  timestamptz not null default now()
);
create index if not exists files_polymer_idx on public.files (polymer_id);

-- ---------------------------------------------------------------------
-- Depositions
-- ---------------------------------------------------------------------
create table if not exists public.depositions (
  id                 bigint generated always as identity primary key,
  polymer_id         bigint not null references public.polymers (id) on delete cascade,
  seq                int not null,                 -- 1, 2, 3 … per polymer, never reused
  deposition_code    text not null unique,         -- e.g. P3HT-0326-D1
  deposited_on       date not null,
  machine            text not null check (machine in
                       ('LT-STM Sophia', 'LT-STM Andrea', 'VT-STM Mathilda', 'Oxford AFM', 'Other')),
  machine_other      text,
  concentration_value numeric check (concentration_value is null or concentration_value >= 0),
  concentration_unit text not null default 'mg/mL',
  comments           text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  unique (polymer_id, seq),
  check (machine <> 'Other' or btrim(coalesce(machine_other, '')) <> '')
);
create index if not exists depositions_polymer_idx on public.depositions (polymer_id);

create table if not exists public.deposition_solvents (
  deposition_id bigint not null references public.depositions (id) on delete cascade,
  solvent_id    bigint not null references public.solvents (id) on delete restrict,
  parts         numeric not null default 1 check (parts > 0),
  primary key (deposition_id, solvent_id)
);

-- Keep the deposition counter ahead of any existing depositions (upgrades).
update public.polymers p
   set last_deposition_seq = d.max_seq
  from (select polymer_id, max(seq) as max_seq from public.depositions group by polymer_id) d
 where d.polymer_id = p.id and p.last_deposition_seq < d.max_seq;

-- ---------------------------------------------------------------------
-- Edit history
-- ---------------------------------------------------------------------
create table if not exists public.history (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  table_name text not null,
  row_id     text,
  polymer_id bigint,
  action     text not null,
  old_data   jsonb,
  new_data   jsonb
);
create index if not exists history_polymer_idx on public.history (polymer_id, at desc);

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Sample ID = SHORTCODE-MMYY, with -2, -3 … if that is already taken.
create or replace function public.make_sample_id(code text, delivered date, exclude_id bigint default null)
returns text
language plpgsql
stable
set search_path = public
as $$
declare
  base text := upper(code) || '-' || to_char(delivered, 'MMYY');
  candidate text := base;
  n int := 1;
begin
  while exists (select 1 from polymers p
                 where p.sample_id = candidate
                   and (exclude_id is null or p.id <> exclude_id)) loop
    n := n + 1;
    candidate := base || '-' || n;
  end loop;
  return candidate;
end $$;

create or replace function public.polymers_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.short_code := upper(new.short_code);
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtext('sample_id:' || new.short_code));
    new.sample_id := make_sample_id(new.short_code, new.date_delivered);
  elsif new.short_code is distinct from old.short_code
     or to_char(new.date_delivered, 'MMYY') is distinct from to_char(old.date_delivered, 'MMYY') then
    -- The ID follows the name and month while the sample has no depositions;
    -- after that it is frozen, because it is printed on vials and deposition IDs.
    if old.last_deposition_seq > 0 then
      new.sample_id := old.sample_id;
      new.short_code := old.short_code;
    else
      perform pg_advisory_xact_lock(hashtext('sample_id:' || new.short_code));
      new.sample_id := make_sample_id(new.short_code, new.date_delivered, old.id);
    end if;
  else
    new.sample_id := old.sample_id;
  end if;
  return new;
end $$;

drop trigger if exists polymers_before_write on public.polymers;
create trigger polymers_before_write before insert or update on public.polymers
  for each row execute function public.polymers_before_write();

drop trigger if exists polymers_touch on public.polymers;
create trigger polymers_touch before update on public.polymers
  for each row execute function public.touch_updated_at();

create or replace function public.depositions_before_insert()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  sid text;
begin
  update polymers set last_deposition_seq = last_deposition_seq + 1
   where id = new.polymer_id
  returning sample_id, last_deposition_seq into sid, new.seq;
  if sid is null then
    raise exception 'Sample % not found', new.polymer_id;
  end if;
  new.deposition_code := sid || '-D' || new.seq;
  return new;
end $$;

drop trigger if exists depositions_before_insert on public.depositions;
create trigger depositions_before_insert before insert on public.depositions
  for each row execute function public.depositions_before_insert();

create or replace function public.depositions_before_update()
returns trigger language plpgsql as $$
begin
  new.seq := old.seq;
  new.deposition_code := old.deposition_code;
  new.polymer_id := old.polymer_id;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists depositions_before_update on public.depositions;
create trigger depositions_before_update before update on public.depositions
  for each row execute function public.depositions_before_update();

-- Generic history logger. File contents are left out to keep it small.
create or replace function public.log_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) - 'data_base64' end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) - 'data_base64' end;
  rid text;
  pid bigint;
  act text := lower(tg_op);
begin
  if tg_op = 'UPDATE' and (o - 'updated_at' - 'last_deposition_seq') = (n - 'updated_at' - 'last_deposition_seq') then
    return null;
  end if;
  rid := coalesce(n ->> 'id', o ->> 'id',
                  coalesce(n, o) ->> 'polymer_id' || ':' || coalesce(coalesce(n, o) ->> 'collaborator_id', coalesce(n, o) ->> 'tag_id'),
                  coalesce(n, o) ->> 'deposition_id' || ':' || (coalesce(n, o) ->> 'solvent_id'));
  if tg_table_name = 'polymers' then
    pid := (coalesce(n, o) ->> 'id')::bigint;
  elsif tg_table_name = 'deposition_solvents' then
    select d.polymer_id into pid from depositions d where d.id = (coalesce(n, o) ->> 'deposition_id')::bigint;
  else
    pid := (coalesce(n, o) ->> 'polymer_id')::bigint;
  end if;
  if tg_op = 'UPDATE' and (o ->> 'deleted_at') is null and (n ->> 'deleted_at') is not null then
    act := 'moved to recycle bin';
  elsif tg_op = 'UPDATE' and (o ->> 'deleted_at') is not null and (n ->> 'deleted_at') is null then
    act := 'restored';
  end if;
  insert into history (table_name, row_id, polymer_id, action, old_data, new_data)
  values (tg_table_name, rid, pid, act, o, n);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['polymers', 'polymer_collaborators', 'polymer_tags', 'files',
                           'depositions', 'deposition_solvents', 'collaborators',
                           'institutions', 'tags', 'solvents', 'locations'] loop
    execute format('drop trigger if exists %I_history on public.%I', t, t);
    execute format('create trigger %I_history after insert or update or delete on public.%I
                    for each row execute function public.log_history()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Save functions: write a sample or deposition and its links in one go
-- (runs with the caller's rights, so the passcode rules still apply)
-- ---------------------------------------------------------------------
create or replace function public.preview_sample_id(code text, delivered date, polymer bigint default null)
returns text
language sql
stable
as $$
  select case when public.passcode_ok() and code ~ '^[A-Za-z0-9]{1,12}$' and delivered is not null
              then public.make_sample_id(code, delivered, polymer) end;
$$;

create or replace function public.save_polymer(p jsonb)
returns public.polymers
language plpgsql
set search_path = public
as $$
declare
  rec polymers;
  pid bigint := nullif(p ->> 'id', '')::bigint;
  c jsonb;
  i int := 0;
begin
  if not (passcode_ok() or current_user in ('postgres', 'service_role', 'supabase_admin')) then
    raise exception 'Wrong or missing lab passcode' using errcode = '42501';
  end if;

  if pid is null then
    insert into polymers (sample_id, short_code, name, date_delivered, question, question_status,
                          location_id, quantity_value, quantity_unit, mn, mw, dispersity, notes, status)
    values ('pending', p ->> 'short_code', p ->> 'name', (p ->> 'date_delivered')::date,
            nullif(p ->> 'question', ''), coalesce(nullif(p ->> 'question_status', ''), 'open'),
            nullif(p ->> 'location_id', '')::bigint, nullif(p ->> 'quantity_value', '')::numeric,
            coalesce(nullif(p ->> 'quantity_unit', ''), 'mg'),
            nullif(p ->> 'mn', '')::numeric, nullif(p ->> 'mw', '')::numeric,
            nullif(p ->> 'dispersity', '')::numeric, nullif(p ->> 'notes', ''),
            coalesce(nullif(p ->> 'status', ''), 'active'))
    returning * into rec;
  else
    update polymers set
      short_code      = p ->> 'short_code',
      name            = p ->> 'name',
      date_delivered  = (p ->> 'date_delivered')::date,
      question        = nullif(p ->> 'question', ''),
      question_status = coalesce(nullif(p ->> 'question_status', ''), 'open'),
      location_id     = nullif(p ->> 'location_id', '')::bigint,
      quantity_value  = nullif(p ->> 'quantity_value', '')::numeric,
      quantity_unit   = coalesce(nullif(p ->> 'quantity_unit', ''), 'mg'),
      mn              = nullif(p ->> 'mn', '')::numeric,
      mw              = nullif(p ->> 'mw', '')::numeric,
      dispersity      = nullif(p ->> 'dispersity', '')::numeric,
      notes           = nullif(p ->> 'notes', ''),
      status          = coalesce(nullif(p ->> 'status', ''), 'active')
    where id = pid
    returning * into rec;
    if rec.id is null then
      raise exception 'Sample % not found', pid;
    end if;
  end if;

  if p ? 'collaborators' then
    delete from polymer_collaborators pc
     where pc.polymer_id = rec.id
       and pc.collaborator_id not in (select (x ->> 'collaborator_id')::bigint
                                        from jsonb_array_elements(p -> 'collaborators') x);
    for c in select * from jsonb_array_elements(p -> 'collaborators') loop
      insert into polymer_collaborators (polymer_id, collaborator_id, institution_id, position)
      values (rec.id, (c ->> 'collaborator_id')::bigint, nullif(c ->> 'institution_id', '')::bigint, i)
      on conflict (polymer_id, collaborator_id) do update
        set institution_id = excluded.institution_id, position = excluded.position
        where polymer_collaborators.institution_id is distinct from excluded.institution_id
           or polymer_collaborators.position is distinct from excluded.position;
      i := i + 1;
    end loop;
  end if;

  if p ? 'tag_ids' then
    delete from polymer_tags pt
     where pt.polymer_id = rec.id
       and pt.tag_id not in (select x::bigint from jsonb_array_elements_text(p -> 'tag_ids') x);
    insert into polymer_tags (polymer_id, tag_id)
    select rec.id, x::bigint from jsonb_array_elements_text(p -> 'tag_ids') x
    on conflict do nothing;
  end if;

  return rec;
end $$;

create or replace function public.save_deposition(d jsonb)
returns public.depositions
language plpgsql
set search_path = public
as $$
declare
  rec depositions;
  did bigint := nullif(d ->> 'id', '')::bigint;
begin
  if not (passcode_ok() or current_user in ('postgres', 'service_role', 'supabase_admin')) then
    raise exception 'Wrong or missing lab passcode' using errcode = '42501';
  end if;

  if did is null then
    insert into depositions (polymer_id, seq, deposition_code, deposited_on, machine, machine_other,
                             concentration_value, concentration_unit, comments)
    values ((d ->> 'polymer_id')::bigint, 0, 'pending', (d ->> 'deposited_on')::date, d ->> 'machine',
            nullif(d ->> 'machine_other', ''), nullif(d ->> 'concentration_value', '')::numeric,
            coalesce(nullif(d ->> 'concentration_unit', ''), 'mg/mL'), nullif(d ->> 'comments', ''))
    returning * into rec;
  else
    update depositions set
      deposited_on        = (d ->> 'deposited_on')::date,
      machine             = d ->> 'machine',
      machine_other       = case when d ->> 'machine' = 'Other' then nullif(d ->> 'machine_other', '') end,
      concentration_value = nullif(d ->> 'concentration_value', '')::numeric,
      concentration_unit  = coalesce(nullif(d ->> 'concentration_unit', ''), 'mg/mL'),
      comments            = nullif(d ->> 'comments', '')
    where id = did
    returning * into rec;
    if rec.id is null then
      raise exception 'Deposition % not found', did;
    end if;
  end if;

  if d ? 'solvents' then
    delete from deposition_solvents ds
     where ds.deposition_id = rec.id
       and ds.solvent_id not in (select (x ->> 'solvent_id')::bigint
                                   from jsonb_array_elements(d -> 'solvents') x);
    insert into deposition_solvents (deposition_id, solvent_id, parts)
    select rec.id, (x ->> 'solvent_id')::bigint, coalesce(nullif(x ->> 'parts', '')::numeric, 1)
      from jsonb_array_elements(d -> 'solvents') x
    on conflict (deposition_id, solvent_id) do update set parts = excluded.parts
      where deposition_solvents.parts is distinct from excluded.parts;
  end if;

  return rec;
end $$;

-- ---------------------------------------------------------------------
-- Row-level security: everything requires the passcode
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['institutions', 'collaborators', 'tags', 'solvents', 'locations',
                           'polymers', 'polymer_collaborators', 'polymer_tags', 'files',
                           'depositions', 'deposition_solvents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "lab passcode" on public.%I', t);
    execute format('create policy "lab passcode" on public.%I for all to anon, authenticated
                    using ((select public.passcode_ok())) with check ((select public.passcode_ok()))', t);
    execute format('grant select, insert, update, delete on public.%I to anon, authenticated', t);
  end loop;

  alter table public.history enable row level security;
  drop policy if exists "lab passcode read" on public.history;
  create policy "lab passcode read" on public.history for select to anon, authenticated
    using ((select public.passcode_ok()));
  revoke insert, update, delete on public.history from anon, authenticated;
  grant select on public.history to anon, authenticated;
end $$;

-- ---------------------------------------------------------------------
-- Starting lists (only added if missing)
-- ---------------------------------------------------------------------
insert into public.solvents (name)
values ('Toluene'), ('Chloroform'), ('Chlorobenzene'), ('Trichlorobenzene'), ('Methanol')
on conflict (name) do nothing;

insert into public.tags (name)
values ('Mass distribution'), ('Homocoupling defect'), ('Block polymer'), ('Assembly')
on conflict (name) do nothing;

-- ---------------------------------------------------------------------
-- LAST STEP – set the lab passcode (pick your own, at least 6 characters):
--
--   select public.set_passcode('choose-a-passcode');
--
-- Run the same line again at any time to change it.
-- ---------------------------------------------------------------------
