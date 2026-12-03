// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Quotation } from '@hcengineering/materials'
import { quotationPrintHtml } from '../quotationPrint'

test('Chinese printing preserves characters and escapes all user-supplied text', () => {
  const quote = {
    number: 'QT-2026-0001', customer: '测试客户 <外部>', contact: '假联系人', quoteDate: '2026-12-03',
    currency: 'MYR', validDays: 30, notes: '<script>测试</script>\n第二行',
    lines: [{ id: 'a', code: 'F&1', name: '测试物料', quantity: 2, unitPrice: 0 }]
  } as Quotation
  const totals = { amounts: [0], subtotal: 0, discount: 0, total: 0 }
  const doc = quotationPrintHtml(quote, totals, '测试公司 <销售部>', (key) => key, true)
  expect(doc).toContain('<meta charset="utf-8">')
  expect(doc).toContain('测试公司 &lt;销售部&gt;')
  expect(doc).toContain('测试客户 &lt;外部&gt;')
  expect(doc).toContain('F&amp;1')
  expect(doc).toContain('赠送')
  expect(doc).toContain('客户签名')
  expect(doc).toContain('&lt;script&gt;测试&lt;/script&gt;\n第二行')
  expect(doc).not.toContain('<script>')
})
