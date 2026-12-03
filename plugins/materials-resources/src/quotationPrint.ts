// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { quoteTotals, Quotation, QuotationCompany, QuotationSigner } from '@hcengineering/materials'

const html = (value: string = ''): string => value.replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)
const imageUrl = (value: string | undefined): string | undefined =>
  value !== undefined && /^(https?:\/\/|blob:|data:image\/(png|jpeg);base64,)/i.test(value) ? value : undefined

export interface QuotationPrintDetails {
  company?: QuotationCompany
  signer?: QuotationSigner
}

export function quotationPrintHtml (
  quote: Quotation, totals: ReturnType<typeof quoteTotals>, details: QuotationPrintDetails, chinese: boolean
): string {
  const { company, signer } = details
  const formatter = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const money = (value: number): string => formatter.format(value)
  const currency = html(quote.currency === 'MYR' ? 'RM' : quote.currency)
  const logo = imageUrl(company?.logo)
  const signature = imageUrl(signer?.signature)
  const footerUrl = /^https?:\/\//i.test(company?.footerUrl ?? '') ? company?.footerUrl : undefined
  const contact = (label: string, value?: string): string => value ? '<span>' + label + ' : ' + html(value) + '</span>' : ''
  const rows = quote.lines.map((line, index) => ({
    optional: line.optional === true,
    columns: `<td>${line.quantity}</td><td class="description">${html([line.code, line.name].filter(Boolean).join(' · '))}</td>
      <td>${line.unitPrice === 0 ? 'FOC' : money(line.unitPrice)}</td><td>${money(totals.amounts[index])}</td>`
  }))
  const table = (optional: boolean): string => {
    const selected = rows.filter((row) => row.optional === optional)
    if (optional && selected.length === 0) return ''
    return `<table>
      <colgroup><col style="width:7%"><col style="width:9%"><col style="width:58%"><col style="width:13%"><col style="width:13%"></colgroup>
      <thead>${optional ? '<tr><th class="options" colspan="5">Optional Item:</th></tr>' : ''}
       <tr><th>No.</th><th>Unit</th><th>Description</th><th>Unit Price<br>(${currency})</th><th>Total Price<br>(${currency})</th></tr></thead>
      <tbody>${selected.map((row, index) => '<tr><td>' + (index + 1) + '</td>' + row.columns + '</tr>').join('')}</tbody>
    </table>`
  }
  return `<!doctype html><html lang="${chinese ? 'zh' : 'en'}">
<head><meta charset="utf-8"><title>QUOTATION ${html(quote.number)}</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #eef0f2; color: #111; font: 10.5pt/1.29 "Times New Roman", "Microsoft YaHei", "PingFang SC", serif; }
  p, h1, h2 { margin: 0; }
  .page { width: 210mm; height: 297mm; padding: 17mm 10mm 16mm 7mm; margin: 0 auto 6mm; background: white; display: flex; flex-direction: column; }
  .heading { position: relative; display: grid; gap: 4mm; grid-template-columns: 35mm 1fr; align-items: center; min-height: 34mm; padding: 6mm 0 3mm 7mm; }
  .heading.no-logo { grid-template-columns: 1fr; }
  .heading img { display: block; width: 35mm; height: 31mm; object-fit: contain; }
  .heading h2 { position: absolute; right: 0; top: 0; font: bold 15pt Arial, sans-serif; }
  .company { padding: 3mm 0 0 7mm; font: 9.2pt/1.3 Arial, "Microsoft YaHei", sans-serif; overflow-wrap: anywhere; }
  .company strong { font-size: 18pt; margin-right: 2mm; }
  .company small { font-size: 8pt; }
  .address, .term { white-space: pre-wrap; overflow-wrap: anywhere; }
  .number { border-bottom: 1.6pt solid; padding: 0 0 0.6mm 40mm; font-weight: bold; }
  .number span { margin-left: 4mm; }
  .customer { position: relative; display: grid; grid-template-columns: 3fr 1fr; gap: 4mm; padding: 2mm 0 8mm 15mm; overflow-wrap: anywhere; }
  .customer strong { display: block; }
  .customer .date { align-self: end; }
  .attn { margin-top: 3mm; }
  .footer-link { font: 9pt Arial, sans-serif; color: #0000aa; margin: 3mm 0 1mm 6mm; overflow-wrap: anywhere; }
  .footer-link.inactive { visibility: hidden; }
  .layout { flex: 1; min-height: 0; }
  table { table-layout: fixed; width: 100%; border-collapse: collapse; margin-bottom: 2mm; text-align: center; }
  th { border-top: 1.5pt solid; border-bottom: 1.5pt solid; line-height: 1.1; padding: 1.1mm 0.5mm; }
  th.options { text-align: left; border: 0; padding: 2mm 0 1.5mm 15mm; }
  td { padding: 1.2mm 0.7mm; vertical-align: top; overflow-wrap: anywhere; }
  td.description { text-align: left; white-space: pre-wrap; }
  td:nth-last-child(-n+2) { text-align: right; }
  .total { display: grid; grid-template-columns: 1fr 46mm; align-items: center; text-align: right; margin: 2mm 0 2mm auto; gap: 2mm; font-weight: bold; }
  .total b { text-align: center; border-top: 1.3pt solid; border-bottom: 2pt double; }
  .term { margin: 1mm 0 1mm 15mm; }
  .footer { display: flex; justify-content: flex-end; min-height: 26mm; padding: 3mm 6mm 0 0; }
  .signer { min-width: 40mm; max-width: 80mm; text-align: right; font: 9pt/1.28 Arial, "Microsoft YaHei", sans-serif; overflow-wrap: anywhere; }
  .signature-space { height: 10mm; display: flex; justify-content: flex-end; }
  .signature-space img { max-height: 10mm; max-width: 40mm; object-fit: contain; }
  .signer-name { border-top: 0.6pt solid; padding-top: 1mm; }
  @media print { body { background: white; } .page { margin: 0; break-after: page; } .page:last-child { break-after: auto; } }
</style></head>
<body>
<template id="quote-page"><article class="page">
  <header>
    <div class="heading${logo === undefined ? ' no-logo' : ''}">
      <h2>QUOTATION</h2>
      ${logo === undefined ? '' : '<img alt="" src="' + html(logo) + '">'}
      <div class="company">
        <div><strong>${html(company?.name)}</strong><small>${html(company?.registration)}</small></div>
        <div class="address">${html(company?.address)}</div>
        <div>${contact('Tel', company?.phone)} &nbsp; ${contact('Fax', company?.fax)}</div>
        <div>${contact('email', company?.email)}</div>
      </div>
    </div>
    <div class="number">Quotation No<span>${html(quote.number)}</span></div>
  </header>
  ${company?.footerText ? '<div class="footer-link inactive">' +
    (footerUrl === undefined ? html(company.footerText) : '<a href="' + html(footerUrl) + '">' + html(company.footerText) + '</a>') + '</div>' : ''}
  <div class="layout"></div>
  <footer class="footer"><div class="signer">
    <div class="signature-space">${signature === undefined ? '' : '<img alt="" src="' + html(signature) + '">'}</div>
    <div class="signer-name">${html(signer?.name)}</div><div>${html(signer?.phone)}</div>
    <div>${html(signer?.title)}</div><div>${html(signer?.email)}</div>
  </div></footer>
</article></template>
<template id="quote-content">
  <section class="customer"><div>
    <strong>${html(quote.customer.toLocaleUpperCase())}</strong><div class="address">${html(quote.customerAddress)}</div>
    <div>${contact('Tel', quote.customerPhone)}</div><div>${contact('Fax', quote.customerFax)}</div>
    <p class="attn"><b>Attn to :</b> ${html(quote.contact)}</p>
  </div><div class="date"><b>Date :</b> ${html(quote.quoteDate.split('-').reverse().join('/'))}<br>Valid for ${quote.validDays} days</div></section>
  ${table(false)}
  ${totals.discount > 0 ? '<div class="total"><span>Discount</span><span>' + money(totals.discount) + '</span></div>' : ''}
  <div class="total"><span>Total Price</span><b>${money(totals.total)}</b></div>
  ${table(true)}
  ${(quote.terms ?? []).map((term, index) => '<p class="term">' + (index + 1) + '. ' + html(term) + '</p>').join('')}
  ${quote.notes ? '<p class="term">' + html(quote.notes) + '</p>' : ''}
</template>
<main id="quote-pages"></main>
</body></html>`
}

/** Lay out real rows using the browser's font metrics so headers and signatures are repeated on every A4 page. */
export async function paginateQuotation (document: Document): Promise<void> {
  const shell = document.querySelector<HTMLTemplateElement>('#quote-page')
  const content = document.querySelector<HTMLTemplateElement>('#quote-content')
  const output = document.getElementById('quote-pages')
  if (shell === null || content === null || output === null) return
  const newPage = (): HTMLElement => {
    output.append(shell.content.cloneNode(true))
    return output.lastElementChild?.querySelector('.layout') as HTMLElement
  }
  let body = newPage()
  await Promise.all(Array.from(output.querySelectorAll('img'), async (image) => await image.decode().catch(() => {})))
  await document.fonts.ready
  const overflows = (): boolean =>
    (body.lastElementChild?.getBoundingClientRect().bottom ?? 0) > body.getBoundingClientRect().bottom + 0.5
  for (const original of Array.from(content.content.children)) {
    if (original.tagName !== 'TABLE') {
      const block = original.cloneNode(true)
      body.append(block)
      if (overflows() && body.childElementCount > 1) {
        body = newPage()
        body.append(block)
      }
      continue
    }
    const source = original as HTMLTableElement
    const startTable = (): HTMLTableElement => {
      const copy = source.cloneNode(false) as HTMLTableElement
      for (const heading of Array.from(source.children).filter((item) => item.tagName !== 'TBODY')) {
        copy.append(heading.cloneNode(true))
      }
      copy.createTBody()
      body.append(copy)
      return copy
    }
    let copy = startTable()
    for (const row of Array.from(source.tBodies[0].rows)) {
      const next = row.cloneNode(true)
      const target = copy.tBodies[0]
      target.append(next)
      if (overflows() && (target.rows.length > 1 || body.childElementCount > 1)) {
        next.parentNode?.removeChild(next)
        if (target.rows.length === 0) copy.remove()
        body = newPage()
        copy = startTable()
        copy.tBodies[0].append(next)
      }
    }
  }
  output.lastElementChild?.querySelector('.footer-link')?.classList.remove('inactive')
}
