// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/consistent-type-assertions */
import type { Quotation, QuotationCompany } from '@hcengineering/materials'
import { quotationPrintHtml } from '../quotationPrint'

test('puts images on priced rows, escapes text, and keeps company header separate from the final summary', () => {
  const quote = {
    number: 'ARQ2031-0001',
    customer: '测试客户 <external>',
    customerAddress: '第一行\n第二行',
    contact: '假联系人',
    quoteDate: '2031-01-03',
    currency: 'MYR',
    validDays: 30,
    notes: '<script>测试</script>',
    lines: [
      {
        id: 'a',
        kind: 'material',
        code: 'F&1',
        name: '测试物料',
        quantity: 2,
        unitPrice: 0,
        uom: 'PCS',
        photo: 'https://example.test/a.jpg'
      },
      {
        id: 'b',
        kind: 'kit',
        name: 'Kit fixture',
        quantity: 1,
        unitPrice: 200,
        uom: 'SET',
        parts: [{ id: 'c', code: 'FAKE-C', photo: 'https://example.test/c.jpg' }]
      }
    ]
  } as Quotation
  const company: QuotationCompany = {
    name: '测试公司 <销售部>',
    registration: 'F-123',
    address: '',
    phone: '',
    fax: '',
    email: '',
    terms: [],
    logo: 'javascript:alert(1)',
    footerText: 'Old link',
    footerUrl: 'https://example.test/'
  }
  const doc = quotationPrintHtml(
    quote,
    { amounts: [0, 200], subtotal: 200, discount: 0, total: 200 },
    {
      company,
      signer: { name: 'Fixture Person', initials: 'FP', email: '', phone: '', title: 'Fixture title', signature: '' }
    },
    true,
    'fixture-export'
  )
  for (const expected of [
    '<title>fixture-export</title>',
    'QUOTATION',
    'No. :',
    '测试公司 &lt;销售部&gt;',
    '测试客户 &lt;external&gt;',
    '第一行\n第二行',
    'F&amp;1',
    '<strong class="line-name">测试物料</strong>',
    'FOC',
    '>PCS<',
    'a) FAKE-C',
    'https://example.test/a.jpg',
    'https://example.test/c.jpg',
    '&lt;script&gt;测试&lt;/script&gt;'
  ]) {
    expect(doc).toContain(expected)
  }
  const [repeated, final] = doc.split('<template id="quote-summary">')
  expect(repeated).toContain('class="page-number"')
  expect(repeated).toContain('<thead>')
  expect(repeated).not.toContain('Yours faithfully,')
  expect(final).toContain('Yours faithfully,')
  expect(final).toContain('Fixture Person')
  expect(final).toContain('<strong>200.00</strong>')
  expect(doc).not.toContain('Old link')
  expect(doc).not.toContain('javascript:')
})
