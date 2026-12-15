-- NEXUS : ترحيل الرسائل الصوتية.
-- شغّله مرة واحدة في Supabase > SQL Editor على قاعدة البيانات الحالية (بعد schema.sql).
-- آمن لإعادة التشغيل. لا يمس الرسائل والمستخدمين الحاليين.

-- ===== 1) أعمدة الرسالة الصوتية =====
alter table public.messages
  add column if not exists audio_path text,
  add column if not exists audio_ms int;

-- شرط المحتوى القديم لا يعرف الصوت؛ نستبدله بشرط يقبل نصًا أو صورة أو صوتًا (واحدًا فقط من الأخيرين)
alter table public.messages drop constraint if exists messages_check;
alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages drop constraint if exists messages_audio_shape;
alter table public.messages add constraint messages_has_content
  check (char_length(btrim(body)) > 0 or image_path is not null or audio_path is not null);
alter table public.messages add constraint messages_audio_shape
  check ((audio_path is null and audio_ms is null)
      or (audio_path is not null and image_path is null and audio_ms between 500 and 125000));

grant insert (audio_path, audio_ms) on public.messages to authenticated;

-- ===== 2) فحص الرسالة: نفس القديم + سلامة مسار الصوت =====
create or replace function public.check_message() returns trigger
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
  if new.audio_path is not null and new.audio_path !~
     ('^' || new.room_id || '/' || new.sender_id || '/[0-9a-f-]{36}\.(webm|ogg|m4a)$') then
    raise exception 'bad_audio';
  end if;
  return new;
end $$;

-- ===== 3) الحدود: 100 رسالة نصية، 40 صورة، 40 رسالة صوتية (المثبّتة مستثناة) =====
create or replace function public.enforce_limits() returns trigger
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

-- ===== 4) إحصائيات المالك =====
create or replace function public.admin_stats() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  return json_build_object(
    'texts', (select count(*) from public.messages where image_path is null and audio_path is null),
    'images', (select count(*) from public.messages where image_path is not null),
    'voices', (select count(*) from public.messages where audio_path is not null),
    'bytes', (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects));
end $$;

-- ===== 5) الملفات اليتيمة تشمل الصوتيات =====
create or replace function public.orphan_files() returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
  where o.created_at < now() - interval '2 minutes' and (
    (o.bucket_id = 'chat-images' and not exists (select 1 from public.messages m where m.image_path = o.name))
    or (o.bucket_id = 'chat-audio' and not exists (select 1 from public.messages m where m.audio_path = o.name))
    or (o.bucket_id = 'avatars' and not exists (select 1 from public.profiles p where p.avatar_path = o.name)))
  limit 500;
$$;

-- ===== 6) التخزين: bucket خاص للصوتيات (حتى 600 كيلوبايت للملف) =====
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('chat-audio', 'chat-audio', false, 600000, array['audio/webm','audio/ogg','audio/mp4'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types, public = false;

drop policy if exists s_audio_read on storage.objects;
drop policy if exists s_audio_insert on storage.objects;
drop policy if exists s_audio_delete on storage.objects;

create policy s_audio_read on storage.objects for select to authenticated
  using (bucket_id = 'chat-audio' and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_audio_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-audio' and (storage.foldername(name))[2] = auth.uid()::text
    and public.upload_allowed('chat-audio')
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_audio_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-audio' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin())
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));
