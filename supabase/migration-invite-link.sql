-- 邀請連結改版（2026-12-26）：刪邀請碼欄位，改管理員給邀請連結
-- 一般人可自由註冊（暱稱評論、評分單位「分」）；
-- 用管理員邀請連結（?invite=...）註冊的人才有動物暱稱與叫聲單位（喵、啵…）。
-- 貼到 Supabase Dashboard → SQL Editor → Run

alter table public.profiles add column if not exists has_animal boolean not null default false;
alter table public.profiles add column if not exists is_admin boolean not null default false;

-- 站長黑貓帳號：動物會員＋管理員（可產生邀請連結）
update public.profiles set has_animal = true, is_admin = true where username = 'blackcat';

-- 沒有邀請連結也能註冊；有帶邀請連結才驗證
create or replace function public.check_invite()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text := nullif(new.raw_user_meta_data->>'invite_code','');
begin
  if v_code is not null and not exists (
    select 1 from public.invites
    where code = v_code and used_count < max_uses
      and (expires_at is null or expires_at > now())
  ) then
    raise exception 'invite link invalid, used up, or expired';
  end if;
  return new;
end $$;

-- 註冊後建 profile：有邀請連結才給動物；一般註冊強制 👤，繞過前端也拿不到動物
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text := nullif(new.raw_user_meta_data->>'invite_code','');
begin
  insert into public.profiles (id, username, display_name, animal_emoji, has_animal)
  values (new.id,
          new.raw_user_meta_data->>'username',
          coalesce(new.raw_user_meta_data->>'display_name',
                   new.raw_user_meta_data->>'username',
                   split_part(new.email,'@',1)),
          case when v_code is not null
               then coalesce(new.raw_user_meta_data->>'animal_emoji','🐾')
               else '👤' end,
          v_code is not null)
  on conflict (id) do nothing;
  if v_code is not null then
    update public.invites set used_count = used_count + 1 where code = v_code;
  end if;
  return new;
end $$;

-- 管理員才能看／建邀請連結
drop policy if exists "invites admin" on public.invites;
create policy "invites admin" on public.invites for all
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
grant select, insert, update, delete on public.invites to authenticated;

-- 不讓使用者自己改 profile（避免自己開動物／管理員權限）
drop policy if exists "profiles own update" on public.profiles;

-- 評論把關：匿名與一般會員只能 👤／分；動物單位只有動物會員能用
drop policy if exists "reviews insert" on public.reviews;
create policy "reviews insert" on public.reviews for insert
  with check (
    (is_anonymous and user_id is null and animal_emoji = '👤' and rating_unit = '分')
    or (not is_anonymous and user_id = auth.uid() and (
      (animal_emoji = '👤' and rating_unit = '分')
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.has_animal)
    ))
  );
