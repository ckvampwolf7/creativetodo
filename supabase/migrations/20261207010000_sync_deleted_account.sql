-- 삭제된 계정의 요청 거부 (명세 6.1).
-- 계정을 지워도 이미 받은 로그인 토큰은 만료 전까지 유효하다. 그래서 다른 기기가 계정 삭제를 알아채지 못하고
-- 계속 ‘동기화됨’으로 보였다. 주고받을 때마다 계정이 있는지 확인하고, 없으면 인증 오류(28000)를 돌려준다.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- auth.users 는 authenticated 가 읽을 수 없으므로 소유자 권한으로 본인 계정의 존재만 확인한다 (API 로 노출되지 않는 스키마).
create or replace function private.account_exists()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from auth.users u where u.id = auth.uid());
$$;

revoke all on function private.account_exists() from public, anon;
grant execute on function private.account_exists() to authenticated;

create or replace function public.push_txs(p_device text, p_txs jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  head bigint;
  item jsonb;
  inserted int := 0;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not private.account_exists() then
    raise exception 'account deleted' using errcode = '28000';
  end if;
  if jsonb_typeof(p_txs) <> 'array' or jsonb_array_length(p_txs) > 200 then
    raise exception 'bad batch' using errcode = '22023';
  end if;
  insert into public.sync_head (user_id) values (uid) on conflict (user_id) do nothing;
  select h.seq into head from public.sync_head h where h.user_id = uid for update;
  for item in select * from jsonb_array_elements(p_txs) loop
    if exists (select 1 from public.sync_tx t where t.user_id = uid and t.tx_id = item->>'tx_id') then
      continue;
    end if;
    head := head + 1;
    insert into public.sync_tx (user_id, seq, tx_id, device_id, ops)
    values (uid, head, item->>'tx_id', p_device, item->'ops');
    inserted := inserted + 1;
  end loop;
  update public.sync_head h set seq = head where h.user_id = uid;
  return jsonb_build_object('head', head, 'inserted', inserted, 'now', (extract(epoch from clock_timestamp()) * 1000)::bigint);
end;
$$;

drop function if exists public.pull_txs(bigint, int);
create function public.pull_txs(p_since bigint, p_limit int default 500)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not private.account_exists() then
    raise exception 'account deleted' using errcode = '28000';
  end if;
  return jsonb_build_object(
    'now', (extract(epoch from clock_timestamp()) * 1000)::bigint,
    'head', coalesce((select h.seq from public.sync_head h where h.user_id = auth.uid()), 0),
    'txs', coalesce((
      select jsonb_agg(jsonb_build_object('seq', t.seq, 'tx_id', t.tx_id, 'device_id', t.device_id, 'ops', t.ops) order by t.seq)
      from (
        select * from public.sync_tx t
        where t.user_id = auth.uid() and t.seq > p_since
        order by t.seq
        limit least(greatest(p_limit, 1), 1000)
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.push_txs(text, jsonb) from public, anon;
revoke all on function public.pull_txs(bigint, int) from public, anon;
grant execute on function public.push_txs(text, jsonb) to authenticated;
grant execute on function public.pull_txs(bigint, int) to authenticated;
