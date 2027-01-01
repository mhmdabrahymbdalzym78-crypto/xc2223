// Edge Function: send-push
// يُستدعى من Database Webhook على إدراج صف جديد في جدول messages.
// لو الرسالة في محادثة خاصة (dm)، يبعت إشعار Web Push حقيقي للطرف الآخر
// حتى لو الموقع مقفول تمامًا عنده.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';

Deno.serve(async (req) => {
  try {
    // حماية بسيطة: الويب هوك لازم يبعت نفس السر المتفق عليه في هيدر مخصص
    const expected = Deno.env.get('PUSH_WEBHOOK_SECRET');
    if (expected && req.headers.get('x-webhook-secret') !== expected) {
      return new Response('unauthorized', { status: 401 });
    }

    const payload = await req.json().catch(() => null);
    const m = payload?.record;
    if (!m?.room_id || !m?.sender_id) return new Response('ignored', { status: 200 });

    const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
    const dbSecret = keys ? JSON.parse(keys).default : Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const db = createClient(Deno.env.get('SUPABASE_URL')!, dbSecret);

    const { data: room } = await db.from('rooms').select('id, kind, dm_a, dm_b').eq('id', m.room_id).single();
    if (!room || room.kind !== 'dm') return new Response('not_dm', { status: 200 });

    const target = room.dm_a === m.sender_id ? room.dm_b : room.dm_a;
    if (!target) return new Response('no_target', { status: 200 });

    const { data: subs } = await db.from('push_subscriptions').select('endpoint, p256dh, auth_key').eq('user_id', target);
    if (!subs?.length) return new Response('no_subs', { status: 200 });

    const { data: sender } = await db.from('profiles').select('display_name').eq('id', m.sender_id).single();
    const body = (m.body || '').trim()
      || (m.image_path ? 'صورة' : m.video_path ? 'فيديو' : m.audio_path ? 'رسالة صوتية' : m.file_path ? 'ملف' : 'رسالة جديدة');

    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
    if (!vapidPublic || !vapidPrivate) return new Response('not_configured', { status: 500 });

    webpush.setVapidDetails(
      Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com',
      vapidPublic,
      vapidPrivate,
    );

    const payloadStr = JSON.stringify({
      title: sender?.display_name || 'رسالة خاصة جديدة',
      body,
      room_id: room.id,
    });

    await Promise.all(subs.map(async (s: { endpoint: string; p256dh: string; auth_key: string }) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } },
          payloadStr,
        );
      } catch (e) {
        const code = (e as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) {
          await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
        }
      }
    }));

    return new Response('ok', { status: 200 });
  } catch (e) {
    return new Response('failed: ' + String(e), { status: 500 });
  }
});
