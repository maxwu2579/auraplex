// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import presentation from '@hcengineering/presentation'
import { getMetadata } from '@hcengineering/platform'
import { isFreeLine, quoteTotals, type Quotation } from '@hcengineering/materials'
import { recordExport } from './audit'
import { createWorkbook, downloadWorkbook } from './xlsx'
import { quotationPrintHtml } from './quotationPrint'

export function exportQuotationExcel (quote: Quotation, t: (key: string) => string): void {
  const totals = quoteTotals(quote.lines, quote.discount)
  downloadWorkbook(createWorkbook([{ name: t('报价单'), rows: [
    [t('报价单号'), quote.number], [t('客户名称'), quote.customer], [t('联系人'), quote.contact],
    [t('日期'), quote.quoteDate], [t('有效期（天）'), quote.validDays], [t('币种'), quote.currency], [],
    ['编号', '名称', '数量', '单价', '小计'].map(t),
    ...quote.lines.map((line, index) => [line.code, line.name, line.quantity, isFreeLine(line) ? t('赠送') : line.unitPrice, totals.amounts[index]]),
    [], [t('小计'), totals.subtotal], [t('折扣'), totals.discount], [t('合计'), totals.total], [t('备注'), quote.notes]
  ] }]), quote.number + '.xlsx')
  void recordExport(t('报价单') + ' · Excel · ' + quote.number)
}

export function exportQuotationPdf (quote: Quotation, t: (key: string) => string, chinese: boolean): boolean {
  const popup = window.open('', '_blank')
  if (popup === null) return false
  popup.opener = null
  const company = getMetadata(presentation.metadata.WorkspaceName) ?? 'Auraplex'
  popup.document.open()
  const totals = quoteTotals(quote.lines, quote.discount)
  popup.document.write(quotationPrintHtml(quote, totals, company, t, chinese))
  popup.document.close()
  void popup.document.fonts.ready.then(() => {
    popup.focus()
    popup.print()
  })
  void recordExport(t('报价单') + ' · PDF · ' + quote.number)
  return true
}
