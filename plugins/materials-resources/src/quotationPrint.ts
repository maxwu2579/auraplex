// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { quoteTotals, Quotation } from '@hcengineering/materials'

const html = (value: string): string => value.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)

/** Replace this template when the company supplies its quotation layout. */
export function quotationPrintHtml (
  quote: Quotation,
  totals: ReturnType<typeof quoteTotals>,
  company: string,
  t: (key: string) => string,
  chinese: boolean
): string {
  const number = new Intl.NumberFormat(chinese ? 'zh' : 'en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const label = (key: string): string => html(t(key))
  const value = (money: number): string => html(quote.currency + ' ' + number.format(money))
  const rows = quote.lines.map((line, index) => `<tr><td>${html(line.code)}</td><td>${html(line.name)}</td>
    <td>${line.quantity}</td><td>${line.unitPrice === 0 ? label('赠送') : value(line.unitPrice)}</td>
    <td>${value(totals.amounts[index])}</td></tr>`).join('')
  return `<!doctype html>
<html lang="${chinese ? 'zh' : 'en'}">
<head>
  <meta charset="utf-8">
  <title>${label('报价单')} ${html(quote.number)}</title>
  <style>
    @page { size: A4; margin: 17mm; }
    body { color: #151c24; font: 11pt/1.5 system-ui, "Microsoft YaHei", "PingFang SC", sans-serif; max-width: 182mm; margin: 0 auto; }
    header { display: flex; justify-content: space-between; align-items: end; gap: 10mm; border-bottom: 2px solid #1d3552; padding: 0 0 4mm; }
    h1, h2, p, dl { margin: 0; }
    h1 { font-size: 21pt; }
    h2 { font-size: 15pt; }
    .number { text-align: right; white-space: nowrap; }
    dl { display: grid; grid-template-columns: max-content 1fr max-content 1fr; gap: 2mm 5mm; padding: 6mm 0; }
    dt { color: #47505b; }
    dd { margin: 0; overflow-wrap: anywhere; }
    table { border-collapse: collapse; width: 100%; margin: 3mm 0 5mm; }
    thead { display: table-header-group; }
    th, td { padding: 2.5mm; border-bottom: 1px solid #cbd2d9; text-align: left; overflow-wrap: anywhere; }
    th { border-bottom-color: #1d3552; }
    th:nth-child(n+3), td:nth-child(n+3) { text-align: right; white-space: nowrap; }
    tr { break-inside: avoid; }
    .totals { margin-left: auto; width: max(40%, 56mm); grid-template-columns: 1fr max-content; break-inside: avoid; }
    .totals dd { text-align: right; }
    .notes { margin-top: 4mm; white-space: pre-wrap; overflow-wrap: anywhere; }
    .signature { margin-top: 15mm; display: flex; justify-content: space-between; gap: 6mm; break-inside: avoid; }
    .signature div { width: 45%; border-top: 1px solid #151c24; padding-top: 2mm; }
  </style>
</head>
<body>
  <header><h1>${html(company)}</h1><div class="number"><h2>${label('报价单')}</h2>${html(quote.number)}</div></header>
  <dl>
    <dt>${label('客户名称')}</dt><dd>${html(quote.customer)}</dd><dt>${label('联系人')}</dt><dd>${html(quote.contact || '—')}</dd>
    <dt>${label('日期')}</dt><dd>${html(quote.quoteDate)}</dd><dt>${label('有效期（天）')}</dt><dd>${quote.validDays}</dd>
  </dl>
  <table>
    <thead><tr>${['编号', '名称', '数量', '单价', '小计'].map((key) => '<th>' + label(key) + '</th>').join('')}</tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <dl class="totals">
    <dt>${label('小计')}</dt><dd>${value(totals.subtotal)}</dd>
    <dt>${label('折扣')}</dt><dd>${value(totals.discount)}</dd>
    <dt><strong>${label('合计')}</strong></dt><dd><strong>${value(totals.total)}</strong></dd>
  </dl>
  ${quote.notes === '' ? '' : '<p><strong>' + label('备注') + '</strong></p><p class="notes">' + html(quote.notes) + '</p>'}
  <div class="signature"><div>${label('经办人签名')}</div><div>${label('客户签名')}</div></div>
</body>
</html>`
}
