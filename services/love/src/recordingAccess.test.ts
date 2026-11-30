// Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0.
import { attendanceMarker, attendingAccount, canViewRecording, recordingKey } from './recordingAccess'

it('binds attendance to the authenticated account and the LiveKit room', () => {
  const marker = attendanceMarker('workspace_room_1', 'user-one', 'test-key')
  expect(attendingAccount('workspace_room_1', marker, 'test-key')).toBe('user-one')
  expect(attendingAccount('workspace_room_2', marker, 'test-key')).toBeUndefined()
  expect(attendingAccount('workspace_room_1', marker.replace('user-one', 'user-two'), 'test-key')).toBeUndefined()
  expect(attendingAccount('workspace_room_1', marker, 'other-key')).toBeUndefined()
})

it('allows only an Owner or an attendee and scopes objects by workspace and meeting', async () => {
  const present = jest.fn(async (account) => account === 'guest-one')
  expect(await canViewRecording(false, 'guest-one', present)).toBe(true)
  expect(await canViewRecording(false, 'staff-two', present)).toBe(false)
  expect(await canViewRecording(true, 'admin', present)).toBe(true)
  expect(present).toHaveBeenCalledTimes(2)
  expect(recordingKey('fake-ws', 'meeting-1', 'file-1')).toBe('fake-ws/meeting-1/file-1')
  expect(recordingKey('fake-ws', 'meeting-2', 'file-1')).not.toBe(recordingKey('fake-ws', 'meeting-1', 'file-1'))
  expect(() => recordingKey('fake-ws', '../other', 'file-1')).toThrow('Invalid recording reference')
})
