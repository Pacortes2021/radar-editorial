/**
 * Copia un texto. `navigator.clipboard` no existe cuando la app se abre por Wi-Fi sin HTTPS,
 * que es lo normal desde el celular, así que ahí se usa el método antiguo.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permiso denegado: se intenta con el método antiguo.
  }

  // Dentro de una ventana modal, lo que está fuera de ella no puede recibir el foco.
  const host = document.querySelector('dialog[open]') ?? document.body;
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  const focused = document.activeElement;
  host.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (focused instanceof HTMLElement) focused.focus();
  return copied;
}
