import type { RadarItem } from '../../../shared/types';
import { getSummary } from '../lib/front';
import { SECTION_META } from '../lib/sections';
import { StoryFooter, StoryImage, type StoryContext } from './StoryParts';

/**
 * principal: abre una sección a todo el ancho. apaisada: va sola en la sección, con el texto al lado de la foto.
 * media: abre una sección a media página.
 * lateral: como media, con la foto al costado para ocupar menos alto.
 * columna: foto arriba y texto abajo. fila: titular con miniatura al costado, para listas.
 */
export type NewsCardVariant = 'principal' | 'apaisada' | 'media' | 'lateral' | 'columna' | 'fila';

interface NewsCardProps {
  item: RadarItem;
  story: StoryContext;
  variant?: NewsCardVariant;
  /** En filas con miniatura, deja solo el titular. */
  dense?: boolean;
  /** Dentro de su propia sección se muestra el tema; en listas mezcladas, la sección. */
  kicker?: 'tema' | 'seccion';
}

function getKicker(item: RadarItem, kind: 'tema' | 'seccion'): string | null {
  if (kind === 'seccion') return (SECTION_META[item.section] ?? SECTION_META.actualidad).shortLabel;
  const tag = item.tags[0];
  return tag ? tag.charAt(0).toUpperCase() + tag.slice(1) : null;
}

export function NewsCard({
  item,
  story,
  variant = 'columna',
  dense = false,
  kicker = 'tema',
}: NewsCardProps) {
  const meta = SECTION_META[item.section] ?? SECTION_META.actualidad;
  const headline = item.titleEs || item.title;
  const body = getSummary(item);
  const hasImage = story.hasImage(item);
  const kickerText = getKicker(item, kicker);

  const leadSize = hasImage ? 'text-[1.75rem] leading-[1.1] sm:text-4xl' : 'text-3xl leading-[1.08] sm:text-5xl';
  const titleSize = {
    principal: leadSize,
    apaisada: leadSize,
    media: 'text-[1.75rem] leading-[1.1] sm:text-3xl',
    lateral: 'text-[1.75rem] leading-[1.1] lg:text-[1.625rem]',
    columna: 'text-xl leading-[1.18] sm:text-[1.4rem] sm:leading-[1.15]',
    fila: 'text-xl leading-[1.18]',
  }[variant];

  const title = (
    <>
      {kickerText && (
        <p className="mb-1 text-xs font-semibold" style={{ color: meta.color }}>
          {item.mediaType === 'video' && !hasImage ? `Video · ${kickerText}` : kickerText}
        </p>
      )}
      <h3 className={`font-editorial text-pretty ${titleSize}`}>
        <button
          type="button"
          onClick={() => story.onOpenReader(item)}
          className={`story-link transition-colors group-hover:text-[var(--accent)] ${
            item.isRead ? 'text-[var(--ink-soft)]' : 'text-[var(--ink)]'
          }`}
        >
          {headline}
        </button>
      </h3>
    </>
  );

  if (variant === 'fila') {
    return (
      <article className={`group relative ${hasImage ? 'grid grid-cols-[1fr_auto] gap-x-4' : ''}`}>
        <div className="min-w-0">
          {title}
          {body && !(dense && hasImage) && (
            <p className="mt-1.5 hidden text-sm leading-relaxed text-[var(--ink-soft)] sm:line-clamp-3">{body}</p>
          )}
        </div>
        {hasImage && (
          <StoryImage
            item={item}
            story={story}
            compact
            className="mt-1 h-[4.5rem] w-24 sm:row-span-2 sm:mb-2 sm:h-24 sm:w-36"
          />
        )}
        <StoryFooter item={item} story={story} className={hasImage ? 'col-span-2 sm:col-span-1' : ''} />
      </article>
    );
  }

  // En el celular una columna se vuelve fila, salvo los videos, que se reconocen por su imagen.
  const rowOnPhone = variant === 'columna' && hasImage && item.mediaType !== 'video';
  const imageClass = {
    principal: 'mb-3 aspect-[16/9] w-full lg:aspect-[2/1]',
    apaisada: 'mb-3 aspect-[16/9] w-full md:row-span-2 md:mb-0',
    media: 'mb-3 aspect-[16/9] w-full lg:aspect-[2/1]',
    lateral: 'mb-3 aspect-[16/9] w-full lg:row-span-2 lg:mb-0 lg:aspect-[4/3]',
    columna: rowOnPhone
      ? 'col-start-2 row-start-1 mt-1 h-[4.5rem] w-24 sm:mt-0 sm:mb-3 sm:aspect-[16/9] sm:h-auto sm:w-full'
      : 'mb-3 aspect-[16/9] w-full',
  }[variant];

  return (
    <article
      className={`group relative ${rowOnPhone ? 'grid grid-cols-[1fr_auto] gap-x-4 sm:block' : ''} ${
        variant === 'lateral' && hasImage ? 'lg:grid lg:grid-cols-[5fr_6fr] lg:gap-x-5' : ''
      } ${variant === 'apaisada' && hasImage ? 'md:grid md:grid-cols-2 md:grid-rows-[auto_1fr] md:gap-x-8' : ''}`}
    >
      {hasImage && <StoryImage item={item} story={story} className={imageClass} />}
      <div className={`min-w-0 ${rowOnPhone ? 'col-start-1 row-start-1' : ''}`}>
        {title}
        {body && (
          <p
            className={`mt-2 leading-relaxed text-[var(--ink-soft)] ${
              {
                principal: 'line-clamp-5 text-[15px]',
                apaisada: 'line-clamp-5 text-[15px]',
                media: 'line-clamp-5 text-[15px]',
                lateral: 'line-clamp-5 text-[15px] lg:line-clamp-3 lg:text-sm',
                columna: `text-sm sm:line-clamp-5 ${rowOnPhone ? 'hidden' : 'line-clamp-5'}`,
              }[variant]
            }`}
          >
            {body}
          </p>
        )}
        {(variant === 'apaisada' || (variant === 'principal' && !hasImage)) && item.whyItMattersEs && (
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-soft)]">
            <strong className="font-semibold text-[var(--ink)]">Por qué importa:</strong> {item.whyItMattersEs}
          </p>
        )}
      </div>
      <StoryFooter item={item} story={story} className={`mt-1 ${rowOnPhone ? 'col-span-2' : ''}`} />
    </article>
  );
}
