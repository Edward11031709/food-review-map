-- 美食地圖評論：貼到 Supabase Dashboard → SQL Editor → Run
-- 一般餐廳要在地圖上標位置；連鎖商家 kind='chain'，lat/lng 可留空、不用標也可以評論品項。

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null,
  animal_emoji text not null default '🐾',  -- 受邀註冊者的動物暱稱圖示，具名評論會顯示「🦊 暱稱」
  created_at timestamptz not null default now()
);

-- 邀請制註冊：只有拿到邀請碼的人才能註冊帳號（評論本身開放大家自由匿名發表，不用帳號）。
-- 註冊不用 Gmail：前端用「帳號名稱@invite.local」當 Supabase Auth 內部識別碼，不寄信。
-- 發邀請碼（在 SQL Editor 執行，碼請私下給受邀者、不要寫進公開 repo）：
--   insert into public.invites (code, note, max_uses) values ('換成你的邀請碼', '給朋友', 1);
create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  note text,
  max_uses integer not null default 1 check (max_uses > 0),
  used_count integer not null default 0 check (used_count >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.invites enable row level security;
-- 不給 anon/authenticated 任何 policy：邀請碼清單只有管理員（SQL Editor）看得到，
-- 驗證由下方 trigger 以 security definer 執行。

create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'independent' check (kind in ('independent','chain')),
  name text not null,
  category text,
  address text,
  lat double precision,
  lng double precision,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  -- 一般餐廳必須有座標；連鎖商家不用標位置
  check (kind = 'chain' or (lat is not null and lng is not null)),
  check (lat is null or (lat between -90 and 90)),
  check (lng is null or (lng between -180 and 180))
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  price integer check (price is null or price >= 0),
  description text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  is_anonymous boolean not null default false,
  rating numeric(2,1) not null check (rating in (0.5, 1)),  -- 一人最多給 1，品項以各動物單位累積顯示
  animal_emoji text not null default '🐾',  -- 評論用的動物，如 🐈‍⬛ 黑貓、🐟 魚
  rating_unit text not null default '分',    -- 評分單位，如累積 2喵・0.5啵
  comment text not null check (char_length(comment) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (menu_item_id, user_id),  -- 具名評論一人對同一品項一則，可更新
  -- 匿名評論不存帳號（user_id 必須為空）；具名評論必須有帳號
  check ((is_anonymous and user_id is null) or (not is_anonymous and user_id is not null))
);

create index if not exists restaurants_kind_idx on public.restaurants(kind);
create index if not exists menu_items_restaurant_idx on public.menu_items(restaurant_id);
create index if not exists reviews_item_idx on public.reviews(menu_item_id);

-- 邀請制把關：沒有有效邀請碼，帳號建不起來（繞過前端直接打 API 也一樣）
create or replace function public.check_invite()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text := new.raw_user_meta_data->>'invite_code';
begin
  if v_code is null or not exists (
    select 1 from public.invites
    where code = v_code and used_count < max_uses
      and (expires_at is null or expires_at > now())
  ) then
    raise exception 'invite code invalid, used up, or expired';
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_invite_check on auth.users;
create trigger on_auth_user_invite_check
  before insert on auth.users
  for each row execute function public.check_invite();

-- 註冊後自動建立 profile，並把邀請碼用掉一次
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, display_name, animal_emoji)
  values (new.id,
          new.raw_user_meta_data->>'username',
          coalesce(new.raw_user_meta_data->>'display_name',
                   new.raw_user_meta_data->>'username',
                   split_part(new.email,'@',1)),
          coalesce(new.raw_user_meta_data->>'animal_emoji','🐾'))
  on conflict (id) do nothing;
  update public.invites set used_count = used_count + 1
  where code = new.raw_user_meta_data->>'invite_code';
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.restaurants enable row level security;
alter table public.menu_items enable row level security;
alter table public.reviews enable row level security;

-- 大家都能看；登入後才能新增；只能改／刪自己的評論與 profile
drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select using (true);
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update using (auth.uid() = id);

drop policy if exists "restaurants read" on public.restaurants;
create policy "restaurants read" on public.restaurants for select using (true);
drop policy if exists "restaurants insert" on public.restaurants;
create policy "restaurants insert" on public.restaurants for insert
  with check (auth.uid() is not null and created_by = auth.uid());
drop policy if exists "restaurants own update" on public.restaurants;
create policy "restaurants own update" on public.restaurants for update using (created_by = auth.uid());
drop policy if exists "restaurants own delete" on public.restaurants;
create policy "restaurants own delete" on public.restaurants for delete using (created_by = auth.uid());

drop policy if exists "items read" on public.menu_items;
create policy "items read" on public.menu_items for select using (true);
drop policy if exists "items insert" on public.menu_items;
create policy "items insert" on public.menu_items for insert
  with check (auth.uid() is not null and created_by = auth.uid());
drop policy if exists "items own update" on public.menu_items;
create policy "items own update" on public.menu_items for update using (created_by = auth.uid());
drop policy if exists "items own delete" on public.menu_items;
create policy "items own delete" on public.menu_items for delete using (created_by = auth.uid());

drop policy if exists "reviews read" on public.reviews;
create policy "reviews read" on public.reviews for select using (true);
drop policy if exists "reviews insert" on public.reviews;
create policy "reviews insert" on public.reviews for insert
  with check ((is_anonymous and user_id is null) or user_id = auth.uid());
drop policy if exists "reviews own update" on public.reviews;
create policy "reviews own update" on public.reviews for update using (user_id = auth.uid());
drop policy if exists "reviews own delete" on public.reviews;
create policy "reviews own delete" on public.reviews for delete using (user_id = auth.uid());

-- 匿名訪客需要讀取與匿名評論的權限（RLS 仍會擋掉具名冒充與改刪他人資料）
grant select on public.profiles, public.restaurants, public.menu_items, public.reviews to anon, authenticated;
grant insert on public.reviews to anon, authenticated;
grant insert, update, delete on public.restaurants, public.menu_items to authenticated;
grant update, delete on public.reviews to authenticated;
grant update on public.profiles to authenticated;
