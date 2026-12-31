-- ترقية عرض البلاغات الآلية في قاعدة بيانات تعمل بالفعل.
-- شغّله في Supabase SQL Editor بعد schema.sql. هذا الملف قابل لإعادة التشغيل.
-- لا يُنشئ جداول جديدة: البلاغ الآلي يُسجَّل في message_reports الموجودة أصلًا
-- (reporter_id = null) عبر Edge Function باسم "moderate". هذا التغيير فقط
-- يجعل اسم المُبلِّغ يظهر "كشف آلي" بدل أن يكون فارغًا في لوحة المشرف.

create or replace function public.admin_reports() returns json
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
