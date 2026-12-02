import { expect, test } from 'vitest'
import { reminderDue, reviewDue, reviewsToAsk, type FollowUpRow } from './follow-ups'

const base: FollowUpRow = {
  id: 'b1',
  email: 'sam@mail.nl',
  status: 'confirmed',
  start: '2026-12-10T13:00:00Z',
  minutes: 45,
  created_at: '2026-12-01T09:00:00Z',
  reminder_sent_at: null,
  review_sent_at: null,
}

test('the reminder goes out from 24 hours before, once', () => {
  expect(reminderDue(base, new Date('2026-12-09T12:59:00Z'))).toBe(false)
  expect(reminderDue(base, new Date('2026-12-09T13:00:00Z'))).toBe(true)
  expect(reminderDue(base, new Date('2026-12-09T13:09:00Z'))).toBe(true)
  expect(reminderDue({ ...base, reminder_sent_at: '2026-12-09T13:00:05Z' }, new Date('2026-12-09T13:10:00Z'))).toBe(false)
})

test('no reminder when it would be pointless', () => {
  const dayBefore = new Date('2026-12-09T13:05:00Z')
  // Too close to the appointment: the scheduler was down for most of the day.
  expect(reminderDue(base, new Date('2026-12-10T10:01:00Z'))).toBe(false)
  expect(reminderDue(base, new Date('2026-12-10T10:00:00Z'))).toBe(true)
  // Booked the same afternoon the reminder is due: the confirmation just went out.
  expect(reminderDue({ ...base, created_at: '2026-12-09T11:30:00Z' }, dayBefore)).toBe(false)
  expect(reminderDue({ ...base, created_at: '2026-12-09T10:59:00Z' }, dayBefore)).toBe(true)
  // Nobody to mail, or not an appointment that goes ahead.
  expect(reminderDue({ ...base, email: ' ' }, dayBefore)).toBe(false)
  expect(reminderDue({ ...base, status: 'pending' }, dayBefore)).toBe(false)
  expect(reminderDue({ ...base, status: 'declined' }, dayBefore)).toBe(false)
})

test('the review request goes out an hour after the appointment ended, while it is fresh', () => {
  // 13:00 + 45 min = 13:45; an hour later is 14:45.
  expect(reviewDue(base, new Date('2026-12-10T14:44:00Z'))).toBe(false)
  expect(reviewDue(base, new Date('2026-12-10T14:45:00Z'))).toBe(true)
  expect(reviewDue(base, new Date('2026-12-10T20:45:00Z'))).toBe(true)
  expect(reviewDue(base, new Date('2026-12-10T20:46:00Z'))).toBe(false)
  expect(reviewDue({ ...base, review_sent_at: '2026-12-10T14:45:10Z' }, new Date('2026-12-10T15:00:00Z'))).toBe(false)
  // Someone who did not turn up is not asked how it was.
  expect(reviewDue({ ...base, status: 'noshow' }, new Date('2026-12-10T15:00:00Z'))).toBe(false)
})

test('a client is asked for a review once, whatever the capitals in the address', () => {
  const second = { ...base, id: 'b2', email: 'Sam@Mail.nl' }
  const other = { ...base, id: 'b3', email: 'kim@mail.nl' }
  expect(reviewsToAsk([base, second, other], []).map((row) => row.id)).toEqual(['b1', 'b3'])
  expect(reviewsToAsk([base, other], ['SAM@mail.nl ']).map((row) => row.id)).toEqual(['b3'])
})
