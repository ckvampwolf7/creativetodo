import type { AuthStorage } from './apiTypes';

/** Android 보안 저장소 (자동 백업 제외) */
export async function nativeAuthStorage(): Promise<AuthStorage> {
  const { SecureStoragePlugin } = await import('capacitor-secure-storage-plugin');
  return {
    async getItem(key) {
      try {
        return (await SecureStoragePlugin.get({ key })).value;
      } catch {
        return null;
      }
    },
    async setItem(key, value) {
      await SecureStoragePlugin.set({ key, value });
    },
    async removeItem(key) {
      await SecureStoragePlugin.remove({ key }).catch(() => undefined);
    },
  };
}
