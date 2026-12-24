// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { formatName } from '@hcengineering/contact'
import core, { type AccountUuid, type Class, type Doc, type DomainParams, type Ref } from '@hcengineering/core'
import type { MaterialsWrite } from './materialPurchases'

export interface QuoteCompany {
  name: string
  registration: string
  address: string
  phone: string
  fax: string
  email: string
  terms: string[]
  footerText: string
  footerUrl: string
  logo: string
  sstId?: string
  website?: string
  opening?: string
  defaultNote?: string
}
export interface QuoteSigner {
  initials: string
  phone: string
  title: string
  email: string
  signature: string
}
interface Settings extends Doc {
  company?: QuoteCompany
  signer?: QuoteSigner
  revision: number
}
export const quotationSettingsClass = 'materials:class:QuotationSettings' as Ref<Class<Settings>>
const companyId = 'materials:quotation-company' as Ref<Settings>
const signerId = (actor: AccountUuid): Ref<Settings> => ('materials:quotation-signer:' + actor) as Ref<Settings>
const personClass = 'contact:class:Person' as Ref<Class<Doc & { name: string, personUuid: AccountUuid }>>
const space = core.space.Workspace
const companyKeys = [
  'name',
  'registration',
  'address',
  'phone',
  'fax',
  'email',
  'footerText',
  'footerUrl',
  'logo'
] as const
const newCompanyKeys = ['sstId', 'website', 'opening', 'defaultNote'] as const
const signerKeys = ['initials', 'phone', 'title', 'email', 'signature'] as const

export const validTerms = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 30 && value.every((term) => typeof term === 'string' && term.length <= 1500)

export function initialsFor (name: string): string {
  const initials = (name.match(/[\p{L}\p{N}]+/gu) ?? [])
    .slice(0, 8)
    .map((part) => Array.from(part)[0])
    .join('')
    .toUpperCase()
  return initials !== '' ? initials : 'NA'
}

export function companySettings (access: MaterialsWrite): Promise<Settings | undefined> {
  return access.findOne(quotationSettingsClass, { _id: companyId, space })
}

export async function quotationSigner (
  access: MaterialsWrite,
  actor: AccountUuid
): Promise<QuoteSigner & { name: string }> {
  const settings = await access.findOne(quotationSettingsClass, { _id: signerId(actor), space })
  const person = await access.findOne(personClass, { personUuid: actor })
  const name = person === undefined ? '' : formatName(person.name, 'false').trim()
  const signer = settings?.signer
  return {
    name,
    initials: signer?.initials !== undefined && signer.initials !== '' ? signer.initials : initialsFor(name),
    phone: signer?.phone ?? '',
    title: signer?.title ?? '',
    email: signer?.email ?? '',
    signature: signer?.signature ?? ''
  }
}

function clean<K extends string> (raw: any, keys: readonly K[]): Record<K, string> | undefined {
  if (
    raw == null ||
    keys.some(
      (key) =>
        typeof raw[key] !== 'string' ||
        raw[key].length > (['address', 'opening', 'defaultNote'].includes(key) ? 1500 : 500)
    )
  ) {
    return
  }
  return Object.fromEntries(keys.map((key) => [key, raw[key].trim()])) as Record<K, string>
}

const safeId = (value: string): boolean => value === '' || /^[A-Za-z0-9_-]{1,200}$/.test(value)

export async function manageQuotationSettings (
  args: DomainParams,
  access: MaterialsWrite,
  canManageCompany: boolean,
  forbid: () => never
): Promise<{ company?: QuoteCompany, signer?: QuoteSigner, error?: string }> {
  if (args.op === 'read') {
    const [company, signer] = await Promise.all([companySettings(access), quotationSigner(access, access.actor)])
    return { company: company?.company, signer }
  }
  const { factory, findOne, apply, actor } = access
  let id: Ref<Settings>
  let values: Pick<Settings, 'signer' | 'company'>
  if (args.op === 'company') {
    if (!canManageCompany) forbid()
    const fields = clean(args.value, companyKeys)
    if (
      fields === undefined ||
      !validTerms(args.value.terms) ||
      !safeId(fields.logo) ||
      (fields.footerUrl !== '' && !/^https?:\/\/[^\s]+$/i.test(fields.footerUrl))
    ) {
      return { error: 'invalid' }
    }
    const additions = clean(
      Object.fromEntries(newCompanyKeys.map((key) => [key, args.value[key] ?? ''])),
      newCompanyKeys
    )
    if (additions === undefined) return { error: 'invalid' }
    id = companyId
    values = {
      company: { ...fields, ...additions, terms: args.value.terms.map((term: string) => term.trim()).filter(Boolean) }
    }
  } else if (args.op === 'signer') {
    const fields = clean(args.value, signerKeys)
    if (fields === undefined || !safeId(fields.signature) || !/^[\p{L}\p{N}]{0,8}$/u.test(fields.initials)) {
      return { error: 'invalid' }
    }
    id = signerId(actor)
    values = { signer: { ...fields, initials: fields.initials.toUpperCase() } }
  } else return { error: 'invalid' }
  const existing = await findOne(quotationSettingsClass, { _id: id, space })
  const tx =
    existing === undefined
      ? factory.createTxCreateDoc(quotationSettingsClass, space, { ...values, revision: 0 }, id)
      : factory.createTxUpdateDoc(quotationSettingsClass, space, id, { ...values, revision: existing.revision + 1 })
  const query = {
    _class: quotationSettingsClass,
    query: { _id: id, ...(existing === undefined ? {} : { revision: existing.revision }) }
  }
  return (await apply(
    factory.createTxApplyIf(
      space,
      id,
      existing === undefined ? [] : [query],
      existing === undefined ? [query] : [],
      [tx],
      'materials-quotation-settings'
    )
  ))
    ? {}
    : { error: 'conflict' }
}
