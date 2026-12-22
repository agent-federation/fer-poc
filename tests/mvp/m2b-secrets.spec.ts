import { afterEach, describe, expect, test } from 'bun:test'
import { chmod, open, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { M2bConfigError, M2bSecretError } from '../../src/mvp/m2b/errors.ts'
import {
  InheritedFdSecretSource,
  KeyFileSecretSource,
  normalizeKey,
  secretSourceFromPaths,
} from '../../src/mvp/m2b/secrets.ts'
import { runtimeSecret, tempDir } from './m2b-fixtures.ts'

const dirs: string[] = []
async function dir(): Promise<string> {
  const value = await tempDir()
  dirs.push(value)
  return value
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map(value => rm(value, { recursive: true, force: true })))
})

async function keyFile(mode: number): Promise<{ path: string; secret: string }> {
  const secret = runtimeSecret()
  const path = join(await dir(), 'key')
  await writeFile(path, `${secret}\n`)
  await chmod(path, mode)
  return { path, secret }
}

describe('M2b key custody', () => {
  test('a 0400 file is accepted and read twice', async () => {
    const { path, secret } = await keyFile(0o400)
    const source = new KeyFileSecretSource(path)
    expect(await source.read()).toBe(secret)
    expect(await source.read()).toBe(secret)
    expect(source.describe()).toBe(`file:${path}`)
    expect(source.describe()).not.toContain(secret)
  })

  test('a 0600 file is refused and its contents never appear in the error', async () => {
    const { path, secret } = await keyFile(0o600)
    const error = await new KeyFileSecretSource(path).read().catch(value => value)
    expect(error).toBeInstanceOf(M2bSecretError)
    expect(error.code).toBe('file_mode')
    expect(String(error.message)).not.toContain(secret)
  })

  test('an inherited FD from a 0400 file is accepted', async () => {
    const { path, secret } = await keyFile(0o400)
    const handle = await open(path, 'r')
    try {
      const source = new InheritedFdSecretSource(handle.fd)
      expect(await source.read()).toBe(secret)
      expect(source.describe()).toBe(`fd:${handle.fd}`)
    } finally {
      await handle.close()
    }
  })

  test('a character device FD is refused', async () => {
    const handle = await open('/dev/null', 'r')
    try {
      const error = await new InheritedFdSecretSource(handle.fd).read().catch(value => value)
      expect(error).toBeInstanceOf(M2bSecretError)
      expect(error.code).toBe('fd_invalid')
    } finally {
      await handle.close()
    }
  })

  test('exactly one custody source is required', () => {
    expect(() => secretSourceFromPaths({})).toThrow(M2bConfigError)
    expect(() => secretSourceFromPaths({ filePath: '/run/secrets/key', fd: 3 })).toThrow(M2bConfigError)
  })

  test('an embedded newline is rejected instead of becoming header injection', () => {
    expect(() => normalizeKey('a\nb')).toThrow(M2bSecretError)
    expect(() => normalizeKey('   ')).toThrow(M2bSecretError)
  })
})
