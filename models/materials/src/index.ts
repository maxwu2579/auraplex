//
// Copyright © 2026 Auraplex
//
// Licensed under the Eclipse Public License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License. You may
// obtain a copy of the License at https://www.eclipse.org/legal/epl-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//
// See the License for the specific language governing permissions and
// limitations under the License.
//

import { type Domain, IndexKind } from '@hcengineering/core'
import {
  type Builder,
  Collection,
  ArrOf,
  Index,
  Model,
  Prop,
  TypeNumber,
  TypeRef,
  TypeRecord,
  TypeBoolean,
  TypeString,
  TypeTimestamp,
  TypeAccountUuid,
  UX
} from '@hcengineering/model'
import core, { TAttachedDoc, TDoc } from '@hcengineering/model-core'
import attachment from '@hcengineering/model-attachment'
import workbench from '@hcengineering/model-workbench'
import view from '@hcengineering/view'
import materials, {
  materialsId,
  type Material,
  type MovementKind,
  type PurchaseOrder,
  type Quotation,
  type QuotationSettings,
  type StockMovement,
  type Product,
  type BomLine,
  type LowStockSettings
} from '@hcengineering/materials'

export { materialsId } from '@hcengineering/materials'
export default materials
export const DOMAIN_MATERIALS = 'materials' as Domain

@Model(materials.class.LowStockSettings, core.class.Doc, DOMAIN_MATERIALS)
export class TLowStockSettings extends TDoc implements LowStockSettings {
  @Prop(ArrOf(TypeAccountUuid()), materials.string.LowStock) recipients!: LowStockSettings['recipients']
}

@Model(materials.class.Material, core.class.Doc, DOMAIN_MATERIALS)
@UX(materials.string.Materials, materials.icon.Materials, undefined, 'name')
export class TMaterial extends TDoc implements Material {
  @Prop(TypeString(), materials.string.Code) @Index(IndexKind.FullText) code!: string
  @Prop(TypeString(), materials.string.Code) @Index(IndexKind.Indexed) normalizedCode!: string
  @Prop(TypeString(), materials.string.Name) @Index(IndexKind.FullText) name!: string
  @Prop(TypeString(), materials.string.Model) model!: string
  @Prop(TypeString(), materials.string.Brand) brand!: string
  @Prop(TypeString(), materials.string.Category) category!: string
  @Prop(TypeString(), materials.string.Group) group!: string
  @Prop(TypeString(), materials.string.Rack) rack!: string
  @Prop(TypeString(), materials.string.Level) level!: string
  @Prop(TypeNumber(), materials.string.MinimumStock) minimumStock?: number
  @Prop(TypeString(), materials.string.Unit) unit!: string
  @Prop(TypeString(), materials.string.Notes) notes!: string
  @Prop(Collection(attachment.class.Photo), materials.string.Photos) photos?: number
  @Prop(TypeNumber(), materials.string.Stock) stock!: number
  @Prop(TypeTimestamp(), materials.string.LastMovement) lastMovementOn?: number
  @Prop(TypeTimestamp(), materials.string.LastImported) lastImportedOn?: number
  @Prop(Collection(materials.class.StockMovement), materials.string.Movements) movements?: number
  @Prop(TypeNumber(), materials.string.ReferencePrice) referencePrice?: number
  @Prop(TypeString(), materials.string.ReferencePrice) referenceCurrency?: string
  @Prop(TypeNumber(), materials.string.ReferencePrice) referenceYear?: number
  @Prop(TypeNumber(), materials.string.ReferencePrice) referenceMonth?: number
  @Prop(TypeNumber(), materials.string.UpdatedOn) referenceRevision?: number
  @Prop(ArrOf(TypeRecord()), materials.string.History) referencePriceHistory?: Material['referencePriceHistory']
}

@Model(materials.class.StockMovement, core.class.AttachedDoc, DOMAIN_MATERIALS)
@UX(materials.string.Movements, materials.icon.Materials)
export class TStockMovement extends TAttachedDoc implements StockMovement {
  declare attachedTo: StockMovement['attachedTo']
  declare attachedToClass: StockMovement['attachedToClass']
  @Prop(TypeString(), materials.string.Type) kind!: MovementKind
  @Prop(TypeNumber(), materials.string.Quantity) quantity!: number
  @Prop(TypeNumber(), materials.string.Change) delta!: number
  @Prop(TypeNumber(), materials.string.Balance) balance!: number
  @Prop(TypeString(), materials.string.Purpose) purpose?: string
  @Prop(TypeRef(materials.class.PurchaseOrder), materials.string.PurchaseOrders) purchaseOrder?: StockMovement['purchaseOrder']
  @Prop(TypeString(), materials.string.Reason) reason?: string
}
@Model(materials.class.Product, core.class.Doc, DOMAIN_MATERIALS)
@UX(materials.string.Products, materials.icon.Materials, undefined, 'name')
export class TProduct extends TDoc implements Product {
  @Prop(TypeString(), materials.string.Name) name!: string
  @Prop(TypeString(), materials.string.Name) @Index(IndexKind.Indexed) normalizedName!: string
  @Prop(TypeString(), materials.string.BomDescription) description!: string
  @Prop(Collection(materials.class.BomLine), materials.string.BomLines) lines?: number
}

@Model(materials.class.BomLine, core.class.AttachedDoc, DOMAIN_MATERIALS)
@UX(materials.string.BomLines, materials.icon.Materials)
export class TBomLine extends TAttachedDoc implements BomLine {
  declare attachedTo: BomLine['attachedTo']
  declare attachedToClass: BomLine['attachedToClass']
  @Prop(TypeString(), materials.string.Code) code!: string
  @Prop(TypeString(), materials.string.BomDescription) description!: string
  @Prop(TypeString(), materials.string.BomQuantity) quantityRaw!: string
  @Prop(TypeNumber(), materials.string.BomQuantity) quantity?: number
  @Prop(TypeBoolean(), materials.string.BomProblem) quantityProblem!: boolean
  @Prop(TypeBoolean(), materials.string.BomProblem) codeProblem!: boolean
  @Prop(TypeString(), materials.string.BomSection) section!: string
  @Prop(TypeString(), materials.string.BomSource) sourceSheet!: string
  @Prop(TypeNumber(), materials.string.BomSource) sourceRow!: number
}
@Model(materials.class.PurchaseOrder, core.class.Doc, DOMAIN_MATERIALS)
@UX(materials.string.PurchaseOrders, materials.icon.Materials, undefined, 'number')
export class TPurchaseOrder extends TDoc implements PurchaseOrder {
  @Prop(TypeString(), materials.string.Code) number!: string
  @Prop(TypeString(), materials.string.Code) @Index(IndexKind.Indexed) normalizedNumber!: string
  @Prop(TypeString(), materials.string.Name) supplier!: string
  @Prop(TypeString(), materials.string.Time) orderDate!: string
  @Prop(TypeString(), materials.string.Notes) notes!: string
  @Prop(ArrOf(TypeRecord()), materials.string.PageLines) lines!: PurchaseOrder['lines']
  @Prop(TypeString(), materials.string.PageStatus) status!: PurchaseOrder['status']
  @Prop(ArrOf(TypeRecord()), materials.string.History) history!: PurchaseOrder['history']
  @Prop(TypeTimestamp(), materials.string.Time) receivedOn?: number
  @Prop(TypeString(), materials.string.PageStatus) source?: PurchaseOrder['source']
  @Prop(TypeString(), materials.string.PageStatus) originalStatus?: string
  @Prop(TypeString(), materials.string.Code) @Index(IndexKind.Indexed) historyCode?: string
  @Prop(TypeNumber(), materials.string.Code) historySequence?: number
  @Prop(TypeString(), materials.string.Code) @Index(IndexKind.Indexed) historyFingerprint?: string
  @Prop(TypeNumber(), materials.string.UpdatedOn) revision!: number
  @Prop(Collection(attachment.class.Photo), materials.string.Photos) photos?: number
}
@Model(materials.class.Quotation, core.class.Doc, DOMAIN_MATERIALS)
@UX(materials.string.Quotations, materials.icon.Materials, undefined, 'number')
export class TQuotation extends TDoc implements Quotation {
  @Prop(TypeString(), materials.string.Code) @Index(IndexKind.Indexed) number!: string
  @Prop(TypeNumber(), materials.string.Time) @Index(IndexKind.Indexed) year!: number
  @Prop(TypeNumber(), materials.string.Code) sequence!: number
  @Prop(TypeString(), materials.string.Name) customer!: string
  @Prop(TypeString(), materials.string.Notes) customerAddress?: string
  @Prop(TypeString(), materials.string.Notes) customerPhone?: string
  @Prop(TypeString(), materials.string.Notes) customerFax?: string
  @Prop(TypeString(), materials.string.Notes) yourRef?: string
  @Prop(TypeString(), materials.string.Notes) cc?: string
  @Prop(TypeString(), materials.string.By) from?: string
  @Prop(TypeString(), materials.string.Notes) validity?: string
  @Prop(TypeString(), materials.string.Notes) deliveryTerm?: string
  @Prop(TypeString(), materials.string.Notes) paymentTerm?: string
  @Prop(TypeString(), materials.string.By) signerInitials?: string
  @Prop(TypeString(), materials.string.PageStatus) category?: Quotation['category']
  @Prop(ArrOf(TypeString()), materials.string.Notes) terms?: string[]
  @Prop(TypeString(), materials.string.Name) contact!: string
  @Prop(TypeString(), materials.string.Time) quoteDate!: string
  @Prop(TypeNumber(), materials.string.Time) validDays!: number
  @Prop(TypeString(), materials.string.Notes) notes!: string
  @Prop(TypeString(), materials.string.ReferencePrice) currency!: string
  @Prop(ArrOf(TypeRecord()), materials.string.PageLines) lines!: Quotation['lines']
  @Prop(TypeRecord(), materials.string.ReferencePrice) discount?: Quotation['discount']
  @Prop(TypeString(), materials.string.PageStatus) status!: Quotation['status']
  @Prop(TypeAccountUuid(), materials.string.By) author!: Quotation['author']
  @Prop(TypeNumber(), materials.string.UpdatedOn) revision!: number
}
@Model(materials.class.QuotationSettings, core.class.Doc, 'materials_quote_settings' as Domain)
export class TQuotationSettings extends TDoc implements QuotationSettings {
  @Prop(TypeRecord(), materials.string.Quotations) company?: QuotationSettings['company']
  @Prop(TypeRecord(), materials.string.Quotations) signer?: QuotationSettings['signer']
  @Prop(TypeNumber(), materials.string.UpdatedOn) revision!: number
}

export function createModel (builder: Builder): void {
  builder.createModel(TMaterial, TStockMovement, TProduct, TBomLine, TLowStockSettings, TPurchaseOrder, TQuotation, TQuotationSettings)
  builder.mixin(materials.class.Material, core.class.Class, view.mixin.ObjectPanel, {
    component: materials.component.MaterialPanel
  })
  builder.createDoc(
    workbench.class.Application,
    core.space.Model,
    {
      label: materials.string.Materials,
      icon: materials.icon.Materials,
      alias: materialsId,
      hidden: false,
      navigatorModel: {
        specials: [
          {
            id: 'directory',
            label: materials.string.Directory,
            icon: materials.icon.Materials,
            component: materials.component.Directory
          },
          {
            id: 'products',
            label: materials.string.Products,
            icon: materials.icon.Materials,
            component: materials.component.Products
          },
          {
            id: 'shortages',
            label: materials.string.Shortages,
            icon: materials.icon.Materials,
            component: materials.component.Shortages
          },
          {
            id: 'purchase-orders',
            label: materials.string.PurchaseOrders,
            icon: materials.icon.Materials,
            component: materials.component.PurchaseOrders
          },
          {
            id: 'quotations',
            label: materials.string.Quotations,
            icon: materials.icon.Materials,
            component: materials.component.Quotations
          }
        ],
        spaces: []
      }
    },
    materials.app.Materials
  )
}
