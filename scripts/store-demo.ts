/**
 * 스토어 스크린샷용 예시 데이터 (scripts/store-assets.mjs 가 개발 서버 페이지 안에서 불러 실행한다).
 * 기준: 2026-12-09 수요일 10:20 (Asia/Seoul). 상담을 늘려 오후 작업과 겹친 R1 비슷한 상황을 만든다.
 */
import { applyTx } from '../src/domain/db';
import * as R from '../src/domain/rules';
import type { Db, Tx } from '../src/domain/types';
import { fromZoned } from '../src/domain/zoned';
import { createStore } from '../src/storage';

export const TODAY = '2026-12-09';

export async function seed(): Promise<string> {
  const store = await createStore();
  let db: Db = await store.load();
  if (Object.keys(db.tasks).length > 0) return 'already';
  const tz = db.settings.timeZone;
  let now = Date.now() - 3_600_000;
  const at = () => (now += 1000);
  const put = async (tx: Tx | null | undefined) => {
    if (!tx) return;
    db = applyTx(db, tx);
    await store.commit(tx);
  };
  const time = (date: string, h: number, m = 0) => fromZoned(date, h * 60 + m, tz);
  const task = async (title: string, target: R.AddTarget, patch: R.TaskPatch = {}, notes = '') => {
    const r = R.addTask(db, title, target, at(), notes)!;
    await put(r.tx);
    if (Object.keys(patch).length) await put(R.updateTask(db, r.task.id, patch, at()));
    return r.task.id;
  };

  const work = R.addArea(db, '업무', at())!;
  await put(work.tx);
  const home = R.addArea(db, '개인', at())!;
  await put(home.tx);

  // 프로젝트: 보드·문서·담당자
  const p = R.addProject(db, '봄 시즌 신상품 출시', work.area.id, at())!;
  await put(p.tx);
  await put(R.updateProject(db, p.project.id, { deadline: '2026-12-18', doc: '# 목표\n- 12월 18일 사전 판매 시작\n- 상세 페이지와 사진 준비\n\n# 참고\n[작년 출시 기록](https://example.com)' }, at()));
  for (const f of ['doc', 'board', 'assignees'] as const) await put(R.setProjectFeature(db, p.project.id, f, true, at()));
  const sec: Record<string, string> = {};
  for (const name of ['기획', '제작', '출시 준비']) {
    const s = R.addSection(db, p.project.id, name, at())!;
    await put(s.tx);
    sec[name] = s.section.id;
  }
  const inProject = (section: string) => ({ kind: 'project' as const, projectId: p.project.id, sectionId: sec[section] });

  // 오늘 시간표
  const quote = await task('견적서 작성', inProject('기획'), { deadline: '2026-12-11', durationMin: 90, doDate: TODAY });
  await put(R.setBlock(db, quote, time(TODAY, 10, 30), time(TODAY, 12, 0), at()));
  await put(R.setAssignee(db, quote, '김지은', at()));
  const sample = await task('샘플 발주', inProject('제작'), { doDate: TODAY, durationMin: 30 });
  await put(R.setBlock(db, sample, time(TODAY, 13, 0), time(TODAY, 13, 30), at()));
  await put(R.setAssignee(db, sample, '박도윤', at()));
  const pack = await task('포장재 비교표 만들기', inProject('제작'), { doDate: TODAY, durationMin: 60, deadline: '2026-12-15' });
  await put(R.setBlock(db, pack, time(TODAY, 15, 0), time(TODAY, 16, 0), at()));
  for (const c of ['상자 3종 가격 받기', '완충재 샘플 비교', '배송 테스트']) {
    const r = R.addChecklistItem(db, pack, c, at())!;
    await put(r.tx);
  }
  const first = Object.values(db.tasks[pack].checklist)[0];
  if (first) await put(R.toggleChecklistItem(db, pack, first.id, at()));

  const meeting = R.addEvent(db, { title: '주간 팀 회의', start: time(TODAY, 9, 0), end: time(TODAY, 9, 40), repeat: { weekdays: [3], until: null } }, at())!;
  await put(meeting.tx);
  const consult = R.addEvent(db, { title: '거래처 상담', start: time(TODAY, 14, 0), end: time(TODAY, 15, 0), repeat: null, notes: '단가 협의' }, at())!;
  await put(consult.tx);
  // 상담이 30분 늘어 포장재 비교와 겹친다 → ‘남은 일정 재배치’ 제안
  await put(R.extendEvent(db, consult.event.id, { date: TODAY, start: time(TODAY, 14, 0), end: time(TODAY, 15, 0) }, 30, at()));

  // 시간 미정
  await task('상세 페이지 사진 보정', inProject('출시 준비'), { doDate: TODAY, durationMin: 45 });
  await task('택배 요금 비교', { kind: 'today', today: TODAY }, { durationMin: 20 });

  // 앞으로
  await task('사전 판매 공지 작성', inProject('출시 준비'), { doDate: '2026-12-14', deadline: '2026-12-16' });
  await task('라벨 인쇄 맡기기', inProject('제작'), { doDate: '2026-12-10' });
  await task('출시 일정 공유', inProject('기획'), { deadline: '2026-12-18' });
  const dentist = R.addEvent(db, { title: '치과 예약', start: time('2026-12-12', 11, 0), end: time('2026-12-12', 12, 0), repeat: null }, at())!;
  await put(dentist.tx);
  await task('연말 정산 서류 모으기', { kind: 'area', areaId: home.area.id }, { deadline: '2026-12-31' });
  await task('운동 등록', { kind: 'someday' });

  // 수신함
  await task('포장 상자 업체 알아보기', { kind: 'inbox' });
  await task('신규 거래처 연락처 정리', { kind: 'inbox' }, {}, '명함 사진에서 옮기기');

  return 'seeded';
}
