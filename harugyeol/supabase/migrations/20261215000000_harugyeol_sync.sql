-- 하루결 동기화: creativetodo Supabase 프로젝트(같은 로그인 계정)를 함께 쓴다. 하루·Clearday 와 같은 방식이다.
-- 항목 하나(할 일·템플릿·집중 기록, 또는 카테고리 목록·설정·진행 중 집중 같은 문서)가 한 행이다.
-- 더 늦게 바뀐 쪽(updated_at)이 이긴다. seq 는 서버가 매기는 변경 순번: 기기는 마지막으로 받은 순번 뒤의 행만 받아 간다.

create sequence public.harugyeol_seq;

create table public.harugyeol_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null,
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  updated_at bigint not null,
  seq bigint not null default nextval('public.harugyeol_seq'),
  primary key (user_id, kind, id),
  constraint harugyeol_kind check (kind in ('task', 'template', 'session', 'doc')),
  constraint harugyeol_id_short check (char_length(id) <= 64),
  -- 첨부 파일이 든 할 일도 들어가게 넉넉히 (사진은 앱이 줄여서 넣는다)
  constraint harugyeol_data_size check (data is null or octet_length(data::text) <= 4000000)
);
create index harugyeol_records_user_seq on public.harugyeol_records (user_id, seq);

alter table public.harugyeol_records enable row level security;
create policy "harugyeol own select" on public.harugyeol_records for select to authenticated using (user_id = (select auth.uid()));
create policy "harugyeol own insert" on public.harugyeol_records for insert to authenticated with check (user_id = (select auth.uid()));
create policy "harugyeol own update" on public.harugyeol_records for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.harugyeol_records from anon, authenticated;
grant select, insert, update on public.harugyeol_records to authenticated;
revoke all on sequence public.harugyeol_seq from anon, authenticated;
grant usage on sequence public.harugyeol_seq to authenticated;

/**
 * 변경 올리기. p_rows = [{ kind, id, data, deleted, updated_at }, ...]
 * 서버에 있는 것보다 오래된 변경은 무시한다 (늦게 바뀐 쪽이 이긴다). 같은 변경을 다시 보내도 안전하다.
 */
create or replace function public.harugyeol_push(p_rows jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'bad batch' using errcode = '22023';
  end if;
  insert into public.harugyeol_records as r (user_id, kind, id, data, deleted, updated_at)
  select auth.uid(), x->>'kind', x->>'id', case when coalesce((x->>'deleted')::boolean, false) then null else x->'data' end,
         coalesce((x->>'deleted')::boolean, false), (x->>'updated_at')::bigint
  from jsonb_array_elements(p_rows) as x
  on conflict (user_id, kind, id) do update
    set data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at, seq = nextval('public.harugyeol_seq')
    where excluded.updated_at >= r.updated_at;
end;
$$;

revoke all on function public.harugyeol_push(jsonb) from public, anon;
grant execute on function public.harugyeol_push(jsonb) to authenticated;

-- 다른 기기의 변경을 바로 알리기 위한 실시간 전달
alter publication supabase_realtime add table public.harugyeol_records;
