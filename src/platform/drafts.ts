/** 입력 중인 내용을 유지한다 (명세 A4: 화면 회전, 시스템 종료 후 복귀) */
const PREFIX = 'creativetodo:draft:';

export function loadDraft(key: string): string {
  try {
    return localStorage.getItem(PREFIX + key) ?? '';
  } catch {
    return '';
  }
}

export function saveDraft(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(PREFIX + key, value);
    else localStorage.removeItem(PREFIX + key);
  } catch {
    /* 저장 공간이 없으면 무시 */
  }
}
