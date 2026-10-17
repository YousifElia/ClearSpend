import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { onUpdateReady } from '../../pwa';
import { Button } from '../ui/Button';

/** "A new version is ready" for the installed app. Renders nothing until an update has downloaded. */
export function UpdateBanner() {
  const [apply, setApply] = useState<(() => void) | null>(null);

  useEffect(() => onUpdateReady((next) => setApply(() => next)), []);

  if (!apply) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-[14px] shadow-pop lg:bottom-6"
    >
      <p className="min-w-0 flex-1 text-ink">A new version of ClearSpend is ready.</p>
      <Button size="sm" variant="primary" icon={<RefreshCw className="size-3.5" aria-hidden="true" />} onClick={apply}>
        Reload
      </Button>
    </div>
  );
}
