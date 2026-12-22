/**
 * Sandbox-path validation for the M2a slice.
 *
 * The frozen v0.1 `AbsolutePathSchema` only requires a leading `/`. A path such
 * as `/../../etc/passwd` is therefore schema-valid, so the M2a runner validates
 * paths again: absolute, normalized, no `.`/`..` segments, no NUL, no trailing
 * slash. No host path is ever read or written from these values.
 */
import { posix } from 'node:path'
import { M2aError } from './errors.ts'

/** Validate one sandbox path and return it unchanged. */
export function assertSandboxPath(path: string, field: string): string {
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
    throw new M2aError('path_invalid', `${field} ${JSON.stringify(path)} is invalid: ${problems.join('; ')}`)
  }
  return path
}
