/** 서버와 주고받는 두 가지: 순번 뒤의 행 받기, 변경 올리기 (앱과 실서버 시험이 함께 쓴다) */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Remote, Row } from './engine';

export function makeRemote(c: SupabaseClient): Remote {
  return {
    async pull(since, limit) {
      const { data, error } = await c.from('harugyeol_records').select('kind,id,data,deleted,updated_at,seq').gt('seq', since).order('seq').limit(limit);
      if (error) throw error;
      return (data ?? []).map((r) => ({ ...r, updated_at: Number(r.updated_at), seq: Number(r.seq) })) as Row[];
    },
    async push(rows) {
      const { error } = await c.rpc('harugyeol_push', { p_rows: rows });
      if (error) throw error;
    },
  };
}

/** 처음 로그인할 때: 계정에 있는 사용자 항목 수 (카테고리·설정 문서는 세지 않는다) */
export async function countServerRecords(c: SupabaseClient): Promise<number> {
  const { count, error } = await c.from('harugyeol_records').select('id', { count: 'exact', head: true }).eq('deleted', false).neq('kind', 'doc');
  if (error) throw error;
  return count ?? 0;
}
