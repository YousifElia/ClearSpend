import { ArrowRight, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/Primitives';
import type { Insight } from '../../domain/insights/types';
import { cn } from '../../lib/cn';

const toneStyles = {
  positive: { icon: CircleCheck, color: 'text-accent', chip: 'bg-accent-soft' },
  neutral: { icon: Info, color: 'text-info', chip: 'bg-info-soft' },
  attention: { icon: TriangleAlert, color: 'text-warn', chip: 'bg-warn-soft' },
} as const;

const basisLabel = { observed: 'Observed', estimate: 'Estimate', mixed: 'Observed + estimate' } as const;

export function InsightCard({ insight, compact }: { insight: Insight; compact?: boolean }) {
  const tone = toneStyles[insight.tone];
  const [showAssumptions, setShowAssumptions] = useState(false);
  const assumptionsId = useId();
  const Icon = tone.icon;

  if (compact) {
    return (
      <article className="flex gap-3 py-3">
        <Icon className={cn('mt-0.5 size-4 shrink-0', tone.color)} aria-hidden="true" />
        <div className="min-w-0 text-sm">
          <p className="font-medium text-ink">{insight.title}</p>
          <p className="mt-0.5 text-ink-2">{insight.action}</p>
          {insight.link && (
            <Link to={insight.link.to} className="mt-1 inline-flex min-h-6 items-center gap-1 text-[13px] font-semibold text-accent underline-offset-4 hover:underline">
              {insight.link.label}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </article>
    );
  }

  // Records first: the transactions behind the insight, then any link elsewhere (a budget, goals).
  const primary = insight.records ?? insight.link;
  const secondary = insight.records && insight.link ? insight.link : null;

  return (
    <article className="grid gap-x-10 gap-y-4 py-6 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="flex min-w-0 items-start gap-3.5">
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', tone.chip, tone.color)} aria-hidden="true">
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="display text-[19px] leading-snug font-semibold text-ink">{insight.title}</h3>
          <dl className="mt-3 grid max-w-[68ch] gap-2.5 text-[15px]">
            <div>
              <dt className="text-[13px] font-semibold text-ink-2">Why it matters</dt>
              <dd className="mt-0.5 text-ink-2">{insight.why}</dd>
            </div>
            <div>
              <dt className="text-[13px] font-semibold text-ink-2">What you can do</dt>
              <dd className="mt-0.5 text-ink">{insight.action}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            {primary && (
              <Link to={primary.to} className="inline-flex min-h-6 items-center gap-1 text-sm font-semibold text-accent underline-offset-4 hover:underline">
                {primary.label}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            )}
            {secondary && (
              <Link to={secondary.to} className="inline-flex min-h-6 items-center text-[13px] font-semibold text-ink-2 underline underline-offset-4 hover:text-ink">
                {secondary.label}
              </Link>
            )}
            <Badge tone={insight.basis === 'observed' ? 'neutral' : 'attention'}>{basisLabel[insight.basis]}</Badge>
            {insight.assumptions && insight.assumptions.length > 0 && (
              <button
                type="button"
                className="min-h-6 text-[13px] font-semibold text-ink-2 underline decoration-dotted underline-offset-2 hover:text-ink"
                aria-expanded={showAssumptions}
                aria-controls={assumptionsId}
                onClick={() => setShowAssumptions((v) => !v)}
              >
                {showAssumptions ? 'Hide assumptions' : 'Show assumptions'}
              </button>
            )}
          </div>
          {showAssumptions && insight.assumptions && (
            <ul id={assumptionsId} className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-ink-2">
              {insight.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {insight.evidence.length > 0 && (
        <dl className="self-start border-t border-line pt-3 max-lg:ml-12 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6" aria-label="Figures behind this insight">
          {insight.evidence.map((e, index) => (
            <div key={`${index}-${e.label}`} className="flex items-baseline justify-between gap-3 py-1 text-[13px]">
              <dt className="text-ink-2">{e.label}</dt>
              <dd className="num font-semibold text-ink">{e.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </article>
  );
}
