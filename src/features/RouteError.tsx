import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router';

/**
 * Shown when a page throws while rendering. It never hides the failure, never shows record
 * contents (error messages may include them), and reassures that stored data is untouched.
 */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  useEffect(() => {
    // Log the kind of error only — messages can contain financial details.
    console.error('ClearSpend page error', error instanceof Error ? error.name : isRouteErrorResponse(error) ? error.status : 'unknown');
  }, [error]);

  return (
    <div className="mx-auto max-w-lg px-6 py-20" role="alert">
      <h1 className="display text-2xl font-semibold">{notFound ? 'Page not found' : 'Something went wrong on this page'}</h1>
      <p className="mt-3 text-ink-2">
        {notFound
          ? 'That address doesn’t exist in ClearSpend.'
          : 'ClearSpend hit an unexpected problem while showing this page. Your records are stored in this browser and weren’t changed by this error.'}
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <button type="button" onClick={() => window.location.reload()} className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-on-accent">
          Reload
        </button>
        <a href="/" className="inline-flex h-10 items-center rounded-lg border border-line bg-surface px-4 text-sm font-medium">
          Go to Home
        </a>
      </div>
      {!notFound && <p className="mt-6 text-[13px] text-ink-3">If this keeps happening, download a backup from Settings → Data as soon as the app opens again.</p>}
    </div>
  );
}
