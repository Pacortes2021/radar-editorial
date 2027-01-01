/** Minúsculas y sin tildes, para comparar textos en español: "Inflación" → "inflacion". */
export function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}
