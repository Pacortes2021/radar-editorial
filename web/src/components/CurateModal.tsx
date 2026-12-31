import { useEffect, useState } from 'react';
import { Check, Copy, Sparkles, X } from 'lucide-react';
import { api } from '../api';

interface CurateModalProps {
  open: boolean;
  onClose: () => void;
}

export function CurateModal({ open, onClose }: CurateModalProps) {
  const [info, setInfo] = useState<{ prompt: string; steps: string[]; skillPath: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    api
      .getAntigravityPrompt()
      .then((res) => setInfo(res))
      .catch(() => setInfo(null));
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!info) return;
    await navigator.clipboard.writeText(info.prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-3xl border border-[var(--line)] bg-[var(--paper-elevated)] p-6 shadow-xl sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ok-soft)] px-3 py-1 text-xs font-semibold text-[var(--ok)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Sin API keys ni Ollama</span>
            </div>
            <h2 className="font-editorial text-3xl text-[var(--ink)]">Curar hoy con Antigravity</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="rounded-xl p-1.5 text-[var(--ink-soft)] hover:bg-[var(--paper-muted)] hover:text-[var(--ink)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-[var(--ink-soft)]">
          {(info?.steps ?? []).map((step, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-bold text-[var(--accent)]">
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>

        {info && (
          <div className="mt-5 space-y-2">
            <p className="text-xs font-semibold text-[var(--ink)]">Mensaje listo para pegar en Antigravity:</p>
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--paper)] p-4 text-sm text-[var(--ink)]">
              {info.prompt}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <span className="truncate text-[11px] text-[var(--ink-soft)]">Skill incluido en el proyecto</span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copiado' : 'Copiar mensaje'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
