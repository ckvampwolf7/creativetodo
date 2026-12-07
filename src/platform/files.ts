import { Capacitor } from '@capacitor/core';

export type SaveMode = 'export' | 'safety';

/**
 * 백업 파일 저장.
 * - 웹: 브라우저 다운로드
 * - Android 내보내기: 앱 저장소에 쓴 뒤 공유 시트를 열어 Drive·파일 앱 등에 저장하게 한다
 * - Android 복원 전 안전 백업: 앱 저장소의 backups 폴더 (자동 백업에 포함)
 * 돌려주는 값은 사용자에게 보여 줄 저장 위치
 */
export async function saveTextFile(fileName: string, text: string, mode: SaveMode): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return fileName;
  }
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const path = `backups/${fileName}`;
  const res = await Filesystem.writeFile({ path, data: text, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
  if (mode === 'export') {
    const { Share } = await import('@capacitor/share');
    await Share.share({ title: fileName, files: [res.uri] }).catch(() => undefined);
  }
  return path;
}
