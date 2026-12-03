// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { type AttachedDoc, type Class, type Doc, type Ref, type Tx, type TxCUD } from '@hcengineering/core'

export const materialClass = 'materials:class:Material' as Ref<Class<Doc & { movements?: number }>>
export const stockMovementClass = 'materials:class:StockMovement' as Ref<Class<AttachedDoc>>
export const materialStockScope = 'materials-stock'

export function removedMaterials (txes: Tx[]): Array<Ref<Doc>> {
  return txes.flatMap((tx) => {
    const removal = tx as TxCUD<Doc>
    return tx._class === core.class.TxRemoveDoc && removal.objectClass === materialClass ? [removal.objectId] : []
  })
}
