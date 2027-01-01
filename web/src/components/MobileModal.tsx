import { useEffect, useState } from 'react';
import { Check, Copy, Smartphone, Wifi, X } from 'lucide-react';
import { api } from '../api';
import type { NetworkInfo } from '../../../shared/types';

interface MobileModalProps {
  open: boolean;
  onClose: () => void;
}

export function MobileModal({ open, onClose }: MobileModalProps) {
  const [info, setInfo] = useState<NetworkInfo | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    api
      .getNetworkInfo()
      .then((res) => setInfo(res))
      .catch(() => setInfo(null));
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!info) return;
    await navigator.clipboard.writeText(info.accessUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Abrir en el celular"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-[var(--line)] bg-[var(--paper-elevated)] p-6 shadow-xl sm:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
              <Wifi className="h-3.5 w-3.5" />
              <span>Misma red Wi-Fi de tu casa</span>
            </div>
            <h2 className="font-editorial text-3xl text-[var(--ink)]">Abrir en tu celular</h2>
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

        {info ? (
          <div className="mt-5 space-y-4">
            <div className="flex justify-center">
              <div
                className="w-48 overflow-hidden rounded-2xl border border-[var(--line)] bg-[#fffdf9] p-2.5 shadow-sm [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: info.qrSvg }}
              />
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2">
              <Smartphone className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--ink)]">
                {info.mobileUrl}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--paper-muted)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:text-[var(--accent)]"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>

            <p className="text-center text-xs text-[var(--ink-soft)]">
              Clave de acceso:{' '}
              <strong className="font-semibold tracking-widest text-[var(--ink)] select-all">{info.accessKey}</strong>
            </p>

            <div className="space-y-1.5 rounded-2xl bg-[var(--paper)] p-3.5 text-xs leading-relaxed text-[var(--ink-soft)]">
              <p className="font-semibold text-[var(--ink)]">Para instalarlo como app:</p>
              <p>• <strong>iPhone (Safari):</strong> toca Compartir → <em>Agregar a inicio</em>.</p>
              <p>• <strong>Android (Chrome):</strong> menú ⋮ → <em>Agregar a pantalla principal</em>.</p>
              <p>El QR ya incluye la clave. Si la app instalada te la pide, escríbela una sola vez.</p>
            </div>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-[var(--ink-soft)]">Generando código QR...</p>
        )}
      </div>
    </div>
  );
}
