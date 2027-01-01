import type { ReactNode } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';

function Block({ className }: { className: string }) {
  return <div className={`rounded-md bg-[var(--paper-muted)] ${className}`} />;
}

/** Misma diagramación que la portada, para que nada salte al llegar las noticias. */
export function FrontSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Cargando tu diario…</span>
      <div aria-hidden="true" className="animate-pulse motion-reduce:animate-none">
        <Block className="mt-2 h-5 w-64 max-w-full" />
        <div className="mt-6 grid gap-8 lg:grid-cols-[2fr_1fr]">
          <div>
            <Block className="-mx-4 aspect-[16/9] rounded-none sm:mx-0 sm:rounded-md lg:aspect-[2/1]" />
            <Block className="mt-4 h-4 w-24" />
            <Block className="mt-3 h-9 w-full" />
            <Block className="mt-2 h-9 w-3/5" />
            <Block className="mt-4 h-4 w-full" />
            <Block className="mt-2 h-4 w-4/5" />
          </div>
          <div className="space-y-6">
            <Block className="h-7 w-52" />
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="space-y-2">
                <Block className="h-3 w-20" />
                <Block className="h-4 w-full" />
                <Block className="h-3.5 w-4/5" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

interface FrontMessageProps {
  title: string;
  children: ReactNode;
  action?: { label: string; busyLabel: string; busy: boolean; run: () => void };
}

export function FrontMessage({ title, children, action }: FrontMessageProps) {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-3 py-16 text-center sm:py-24">
      <h2 className="font-editorial text-4xl leading-tight text-[var(--ink)]">{title}</h2>
      <p className="text-[15px] leading-relaxed text-[var(--ink-soft)]">{children}</p>
      {action && (
        <button
          type="button"
          onClick={action.run}
          disabled={action.busy}
          className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-ink)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-80"
        >
          {action.busy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          {action.busy ? action.busyLabel : action.label}
        </button>
      )}
    </div>
  );
}
