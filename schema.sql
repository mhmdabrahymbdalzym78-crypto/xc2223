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
create table public.mutes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  muted_until timestamptz not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  check (char_length(reason) <= 500)
);
create table public.warnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  warned_by uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 2 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create table public.moderation_actions (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id) on delete cascade,
  target_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 2 and 40),
  details text not null default '' check (char_length(details) <= 1000),
  created_at timestamptz not null default now()
);
create table public.presence_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen timestamptz not null default now()
);
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  text text not null check (char_length(btrim(text)) between 2 and 500),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete cascade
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
  audio_path text,
  audio_ms int,
  reply_to uuid references public.messages(id) on delete set null,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  check (char_length(btrim(body)) > 0 or image_path is not null or audio_path is not null),
  check ((audio_path is null and audio_ms is null)
      or (audio_path is not null and image_path is null and audio_ms between 500 and 125000))
);
create index on public.messages (room_id, created_at desc);
create index on public.messages (sender_id, created_at desc);

create table public.reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('❤️','🔥','😂','👏','👍','👑')),
  primary key (message_id, user_id, emoji)
);

create table public.message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete set null,
  room_id uuid not null references public.rooms(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  target_id uuid references auth.users(id) on delete set null,
  reason text not null check (char_length(btrim(reason)) between 2 and 500),
  message_body text not null default '',
  has_image boolean not null default false,
  has_audio boolean not null default false,
  message_created_at timestamptz not null,
  status text not null default 'open' check (status in ('open','reviewed','dismissed')),
  created_at timestamptz not null default now()
);
create unique index message_reports_reporter_message
  on public.message_reports (reporter_id, message_id) where message_id is not null;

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

create function public.heartbeat() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'not_allowed'; end if;
  insert into public.presence_sessions (user_id, last_seen)
  values (auth.uid(), now())
  on conflict (user_id) do update set last_seen = now();
  delete from public.presence_sessions where last_seen < now() - interval '3 minutes';
end $$;

create function public.leave_presence() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    delete from public.presence_sessions where user_id = auth.uid();
  end if;
end $$;

create function public.online_users() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(user_id order by last_seen desc), array[]::uuid[])
  from public.presence_sessions
  where last_seen > now() - interval '90 seconds';
$$;

create function public.my_warnings() returns json
language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object(
    'id', id, 'reason', reason, 'created_at', created_at)
    order by created_at desc), '[]'::json)
  from public.warnings
  where user_id = auth.uid() and read_at is null;
$$;

create function public.acknowledge_warning(warning_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.warnings set read_at = now()
  where id = warning_id and user_id = auth.uid();
end $$;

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
  if exists (select 1 from public.mutes
             where user_id = new.sender_id and muted_until > now()) then
    raise exception 'temporarily_muted';
  end if;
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
  if new.audio_path is not null and new.audio_path !~
     ('^' || new.room_id || '/' || new.sender_id || '/[0-9a-f-]{36}\.(webm|ogg|m4a)$') then
    raise exception 'bad_audio';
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
    select id from public.messages where not pinned and image_path is null and audio_path is null
    order by created_at desc, id offset 100);
  delete from public.messages where id in (
    select id from public.messages where not pinned and image_path is not null
    order by created_at desc, id offset 40);
  delete from public.messages where id in (
    select id from public.messages where not pinned and audio_path is not null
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
  insert into public.moderation_actions (actor_id, target_id, action, details)
  select auth.uid(), sender_id, 'pin_message', case when state then 'Pinned ' else 'Unpinned ' end || mid::text
  from public.messages where id = mid;
end $$;

create function public.admin_set_ban(target uuid, state boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or exists (select 1 from public.app_admins where user_id = target) then
    raise exception 'not_allowed';
  end if;
  if state then insert into public.bans (user_id) values (target) on conflict do nothing;
  else delete from public.bans where user_id = target; end if;
  insert into public.moderation_actions (actor_id, target_id, action, details)
  values (auth.uid(), target, case when state then 'ban' else 'unban' end,
          case when state then 'Permanent ban' else 'Ban removed' end);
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
  insert into public.moderation_actions (actor_id, action, details)
  values (auth.uid(), 'delete_user', 'Deleted account ' || target::text || ' and blocked its email');
end $$;

create function public.admin_clear_room(rid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or not exists (select 1 from public.rooms where id = rid and kind = 'channel') then
    raise exception 'not_allowed';
  end if;
  delete from public.messages where room_id = rid;
  insert into public.moderation_actions (actor_id, action, details)
  values (auth.uid(), 'clear_room', 'Cleared public room ' || rid::text);
end $$;

create function public.create_message_report(mid uuid, reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare m public.messages%rowtype; rid uuid;
begin
  if not public.is_active() or char_length(btrim(coalesce(reason,''))) < 2
     or char_length(reason) > 500 then raise exception 'not_allowed'; end if;
  if (select count(*) from public.message_reports
      where reporter_id = auth.uid() and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'report_limit';
  end if;
  select * into m from public.messages where id = mid;
  if m.id is null or not public.can_access_room(m.room_id) or m.sender_id = auth.uid() then
    raise exception 'not_allowed';
  end if;
  insert into public.message_reports (
    message_id, room_id, reporter_id, target_id, reason, message_body,
    has_image, has_audio, message_created_at
  ) values (
    m.id, m.room_id, auth.uid(), m.sender_id, left(btrim(reason), 500),
    m.body, m.image_path is not null, coalesce(to_jsonb(m)->>'audio_path', '') <> '', m.created_at
  ) on conflict (reporter_id, message_id) where message_id is not null do nothing
  returning id into rid;
  if rid is null then
    select id into rid from public.message_reports
      where reporter_id = auth.uid() and message_id = mid;
  end if;
  return rid;
end $$;

create function public.admin_reports() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', r.id, 'status', r.status, 'reason', r.reason, 'room_id', r.room_id,
      'room_kind', rooms.kind, 'reporter', coalesce(reporter.display_name, 'كشف آلي'), 'target', target.display_name,
      'message_body', r.message_body, 'has_image', r.has_image, 'has_audio', r.has_audio,
      'message_created_at', r.message_created_at, 'created_at', r.created_at,
      'context', (
        select coalesce(json_agg(json_build_object(
          'sender', p.display_name, 'body', c.body, 'has_image', c.has_image,
          'has_audio', c.has_audio, 'created_at', c.created_at
        ) order by c.created_at), '[]'::json)
        from (
          select m.sender_id, m.body, m.created_at, m.image_path is not null as has_image,
            coalesce(to_jsonb(m)->>'audio_path', '') <> '' as has_audio
          from public.messages m
          where m.room_id = r.room_id
            and m.created_at between r.message_created_at - interval '5 minutes'
                                 and r.message_created_at + interval '5 minutes'
          order by abs(extract(epoch from (m.created_at - r.message_created_at))), m.created_at
          limit 11
        ) c
        left join public.profiles p on p.id = c.sender_id
      )
    ) order by r.created_at desc)
    from (select * from public.message_reports where status = 'open'
          order by created_at desc limit 50) r
    join public.rooms on rooms.id = r.room_id
    left join public.profiles reporter on reporter.id = r.reporter_id
    left join public.profiles target on target.id = r.target_id
  ), '[]'::json);
end $$;

create function public.admin_resolve_report(report uuid, resolution text) returns void
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if not public.is_admin() or resolution not in ('reviewed','dismissed') then
    raise exception 'not_allowed';
  end if;
  update public.message_reports set status = resolution
    where id = report and status = 'open' returning target_id into target;
  if not found then raise exception 'not_allowed'; end if;
  insert into public.moderation_actions (actor_id, target_id, action, details)
  values (auth.uid(), target, 'resolve_report', resolution || ': ' || report::text);
end $$;

create function public.admin_mute(target uuid, minutes int, reason text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or exists (select 1 from public.app_admins where user_id = target) then
    raise exception 'not_allowed';
  end if;
  if minutes <= 0 or minutes > 43200 or char_length(coalesce(reason,'')) > 500 then
    raise exception 'bad_mute';
  end if;
  insert into public.mutes (user_id, muted_until, reason)
  values (target, now() + make_interval(mins => minutes), left(reason, 500))
  on conflict (user_id) do update set muted_until = excluded.muted_until,
    reason = excluded.reason, created_at = now();
  insert into public.moderation_actions (actor_id, target_id, action, details)
  values (auth.uid(), target, 'mute', minutes::text || ' minute(s): ' || left(reason, 500));
end $$;

create function public.admin_unmute(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  delete from public.mutes where user_id = target;
  insert into public.moderation_actions (actor_id, target_id, action, details)
  values (auth.uid(), target, 'unmute', 'Temporary mute removed');
end $$;

create function public.admin_warn(target uuid, reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or char_length(btrim(coalesce(reason,''))) < 2
     or char_length(reason) > 500 then raise exception 'not_allowed'; end if;
  insert into public.warnings (user_id, warned_by, reason)
  values (target, auth.uid(), left(btrim(reason), 500));
  insert into public.moderation_actions (actor_id, target_id, action, details)
  values (auth.uid(), target, 'warn', left(btrim(reason), 500));
end $$;

create function public.admin_delete_message(mid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  select sender_id into target from public.messages m
   join public.rooms r on r.id = m.room_id
   where m.id = mid and r.kind = 'channel';
  if target is null then raise exception 'not_allowed'; end if;
  delete from public.messages where id = mid;
  insert into public.moderation_actions (actor_id, target_id, action, details)
  values (auth.uid(), target, 'delete_message', 'Message ID: ' || mid::text);
end $$;

create function public.admin_announce(text text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare aid uuid;
begin
  if not public.is_admin() or char_length(coalesce(text,'')) > 500 then raise exception 'not_allowed'; end if;
  delete from public.announcements;
  if char_length(btrim(text)) >= 2 then
    insert into public.announcements (text, created_by)
    values (left(btrim(text), 500), auth.uid()) returning id into aid;
  end if;
  insert into public.moderation_actions (actor_id, action, details)
  values (auth.uid(), 'announce', case when char_length(btrim(text)) >= 2 then left(btrim(text), 500) else 'Announcement removed' end);
  return aid;
end $$;

create function public.admin_delete_reported_message(report uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.message_reports%rowtype;
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  select * into r from public.message_reports where id = report and status = 'open';
  if r.id is null then raise exception 'not_allowed'; end if;
  if r.message_id is not null then
    delete from public.messages where id = r.message_id;
  end if;
  update public.message_reports set status = 'reviewed' where id = r.id;
  insert into public.moderation_actions (actor_id, target_id, action, details)
  values (auth.uid(), r.target_id, 'delete_reported_message', 'Deleted reported message: ' || r.id::text);
end $$;

create function public.admin_moderation_state() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  return json_build_object(
    'mutes', (select coalesce(json_agg(json_build_object(
      'user_id', user_id, 'muted_until', muted_until, 'reason', reason)), '[]'::json)
      from public.mutes where muted_until > now()),
    'warnings', (select coalesce(json_agg(json_build_object(
      'id', w.id, 'user_id', w.user_id, 'reason', w.reason, 'created_at', w.created_at)
      order by w.created_at desc), '[]'::json)
      from (select * from public.warnings order by created_at desc limit 100) w),
    'actions', (select coalesce(json_agg(json_build_object(
      'id', a.id, 'actor_id', a.actor_id, 'target_id', a.target_id, 'action', a.action,
      'details', a.details, 'created_at', a.created_at) order by a.created_at desc), '[]'::json)
      from (select * from public.moderation_actions order by created_at desc limit 100) a),
    'announcement', (select text from public.announcements order by created_at desc limit 1),
    'reports', public.admin_reports());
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
    'texts', (select count(*) from public.messages where image_path is null and audio_path is null),
    'images', (select count(*) from public.messages where image_path is not null),
    'voices', (select count(*) from public.messages where audio_path is not null),
    'bytes', (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects));
end $$;

-- ملفات لم تعد مرتبطة بأي رسالة أو ملف شخصي (تستدعيها دالة التنظيف فقط)
create function public.orphan_files() returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
  where o.created_at < now() - interval '2 minutes' and (
    (o.bucket_id = 'chat-images' and not exists (select 1 from public.messages m where m.image_path = o.name))
    or (o.bucket_id = 'chat-audio' and not exists (select 1 from public.messages m where m.audio_path = o.name))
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
revoke all on public.profiles, public.app_admins, public.bans, public.mutes, public.warnings,
  public.moderation_actions, public.presence_sessions, public.announcements, public.message_reports, public.blocked_emails,
  public.rooms, public.messages, public.reactions from anon, authenticated;

grant select on public.profiles, public.rooms, public.messages, public.reactions, public.bans,
  public.announcements to authenticated;
grant update (display_name, avatar_path) on public.profiles to authenticated;
grant insert (room_id, body, image_path, audio_path, audio_ms, reply_to) on public.messages to authenticated;
grant delete on public.messages to authenticated;
grant insert (message_id, emoji) on public.reactions to authenticated;
grant delete on public.reactions to authenticated;

alter table public.profiles enable row level security;
alter table public.app_admins enable row level security;
alter table public.bans enable row level security;
alter table public.mutes enable row level security;
alter table public.warnings enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.presence_sessions enable row level security;
alter table public.announcements enable row level security;
alter table public.message_reports enable row level security;
alter table public.blocked_emails enable row level security;
alter table public.rooms enable row level security;
alter table public.messages enable row level security;
alter table public.reactions enable row level security;

create policy p_profiles_read on public.profiles for select to authenticated using (public.is_active());
create policy p_profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() and public.is_active()) with check (id = auth.uid());
create policy p_bans_read on public.bans for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy p_announcements_read on public.announcements for select to authenticated
  using (public.is_active());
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
  public.admin_mute(uuid, integer, text), public.admin_unmute(uuid), public.admin_warn(uuid, text),
  public.admin_delete_message(uuid), public.admin_announce(text), public.admin_moderation_state(),
  public.create_message_report(uuid, text), public.admin_reports(), public.admin_resolve_report(uuid, text),
  public.admin_delete_reported_message(uuid),
  public.heartbeat(), public.leave_presence(), public.online_users(), public.my_warnings(), public.acknowledge_warning(uuid),
  public.admin_stats(), public.upload_allowed(text)
  to authenticated;
grant execute on function public.orphan_files() to service_role;

-- ===== الغرفة العامة (الوحيدة) =====
insert into public.rooms (kind, name, description, position) values
 ('channel','الغرفة العامة','مساحة النقاش المفتوحة لكل الأعضاء',1);

-- ===== التخزين =====
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('avatars','avatars', true, 153600, array['image/webp']),
 ('chat-images','chat-images', false, 409600, array['image/webp']),
 ('chat-audio','chat-audio', false, 600000, array['audio/webm','audio/ogg','audio/mp4']);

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

create policy s_audio_read on storage.objects for select to authenticated
  using (bucket_id = 'chat-audio' and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_audio_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-audio' and (storage.foldername(name))[2] = auth.uid()::text
    and public.upload_allowed('chat-audio')
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_audio_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-audio' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin())
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));

-- ===== التحديث الفوري + تأمين قنوات الحضور والكتابة =====
alter publication supabase_realtime add table public.messages, public.reactions;
create policy rt_read on realtime.messages for select to authenticated
  using (public.can_access_topic(realtime.topic()));
create policy rt_write on realtime.messages for insert to authenticated
  with check (public.can_access_topic(realtime.topic()));

