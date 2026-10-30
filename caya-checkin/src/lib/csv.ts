/**
 * A CSV parser that survives real exports.
 *
 * Elvanto, Planning Center, Breeze and Jotform all disagree about delimiters and
 * quoting, and a spreadsheet re-saved by hand can contain a field with a comma,
 * a doubled quote and a line break inside it. Splitting on commas loses those
 * rows silently, which is worse than failing, so this walks the text character
 * by character instead.
 */

export type Delimiter = ',' | '\t' | ';'

/**
 * Guesses the delimiter by counting candidates outside quoted fields, because a
 * name like "Smith, John" would otherwise make every file look comma-separated.
 */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ',': 0, '\t': 0, ';': 0 }
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') i++
      else inQuotes = !inQuotes
      continue
    }
    if (inQuotes) continue
    if (ch === ',' || ch === '\t' || ch === ';') counts[ch]++
  }

  let best: Delimiter = ','
  for (const key of ['\t', ';', ','] as Delimiter[]) {
    if (counts[key] > counts[best]) best = key
  }
  return best
}

export function parseCsv(text: string, delimiter?: Delimiter): string[][] {
  const sep = delimiter ?? detectDelimiter(text)
  // A byte order mark from Excel would otherwise become part of the first header.
  const input = text.replace(/^\uFEFF/, '')

  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let i = 0

  const endField = () => {
    row.push(field)
    field = ''
  }
  const endRow = () => {
    endField()
    rows.push(row)
    row = []
  }

  while (i < input.length) {
    const ch = input[i]

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i++
        continue
      }
      field += ch
      i++
      continue
    }

    if (ch === '"') {
      inQuotes = true
      i++
      continue
    }
    if (ch === sep) {
      endField()
      i++
      continue
    }
    if (ch === '\r') {
      // Treat CRLF and a lone CR as one line ending.
      if (input[i + 1] === '\n') i++
      endRow()
      i++
      continue
    }
    if (ch === '\n') {
      endRow()
      i++
      continue
    }

    field += ch
    i++
  }

  // A file that does not end in a newline still has a final row.
  if (field.length > 0 || row.length > 0) endRow()

  // Drop trailing blank rows, which nearly every export ends with.
  while (rows.length > 0) {
    const last = rows[rows.length - 1]
    if (last && last.length === 1 && last[0] === '') rows.pop()
    else break
  }

  return rows
}

/**
 * Decides whether row one is a header. A header row is all non-empty, has no
 * duplicates, and contains no cell that looks purely numeric — a data row nearly
 * always fails at least one of those.
 */
export function looksLikeHeader(rows: string[][]): boolean {
  const first = rows[0]
  if (!first || first.length === 0) return false
  if (first.some((cell) => cell.trim() === '')) return false

  const lower = first.map((c) => c.trim().toLowerCase())
  if (new Set(lower).size !== lower.length) return false
  if (first.some((cell) => /^-?\d+(\.\d+)?$/.test(cell.trim()))) return false
  if (first.some((cell) => /^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/.test(cell.trim()))) return false

  return true
}

export type Target =
  | 'skip'
  | 'name'
  | 'first'
  | 'last'
  | 'preferred'
  | 'email'
  | 'phone'
  | 'birthday'
  | 'group'
  | 'tags'
  | 'school'
  | 'notes'
  | 'date'

export const TARGET_LABELS: Array<{ value: Target; label: string }> = [
  { value: 'skip', label: 'Skip this column' },
  { value: 'name', label: 'Full name' },
  { value: 'first', label: 'First name' },
  { value: 'last', label: 'Last name' },
  { value: 'preferred', label: 'Goes by' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone or mobile' },
  { value: 'birthday', label: 'Birthday' },
  { value: 'group', label: 'Small group' },
  { value: 'tags', label: 'Tags' },
  { value: 'school', label: 'School or work' },
  { value: 'notes', label: 'Notes' },
  { value: 'date', label: 'Date they attended' },
]

/** Order matters: the first pattern that matches wins. */
const PATTERNS: Array<{ target: Target; test: RegExp }> = [
  { target: 'preferred', test: /preferred|goes\s*by|nick\s*name|nickname|display\s*name/i },
  { target: 'first', test: /first\s*name|given\s*name|^f\.?name$|^first$/i },
  { target: 'last', test: /last\s*name|sur\s*name|surname|family\s*name|^l\.?name$|^last$/i },
  { target: 'name', test: /full\s*name|^name$|contact\s*name|person/i },
  { target: 'email', test: /e-?mail/i },
  { target: 'phone', test: /mobile|cell|phone|tel/i },
  { target: 'birthday', test: /birth|dob/i },
  { target: 'group', test: /group|team|demographic|category/i },
  { target: 'tags', test: /tag|label/i },
  { target: 'school', test: /school|grade|occupation|employer|work|study/i },
  { target: 'notes', test: /note|comment/i },
  // Jotform and friends call this Submission Date; a spreadsheet just says Date.
  {
    target: 'date',
    test: /submission\s*date|submitted|date\s*attended|timestamp|created|^date$/i,
  },
]

export function guessTarget(header: string): Target {
  const value = header.trim()
  if (!value) return 'skip'
  for (const pattern of PATTERNS) {
    if (pattern.test.test(value)) return pattern.target
  }
  return 'skip'
}

export function guessMapping(headers: string[]): Target[] {
  const used = new Set<Target>()
  return headers.map((header) => {
    const guess = guessTarget(header)
    // Two columns cannot both be the full name, so the second becomes a skip the
    // leader can correct rather than silently overwriting the first.
    if (guess !== 'skip' && guess !== 'tags' && used.has(guess)) return 'skip'
    if (guess !== 'skip') used.add(guess)
    return guess
  })
}
