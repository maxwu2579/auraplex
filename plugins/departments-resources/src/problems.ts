// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { formatName, type Employee } from '@hcengineering/contact'
import {
  type AccountUuid,
  type DomainParams,
  type OperationDomain,
  type Blob as PlatformBlob,
  type Ref,
  getCurrentAccount
} from '@hcengineering/core'
import departments, {
  problemFilePrefix,
  type Problem,
  type ProblemAttachment,
  type ProblemDepartment,
  type ProblemSource,
  type ProblemView,
  type ScheduledTask
} from '@hcengineering/departments'
import type { Department } from '@hcengineering/hr'
import { getMetadata, type IntlString } from '@hcengineering/platform'
import presentation, {
  createFileStorage,
  generateFileId,
  getClient,
  getCurrentWorkspaceUuid,
  uploadFile
} from '@hcengineering/presentation'

export interface ProblemOverview {
  teams: ProblemDepartment[]
  manages: boolean
  mine: ProblemView[]
  linked: ProblemView[]
  pending: ProblemView[]
}
type Source = Pick<ProblemSource, 'kind' | 'id' | 'stage'>

export function taskProblemSource (task: ScheduledTask): Source | undefined {
  if (task.kind === 'order' && task.order?.stage.status === 'active') {
    return { kind: 'order', id: task.source._id, stage: task.order.stage.id }
  }
  return task.kind === 'todo' || task.kind === 'issue' ? { kind: task.kind, id: task.source._id } : undefined
}

export function problemSourceKey (source?: Source): string {
  return source === undefined ? '' : JSON.stringify([source.kind, source.id, source.stage])
}

export async function problemRequest<T> (op: string, args: DomainParams = {}): Promise<T & { error?: string }> {
  return (await getClient().domainRequest<T & { error?: string }>('problems' as OperationDomain, { ...args, op })).value
}

export async function getProblem (id: Ref<Problem>): Promise<{ problem?: ProblemView, error?: string }> {
  return await problemRequest('detail', { id })
}

export function problemPerson (people: Employee[], id: AccountUuid): string {
  const person = people.find((candidate) => candidate.personUuid === id)
  return person === undefined ? id : formatName(person.name)
}

export function problemError (error?: string): IntlString {
  const s = departments.string
  if (error === 'duplicate') return s.ProblemDuplicate
  if (error === 'conflict') return s.ProblemChanged
  if (error === 'denied') return s.ProblemDenied
  return s.ProblemFailed
}

function fileStorage (): ReturnType<typeof createFileStorage> {
  const url = getMetadata(presentation.metadata.UploadURL)
  if (url === undefined || url === '') throw new Error('Missing upload URL')
  return createFileStorage(url)
}

export async function downloadProblemAttachment (file: ProblemAttachment): Promise<void> {
  const token = getMetadata(presentation.metadata.Token)
  const url = fileStorage().getFileUrl(getCurrentWorkspaceUuid(), file.file, file.name)
  if (token === undefined || token === '') throw new Error('Missing workspace token')
  const response = await fetch(url, { credentials: 'omit', headers: { Authorization: 'Bearer ' + token } })
  if (!response.ok) throw new Error('Problem attachment download failed')
  const href = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = href
  link.download = file.name
  link.click()
  setTimeout(() => {
    URL.revokeObjectURL(href)
  }, 5000)
}

export async function uploadProblemAttachment (file: File): Promise<ProblemAttachment> {
  const id = (problemFilePrefix + getCurrentAccount().uuid + '-' + generateFileId()) as Ref<PlatformBlob>
  const { uuid } = await uploadFile(file, id, { storage: fileStorage(), omitMetadata: true })
  return { file: uuid, name: file.name }
}

export type ProblemForm = { kind: 'report', source?: Source } | { kind: 'resolve' | 'transfer', problem: ProblemView }
export interface DefaultProblemResponse {
  department?: Ref<Department>
}
