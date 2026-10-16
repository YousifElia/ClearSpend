import { NavLink } from 'react-router';
import { cn } from '../../lib/cn';

export function LearnTabs() {
  const tab = ({ isActive }: { isActive: boolean }) =>
    cn('rounded-md px-3 py-1.5 text-sm font-medium transition-colors', isActive ? 'bg-surface text-ink shadow-card' : 'text-ink-2 hover:text-ink');
  return (
    <nav aria-label="Learn sections" className="mb-6 inline-flex rounded-lg border border-line bg-subtle p-0.5">
      <NavLink to="/learn" end className={tab}>
        Lessons
      </NavLink>
      <NavLink to="/learn/challenges" className={tab}>
        Challenges
      </NavLink>
    </nav>
  );
}
