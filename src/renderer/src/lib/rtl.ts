/** Hebrew + Arabic (incl. Persian) + presentation forms. */
export const RTL_CHAR =
  /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

/** Default Persian/Arabic UI font (Vazirmatn = modern Vazir). */
export const RTL_FONT_STACK =
  "Vazirmatn, Vazir, Tahoma, 'Segoe UI', 'Noto Naskh Arabic', 'Geeza Pro', sans-serif"

export const RTL_MONO_STACK =
  "Vazirmatn, Vazir, Tahoma, 'JetBrains Mono', ui-monospace, Menlo, monospace"

/** First strong RTL script char → rtl; first Latin letter → ltr. */
export function detectDirection(text: string): 'rtl' | 'ltr' {
  for (const ch of text) {
    if (RTL_CHAR.test(ch)) return 'rtl'
    if (/[A-Za-z]/.test(ch)) return 'ltr'
  }
  return 'ltr'
}

export function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

export function detectHtmlDirection(html: string): 'rtl' | 'ltr' {
  return detectDirection(stripTags(html))
}

export function directionClass(direction: 'rtl' | 'ltr'): string {
  return direction === 'rtl' ? 'rtl-content' : 'ltr-content'
}

/** Sniff binary / UTF-8 text for RTL (used for xlsx/csv before full parse). */
export function detectBytesDirection(bytes: Uint8Array): 'rtl' | 'ltr' {
  const sample = bytes.subarray(0, Math.min(bytes.length, 256_000))
  let text = ''
  try {
    text = new TextDecoder('utf-8', { fatal: false }).decode(sample)
  } catch {
    text = Array.from(sample, (b) => String.fromCharCode(b)).join('')
  }
  return detectDirection(text)
}
