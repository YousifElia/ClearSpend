import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { shiftMonth } from '../../domain/dates';
import type { MonthKey } from '../../domain/types';
import { cn } from '../../lib/cn';
import { IconButton } from './Button';

/** Page masthead: the title set in the display face over a warm rule; actions sit on the baseline. */
export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-col gap-3 border-b border-line pb-4 sm:mb-7 sm:flex-row sm:items-end sm:justify-between sm:gap-4 sm:pb-5">
      <div className="min-w-0">
        <h1 className="display text-[28px] leading-[1.1] font-semibold sm:text-[36px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[14px] text-ink-2 sm:mt-2 sm:text-[15px]">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/**
 * Surface vocabulary. Not everything is a card:
 * - card: paper with a hairline, for working lists and forms
 * - sage: tinted, borderless, for secondary or supporting material
 * - plain: no box, opened by a rule, for sections that sit on the page itself
 * - forest: the deep shell colour, reserved for one featured block per screen
 */
export type PanelVariant = 'card' | 'sage' | 'plain' | 'forest';

const panelVariants: Record<PanelVariant, string> = {
  card: 'rounded-xl border border-line bg-surface shadow-card',
  sage: 'rounded-2xl bg-sage',
  plain: 'border-t border-ink/80',
  forest: 'rounded-2xl bg-forest text-on-forest ring-1 ring-forest-line ring-inset dark:bg-forest-2',
};

interface PanelProps {
  variant?: PanelVariant;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  as?: 'section' | 'div' | 'article';
  id?: string;
}

export function Panel({ variant = 'card', title, description, action, children, className, bodyClassName, as: Tag = 'section', id }: PanelProps) {
  const plain = variant === 'plain';
  const forest = variant === 'forest';
  return (
    <Tag id={id} className={cn(panelVariants[variant], className)}>
      {(title || action) && (
        <div className={cn('flex items-start justify-between gap-3', plain ? 'pt-3' : 'px-5 pt-4')}>
          <div className="min-w-0">
            {title && <h2 className={cn('display text-[18px] leading-snug font-semibold', forest ? 'text-on-forest' : 'text-ink')}>{title}</h2>}
            {description && <p className={cn('mt-0.5 text-[13px]', forest ? 'text-on-forest-2' : 'text-ink-3')}>{description}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={cn(plain ? 'pt-3' : 'px-5 pt-3 pb-5', bodyClassName)}>{children}</div>
    </Tag>
  );
}

/** A quiet text link used for "see all" style actions. */
export function TextLink({ to, children, className, onForest }: { to: string; children: ReactNode; className?: string; onForest?: boolean }) {
  return (
    <Link
      to={to}
      className={cn(
        'inline-flex min-h-6 items-center gap-1 text-[13px] font-semibold underline-offset-4 hover:underline',
        onForest ? 'text-lime' : 'text-accent',
        className,
      )}
    >
      {children}
    </Link>
  );
}

export type Tone = 'neutral' | 'positive' | 'attention' | 'danger' | 'info' | 'sample';

const badgeTones: Record<Tone, string> = {
  neutral: 'bg-subtle text-ink-2 border-line',
  positive: 'bg-accent-soft text-accent-strong border-transparent dark:text-accent',
  attention: 'bg-warn-soft text-warn border-transparent',
  danger: 'bg-danger-soft text-danger border-transparent',
  info: 'bg-info-soft text-info border-transparent',
  /** Sample (made-up) records: dashed, so they read as "not real" even without colour. */
  sample: 'bg-transparent text-info border-dashed border-info/70',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-px text-[12px] leading-[18px] font-semibold whitespace-nowrap', badgeTones[tone], className)}>{children}</span>;
}

export function EmptyState({ icon, title, children, actions, compact }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; actions?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn('flex flex-col items-center text-center', compact ? 'py-6' : 'py-12')}>
      {icon && <div className="mb-3 flex size-11 items-center justify-center rounded-xl bg-sage text-accent">{icon}</div>}
      <h3 className={cn('display font-semibold text-ink', compact ? 'text-[16px]' : 'text-[19px]')}>{title}</h3>
      {children && <div className="mt-1 max-w-sm text-sm text-ink-2">{children}</div>}
      {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

interface ProgressBarProps {
  /** 0–100+ */
  value: number;
  tone?: 'accent' | 'warn' | 'danger' | 'neutral' | 'custom';
  color?: string;
  /** Optional marker (0–100) showing where you'd expect to be, e.g. how much of the month has passed. */
  marker?: number | null;
  markerLabel?: string;
  size?: 'sm' | 'md';
  label: string;
}

export function ProgressBar({ value, tone = 'accent', color, marker, markerLabel, size = 'md', label }: ProgressBarProps) {
  const width = Math.max(0, Math.min(100, value));
  const fill = { accent: 'bg-accent', warn: 'bg-warn', danger: 'bg-danger', neutral: 'bg-ink-3', custom: '' }[tone];
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(value, 100))}
      aria-valuetext={`${Math.round(value)}%`}
      className={cn('relative w-full', size === 'sm' ? 'h-1.5' : 'h-2')}
    >
      <div className="absolute inset-0 overflow-hidden rounded-full bg-sunken ring-1 ring-line ring-inset">
        {/* Scaled, not resized, so the change animates on the compositor. */}
        <div className={cn('bar-grow h-full w-full origin-left', fill)} style={{ transform: `scaleX(${width / 100})`, backgroundColor: tone === 'custom' ? color : undefined }} />
      </div>
      {marker !== null && marker !== undefined && marker > 0 && marker < 100 && (
        <div className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-ink" style={{ left: `calc(${marker}% - 1px)` }} title={markerLabel} aria-hidden="true" />
      )}
    </div>
  );
}

export function MonthSwitcher({ month, onChange, current, format }: { month: MonthKey; onChange: (m: MonthKey) => void; current: MonthKey; format: (m: MonthKey) => string }) {
  return (
    <div className="flex items-center gap-0.5 rounded-lg border border-line-strong bg-surface p-0.5" role="group" aria-label="Reporting month">
      <IconButton label="Previous month" size="sm" onClick={() => onChange(shiftMonth(month, -1))}>
        <ChevronLeft className="size-4" aria-hidden="true" />
      </IconButton>
      <span className="min-w-32 text-center text-sm font-medium" aria-live="polite">
        {format(month)}
      </span>
      <IconButton label="Next month" size="sm" onClick={() => onChange(shiftMonth(month, 1))} disabled={month >= shiftMonth(current, 12)}>
        <ChevronRight className="size-4" aria-hidden="true" />
      </IconButton>
      {month !== current && (
        <button type="button" onClick={() => onChange(current)} className="press ml-1 rounded-md px-2 py-1.5 text-[13px] font-semibold text-accent hover:bg-accent-soft">
          This month
        </button>
      )}
    </div>
  );
}

export function SrOnly({ children }: { children: ReactNode }) {
  return <span className="sr-only">{children}</span>;
}

export function KeyValue({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: 'positive' | 'danger' | 'muted' }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <span className="text-ink-2">{label}</span>
      <span className={cn('num font-medium', tone === 'positive' && 'text-accent', tone === 'danger' && 'text-danger', tone === 'muted' && 'text-ink-3')}>{value}</span>
    </div>
  );
}
