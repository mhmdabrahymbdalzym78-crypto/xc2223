-- إعداد إشعارات Push الحقيقية (تظهر حتى لو الموقع مقفول تمامًا).
-- شغّله في Supabase SQL Editor مرة واحدة. هذا الملف قابل لإعادة التشغيل.

create table if not exists public.push_subscriptions (
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text primary key,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists p_push_insert on public.push_subscriptions;
drop policy if exists p_push_select on public.push_subscriptions;
drop policy if exists p_push_update on public.push_subscriptions;
drop policy if exists p_push_delete on public.push_subscriptions;

create policy p_push_insert on public.push_subscriptions for insert to authenticated
  with check (user_id = auth.uid());
create policy p_push_select on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());
create policy p_push_update on public.push_subscriptions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy p_push_delete on public.push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.push_subscriptions from anon;
grant select, insert, delete on public.push_subscriptions to authenticated;
grant update (p256dh, auth_key, created_at) on public.push_subscriptions to authenticated;
