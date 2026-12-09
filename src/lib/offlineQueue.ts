import { openDB, DBSchema, IDBPDatabase } from 'idb';
import type {
  PendingAttendanceWrite,
  PendingPerformanceWrite,
  ClassItem,
  Student,
  AttendanceRecord,
  StudentDailyPerformance,
} from '../types/database';

type CacheStoreName = 'cached_classes' | 'cached_students' | 'cached_attendance' | 'cached_performance';
type CacheRow = { id: string; user_id: string };

interface CacheMeta {
  id: string;
  user_id: string;
  snapshot_count?: number;
  last_successful_sync?: string;
}

interface HazriDB extends DBSchema {
  pending_attendance: { key: string; value: PendingAttendanceWrite };
  pending_performance: { key: string; value: PendingPerformanceWrite };
  cached_classes: { key: string; value: ClassItem };
  cached_students: { key: string; value: Student };
  cached_attendance: { key: string; value: AttendanceRecord };
  cached_performance: { key: string; value: StudentDailyPerformance };
  cache_meta: { key: string; value: CacheMeta };
}

let dbPromise: Promise<IDBPDatabase<HazriDB>> | null = null;

function getDB(): Promise<IDBPDatabase<HazriDB>> {
  if (!dbPromise) {
    dbPromise = openDB<HazriDB>('hazri_offline_db', 3, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('pending_attendance')) {
          db.createObjectStore('pending_attendance', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('pending_performance')) {
          db.createObjectStore('pending_performance', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cached_classes')) {
          db.createObjectStore('cached_classes', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cached_students')) {
          db.createObjectStore('cached_students', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cached_attendance')) {
          db.createObjectStore('cached_attendance', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cached_performance')) {
          db.createObjectStore('cached_performance', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cache_meta')) {
          db.createObjectStore('cache_meta', { keyPath: 'id' });
        }
      },
      blocked() {
        console.warn('[Hazri offline] IndexedDB upgrade is blocked by another open tab.');
      },
      blocking() {
        dbPromise = null;
      },
    });
    dbPromise.catch((error) => {
      console.error('[Hazri offline] IndexedDB initialization failed:', error);
      dbPromise = null;
    });
  }
  return dbPromise;
}

export class OfflineCacheMissError extends Error {
  readonly code = 'OFFLINE_CACHE_MISS';
  constructor(entity: string) {
    super(`${entity} has not been downloaded on this device yet. Connect to the internet once to cache it.`);
    this.name = 'OfflineCacheMissError';
  }
}

const META_PREFIX = 'snapshot:';

export async function saveCachedRows<T extends CacheRow>(
  storeName: CacheStoreName,
  userId: string,
  rows: T[]
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction([storeName, 'cache_meta'], 'readwrite');
  const store = tx.objectStore(storeName);
  const metaStore = tx.objectStore('cache_meta');
  const cached = (await store.getAll()) as CacheRow[];
  const existingForUser = cached.filter((row) => row.user_id === userId);

  // A successful empty response must never erase a previously downloaded snapshot.
  if (rows.length > 0) {
    for (const row of rows) await store.put(row as never);
    const after = (await store.getAll()) as CacheRow[];
    const count = after.filter((row) => row.user_id === userId).length;
    await metaStore.put({
      id: `${META_PREFIX}${storeName}:${userId}`,
      user_id: userId,
      snapshot_count: count,
    });
  } else if (existingForUser.length === 0) {
    await metaStore.put({
      id: `${META_PREFIX}${storeName}:${userId}`,
      user_id: userId,
      snapshot_count: 0,
    });
  }
  await metaStore.put({
    id: `last-sync:${userId}`,
    user_id: userId,
    last_successful_sync: new Date().toISOString(),
  });
  await tx.done;
}

export async function replaceCachedRows<T extends CacheRow>(
  storeName: CacheStoreName,
  userId: string,
  rows: T[]
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction([storeName, 'cache_meta'], 'readwrite');
  const store = tx.objectStore(storeName);
  const metaStore = tx.objectStore('cache_meta');
  const existing = (await store.getAll()) as CacheRow[];

  // Classes and students are fetched as complete user-scoped snapshots.
  // Replace that user's snapshot so remote deletions and empty results are respected.
  for (const row of existing) {
    if (row.user_id === userId) await store.delete(row.id);
  }
  for (const row of rows) await store.put(row as never);

  await metaStore.put({
    id: `${META_PREFIX}${storeName}:${userId}`,
    user_id: userId,
    snapshot_count: rows.length,
  });
  await metaStore.put({
    id: `last-sync:${userId}`,
    user_id: userId,
    last_successful_sync: new Date().toISOString(),
  });
  await tx.done;
}

export async function getCachedRows<T>(
  storeName: CacheStoreName,
  userId: string
): Promise<T[]> {
  const db = await getDB();
  const all = await db.getAll(storeName);
  return (all as unknown as CacheRow[]).filter((row) => row.user_id === userId) as T[];
}

export async function getCachedSnapshotCount(
  storeName: CacheStoreName,
  userId: string
): Promise<number | undefined> {
  const db = await getDB();
  const meta = await db.get('cache_meta', `${META_PREFIX}${storeName}:${userId}`);
  return meta?.snapshot_count;
}

export async function deleteCachedRow(
  storeName: CacheStoreName,
  id: string
): Promise<void> {
  const db = await getDB();
  const existing = await db.get(storeName, id) as CacheRow | undefined;
  await db.delete(storeName, id);
  if (existing?.user_id) {
    const remaining = (await db.getAll(storeName) as unknown as CacheRow[])
      .filter((row) => row.user_id === existing.user_id);
    await db.put('cache_meta', {
      id: `${META_PREFIX}${storeName}:${existing.user_id}`,
      user_id: existing.user_id,
      snapshot_count: remaining.length,
    });
  }
}

export async function recordSuccessfulSync(userId: string): Promise<void> {
  const db = await getDB();
  await db.put('cache_meta', {
    id: `last-sync:${userId}`,
    user_id: userId,
    last_successful_sync: new Date().toISOString(),
  });
}

export async function getOfflineDiagnostics(userId?: string): Promise<{
  database: 'ready' | 'error';
  cachedStudents: number;
  cachedClasses: number;
  cachedAttendance: number;
  cachedPerformance: number;
  pendingAttendance: number;
  pendingPerformance: number;
  lastSuccessfulSync: string | null;
}> {
  try {
    const db = await getDB();
    if (!userId) {
      return {
        database: 'ready',
        cachedStudents: 0,
        cachedClasses: 0,
        cachedAttendance: 0,
        cachedPerformance: 0,
        pendingAttendance: 0,
        pendingPerformance: 0,
        lastSuccessfulSync: null,
      };
    }
    const [students, classes, attendance, performance, pendingAttendance, pendingPerformance, meta] =
      await Promise.all([
        getCachedRows<Student>('cached_students', userId),
        getCachedRows<ClassItem>('cached_classes', userId),
        getCachedRows<AttendanceRecord>('cached_attendance', userId),
        getCachedRows<StudentDailyPerformance>('cached_performance', userId),
        getAllPendingAttendance(userId),
        getAllPendingPerformance(userId),
        db.get('cache_meta', `last-sync:${userId}`),
      ]);
    return {
      database: 'ready',
      cachedStudents: students.length,
      cachedClasses: classes.length,
      cachedAttendance: attendance.length,
      cachedPerformance: performance.length,
      pendingAttendance: pendingAttendance.length,
      pendingPerformance: pendingPerformance.length,
      lastSuccessfulSync: meta?.last_successful_sync || null,
    };
  } catch (error) {
    console.error('[Hazri offline] Diagnostics failed:', error);
    return {
      database: 'error',
      cachedStudents: 0,
      cachedClasses: 0,
      cachedAttendance: 0,
      cachedPerformance: 0,
      pendingAttendance: 0,
      pendingPerformance: 0,
      lastSuccessfulSync: null,
    };
  }
}

export async function enqueueAttendance(records: PendingAttendanceWrite[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('pending_attendance', 'readwrite');
  for (const record of records) await tx.store.put(record);
  await tx.done;
}

export async function getPendingAttendanceCount(userId?: string): Promise<number> {
  const all = await getAllPendingAttendance(userId);
  return all.length;
}

export async function getAllPendingAttendance(userId?: string): Promise<PendingAttendanceWrite[]> {
  if (!userId) return [];
  try {
    const db = await getDB();
    const all = await db.getAll('pending_attendance');
    return all.filter((item) => item.user_id === userId);
  } catch (error) {
    console.error('[Hazri offline] Could not read pending attendance:', error);
    throw error;
  }
}

export async function clearSyncedAttendance(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDB();
  const tx = db.transaction('pending_attendance', 'readwrite');
  for (const id of ids) await tx.store.delete(id);
  await tx.done;
}

export async function enqueuePerformance(records: PendingPerformanceWrite[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('pending_performance', 'readwrite');
  for (const record of records) await tx.store.put(record);
  await tx.done;
}

export async function getAllPendingPerformance(userId?: string): Promise<PendingPerformanceWrite[]> {
  if (!userId) return [];
  try {
    const db = await getDB();
    const all = await db.getAll('pending_performance');
    return all.filter((item) => item.user_id === userId);
  } catch (error) {
    console.error('[Hazri offline] Could not read pending performance:', error);
    throw error;
  }
}

export async function clearSyncedPerformance(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDB();
  const tx = db.transaction('pending_performance', 'readwrite');
  for (const id of ids) await tx.store.delete(id);
  await tx.done;
}

export async function getTotalPendingSyncCount(userId?: string): Promise<number> {
  if (!userId) return 0;
  const [att, perf] = await Promise.all([
    getPendingAttendanceCount(userId),
    getAllPendingPerformance(userId),
  ]);
  return att + perf.length;
}

export async function clearOfflineDataForUser(userId?: string): Promise<void> {
  const db = await getDB();
  // Preserve pending writes on sign-out/account switch. They are user-scoped and must
  // survive until that same account signs in again and the server confirms sync.
  const stores = [
    'cached_classes',
    'cached_students',
    'cached_attendance',
    'cached_performance',
    'cache_meta',
  ] as const;
  if (!userId) {
    const tx = db.transaction([...stores], 'readwrite');
    for (const name of stores) await tx.objectStore(name).clear();
    await tx.done;
    return;
  }

  for (const name of stores) {
    const tx = db.transaction(name, 'readwrite');
    const all = await tx.store.getAll();
    for (const item of all as Array<{ id: string; user_id?: string }>) {
      if (item.user_id === userId) await tx.store.delete(item.id);
    }
    await tx.done;
  }
}
