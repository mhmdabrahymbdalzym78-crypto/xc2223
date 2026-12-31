// Edge Function: moderate
// فحص آلي لصور وفيديوهات الرسائل عبر Sightengine، وتسجيل بلاغ تلقائي عند الاشتباه
// بدون حذف أو حظر تلقائي؛ المشرف وحده يقرر من لوحة البلاغات.
// يُستدعى من الواجهة بعد إرسال صورة أو فيديو بنجاح: sb.functions.invoke('moderate', { body: { message_id } })
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// نسبة الاحتمال (0 إلى 1) التي عندها يُسجَّل بلاغ تلقائي للمراجعة
const THRESHOLD = 0.5;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { message_id } = await req.json().catch(() => ({}));
    if (!message_id) return new Response('bad_request', { status: 400, headers: cors });

    const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
    const secret = keys ? JSON.parse(keys).default : Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const db = createClient(Deno.env.get('SUPABASE_URL')!, secret);

    // المستدعي يجب أن يكون عضوًا مسجلًا (نفس شرط دالة cleanup)
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: auth } = await db.auth.getUser(token);
    if (!auth.user) return new Response('unauthorized', { status: 401, headers: cors });

    const { data: m, error: mErr } = await db.from('messages')
      .select('id, room_id, sender_id, body, image_path, video_path, created_at')
      .eq('id', message_id).single();
    if (mErr || !m) return new Response('not_found', { status: 404, headers: cors });
    if (!m.image_path && !m.video_path) {
      return new Response(JSON.stringify({ skipped: true }), { headers: { ...cors, 'Content-Type': 'application/json' } });
    }

    const apiUser = Deno.env.get('SIGHTENGINE_API_USER');
    const apiSecret = Deno.env.get('SIGHTENGINE_API_SECRET');
    if (!apiUser || !apiSecret) return new Response('not_configured', { status: 500, headers: cors });

    const isImage = !!m.image_path;
    const bucket = isImage ? 'chat-images' : 'chat-videos';
    const path = isImage ? m.image_path : m.video_path;

    // رابط موقّت للملف الخاص حتى تقدر Sightengine تقرأه
    const { data: signed, error: sErr } = await db.storage.from(bucket).createSignedUrl(path, 120);
    if (sErr || !signed) return new Response('sign_failed', { status: 500, headers: cors });

    let maxScore = 0;
    try {
      if (isImage) {
        const u = new URL('https://api.sightengine.com/1.0/check.json');
        u.searchParams.set('models', 'nudity-2.1');
        u.searchParams.set('api_user', apiUser);
        u.searchParams.set('api_secret', apiSecret);
        u.searchParams.set('url', signed.signedUrl);
        const j = await (await fetch(u)).json();
        if (j.status !== 'success') return new Response('check_failed', { status: 502, headers: cors });
        const c = j.nudity || {};
        maxScore = Math.max(c.sexual_activity || 0, c.sexual_display || 0, c.erotica || 0);
      } else {
        // فحص الفيديو المتزامن (مناسب للمقاطع القصيرة، أقل من 80 ميجابايت هنا أصلًا)
        const u = new URL('https://api.sightengine.com/1.0/video/check-sync.json');
        u.searchParams.set('models', 'nudity-2.1');
        u.searchParams.set('api_user', apiUser);
        u.searchParams.set('api_secret', apiSecret);
        u.searchParams.set('stream_url', signed.signedUrl);
        u.searchParams.set('interval', '2');
        const j = await (await fetch(u)).json();
        if (j.status !== 'success') return new Response('check_failed', { status: 502, headers: cors });
        for (const f of j.data?.frames || []) {
          const c = f.nudity || {};
          maxScore = Math.max(maxScore, c.sexual_activity || 0, c.sexual_display || 0, c.erotica || 0);
        }
      }
    } catch {
      return new Response('check_failed', { status: 502, headers: cors });
    }

    const flagged = maxScore >= THRESHOLD;
    if (flagged) {
      await db.from('message_reports').insert({
        message_id: m.id,
        room_id: m.room_id,
        reporter_id: null, // بلاغ تلقائي، لا يوجد مُبلِّغ بشري
        target_id: m.sender_id,
        reason: `كشف آلي: ${isImage ? 'صورة' : 'فيديو'} باحتمال محتوى غير لائق ${Math.round(maxScore * 100)}%`,
        message_body: m.body || '',
        has_image: isImage,
        has_audio: false,
        message_created_at: m.created_at,
      });
    }

    return new Response(JSON.stringify({ flagged, score: maxScore }), { headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch {
    return new Response('failed', { status: 500, headers: cors });
  }
});
