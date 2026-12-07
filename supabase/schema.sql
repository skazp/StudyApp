-- =====================================================================
--  StudyApp – schemat bazy danych dla Supabase
--  Uruchom CAŁY ten plik w: Supabase → SQL Editor → New query → Run.
--  Plik nie zawiera żadnych danych logowania ani kluczy.
--  Można go uruchamiać wielokrotnie (jest idempotentny).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Profile użytkowników (rola: pending / user / admin)
--    'pending' = konto bez dostępu (np. gdyby ktoś jakoś się zarejestrował).
--    Rolę 'user' nadaje wyłącznie funkcja admina (Edge Function),
--    rolę 'admin' – wyłącznie Ty, ręcznie w SQL Editorze.
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null,
  role        text not null default 'pending' check (role in ('pending', 'user', 'admin')),
  created_at  timestamptz not null default now()
);

-- Każde nowe konto w auth.users dostaje profil z rolą 'pending' (brak dostępu).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username, role)
  values (new.id, lower(split_part(coalesce(new.email, new.id::text), '@', 1)), 'pending')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Profile dla kont, które istniały przed uruchomieniem tego skryptu.
insert into public.profiles (id, username, role)
select u.id, lower(split_part(coalesce(u.email, u.id::text), '@', 1)), 'pending'
from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 2. Funkcje pomocnicze do polityk bezpieczeństwa
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.role = 'admin' from public.profiles p where p.id = auth.uid()),
    false
  );
$$;

create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.role in ('user', 'admin') from public.profiles p where p.id = auth.uid()),
    false
  );
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.is_admin()  from public, anon;
revoke all on function public.is_member() from public, anon;
grant execute on function public.is_admin()  to authenticated;
grant execute on function public.is_member() to authenticated;

-- ---------------------------------------------------------------------
-- 3. Zestawy pytań
--    Pytania przechowywane są jako tablica JSON (jeden wiersz = jeden zestaw).
-- ---------------------------------------------------------------------
create table if not exists public.study_sets (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title           text not null check (char_length(title) between 1 and 200),
  description     text not null default '' check (char_length(description) <= 2000),
  is_public       boolean not null default false,
  questions       jsonb not null default '[]'::jsonb
                  check (jsonb_typeof(questions) = 'array' and octet_length(questions::text) <= 2000000),
  question_count  integer generated always as (jsonb_array_length(questions)) stored,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists study_sets_owner_idx  on public.study_sets (owner_id);
create index if not exists study_sets_public_idx on public.study_sets (is_public) where is_public;

-- Właściciel i data utworzenia są niezmienne; updated_at ustawiany automatycznie.
create or replace function public.study_sets_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.owner_id   := old.owner_id;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists study_sets_before_update on public.study_sets;
create trigger study_sets_before_update
  before update on public.study_sets
  for each row execute function public.study_sets_before_update();

-- ---------------------------------------------------------------------
-- 4. Postępy w nauce (jeden wiersz na użytkownika i zestaw)
-- ---------------------------------------------------------------------
create table if not exists public.progress (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  set_id      uuid not null references public.study_sets (id) on delete cascade,
  data        jsonb not null default '{}'::jsonb
              check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 1000000),
  updated_at  timestamptz not null default now(),
  primary key (user_id, set_id)
);

create index if not exists progress_set_idx on public.progress (set_id);

create or replace function public.progress_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.set_id  := old.set_id;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists progress_before_write on public.progress;
create trigger progress_before_write
  before insert or update on public.progress
  for each row execute function public.progress_before_write();

-- ---------------------------------------------------------------------
-- 5. Uprawnienia tabel (anon = niezalogowany – brak jakiegokolwiek dostępu)
-- ---------------------------------------------------------------------
revoke all on public.profiles   from anon, authenticated;
revoke all on public.study_sets from anon, authenticated;
revoke all on public.progress   from anon, authenticated;

grant select                         on public.profiles   to authenticated;
grant select, insert, update, delete on public.study_sets to authenticated;
grant select, insert, update, delete on public.progress   to authenticated;

-- ---------------------------------------------------------------------
-- 6. Row Level Security – właściwe zabezpieczenie danych
-- ---------------------------------------------------------------------
alter table public.profiles   enable row level security;
alter table public.study_sets enable row level security;
alter table public.progress   enable row level security;

-- profiles: każdy widzi tylko swój profil, admin widzi wszystkie.
-- Brak polityk insert/update/delete => klient NIE może zmienić swojej roli.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

-- study_sets: widoczne własne + publiczne.
drop policy if exists sets_select on public.study_sets;
create policy sets_select on public.study_sets
  for select to authenticated
  using (
    (select public.is_member())
    and (owner_id = (select auth.uid()) or is_public)
  );

-- Tworzyć można tylko własne zestawy; publiczne tylko admin.
drop policy if exists sets_insert on public.study_sets;
create policy sets_insert on public.study_sets
  for insert to authenticated
  with check (
    (select public.is_member())
    and owner_id = (select auth.uid())
    and (is_public = false or (select public.is_admin()))
  );

-- Edytować można własne zestawy (zwykły użytkownik nie może ustawić is_public),
-- admin może dodatkowo edytować zestawy publiczne.
drop policy if exists sets_update on public.study_sets;
create policy sets_update on public.study_sets
  for update to authenticated
  using (
    (select public.is_member())
    and (owner_id = (select auth.uid()) or (is_public and (select public.is_admin())))
  )
  with check (
    (select public.is_member())
    and (is_public = false or (select public.is_admin()))
  );

drop policy if exists sets_delete on public.study_sets;
create policy sets_delete on public.study_sets
  for delete to authenticated
  using (
    (select public.is_member())
    and (owner_id = (select auth.uid()) or (is_public and (select public.is_admin())))
  );

-- progress: wyłącznie własne postępy i tylko dla zestawów, które użytkownik widzi.
drop policy if exists progress_select on public.progress;
create policy progress_select on public.progress
  for select to authenticated
  using ((select public.is_member()) and user_id = (select auth.uid()));

drop policy if exists progress_insert on public.progress;
create policy progress_insert on public.progress
  for insert to authenticated
  with check (
    (select public.is_member())
    and user_id = (select auth.uid())
    and exists (select 1 from public.study_sets s where s.id = set_id)
  );

drop policy if exists progress_update on public.progress;
create policy progress_update on public.progress
  for update to authenticated
  using ((select public.is_member()) and user_id = (select auth.uid()))
  with check (
    (select public.is_member())
    and user_id = (select auth.uid())
    and exists (select 1 from public.study_sets s where s.id = set_id)
  );

drop policy if exists progress_delete on public.progress;
create policy progress_delete on public.progress
  for delete to authenticated
  using ((select public.is_member()) and user_id = (select auth.uid()));
