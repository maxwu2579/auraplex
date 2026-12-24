// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, {
  type AccountUuid,
  type AttachedDoc,
  type Class,
  type Data,
  type Doc,
  type Ref,
  type Tx,
  type TxCUD,
  type TxFactory
} from '@hcengineering/core'

type Material = Doc & { code: string, name: string, stock: number, normalizedCode?: string }
export const materialClass = 'materials:class:Material' as Ref<Class<Material>>
export const stockMovementClass = 'materials:class:StockMovement' as Ref<Class<AttachedDoc & { kind?: string }>>
export const photoClass = 'attachment:class:Photo' as Ref<Class<AttachedDoc>>
export const auditEventClass = 'departments:class:AuditEvent' as Ref<Class<Doc>>
export const materialStockScope = 'materials-stock'

type CheckPermission = (includeSupervisors: boolean) => Promise<boolean>
// Keep the permission check on the server-side transaction object. The client never supplies it.
export const materialRemovalPermissions = new WeakMap<Tx, CheckPermission>()

export function materialRemovals (txes: Tx[]): Array<TxCUD<Material>> {
  return txes.filter(
    (tx): tx is TxCUD<Material> =>
      tx._class === core.class.TxRemoveDoc && (tx as TxCUD<Doc>).objectClass === materialClass
  )
}

export function materialAttachmentParents (txes: Tx[]): Array<Ref<Material>> {
  const createdMaterials = new Set(
    txes.flatMap((tx) => {
      const doc = tx as TxCUD<Doc>
      return tx._class === core.class.TxCreateDoc && doc.objectClass === materialClass ? [doc.objectId] : []
    })
  )
  const parents = new Set<Ref<Material>>()
  for (const tx of txes) {
    if (tx._class !== core.class.TxCreateDoc) continue
    const { objectClass, attachedToClass, attachedTo } = tx as TxCUD<Doc>
    const isMaterialChild =
      objectClass === stockMovementClass || (objectClass === photoClass && attachedToClass === materialClass)
    if (isMaterialChild && attachedTo !== undefined && !createdMaterials.has(attachedTo)) {
      parents.add(attachedTo as Ref<Material>)
    }
  }
  return [...parents]
}

export function recordDelete (
  doc: Doc,
  actor: AccountUuid,
  time: number,
  factory: TxFactory,
  label: string,
  cls = auditEventClass
): TxCUD<Doc> {
  return factory.createTxCreateDoc(cls, doc.space, {
    kind: 'delete',
    actor,
    count: 1,
    firstOn: time,
    lastOn: time,
    objectId: doc._id,
    objectClass: doc._class,
    objectSpace: doc.space,
    label
  } as unknown as Data<Doc>)
}
