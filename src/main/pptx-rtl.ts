import { createRequire } from 'module'
import { pptxBufferToPlainText } from './pptx-service'

const RTL_CHAR = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

function directionOf(text: string): 'rtl' | 'ltr' {
  for (const ch of text) {
    if (RTL_CHAR.test(ch)) return 'rtl'
    if (/[A-Za-z]/.test(ch)) return 'ltr'
  }
  return 'ltr'
}

const require = createRequire(import.meta.url)
const JSZip = require('jszip') as typeof import('jszip')

function isZipBuffer(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b
}

async function collectZipText(zip: import('jszip')): Promise<string> {
  const parts: string[] = []
  const names = Object.keys(zip.files).filter(
    (n) =>
      /^ppt\/slides\/slide\d+\.xml$/.test(n) ||
      n === 'ppt/presentation.xml' ||
      /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n)
  )
  for (const name of names) {
    const entry = zip.file(name)
    if (!entry) continue
    const xml = await entry.async('string')
    parts.push(xml.replace(/<[^>]+>/g, ' '))
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

/**
 * Detect presentation text direction. Unlike Word/Excel, we do not rewrite OOXML
 * for RTL yet — the viewer chrome follows the detected direction.
 */
export async function preparePptxDirection(
  buffer: Buffer,
  force?: 'rtl' | 'ltr' | 'auto'
): Promise<{ buffer: Buffer; direction: 'rtl' | 'ltr'; text: string }> {
  let text = ''
  if (isZipBuffer(buffer)) {
    try {
      text = await pptxBufferToPlainText(buffer)
    } catch {
      text = ''
    }
    if (!text) {
      try {
        const zip = await JSZip.loadAsync(buffer)
        text = await collectZipText(zip)
      } catch {
        text = ''
      }
    }
  } else {
    text = buffer.toString('utf8')
  }

  const direction =
    force === 'rtl' || force === 'ltr' ? force : directionOf(text)

  return { buffer, direction, text }
}
