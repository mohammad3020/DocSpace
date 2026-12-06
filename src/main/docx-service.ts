import { createRequire } from 'module'
import mammoth from 'mammoth'

const require = createRequire(import.meta.url)
// CJS package — no reliable ESM types
const HTMLtoDOCX = require('html-to-docx') as (
  html: string,
  headerHTML?: string | null,
  options?: Record<string, unknown>
) => Promise<Buffer | ArrayBuffer>

const EMPTY_HTML = '<p></p>'

/** ZIP/DOCX local file header magic: "PK". */
export function looksLikeZipDocx(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b
}

/** True when a .docx path was wrongly saved as UTF-8 HTML/text. */
export function looksLikeHtmlDocx(buffer: Buffer): boolean {
  if (buffer.length === 0) return false
  const head = buffer.toString('utf8', 0, Math.min(buffer.length, 64)).trimStart()
  return head.startsWith('<') || head.startsWith('<!DOCTYPE')
}

export async function docxBufferToHtml(buffer: Buffer): Promise<string> {
  if (buffer.length === 0) return EMPTY_HTML
  if (!looksLikeZipDocx(buffer)) {
    if (looksLikeHtmlDocx(buffer)) {
      const html = buffer.toString('utf8').trim()
      return html || EMPTY_HTML
    }
    throw new Error('INVALID_DOCX')
  }

  try {
    const result = await mammoth.convertToHtml(
      { buffer },
      {
        // Prefer semantic tags TipTap understands.
        styleMap: [
          "p[style-name='Heading 1'] => h1:fresh",
          "p[style-name='Heading 2'] => h2:fresh",
          "p[style-name='Heading 3'] => h3:fresh",
          "p[style-name='Title'] => h1:fresh"
        ]
      }
    )
    const html = result.value?.trim()
    return html && html.length > 0 ? html : EMPTY_HTML
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (/central directory|zip file|end of central/i.test(msg)) {
      throw new Error('INVALID_DOCX')
    }
    throw error
  }
}

const RTL_CHAR = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

function htmlLooksRtl(html: string): boolean {
  const text = html.replace(/<[^>]+>/g, ' ')
  for (const ch of text) {
    if (RTL_CHAR.test(ch)) return true
    if (/[A-Za-z]/.test(ch)) return false
  }
  return false
}

export async function htmlToDocxBuffer(html: string): Promise<Buffer> {
  const safe = html?.trim() ? html : EMPTY_HTML
  const rtl = htmlLooksRtl(safe)
  const body = /<body[\s>]/i.test(safe)
    ? safe
    : `<body${rtl ? ' dir="rtl" lang="fa"' : ''}>${safe}</body>`
  const wrapped = /<html[\s>]/i.test(body)
    ? body
    : `<!DOCTYPE html><html${rtl ? ' lang="fa" dir="rtl"' : ''}><head><meta charset="UTF-8" /></head>${body}</html>`

  const out = await HTMLtoDOCX(wrapped, null, {
    table: { row: { cantSplit: true } },
    footer: false,
    header: false,
    pageNumber: false,
    font: rtl ? 'Tahoma' : 'Arial',
    fontSize: 22, // half-points → 11pt
    complexScriptFontSize: 22,
    lang: rtl ? 'fa-IR' : 'en-US'
  })

  let buffer = Buffer.isBuffer(out) ? out : Buffer.from(out)
  if (rtl) {
    const { prepareDocxDirection } = await import('./docx-rtl')
    buffer = (await prepareDocxDirection(buffer, 'rtl')).buffer
  }
  return buffer
}

/** Plain text for AI/search context. */
export async function docxBufferToText(buffer: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer })
  return result.value?.trim() ?? ''
}
