-- نظام العقوبات المحدد مسبقًا (بدون ذكاء اصطناعي): عقوبة بضغطة، تصعيد تلقائي
-- عند التكرار خلال 4 أيام، صفحة لكل عضو، رسالة للعضو المعاقب مع زرار اعتراض،
-- ولوحة بلاغات تتجمع فيها البلاغات على نفس الرسالة في قضية واحدة.
-- شغّله في Supabase SQL Editor مرة واحدة على مشروع nexus-chat. قابل لإعادة التشغيل.

-- ===== سجل المخالفات المؤكدة (يُستخدم لحساب التصعيد، ولا يُمسح عند انتهاء الكتم) =====
create table if not exists public.violations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category smallint not null check (category between 1 and 9),
  applied_seconds numeric not null check (applied_seconds > 0),
  reason text not null default '' check (char_length(reason) <= 500),
  report_id uuid references public.message_reports(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists violations_user_category on public.violations (user_id, category, created_at desc);

-- ===== اعتراضات العضو المعاقب =====
create table if not exists public.mute_appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mute_reason text not null default '',
  message text not null default '' check (char_length(message) <= 1000),
  status text not null default 'open' check (status in ('open','accepted','rejected')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists mute_appeals_one_open on public.mute_appeals (user_id) where status = 'open';

alter table public.violations enable row level security;
alter table public.mute_appeals enable row level security;

drop policy if exists v_admin_select on public.violations;
create policy v_admin_select on public.violations for select to authenticated using (public.is_admin());
drop policy if exists ma_own_select on public.mute_appeals;
create policy ma_own_select on public.mute_appeals for select to authenticated using (user_id = auth.uid() or public.is_admin());

revoke all on public.violations, public.mute_appeals from anon;
grant select on public.violations, public.mute_appeals to authenticated;
-- كل الكتابة تمر عبر دوال security definer أدناه، فلا نمنح insert/update/delete مباشرة

-- ===== تسمية المخالفات ومدتها الأساسية (المادة الرابعة) =====
create or replace function public.violation_label(cat smallint) returns text
language sql immutable set search_path = '' as $$
  select case cat
    when 1 then 'الرسائل المزعجة والإغراق المتعمد'
    when 2 then 'الإهانات والشتائم والتنمر'
    when 3 then 'نشر محتوى جنسي محظور'
    when 4 then 'التحرش والمضايقات المتكررة'
    when 5 then 'خطاب الكراهية والاستهداف التمييزي'
    when 6 then 'انتهاك خصوصية الأعضاء'
    when 7 then 'انتحال الهوية والاحتيال'
    when 8 then 'التهديد والتخويف'
    when 9 then 'الابتزاز ومحاولة الإكراه'
    else 'مخالفة غير مصنّفة'
  end;
$$;
create or replace function public.violation_base_seconds(cat smallint) returns numeric
language sql immutable set search_path = '' as $$
  select case cat
    when 1 then 300 when 2 then 600 when 3 then 600 when 4 then 1200 when 5 then 1200
    when 6 then 1800 when 7 then 1800 when 8 then 1800 when 9 then 3600 else 300
  end;
$$;

-- ===== عقوبة بضغطة: تحسب التصعيد تلقائيًا وتطبّق الكتم =====
create or replace function public.admin_apply_violation(target uuid, cat smallint, rid uuid default null)
returns table (applied_seconds numeric, is_repeat boolean)
language plpgsql security definer set search_path = '' as $$
declare
  last_seconds numeric;
  last_at timestamptz;
  secs numeric;
  repeat_flag boolean := false;
  capped boolean := false;
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  if cat is null or cat < 1 or cat > 9 then raise exception 'bad_category'; end if;
  if exists (select 1 from public.app_admins a where a.user_id = target and a.role = 'owner')
     and not public.is_owner() then
    raise exception 'not_allowed'; -- مشرف عادي لا يعاقب المالك
  end if;

  select v.applied_seconds, v.created_at into last_seconds, last_at
    from public.violations v where v.user_id = target and v.category = cat
    order by v.created_at desc limit 1;

  if last_at is not null and now() - last_at <= interval '4 days' then
    secs := last_seconds * 1.10; repeat_flag := true;
  else
    secs := public.violation_base_seconds(cat);
  end if;

  -- المادة التاسعة (3): الحد الأقصى لتقييد المالك 20 دقيقة مهما بلغت العقوبة
  if exists (select 1 from public.app_admins a where a.user_id = target and a.role = 'owner')
     and secs > 1200 then
    secs := 1200; capped := true;
  end if;

  insert into public.violations (user_id, category, applied_seconds, reason, report_id, created_by)
    values (target, cat, secs, public.violation_label(cat), rid, auth.uid());

  insert into public.mutes (user_id, muted_until, reason)
    values (target, now() + (secs || ' seconds')::interval, public.violation_label(cat))
    on conflict (user_id) do update set muted_until = excluded.muted_until, reason = excluded.reason, created_at = now();

  insert into public.moderation_actions (actor_id, target_id, action, details)
    values (auth.uid(), target, 'mute',
      public.violation_label(cat) || ' — ' || round(secs / 60, 2)::text || ' دقيقة'
      || case when repeat_flag then ' (تصعيد لتكرار المخالفة خلال 4 أيام)' else '' end
      || case when capped then ' (مُسقَّفة لحد المالك 20 دقيقة)' else '' end);

  return query select secs, repeat_flag;
end $$;

-- ===== ما يراه العضو المكتوم عن نفسه (السبب + المدة + إمكانية الاعتراض) =====
create or replace function public.my_mute() returns json
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.mutes where user_id = auth.uid() and muted_until > now())
    then (select json_build_object(
      'muted_until', muted_until, 'reason', reason,
      'has_open_appeal', exists (select 1 from public.mute_appeals where user_id = auth.uid() and status = 'open')
    ) from public.mutes where user_id = auth.uid())
    else null end;
$$;

create or replace function public.submit_mute_appeal(msg text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare current_reason text;
begin
  if not public.is_active() then raise exception 'not_allowed'; end if;
  if char_length(btrim(coalesce(msg,''))) > 1000 then raise exception 'too_long'; end if;
  select reason into current_reason from public.mutes where user_id = auth.uid() and muted_until > now();
  if current_reason is null then raise exception 'not_muted'; end if;
  if exists (select 1 from public.mute_appeals where user_id = auth.uid() and status = 'open') then
    raise exception 'already_has_open_appeal';
  end if;
  insert into public.mute_appeals (user_id, mute_reason, message) values (auth.uid(), current_reason, coalesce(btrim(msg), ''));
end $$;

create or replace function public.admin_appeals() returns json
language sql stable security definer set search_path = '' as $$
  select case when not public.is_admin() then '[]'::json else coalesce((
    select json_agg(json_build_object(
      'id', a.id, 'user_id', a.user_id, 'name', p.display_name,
      'mute_reason', a.mute_reason, 'message', a.message, 'created_at', a.created_at
    ) order by a.created_at asc)
    from public.mute_appeals a join public.profiles p on p.id = a.user_id
    where a.status = 'open'
  ), '[]'::json) end;
$$;

create or replace function public.admin_resolve_appeal(appeal uuid, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare target_user uuid;
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  select user_id into target_user from public.mute_appeals where id = appeal and status = 'open';
  if target_user is null then raise exception 'not_found'; end if;
  update public.mute_appeals set status = case when accept then 'accepted' else 'rejected' end, resolved_at = now()
    where id = appeal;
  if accept then
    delete from public.mutes where user_id = target_user;
    insert into public.moderation_actions (actor_id, target_id, action, details)
      values (auth.uid(), target_user, 'unmute', 'قُبل الاعتراض وأُلغي الكتم');
  end if;
end $$;

-- ===== صفحة العضو: تحذيراته، كتمه الحالي، مخالفاته، والبلاغات ضده في مكان واحد =====
create or replace function public.admin_member_detail(target uuid) returns json
language sql stable security definer set search_path = '' as $$
  select case when not public.is_admin() then null else json_build_object(
    'mute', (select json_build_object('muted_until', muted_until, 'reason', reason)
      from public.mutes where user_id = target and muted_until > now()),
    'warnings', (select coalesce(json_agg(json_build_object(
        'id', id, 'reason', reason, 'created_at', created_at, 'warned_by', warned_by
      ) order by created_at desc), '[]'::json) from public.warnings where user_id = target),
    'violations', (select coalesce(json_agg(json_build_object(
        'id', id, 'category', category, 'label', public.violation_label(category),
        'applied_seconds', applied_seconds, 'reason', reason, 'created_at', created_at
      ) order by created_at desc), '[]'::json) from public.violations where user_id = target),
    'reports', (select coalesce(json_agg(json_build_object(
        'id', id, 'reason', reason, 'status', status, 'created_at', created_at
      ) order by created_at desc), '[]'::json) from public.message_reports where target_id = target)
  ) end;
$$;

revoke all on function public.admin_apply_violation(uuid, smallint, uuid), public.my_mute(), public.submit_mute_appeal(text),
  public.admin_appeals(), public.admin_resolve_appeal(uuid, boolean), public.admin_member_detail(uuid),
  public.violation_label(smallint), public.violation_base_seconds(smallint) from public, anon;
grant execute on function public.admin_apply_violation(uuid, smallint, uuid), public.my_mute(), public.submit_mute_appeal(text),
  public.admin_appeals(), public.admin_resolve_appeal(uuid, boolean), public.admin_member_detail(uuid) to authenticated;
