-- ============================================================
-- دعم إرسال الفيديوهات وأي نوع ملف (حتى 80 ميجابايت للملف)
-- شغّل هذا الملف كاملاً في Supabase SQL Editor مرة واحدة.
-- ============================================================

-- 1) أعمدة جديدة على جدول الرسائل
alter table public.messages
  add column if not exists video_path text,
  add column if not exists file_path text,
  add column if not exists file_name text,
  add column if not exists file_size bigint;

-- 2) إزالة القيود القديمة التي تذكر audio_path (أسماؤها مولّدة تلقائيًا
-- ولا نعرفها مسبقًا، فنبحث عنها ديناميكيًا) لنستبدلها بقيود أعم تغطي
-- الأنواع الأربعة كلها (صورة / صوت / فيديو / ملف)
do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
    where conrelid = 'public.messages'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%audio_path%'
  loop
    execute format('alter table public.messages drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages drop constraint if exists messages_one_attachment;
alter table public.messages drop constraint if exists messages_audio_shape;
alter table public.messages drop constraint if exists messages_attach_name;

alter table public.messages
  add constraint messages_has_content check (
    char_length(btrim(body)) > 0 or image_path is not null or audio_path is not null
    or video_path is not null or file_path is not null),
  add constraint messages_one_attachment check (
    (case when image_path is not null then 1 else 0 end
   + case when audio_path is not null then 1 else 0 end
   + case when video_path is not null then 1 else 0 end
   + case when file_path is not null then 1 else 0 end) <= 1),
  add constraint messages_audio_shape check (
    (audio_path is null and audio_ms is null) or (audio_path is not null and audio_ms between 500 and 125000)),
  add constraint messages_attach_name check (
    (file_path is null and video_path is null) = (file_name is null));

-- 3) تحديث فحص الرسالة عند الإدخال: نضيف فحص مسار الفيديو والملف
-- (بقية الدالة كما هي بدون أي تغيير في الشروط القديمة)
create or replace function public.check_message() returns trigger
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
  if new.video_path is not null and new.video_path !~
     ('^' || new.room_id || '/' || new.sender_id || '/[0-9a-f-]{36}\.(mp4|webm|mov|m4v)$') then
    raise exception 'bad_video';
  end if;
  if new.file_path is not null and new.file_path !~
     ('^' || new.room_id || '/' || new.sender_id || '/[0-9a-f-]{36}\.[a-z0-9]{1,10}$') then
    raise exception 'bad_file';
  end if;
  return new;
end $$;

-- 4) الحد على المنصة: نضيف 40 فيديو و40 ملفًا (نفس حد الصور والصوتيات)
create or replace function public.enforce_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727274);
  delete from public.messages where id in (
    select id from public.messages
    where not pinned and image_path is null and audio_path is null and video_path is null and file_path is null
    order by created_at desc, id offset 100);
  delete from public.messages where id in (
    select id from public.messages where not pinned and image_path is not null
    order by created_at desc, id offset 40);
  delete from public.messages where id in (
    select id from public.messages where not pinned and audio_path is not null
    order by created_at desc, id offset 40);
  delete from public.messages where id in (
    select id from public.messages where not pinned and video_path is not null
    order by created_at desc, id offset 40);
  delete from public.messages where id in (
    select id from public.messages where not pinned and file_path is not null
    order by created_at desc, id offset 40);
  return null;
end $$;

-- 5) إحصائيات المالك: نضيف عدّاد الفيديوهات والملفات
create or replace function public.admin_stats() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  return json_build_object(
    'texts', (select count(*) from public.messages
      where image_path is null and audio_path is null and video_path is null and file_path is null),
    'images', (select count(*) from public.messages where image_path is not null),
    'voices', (select count(*) from public.messages where audio_path is not null),
    'videos', (select count(*) from public.messages where video_path is not null),
    'files', (select count(*) from public.messages where file_path is not null),
    'bytes', (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects));
end $$;

-- 6) تنظيف الملفات اليتيمة: نضيف bucket الفيديو والملفات
create or replace function public.orphan_files() returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
  where o.created_at < now() - interval '2 minutes' and (
    (o.bucket_id = 'chat-images' and not exists (select 1 from public.messages m where m.image_path = o.name))
    or (o.bucket_id = 'chat-audio' and not exists (select 1 from public.messages m where m.audio_path = o.name))
    or (o.bucket_id = 'chat-videos' and not exists (select 1 from public.messages m where m.video_path = o.name))
    or (o.bucket_id = 'chat-files' and not exists (select 1 from public.messages m where m.file_path = o.name))
    or (o.bucket_id = 'avatars' and not exists (select 1 from public.profiles p where p.avatar_path = o.name)))
  limit 500;
$$;

-- 7) صلاحية الإدراج: الأعمدة الجديدة
grant insert (room_id, body, image_path, audio_path, audio_ms, video_path, file_path, file_name, file_size, reply_to)
  on public.messages to authenticated;

-- 8) حاويتا تخزين جديدتان: الفيديو (أنواع فيديو فقط) والملفات (أي نوع)،
-- بحد أقصى 80 ميجابايت للملف الواحد في الاثنتين
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
 ('chat-videos','chat-videos', false, 83886080, array['video/mp4','video/webm','video/quicktime']),
 ('chat-files','chat-files', false, 83886080, null)
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists s_video_read on storage.objects;
drop policy if exists s_video_insert on storage.objects;
drop policy if exists s_video_delete on storage.objects;
drop policy if exists s_files_read on storage.objects;
drop policy if exists s_files_insert on storage.objects;
drop policy if exists s_files_delete on storage.objects;

create policy s_video_read on storage.objects for select to authenticated
  using (bucket_id = 'chat-videos' and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_video_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-videos' and (storage.foldername(name))[2] = auth.uid()::text
    and public.upload_allowed('chat-videos')
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_video_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-videos' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin())
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));

create policy s_files_read on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and (storage.foldername(name))[2] = auth.uid()::text
    and public.upload_allowed('chat-files')
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));
create policy s_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin())
    and public.can_access_topic('room:' || (storage.foldername(name))[1]));
