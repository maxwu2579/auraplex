// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
/* eslint-disable @typescript-eslint/consistent-type-assertions */
import type { Execution } from '@hcengineering/process'
import { ApproveRequestApproved } from '../functions'

test('an owner decision advances a unanimous approval step', async () => {
  const pending = { client: { findAll: async () => [{ approved: true }, { approved: undefined }] } }
  const override = {
    client: { findAll: async () => [{ approved: true, ownerTakeover: true }, { approved: undefined }] }
  }
  const check = async (control: typeof pending): Promise<boolean> =>
    await ApproveRequestApproved(
      control as unknown as Parameters<typeof ApproveRequestApproved>[0],
      {} as Execution,
      { _id: 'fake-group' },
      {}
    )
  await expect(check(pending)).resolves.toBe(false)
  await expect(check(override)).resolves.toBe(true)
})
