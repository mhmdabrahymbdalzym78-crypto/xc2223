-- ترقية صلاحيات المالك في قاعدة بيانات تعمل بالفعل.
-- شغّله في Supabase SQL Editor بعد schema.sql. هذا الملف قابل لإعادة التشغيل.

create table if not exists public.mutes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  muted_until timestamptz not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  check (char_length(reason) <= 500)
);

create table if not exists public.warnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  warned_by uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 2 and 500),
  created_at timestamptz not null default now()
);
alter table public.warnings add column if not exists read_at timestamptz;

create table if not exists public.presence_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen timestamptz not null default now()
);

create table if not exists public.moderation_actions (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id) on delete cascade,
  target_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 2 and 40),
  details text not null default '' check (char_length(details) <= 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  text text not null check (char_length(btrim(text)) between 2 and 500),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id) on delete cascade
);

create table if not exists public.message_reports (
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
create unique index if not exists message_reports_reporter_message
  on public.message_reports (reporter_id, message_id) where message_id is not null;

alter table public.mutes enable row level security;
alter table public.warnings enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.announcements enable row level security;
alter table public.message_reports enable row level security;
alter table public.presence_sessions enable row level security;
revoke all on public.mutes, public.warnings, public.moderation_actions,
  public.presence_sessions, public.announcements, public.message_reports from anon, authenticated;

drop policy if exists p_announcements_read on public.announcements;
create policy p_announcements_read on public.announcements for select to authenticated
  using (public.is_active());
grant select on public.announcements to authenticated;

create or replace function public.check_temporary_mute() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.mutes
             where user_id = new.sender_id and muted_until > now()) then
    raise exception 'temporarily_muted';
  end if;
  return new;
end $$;
drop trigger if exists trg_check_temporary_mute on public.messages;
create trigger trg_check_temporary_mute before insert on public.messages
for each row execute function public.check_temporary_mute();

create or replace function public.heartbeat() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'not_allowed'; end if;
  insert into public.presence_sessions (user_id, last_seen)
  values (auth.uid(), now())
  on conflict (user_id) do update set last_seen = now();
  delete from public.presence_sessions where last_seen < now() - interval '3 minutes';
end $$;

create or replace function public.leave_presence() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    delete from public.presence_sessions where user_id = auth.uid();
  end if;
end $$;

create or replace function public.online_users() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(user_id order by last_seen desc), array[]::uuid[])
  from public.presence_sessions
  where last_seen > now() - interval '90 seconds';
$$;

create or replace function public.my_warnings() returns json
language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(json_build_object(
    'id', id, 'reason', reason, 'created_at', created_at)
    order by created_at desc), '[]'::json)
  from public.warnings
  where user_id = auth.uid() and read_at is null;
$$;

create or replace function public.acknowledge_warning(warning_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.warnings set read_at = now()
  where id = warning_id and user_id = auth.uid();
end $$;

create or replace function public.admin_pin(mid uuid, state boolean) returns void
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

create or replace function public.admin_delete_user(target uuid) returns void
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

create or replace function public.admin_clear_room(rid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or not exists (select 1 from public.rooms where id = rid and kind = 'channel') then
    raise exception 'not_allowed';
  end if;
  delete from public.messages where room_id = rid;
  insert into public.moderation_actions (actor_id, action, details)
  values (auth.uid(), 'clear_room', 'Cleared public room ' || rid::text);
end $$;

create or replace function public.admin_mute(target uuid, minutes int, reason text default '') returns void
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

create or replace function public.admin_unmute(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  delete from public.mutes where user_id = target;
  insert into public.moderation_actions (actor_id, target_id, action, details)
  values (auth.uid(), target, 'unmute', 'Temporary mute removed');
end $$;

create or replace function public.admin_warn(target uuid, reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or char_length(btrim(coalesce(reason,''))) < 2
     or char_length(reason) > 500 then raise exception 'not_allowed'; end if;
  insert into public.warnings (user_id, warned_by, reason)
  values (target, auth.uid(), left(btrim(reason), 500));
  insert into public.moderation_actions (actor_id, target_id, action, details)
  values (auth.uid(), target, 'warn', left(btrim(reason), 500));
end $$;

create or replace function public.admin_delete_message(mid uuid) returns void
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

create or replace function public.admin_announce(text text) returns uuid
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

create or replace function public.create_message_report(mid uuid, reason text) returns uuid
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

create or replace function public.admin_reports() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  return coalesce((
    select json_agg(json_build_object(
      'id', r.id, 'status', r.status, 'reason', r.reason, 'room_id', r.room_id,
      'room_kind', rooms.kind, 'reporter', reporter.display_name, 'target', target.display_name,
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

create or replace function public.admin_resolve_report(report uuid, resolution text) returns void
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

create or replace function public.admin_delete_reported_message(report uuid) returns void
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

create or replace function public.admin_moderation_state() returns json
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
