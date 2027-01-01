import { useEffect, useRef } from 'react';
import { History, Moon, SlidersHorizontal, Smartphone, Sparkles, Sun, type LucideIcon } from 'lucide-react';
import { IS_CLOUD_MODE } from '../api';
import type { TabId } from './SiteHeader';

interface AppMenuProps {
  open: boolean;
  dark: boolean;
  onClose: () => void;
  onSelectTab: (tab: TabId) => void;
  onCurate: () => void;
  onOpenMobile: () => void;
  onToggleTheme: () => void;
}

/** En el computador cuelga del botón "Más opciones"; en el celular sube desde la barra de abajo. */
export function AppMenu({
  open,
  dark,
  onClose,
  onSelectTab,
  onCurate,
  onOpenMobile,
  onToggleTheme,
}: AppMenuProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // Safari no enfoca los botones al tocarlos: se busca el que abrió el menú por su marca.
    const trigger = [...document.querySelectorAll<HTMLElement>('[data-menu-trigger]')].find(
      (b) => b.offsetParent !== null,
    );
    const panel = panelRef.current;
    const firstVisible = [...(panel?.querySelectorAll('button') ?? [])].find((b) => b.offsetParent !== null);
    firstVisible?.focus();
    return () => {
      // Devuelve el foco solo si seguía dentro del menú: si se abrió otra ventana, es de ella.
      if (!document.activeElement || document.activeElement === document.body || panel?.contains(document.activeElement)) {
        trigger?.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const options: Array<{
    icon: LucideIcon;
    label: string;
    hint: string;
    run: () => void;
    onlyNarrow?: boolean;
  }> = [
    {
      icon: History,
      label: 'Historial',
      hint: 'Vuelve a leer días anteriores',
      run: () => onSelectTab('historial'),
      onlyNarrow: true,
    },
    {
      icon: SlidersHorizontal,
      label: 'Personalizar',
      hint: 'Secciones, medios y temas que te interesan',
      run: () => onSelectTab('personalizar'),
      onlyNarrow: true,
    },
    {
      icon: Sparkles,
      label: 'Curar con Antigravity',
      hint: 'Agrega resúmenes simples y las claves del día',
      run: onCurate,
    },
    ...(IS_CLOUD_MODE
      ? []
      : [
          {
            icon: Smartphone,
            label: 'Abrir en tu celular',
            hint: 'Con un código QR, en tu misma red Wi-Fi',
            run: onOpenMobile,
          },
        ]),
    {
      icon: dark ? Sun : Moon,
      label: dark ? 'Usar modo claro' : 'Usar modo oscuro',
      hint: dark ? 'Fondo crema, como papel' : 'Descansa la vista de noche',
      run: onToggleTheme,
    },
  ];

  return (
    <div className="fixed inset-0 z-40 bg-black/40 sm:bg-transparent" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Más opciones"
        onClick={(e) => e.stopPropagation()}
        onBlur={(e) => {
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) onClose();
        }}
        className="animate-sheet-in absolute inset-x-0 bottom-0 rounded-t-2xl bg-[var(--paper-elevated)] px-2 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl sm:inset-x-auto sm:top-14 sm:right-[max(1.5rem,calc((100vw-72rem)/2+1.5rem))] sm:bottom-auto sm:w-80 sm:rounded-xl sm:border sm:border-[var(--line)] sm:p-1.5 sm:shadow-lg"
      >
        {options.map(({ icon: Icon, label, hint, run, onlyNarrow }) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              onClose();
              run();
            }}
            className={`flex min-h-14 w-full items-center gap-3.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-[var(--paper-muted)] ${
              onlyNarrow ? 'md:hidden' : ''
            }`}
          >
            <Icon className="h-5 w-5 shrink-0 text-[var(--ink-soft)]" aria-hidden="true" />
            <span>
              <span className="block text-[15px] font-semibold text-[var(--ink)]">{label}</span>
              <span className="block text-[13px] leading-snug text-[var(--ink-soft)]">{hint}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
