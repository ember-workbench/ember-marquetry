/**
 * Removes each character of `characters` from the end of a text. A regular expression such as
 * `/ +$/` is quadratic on a long run that does not end the text, so this is a loop.
 */
export function trimEndOf(text: string, characters: string): string {
  let end = text.length
  while (end > 0 && characters.includes(text[end - 1]!)) end--
  return text.slice(0, end)
}
