import { NavLink } from 'react-router';
import { cn } from '../../lib/cn';

export function InsightsTabs() {
  const tab = ({ isActive }: { isActive: boolean }) =>
    cn('rounded-md px-3 py-1.5 text-sm font-medium transition-colors', isActive ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink');
  return (
    <nav aria-label="Insights sections" className="mb-6 inline-flex rounded-lg border border-line bg-subtle p-0.5">
      <NavLink to="/insights" end className={tab}>
        Monthly insights
      </NavLink>
      <NavLink to="/insights/weekly" className={tab}>
        Weekly check-in
      </NavLink>
    </nav>
  );
}
