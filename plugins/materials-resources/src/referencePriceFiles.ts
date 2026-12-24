// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { csvPriceRows, pdfPriceLines, type PriceSource } from './referencePriceImport'
import { readWorkbookRows } from './stockWorkbook'

function worksheetText (cells: Record<string, { text: string, type: string }>): string {
  return Object.keys(cells)
    .sort((a, b) => (a.length === b.length ? a.localeCompare(b) : a.length - b.length))
    .map((column) => (cells[column].type === 'e' ? '' : cells[column].text))
    .join('\t')
}

async function pdfRows (file: File): Promise<PriceSource[]> {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
  GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    disableFontFace: true,
    isOffscreenCanvasSupported: false,
    useWorkerFetch: false
  })
  const rows: PriceSource[] = []
  try {
    const pdf = await task.promise
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number)
      try {
        const content = await page.getTextContent()
        const blocks = content.items.flatMap((item) =>
          'str' in item ? [{ text: item.str, x: item.transform[4], y: item.transform[5] }] : []
        )
        const lines = pdfPriceLines(blocks)
        lines.forEach((text, index) => rows.push({ file: file.name, section: number, row: index + 1, text }))
      } finally {
        page.cleanup()
      }
    }
    return rows
  } finally {
    await task.destroy()
  }
}

export function priceFileType (file: File): string | undefined {
  return /\.(pdf|xlsx|csv)$/i.exec(file.name)?.[1].toLowerCase()
}

export async function readPriceFile (file: File): Promise<PriceSource[]> {
  switch (priceFileType(file)) {
    case 'pdf':
      return await pdfRows(file)
    case 'xlsx':
      return readWorkbookRows(new Uint8Array(await file.arrayBuffer())).flatMap(({ name, rows }) =>
        rows.map(({ number, cells }) => ({
          file: file.name,
          section: name,
          row: number,
          text: worksheetText(cells)
        }))
      )
    case 'csv':
      return csvPriceRows(await file.text()).map((cells, index) => ({
        file: file.name,
        row: index + 1,
        text: cells.join('\t')
      }))
    default:
      throw new Error('请选择 PDF、Excel 或 CSV 文件')
  }
}
