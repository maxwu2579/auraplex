// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { AccountUuid, Blob as PlatformBlob, Doc, Ref } from '@hcengineering/core'
import type { Order } from './index'

export const workOrderKinds = ['repair', 'service', 'install', 'other'] as const
export type WorkOrderKind = (typeof workOrderKinds)[number]

/** A part that was used. It only points at the material; the stock never changes. */
export interface WorkOrderPart {
  material?: string
  code: string
  name: string
  quantity: number
  unit: string
  /** Small JPEG of the material as a data URL, so prints and emails need no stored files. */
  photo?: string
}

export interface WorkOrderSignature {
  /** PNG as a data URL. */
  image: string
  name: string
  at: number
  /** Whose device the customer signed on. */
  by: AccountUuid
}

/** Work at a customer: a repair, a service visit or an installation. Written only through checked requests. */
export interface WorkOrder extends Doc {
  number: string
  title: string
  kind: WorkOrderKind
  customer: string
  contact: string
  phone: string
  address: string
  /** The order it belongs to, if any. */
  order: Ref<Order> | null
  orderNumber: string
  /** Day of the visit. */
  date: number
  assignee: AccountUuid
  actor: AccountUuid
  work: string
  parts: WorkOrderPart[]
  showPhotos: boolean
  /** While it is there nothing can be changed. */
  signature: WorkOrderSignature | null
  /** Signatures that no longer count because the work order was opened again. */
  voided: Array<{ name: string, at: number, openedBy: AccountUuid, openedAt: number }>
}

export interface WorkOrderMedia extends Doc {
  workOrder: Ref<WorkOrder>
  actor: AccountUuid
  kind: 'photo' | 'video'
  name: string
  thumb: string
  file: Ref<PlatformBlob>
}

/** One email that was sent; written by the mail service only. */
export interface WorkOrderMail extends Doc {
  workOrder: Ref<WorkOrder>
  actor: AccountUuid
  at: number
  to: Array<{ name: string, email: string, state: 'sending' | 'sent' | 'failed' | 'uncertain' }>
  pdf: boolean
}

/** Lets visitors see one order without signing in. Read and changed only through checked requests. */
export interface OrderShare extends Doc {
  order: Ref<Order>
  key: string
  actor: AccountUuid
}

export interface WorkOrderText {
  zh: boolean
  assignee: string
  company?: string
  message?: string
}

const escape = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char
  )
const picture = (value: string | undefined, style: string, alt: string): string =>
  value !== undefined && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value)
    ? `<img src="${value}" alt="${escape(alt)}" style="${style}">`
    : ''

export function workOrderKindName (kind: WorkOrderKind, zh: boolean): string {
  const names = {
    repair: ['维修', 'Repair'],
    service: ['售后', 'After-sales service'],
    install: ['安装', 'Installation'],
    other: ['其他', 'Other']
  }
  return names[kind][zh ? 0 : 1]
}

/** The sheet for printing, PDF and email. Styles are inline because mail programs drop most others. */
export function workOrderHtml (
  item: Pick<
  WorkOrder,
  | 'number'
  | 'title'
  | 'kind'
  | 'customer'
  | 'contact'
  | 'phone'
  | 'address'
  | 'orderNumber'
  | 'date'
  | 'work'
  | 'parts'
  | 'showPhotos'
  | 'signature'
  >,
  media: Array<Pick<WorkOrderMedia, 'kind' | 'thumb' | 'name'>>,
  text: WorkOrderText
): string {
  const L = (zh: string, en: string): string => (text.zh ? zh : en)
  const when = (at: number, time = false): string =>
    new Date(at).toLocaleString(text.zh ? 'zh-CN' : 'en-GB', {
      timeZone: 'Asia/Singapore',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      ...(time ? { hour: '2-digit', minute: '2-digit', hour12: false } : {})
    })
  const cell = 'padding:6px 8px;border:1px solid #cfd4dc;text-align:left;vertical-align:top;'
  const head = (value: string): string => `<h2 style="font-size:15px;margin:20px 0 6px;">${value}</h2>`
  const row = (label: string, value: string): string =>
    value === ''
      ? ''
      : `<tr><td style="padding:3px 14px 3px 0;color:#56607a;white-space:nowrap;vertical-align:top;">${label}</td><td style="padding:3px 0;">${escape(value)}</td></tr>`
  const pictured = item.showPhotos && item.parts.some((it) => it.photo !== undefined)
  const parts = item.parts
    .map(
      (it, index) =>
        `<tr style="page-break-inside:avoid;"><td style="${cell}">${index + 1}</td>${pictured ? `<td style="${cell}">${picture(it.photo, 'width:64px;height:64px;object-fit:contain;', it.name)}</td>` : ''}<td style="${cell}">${escape(it.code)}</td><td style="${cell}">${escape(it.name)}</td><td style="${cell}white-space:nowrap;">${escape(String(it.quantity))} ${escape(it.unit)}</td></tr>`
    )
    .join('')
  const photos = media.filter((it) => it.kind === 'photo')
  const videos = media.length - photos.length
  const signature = item.signature
  return `<!doctype html><html lang="${text.zh ? 'zh' : 'en'}"><head><meta charset="utf-8"><title>${escape(item.number)}</title></head>
<body style="margin:0;background:#fff;color:#000;font:14px/1.5 Arial,'Microsoft YaHei','WenQuanYi Zen Hei',sans-serif;"><div style="max-width:760px;margin:0 auto;padding:16px;overflow-wrap:anywhere;">
${text.message !== undefined && text.message !== '' ? `<p style="white-space:pre-wrap;margin:0 0 20px;">${escape(text.message)}</p>` : ''}
<div style="font-weight:700;letter-spacing:1px;">${escape(text.company ?? 'AURAPLEX')}</div>
<h1 style="font-size:21px;margin:4px 0 12px;">${L('工作单', 'Work order')} ${escape(item.number)}</h1>
<table style="border-collapse:collapse;">${row(L('工作', 'Job'), item.title)}${row(L('类型', 'Type'), workOrderKindName(item.kind, text.zh))}${row(L('客户', 'Customer'), item.customer)}${row(L('联系人', 'Contact'), [item.contact, item.phone].filter(Boolean).join(' · '))}${row(L('地址', 'Address'), item.address)}${row(L('订单', 'Order'), item.orderNumber)}${row(L('日期', 'Date'), when(item.date))}${row(L('负责人', 'In charge'), text.assignee)}</table>
${head(L('做了什么', 'Work done'))}<div style="white-space:pre-wrap;">${item.work === '' ? '-' : escape(item.work)}</div>
${item.parts.length === 0 ? '' : `${head(L('用到的物料', 'Parts used'))}<table style="border-collapse:collapse;width:100%;"><tr><th style="${cell}">#</th>${pictured ? `<th style="${cell}">${L('图片', 'Picture')}</th>` : ''}<th style="${cell}">${L('编号', 'Code')}</th><th style="${cell}">${L('名称', 'Name')}</th><th style="${cell}">${L('数量', 'Quantity')}</th></tr>${parts}</table>`}
${photos.length === 0 ? '' : `${head(L('照片', 'Photos'))}<div>${photos.map((it) => picture(it.thumb, 'width:220px;max-width:100%;margin:0 8px 8px 0;vertical-align:top;page-break-inside:avoid;', it.name)).join('')}</div>`}
${videos === 0 ? '' : `<p>${L(`另有 ${videos} 个视频，保存在 Auraplex。`, `${videos} video(s) are kept in Auraplex.`)}</p>`}
<div style="page-break-inside:avoid;">${head(L('顾客签名', 'Customer signature'))}${signature === null ? `<p>${L('还没有签名', 'Not signed yet')}</p>` : `${picture(signature.image, 'width:280px;max-width:100%;display:block;border-bottom:1px solid #000;', signature.name)}<p style="margin:6px 0;">${escape(signature.name)} · ${when(signature.at, true)}</p>`}</div>
</div></body></html>`
}
