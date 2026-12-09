import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import type {
  PendingPerformanceWrite,
  StudentDailyPerformance,
  StudentDailyPerformanceInput,
} from '../types/database';
import {
  clearSyncedPerformance,
  enqueuePerformance,
  getAllPendingPerformance,
  getCachedRows,
  saveCachedRows,
  recordSuccessfulSync,
} from '../lib/offlineQueue';
import { attendanceService } from './attendanceService';

function ensureConfigured() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured');
  }
}

export const PERFORMANCE_COLUMNS = [
  'id',
  'user_id',
  'student_id',
  'class_id',
  'record_date',
  'attendance_status',
  'sabaq_listened',
  'sabaq_lines',
  'sabaq_completed',
  'sabaq_surah',
  'sabaq_start_ayah',
  'sabaq_end_ayah',
  'sabaq_start_page',
  'sabaq_end_page',
  'sabaq_para',
  'sabaq_grade',
  'sabaq_remarks',
  'sabqi_listened',
  'sabqi_lines',
  'sabqi_details',
  'sabqi_start_page',
  'sabqi_end_page',
  'sabqi_completed',
  'sabqi_remarks',
  'manzil_listened',
  'manzil_lines',
  'manzil_details',
  'manzil_start_page',
  'manzil_end_page',
  'manzil_completed',
  'manzil_remarks',
  'total_mistakes',
  'major_mistakes',
  'minor_mistakes',
  'atak_count',
  'repeated_mistakes',
  'daily_result',
  'incomplete_reason',
  'teacher_remarks',
  'created_at',
  'updated_at',
].join(', ');

export function normalizeLineCount(listened: boolean, lines: number | null | undefined): number {
  if (!listened) return 0;
  if (typeof lines !== 'number' || !Number.isFinite(lines)) return 0;
  return Math.max(0, Math.trunc(lines));
}

export function normalizePerformanceInput(
  input: StudentDailyPerformanceInput
): StudentDailyPerformanceInput {
  const sabaqLines = normalizeLineCount(input.sabaq_listened, input.sabaq_lines);
  const sabqiLines = normalizeLineCount(input.sabqi_listened, input.sabqi_lines);
  const manzilLines = normalizeLineCount(input.manzil_listened, input.manzil_lines);

  return {
    ...input,
    sabaq_lines: sabaqLines,
    sabqi_lines: sabqiLines,
    manzil_lines: manzilLines,
    sabaq_completed: input.sabaq_listened,
    sabqi_completed: input.sabqi_listened,
    manzil_completed: input.manzil_listened,
  };
}

function hydrateRecord(row: StudentDailyPerformance): StudentDailyPerformance {
  return {
    ...row,
    sabaq_lines: normalizeLineCount(row.sabaq_listened, row.sabaq_lines),
    sabqi_lines: normalizeLineCount(row.sabqi_listened, row.sabqi_lines),
    manzil_lines: normalizeLineCount(row.manzil_listened, row.manzil_lines),
  };
}

function toPendingRecord(
  input: StudentDailyPerformanceInput,
  updatedAt: string
): PendingPerformanceWrite {
  return {
    ...normalizePerformanceInput(input),
    id: `${input.user_id}_${input.student_id}_${input.record_date}`,
    updated_at: updatedAt,
  };
}

function toSupabaseUpsertRow(item: PendingPerformanceWrite) {
  const { id: _localKey, ...row } = item;
  return row;
}

function mergePendingPerformance(
  remote: StudentDailyPerformance[],
  pending: PendingPerformanceWrite[]
): StudentDailyPerformance[] {
  if (pending.length === 0) return remote.map(hydrateRecord);
  const map = new Map<string, StudentDailyPerformance>(
    remote.map((r) => [`${r.user_id}_${r.student_id}_${r.record_date}`, hydrateRecord(r)])
  );

  for (const p of pending) {
    const existing = map.get(p.id);
    const { id: localKey, ...rest } = p;
    map.set(
      p.id,
      hydrateRecord({
        ...rest,
        id: existing?.id || localKey,
        created_at: existing?.created_at || p.updated_at,
      })
    );
  }

  return Array.from(map.values()).sort((a, b) =>
    b.record_date.localeCompare(a.record_date)
  );
}

export const performanceService = {
  async getPerformanceRecord(params: {
    userId: string;
    studentId: string;
    recordDate: string;
  }): Promise<StudentDailyPerformance | null> {
    ensureConfigured();
    const [pendingAll, cachedAll] = await Promise.all([
      getAllPendingPerformance(params.userId),
      getCachedRows<StudentDailyPerformance>('cached_performance', params.userId),
    ]);
    const pendingMatch = pendingAll.find(
      (p) => p.student_id === params.studentId && p.record_date === params.recordDate
    );
    const cachedMatch = cachedAll.find(
      (r) => r.student_id === params.studentId && r.record_date === params.recordDate
    );

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return mergePendingPerformance(cachedMatch ? [cachedMatch] : [], pendingMatch ? [pendingMatch] : [])[0] || null;
    }

    try {
      const { data, error } = await supabase
        .from('student_daily_performance')
        .select(PERFORMANCE_COLUMNS)
        .eq('user_id', params.userId)
        .eq('student_id', params.studentId)
        .eq('record_date', params.recordDate)
        .maybeSingle();
      if (error) throw error;
      const remoteRow = (data as unknown) as StudentDailyPerformance | null;
      if (remoteRow) await saveCachedRows('cached_performance', params.userId, [hydrateRecord(remoteRow)]);
      const base = remoteRow ? [remoteRow] : cachedMatch ? [cachedMatch] : [];
      return mergePendingPerformance(base, pendingMatch ? [pendingMatch] : [])[0] || null;
    } catch (error) {
      const networkFailure = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        error instanceof TypeError || /fetch|network|offline|timeout|abort|signal is aborted/i.test(String((error as Error)?.message || error));
      if (networkFailure) {
        return mergePendingPerformance(cachedMatch ? [cachedMatch] : [], pendingMatch ? [pendingMatch] : [])[0] || null;
      }
      throw error;
    }
  },

  async getPerformanceForStudent(params: {
    userId: string;
    studentId: string;
    startDate?: string;
    endDate?: string;
  }): Promise<StudentDailyPerformance[]> {
    ensureConfigured();
    const [pendingAll, cachedAll] = await Promise.all([
      getAllPendingPerformance(params.userId),
      getCachedRows<StudentDailyPerformance>('cached_performance', params.userId),
    ]);
    const matches = (row: { student_id: string; record_date: string }) =>
      row.student_id === params.studentId &&
      (!params.startDate || row.record_date >= params.startDate) &&
      (!params.endDate || row.record_date <= params.endDate);
    const pendingMatching = pendingAll.filter(matches);
    const cachedMatching = cachedAll.filter(matches);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return mergePendingPerformance(cachedMatching, pendingMatching);
    }

    try {
      const fresh: StudentDailyPerformance[] = [];
      let pageFrom = 0;
      while (true) {
        let query = supabase
          .from('student_daily_performance')
          .select(PERFORMANCE_COLUMNS)
          .eq('user_id', params.userId)
          .eq('student_id', params.studentId)
          .order('record_date', { ascending: false })
          .range(pageFrom, pageFrom + 999);
        if (params.startDate) query = query.gte('record_date', params.startDate);
        if (params.endDate) query = query.lte('record_date', params.endDate);
        const { data, error } = await query;
        if (error) throw error;
        const page = ((data as unknown) as StudentDailyPerformance[]) || [];
        fresh.push(...page);
        if (page.length < 1000) break;
        pageFrom += 1000;
      }
      await saveCachedRows('cached_performance', params.userId, fresh.map(hydrateRecord));
      return mergePendingPerformance(fresh.length > 0 || cachedMatching.length === 0 ? fresh : cachedMatching, pendingMatching);
    } catch (error) {
      const networkFailure = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        error instanceof TypeError || /fetch|network|offline|timeout|abort|signal is aborted/i.test(String((error as Error)?.message || error));
      if (networkFailure) return mergePendingPerformance(cachedMatching, pendingMatching);
      throw error;
    }
  },

  async getPerformanceForUserDate(
    userId: string,
    recordDate: string
  ): Promise<StudentDailyPerformance[]> {
    ensureConfigured();
    const [pendingAll, cachedAll] = await Promise.all([
      getAllPendingPerformance(userId),
      getCachedRows<StudentDailyPerformance>('cached_performance', userId),
    ]);
    const pendingMatching = pendingAll.filter((p) => p.record_date === recordDate);
    const cachedMatching = cachedAll.filter((r) => r.record_date === recordDate);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return mergePendingPerformance(cachedMatching, pendingMatching);
    }
    try {
      const { data, error } = await supabase
        .from('student_daily_performance')
        .select(PERFORMANCE_COLUMNS)
        .eq('user_id', userId)
        .eq('record_date', recordDate);
      if (error) throw error;
      const fresh = ((data as unknown) as StudentDailyPerformance[]) || [];
      await saveCachedRows('cached_performance', userId, fresh.map(hydrateRecord));
      return mergePendingPerformance(fresh.length > 0 || cachedMatching.length === 0 ? fresh : cachedMatching, pendingMatching);
    } catch (error) {
      const networkFailure = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        error instanceof TypeError || /fetch|network|offline|timeout|abort|signal is aborted/i.test(String((error as Error)?.message || error));
      if (networkFailure) return mergePendingPerformance(cachedMatching, pendingMatching);
      throw error;
    }
  },

  async getPerformanceForRange(params: {
    userId: string;
    classId?: string;
    studentId?: string;
    startDate: string;
    endDate: string;
  }): Promise<StudentDailyPerformance[]> {
    ensureConfigured();
    const [pendingAll, cachedAll] = await Promise.all([
      getAllPendingPerformance(params.userId),
      getCachedRows<StudentDailyPerformance>('cached_performance', params.userId),
    ]);
    const matches = (row: { class_id: string; student_id: string; record_date: string }) =>
      (!params.classId || row.class_id === params.classId) &&
      (!params.studentId || row.student_id === params.studentId) &&
      row.record_date >= params.startDate && row.record_date <= params.endDate;
    const pendingMatching = pendingAll.filter(matches);
    const cachedMatching = cachedAll.filter(matches);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return mergePendingPerformance(cachedMatching, pendingMatching);
    }
    try {
      const fresh: StudentDailyPerformance[] = [];
      let pageFrom = 0;
      while (true) {
        let query = supabase
          .from('student_daily_performance')
          .select(PERFORMANCE_COLUMNS)
          .eq('user_id', params.userId)
          .gte('record_date', params.startDate)
          .lte('record_date', params.endDate)
          .order('record_date', { ascending: false })
          .range(pageFrom, pageFrom + 999);
        if (params.classId) query = query.eq('class_id', params.classId);
        if (params.studentId) query = query.eq('student_id', params.studentId);
        const { data, error } = await query;
        if (error) throw error;
        const page = ((data as unknown) as StudentDailyPerformance[]) || [];
        fresh.push(...page);
        if (page.length < 1000) break;
        pageFrom += 1000;
      }
      await saveCachedRows('cached_performance', params.userId, fresh.map(hydrateRecord));
      return mergePendingPerformance(fresh.length > 0 || cachedMatching.length === 0 ? fresh : cachedMatching, pendingMatching);
    } catch (error) {
      const networkFailure = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        error instanceof TypeError || /fetch|network|offline|timeout|abort|signal is aborted/i.test(String((error as Error)?.message || error));
      if (networkFailure) return mergePendingPerformance(cachedMatching, pendingMatching);
      throw error;
    }
  },

  async savePerformanceRecord(
    input: StudentDailyPerformanceInput
  ): Promise<{ queuedOffline: boolean; record: StudentDailyPerformance }> {
    ensureConfigured();

    const now = new Date().toISOString();
    const pendingRow = toPendingRecord(input, now);

    // Sync attendance record alongside daily performance without creating a feedback update loop
    const syncAttendancePromise = attendanceService.saveAttendance(
      input.user_id,
      [
        {
          classId: input.class_id,
          studentId: input.student_id,
          attendanceDate: input.record_date,
          status: input.attendance_status,
        },
      ],
      { syncPerformance: false }
    );

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await Promise.all([enqueuePerformance([pendingRow]), syncAttendancePromise]);
      return {
        queuedOffline: true,
        record: mergePendingPerformance([], [pendingRow])[0],
      };
    }

    try {
      const { data, error } = await supabase
        .from('student_daily_performance')
        .upsert(toSupabaseUpsertRow(pendingRow), {
          onConflict: 'user_id,student_id,record_date',
        })
        .select(PERFORMANCE_COLUMNS)
        .single();

      if (error) throw error;

      const savedRecord = hydrateRecord((data as unknown) as StudentDailyPerformance);
      await saveCachedRows('cached_performance', input.user_id, [savedRecord]);
      await clearSyncedPerformance([pendingRow.id]);
      await syncAttendancePromise;

      return {
        queuedOffline: false,
        record: savedRecord,
      };
    } catch (err: any) {
      const isNetworkErr =
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        err instanceof TypeError ||
        /fetch|network|offline|abort|signal is aborted/i.test(err?.message || '');

      if (isNetworkErr) {
        await enqueuePerformance([pendingRow]);
        await syncAttendancePromise.catch(() => {});
        return {
          queuedOffline: true,
          record: mergePendingPerformance([], [pendingRow])[0],
        };
      }
      throw err;
    }
  },

  async deletePerformanceRecord(userId: string, id: string): Promise<void> {
    ensureConfigured();

    const { error } = await supabase
      .from('student_daily_performance')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);

    if (error) throw error;
  },

  async flushOfflineQueue(userId?: string): Promise<number> {
    if (
      !isSupabaseConfigured ||
      !supabase ||
      !userId ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      return 0;
    }

    const pending = await getAllPendingPerformance(userId);
    if (pending.length === 0) return 0;

    try {
      const { error } = await supabase
        .from('student_daily_performance')
        .upsert(pending.map(toSupabaseUpsertRow), {
          onConflict: 'user_id,student_id,record_date',
        });

      if (!error) {
        await saveCachedRows('cached_performance', userId, mergePendingPerformance([], pending));
        await clearSyncedPerformance(pending.map((p) => p.id));
        await recordSuccessfulSync(userId);
        return pending.length;
      }
    } catch (e) {
      console.error('Failed to flush offline performance queue:', e);
    }
    return 0;
  },
};
