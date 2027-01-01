import { useEffect, useMemo, useState } from 'react';
import { Archive, Download, ExternalLink, Inbox, Search, Star, Trash2, X } from 'lucide-react';
import type { SavedArticle, SavedStatus } from '../../../shared/types';
import { IS_CLOUD_MODE } from '../api';
import { tidySnippet } from '../lib/articleText';
import { parseNotes, savedDate, siteName } from '../lib/savedNotes';
import { SECTION_META } from '../lib/sections';
import { matchesAllTerms } from '../lib/textMatch';
import { buildSavedMarkdown, downloadTextFile } from '../staticApi';
import { SavedNotes, storeNoteDraft } from './SavedNotes';

interface SavedListProps {
  saved: SavedArticle[];
  onUpdate: (id: string, patch: { notes?: string; status?: SavedStatus }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  /** Abre la noticia en el lector (ver `savedToItem`). Sin definir, el título lleva al medio original. */
  onOpen?: (article: SavedArticle) => void;
}

const UNDO_MS = 8000;

const STATUSES: Array<{ id: SavedStatus; label: string; listLabel: string; icon: typeof Star }> = [
  { id: 'por_leer', label: 'Por leer', listLabel: 'Por leer', icon: Inbox },
  { id: 'favorita', label: 'Favorita', listLabel: 'Favoritas', icon: Star },
  { id: 'archivada', label: 'Archivada', listLabel: 'Archivadas', icon: Archive },
];

const EMPTY_LIST: Record<SavedStatus, string> = {
  por_leer: 'No te queda nada por leer. Lo próximo que guardes aparecerá aquí.',
  favorita: 'Aún no tienes favoritas. Marca así las que quieras volver a encontrar fácil.',
  archivada: 'Aún no archivas nada. Archiva lo que ya leíste y quieras conservar fuera de la lista.',
};

function describeNotes(notes: string): string {
  const { text, quotes } = parseNotes(notes);
  const quotesLabel = quotes.length === 1 ? 'una frase subrayada' : `${quotes.length} frases subrayadas`;
  return [text && 'tu nota', quotes.length > 0 && quotesLabel].filter(Boolean).join(' y ');
}

export function SavedList({ saved, onUpdate, onDelete, onOpen }: SavedListProps) {
  const [filter, setFilter] = useState<SavedStatus | 'todas'>('por_leer');
  const [query, setQuery] = useState('');
  const [lastMove, setLastMove] = useState<{ article: SavedArticle; to: SavedStatus } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!lastMove) return;
    const timer = window.setTimeout(() => setLastMove(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [lastMove]);

  const found = useMemo(() => {
    const matching = saved.filter((a) =>
      matchesAllTerms(
        `${a.title} ${a.summarySimpleEs} ${a.notes} ${siteName(a.url)} ${SECTION_META[a.section]?.label ?? ''}`,
        query,
      ),
    );
    // Por fecha de guardado: si se ordenara por último cambio, la lista saltaría al escribir una nota.
    return matching.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [saved, query]);
  const visible = filter === 'todas' ? found : found.filter((a) => a.status === filter);

  if (saved.length === 0) return <EmptyGuide />;

  const changeStatus = async (article: SavedArticle, to: SavedStatus) => {
    if (article.status === to) return;
    setError(null);
    try {
      await onUpdate(article.id, { status: to });
      setLastMove({ article, to });
    } catch {
      setError('No se pudo cambiar el estado. Revisa la conexión e inténtalo de nuevo.');
    }
  };

  const remove = async (article: SavedArticle) => {
    setError(null);
    try {
      await onDelete(article.id);
      storeNoteDraft(article.id, null);
      if (lastMove?.article.id === article.id) setLastMove(null);
    } catch {
      setError('No se pudo quitar. Revisa la conexión e inténtalo de nuevo.');
    }
  };

  const tabs = [...STATUSES.map(({ id, listLabel }) => ({ id, listLabel })), { id: 'todas' as const, listLabel: 'Todas' }];
  const moveLabel = STATUSES.find((s) => s.id === lastMove?.to)?.listLabel;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-end justify-between gap-x-4">
        <h2 className="font-editorial text-4xl text-[var(--ink)] sm:text-5xl">Tu lista de lectura</h2>
        {IS_CLOUD_MODE ? (
          <button
            type="button"
            onClick={() =>
              downloadTextFile(
                buildSavedMarkdown(saved),
                'noticias_guardadas.md',
                'text/markdown; charset=utf-8',
              )
            }
            className="reader-action -mx-2.5 text-[var(--ink-soft)] hover:text-[var(--ink)]"
          >
            <Download className="h-4 w-4" />
            <span>Descargar con mis notas</span>
          </button>
        ) : (
          <a
            href="/api/saved/export"
            download="noticias_guardadas.md"
            className="reader-action -mx-2.5 text-[var(--ink-soft)] hover:text-[var(--ink)]"
          >
            <Download className="h-4 w-4" />
            <span>Descargar con mis notas</span>
          </a>
        )}
      </div>

      <div className="relative mt-4">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--ink-soft)]"
        />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar en títulos, frases y notas"
          aria-label="Buscar en tus guardadas"
          className="h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--paper-elevated)] pr-11 pl-10 text-base text-[var(--ink)] placeholder:text-[var(--ink-soft)] sm:text-sm"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Borrar búsqueda"
            className="reader-action absolute top-0 right-0 text-[var(--ink-soft)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div role="group" aria-label="Filtrar por estado" className="mt-2 flex border-b border-[var(--line)] sm:gap-4">
        {tabs.map(({ id, listLabel }) => {
          const count = id === 'todas' ? found.length : found.filter((a) => a.status === id).length;
          const active = filter === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              aria-pressed={active}
              className={`-mb-px min-h-11 border-b-2 text-sm font-semibold whitespace-nowrap max-sm:flex-1 max-sm:text-[13px] sm:px-1 ${
                active
                  ? 'border-[var(--accent)] text-[var(--ink)]'
                  : 'border-transparent text-[var(--ink-soft)] hover:text-[var(--ink)]'
              }`}
            >
              {listLabel} <span className="font-normal tabular-nums">{count.toLocaleString('es-CL')}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm font-semibold text-[var(--accent)]">
          {error}
        </p>
      )}

      {visible.length === 0 ? (
        <div className="py-12 text-[15px] text-[var(--ink-soft)]">
          {query.trim() ? (
            <>
              <p>
                No hay guardadas con “{query.trim()}”{filter !== 'todas' && ' en este estado'}.
              </p>
              {found.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter('todas')}
                  className="reader-action -ml-2.5 text-[var(--accent)]"
                >
                  {found.length === 1 ? 'Ver la que está en otro estado' : `Ver las ${found.length} en otros estados`}
                </button>
              )}
            </>
          ) : (
            filter !== 'todas' && <p>{EMPTY_LIST[filter]}</p>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {visible.map((article) => (
            <SavedEntry
              key={article.id}
              article={article}
              onOpen={onOpen}
              onStatus={(to) => void changeStatus(article, to)}
              onRemove={() => void remove(article)}
              onSaveNotes={(notes) => onUpdate(article.id, { notes })}
            />
          ))}
        </ul>
      )}

      {lastMove && (
        // Fijo abajo para que se vea aunque la noticia movida estuviera a mitad de la lista.
        <div
          role="status"
          className="fixed inset-x-4 bottom-[calc(4.75rem_+_env(safe-area-inset-bottom))] z-20 mx-auto flex min-h-12 max-w-xl items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--paper-elevated)] pr-1 pl-4 text-sm text-[var(--ink)] shadow-lg sm:bottom-5"
        >
          <p className="min-w-0 flex-1 truncate">
            Pasó a {moveLabel}: {lastMove.article.title}
          </p>
          <button
            type="button"
            onClick={() => {
              const { article } = lastMove;
              setLastMove(null);
              void onUpdate(article.id, { status: article.status }).catch(() =>
                setError('No se pudo deshacer. Revisa la conexión e inténtalo de nuevo.'),
              );
            }}
            className="reader-action shrink-0 text-[var(--accent)]"
          >
            Deshacer
          </button>
        </div>
      )}
    </div>
  );
}

interface SavedEntryProps {
  article: SavedArticle;
  onOpen?: (article: SavedArticle) => void;
  onStatus: (to: SavedStatus) => void;
  onRemove: () => void;
  onSaveNotes: (notes: string) => Promise<void>;
}

function SavedEntry({ article, onOpen, onStatus, onRemove, onSaveNotes }: SavedEntryProps) {
  const [confirming, setConfirming] = useState(false);
  const [imageBroken, setImageBroken] = useState(false);
  const meta = SECTION_META[article.section] ?? SECTION_META.actualidad;
  const notesLabel = describeNotes(article.notes);
  const summary = tidySnippet(article.summarySimpleEs, article.title);
  const titleClass =
    'font-editorial block text-left text-[1.65rem] leading-[1.12] text-[var(--ink)] hover:text-[var(--accent)]';

  return (
    <li className="pt-6 pb-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 sm:grid-rows-[auto_1fr] sm:gap-x-6">
        <div>
          <p className="text-[13px] text-[var(--ink-soft)]">
            {meta.shortLabel} · Guardada el {savedDate(article.createdAt)}
          </p>
          <h3 className="mt-1">
            {onOpen ? (
              <button type="button" onClick={() => onOpen(article)} className={titleClass}>
                {article.title}
              </button>
            ) : (
              <a href={article.url} target="_blank" rel="noreferrer" className={titleClass}>
                {article.title}
              </a>
            )}
          </h3>
        </div>
        {article.imageUrl && !imageBroken && (
          <img
            src={article.imageUrl}
            alt=""
            loading="lazy"
            onError={() => setImageBroken(true)}
            className="aspect-[4/3] w-24 self-start rounded-lg bg-[var(--paper-muted)] object-cover sm:row-span-2 sm:w-40"
          />
        )}
        {summary && (
          <p className="col-span-2 mt-2 text-[15px] leading-relaxed text-[var(--ink-soft)] sm:col-span-1 sm:col-start-1">
            {summary}
          </p>
        )}
      </div>

      <div className="mt-3">
        <SavedNotes article={article} onSave={onSaveNotes} />
      </div>

      {confirming ? (
        <div role="alert" className="mt-1 flex flex-wrap items-center gap-x-1 text-sm text-[var(--ink)]">
          <p className="mr-2 py-2">
            {notesLabel ? `Se borrará también ${notesLabel}. No se puede deshacer.` : '¿Quitarla de tu lista?'}
          </p>
          <button
            type="button"
            autoFocus
            onClick={() => setConfirming(false)}
            className="reader-action"
          >
            Dejarla
          </button>
          <button type="button" onClick={onRemove} className="reader-action text-[var(--accent)]">
            {notesLabel ? 'Borrar todo' : 'Quitar'}
          </button>
        </div>
      ) : (
        <div className="mt-1 -ml-2.5 flex flex-wrap items-center">
          <div role="group" aria-label="Estado" className="flex">
            {STATUSES.map(({ id, label, icon: Icon }) => {
              const active = article.status === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onStatus(id)}
                  aria-pressed={active}
                  className={`reader-action ${active ? 'text-[var(--accent)]' : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'}`}
                >
                  <Icon className={`h-4 w-4 ${active && id === 'favorita' ? 'fill-current' : ''}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex sm:ml-auto">
            <a
              href={article.url}
              target="_blank"
              rel="noreferrer"
              className="reader-action text-[var(--ink-soft)] hover:text-[var(--ink)]"
            >
              <ExternalLink className="h-4 w-4" />
              <span>Ver original</span>
            </a>
            <button
              type="button"
              onClick={() => setConfirming(true)}
              aria-label={`Quitar de guardadas: ${article.title}`}
              className="reader-action text-[var(--ink-soft)] hover:text-[var(--accent)]"
            >
              <Trash2 className="h-4 w-4" />
              <span>Quitar</span>
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function EmptyGuide() {
  const steps = [
    ['Guarda', 'Toca el marcador de cualquier noticia y quedará aquí para leerla con calma.'],
    ['Subraya', 'Al leer, selecciona una frase que te guste y toca “Guardar frase”.'],
    ['Ordena', 'Marca tus favoritas, escribe notas y archiva lo que ya leíste.'],
  ];
  return (
    <div className="mx-auto max-w-3xl">
      <h2 className="font-editorial text-4xl text-[var(--ink)] sm:text-5xl">Tu lista de lectura está vacía</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-[var(--ink-soft)]">
        Aquí se juntan las noticias que quieres leer después y las frases que no quieres olvidar.
      </p>
      <ol className="mt-8 grid gap-6 sm:grid-cols-3">
        {steps.map(([title, text]) => (
          <li key={title} className="border-t-2 border-[var(--ink)] pt-3">
            <h3 className="font-editorial text-2xl text-[var(--ink)]">{title}</h3>
            <p className="mt-1 text-[15px] leading-relaxed text-[var(--ink-soft)]">{text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
