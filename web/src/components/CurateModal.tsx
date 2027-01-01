import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api } from '../api';
import { copyText } from '../lib/clipboard';
import { Modal } from './Modal';

interface CurateModalProps {
  open: boolean;
  onClose: () => void;
}

export function CurateModal({ open, onClose }: CurateModalProps) {
  const [info, setInfo] = useState<{ prompt: string; steps: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (!open) return;
    setFailed(false);
    setCopyState('idle');
    api
      .getAntigravityPrompt()
      .then(setInfo)
      .catch(() => setFailed(true));
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!info) return;
    setCopyState((await copyText(info.prompt)) ? 'copied' : 'failed');
  };

  return (
    <Modal title="Curar con Antigravity" onClose={onClose}>
      {failed ? (
        <p className="mt-4 text-sm leading-relaxed text-[var(--ink-soft)]">
          No se pudo preparar el mensaje. Revisa que Radar Editorial siga abierto en tu computador.
        </p>
      ) : (
        info && (
          <>
            <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[var(--ink-soft)]">
              {info.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p className="mt-5 rounded-xl bg-[var(--paper)] p-4 text-sm leading-relaxed break-words select-all">
              {info.prompt}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-ink)] transition hover:opacity-90"
              >
                {copyState === 'copied' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copyState === 'copied' ? 'Copiado' : 'Copiar mensaje'}</span>
              </button>
              {copyState === 'failed' && (
                <span role="status" className="text-sm text-[var(--ink-soft)]">
                  No se pudo copiar. Selecciona el texto y cópialo a mano.
                </span>
              )}
            </div>
          </>
        )
      )}
    </Modal>
  );
}
