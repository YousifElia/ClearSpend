import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter, Outlet, RouterProvider } from 'react-router';
import type { AccountService } from './auth/account';
import { AccountGate } from './auth/AccountGate';
import { AccountProvider } from './auth/AccountProvider';
import { AppShell } from './components/layout/AppShell';
import { UpdateBanner } from './components/layout/UpdateBanner';
import { ToastProvider } from './components/ui/Toast';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { Welcome } from './features/onboarding/Welcome';
import { RouteError } from './features/RouteError';
import { TransactionEditorProvider } from './features/transactions/TransactionEditor';
import { DataProvider, useData } from './hooks/useData';
import { useApplyTheme } from './hooks/useTheme';

// Secondary sections load on demand so the dashboard appears quickly.
function page<T extends Record<string, ComponentType>>(load: () => Promise<T>, name: keyof T) {
  const Component = lazy(async () => ({ default: (await load())[name] as ComponentType }));
  return (
    <Suspense
      fallback={
        <div className="py-16 text-center text-sm text-ink-3" role="status">
          Loading…
        </div>
      }
    >
      <Component />
    </Suspense>
  );
}

function Gate() {
  const { ready, settings, transactions } = useData();
  useApplyTheme(settings.theme);
  if (!ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-sm text-ink-3" role="status">
        Loading your data…
      </div>
    );
  }
  if (!settings.onboarded && transactions.length === 0) return <Welcome />;
  return (
    <TransactionEditorProvider>
      <Outlet />
    </TransactionEditorProvider>
  );
}

const router = createBrowserRouter([
  {
    element: <Gate />,
    errorElement: <RouteError />,
    children: [
      {
        element: <AppShell />,
        children: [
          {
            // A page that fails renders the error inside the shell, so navigation keeps working.
            errorElement: <RouteError />,
            children: [
          { index: true, element: <DashboardPage /> },
          { path: 'transactions', element: page(() => import('./features/transactions/TransactionsPage'), 'TransactionsPage') },
          { path: 'import', element: page(() => import('./features/import/ImportPage'), 'ImportPage') },
          { path: 'budgets', element: page(() => import('./features/budgets/BudgetsPage'), 'BudgetsPage') },
          { path: 'recurring', element: page(() => import('./features/recurring/RecurringPage'), 'RecurringPage') },
          { path: 'goals', element: page(() => import('./features/goals/GoalsPage'), 'GoalsPage') },
          { path: 'insights', element: page(() => import('./features/insights/InsightsPage'), 'InsightsPage') },
          { path: 'insights/weekly', element: page(() => import('./features/insights/WeeklyCheckInPage'), 'WeeklyCheckInPage') },
          { path: 'learn', element: page(() => import('./features/learn/LearnPage'), 'LearnPage') },
          { path: 'learn/challenges', element: page(() => import('./features/learn/ChallengesPage'), 'ChallengesPage') },
          { path: 'learn/:lessonId', element: page(() => import('./features/learn/LessonPage'), 'LessonPage') },
          { path: 'settings', element: page(() => import('./features/settings/SettingsPage'), 'SettingsPage') },
          { path: '*', element: page(() => import('./features/NotFoundPage'), 'NotFoundPage') },
            ],
          },
        ],
      },
    ],
  },
]);

/**
 * With an account service, sign-in comes first and the records sync to the account. Without one
 * ClearSpend is local-only: no account, nothing leaves this browser.
 */
export function App({ account = null }: { account?: AccountService | null }) {
  const app = (
    <DataProvider>
      <RouterProvider router={router} />
    </DataProvider>
  );
  return (
    <ToastProvider>
      {account ? (
        <AccountProvider service={account}>
          <AccountGate>{app}</AccountGate>
        </AccountProvider>
      ) : (
        app
      )}
      <UpdateBanner />
    </ToastProvider>
  );
}
