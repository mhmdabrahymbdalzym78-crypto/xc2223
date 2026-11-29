-- NEXUS : قاعدة بيانات مؤمنة. شغّل الملف مرة واحدة في Supabase > SQL Editor (على مشروع جديد).

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 40),
  avatar_path text check (avatar_path is null or (avatar_path like id::text || '/%' and char_length(avatar_path) < 200)),
  created_at timestamptz not null default now()
);

-- المالك يُحدَّد هنا في السيرفر فقط، ولا يملك أي مستخدم صلاحية الكتابة في الجدول
create table public.app_admins (user_id uuid primary key references auth.users(id) on delete cascade);
create table public.bans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  banned_at timestamptz not null default now()
);
create table public.blocked_emails (email text primary key);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('channel','dm')),
  name text,
  description text,
  dm_a uuid references auth.users(id) on delete cascade,
  dm_b uuid references auth.users(id) on delete cascade,
  position int not null default 0,
  check ((kind = 'channel' and name is not null and dm_a is null and dm_b is null)
      or (kind = 'dm' and dm_a is not null and dm_b is not null and dm_a < dm_b)),
  unique (dm_a, dm_b)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  sender_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 2000),
  image_path text,
  reply_to uuid references public.messages(id) on delete set null,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  check (char_length(btrim(body)) > 0 or image_path is not null)
);
create index on public.messages (room_id, created_at desc);
create index on public.messages (sender_id, created_at desc);

create table public.reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('❤️','🔥','😂','👏','👍','👑')),
  primary key (message_id, user_id, emoji)
);

-- ===== دوال الصلاحيات =====
create function public.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null)
     and not exists (select 1 from public.bans b where b.user_id = auth.uid());
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_active() and exists (select 1 from public.app_admins a where a.user_id = auth.uid());
$$;

create function public.can_access_room(rid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_active() and exists (
    select 1 from public.rooms r where r.id = rid
      and (r.kind = 'channel' or auth.uid() in (r.dm_a, r.dm_b)));
$$;

create function public.can_access_topic(t text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if t = 'nexus:lobby' then return public.is_active(); end if;
  if t ~ '^room:[0-9a-f-]{36}$' then return public.can_access_room(substr(t, 6)::uuid); end if;
  return false;
end $$;

-- ===== إنشاء الملف الشخصي ومنع البريد المحذوف =====
create function public.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n text := btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));
begin
  if char_length(n) < 2 then n := 'عضو جديد'; end if;
  insert into public.profiles (id, display_name) values (new.id, left(n, 40));
  return new;
end $$;
create trigger trg_new_user after insert on auth.users for each row execute function public.on_new_user();

create function public.reject_blocked_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.blocked_emails where email = lower(new.email)) then
    raise exception 'signup not allowed';
  end if;
  return new;
end $$;
create trigger trg_blocked_email before insert or update of email on auth.users
for each row execute function public.reject_blocked_email();

-- ===== فحص الرسائل: وقت من السيرفر + منع الإغراق + سلامة الرد والصورة =====
create function public.check_message() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  new.pinned := false;
  perform pg_advisory_xact_lock(hashtext(new.sender_id::text));
  if (select count(*) from public.messages
      where sender_id = new.sender_id and created_at > now() - interval '10 seconds') >= 8 then
    raise exception 'rate_limit';
  end if;
  if new.reply_to is not null and not exists
     (select 1 from public.messages where id = new.reply_to and room_id = new.room_id) then
    raise exception 'bad_reply';
  end if;
  if new.image_path is not null and new.image_path !~
     ('^' || new.room_id || '/' || new.sender_id || '/[0-9a-f-]{36}\.webp$') then
    raise exception 'bad_image';
  end if;
  return new;
end $$;
create trigger trg_check_message before insert on public.messages
for each row execute function public.check_message();

-- الحد على المنصة كلها: 100 رسالة نصية و40 صورة (الرسائل المثبتة مستثناة)
create function public.enforce_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727274);
  delete from public.messages where id in (
    select id from public.messages where not pinned and image_path is null
    order by created_at desc, id offset 100);
  delete from public.messages where id in (
    select id from public.messages where not pinned and image_path is not null
    order by created_at desc, id offset 40);
  return null;
end $$;
create trigger trg_limits after insert on public.messages
for each statement execute function public.enforce_limits();

-- ===== عمليات يستدعيها التطبيق =====
create function public.start_dm(other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare a uuid; b uuid; rid uuid;
begin
  if not public.is_active() or other = auth.uid()
     or not exists (select 1 from public.profiles where id = other) then
    raise exception 'not_allowed';
  end if;
  a := least(auth.uid(), other); b := greatest(auth.uid(), other);
  insert into public.rooms (kind, dm_a, dm_b) values ('dm', a, b) on conflict (dm_a, dm_b) do nothing;
  select id into rid from public.rooms where dm_a = a and dm_b = b;
  return rid;
end $$;

create function public.admin_pin(mid uuid, state boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  select m.room_id into rid from public.messages m join public.rooms r on r.id = m.room_id
   where m.id = mid and r.kind = 'channel';
  if rid is null then raise exception 'not_allowed'; end if;
  update public.messages set pinned = false where room_id = rid and pinned;
  update public.messages set pinned = state where id = mid;
end $$;

create function public.admin_set_ban(target uuid, state boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or exists (select 1 from public.app_admins where user_id = target) then
    raise exception 'not_allowed';
  end if;
  if state then insert into public.bans (user_id) values (target) on conflict do nothing;
  else delete from public.bans where user_id = target; end if;
end $$;

create function public.admin_delete_user(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or exists (select 1 from public.app_admins where user_id = target) then
    raise exception 'not_allowed';
  end if;
  insert into public.blocked_emails
    select lower(email) from auth.users where id = target and email is not null on conflict do nothing;
  delete from auth.users where id = target;
end $$;

create function public.admin_clear_room(rid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or not exists (select 1 from public.rooms where id = rid and kind = 'channel') then
    raise exception 'not_allowed';
  end if;
  delete from public.messages where room_id = rid;
end $$;

-- ===== المالك: يأخذ الصلاحية تلقائيًا بعد تأكيد بريده =====
create function public.grant_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if lower(new.email) = 'mhmdabrahymbdalzym78@gmail.com' and new.email_confirmed_at is not null then
    insert into public.app_admins (user_id) values (new.id) on conflict do nothing;
  else
    delete from public.app_admins where user_id = new.id;
  end if;
  return null;
end $$;
-- اسم الـ trigger يأتي أبجديًا بعد trg_new_user
create trigger trg_owner after insert or update of email, email_confirmed_at on auth.users
for each row execute function public.grant_owner();
-- لو كان الحساب مسجلًا من قبل
insert into public.app_admins select id from auth.users
  where lower(email) = 'mhmdabrahymbdalzym78@gmail.com' and email_confirmed_at is not null
  on conflict do nothing;

create function public.admin_stats() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  return json_build_object(
    'texts', (select count(*) from public.messages where image_path is null),
    'images', (select count(*) from public.messages where image_path is not null),
    'bytes', (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects));
end $$;

-- ملفات لم تعد مرتبطة بأي رسالة أو ملف شخصي (تستدعيها دالة التنظيف فقط)
create function public.orphan_files() returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
  where o.created_at < now() - interval '2 minutes' and (
    (o.bucket_id = 'chat-images' and not exists (select 1 from public.messages m where m.image_path = o.name))
    or (o.bucket_id = 'avatars' and not exists (select 1 from public.profiles p where p.avatar_path = o.name)))
  limit 500;
$$;

-- يمنع أي عضو من إغراق مساحة التخزين
create function public.upload_allowed(b text) returns boolean
language sql volatile security definer set search_path = '' as $$
  select public.is_active() and (select count(*) from storage.objects o
    where o.bucket_id = b and split_part(o.name, '/', case when b = 'avatars' then 1 else 2 end) = auth.uid()::text)
    < (case when b = 'avatars' then 3 else 45 end);
$$;

-- ===== الصلاحيات: نسحب كل شيء ثم نمنح الأعمدة المطلوبة فقط =====
revoke all on public.profiles, public.app_admins, public.bans, public.blocked_emails,
  public.rooms, public.messages, public.reactions from anon, authenticated;

grant select on public.profiles, public.rooms, public.messages, public.reactions, public.bans to authenticated;
grant update (display_name, avatar_path) on public.profiles to authenticated;
grant insert (room_id, body, image_path, reply_to) on public.messages to authenticated;
grant delete on public.messages to authenticated;
grant insert (message_id, emoji) on public.reactions to authenticated;
grant delete on public.reactions to authenticated;

alter table public.profiles enable row level security;
alter table public.app_admins enable row level security;
alter table public.bans enable row level security;
alter table public.blocked_emails enable row level security;
alter table public.rooms enable row level security;
alter table public.messages enable row level security;
alter table public.reactions enable row level security;

create policy p_profiles_read on public.profiles for select to authenticated using (public.is_active());
create policy p_profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() and public.is_active()) with check (id = auth.uid());
create policy p_bans_read on public.bans for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy p_rooms_read on public.rooms for select to authenticated
  using (public.is_active() and (kind = 'channel' or auth.uid() in (dm_a, dm_b)));
create policy p_msg_read on public.messages for select to authenticated using (public.can_access_room(room_id));
create policy p_msg_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_access_room(room_id));
create policy p_msg_delete on public.messages for delete to authenticated
  using (public.can_access_room(room_id) and (sender_id = auth.uid()
     or (public.is_admin() and exists (select 1 from public.rooms r where r.id = room_id and r.kind = 'channel'))));
create policy p_react_read on public.reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id));
create policy p_react_insert on public.reactions for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id));
create policy p_react_delete on public.reactions for delete to authenticated
  using (user_id = auth.uid() and public.is_active());

revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_active(), public.is_admin(), public.can_access_room(uuid),
  public.can_access_topic(text), public.start_dm(uuid), public.admin_pin(uuid, boolean),
  public.admin_set_ban(uuid, boolean), public.admin_delete_user(uuid), public.admin_clear_room(uuid),
  public.admin_stats(), public.upload_allowed(text)
  to authenticated;
grant execute on function public.orphan_files() to service_role;

-- ===== الغرفة العامة (الوحيدة) =====
insert into public.rooms (kind, name, description, position) values
 ('channel','الغرفة العامة','مساحة النقاش المفتوحة لكل الأعضاء',1);

-- ===== التخزين =====
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('avatars','avatars', true, 153600, array['image/webp']),
 ('chat-images','chat-images', false, 409600, array['image/webp']);

create policy s_avatar_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text and public.upload_allowed('avatars'));
create policy s_avatar_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy s_avatar_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy s_chat_read on storage.objects for select to authenticated
  using (bucket_id = 'chat-images' and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_chat_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-images' and (storage.foldername(name))[2] = auth.uid()::text
    and public.upload_allowed('chat-images')
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_chat_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-images' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin())
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));

-- ===== التحديث الفوري + تأمين قنوات الحضور والكتابة =====
alter publication supabase_realtime add table public.messages, public.reactions;
create policy rt_read on realtime.messages for select to authenticated
  using (public.can_access_topic(realtime.topic()));
create policy rt_write on realtime.messages for insert to authenticated
  with check (public.can_access_topic(realtime.topic()));

