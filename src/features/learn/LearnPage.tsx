import { ChevronRight, CircleCheck, Clock } from 'lucide-react';
import { Link } from 'react-router';
import { PageHeader, ProgressBar } from '../../components/ui/Primitives';
import { LESSONS, TRACKS } from '../../content/lessons';
import { suggestLessons } from '../../domain/learning';
import { useData } from '../../hooks/useData';
import { useLearningData } from '../../hooks/useLearningData';
import { cn } from '../../lib/cn';
import { LearnTabs } from './LearnTabs';

export function LearnPage() {
  const { lessonProgress } = useData();
  const completed = new Set(lessonProgress.map((p) => p.lessonId));
  const done = LESSONS.filter((l) => completed.has(l.id)).length;
  const next = LESSONS.find((l) => !completed.has(l.id));
  const learningData = useLearningData();
  const suggestions = suggestLessons(learningData, completed);

  return (
    <>
      <PageHeader title="Learn" description="Short, practical lessons on everyday money skills. Each takes a few minutes and ends with something you can try in ClearSpend." />
      <LearnTabs />

      <section aria-label="Your progress" className="mb-10 grid gap-6 rounded-2xl bg-sage p-5 sm:p-6 md:grid-cols-[1fr_1.4fr]">
        <div>
          <p className="text-[13px] font-semibold text-ink-2">Lessons completed</p>
          <p className="figure mt-1 text-[40px] leading-none">
            {done} <span className="font-sans text-lg font-normal tracking-normal text-ink-2">of {LESSONS.length}</span>
          </p>
          <div className="mt-4">
            <ProgressBar value={(done / LESSONS.length) * 100} label="Lessons completed" />
          </div>
          {next ? (
            <Link to={`/learn/${next.id}`} className="mt-4 inline-flex min-h-6 items-center gap-1 text-sm font-semibold text-accent underline-offset-4 hover:underline">
              {done === 0 ? 'Start with' : 'Up next:'} {next.title}
              <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          ) : (
            <p className="mt-4 text-sm font-semibold text-accent">You’ve completed every lesson. Revisit any of them whenever you like.</p>
          )}
        </div>
        <ul className="grid gap-x-6 gap-y-4 self-center sm:grid-cols-2">
          {TRACKS.map((track) => {
            const lessons = LESSONS.filter((l) => l.track === track);
            const trackDone = lessons.filter((l) => completed.has(l.id)).length;
            return (
              <li key={track}>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-semibold">{track}</span>
                  <span className="num text-[12px] font-semibold text-ink-2">
                    {trackDone}/{lessons.length}
                  </span>
                </div>
                <div className="mt-2 flex gap-1" aria-hidden="true">
                  {lessons.map((l) => (
                    <span key={l.id} className={cn('h-1.5 flex-1 rounded-full', completed.has(l.id) ? 'bg-accent' : 'bg-sage-strong')} />
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {suggestions.length > 0 && (
        <section aria-labelledby="suggested-title" className="mb-12 rounded-2xl bg-forest p-5 text-on-forest ring-1 ring-forest-line ring-inset sm:p-6 dark:bg-forest-2">
          <h2 id="suggested-title" className="display text-[20px] leading-snug font-semibold">
            Suggested for you
          </h2>
          <p className="mt-1 text-[13px] text-on-forest-2">Picked from what you’ve recorded, with the reason for each.</p>
          <ul className="mt-4 grid gap-x-8 border-t border-forest-line md:grid-cols-2 md:border-t-0">
            {suggestions.map((s) => {
              const lesson = LESSONS.find((l) => l.id === s.lessonId)!;
              return (
                <li key={s.lessonId} className="border-b border-forest-line md:border-t md:border-b-0">
                  <Link to={`/learn/${lesson.id}`} className="group flex h-full items-start gap-3 py-4">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold text-on-forest group-hover:text-lime">{lesson.title}</span>
                      <span className="mt-0.5 block text-sm text-on-forest-2">Why this one: {s.reason}</span>
                    </span>
                    <ChevronRight className="mt-0.5 size-4 shrink-0 text-lime transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2">
        {TRACKS.map((track) => {
          const headingId = `track-${track.toLowerCase().replace(/\s+/g, '-')}`;
          return (
            <section key={track} aria-labelledby={headingId}>
              <h2 id={headingId} className="display border-b border-ink/80 pb-2 text-[21px] leading-snug font-semibold">
                {track}
              </h2>
              <ul className="divide-y divide-line">
                {LESSONS.filter((l) => l.track === track).map((lesson) => {
                  const isDone = completed.has(lesson.id);
                  return (
                    <li key={lesson.id}>
                      <Link to={`/learn/${lesson.id}`} className="group -mx-2 flex items-start gap-3 rounded-lg px-2 py-3.5 transition-colors hover:bg-subtle">
                        <span
                          className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full', isDone ? 'text-accent' : 'border-[1.5px] border-control')}
                          aria-hidden="true"
                        >
                          {isDone && <CircleCheck className="size-5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-semibold group-hover:text-accent">{lesson.title}</span>
                          <span className="mt-0.5 block text-sm text-ink-2">{lesson.summary}</span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-0.5 pt-0.5 text-[12px] text-ink-3">
                          <span className="num inline-flex items-center gap-1">
                            <Clock className="size-3.5" aria-hidden="true" /> {lesson.minutes} min
                          </span>
                          {isDone && <span className="font-semibold text-accent">Completed</span>}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <p className="mt-10 text-[12px] text-ink-3">These lessons are general financial education. They aren’t personalized legal, tax, investment or professional financial advice.</p>
    </>
  );
}
