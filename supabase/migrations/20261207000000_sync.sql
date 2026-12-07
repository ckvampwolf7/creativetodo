-- creativetodo 동기화 (명세 6장)
-- 사용자별로 변경 묶음(트랜잭션)을 순서대로 쌓는 기록. 한 묶음이 한 행이므로 다른 기기에도 한 번에 적용된다.
-- 병합·충돌 처리는 각 기기의 순수 함수가 하고, 서버는 순서와 서버 시각만 정한다.

create table public.sync_head (
  user_id uuid primary key references auth.users (id) on delete cascade,
  seq bigint not null default 0
);

create table public.sync_tx (
  user_id uuid not null references auth.users (id) on delete cascade,
  seq bigint not null,
  tx_id text not null,
  device_id text not null,
  ops jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, seq),
  unique (user_id, tx_id),
  constraint ops_is_array check (jsonb_typeof(ops) = 'array'),
  constraint ids_short check (char_length(tx_id) <= 64 and char_length(device_id) <= 64)
);

alter table public.sync_head enable row level security;
alter table public.sync_tx enable row level security;

-- 본인 데이터만 읽고 쓴다 (명세 6.4). 행을 바꾸거나 지우는 정책은 두지 않는다 (계정 삭제는 서버 함수가 한다).
create policy "own head select" on public.sync_head for select to authenticated using (user_id = (select auth.uid()));
create policy "own head insert" on public.sync_head for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own head update" on public.sync_head for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own tx select" on public.sync_tx for select to authenticated using (user_id = (select auth.uid()));
create policy "own tx insert" on public.sync_tx for insert to authenticated with check (user_id = (select auth.uid()));

-- Supabase 기본 권한(모든 권한)을 먼저 거두고 필요한 것만 준다.
revoke all on public.sync_head, public.sync_tx from anon, authenticated;
grant select, insert, update on public.sync_head to authenticated;
grant select, insert on public.sync_tx to authenticated;

/**
 * 변경 묶음 올리기. p_txs = [{ "tx_id": "...", "ops": [...] }, ...]
 * 사용자별 순번 행을 잠가 순서를 하나로 정한다 (커밋 순서 = 순번 순서). 같은 tx_id 는 한 번만 저장한다 (재전송 안전).
 */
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

/** 내려받기: since 이후의 묶음을 순서대로. 서버 시각도 함께 돌려준다 (기기 시계 보정용). */
create or replace function public.pull_txs(p_since bigint, p_limit int default 500)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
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
$$;

revoke all on function public.push_txs(text, jsonb) from public, anon;
revoke all on function public.pull_txs(bigint, int) from public, anon;
grant execute on function public.push_txs(text, jsonb) to authenticated;
grant execute on function public.pull_txs(bigint, int) to authenticated;

-- 새 묶음을 다른 기기에 바로 알린다 (Realtime, RLS 적용)
alter publication supabase_realtime add table public.sync_tx;
