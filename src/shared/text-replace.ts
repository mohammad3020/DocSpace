/** Replace one exact span. Fails if the span is missing or appears more than once. */
export function replaceOnce(source: string, search: string, replacement: string): string {
  if (search.length === 0) {
    throw new Error('search text is empty')
  }
  const first = source.indexOf(search)
  if (first < 0) {
    throw new Error('search text was not found in the file')
  }
  const second = source.indexOf(search, first + search.length)
  if (second >= 0) {
    throw new Error('search text matches more than once; include more surrounding lines')
  }
  return source.slice(0, first) + replacement + source.slice(first + search.length)
}
