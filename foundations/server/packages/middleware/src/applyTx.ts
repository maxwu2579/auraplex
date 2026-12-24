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
  type MeasureContext,
  type SessionData,
  TxFactory,
  type Tx,
  type TxApplyIf,
  type TxApplyResult,
  type TxResult
} from '@hcengineering/core'
import type { Middleware, PipelineContext, TxMiddlewareResult } from '@hcengineering/server-core'
import { BaseMiddleware } from '@hcengineering/server-core'
import platform, { PlatformError, Severity, Status } from '@hcengineering/platform'
import {
  auditEventClass,
  materialAttachmentParents,
  materialClass,
  materialRemovalPermissions,
  materialRemovals,
  materialStockScope,
  photoClass,
  recordDelete,
  stockMovementClass
} from './materialRemoval'
import { isSystem } from './utils'

/**
 * Will support apply tx
 * @public
 */
export class ApplyTxMiddleware extends BaseMiddleware implements Middleware {
  private readonly scopes = new Map<string, Promise<void>>()

  static async create (ctx: MeasureContext, context: PipelineContext, next?: Middleware): Promise<Middleware> {
    return new ApplyTxMiddleware(context, next)
  }

  async tx (ctx: MeasureContext<SessionData>, txes: Tx[]): Promise<TxMiddlewareResult> {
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
        const removed = materialRemovals(applyIf.txes)
        const attachmentParents = materialAttachmentParents(applyIf.txes)
        const releaseStock =
          (removed.length > 0 || attachmentParents.length > 0) && applyIf.scope !== materialStockScope
            ? await this.acquireScope(materialStockScope)
            : undefined
        try {
          const check = applyIf.scope == null ? { passed: true } : await this.verifyApplyIf(ctx, applyIf)
          if (check.passed) {
            const applyResult: TxApplyResult = {
              success: true,
              serverTime: 0
            }
            result.push(applyResult)

            const st = Date.now()
            await this.checkAttachmentParents(ctx, attachmentParents)
            const r = await this.provideTx(ctx, await this.expandMaterialRemovals(ctx, applyIf.txes, removed))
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

  private async applyPart (ctx: MeasureContext<SessionData>, txes: Tx[]): Promise<TxMiddlewareResult> {
    const removed = materialRemovals(txes)
    const attachmentParents = materialAttachmentParents(txes)
    if (removed.length === 0 && attachmentParents.length === 0) return await this.provideTx(ctx, txes)
    const release = await this.acquireScope(materialStockScope)
    try {
      await this.checkAttachmentParents(ctx, attachmentParents)
      return await this.provideTx(ctx, await this.expandMaterialRemovals(ctx, txes, removed))
    } finally {
      release()
    }
  }

  private async checkAttachmentParents (
    ctx: MeasureContext<SessionData>,
    parents: ReturnType<typeof materialAttachmentParents>
  ): Promise<void> {
    if (parents.length === 0) return
    const found = await this.provideFindAll(ctx, materialClass, { _id: { $in: parents } }, { projection: { _id: 1 } })
    if (found.length !== parents.length) {
      throw new PlatformError(new Status(Severity.ERROR, platform.status.Forbidden, {}))
    }
  }

  private async expandMaterialRemovals (
    ctx: MeasureContext<SessionData>,
    txes: Tx[],
    removals: ReturnType<typeof materialRemovals>
  ): Promise<Tx[]> {
    if (removals.length === 0) return txes
    const forbidden = (): never => {
      throw new PlatformError(new Status(Severity.ERROR, platform.status.Forbidden, {}))
    }
    const { account } = ctx.contextData
    const targets = new Set(removals.map((tx) => tx.objectId))
    // Do not allow writes alongside a removal to change the ledger being audited or to leave new children behind.
    if (
      txes.length !== removals.length ||
      targets.size !== removals.length ||
      !this.context.hierarchy.hasClass(auditEventClass)
    ) {
      forbidden()
    }

    const result: Tx[] = []
    for (const removal of removals) {
      const [material] = await this.provideFindAll(ctx, materialClass, { _id: removal.objectId }, { limit: 1 })
      if (material === undefined) continue
      if (removal.objectSpace !== material.space) forbidden()
      const movements = await this.provideFindAll(ctx, stockMovementClass, { attachedTo: material._id })
      // Treat legacy records with an unknown kind as real instead of granting the opening-only permission.
      const realCount = movements.filter((movement) => movement.kind !== 'opening').length
      const allowed = materialRemovalPermissions.get(removal)
      if (!isSystem(account, ctx) && (allowed === undefined || !(await allowed(realCount === 0)))) forbidden()
      const photos = await this.provideFindAll(ctx, photoClass, { attachedTo: material._id })
      const factory = new TxFactory(account.primarySocialId)
      for (const child of [...movements, ...photos]) {
        result.push(factory.createTxRemoveDoc(child._class, child.space, child._id))
      }
      const label = [
        material.code,
        material.name,
        '库存 / Stock: ' + material.stock,
        '出入库记录 / Stock activity: ' + realCount,
        '全部库存记录 / All stock records: ' + movements.length
      ].join(' · ')
      result.push(recordDelete(material, account.uuid, Date.now(), factory, label), removal)
    }
    return result
  }

  private async acquireScope (scope: string): Promise<() => void> {
    const previous = this.scopes.get(scope)
    let finish!: () => void
    const current = new Promise<void>((resolve) => {
      finish = resolve
    })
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
