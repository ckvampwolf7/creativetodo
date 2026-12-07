// 계정 삭제 (명세 6.1, 6.4). 관리자 권한이 필요하므로 서버에서만 처리한다.
// 요청한 사용자 본인의 계정만 지운다. 데이터 행은 auth.users 를 참조하는 on delete cascade 로 함께 지워진다.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'unauthorized' }, 401);

  // 요청자의 토큰으로 본인을 확인한다
  const anon = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
  const { data: who, error: whoErr } = await anon.auth.getUser(token);
  if (whoErr || !who.user) return json({ error: 'unauthorized' }, 401);

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const uid = who.user.id;
  // 데이터를 먼저 지우고 계정을 지운다 (계정 삭제의 cascade 로도 지워진다)
  const d1 = await admin.from('sync_tx').delete().eq('user_id', uid);
  const d2 = await admin.from('sync_head').delete().eq('user_id', uid);
  if (d1.error || d2.error) return json({ error: 'data' }, 500);
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) return json({ error: 'account' }, 500);
  return json({ ok: true });
});
