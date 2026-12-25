// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { getClient } from '@hcengineering/account-client'
import { concatLink, systemAccountUuid, type WorkspaceUuid } from '@hcengineering/core'
import { decodeToken, generateToken } from '@hcengineering/server-token'

export interface DownloadAccess {
  allowed: boolean
  restricted: boolean
}

const requestTimeout = 10_000
const endpointTtl = 60_000
const maxBatch = 200
const service = 'application-attachment'

/** Where the workspace runs is remembered for a minute. Permission answers are never remembered. */
const endpoints = new Map<string, { expires: number, value: Promise<string> }>()
const batches = new Map<string, { files: Set<string>, value: Promise<Record<string, string[]>> }>()

function endpointKey (accountsUrl: string, workspace: WorkspaceUuid): string {
  return workspace + ' ' + accountsUrl
}

async function getEndpoint (accountsUrl: string, workspace: WorkspaceUuid, token: string): Promise<string> {
  const key = endpointKey(accountsUrl, workspace)
  const now = Date.now()
  const found = endpoints.get(key)
  if (found !== undefined && found.expires > now) return await found.value
  if (endpoints.size >= 1000) endpoints.clear()
  const value = getClient(accountsUrl, token, 5000)
    .selectWorkspace('', 'internal')
    .then((login) => {
      if (login === undefined) throw new Error('workspace not found')
      return login.endpoint.replace(/^ws/, 'http')
    })
  endpoints.set(key, { expires: now + endpointTtl, value })
  value.catch(() => {
    endpoints.delete(key)
  })
  return await value
}

/** One plain request, so a picture does not open a connection and load the whole model. */
async function post (
  accountsUrl: string,
  workspace: WorkspaceUuid,
  path: string,
  token: string,
  body: unknown
): Promise<any> {
  const serviceToken = generateToken(systemAccountUuid, workspace, { service })
  for (let attempt = 0; ; attempt++) {
    try {
      const endpoint = await getEndpoint(accountsUrl, workspace, serviceToken)
      const response = await fetch(concatLink(endpoint, `/api/v1/${path}/${workspace}`), {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(requestTimeout)
      })
      if (!response.ok) throw new Error(`attachment check failed: ${response.status}`)
      return await response.json()
    } catch (err: any) {
      // The workspace may have moved or restarted: ask again where it is, once.
      endpoints.delete(endpointKey(accountsUrl, workspace))
      if (attempt > 0) throw err
    }
  }
}

/** Pictures of one page arrive together and are asked about together. */
async function protectedParents (accountsUrl: string, workspace: WorkspaceUuid, file: string): Promise<string[]> {
  const key = endpointKey(accountsUrl, workspace)
  let batch = batches.get(key)
  if (batch === undefined || batch.files.size >= maxBatch) {
    const files = new Set<string>()
    const value = new Promise<void>((resolve) => {
      setTimeout(resolve, 5)
    }).then(async () => {
      if (batches.get(key)?.files === files) batches.delete(key)
      const token = generateToken(systemAccountUuid, workspace, { service })
      const parents = await post(accountsUrl, workspace, 'request/' + service, token, { files: [...files] })
      if (typeof parents !== 'object' || parents === null || Array.isArray(parents)) {
        throw new Error('unexpected attachment answer')
      }
      return parents as Record<string, string[]>
    })
    batch = { files, value }
    batches.set(key, batch)
  }
  batch.files.add(file)
  const parents = (await batch.value)[file] ?? []
  if (!Array.isArray(parents) || parents.some((id) => typeof id !== 'string')) {
    throw new Error('unexpected attachment answer')
  }
  return parents
}

/** Resolve protected attachment parents with the system identity, then authorize with the caller identity. */
export async function canDownloadApplicationAttachment (
  accountsUrl: string,
  workspace: WorkspaceUuid,
  file: string,
  callerToken?: string
): Promise<DownloadAccess> {
  if (typeof file !== 'string' || file === '') return { allowed: false, restricted: true }
  const caller = callerToken !== undefined ? decodeToken(callerToken) : undefined
  // The front gateway's own storage calls: it asked this same question for the user before reading the file.
  if (caller?.account === systemAccountUuid && caller.workspace === undefined && caller.extra?.service === 'front') {
    return { allowed: true, restricted: true }
  }
  if (file.startsWith('problem-file-')) {
    if (callerToken === undefined || caller === undefined) return { allowed: false, restricted: true }
    // Internal services sign with the server secret; the front only serves decrypted files after its check.
    if (caller.account === systemAccountUuid) return { allowed: true, restricted: true }
    if (caller.workspace !== workspace) return { allowed: false, restricted: true }
    const value = await post(accountsUrl, workspace, 'request/problems', callerToken, { op: 'fileAccess', file })
    return { allowed: value?.allowed === true, restricted: true }
  }
  const parents = await protectedParents(accountsUrl, workspace, file)
  if (parents.length === 0) return { allowed: true, restricted: false }
  if (callerToken === undefined || caller?.workspace !== workspace) return { allowed: false, restricted: true }
  const found = await post(accountsUrl, workspace, 'find-all', callerToken, {
    _class: 'card:class:Card',
    query: { _id: { $in: parents } }
  })
  const rows: Array<{ _id: string }> = Array.isArray(found) ? found : found?.value
  if (!Array.isArray(rows)) return { allowed: false, restricted: true }
  const visible = new Set(rows.map((row) => row._id))
  return { allowed: parents.every((id) => visible.has(id)), restricted: true }
}
