// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { getBlobRef, getClient } from '@hcengineering/presentation'
import type { Blob, OperationDomain, Ref } from '@hcengineering/core'
import { defaultQuotationTerm, isFreeLine, quoteTotals, type Quotation } from '@hcengineering/materials'
import { recordExport } from './audit'
import { createWorkbook, downloadWorkbook } from './xlsx'
import { paginateQuotation, quotationPrintHtml, type QuotationPrintDetails } from './quotationPrint'

export function exportQuotationExcel (quote: Quotation, t: (key: string) => string): void {
  const totals = quoteTotals(quote.lines, quote.discount)
  downloadWorkbook(createWorkbook([{ name: t('报价单'), rows: [
    [t('报价单号'), quote.number], [t('客户名称'), quote.customer], [t('联系人'), quote.contact],
    [t('日期'), quote.quoteDate], [t('有效期（天）'), quote.validDays], [t('币种'), quote.currency], [],
    ['编号', '名称', '数量', '单价', '小计', '可选项'].map(t),
    ...quote.lines.map((line, index) => [line.code, line.name, line.quantity, isFreeLine(line) ? t('赠送') : line.unitPrice, totals.amounts[index], line.optional ? t('可选项') : '']),
    [], [t('小计'), totals.subtotal], [t('折扣'), totals.discount], [t('合计'), totals.total], [t('备注'), quote.notes]
  ] }]), quote.number + '.xlsx')
  void recordExport(t('报价单') + ' · Excel · ' + quote.number)
}

export async function exportQuotationPdf (quote: Quotation, t: (key: string) => string, chinese: boolean): Promise<boolean> {
  const popup = window.open('', '_blank')
  if (popup === null) return false
  popup.opener = null
  try {
    const { value } = await getClient().domainRequest<QuotationPrintDetails & { error?: string }>(
      'materials-quotation-print' as OperationDomain, { id: quote._id })
    if (value.error !== undefined) throw new Error(value.error)
    const image = async (id?: string): Promise<string> =>
      id ? new URL((await getBlobRef(id as Ref<Blob>, 'image')).src, window.location.href).href : ''
    const [logo, signature] = await Promise.all([image(value.company?.logo), image(value.signer?.signature)])
    if (value.company !== undefined) value.company.logo = logo
    if (value.signer !== undefined) value.signer.signature = signature
    popup.document.open()
    const defaults = value.company?.terms ?? []
    popup.document.write(quotationPrintHtml({ ...quote, terms: quote.terms ?? (defaults.length > 0 ? defaults : [defaultQuotationTerm]) },
      quoteTotals(quote.lines, quote.discount), value, chinese))
    popup.document.close()
    await paginateQuotation(popup.document)
    popup.focus()
    popup.print()
    void recordExport(t('报价单') + ' · PDF · ' + quote.number)
    return true
  } catch (error) {
    popup.close()
    throw error
  }
}
