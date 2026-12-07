/**
 * 웹 앱 업데이트 (명세 8장 5단계 ‘업데이트’).
 * 새 버전을 받으면 바로 바꾸지 않고 ‘새 버전이 준비되었습니다’를 보여 준다. 사용자가 누르면 저장을 마친 뒤 새로고침한다.
 * 누르지 않아도 앱을 모두 닫았다 다시 열면 새 버전으로 열린다. 저장 데이터는 열 때 domain/migrate.ts 로 이전된다.
 * Android 는 스토어 업데이트로 앱 파일이 통째로 바뀌므로 이 경로를 쓰지 않는다.
 */
type Apply = () => Promise<void>;

let apply: Apply | null = null;
const listeners = new Set<() => void>();

export function setUpdateReady(fn: Apply): void {
  apply = fn;
  listeners.forEach((f) => f());
}

export function updateReady(): boolean {
  return apply !== null;
}

export function onUpdateReady(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

export async function applyUpdate(beforeReload?: () => Promise<void> | void): Promise<void> {
  if (!apply) return;
  // 입력 중인 내용을 먼저 저장한다 (자동 저장 대기 중인 값은 blur 로 내보낸다)
  (document.activeElement as HTMLElement | null)?.blur?.();
  await beforeReload?.();
  await apply();
}
