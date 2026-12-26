-- 邀請連結指定動物（2026-12-26）：管理員選好對方是什麼動物再邀請
alter table public.invites add column if not exists animal_emoji text;
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_code text := nullif(new.raw_user_meta_data->>'invite_code','');
declare v_animal text;
begin
  if v_code is not null then
    select animal_emoji into v_animal from public.invites where code = v_code;
  end if;
  insert into public.profiles (id, username, display_name, animal_emoji, has_animal, is_admin)
  values (new.id,
          new.raw_user_meta_data->>'username',
          coalesce(new.raw_user_meta_data->>'display_name',
                   new.raw_user_meta_data->>'username',
                   split_part(new.email,'@',1)),
          case when v_code is not null
               then coalesce(v_animal, new.raw_user_meta_data->>'animal_emoji','🐾')
               else '👤' end,
          v_code is not null,
          v_code is not null)
  on conflict (id) do nothing;
  if v_code is not null then
    update public.invites set used_count = used_count + 1 where code = v_code;
  end if;
  return new;
end $$;
