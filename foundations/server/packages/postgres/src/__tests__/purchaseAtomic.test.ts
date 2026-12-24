// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/consistent-type-assertions */
import core, {
  MeasureMetricsContext,
  TxFactory,
  systemAccount,
  type Class,
  type Doc,
  type Domain,
  type Hierarchy,
  type ModelDb,
  type Ref,
  type WorkspaceUuid
} from '@hcengineering/core'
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
  const adapter = new PostgresAdapter(
    client,
    new ConnectionMgr(client),
    { url: () => 'fixture', close: () => {} },
    '00000000-0000-4000-8000-000000000001' as WorkspaceUuid,
    hierarchy,
    {} as ModelDb,
    'fixture'
  )
  const factory = new TxFactory(systemAccount.primarySocialId)
  type Purchase = Doc & { status: string }
  const purchase = 'materials:class:PurchaseOrder' as Ref<Class<Purchase>>
  const movement = 'materials:class:StockMovement' as Ref<Class<Doc>>
  await expect(
    adapter.tx(
      new MeasureMetricsContext('fixture', {}),
      factory.createTxCreateDoc(movement, core.space.Workspace, {}, 'fixture-movement' as Ref<Doc>),
      factory.createTxUpdateDoc<Purchase>(purchase, core.space.Workspace, 'fixture-purchase' as Ref<Purchase>, {
        status: 'received'
      })
    )
  ).rejects.toThrow(failure)
  expect(execute.mock.calls.map(([sql]) => sql.split(' ')[0].replace(';', ''))).toEqual([
    'BEGIN',
    'INSERT',
    'UPDATE',
    'ROLLBACK'
  ])
})

test('rolls back material and collection deletes if the deletion audit cannot be inserted', async () => {
  const client = createDummyClient([])
  const failure = new Error('fixture audit insert failed')
  const execute = jest.spyOn(client, 'execute').mockImplementation(async (sql: string) => {
    if (/^INSERT INTO audit/i.test(sql)) throw failure
    return Object.assign([], { count: 0 })
  })
  const audit = 'departments:class:AuditEvent' as Ref<Class<Doc>>
  const photo = 'attachment:class:Photo' as Ref<Class<Doc>>
  const hierarchy = {
    findDomain: (cls: string) => (cls === audit ? 'audit' : cls === photo ? 'attachment' : 'materials') as Domain
  } as unknown as Hierarchy
  const adapter = new PostgresAdapter(
    client,
    new ConnectionMgr(client),
    { url: () => 'fixture', close: () => {} },
    '00000000-0000-4000-8000-000000000001' as WorkspaceUuid,
    hierarchy,
    {} as ModelDb,
    'fixture'
  )
  const factory = new TxFactory(systemAccount.primarySocialId)
  const material = 'materials:class:Material' as Ref<Class<Doc>>
  const movement = 'materials:class:StockMovement' as Ref<Class<Doc>>
  await expect(
    adapter.tx(
      new MeasureMetricsContext('fixture', {}),
      factory.createTxRemoveDoc(material, core.space.Workspace, 'fixture-material' as Ref<Doc>),
      factory.createTxRemoveDoc(movement, core.space.Workspace, 'fixture-movement' as Ref<Doc>),
      factory.createTxRemoveDoc(photo, core.space.Workspace, 'fixture-photo' as Ref<Doc>),
      factory.createTxCreateDoc(audit, core.space.Workspace, {}, 'fixture-audit' as Ref<Doc>)
    )
  ).rejects.toThrow(failure)
  expect(execute.mock.calls.map(([sql]) => sql.split(' ')[0].replace(';', ''))).toEqual([
    'BEGIN',
    'DELETE',
    'DELETE',
    'INSERT',
    'ROLLBACK'
  ])
})

test('rolls back reference price updates if the import audit cannot be inserted', async () => {
  const client = createDummyClient([])
  const failure = new Error('fixture import audit insert failed')
  const execute = jest.spyOn(client, 'execute').mockImplementation(async (sql: string) => {
    if (/^INSERT INTO audit/i.test(sql)) throw failure
    return Object.assign([], { count: /^UPDATE/i.test(sql) ? 1 : 0 })
  })
  const audit = 'departments:class:AuditEvent' as Ref<Class<Doc>>
  const material = 'materials:class:Material' as Ref<Class<Doc & { referencePrice: number }>>
  const hierarchy = {
    findDomain: (cls: string) => (cls === audit ? 'audit' : 'materials') as Domain
  } as unknown as Hierarchy
  const adapter = new PostgresAdapter(
    client,
    new ConnectionMgr(client),
    { url: () => 'fixture', close: () => {} },
    '00000000-0000-4000-8000-000000000001' as WorkspaceUuid,
    hierarchy,
    {} as ModelDb,
    'fixture'
  )
  const factory = new TxFactory(systemAccount.primarySocialId)
  await expect(
    adapter.tx(
      new MeasureMetricsContext('fixture', {}),
      factory.createTxUpdateDoc<Doc & { referencePrice: number }>(
        material,
        core.space.Workspace,
        'fixture-material' as Ref<Doc & { referencePrice: number }>,
        { referencePrice: 12 }
      ),
      factory.createTxCreateDoc(audit, core.space.Workspace, {}, 'materials-price-import:fixture:run' as Ref<Doc>)
    )
  ).rejects.toThrow(failure)
  expect(execute.mock.calls.map(([sql]) => sql.split(' ')[0].replace(';', ''))).toEqual([
    'BEGIN',
    'UPDATE',
    'INSERT',
    'ROLLBACK'
  ])
})
