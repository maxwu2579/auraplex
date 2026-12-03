// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { normalizeCode, type BomLine } from '@hcengineering/materials'

export function bomProductCounts (lines: Array<Pick<BomLine, 'attachedTo' | 'code' | 'codeProblem'>>): Map<string, number> {
  const products = new Map<string, Set<BomLine['attachedTo']>>()
  for (const line of lines) {
    const code = normalizeCode(line.code)
    if (code === '' || line.codeProblem) continue
    const references = products.get(code) ?? new Set<BomLine['attachedTo']>()
    references.add(line.attachedTo)
    products.set(code, references)
  }
  return new Map(Array.from(products, ([code, references]) => [code, references.size]))
}

export interface DeletionResult<T> {
  deleted: number
  skipped: T[]
  failed?: T
}

export async function deleteMaterials<T> (
  items: T[],
  hasMovements: (item: T) => boolean,
  remove: (item: T) => Promise<void>
): Promise<DeletionResult<T>> {
  const result: DeletionResult<T> = { deleted: 0, skipped: items.filter(hasMovements) }
  for (const item of items) {
    if (hasMovements(item)) continue
    try {
      await remove(item)
      result.deleted++
    } catch {
      result.failed = item
      break
    }
  }
  return result
}
