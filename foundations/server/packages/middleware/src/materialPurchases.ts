// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, {
  generateId,
  type AccountUuid,
  type AttachedDoc,
  type Class,
  type Data,
  type Doc,
  type DocumentClassQuery,
  type DocumentQuery,
  type FindOptions,
  type DomainParams,
  type Ref,
  type TxApplyIf,
  type TxCUD,
  type TxFactory
} from '@hcengineering/core'
import { materialClass, materialStockScope, recordDelete, stockMovementClass } from './materialRemoval'

type State = 'ordered' | 'shipping' | 'problem' | 'received'
interface Line {
  id: string
  name: string
  quantity: number
  unit?: string
  unitPrice?: number
  material?: Ref<StockMaterial>
  stockedOn?: number
}
interface StockMaterial extends Doc {
  stock: number
  lastMovementOn?: number
}
interface Purchase extends Doc {
  number: string
  normalizedNumber: string
  supplier: string
  orderDate: string
  notes: string
  lines: Line[]
  status: State
  history: Array<{
    status: State
    actor: AccountUuid
    time: number
    issue?: string
    detail?: string
    noPhoto?: boolean
  }>
  revision: number
  receivedOn?: number
  source?: 'historical'
  originalStatus?: string
  historyCode?: string
  historySequence?: number
  historyFingerprint?: string
}
type Photo = AttachedDoc<Purchase> & {
  file: string
  name: string
  type: string
  size: number
  lastModified: number
  description: string
}
type Movement = AttachedDoc<StockMaterial> & {
  kind: 'in'
  quantity: number
  delta: number
  balance: number
  purpose: string
  purchaseOrder: Ref<Purchase>
}
export const purchaseClass = 'materials:class:PurchaseOrder' as Ref<Class<Purchase>>
export const purchasePhotoClass = 'attachment:class:Photo' as Ref<Class<Photo>>
const stockClass = materialClass as Ref<Class<StockMaterial>>
const movementClass = stockMovementClass as Ref<Class<Movement>>
export interface MaterialsWrite {
  actor: AccountUuid
  factory: TxFactory
  findOne: <T extends Doc>(
    cls: Ref<Class<T>>,
    query: DocumentQuery<T>,
    options?: FindOptions<T>
  ) => Promise<T | undefined>
  apply: (batch: TxApplyIf) => Promise<boolean>
  findAll: <T extends Doc>(cls: Ref<Class<T>>, query: DocumentQuery<T>, options?: FindOptions<T>) => Promise<T[]>
}
interface PurchaseAccess extends MaterialsWrite {
  auditClass: Ref<Class<Doc>>
  canDelete: boolean
  forbid: () => never
}

const issueCodes = ['wrong', 'short', 'damaged', 'other']
const transitions: Record<State, State[]> = {
  ordered: ['shipping', 'problem'],
  shipping: ['received', 'problem'],
  problem: ['shipping', 'received'],
  received: []
}
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max
export const validDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value)
export const validQty = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && value <= 1e9 && Math.round(value * 1000) / 1000 === value
export function normalizePurchaseNumber (number: string): string {
  return number.normalize('NFKC').replace(/\s+/gu, '').toUpperCase()
}

function readLines (input: unknown): Line[] | undefined {
  // An order may have no lines: buyers often do not know the material name yet; it then stays not stocked.
  if (!Array.isArray(input) || input.length > 200) return
  const lines: Line[] = []
  const ids = new Set<string>()
  for (const line of input) {
    if (
      line == null ||
      !text(line.id, 100) ||
      line.id === '' ||
      ids.has(line.id) ||
      !text(line.name, 500) ||
      line.name.trim() === '' ||
      !validQty(line.quantity) ||
      (line.material !== undefined && (!text(line.material, 200) || line.material === '')) ||
      (line.unitPrice !== undefined &&
        (typeof line.unitPrice !== 'number' ||
          !Number.isFinite(line.unitPrice) ||
          line.unitPrice < 0 ||
          line.unitPrice > 1e9))
    ) {
      return
    }
    ids.add(line.id)
    lines.push({
      id: line.id,
      name: line.name.trim(),
      quantity: line.quantity,
      ...(line.unitPrice === undefined ? {} : { unitPrice: line.unitPrice }),
      ...(line.material === undefined ? {} : { material: line.material as Ref<StockMaterial> })
    })
  }
  return lines
}

export async function materialsPurchase (
  args: DomainParams,
  access: PurchaseAccess
): Promise<{ id?: Ref<Purchase>, error?: string }> {
  const { actor, factory, findOne, apply, forbid } = access
  const space = core.space.Workspace
  const now = Date.now()
  const id = args.id as Ref<Purchase> | undefined
  if (id !== undefined && (!text(id, 200) || id === '')) return { error: 'invalid' }
  const existing = id === undefined ? undefined : await findOne(purchaseClass, { _id: id, space })
  if (id !== undefined && existing === undefined) return { error: 'missing' }
  const match: DocumentClassQuery<Doc>[] =
    existing === undefined ? [] : [{ _class: purchaseClass, query: { _id: existing._id, revision: existing.revision } }]
  const notMatch: DocumentClassQuery<Doc>[] = []
  const txes: TxCUD<Doc>[] = []
  let outputId = existing?._id
  let failure = 'conflict'

  const update = (order: Purchase, values: Partial<Purchase>): void => {
    txes.push(factory.createTxUpdateDoc(purchaseClass, space, order._id, { ...values, revision: order.revision + 1 }))
  }

  if (args.op === 'save') {
    const lines = readLines(args.lines)
    if (
      !text(args.number, 150) ||
      !text(args.supplier, 500) ||
      !validDate(args.orderDate) ||
      !text(args.notes, 5000) ||
      lines === undefined
    ) {
      return { error: 'invalid' }
    }
    const number = args.number.trim()
    const normalizedNumber = normalizePurchaseNumber(number)
    if (
      normalizedNumber === '' ||
      (normalizedNumber.startsWith('HIST-') && normalizedNumber !== existing?.normalizedNumber)
    ) {
      return { error: 'invalid' }
    }
    if (existing?.status === 'received') return { error: 'conflict' }
    if (existing !== undefined && args.revision !== existing.revision) return { error: 'conflict' }
    if (normalizedNumber !== existing?.normalizedNumber) {
      notMatch.push({ _class: purchaseClass, query: { normalizedNumber } })
      failure = 'duplicateOrConflict'
    }
    for (const material of new Set(lines.flatMap((line) => (line.material === undefined ? [] : [line.material])))) {
      match.push({ _class: stockClass, query: { _id: material, space } })
    }
    const fields = {
      number,
      normalizedNumber,
      supplier: args.supplier.trim(),
      orderDate: args.orderDate,
      notes: args.notes.trim(),
      lines
    }
    if (existing === undefined) {
      outputId = generateId()
      txes.push(
        factory.createTxCreateDoc(
          purchaseClass,
          space,
          {
            ...fields,
            status: 'ordered',
            revision: 0,
            history: [{ status: 'ordered', actor, time: now }]
          },
          outputId
        )
      )
    } else update(existing, fields)
  } else {
    if (existing === undefined) return { error: 'missing' }
    if (args.op === 'delete') {
      if (!access.canDelete) forbid()
      if (args.revision !== existing.revision) return { error: 'conflict' }
      const label = [
        existing.number,
        (existing.supplier ?? '') !== '' ? existing.supplier : '—',
        existing.lines.length,
        existing.status
      ].join(' · ')
      txes.push(
        recordDelete(existing, actor, now, factory, label, access.auditClass),
        factory.createTxRemoveDoc(purchaseClass, space, existing._id)
      )
    } else if (args.op === 'photo') {
      const photo = args.photo
      const category = args.category
      if (
        !['purchase', 'receipt', 'problem'].includes(category) ||
        photo == null ||
        !text(photo.file, 200) ||
        photo.file === '' ||
        !text(photo.name, 500) ||
        photo.name === '' ||
        !text(photo.type, 100) ||
        photo.type.startsWith('image/') !== true ||
        !Number.isSafeInteger(photo.size) ||
        photo.size < 1 ||
        !Number.isSafeInteger(photo.lastModified)
      ) {
        return { error: 'invalid' }
      }
      txes.push(
        factory.createTxCollectionCUD(
          purchaseClass,
          existing._id,
          space,
          'photos',
          factory.createTxCreateDoc(purchasePhotoClass, space, {
            file: photo.file,
            name: photo.name,
            size: photo.size,
            type: photo.type,
            lastModified: photo.lastModified,
            description: category
          } as unknown as Data<Photo>)
        )
      )
    } else if (args.op === 'status' || args.op === 'stockLine') {
      if (args.revision !== existing.revision) return { error: 'conflict' }
      if (args.op === 'status' && !transitions[existing.status].includes(args.status)) return { error: 'transition' }
      if (
        args.op === 'status' &&
        args.status === 'problem' &&
        (!issueCodes.includes(args.issue) || !text(args.detail, 5000) || args.detail.trim() === '')
      ) {
        return { error: 'issue' }
      }
      const receive = args.op === 'status' && args.status === 'received'
      let lines = existing.lines
      let noPhoto = false
      if (receive) {
        const proof = {
          attachedTo: existing._id,
          attachedToClass: purchaseClass,
          collection: 'photos',
          description: 'receipt'
        }
        if ((await findOne(purchasePhotoClass, proof)) !== undefined) {
          match.push({ _class: purchasePhotoClass, query: proof })
        } else if (access.canDelete) {
          // Administrators may confirm a delivery without a receipt photo; the history marks it.
          noPhoto = true
        } else return { error: 'proof' }
      }
      if (args.op === 'stockLine') {
        if (existing.source === 'historical') return { error: 'transition' }
        const line = lines.find((line) => line.id === args.line && line.stockedOn === undefined)
        if (existing.status !== 'received' || !text(args.material, 200) || args.material === '' || line === undefined) {
          return { error: 'conflict' }
        }
        if (line.material !== undefined && line.material !== args.material) {
          const previousLink = { _id: line.material, space }
          if ((await findOne(stockClass, previousLink)) === undefined) return { error: 'materialMissing' }
          match.push({ _class: stockClass, query: previousLink })
        }
        lines = lines.map((line) =>
          line.id === args.line ? { ...line, material: args.material as Ref<StockMaterial> } : line
        )
      }
      if (receive || args.op === 'stockLine') {
        const receiving = lines.filter(
          (line) => line.material !== undefined && line.stockedOn === undefined && (receive || line.id === args.line)
        )
        const stocks = new Map<Ref<StockMaterial>, number>()
        for (const line of receiving) {
          const material = line.material as Ref<StockMaterial>
          let current = stocks.get(material)
          if (current === undefined) {
            const doc = await findOne(stockClass, { _id: material, space })
            if (doc === undefined || !Number.isFinite(doc.stock)) return { error: 'materialMissing' }
            match.push({ _class: stockClass, query: { _id: material, stock: doc.stock, space } })
            current = doc.stock
          }
          // Use the stock ledger's thousandth-unit precision, including repeated lines for one material.
          const balance = (Math.round(current * 1000) + Math.round(line.quantity * 1000)) / 1000
          stocks.set(material, balance)
          txes.push(
            factory.createTxCollectionCUD(
              stockClass,
              material,
              space,
              'movements',
              factory.createTxCreateDoc(movementClass, space, {
                kind: 'in',
                quantity: line.quantity,
                delta: line.quantity,
                balance,
                purpose: existing.number,
                purchaseOrder: existing._id
              } as unknown as Data<Movement>)
            )
          )
        }
        for (const [material, stock] of stocks) {
          txes.push(factory.createTxUpdateDoc(stockClass, space, material, { stock, lastMovementOn: now }))
        }
        const stocked = new Set(receiving.map((line) => line.id))
        lines = lines.map((line) => (stocked.has(line.id) ? { ...line, stockedOn: now } : line))
      }
      if (args.op === 'stockLine') update(existing, { lines })
      else {
        const status: State = args.status
        const history = [
          ...existing.history,
          {
            status,
            actor,
            time: now,
            ...(status === 'problem' ? { issue: args.issue, detail: args.detail.trim() } : {}),
            ...(noPhoto ? { noPhoto: true } : {})
          }
        ]
        update(existing, { status, lines, history, ...(receive ? { receivedOn: now } : {}) })
      }
    } else forbid()
  }

  const batch = factory.createTxApplyIf(space, materialStockScope, match, notMatch, txes, 'materials-purchase')
  return (await apply(batch)) ? { id: outputId } : { error: failure }
}
