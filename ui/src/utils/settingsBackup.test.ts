import { describe, expect, it } from 'vitest'
import { readBackup, settingsBundle } from './settingsBackup'

describe('settings backups', () => {
 it('preserves business JSON without rounding amounts', () => {
  const business = '{"format":"simnook-backup","cards":[{"amount":12345678901234567890.12345}]}'
  const bundle = settingsBundle({ general: { sitename: 'test' } }, business)
  const plan = readBackup(JSON.stringify(bundle))
  expect(plan.scope).toBe('full')
  if (plan.scope === 'full') expect(plan.content).toBe(business)
 })
 it('exports only display groups and fields in theme mode', () => {
  const bundle = settingsBundle({ general: { sitename: 'test', number: 'secret' }, cards: [{ number: 'secret' }], background: { backgroundEnabled: true } })
  expect(bundle.scope).toBe('theme')
  expect(JSON.stringify(bundle)).not.toContain('secret')
  expect(readBackup(JSON.stringify(bundle)).scope).toBe('theme')
 })
 it('rejects business data hidden in theme backups', () => {
  const bundle = settingsBundle({ general: { sitename: 'test' } })
  expect(() => readBackup(JSON.stringify({ ...bundle, business: '{}' }))).toThrow()
  expect(() => readBackup(JSON.stringify({ ...bundle, settings: { general: { number: 'secret' } } }))).toThrow()
  expect(() => readBackup(JSON.stringify({ ...bundle, settings: { cards: [] } }))).toThrow()
 })
 it('keeps legacy backups as original text', () => {
  const text = '{ "format": "simnook-backup", "version": 1, "cards": [] }'
  expect(readBackup(text)).toEqual({ scope: 'cards', content: text })
 })
})
