import { useEffect, useState } from 'react';
import { Check, Copy, Smartphone } from 'lucide-react';
import { api } from '../api';
import { copyText } from '../lib/clipboard';
import { Modal } from './Modal';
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
    if (!(await copyText(info.accessUrl))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal title="Abrir en tu celular" onClose={onClose}>
      <p className="mt-2 text-sm leading-relaxed text-[var(--ink-soft)]">
        Conecta el celular a la misma red Wi-Fi de este computador y escanea el código con la cámara.
      </p>
        {info ? (
          <div className="mt-5 space-y-4">
            <div className="flex justify-center">
              <div
                className="w-48 overflow-hidden rounded-2xl border border-[var(--line)] bg-[#fffdf9] p-2.5 shadow-sm [&>svg]:h-full [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: info.qrSvg }}
              />
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--paper)] py-1 pr-1 pl-3">
              <Smartphone className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--ink)]">
                {info.mobileUrl}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-[var(--accent)] hover:underline"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>

            <p className="text-center text-sm text-[var(--ink-soft)]">
              Clave de acceso:{' '}
              <strong className="font-semibold tracking-widest text-[var(--ink)] select-all">{info.accessKey}</strong>
            </p>

            <div className="space-y-1.5 rounded-xl bg-[var(--paper)] p-4 text-sm leading-relaxed text-[var(--ink-soft)]">
              <p className="font-semibold text-[var(--ink)]">Para instalarlo como app:</p>
              <p>• <strong>iPhone (Safari):</strong> toca Compartir → <em>Agregar a inicio</em>.</p>
              <p>• <strong>Android (Chrome):</strong> menú ⋮ → <em>Agregar a pantalla principal</em>.</p>
              <p>El QR ya incluye la clave. Si la app instalada te la pide, escríbela una sola vez.</p>
            </div>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-[var(--ink-soft)]">Generando código QR...</p>
        )}
    </Modal>
  );
}
