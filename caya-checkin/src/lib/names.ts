/**
 * Capitalising typed names.
 *
 * `autoCapitalize="words"` is only a hint, and Android keyboards routinely
 * ignore it — especially with autocomplete off, which the check-in screen needs.
 * So the app does it itself rather than trusting the keyboard.
 *
 * The rule is deliberately conservative: a word is only touched when it is
 * entirely lower case. That capitalises "marc" and "henry" without flattening
 * "DeAngelo" into "Deangelo" or "McDonald" into "Mcdonald", which would be
 * quietly destroying somebody's name to satisfy a formatting rule.
 */

/** Capitalises the first letter after a space, hyphen or apostrophe. */
function capitaliseWord(word: string): string {
  // Anything with an upper-case letter in it was typed deliberately. Leave it.
  if (word !== word.toLowerCase()) return word

  return word.replace(/(^|[-'’])([a-z])/g, (_, boundary: string, letter: string) => {
    return boundary + letter.toUpperCase()
  })
}

/** Tidies a typed name: collapses runs of whitespace and capitalises each word. */
export function titleCaseName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map(capitaliseWord)
    .join(' ')
}
