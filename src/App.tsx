import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { HomeExperience } from './features/home/HomeExperience';
import { actaApi } from './services/api';
import type { HealthResponse } from './shared/types';

const AutonomousPage = lazy(() =>
  import('./features/autonomous/AutonomousPage').then((m) => ({ default: m.AutonomousPage })),
);
const BrandIdentityPage = lazy(() =>
  import('./features/brand/BrandIdentityPage').then((m) => ({ default: m.BrandIdentityPage })),
);
const DeveloperPage = lazy(() =>
  import('./features/developer/DeveloperPage').then((m) => ({ default: m.DeveloperPage })),
);
const HistoryPage = lazy(() =>
  import('./features/history/HistoryPage').then((m) => ({ default: m.HistoryPage })),
);
const IntelligencePage = lazy(() =>
  import('./features/intelligence/IntelligencePage').then((m) => ({ default: m.IntelligencePage })),
);
const InteractionPage = lazy(() =>
  import('./features/interaction/InteractionPage').then((m) => ({ default: m.InteractionPage })),
);
const VoicePage = lazy(() =>
  import('./features/voice/VoicePage').then((m) => ({ default: m.VoicePage })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center text-xs font-medium text-slate-500 dark:text-zinc-400">
      Loading workspace...
    </div>
  );
}

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [homeResetSignal, setHomeResetSignal] = useState(0);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    return window.localStorage.getItem('acta_theme') === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('acta_theme', theme);
  }, [theme]);

  useEffect(() => {
    void actaApi
      .getHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AppShell
        health={health}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onNewChat={() => setHomeResetSignal((n) => n + 1)}
      >
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route path="/" element={<HomeExperience resetSignal={homeResetSignal} />} />
            <Route path="/voice" element={<VoicePage />} />
            <Route path="/autonomous" element={<AutonomousPage />} />
            <Route path="/intelligence" element={<IntelligencePage />} />
            <Route path="/interaction" element={<InteractionPage />} />
            <Route path="/developer" element={<DeveloperPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/brand" element={<BrandIdentityPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AppShell>
    </BrowserRouter>
  );
}
