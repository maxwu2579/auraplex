// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { quoteTotals, Quotation, QuotationCompany, QuotationSigner } from '@hcengineering/materials'

const opening = 'Thank you for your inquiry. We are pleased to submit our quote as follows:'
const escape = (value: string = ''): string =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char
  )
const image = (url?: string | null, css = ''): string =>
  url != null && url !== '' && /^(https?:\/\/|blob:|data:image\/(png|jpeg);base64,)/i.test(url)
    ? `<img class="${css}" src="${escape(url)}" alt="">`
    : ''

export interface QuotationPrintDetails {
  company?: QuotationCompany
  signer?: QuotationSigner
}

export function quotationPrintHtml (
  quote: Quotation,
  totals: ReturnType<typeof quoteTotals>,
  details: QuotationPrintDetails,
  chinese: boolean,
  filename = quote.number
): string {
  const { company, signer } = details
  const preparer = (quote.from ?? '') !== '' ? quote.from : signer?.name
  const prices = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const qty = new Intl.NumberFormat('en-MY', { maximumFractionDigits: 3 })
  const money = (value: number): string => prices.format(value)
  const currency = escape(quote.currency === 'MYR' ? 'RM' : quote.currency)
  const text = (label: string, value?: string): string =>
    (value ?? '') !== '' ? `<p>${label}: ${escape(value)}</p>` : ''
  const rows = quote.lines
    .map((line, i) => {
      const kind = line.kind ?? (line.material === undefined ? 'free' : 'material')
      const description =
        kind === 'material'
          ? `<div>${escape(line.code)}</div><strong class="line-name">${escape(line.name)}</strong>${image(line.photo, 'item-photo')}`
          : kind === 'kit'
            ? `<div>${escape(line.name)}</div><div class="parts">${(line.parts ?? [])
                .map(
                  (part, index) =>
                    `<div><strong>${String.fromCharCode(97 + index)}) ${escape(part.code)}</strong>${image(part.photo, 'item-photo')}</div>`
                )
                .join('')}</div>`
            : escape([line.code, line.name].filter(Boolean).join(' · '))
      return `<tr data-line="${i + 1}"><td>${i + 1}.</td><td class="description">${description}${line.optional === true ? '<small>Optional item</small>' : ''}</td>
      <td class="right">${qty.format(line.quantity)}</td><td class="uom">${escape(line.uom ?? 'UNIT')}</td>
      <td class="right">${line.unitPrice === 0 ? 'FOC' : money(line.unitPrice)}</td><td class="right">${money(totals.amounts[i])}</td></tr>`
    })
    .join('')
  const note = [quote.notes, ...(quote.terms ?? [])].filter(Boolean).join('\n')
  return `<!doctype html><html lang="${chinese ? 'zh' : 'en'}"><head><meta charset="utf-8"><title>${escape(filename)}</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #eef0f2; color: #111; font: 9pt/1.27 Arial, "Microsoft YaHei", "PingFang SC", sans-serif; }
  p, h1, h2 { margin: 0; }
  .page { width: 210mm; height: 296.7mm; padding: 10mm 13mm 9mm; margin: 0 auto 5mm; background: white; display: flex; flex-direction: column; }
  .company { position: relative; text-align: center; min-height: 28mm; border-bottom: 0.55pt solid; padding: 0 31mm 1.1mm; overflow-wrap: anywhere; }
  .company img { width: 25mm; height: 25mm; object-fit: contain; position: absolute; top: 0; left: 3mm; }
  .company h1 { font-size: 13pt; }
  .company small { margin-left: 1mm; font-size: 7pt; font-weight: normal; }
  .company p { font-size: 8.4pt; }
  .quote-title { display: grid; align-items: baseline; grid-template-columns: 1fr 1fr 1fr; padding: 0.65mm 0 2.2mm; }
  .quote-title h2 { grid-column: 2; text-align: center; font-size: 13pt; }
  .quote-title strong { padding: 0 0 0 4mm; white-space: nowrap; }
  .customer-meta { display: grid; grid-template-columns: 58% 1fr; gap: 8%; align-items: stretch; }
  .customer { position: relative; display: flex; flex-direction: column; justify-content: space-between; min-height: 35mm; padding: 1.4mm 3mm 2mm; overflow-wrap: anywhere;
    background: linear-gradient(#111,#111) left top/8mm 0.32mm, linear-gradient(#111,#111) left top/0.32mm 5mm,
    linear-gradient(#111,#111) right top/8mm 0.32mm, linear-gradient(#111,#111) right top/0.32mm 5mm,
    linear-gradient(#111,#111) left bottom/8mm 0.32mm, linear-gradient(#111,#111) left bottom/0.32mm 5mm,
    linear-gradient(#111,#111) right bottom/8mm 0.32mm, linear-gradient(#111,#111) right bottom/0.32mm 5mm;
    background-repeat: no-repeat; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .customer strong { display: block; }
  .address, .description, .note, .term-value { white-space: pre-wrap; overflow-wrap: anywhere; }
  .phones { display: flex; gap: 8mm; margin-top: 1mm; flex-wrap: wrap; }
  .meta { display: grid; grid-template-columns: 21mm 1fr; align-content: start; gap: 1.5mm 1.1mm; padding-top: 1.5mm; overflow-wrap: anywhere; }
  .meta div:nth-child(2n) { display: grid; grid-template-columns: 3mm 1fr; gap: 1mm; }
  .opener { margin: 2.2mm 1mm 0.8mm; overflow-wrap: anywhere; }
  .layout { flex: 1; min-height: 0; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; }
  thead { border-top: 0.7pt solid; border-bottom: 0.7pt solid; }
  th { padding: 0.5mm 1mm; font-weight: normal; text-align: center; line-height: 1.15; }
  td { padding: 0.7mm 1mm; vertical-align: top; overflow-wrap: anywhere; }
  th:first-child, td:first-child, .uom { text-align: center; }
  .right { text-align: right; font-variant-numeric: tabular-nums; }
  .line-name { display: block; margin-top: 0.25mm; }
  .item-photo { display: block; width: 36mm; height: 25mm; object-fit: contain; object-position: left center; margin: 0.5mm 0 0 1mm; }
  .parts { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 0.7mm 2mm; margin-top: 0.8mm; white-space: normal; }
  .parts img { max-width: 100%; }
  tr { break-inside: avoid; }
  tr.compact .item-photo { height: 15mm; }
  .summary { border-top: 0.7pt solid; padding-top: 1.7mm; display: grid; grid-template-columns: 1fr 43mm; gap: 1mm 5mm; }
  .terms { display: grid; grid-template-columns: 27mm 1fr; gap: 0.6mm 1.5mm; }
  .total { display: flex; gap: 2mm; align-items: start; }
  .total strong:last-child { text-align: right; flex: 1; border: 0.7pt solid; padding: 0 1mm; }
  .discount { grid-column: 2; text-align: right; }
  .note { grid-column: 1 / -1; margin-top: 3mm; }
  .signature { grid-column: 1 / -1; width: 57mm; margin-top: 12mm; }
  .signature-image { display: block; width: 100%; height: 12mm; object-fit: contain; }
  .signature p { min-height: 0.8mm; }
  .signature-name { border-top: 0.55pt solid; text-align: center; padding-top: 0.9mm; margin-top: 10mm; }
  .signature-image + .signature-name { margin-top: 0; }
  @media print { .page { break-after: page; margin: 0; } .page:last-child { break-after: auto; } body { background: white; } }
</style></head><body>
<template id="quote-page"><article class="page">
  <header>
    <div class="company">${image(company?.logo)}<h1>${escape(company?.name)} ${company?.registration !== undefined && company.registration !== '' ? '<small>(' + escape(company.registration) + ')</small>' : ''}</h1>
      <p class="address">${escape(company?.address)}</p>
      ${text('SST ID', company?.sstId)} ${text('Tel', company?.phone)} ${text('Website', company?.website)} ${text('Email', company?.email)}
    </div>
    <div class="quote-title"><h2>QUOTATION</h2><strong>No. : &nbsp; ${escape(quote.number)}</strong></div>
    <div class="customer-meta">
      <div class="customer"><div><strong>${escape(quote.customer)}</strong><p>${escape(quote.contact)}</p><p class="address">${escape(quote.customerAddress)}</p></div>
        <div class="phones"><span>TEL : &nbsp;${escape(quote.customerPhone)}</span><span>FAX : &nbsp;${escape(quote.customerFax)}</span></div>
      </div>
      <div class="meta">
        <span>Your Ref.</span><div><span>:</span>${escape(quote.yourRef)}</div>
        <span>From</span><div><span>:</span>${escape(preparer)}</div>
        <span>C. C.</span><div><span>:</span>${escape(quote.cc)}</div>
        <span>Date</span><div><span>:</span>${escape(quote.quoteDate.split('-').reverse().join('/'))}</div>
        <span>Page</span><div><span>:</span><span class="page-number"></span></div>
      </div>
    </div>
    <p class="opener">${escape((company?.opening ?? '') !== '' ? (company?.opening ?? '') : opening)}</p>
  </header>
  <div class="layout"><table><colgroup><col style="width:6%"><col style="width:48%"><col style="width:8%"><col style="width:10%"><col style="width:14%"><col style="width:14%"></colgroup>
    <thead><tr><th>Item</th><th>Description</th><th class="right">Qty</th><th>UOM</th><th class="right">U/ Price<br>${currency}</th><th class="right">Total<br>${currency}</th></tr></thead>
    <tbody></tbody></table></div>
</article></template>
<template id="quote-rows"><table><tbody>${rows}</tbody></table></template>
<template id="quote-summary"><section class="summary">
  <div class="terms">
    <b>Validity :</b><span class="term-value">${escape(quote.validity ?? quote.validDays + ' days')}</span>
    <b>Delivery Term :</b><span class="term-value">${escape(quote.deliveryTerm)}</span>
    <b>Payment Term :</b><span class="term-value">${escape(quote.paymentTerm)}</span>
  </div>
  <div><div class="total"><strong>Total</strong><strong>${money(totals.total)}</strong></div>
    ${totals.discount > 0 ? '<p class="discount">Discount ' + money(totals.discount) + '</p>' : ''}
  </div>
  <p class="note">Note : ${escape(note)}</p>
  <div class="signature"><p>Yours faithfully,</p>${image(signer?.signature, 'signature-image')}<p class="signature-name">${escape(preparer)}</p></div>
</section></template>
<main id="quote-pages"></main>
</body></html>`
}

/** Measure the same DOM that Chrome prints so each complete row stays on one physical page. */
export async function paginateQuotation (document: Document): Promise<void> {
  const source = (id: string): DocumentFragment => {
    const template = document.querySelector<HTMLTemplateElement>('#' + id)
    if (template === null) throw new Error('Quotation template is missing')
    return template.content
  }
  const output = document.getElementById('quote-pages')
  if (output === null) throw new Error('Quotation page is missing')
  const shell = source('quote-page')
  const rows = source('quote-rows')
  const summary = source('quote-summary')
  const images = [shell, rows, summary].flatMap((part) => Array.from(part.querySelectorAll('img')))
  // Resolve the image sizes before layout, and keep image failures from blocking the print forever.
  const links = [...new Set(images.map((element) => element.src))]
  const failed = new Set<string>()
  await Promise.all(
    links.map(async (url) => {
      const element = document.createElement('img')
      element.src = url
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          element.decode(),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => {
              reject(new Error('Image loading timed out'))
            }, 6000)
          })
        ])
      } catch {
        failed.add(url)
      } finally {
        clearTimeout(timer)
      }
    })
  )
  for (const element of images) if (failed.has(element.src)) element.remove()
  await document.fonts.ready
  function createPage (): { body: HTMLElement, tableBody: HTMLTableSectionElement } {
    output?.append(shell.cloneNode(true))
    const page = output?.lastElementChild
    const body = page?.querySelector<HTMLElement>('.layout')
    const tableBody = body?.querySelector<HTMLTableSectionElement>('tbody')
    if (body == null || tableBody == null) throw new Error('Quotation table is missing')
    return { body, tableBody }
  }
  let page = createPage()
  function overflow (): boolean {
    return (
      (page.body.lastElementChild?.getBoundingClientRect().bottom ?? 0) >
      page.body.getBoundingClientRect().bottom + 0.25
    )
  }
  for (const original of Array.from(rows.querySelectorAll('tr'))) {
    const row = original.cloneNode(true) as HTMLTableRowElement
    page.tableBody.append(row)
    if (overflow() && page.tableBody.rows.length > 1) {
      page = createPage()
      page.tableBody.append(row)
    }
    if (overflow()) row.classList.add('compact')
    if (overflow()) throw new Error('A quotation line is too tall to print intact')
  }
  const last = summary.firstElementChild?.cloneNode(true)
  if (last !== undefined) {
    page.body.append(last)
    if (overflow() && page.tableBody.rows.length > 0) {
      const previous = page.tableBody
      page = createPage()
      page.body.append(last)
      // Keep at least one item with the summary when both can fit on the final page.
      const lastRow = previous.rows.length > 1 ? previous.lastElementChild : null
      if (lastRow !== null) {
        page.tableBody.append(lastRow)
        if (overflow()) previous.append(lastRow)
      }
    }
    if (overflow()) throw new Error('The quotation terms are too long to fit on the final page')
  }
  const pages = Array.from(output.querySelectorAll('.page-number'))
  pages.forEach((element, i) => {
    element.textContent = i + 1 + ' of ' + pages.length
  })
}
