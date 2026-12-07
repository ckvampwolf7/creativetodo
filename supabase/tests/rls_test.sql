-- S8 보안: 다른 계정의 데이터를 읽고 쓰려 하면 모두 거부되는지 확인한다.
-- 임시 사용자 두 명을 만들고 끝에 예외를 던져 전부 되돌린다 (서버에 아무것도 남지 않는다).
-- 결과는 예외 메시지로 나온다: 'S8 PASS ...' 이면 통과, 'S8 FAIL ...' 이면 실패.
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  n int;
  r jsonb;
  denied boolean;
  log text := '';
begin
  insert into auth.users (id, email, aud, role) values (a, a || '@rls.test', 'authenticated', 'authenticated'), (b, b || '@rls.test', 'authenticated', 'authenticated');

  -- A 로 한 묶음을 올린다
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  r := public.push_txs('devA', '[{"tx_id":"t1","ops":[{"e":"tasks","id":"x","g":"title","c":"1","v":{"title":"secret"},"b":[]}]}]');
  if (r->>'inserted')::int <> 1 then raise exception 'S8 FAIL: A push %', r; end if;
  r := public.push_txs('devA', '[{"tx_id":"t1","ops":[]}]');
  if (r->>'inserted')::int <> 0 then raise exception 'S8 FAIL: duplicate tx stored twice'; end if;
  select count(*) into n from public.sync_tx;
  if n <> 1 then raise exception 'S8 FAIL: A sees % rows', n; end if;
  log := log || 'A push/read ok; ';

  -- B 는 A 의 데이터를 읽을 수 없다
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.sync_tx;
  if n <> 0 then raise exception 'S8 FAIL: B reads % of A rows', n; end if;
  r := public.pull_txs(0);
  if jsonb_array_length(r->'txs') <> 0 then raise exception 'S8 FAIL: B pulls A rows'; end if;
  select count(*) into n from public.sync_head;
  if n <> 0 then raise exception 'S8 FAIL: B reads A head'; end if;
  log := log || 'B read denied; ';

  -- B 는 A 의 이름으로 쓸 수 없다
  denied := false;
  begin
    insert into public.sync_tx (user_id, seq, tx_id, device_id, ops) values (a, 99, 'evil', 'devB', '[]');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: B inserted into A'; end if;
  denied := false;
  begin
    insert into public.sync_head (user_id, seq) values (a, 500);
  exception when insufficient_privilege or unique_violation then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: B inserted A head'; end if;
  update public.sync_head set seq = 999 where user_id = a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'S8 FAIL: B updated A head'; end if;
  denied := false;
  begin
    delete from public.sync_tx where user_id = a;
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: B could run delete'; end if;
  denied := false;
  begin
    update public.sync_tx set ops = '[]' where user_id = a;
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: B could run update on tx'; end if;
  -- B 가 올린 묶음은 B 의 것으로만 저장된다
  r := public.push_txs('devB', '[{"tx_id":"t1","ops":[]}]');
  if (r->>'inserted')::int <> 1 then raise exception 'S8 FAIL: B own push %', r; end if;
  log := log || 'B write to A denied; ';

  -- 삭제된 계정의 토큰(아직 만료 전)은 거부된다
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  denied := false;
  begin
    perform public.pull_txs(0);
  exception when invalid_authorization_specification then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: deleted account pull'; end if;
  denied := false;
  begin
    perform public.push_txs('x', '[]');
  exception when invalid_authorization_specification then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: deleted account push'; end if;
  log := log || 'deleted account denied; ';

  -- 로그인하지 않은 요청은 아무것도 못 한다
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  denied := false;
  begin
    perform count(*) from public.sync_tx;
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: anon read'; end if;
  denied := false;
  begin
    perform public.pull_txs(0);
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: anon pull'; end if;
  denied := false;
  begin
    perform public.push_txs('x', '[]');
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: anon push'; end if;
  denied := false;
  begin
    perform private.account_exists();
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'S8 FAIL: anon private helper'; end if;
  log := log || 'anon denied; ';

  -- 계정을 지우면 데이터가 남지 않는다
  perform set_config('role', 'postgres', true);
  delete from auth.users where id in (a, b);
  select count(*) into n from public.sync_tx where user_id in (a, b);
  if n <> 0 then raise exception 'S8 FAIL: % rows left after account delete', n; end if;
  select count(*) into n from public.sync_head where user_id in (a, b);
  if n <> 0 then raise exception 'S8 FAIL: head left after account delete'; end if;
  log := log || 'cascade delete ok';

  raise exception 'S8 PASS: %', log;
end;
$$;
