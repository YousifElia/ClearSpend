import { ArrowRight, CircleCheck, Flag, RotateCcw } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Badge, PageHeader } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { userMessage } from '../../data/errors';
import { completeChallenge, resetChallenge, startChallenge } from '../../data/learning';
import { canComplete, challengeStatuses, completionsByMonth, type ChallengeStatus } from '../../domain/challenges';
import { monthKeyOf, shiftMonth } from '../../domain/dates';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { useToday } from '../../hooks/useToday';
import { cn } from '../../lib/cn';
import { LearnTabs } from './LearnTabs';

export function ChallengesPage() {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  const toast = useToast();

  const statuses = useMemo(
    () =>
      challengeStatuses(data.challenges, {
        today,
        weekStartsOn: data.settings.weekStartsOn,
        transactions: data.transactions,
        budgets: data.budgets,
        recurring: data.recurring,
        goals: data.goals,
        goalEntries: data.goalEntries,
        checkIns: data.checkIns,
      }),
    [data.challenges, today, data.settings.weekStartsOn, data.transactions, data.budgets, data.recurring, data.goals, data.goalEntries, data.checkIns],
  );
  const months = [5, 4, 3, 2, 1, 0].map((n) => shiftMonth(monthKeyOf(today), -n));
  const history = completionsByMonth(data.challenges, months);
  const maxHistory = Math.max(1, ...history.map((h) => h.count));
  const totalCompleted = data.challenges.filter((c) => c.completedAt).length;

  const act = async (status: ChallengeStatus, action: 'start' | 'complete' | 'reset') => {
    try {
      if (action === 'start') {
        await startChallenge(status.def.id, status.periodKey);
        toast.show(`Challenge started: ${status.def.title}`);
      } else if (action === 'complete') {
        await completeChallenge(status.def.id, status.periodKey);
        toast.success('Challenge completed — nice work.');
      } else {
        await resetChallenge(status.def.id, status.periodKey);
        toast.show('Challenge reset');
      }
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  return (
    <>
      <PageHeader title="Learn" description="Optional challenges that build useful habits: reviewing, planning and saving. None of them are about spending less for its own sake." />
      <LearnTabs />

      <section aria-label="Challenge progress" className="mb-8 grid gap-5 rounded-xl border border-line bg-surface p-5 shadow-card sm:grid-cols-[auto_1fr] sm:items-end">
        <div>
          <p className="text-[13px] font-medium text-ink-2">Challenges completed</p>
          <p className="display num mt-1 text-[32px] leading-none font-semibold">{totalCompleted}</p>
          <p className="mt-1 text-[12px] text-ink-3">Weekly challenges can be completed once per week.</p>
        </div>
        <div>
          <div className="flex h-20 items-end gap-2" role="img" aria-label={`Completions per month: ${history.map((h) => `${fmt.month(h.month, 'short')} ${h.count}`).join(', ')}`}>
            {history.map((h) => (
              <div key={h.month} className="flex flex-1 flex-col items-center gap-1">
                <span className="num text-[11px] text-ink-3">{h.count || ''}</span>
                <span className={cn('w-full max-w-10 rounded-t-[4px]', h.count ? 'bg-accent' : 'bg-line')} style={{ height: `${Math.max(4, (h.count / maxHistory) * 52)}px` }} />
                <span className="text-[11px] text-ink-3">{fmt.month(h.month, 'short').split(' ')[0]}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <ul className="grid gap-3 md:grid-cols-2">
        {statuses.map((status) => {
          const { def, state, check } = status;
          const completable = canComplete(status);
          return (
            <li key={def.id} className={cn('flex flex-col rounded-xl border bg-surface p-5 shadow-card', state === 'completed' ? 'border-accent/40' : 'border-line')}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={def.cadence === 'weekly' ? 'info' : 'neutral'}>{def.cadence === 'weekly' ? 'Weekly' : 'One-time'}</Badge>
                {state === 'completed' && (
                  <Badge tone="positive">
                    <CircleCheck className="size-3" aria-hidden="true" /> Done{def.cadence === 'weekly' ? ' this week' : ''}
                  </Badge>
                )}
                {state === 'in-progress' && <Badge tone="attention">In progress</Badge>}
                {status.timesCompleted > 1 && <span className="text-[12px] text-ink-3">Completed {status.timesCompleted} times</span>}
              </div>
              <h2 className="mt-2 text-[16px] font-semibold">{def.title}</h2>
              <p className="mt-1 text-sm text-ink-2">{def.description}</p>
              <p className="mt-2 text-[13px] text-ink-3">
                <span className="font-medium text-ink-2">Why: </span>
                {def.why}
              </p>
              {check && state !== 'completed' && (
                <p className={cn('mt-3 flex items-start gap-1.5 rounded-lg px-3 py-2 text-[13px]', check.met ? 'bg-accent-soft text-accent-strong dark:text-accent' : 'bg-sunken text-ink-2')}>
                  {def.verification === 'auto' && check.met && <CircleCheck className="mt-px size-4 shrink-0" aria-hidden="true" />}
                  <span>{check.detail}</span>
                </p>
              )}
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                {state === 'not-started' && (
                  <Button size="sm" icon={<Flag className="size-3.5" aria-hidden="true" />} onClick={() => act(status, 'start')}>
                    Start
                  </Button>
                )}
                {state !== 'completed' && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => act(status, 'complete')}
                    disabled={!completable}
                    title={!completable ? 'ClearSpend will enable this once it sees the habit in your data.' : undefined}
                  >
                    Mark complete
                  </Button>
                )}
                {state !== 'not-started' && (
                  <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" aria-hidden="true" />} onClick={() => act(status, 'reset')}>
                    Reset
                  </Button>
                )}
                <Link to={def.link.to} className="ml-auto inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
                  {def.link.label} <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
              {!completable && state !== 'completed' && def.verification === 'auto' && (
                <p className="mt-2 text-[12px] text-ink-3">This one completes from your data — “Mark complete” unlocks when the check above passes.</p>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
