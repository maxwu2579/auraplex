//
// Copyright © 2024 Hardcore Engineering Inc.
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

import core, {
  type Doc,
  type MeasureContext,
  type Ref,
  type TxCUD,
  type Tx,
  type TxApplyIf,
  type TxApplyResult,
  type TxResult
} from '@hcengineering/core'
import type { Middleware, PipelineContext, TxMiddlewareResult } from '@hcengineering/server-core'
import { BaseMiddleware } from '@hcengineering/server-core'
import platform, { PlatformError, Severity, Status } from '@hcengineering/platform'
import { materialClass, materialStockScope, removedMaterials, stockMovementClass } from './materialRemoval'

/**
 * Will support apply tx
 * @public
 */
export class ApplyTxMiddleware extends BaseMiddleware implements Middleware {
  private readonly scopes = new Map<string, Promise<void>>()

  static async create (ctx: MeasureContext, context: PipelineContext, next?: Middleware): Promise<Middleware> {
    return new ApplyTxMiddleware(context, next)
  }

  async tx (ctx: MeasureContext, txes: Tx[]): Promise<TxMiddlewareResult> {
    const result: TxResult[] = []

    let part: Tx[] = []
    for (const tx of txes) {
      if (this.context.hierarchy.isDerived(tx._class, core.class.TxApplyIf)) {
        if (part.length > 0) {
          result.push(await this.applyPart(ctx, part))
          part = []
        }
        const applyIf = tx as TxApplyIf
        const release = applyIf.scope == null ? undefined : await this.acquireScope(applyIf.scope)
        const removed = removedMaterials(applyIf.txes)
        const releaseStock = removed.length > 0 && applyIf.scope !== materialStockScope
          ? await this.acquireScope(materialStockScope)
          : undefined
        try {
          await this.checkMaterialStock(ctx, applyIf.txes, removed)
          const check = applyIf.scope == null ? { passed: true } : await this.verifyApplyIf(ctx, applyIf)
          if (check.passed) {
            const applyResult: TxApplyResult = {
              success: true,
              serverTime: 0
            }
            result.push(applyResult)

            const st = Date.now()
            const r = await this.provideTx(ctx, applyIf.txes)
            if (Object.keys(r).length > 0) {
              result.push(r)
            }
            applyResult.serverTime = Date.now() - st
          } else {
            ctx.warn('TxApplyIf failed', {
              scope: applyIf.scope,
              reason: check.reason,
              measureName: applyIf.measureName,
              matchCount: applyIf.match?.length ?? 0,
              notMatchCount: applyIf.notMatch?.length ?? 0,
              txCount: applyIf.txes.length
            })
            result.push({
              success: false
            })
          }
        } finally {
          releaseStock?.()
          release?.()
        }
      } else {
        part.push(tx)
      }
    }
    if (part.length > 0) {
      result.push(await this.applyPart(ctx, part))
    }
    if (Array.isArray(result) && result.length === 1) {
      return result[0]
    }
    return result
  }

  private async applyPart (ctx: MeasureContext, txes: Tx[]): Promise<TxMiddlewareResult> {
    const removed = removedMaterials(txes)
    if (removed.length === 0) return await this.provideTx(ctx, txes)
    const release = await this.acquireScope(materialStockScope)
    try {
      await this.checkMaterialStock(ctx, txes, removed)
      return await this.provideTx(ctx, txes)
    } finally {
      release()
    }
  }

  private async checkMaterialStock (ctx: MeasureContext, txes: Tx[], removed: Array<Ref<Doc>>): Promise<void> {
    if (removed.length === 0) return
    const createsMovement = txes.some((tx) => {
      const cud = tx as TxCUD<Doc>
      return cud._class === core.class.TxCreateDoc && cud.objectClass === stockMovementClass &&
        cud.attachedTo !== undefined && removed.includes(cud.attachedTo)
    })
    const query = { _id: { $in: removed }, movements: { $gt: 0 } }
    if (createsMovement ||
      (await this.provideFindAll(ctx, materialClass, query, { limit: 1 })).length > 0 ||
      (await this.provideFindAll(ctx, stockMovementClass, { attachedTo: { $in: removed } }, { limit: 1 })).length > 0) {
      throw new PlatformError(new Status(Severity.ERROR, platform.status.Forbidden, {}))
    }
  }

  private async acquireScope (scope: string): Promise<() => void> {
    const previous = this.scopes.get(scope)
    let finish!: () => void
    const current = new Promise<void>((resolve) => { finish = resolve })
    // Enqueue before waiting so callers arriving together cannot acquire the same scope.
    this.scopes.set(scope, current)
    await previous
    return () => {
      if (this.scopes.get(scope) === current) this.scopes.delete(scope)
      finish()
    }
  }

  private async verifyApplyIf (ctx: MeasureContext, applyIf: TxApplyIf): Promise<{ passed: boolean, reason?: string }> {
    let passed = true
    let reason: string | undefined
    if (applyIf.match != null) {
      for (const { _class, query } of applyIf.match) {
        const res = await this.provideFindAll(ctx, _class, query, { limit: 1 })
        if (res.length === 0) {
          passed = false
          reason = `match query failed: class=${_class}, query=${JSON.stringify(query)}`
          break
        }
      }
    }
    if (passed && applyIf.notMatch != null) {
      for (const { _class, query } of applyIf.notMatch) {
        const res = await this.provideFindAll(ctx, _class, query, { limit: 1 })
        if (res.length > 0) {
          passed = false
          reason = `notMatch query failed: class=${_class}, query=${JSON.stringify(query)} (found ${res.length} matching document(s))`
          break
        }
      }
    }
    return { passed, reason }
  }
}
