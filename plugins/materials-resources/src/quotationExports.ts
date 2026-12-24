// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { getBlobRef, getClient } from '@hcengineering/presentation'
import type { Blob, OperationDomain, Ref } from '@hcengineering/core'
import { isFreeLine, quotationFilename, quoteTotals, type Quotation } from '@hcengineering/materials'
import { recordExport } from './audit'
import { createWorkbook, downloadWorkbook } from './xlsx'
import { paginateQuotation, quotationPrintHtml, type QuotationPrintDetails } from './quotationPrint'

export function exportQuotationExcel (quote: Quotation, t: (key: string) => string): void {
  const totals = quoteTotals(quote.lines, quote.discount)
  downloadWorkbook(
    createWorkbook([
      {
        name: t('报价单'),
        rows: [
          [t('报价单号'), quote.number],
          [t('客户名称'), quote.customer],
          [t('日期'), quote.quoteDate],
          [t('币种'), quote.currency],
          [],
          ['序号', '编号', '名称', '数量', '单位', '单价', '合计'].map(t),
          ...quote.lines.flatMap((line, index) => [
            [
              index + 1,
              line.code,
              line.name,
              line.quantity,
              line.uom ?? 'UNIT',
              isFreeLine(line) ? t('赠送') : line.unitPrice,
              totals.amounts[index]
            ],
            ...(line.parts ?? []).map((part, partIndex) => [String.fromCharCode(97 + partIndex) + ')', part.code])
          ]),
          [],
          ...(totals.discount > 0 ? [[t('折扣'), totals.discount]] : []),
          [t('合计'), totals.total],
          [t('有效期'), quote.validity ?? quote.validDays],
          [t('交货条款'), quote.deliveryTerm],
          [t('付款条款'), quote.paymentTerm],
          [t('备注'), [quote.notes, ...(quote.terms ?? [])].filter(Boolean).join('\n')]
        ]
      }
    ]),
    quotationFilename(quote) + '.xlsx'
  )
  void recordExport(t('报价单') + ' · Excel · ' + quote.number)
}

export function openQuotationPrintWindow (): Window | null {
  const popup = window.open('', '_blank')
  if (popup !== null) popup.opener = null
  return popup
}

export async function exportQuotationPdf (
  quote: Quotation,
  popup: Window,
  t: (key: string) => string,
  chinese: boolean
): Promise<void> {
  const { value } = await getClient().domainRequest<QuotationPrintDetails & { error?: string }>(
    'materials-quotation-print' as OperationDomain,
    { id: quote._id }
  )
  if (value.error !== undefined) throw new Error(value.error)
  const media = new Map<string, Promise<string>>()
  async function image (id?: string | null): Promise<string> {
    if (id == null || id === '') return await Promise.resolve('')
    const cached = media.get(id)
    if (cached !== undefined) return await cached
    const lookup = getBlobRef(id as Ref<Blob>, 'image').then((blob) => new URL(blob.src, window.location.href).href)
    media.set(id, lookup)
    return await lookup
  }
  const [logo, signature, lines] = await Promise.all([
    image(value.company?.logo),
    image(value.signer?.signature),
    Promise.all(
      quote.lines.map(async (line) => ({
        ...line,
        photo: await image(line.photo),
        parts:
          line.parts === undefined
            ? undefined
            : await Promise.all(line.parts.map(async (part) => ({ ...part, photo: await image(part.photo) })))
      }))
    )
  ])
  if (value.company !== undefined) value.company.logo = logo
  if (value.signer !== undefined) value.signer.signature = signature
  popup.document.open()
  popup.document.write(
    quotationPrintHtml(
      { ...quote, lines },
      quoteTotals(quote.lines, quote.discount),
      value,
      chinese,
      quotationFilename(quote, value.signer?.initials)
    )
  )
  popup.document.close()
  await paginateQuotation(popup.document)
  popup.focus()
  popup.print()
  void recordExport(t('报价单') + ' · PDF · ' + quote.number)
}
