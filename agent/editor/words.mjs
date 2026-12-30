/*
 * Words of names, the same everywhere they are compared: "SpoilerTray", "spoiler_tray" and "Spoiler trays"
 * are the words spoiler and tray.
 *
 *   wordsOf(text)            → its words, small and singular
 *   mentions(text, words)    does the text use any of these? A word is itself, or several in a row ("wheel front")
 */
export const singular = (word) => (word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word);
export const wordsOf = (text) => String(text ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(singular);

export function mentions(text, words) {
  if (!words.length) return false;
  const all = ` ${wordsOf(text).join(' ')} `;
  return words.some((word) => all.includes(` ${word} `));
}
