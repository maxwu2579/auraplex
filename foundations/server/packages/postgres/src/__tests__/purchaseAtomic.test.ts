// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import core, { MeasureMetricsContext, TxFactory, systemAccount, type Class, type Doc, type Domain,
  type Hierarchy, type ModelDb, type Ref, type WorkspaceUuid } from '@hcengineering/core'
import { ConnectionMgr } from '@hcengineering/postgres-base'
import { PostgresAdapter } from '../storage'
import { createDummyClient } from './utils'

test('rolls back stock movement inserts when a purchase update fails', async () => {
  const client = createDummyClient([])
  const failure = new Error('fixture update failed')
  const execute = jest.spyOn(client, 'execute').mockImplementation(async (sql: string) => {
    if (/^UPDATE/i.test(sql)) throw failure
    return Object.assign([], { count: 0 })
  })
  const hierarchy = { findDomain: () => 'materials' as Domain } as unknown as Hierarchy
  const adapter = new PostgresAdapter(client, new ConnectionMgr(client), { url: () => 'fixture', close: () => {} },
    '00000000-0000-4000-8000-000000000001' as WorkspaceUuid, hierarchy, {} as ModelDb, 'fixture')
  const factory = new TxFactory(systemAccount.primarySocialId)
  type Purchase = Doc & { status: string }
  const purchase = 'materials:class:PurchaseOrder' as Ref<Class<Purchase>>
  const movement = 'materials:class:StockMovement' as Ref<Class<Doc>>
  await expect(adapter.tx(new MeasureMetricsContext('fixture', {}),
    factory.createTxCreateDoc(movement, core.space.Workspace, {}, 'fixture-movement' as Ref<Doc>),
    factory.createTxUpdateDoc<Purchase>(purchase, core.space.Workspace, 'fixture-purchase' as Ref<Purchase>, { status: 'received' })))
    .rejects.toThrow(failure)
  expect(execute.mock.calls.map(([sql]) => sql.split(' ')[0].replace(';', ''))).toEqual(['BEGIN', 'INSERT', 'UPDATE', 'ROLLBACK'])
})
