import { createRequire } from 'module'

const RTL_CHAR = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

/** Font used for complex-script (Persian/Arabic) runs in rewritten packages. */
const CS_FONT = 'Tahoma'

function directionOf(text: string): 'rtl' | 'ltr' {
  for (const ch of text) {
    if (RTL_CHAR.test(ch)) return 'rtl'
    if (/[A-Za-z]/.test(ch)) return 'ltr'
  }
  return 'ltr'
}

function hasRtlText(text: string): boolean {
  return RTL_CHAR.test(text)
}

const require = createRequire(import.meta.url)
const JSZip = require('jszip') as typeof import('jszip')

/** Ensure paragraph props carry bidi + right (or end) alignment for RTL docs. */
function ensureBidiInPPr(pPrInner: string): string {
  let next = pPrInner

  if (!/<w:bidi\b/.test(next)) {
    next = `<w:bidi/>${next}`
  }

  // Force visual right alignment — left/start from LTR templates fight Persian layout.
  if (/<w:jc\b[^>]*w:val="(?:left|start)"[^/]*\/>/.test(next)) {
    next = next.replace(/<w:jc\b[^>]*\/>/g, '<w:jc w:val="right"/>')
  } else if (!/<w:jc\b/.test(next)) {
    next = `<w:jc w:val="right"/>${next}`
  }

  return next
}

/** Inject `w:rtl` (+ complex-script font) into a single run's rPr. */
function ensureRtlInRPr(rPrInner: string): string {
  let next = rPrInner
  if (!/<w:rtl\b/.test(next)) {
    next = `<w:rtl/>${next}`
  }
  if (!/<w:rFonts\b/.test(next)) {
    next = `<w:rFonts w:ascii="${CS_FONT}" w:hAnsi="${CS_FONT}" w:cs="${CS_FONT}"/>${next}`
  } else if (!/w:cs=/.test(next)) {
    next = next.replace(/<w:rFonts\b([^>]*?)(\/?)>/, (_m, attrs: string, close: string) => {
      const trimmed = attrs.trimEnd()
      const withCs = `${trimmed}${trimmed ? ' ' : ''}w:cs="${CS_FONT}"`
      return close === '/' ? `<w:rFonts ${withCs}/>` : `<w:rFonts ${withCs}>`
    })
  }
  if (!/<w:lang\b/.test(next)) {
    next = `<w:lang w:bidi="fa-IR"/>${next}`
  } else if (!/w:bidi=/.test(next)) {
    next = next.replace(/<w:lang\b([^>]*?)(\/?)>/, (_m, attrs: string, close: string) => {
      const trimmed = attrs.trimEnd()
      const withBidi = `${trimmed}${trimmed ? ' ' : ''}w:bidi="fa-IR"`
      return close === '/' ? `<w:lang ${withBidi}/>` : `<w:lang ${withBidi}>`
    })
  }
  return next
}

function markRunRtl(runXml: string): string {
  // Only touch runs that actually contain RTL letters.
  const textBits = [...runXml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1] ?? '')
  if (!textBits.some(hasRtlText)) return runXml

  if (/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/.test(runXml)) {
    return runXml.replace(/<w:rPr\b([^>]*)>([\s\S]*?)<\/w:rPr>/, (_m, attrs: string, inner: string) => {
      return `<w:rPr${attrs}>${ensureRtlInRPr(inner)}</w:rPr>`
    })
  }
  if (/<w:rPr\b[^>]*\/>/.test(runXml)) {
    return runXml.replace(/<w:rPr\b([^>]*)\/>/, (_m, attrs: string) => {
      return `<w:rPr${attrs}>${ensureRtlInRPr('')}</w:rPr>`
    })
  }
  return runXml.replace(/<w:r(\s[^>]*)?>/, (open) => `${open}<w:rPr>${ensureRtlInRPr('')}</w:rPr>`)
}

/** Inject paragraph `w:bidi`, right align, and run-level `w:rtl` into document.xml. */
export function applyRtlToDocumentXml(xml: string): string {
  let out = xml

  // Paragraphs that already have pPr: inject bidi inside pPr.
  out = out.replace(/<w:pPr\b([^>]*)>([\s\S]*?)<\/w:pPr>/g, (_m, attrs: string, inner: string) => {
    return `<w:pPr${attrs}>${ensureBidiInPPr(inner)}</w:pPr>`
  })

  // Self-closing empty pPr
  out = out.replace(/<w:pPr\b([^>]*)\/>/g, (_m, attrs: string) => {
    return `<w:pPr${attrs}><w:bidi/><w:jc w:val="right"/></w:pPr>`
  })

  // Paragraphs with no pPr at all: insert one after the opening <w:p ...>
  out = out.replace(
    /<w:p(\s[^>]*)?>((?:(?!<w:pPr\b)[\s\S])*?)(?=<w:(?:r|hyperlink|bookmarkStart|bookmarkEnd|proofErr|commentRange|del|ins|sdt|tbl)\b|<\/w:p>)/g,
    (match, attrs = '', rest: string) => {
      if (/<w:pPr\b/.test(match)) return match
      return `<w:p${attrs}><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr>${rest}`
    }
  )

  // Run-level RTL for Persian/Arabic text (layout engine reads w:rtl + strong RTL chars).
  out = out.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (run) => markRunRtl(run))

  // Default bidi language hint on document when lang exists.
  if (/w:bidi="/.test(out) === false) {
    out = out.replace(
      /(<w:lang\b[^>]*?)(\/?>)/g,
      (_m, start: string, end: string) =>
        /w:bidi=/.test(start) ? `${start}${end}` : `${start} w:bidi="fa-IR"${end}`
    )
  }

  return out
}

export function applyLtrToDocumentXml(xml: string): string {
  let out = xml
  out = out.replace(/<w:bidi\s*\/>/g, '')
  out = out.replace(/<w:bidi\b[^>]*\/>/g, '')
  out = out.replace(/<w:bidi\b[^>]*>\s*<\/w:bidi>/g, '')
  // Strip run-level rtl we may have injected (leave fonts/lang alone — harmless in LTR).
  out = out.replace(/<w:rtl\s*\/>/g, '')
  out = out.replace(/<w:rtl\b[^>]*\/>/g, '')
  out = out.replace(/<w:rtl\b[^>]*>\s*<\/w:rtl>/g, '')
  return out
}

export async function prepareDocxDirection(
  buffer: Buffer,
  force?: 'rtl' | 'ltr' | 'auto'
): Promise<{ buffer: Buffer; direction: 'rtl' | 'ltr'; text: string }> {
  const zip = await JSZip.loadAsync(buffer)
  const docEntry = zip.file('word/document.xml')
  if (!docEntry) {
    return { buffer, direction: 'ltr', text: '' }
  }

  const xml = await docEntry.async('string')
  // Strip tags for a rough language sniff.
  const text = xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const detected = directionOf(text)
  const direction = force === 'auto' || !force ? detected : force

  const nextXml =
    direction === 'rtl' ? applyRtlToDocumentXml(xml) : force === 'ltr' ? applyLtrToDocumentXml(xml) : xml

  if (nextXml !== xml) {
    zip.file('word/document.xml', nextXml)
    const out = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE'
    })
    return { buffer: Buffer.from(out), direction, text }
  }

  return { buffer, direction, text }
}
