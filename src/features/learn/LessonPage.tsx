import { ArrowLeft, ArrowRight, CircleCheck, Clock } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Badge, EmptyState } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { findLesson, LESSONS } from '../../content/lessons';
import { userMessage } from '../../data/errors';
import { completeLesson, resetLesson } from '../../data/learning';
import { localDateOf } from '../../domain/dates';
import { lessonFacts } from '../../domain/learning';
import { useData } from '../../hooks/useData';
import { useLearningData } from '../../hooks/useLearningData';
import { useFormat } from '../../hooks/useFormat';
import { cn } from '../../lib/cn';

export function LessonPage() {
  const { lessonId = '' } = useParams();
  const lesson = findLesson(lessonId);
  const { lessonProgress } = useData();
  const fmt = useFormat();
  const toast = useToast();
  const quizId = useId();
  const [choice, setChoice] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const learningData = useLearningData();

  // Reset the quick check when moving between lessons.
  useEffect(() => {
    setChoice(null);
    setChecked(false);
  }, [lessonId]);

  if (!lesson) {
    return (
      <EmptyState title="Lesson not found" actions={<ButtonLink to="/learn">Back to lessons</ButtonLink>}>
        It may have been renamed. All lessons are listed in Learn.
      </EmptyState>
    );
  }

  const progress = lessonProgress.find((p) => p.lessonId === lesson.id);
  const facts = lessonFacts(lesson.id, learningData);
  const index = LESSONS.findIndex((l) => l.id === lesson.id);
  const next = LESSONS[index + 1];
  const previous = LESSONS[index - 1];

  const toggleComplete = async () => {
    try {
      if (progress) {
        await resetLesson(lesson.id);
        toast.show('Lesson marked as not completed');
      } else {
        await completeLesson(lesson.id);
        toast.success('Lesson completed');
      }
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  return (
    <article className="mx-auto max-w-2xl" key={lesson.id}>
      <Link to="/learn" className="inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> All lessons
      </Link>
      <header className="mt-4">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
          <Badge>{lesson.track}</Badge>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden="true" /> {lesson.minutes} min read
          </span>
          {progress && (
            <span className="inline-flex items-center gap-1 font-medium text-accent">
              <CircleCheck className="size-3.5" aria-hidden="true" /> Completed {fmt.date(localDateOf(progress.completedAt))}
            </span>
          )}
        </div>
        <h1 className="display mt-3 text-[30px] leading-tight font-semibold sm:text-[36px]">{lesson.title}</h1>
        <p className="mt-2 text-[17px] text-ink-2">{lesson.summary}</p>
      </header>

      <div className="mt-6 space-y-4 text-[16px] leading-relaxed text-ink">
        {lesson.concept.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>

      <section className="mt-8 rounded-2xl bg-sage p-5 sm:p-6" aria-labelledby={`${quizId}-example`}>
        <h2 id={`${quizId}-example`} className="display text-[18px] leading-snug font-semibold text-ink">
          Example · {lesson.example.title}
        </h2>
        <ul className="num mt-3 space-y-1.5 text-[15px]">
          {lesson.example.lines.map((line) => (
            <li key={line} className="flex gap-2">
              <span className="mt-2.5 size-1 shrink-0 rounded-full bg-ink-2" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6 rounded-xl border border-line bg-surface p-5 shadow-card" aria-labelledby={`${quizId}-records`}>
        <h2 id={`${quizId}-records`} className="display text-[18px] leading-snug font-semibold text-ink">
          From your records
        </h2>
        {facts?.facts ? (
          <>
            <ul className="num mt-2 space-y-1.5 text-[15px]">
              {facts.facts.map((fact) => (
                <li key={fact} className="flex gap-2">
                  <span className="mt-2.5 size-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                  {fact}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[12px] text-ink-3">Calculated from what you’ve recorded in ClearSpend, which may not include everything.</p>
          </>
        ) : (
          <p className="mt-2 text-sm text-ink-2">{facts?.pending ?? 'This lesson doesn’t use your records.'}</p>
        )}
      </section>

      <section className="mt-6 rounded-2xl bg-forest p-5 text-on-forest ring-1 ring-forest-line ring-inset sm:p-6 dark:bg-forest-2" aria-labelledby={`${quizId}-exercise`}>
        <h2 id={`${quizId}-exercise`} className="display text-[20px] leading-snug font-semibold">
          Try it
        </h2>
        <p className="mt-1.5 text-[16px] font-semibold">{lesson.exercise.prompt}</p>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-[15px] text-on-forest-2 marker:text-lime">
          {lesson.exercise.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        {lesson.exercise.link && (
          <ButtonLink to={lesson.exercise.link.to} variant="highlight" size="sm" className="mt-5" icon={<ArrowRight className="size-4" aria-hidden="true" />}>
            {lesson.exercise.link.label}
          </ButtonLink>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-line bg-surface p-5 shadow-card" aria-labelledby={`${quizId}-q`}>
        <h2 id={`${quizId}-q`} className="display text-[18px] leading-snug font-semibold text-ink">
          Quick check
        </h2>
        <fieldset className="mt-2">
          <legend className="text-[16px] font-medium">{lesson.check.question}</legend>
          <div className="mt-3 grid gap-2">
            {lesson.check.options.map((option, i) => {
              const correct = checked && i === lesson.check.answer;
              const wrong = checked && choice === i && i !== lesson.check.answer;
              return (
                <label
                  key={option}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-[15px]',
                    correct ? 'border-accent bg-accent-soft' : wrong ? 'border-danger/50 bg-danger-soft' : choice === i ? 'border-ink-3' : 'border-line hover:border-line-strong',
                  )}
                >
                  <input
                    type="radio"
                    name={quizId}
                    checked={choice === i}
                    onChange={() => {
                      setChoice(i);
                      setChecked(false);
                    }}
                    className="accent-[var(--cs-accent)]"
                  />
                  {option}
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className="mt-3 flex items-center gap-3">
          <Button size="sm" onClick={() => setChecked(true)} disabled={choice === null}>
            Check answer
          </Button>
        </div>
        {checked && choice !== null && (
          <p className={cn('mt-3 text-sm', choice === lesson.check.answer ? 'text-accent' : 'text-ink')} role="status">
            <strong className="font-semibold">{choice === lesson.check.answer ? 'Right.' : 'Not quite.'}</strong> {lesson.check.explanation}
          </p>
        )}
      </section>

      <section className="mt-6" aria-labelledby={`${quizId}-takeaways`}>
        <h2 id={`${quizId}-takeaways`} className="display text-[18px] leading-snug font-semibold text-ink">
          Key takeaways
        </h2>
        <ul className="mt-2 space-y-1.5 text-[15px]">
          {lesson.takeaways.map((t) => (
            <li key={t} className="flex gap-2">
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
              {t}
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6">
        <Button variant={progress ? 'secondary' : 'primary'} onClick={toggleComplete} icon={<CircleCheck className="size-4" aria-hidden="true" />}>
          {progress ? 'Mark as not completed' : 'Mark lesson complete'}
        </Button>
        <div className="flex flex-wrap gap-2">
          {previous && (
            <ButtonLink to={`/learn/${previous.id}`} variant="ghost" icon={<ArrowLeft className="size-4" aria-hidden="true" />}>
              Previous
            </ButtonLink>
          )}
          {next && (
            <ButtonLink to={`/learn/${next.id}`} variant="ghost">
              Next lesson <ArrowRight className="size-4" aria-hidden="true" />
            </ButtonLink>
          )}
        </div>
      </div>
      <p className="mt-6 text-[12px] text-ink-3">General financial education — not personalized legal, tax, investment or professional financial advice.</p>
    </article>
  );
}
