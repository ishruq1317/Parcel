import { expect, test } from 'vitest'
import { passwordStrength } from './password'

test('strength grows with length and variety', () => {
  expect(passwordStrength('')).toBe(0)
  expect(passwordStrength('short')).toBe(1)
  expect(passwordStrength('aaaaaaaaaaaa')).toBe(1)
  expect(passwordStrength('lowercaseonly')).toBe(1)
  expect(passwordStrength('Lowercase0nly')).toBe(2)
  expect(passwordStrength('correct horse battery staple')).toBe(3)
  expect(passwordStrength('Correct horse battery 9!')).toBe(4)
})
