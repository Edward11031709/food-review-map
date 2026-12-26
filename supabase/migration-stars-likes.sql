-- 一般會員星星評分＋按讚，評論需註冊（2026-12-26）
-- 一般註冊會員：1–5 星；動物會員：0.5／1 叫聲單位；所有人登入後可對評論按讚。
-- 貼到 Supabase Dashboard → SQL Editor → Run

-- 放寬評分範圍（動物 0.5/1、星星 1–5）
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.reviews'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%rating%'
  loop
    execute format('alter table public.reviews drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.reviews add constraint reviews_rating_check
  check (rating in (0.5, 1, 2, 3, 4, 5));

-- 評論必須註冊登入；一般會員只能星星，動物單位只有動物會員
drop policy if exists "reviews insert" on public.reviews;
create policy "reviews insert" on public.reviews for insert
  with check (
    not is_anonymous and user_id = auth.uid() and (
      (animal_emoji = '👤' and rating_unit = '星' and rating in (1,2,3,4,5))
      or (rating in (0.5,1) and rating_unit <> '星'
          and exists (select 1 from public.profiles p where p.id = auth.uid() and p.has_animal))
    )
  );

-- 按讚
create table if not exists public.review_likes (
  review_id uuid not null references public.reviews(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (review_id, user_id)
);
alter table public.review_likes enable row level security;
drop policy if exists "likes read" on public.review_likes;
create policy "likes read" on public.review_likes for select using (true);
drop policy if exists "likes insert" on public.review_likes;
create policy "likes insert" on public.review_likes for insert with check (user_id = auth.uid());
drop policy if exists "likes delete" on public.review_likes;
create policy "likes delete" on public.review_likes for delete using (user_id = auth.uid());
grant select on public.review_likes to anon, authenticated;
grant insert, delete on public.review_likes to authenticated;

-- 動物會員都是管理員（可產生動物邀請連結）
update public.profiles set is_admin = true where has_animal = true;
-- handle_new_user 改為：用邀請連結註冊時 has_animal 與 is_admin 同時為 true（見 migration 執行紀錄）
drop policy if exists "invites admin" on public.invites;
create policy "invites admin" on public.invites for all
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.has_animal)))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.is_admin or p.has_animal)));
