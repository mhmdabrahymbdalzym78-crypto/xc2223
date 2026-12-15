// تمسح من التخزين الملفات التي لم يعد لها رسالة. لا تستقبل أي مدخلات من المستخدم.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  const secret = keys ? JSON.parse(keys).default : Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const db = createClient(Deno.env.get('SUPABASE_URL')!, secret);

  // المستدعي يجب أن يكون عضوًا مسجلًا
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
  const { data: auth } = await db.auth.getUser(token);
  if (!auth.user) return new Response('unauthorized', { status: 401, headers: cors });

  const { data, error } = await db.rpc('orphan_files');
  if (error) return new Response('failed', { status: 500, headers: cors });
  let removed = 0;
  for (const bucket of ['chat-images', 'chat-audio', 'avatars']) {
    const paths = data.filter((f: { bucket: string }) => f.bucket === bucket).map((f: { path: string }) => f.path);
    if (!paths.length) continue;
    const res = await db.storage.from(bucket).remove(paths);
    if (res.error) return new Response('failed', { status: 500, headers: cors });
    removed += paths.length;
  }
  return new Response(JSON.stringify({ removed }), { headers: { ...cors, 'Content-Type': 'application/json' } });
});
