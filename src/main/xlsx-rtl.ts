import { createRequire } from 'module'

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

/** Force sheetView rightToLeft on worksheet XML. */
export function applyRtlToSheetXml(xml: string): string {
  let out = xml

  // Existing sheetView opening tags: set / add rightToLeft="1"
  out = out.replace(/<sheetView\b([^>]*)(\/?)>/g, (_m, attrs: string, selfClose: string) => {
    let next = attrs
    if (/\brightToLeft\s*=/.test(next)) {
      next = next.replace(/\brightToLeft\s*=\s*"[^"]*"/, ' rightToLeft="1"')
    } else {
      next = `${next} rightToLeft="1"`
    }
    return `<sheetView${next}${selfClose}>`
  })

  // No sheetViews at all — insert a minimal RTL view after worksheetPr or sheetPr or opening worksheet.
  if (!/<sheetView\b/.test(out)) {
    const rtlViews = `<sheetViews><sheetView workbookViewId="0" rightToLeft="1"/></sheetViews>`
    if (/<sheetPr\b[^>]*\/>/.test(out)) {
      out = out.replace(/(<sheetPr\b[^>]*\/>)/, `$1${rtlViews}`)
    } else if (/<\/sheetPr>/.test(out)) {
      out = out.replace(/<\/sheetPr>/, `</sheetPr>${rtlViews}`)
    } else {
      out = out.replace(/<worksheet\b([^>]*)>/, `<worksheet$1>${rtlViews}`)
    }
  }

  return out
}

export function applyLtrToSheetXml(xml: string): string {
  return xml
    .replace(/\s+rightToLeft\s*=\s*"1"/g, '')
    .replace(/\s+rightToLeft\s*=\s*"true"/gi, '')
    .replace(/\brightToLeft\s*=\s*"[^"]*"/g, ' rightToLeft="0"')
}

async function collectZipText(zip: import('jszip')): Promise<string> {
  const parts: string[] = []
  const names = Object.keys(zip.files).filter(
    (n) =>
      n === 'xl/sharedStrings.xml' ||
      /^xl\/worksheets\/sheet\d+\.xml$/.test(n) ||
      n === 'xl/workbook.xml'
  )
  for (const name of names) {
    const entry = zip.file(name)
    if (!entry) continue
    const xml = await entry.async('string')
    parts.push(xml.replace(/<[^>]+>/g, ' '))
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

export async function prepareXlsxDirection(
  buffer: Buffer,
  force?: 'rtl' | 'ltr' | 'auto'
): Promise<{ buffer: Buffer; direction: 'rtl' | 'ltr'; text: string }> {
  // Plain CSV / non-zip: sniff only; no OOXML mutation.
  if (!isZipBuffer(buffer)) {
    const text = buffer.toString('utf8')
    const detected = directionOf(text)
    const direction = force === 'auto' || !force ? detected : force
    return { buffer, direction, text }
  }

  const zip = await JSZip.loadAsync(buffer)
  const text = await collectZipText(zip)
  const detected = directionOf(text)
  const direction = force === 'auto' || !force ? detected : force

  if (direction !== 'rtl' && force !== 'ltr') {
    return { buffer, direction, text }
  }

  const sheetNames = Object.keys(zip.files).filter((n) =>
    /^xl\/worksheets\/sheet\d+\.xml$/.test(n)
  )
  let changed = false
  for (const name of sheetNames) {
    const entry = zip.file(name)
    if (!entry) continue
    const xml = await entry.async('string')
    const next =
      direction === 'rtl' ? applyRtlToSheetXml(xml) : applyLtrToSheetXml(xml)
    if (next !== xml) {
      zip.file(name, next)
      changed = true
    }
  }

  if (!changed) {
    return { buffer, direction, text }
  }

  const out = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE'
  })
  return { buffer: Buffer.from(out), direction, text }
}
