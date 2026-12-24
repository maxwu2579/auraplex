// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import type { OperationDomain, Ref } from '@hcengineering/core'
import { getClient } from '@hcengineering/presentation'
import type {
  PurchaseIssue,
  PurchaseOrder,
  PurchasePhotoKind,
  PurchaseStatus,
  ReceiptStatus
} from '@hcengineering/materials'

export const purchaseLabel: Record<PurchaseStatus, string> = {
  ordered: '已下单',
  shipping: '发货中',
  received: '已收到',
  problem: '问题件'
}
export const receiptLabel: Record<ReceiptStatus, string> = {
  pending: '未入库',
  partial: '部分入库',
  stocked: '已入库',
  historical: '历史记录（不入库）'
}
export const issueLabel: Record<PurchaseIssue, string> = {
  wrong: '发错货',
  short: '少货',
  damaged: '损坏',
  other: '其他'
}
export const photoLabel: Record<PurchasePhotoKind, string> = {
  purchase: '购买截图',
  receipt: '签收照片',
  problem: '问题照片'
}

export const materialsErrors: Record<string, string> = {
  invalid: '请检查必填项和数字',
  quoteLimit: '当年四位报价单号已用完',
  quoteYear: '已有报价单的日期只能改在同一年',
  duplicateOrConflict: '单号已存在，或数据已变化，请检查后重试',
  missing: '这条记录已不存在',
  conflict: '数据已变化，请刷新后重试',
  proof: '请先上传至少一张签收照片',
  issue: '请选择问题原因并填写说明',
  transition: '当前状态不能这样变更',
  materialMissing: '关联的物料已不存在，请重新选择'
}

export async function purchaseAction (
  op: string,
  fields: Record<string, unknown>
): Promise<{ id?: Ref<PurchaseOrder>, error?: string }> {
  const { value } = await getClient().domainRequest<{ id?: Ref<PurchaseOrder>, error?: string }>(
    'materials-purchase' as OperationDomain,
    { op, ...fields }
  )
  return value
}
