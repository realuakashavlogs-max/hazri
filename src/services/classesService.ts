import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import type { ClassItem } from '../types/database';
import { getCachedRows, getCachedSnapshotCount, saveCachedRows, deleteCachedRow, OfflineCacheMissError } from '../lib/offlineQueue';

function ensureConfigured() {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured');
  }
}

export const classesService = {
  async getClasses(userId: string): Promise<ClassItem[]> {
    ensureConfigured();
    const cachedRows = await getCachedRows<ClassItem>('cached_classes', userId);
    const snapshotCount = await getCachedSnapshotCount('cached_classes', userId);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (cachedRows.length > 0 || snapshotCount === 0) return cachedRows;
      throw new OfflineCacheMissError('Class list');
    }

    try {
      const { data, error } = await supabase
        .from('classes')
        .select('id, user_id, name, class_type, session_time, created_at')
        .eq('user_id', userId)
        .order('name', { ascending: true });
      if (error) throw error;
      const fresh = (data || []) as ClassItem[];
      await saveCachedRows('cached_classes', userId, fresh);
      return fresh.length > 0 || cachedRows.length === 0 ? fresh : cachedRows;
    } catch (error) {
      const networkFailure = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        error instanceof TypeError || /fetch|network|offline|timeout|abort|signal is aborted/i.test(String((error as Error)?.message || error));
      if (networkFailure) {
        if (cachedRows.length > 0 || snapshotCount === 0) return cachedRows;
        throw new OfflineCacheMissError('Class list');
      }
      throw error;
    }
  },

  async createClass(params: { name: string; class_type: 'hifz' | 'nazira' | 'school_time' | 'other' | 'alim'; session_time?: 'morning' | 'evening' | null }): Promise<ClassItem> {
    ensureConfigured();

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) throw new Error('Please sign in again before creating a class.');

    const { data, error } = await supabase
      .from('classes')
      .insert({
        user_id: user.id,
        name: params.name,
        class_type: params.class_type,
        session_time: params.session_time ?? null,
      })
      .select('id, user_id, name, class_type, session_time, created_at')
      .single();

    if (error) throw error;
    await saveCachedRows('cached_classes', data.user_id, [data as ClassItem]);
    return data;
  },

  async updateClass(id: string, updates: { name: string; class_type: 'hifz' | 'nazira' | 'school_time' | 'other' | 'alim'; session_time?: 'morning' | 'evening' | null }): Promise<ClassItem> {
    ensureConfigured();

    const { data, error } = await supabase
      .from('classes')
      .update({ name: updates.name, class_type: updates.class_type, session_time: updates.session_time ?? null })
      .eq('id', id)
      .select('id, user_id, name, class_type, session_time, created_at')
      .single();

    if (error) throw error;
    await saveCachedRows('cached_classes', data.user_id, [data as ClassItem]);
    return data;
  },

  async deleteClass(id: string): Promise<void> {
    ensureConfigured();

    const { error } = await supabase.from('classes').delete().eq('id', id);
    if (error) throw error;
    await deleteCachedRow('cached_classes', id);
  },
};
