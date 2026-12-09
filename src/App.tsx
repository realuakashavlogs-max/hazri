import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './contexts/AuthContext';
import { SettingsProvider } from './contexts/SettingsContext';
import { ToastProvider } from './contexts/ToastContext';
import { AppRoutes } from './routes/AppRoutes';
import { SupabaseNotConfigured } from './components/SupabaseNotConfigured';
import { PwaSupportBanner } from './components/pwa/PwaSupportBanner';
import { isSupabaseConfigured } from './lib/supabaseClient';
import './lib/i18n';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: (failureCount, error) => {
        const message = error instanceof Error ? error.message : String(error || '');
        const connectionFailure =
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          /fetch|network|offline|timeout|abort|signal is aborted/i.test(message);
        return !connectionFailure && failureCount < 1;
      },
    },
  },
});

export function App() {
  if (!isSupabaseConfigured) {
    return <SupabaseNotConfigured />;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <SettingsProvider>
            <AppRoutes />
            <PwaSupportBanner />
          </SettingsProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
