import { describe, expect, it } from 'vitest'
import { applyLtrToDocumentXml, applyRtlToDocumentXml } from './docx-rtl'

const SAMPLE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>سلام دنیا</w:t></w:r></w:p>
    <w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:t>متن دوم</w:t></w:r></w:p>
    <w:p><w:r><w:t>Hello Latin</w:t></w:r></w:p>
    <w:sectPr/>
  </w:body>
</w:document>`

describe('applyRtlToDocumentXml', () => {
  it('adds paragraph bidi and forces right alignment', () => {
    const out = applyRtlToDocumentXml(SAMPLE)
    expect(out).toContain('<w:bidi/>')
    expect(out).toContain('w:val="right"')
    expect(out).not.toMatch(/w:val="left"/)
  })

  it('marks Persian runs with w:rtl and complex-script font', () => {
    const out = applyRtlToDocumentXml(SAMPLE)
    expect(out).toContain('<w:rtl/>')
    expect(out).toContain('w:cs="Tahoma"')
    expect(out).toContain('w:bidi="fa-IR"')
    // Latin-only run should stay unmarked
    const latinRun = out.match(/<w:r>\s*<w:t>Hello Latin<\/w:t>\s*<\/w:r>/)
    expect(latinRun?.[0] ?? '').not.toContain('<w:rtl/>')
  })
})

describe('applyLtrToDocumentXml', () => {
  it('strips injected bidi and rtl markers', () => {
    const rtl = applyRtlToDocumentXml(SAMPLE)
    const ltr = applyLtrToDocumentXml(rtl)
    expect(ltr).not.toContain('<w:bidi/>')
    expect(ltr).not.toContain('<w:rtl/>')
  })
})
