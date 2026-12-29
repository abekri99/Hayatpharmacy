create extension if not exists pgcrypto with schema extensions;
create table if not exists profiles (id uuid primary key references auth.users on delete cascade,
  username text unique not null, role text not null default 'seller', status text not null default 'pending');
create table if not exists stock (id int primary key check (id = 1), data jsonb not null, version int not null);

create or replace function new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare u text := split_part(new.email, '@', 1); a boolean;
begin
  a := u in ('hayat', 'jemal') and (select count(*) from profiles where role = 'admin') < 2;
  insert into profiles values (new.id, u, case when a then 'admin' else 'seller' end, case when a then 'approved' else 'pending' end);
  return new;
end $$;
drop trigger if exists on_new_user on auth.users;
create trigger on_new_user after insert on auth.users for each row execute function new_user();

create or replace function my_role() returns text language sql security definer stable set search_path = public as
$$ select role from profiles where id = auth.uid() and status = 'approved' $$;

create or replace function rename_me(new_name text) returns void language plpgsql security definer set search_path = public as $$
declare mail text := new_name || '@users.jemal-inventory.app';
begin
  if my_role() is null or new_name !~ '^[a-z0-9._-]{3,20}$' then raise 'Not allowed'; end if;
  update profiles set username = new_name where id = auth.uid();
  update auth.users set email = mail where id = auth.uid();
  update auth.identities set identity_data = jsonb_set(identity_data, '{email}', to_jsonb(mail)) where user_id = auth.uid();
end $$;

create or replace function manage(who uuid, action text) returns void language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'admin' or exists (select 1 from profiles where id = who and role = 'admin') then raise 'Not allowed'; end if;
  if action in ('approved', 'blocked') then update profiles set status = action where id = who;
  elsif action = 'reset' then update auth.users set encrypted_password = extensions.crypt('123456', extensions.gen_salt('bf')) where id = who;
  elsif action = 'remove' then delete from auth.users where id = who;
  end if;
end $$;

-- Sellers can add to history but never shorten it (blocks restore and clear)
create or replace function guard() returns trigger language plpgsql as $$
begin
  if my_role() is distinct from 'admin' and jsonb_array_length(new.data->'log') < jsonb_array_length(old.data->'log') then raise 'Admins only'; end if;
  return new;
end $$;
drop trigger if exists guard_stock on stock;
create trigger guard_stock before update on stock for each row execute function guard();

alter table profiles enable row level security;
alter table stock enable row level security;
grant select on profiles to authenticated;
grant select, insert, update on stock to authenticated;
grant select on profiles, stock to service_role;
drop policy if exists read_profiles on profiles;
drop policy if exists admin_profiles on profiles;
drop policy if exists read_stock on stock;
drop policy if exists add_stock on stock;
drop policy if exists save_stock on stock;
create policy read_profiles on profiles for select to authenticated using (id = auth.uid() or my_role() = 'admin');
create policy read_stock on stock for select to authenticated using (my_role() is not null);
create policy add_stock on stock for insert to authenticated with check (my_role() = 'admin');
create policy save_stock on stock for update to authenticated using (my_role() is not null);
