import { Capacitor } from '@capacitor/core';
import type { Store } from './Store';

/** 플랫폼에 맞는 저장소: 웹은 IndexedDB, Android 는 SQLite */
export async function createStore(): Promise<Store> {
  if (Capacitor.isNativePlatform()) {
    const { SqliteStore } = await import('./sqliteStore');
    return new SqliteStore();
  }
  const { IdbStore } = await import('./idbStore');
  return new IdbStore();
}

export type { Store } from './Store';
