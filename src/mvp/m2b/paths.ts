/**
 * Sandbox-path validation for M2b.
 *
 * The frozen contract path schema only requires a leading `/`, so a traversal
 * path such as `/sandbox/../../etc/passwd` is schema-valid. Every path the wrapper
 * sends to the provider (input, output, declared output) is validated here:
 * absolute, normalized, no `.`/`..` segments, no NUL and no trailing slash.
 * No host path is read or written from these values.
 */
import { posix } from 'node:path'
import { M2bArtifactError } from './errors.ts'

/** Validate one sandbox path and return it unchanged. */
export function assertSafeSandboxPath(path: string, field: string): string {
  const problems: string[] = []
  if (!path.startsWith('/')) problems.push('must be absolute')
  if (path.includes('\0')) problems.push('must not contain NUL')
  if (path.length > 1 && path.endsWith('/')) problems.push('must not have a trailing slash')
  const segments = path.split('/')
  if (segments.some(segment => segment === '.' || segment === '..')) {
    problems.push('must not contain . or .. segments')
  }
  const normalized = posix.normalize(path)
  if (normalized !== path) problems.push(`must be normalized (normalizes to ${normalized})`)
  if (problems.length) {
    throw new M2bArtifactError('path_invalid',
      `${field} ${JSON.stringify(path)} is invalid: ${problems.join('; ')}`)
  }
  return path
}
