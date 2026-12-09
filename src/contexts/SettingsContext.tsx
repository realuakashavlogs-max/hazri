import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { LocalSettings } from '../types/database';
import {
  settingsService,
  DEFAULT_LOCAL_SETTINGS,
  DEFAULT_MESSAGE_TEMPLATE,
  DEFAULT_URDU_MESSAGE_TEMPLATE,
  LEGACY_ENGLISH_MESSAGE_TEMPLATE,
} from '../services/settingsService';
import { setAppLanguage } from '../lib/i18n';
import { getTotalPendingSyncCount } from '../lib/offlineQueue';
import { attendanceService } from '../services/attendanceService';
import { performanceService } from '../services/performanceService';
import { classesService } from '../services/classesService';
import { studentsService } from '../services/studentsService';
import { useAuth } from './AuthContext';

interface SettingsContextType {
  settings: LocalSettings;
  effectiveAppName: string;
  effectivePrimaryColor: string;
  effectiveLanguage: 'en' | 'ur';
  effectiveMessageTemplate: string;
  updateSettings: (updates: Partial<LocalSettings>) => void;
  toggleDarkMode: () => void;
  toggleLanguage: () => void;
  pendingOfflineCount: number;
  syncNow: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [settings, setSettings] = useState<LocalSettings>(() =>
    typeof localStorage !== 'undefined' ? settingsService.getDeviceSettings() : DEFAULT_LOCAL_SETTINGS
  );
  const [pendingOfflineCount, setPendingOfflineCount] = useState<number>(0);

  const applyTheme = useCallback((next: LocalSettings) => {
    const primary = next.primary_color || '#2563EB';
    document.documentElement.style.setProperty('--color-primary', primary);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', primary);

    if (next.dark_mode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }

    setAppLanguage(next.language || 'en');
  }, []);

  useEffect(() => {
    applyTheme(settings);
  }, [settings, applyTheme]);

  // Download the signed-in user's core records while online so the app has a usable
  // local snapshot before the connection is lost. This is intentionally separate
  // from the 15-second write-queue retry loop.
  const warmOfflineCache = useCallback(async () => {
    if (!user || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

    // Warm each data family independently. A temporary failure in one Supabase
    // query must not prevent the other datasets from being cached for offline use.
    const jobs: Array<{ name: string; run: () => Promise<unknown> }> = [
      { name: 'classes', run: () => classesService.getClasses(user.id) },
      { name: 'students', run: () => studentsService.getStudents(user.id) },
      {
        name: 'attendance',
        run: async () => {
          const classes = await classesService.getClasses(user.id);
          const results = await Promise.allSettled(classes.map((cls) =>
            attendanceService.getAttendanceForRange({
              userId: user.id,
              classId: cls.id,
              startDate: '2000-01-01',
              endDate: '2100-01-01',
            })
          ));
          const failed = results.filter((result) => result.status === 'rejected');
          if (failed.length) {
            throw new Error(`Attendance cache failed for ${failed.length} class(es).`);
          }
          return results;
        },
      },
      {
        name: 'performance',
        run: () => performanceService.getPerformanceForRange({
          userId: user.id,
          startDate: '2000-01-01',
          endDate: '2100-01-01',
        }),
      },
    ];

    const results = await Promise.allSettled(jobs.map((job) => job.run()));
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error(`[Hazri offline] Failed to warm ${jobs[index].name} cache:`, result.reason);
      }
    });
  }, [user?.id]);

  useEffect(() => {
    void warmOfflineCache();
    const handleOnline = () => { void warmOfflineCache(); };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [warmOfflineCache]);

  const flushAndRefresh = useCallback(async () => {
    if (user && typeof navigator !== 'undefined' && navigator.onLine) {
      const results = await Promise.allSettled([
        attendanceService.flushOfflineQueue(user.id),
        performanceService.flushOfflineQueue(user.id),
      ]);
      const syncedAtt = results[0].status === 'fulfilled' ? results[0].value : 0;
      const syncedPerf = results[1].status === 'fulfilled' ? results[1].value : 0;
      if (syncedAtt > 0 || syncedPerf > 0) {
        queryClient.invalidateQueries({ queryKey: ['attendance'] });
        queryClient.invalidateQueries({ queryKey: ['attendance_range'] });
        queryClient.invalidateQueries({ queryKey: ['user_attendance_date'] });
        queryClient.invalidateQueries({ queryKey: ['performance'] });
      }
      results.forEach((result) => {
        if (result.status === 'rejected') console.error('[Hazri sync] Retryable sync failure:', result.reason);
      });
    }
    try {
      const count = await getTotalPendingSyncCount(user?.id);
      setPendingOfflineCount(count);
    } catch (error) {
      console.error('[Hazri offline] Could not refresh pending operation count:', error);
    }
  }, [user, queryClient]);

  useEffect(() => {
    flushAndRefresh();
    // Retry queued operations while a connection is available; failures remain in IndexedDB.
    const interval = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine) void flushAndRefresh();
      else void getTotalPendingSyncCount(user?.id).then(setPendingOfflineCount).catch((error) => {
        console.error('[Hazri offline] Pending queue read failed:', error);
      });
    }, 15000);
    const handleOnline = () => { flushAndRefresh(); };
    window.addEventListener('online', handleOnline);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', handleOnline);
    };
  }, [flushAndRefresh, user?.id]);

  const updateSettings = (updates: Partial<LocalSettings>) => {
    const updated = settingsService.saveDeviceSettings(updates);
    setSettings(updated);
    applyTheme(updated);
  };

  const toggleDarkMode = () => updateSettings({ dark_mode: !settings.dark_mode });
  const toggleLanguage = () => {
    const nextLang = settings.language === 'en' ? 'ur' : 'en';
    updateSettings({ language: nextLang });
  };
  const syncNow = async () => { await flushAndRefresh(); };

  const savedTemplate = settings.message_template || DEFAULT_MESSAGE_TEMPLATE;
  const isBuiltInTemplate =
    savedTemplate === DEFAULT_MESSAGE_TEMPLATE ||
    savedTemplate === LEGACY_ENGLISH_MESSAGE_TEMPLATE;
  const effectiveMessageTemplate = isBuiltInTemplate
    ? (settings.language === 'ur' ? DEFAULT_URDU_MESSAGE_TEMPLATE : DEFAULT_MESSAGE_TEMPLATE)
    : savedTemplate;

  return (
    <SettingsContext.Provider
      value={{
        settings,
        effectiveAppName: settings.app_display_name || 'Hazri Book',
        effectivePrimaryColor: settings.primary_color || '#2563EB',
        effectiveLanguage: settings.language || 'en',
        effectiveMessageTemplate,
        updateSettings,
        toggleDarkMode,
        toggleLanguage,
        pendingOfflineCount,
        syncNow,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const context = useContext(SettingsContext);
  if (!context) throw new Error('useSettings must be used within a SettingsProvider');
  return context;
};
