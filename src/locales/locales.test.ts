import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

type Tree = { [key: string]: string | Tree | Tree[] | string[] }
const load = (file: string) => JSON.parse(readFileSync(`src/locales/${file}`, 'utf8')) as Tree

/** Every leaf as "a.b.c" → the interpolation and tag names it uses. */
function leaves(node: unknown, path = '', out = new Map<string, string>()) {
  if (typeof node === 'string') out.set(path, [...node.matchAll(/\{\{\s*(\w+)\s*\}\}|<\/?(\w+)>/g)].map((m) => m[1] ?? m[2]).sort().join(','))
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) leaves(v, path ? `${path}.${k}` : k, out)
  return out
}

const en = leaves(load('en.json'))
const others = readdirSync('src/locales').filter((f: string) => f.endsWith('.json') && f !== 'en.json')

test('English is the reference and has messages', () => {
  expect(en.size).toBeGreaterThan(100)
})

test.each(others)('%s has exactly the same keys and placeholders as en.json', (file: string) => {
  const other = leaves(load(file))
  expect([...other.keys()].sort()).toEqual([...en.keys()].sort())
  for (const [key, placeholders] of en) expect(other.get(key), key).toBe(placeholders)
})
