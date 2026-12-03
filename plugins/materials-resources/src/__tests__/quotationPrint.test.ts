// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { Quotation, QuotationCompany } from '@hcengineering/materials'
import { quotationPrintHtml } from '../quotationPrint'

test('prints the company layout, optional items, FOC and safe multilingual data', () => {
  const quote = {
    number: 'ARQ2026-1-SERVICE-CJ', customer: '测试客户 <external>', customerAddress: '第一行\n第二行',
    contact: '假联系人', quoteDate: '2026-12-03', currency: 'MYR', validDays: 30,
    notes: '<script>测试</script>\n第二行', terms: ['Fixture & term'],
    lines: [{ id: 'a', code: 'F&1', name: '测试物料', quantity: 2, unitPrice: 0 },
      { id: 'b', code: 'B2', name: 'Optional fixture', quantity: 1, unitPrice: 200, optional: true }]
  } as Quotation
  const company: QuotationCompany = { name: '测试公司 <销售部>', registration: 'F-123', address: '', phone: '', fax: '',
    email: '', terms: [], logo: 'javascript:alert(1)', footerText: 'Fixture link', footerUrl: 'https://example.test/' }
  const doc = quotationPrintHtml(quote, { amounts: [0, 200], subtotal: 0, discount: 0, total: 0 }, {
    company, signer: { name: 'Fixture Person', initials: 'FP', email: '', phone: '', title: 'Fixture title', signature: '' }
  }, true)
  for (const expected of ['QUOTATION', 'Quotation No', '测试公司 &lt;销售部&gt;', '测试客户 &lt;EXTERNAL&gt;',
    '第一行\n第二行', 'F&amp;1', 'FOC', 'Optional Item:', '<b>0.00</b>', 'Fixture &amp; term',
    'https://example.test/', 'Fixture Person', '&lt;script&gt;测试&lt;/script&gt;\n第二行']) expect(doc).toContain(expected)
  expect(doc).not.toContain('javascript:')
  expect(doc).not.toContain('<script>')
})
