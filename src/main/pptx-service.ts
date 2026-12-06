import { PptxHandler, inspectPresentationText } from 'ooxml-core/pptx'

export async function createBlankPptxBuffer(title = 'Untitled'): Promise<Buffer> {
  const { handler, data } = await PptxHandler.createBlank({ title })
  const bytes = await handler.save(data.slides)
  return Buffer.from(bytes)
}

export async function pptxBufferToPlainText(buffer: Buffer): Promise<string> {
  if (buffer.length === 0) return ''
  try {
    const inspected = await inspectPresentationText(new Uint8Array(buffer))
    const parts: string[] = []
    for (const slide of inspected.slides) {
      for (const el of slide.elements) {
        const text = el.text?.trim()
        if (text) parts.push(text)
      }
    }
    return parts.join('\n')
  } catch {
    return ''
  }
}
