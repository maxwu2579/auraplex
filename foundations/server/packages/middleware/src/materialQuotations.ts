// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, {
  generateId,
  TxProcessor,
  type AttachedDoc,
  type AccountUuid,
  type Class,
  type Doc,
  type DocumentClassQuery,
  type DomainParams,
  type Ref,
  type TxCUD
} from '@hcengineering/core'
import { auditEventClass, materialClass, materialStockScope, photoClass } from './materialRemoval'
import { validDate, validQty, type MaterialsWrite } from './materialPurchases'
import { companySettings, quotationSigner, validTerms, type QuoteCompany, type QuoteSigner } from './quotationSettings'

interface ReferencePrice {
  amount: number
  currency: string
  year: number
  month?: number
}
interface Pricing extends Doc {
  referencePrice?: number
  referenceCurrency?: string
  referenceYear?: number
  referenceMonth?: number
  referenceRevision?: number
  referencePriceHistory?: Array<{ actor: AccountUuid, time: number, previous?: ReferencePrice, next: ReferencePrice }>
}
interface PriceImportAudit extends Doc {
  kind: 'update'
  actor: AccountUuid
  label: string
  count: number
  firstOn: number
  lastOn: number
}

export const priceImportAuditPrefix = 'materials-price-import:'
const priceImportAuditClass = auditEventClass as Ref<Class<PriceImportAudit>>

interface QuotePart {
  id: string
  material?: Ref<Pricing>
  code: string
  photo?: string | null
}
interface QuoteLine {
  id: string
  material?: Ref<Pricing>
  code: string
  name: string
  quantity: number
  unitPrice: number
  referencePrice?: number
  referenceCurrency?: string
  optional?: boolean
  kind?: 'material' | 'free' | 'kit'
  uom?: string
  photo?: string | null
  parts?: QuotePart[]
}
interface Quote extends Doc {
  number: string
  year: number
  sequence: number
  customer: string
  customerAddress?: string
  customerPhone?: string
  customerFax?: string
  yourRef?: string
  cc?: string
  from?: string
  validity?: string
  deliveryTerm?: string
  paymentTerm?: string
  signerInitials?: string
  category?: string
  terms?: string[]
  contact: string
  quoteDate: string
  validDays: number
  notes: string
  currency: string
  lines: QuoteLine[]
  discount: { kind: 'amount' | 'percent', value: number } | null
  status: 'draft' | 'sent'
  author: AccountUuid
  revision: number
}

export const quotationClass = 'materials:class:Quotation' as Ref<Class<Quote>>
const pricingClass = materialClass as Ref<Class<Pricing>>
const quoteScope = 'materials-quotations'
const categories = ['PARTS', 'TRADING', 'MANUFACTURING', 'SERVICE']
const quotePhotoClass = photoClass as Ref<Class<AttachedDoc & { file: string }>>
const priceFields = new Set([
  'referencePrice',
  'referenceCurrency',
  'referenceYear',
  'referenceMonth',
  'referenceRevision',
  'referencePriceHistory'
])
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max
const money = (value: unknown, max: number): value is number =>
  typeof value === 'number' && value >= 0 && value <= max && Math.round(value * 100) / 100 === value
const currency = (value: unknown): value is string => typeof value === 'string' && /^[A-Z]{3}$/.test(value)
const validYear = (value: number): boolean => Number.isSafeInteger(value) && value >= 1900 && value <= 9999
const validMonth = (value: unknown): boolean =>
  value === undefined || (Number.isSafeInteger(value) && (value as number) >= 1 && (value as number) <= 12)
const idText = (value: unknown): value is string => text(value, 200) && value !== ''

export function touchesReferencePrices (data: object): boolean {
  const protectedKey = (key: string): boolean => priceFields.has(key.split('.')[0])
  return Object.entries(data).some(
    ([key, value]) =>
      protectedKey(key) ||
      (key.startsWith('$') &&
        value != null &&
        typeof value === 'object' &&
        (Object.keys(value).some(protectedKey) ||
          (key === '$rename' &&
            Object.values(value).some((target) => typeof target === 'string' && protectedKey(target)))))
  )
}

export function quotationNumber (year: number, sequence: number): string {
  return 'ARQ' + year + '-' + String(sequence).padStart(4, '0')
}

export async function quotationPrintDetails (
  id: unknown,
  access: MaterialsWrite
): Promise<{ company?: QuoteCompany, signer?: QuoteSigner & { name: string }, error?: string }> {
  if (!idText(id)) return { error: 'invalid' }
  const quote = await access.findOne(quotationClass, { _id: id as Ref<Quote>, space: core.space.Workspace })
  if (quote === undefined) return { error: 'missing' }
  const [company, signer] = await Promise.all([companySettings(access), quotationSigner(access, quote.author)])
  return { company: company?.company, signer }
}

interface PriceEntry {
  id: string
  amount: number
}
interface PriceImport {
  id: string
  filenames: string[]
}

export async function setReferencePrices (args: DomainParams, access: MaterialsWrite): Promise<{ error?: string }> {
  const { ids, amount, year, month } = args
  const code = typeof args.currency === 'string' ? args.currency.trim().toUpperCase() : args.currency
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > 100 ||
    !ids.every(idText) ||
    !money(amount, 1e6) ||
    !validYear(year) ||
    !validMonth(month) ||
    !currency(code)
  ) {
    return { error: 'invalid' }
  }
  const { error } = await writeReferencePrices(
    [...new Set<string>(ids)].map((id) => ({ id, amount })),
    code,
    year,
    month,
    access
  )
  return error === undefined ? {} : { error }
}

export async function importReferencePrices (
  args: DomainParams,
  access: MaterialsWrite
): Promise<{ changed?: number, error?: string }> {
  const { items, year, month } = args
  const code = typeof args.currency === 'string' ? args.currency.trim().toUpperCase() : args.currency
  if (
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > 100 ||
    !items.every((item) => item != null && idText(item.id) && money(item.amount, 1e6)) ||
    new Set(items.map((item) => item.id)).size !== items.length ||
    !validYear(year) ||
    month === undefined ||
    !validMonth(month) ||
    !currency(code)
  ) {
    return { error: 'invalid' }
  }
  const importId = args.importId ?? generateId()
  const filenames = args.filenames ?? []
  if (
    typeof importId !== 'string' ||
    !/^[a-zA-Z0-9-]{1,80}$/.test(importId) ||
    !Array.isArray(filenames) ||
    !filenames.every((name) => text(name, 255) && name.trim() !== '' && !/[\\/]/.test(name)) ||
    filenames.join(', ').length > 10000
  ) {
    return { error: 'invalid' }
  }
  return await writeReferencePrices(items, code, year, month, access, { id: importId, filenames })
}

async function writeReferencePrices (
  entries: PriceEntry[],
  code: string,
  year: number,
  month: number | undefined,
  access: MaterialsWrite,
  imported?: PriceImport
): Promise<{ changed?: number, error?: string }> {
  const { actor, factory, findOne, apply } = access
  const now = Date.now()
  const space = core.space.Workspace
  const match: DocumentClassQuery<Doc>[] = []
  const absent: DocumentClassQuery<Doc>[] = []
  const txes: TxCUD<Doc>[] = []
  const materials = await access.findAll(pricingClass, {
    _id: { $in: entries.map(({ id }) => id as Ref<Pricing>) },
    space
  })
  const byId = new Map(materials.map((item) => [item._id, item]))
  for (const { id: rawId, amount } of entries) {
    const id = rawId as Ref<Pricing>
    const item = byId.get(id)
    if (item === undefined) return { error: 'materialMissing' }
    const previous =
      item.referencePrice === undefined
        ? undefined
        : {
            amount: item.referencePrice,
            currency: item.referenceCurrency ?? 'MYR',
            year: item.referenceYear ?? year,
            ...(item.referenceMonth === undefined ? {} : { month: item.referenceMonth })
          }
    const unchanged =
      previous?.amount === amount && previous.currency === code && previous.year === year && previous.month === month
    if (!unchanged || imported !== undefined) {
      match.push({
        _class: pricingClass,
        query: { _id: id, referenceRevision: item.referenceRevision ?? { $exists: false } }
      })
    }
    if (unchanged) continue
    const next: ReferencePrice =
      month === undefined ? { amount, currency: code, year } : { amount, currency: code, year, month }
    txes.push(
      factory.createTxUpdateDoc(pricingClass, space, id, {
        referencePrice: amount,
        referenceCurrency: code,
        referenceYear: year,
        referenceMonth: month,
        referenceRevision: (item.referenceRevision ?? 0) + 1,
        referencePriceHistory: [...(item.referencePriceHistory ?? []), { actor, time: now, previous, next }]
      })
    )
  }
  const changed = txes.length
  if (imported !== undefined) {
    const id = (priceImportAuditPrefix + actor + ':' + imported.id) as Ref<PriceImportAudit>
    const existing = await findOne(priceImportAuditClass, { _id: id, space })
    const label = (count: number): string => 'Price import · ' + count + ' · ' + imported.filenames.join(', ')
    if (existing === undefined) {
      absent.push({ _class: priceImportAuditClass, query: { _id: id } })
      txes.push(
        factory.createTxCreateDoc(
          priceImportAuditClass,
          space,
          {
            kind: 'update',
            actor,
            label: label(changed),
            count: changed,
            firstOn: now,
            lastOn: now
          },
          id
        )
      )
    } else {
      if (existing.label !== label(existing.count)) return { error: 'invalid' }
      if (changed === 0) return { changed }
      match.push({ _class: priceImportAuditClass, query: { _id: id, count: existing.count } })
      const count = existing.count + changed
      txes.push(
        factory.createTxUpdateDoc(priceImportAuditClass, space, id, { label: label(count), count, lastOn: now })
      )
    }
  }
  if (txes.length === 0 && imported === undefined) return { changed }
  return (await apply(
    factory.createTxApplyIf(space, materialStockScope, match, absent, txes, 'materials-reference-prices')
  ))
    ? { changed }
    : { error: 'conflict' }
}

export async function saveQuotation (
  args: DomainParams,
  access: MaterialsWrite
): Promise<{ id?: Ref<Quote>, quote?: Quote, error?: string }> {
  const { actor, factory, findOne, apply } = access
  const { customer, contact, quoteDate, validDays, notes, status } = args
  const code = typeof args.currency === 'string' ? args.currency.trim().toUpperCase() : args.currency
  if (
    !text(customer, 500) ||
    customer.trim() === '' ||
    !text(contact, 500) ||
    !validDate(quoteDate) ||
    !Number.isSafeInteger(validDays) ||
    validDays < 1 ||
    validDays > 3650 ||
    !text(notes, 5000) ||
    !currency(code) ||
    (status !== 'draft' && status !== 'sent') ||
    !Array.isArray(args.lines) ||
    args.lines.length === 0 ||
    args.lines.length > 200 ||
    (args.id !== undefined && !idText(args.id))
  ) {
    return { error: 'invalid' }
  }
  const year = Number(quoteDate.slice(0, 4))
  if (!validYear(year)) return { error: 'invalid' }
  const inputDiscount = args.discount
  let discount: Quote['discount'] = null
  if (inputDiscount != null) {
    const { kind, value } = inputDiscount
    if ((kind !== 'amount' && kind !== 'percent') || !money(value, kind === 'percent' ? 100 : 1e12)) {
      return { error: 'invalid' }
    }
    discount = { kind, value }
  }
  const space = core.space.Workspace
  const existing = args.id === undefined ? undefined : await findOne(quotationClass, { _id: args.id, space })
  if (args.id !== undefined && (existing === undefined || existing.revision !== args.revision)) {
    return { error: 'conflict' }
  }
  if (existing?.category !== undefined && existing.year !== year) return { error: 'quoteYear' }
  const category = existing === undefined ? args.category : existing.category
  if (existing === undefined && !categories.includes(category)) return { error: 'invalid' }
  if (args.terms !== undefined && !validTerms(args.terms)) return { error: 'invalid' }
  if (
    !text(args.customerAddress ?? '', 1500) ||
    !text(args.customerPhone ?? '', 150) ||
    !text(args.customerFax ?? '', 150)
  ) {
    return { error: 'invalid' }
  }
  const terms: string[] =
    args.terms === undefined ? (existing?.terms ?? []) : args.terms.map((term: string) => term.trim()).filter(Boolean)
  const headerKeys = ['yourRef', 'cc', 'from', 'validity', 'deliveryTerm', 'paymentTerm'] as const
  if (headerKeys.some((key) => !text(args[key] ?? '', 500))) return { error: 'invalid' }
  const header = Object.fromEntries(headerKeys.map((key) => [key, (args[key] ?? existing?.[key] ?? '').trim()]))
  const photoAllowed = async (
    material: Ref<Pricing> | undefined,
    photo: unknown,
    stored?: string | null
  ): Promise<boolean> =>
    photo == null ||
    (idText(photo) &&
      material !== undefined &&
      (photo === stored || (await findOne(quotePhotoClass, { attachedTo: material, file: photo })) !== undefined))
  const previous = new Map(existing?.lines.map((line) => [line.id, line]))
  const lines: QuoteLine[] = []
  const lineIds = new Set<string>()
  const linked = new Map<string, Pricing>()
  for (const input of args.lines) {
    if (
      input == null ||
      !idText(input.id) ||
      lineIds.has(input.id) ||
      !text(input.name, 500) ||
      input.name.trim() === '' ||
      !text(input.code, 200) ||
      !validQty(input.quantity) ||
      input.quantity > 100000 ||
      !money(input.unitPrice, 1e6) ||
      (input.material !== undefined && !idText(input.material))
    ) {
      return { error: 'invalid' }
    }
    lineIds.add(input.id)
    const old = previous.get(input.id)
    const kind = input.kind ?? old?.kind ?? (input.material === undefined ? 'free' : 'material')
    if (
      !['material', 'free', 'kit'].includes(kind) ||
      (kind !== 'material' && input.material !== undefined) ||
      !text(input.uom ?? 'UNIT', 24) ||
      (input.uom ?? 'UNIT').trim() === ''
    ) {
      return { error: 'invalid' }
    }
    const line: QuoteLine = {
      id: input.id,
      code: input.code.trim(),
      name: input.name.trim(),
      kind,
      uom: (input.uom ?? 'UNIT').trim(),
      quantity: input.quantity,
      unitPrice: input.unitPrice,
      optional: input.optional === true
    }
    if (kind === 'kit') {
      const parts = input.parts ?? []
      if (!Array.isArray(parts) || parts.length === 0 || parts.length > 8) return { error: 'invalid' }
      const partsById = new Map(old?.parts?.map((part) => [part.id, part]))
      const ids = new Set<string>()
      line.parts = []
      for (const part of parts) {
        if (
          part == null ||
          !idText(part.id) ||
          ids.has(part.id) ||
          !text(part.code, 200) ||
          part.code.trim() === '' ||
          (part.material !== undefined && !idText(part.material))
        ) {
          return { error: 'invalid' }
        }
        ids.add(part.id)
        const partBefore = partsById.get(part.id)
        const preservedPhoto =
          partBefore !== undefined && partBefore.material === part.material ? partBefore.photo : undefined
        if (
          part.material !== undefined &&
          partBefore?.material !== part.material &&
          (await findOne(pricingClass, { _id: part.material, space })) === undefined
        ) {
          return { error: 'materialMissing' }
        }
        if (!(await photoAllowed(part.material, part.photo, preservedPhoto))) return { error: 'invalid' }
        line.parts.push({ id: part.id, material: part.material, code: part.code.trim(), photo: part.photo })
      }
    }
    if (input.material !== undefined) {
      line.material = input.material
      if (
        !(await photoAllowed(input.material, input.photo, old?.material === input.material ? old?.photo : undefined))
      ) {
        return { error: 'invalid' }
      }
      line.photo = input.photo
      if (old?.material === input.material && old !== undefined) {
        line.referencePrice = old.referencePrice
        line.referenceCurrency = old.referenceCurrency
      } else {
        const material = linked.get(input.material) ?? (await findOne(pricingClass, { _id: input.material, space }))
        if (material === undefined) return { error: 'materialMissing' }
        linked.set(input.material, material)
        line.referencePrice = material.referencePrice
        line.referenceCurrency =
          material.referencePrice === undefined ? undefined : (material.referenceCurrency ?? 'MYR')
      }
    }
    lines.push(line)
  }

  const values = {
    customer: customer.trim(),
    contact: contact.trim(),
    quoteDate,
    validDays,
    notes: notes.trim(),
    customerAddress: (args.customerAddress ?? '').trim(),
    customerPhone: (args.customerPhone ?? '').trim(),
    customerFax: (args.customerFax ?? '').trim(),
    terms,
    ...header,
    currency: code,
    lines,
    discount,
    status
  } as unknown as Pick<
  Quote,
  | 'customer'
  | 'contact'
  | 'quoteDate'
  | 'validDays'
  | 'notes'
  | 'currency'
  | 'lines'
  | 'discount'
  | 'status'
  | 'customerAddress'
  | 'customerPhone'
  | 'customerFax'
  | 'terms'
  >
  if (existing !== undefined) {
    const tx = factory.createTxUpdateDoc(quotationClass, space, existing._id, {
      ...values,
      revision: existing.revision + 1
    })
    const batch = factory.createTxApplyIf(
      space,
      quoteScope,
      [{ _class: quotationClass, query: { _id: existing._id, revision: existing.revision } }],
      [],
      [tx],
      'materials-quotation'
    )
    return (await apply(batch))
      ? { id: existing._id, quote: { ...existing, ...values, revision: existing.revision + 1 } }
      : { error: 'conflict' }
  }

  // The shared scope and uniqueness check let concurrent saves retry without consuming a number.
  const id = generateId<Quote>()
  const { initials, name } = await quotationSigner(access, actor)
  const annual = new RegExp('^ARQ' + year + '-([0-9]{4})$')
  for (let attempt = 0; attempt < 30; attempt++) {
    const issued = await access.findAll(
      quotationClass,
      { number: { $like: 'ARQ' + year + '-%' }, space },
      { projection: { number: 1 } }
    )
    const sequence = issued.reduce((max, quote) => Math.max(max, Number(annual.exec(quote.number)?.[1] ?? 0)), 0) + 1
    if (sequence > 9999) return { error: 'quoteLimit' }
    const number = quotationNumber(year, sequence)
    const tx = factory.createTxCreateDoc(
      quotationClass,
      space,
      {
        ...values,
        from: args.from === undefined ? name : args.from.trim(),
        signerInitials: initials,
        number,
        year,
        sequence,
        category,
        author: actor,
        revision: 0
      },
      id
    )
    const batch = factory.createTxApplyIf(
      space,
      quoteScope,
      [],
      [{ _class: quotationClass, query: { number, space } }],
      [tx],
      'materials-quotation'
    )
    if (await apply(batch)) return { id, quote: TxProcessor.createDoc2Doc(tx) }
  }
  return { error: 'conflict' }
}
