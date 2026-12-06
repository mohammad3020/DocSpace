import { createWorkbook, saveXlsx } from '@christophervr/xlsx-core'
import { csvToWorkbook, loadWorkbook, sheetToCsv } from '@christophervr/xlsx-core/load'

export async function createBlankXlsxBuffer(): Promise<Buffer> {
  const workbook = createWorkbook()
  const bytes = await saveXlsx(workbook)
  return Buffer.from(bytes)
}

export async function xlsxBufferToCsv(buffer: Buffer): Promise<string> {
  if (buffer.length === 0) return ''
  const workbook = await loadWorkbook(buffer)
  if (!workbook.sheets?.length) return ''
  return sheetToCsv(workbook, 0)
}

export async function csvToXlsxBuffer(csv: string): Promise<Buffer> {
  const workbook = await csvToWorkbook(csv?.trim() ? csv : 'Column1\n')
  const bytes = await saveXlsx(workbook)
  return Buffer.from(bytes)
}
