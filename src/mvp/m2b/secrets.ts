/**
 * Key custody for M2b.
 *
 * A Sandcovery key enters the process only through a `SecretSource`: a `0400`
 * file path or an inherited file descriptor. The value is never read from an
 * environment variable, never placed in argv, and never written to a log,
 * error, receipt or artifact. `describe()` is the only thing callers may
 * persist, and it names the source, not the secret.
 */
import { fstatSync, readFileSync } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { M2bConfigError, M2bSecretError } from './errors.ts'

export interface SecretSource {
  readonly kind: 'file' | 'fd'
  /** Non-secret description suitable for diagnostics and evidence. */
  describe(): string
  /** The normalized key. Implementations may cache it in memory. */
  read(): Promise<string>
}

const MAX_KEY_BYTES = 8 * 1024

/**
 * Normalize a key read from custody.
 *
 * One trailing line ending is stripped (a `0400` file written by `echo` is
 * common). Embedded CR/LF/NUL is rejected: it would be header injection.
 */
export function normalizeKey(raw: string): string {
  const key = raw.replace(/\r?\n$/, '')
  if (!key.trim()) throw new M2bSecretError('empty', 'The Sandcovery key source is empty')
  if (/[\r\n\0]/.test(key)) {
    throw new M2bSecretError('invalid', 'The Sandcovery key contains a control character that is not valid in an HTTP header')
  }
  if (Buffer.byteLength(key, 'utf8') > MAX_KEY_BYTES) {
    throw new M2bSecretError('invalid', `The Sandcovery key exceeds ${MAX_KEY_BYTES} bytes`)
  }
  return key
}

/** A `0400` regular file. Opened first, then validated through the opened descriptor. */
export class KeyFileSecretSource implements SecretSource {
  readonly kind = 'file' as const
  private cached?: string

  constructor(readonly path: string) {
    if (!path.trim()) throw new M2bConfigError('key_source_invalid', 'The key file path is empty')
  }

  describe(): string {
    return `file:${this.path}`
  }

  async read(): Promise<string> {
    if (this.cached !== undefined) return this.cached
    let handle: FileHandle
    try {
      handle = await open(this.path, 'r')
    } catch (error) {
      throw new M2bSecretError('read_failed', `Cannot open the Sandcovery key file ${this.path}`, { cause: error })
    }
    try {
      const stat = await handle.stat()
      if (!stat.isFile()) {
        throw new M2bSecretError('file_type', `The Sandcovery key source ${this.path} is not a regular file`)
      }
      const permissions = stat.mode & 0o777
      if (permissions !== 0o400) {
        throw new M2bSecretError('file_mode',
          `The Sandcovery key file ${this.path} must be mode 0400, found 0${permissions.toString(8).padStart(3, '0')}`)
      }
      const raw = await handle.readFile()
      try {
        this.cached = normalizeKey(raw.toString('utf8'))
      } finally {
        raw.fill(0)
      }
      return this.cached
    } finally {
      await handle.close()
    }
  }
}

/**
 * An inherited file descriptor.
 *
 * A regular file must be `0400`; a FIFO/socket is accepted because its mode is
 * not meaningful for the custody guarantee. Directories and character devices
 * (a TTY) are refused. The descriptor is owned by the parent and is never
 * closed here.
 */
export class InheritedFdSecretSource implements SecretSource {
  readonly kind = 'fd' as const
  private cached?: string

  constructor(readonly fd: number) {
    if (!Number.isInteger(fd) || fd < 0) {
      throw new M2bConfigError('key_source_invalid', 'The inherited key FD must be a non-negative integer')
    }
  }

  describe(): string {
    return `fd:${this.fd}`
  }

  async read(): Promise<string> {
    if (this.cached !== undefined) return this.cached
    let stat
    try {
      stat = fstatSync(this.fd)
    } catch (error) {
      throw new M2bSecretError('fd_invalid', `The inherited key FD ${this.fd} is not open`, { cause: error })
    }
    if (stat.isDirectory() || stat.isCharacterDevice()) {
      throw new M2bSecretError('fd_invalid', `The inherited key FD ${this.fd} is not a readable secret source`)
    }
    if (stat.isFile() && (stat.mode & 0o777) !== 0o400) {
      throw new M2bSecretError('file_mode',
        `The file behind inherited FD ${this.fd} must be mode 0400, found 0${(stat.mode & 0o777).toString(8).padStart(3, '0')}`)
    }
    let raw: Buffer
    try {
      raw = readFileSync(this.fd)
    } catch (error) {
      throw new M2bSecretError('read_failed', `Cannot read the inherited key FD ${this.fd}`, { cause: error })
    }
    try {
      this.cached = normalizeKey(raw.toString('utf8'))
    } finally {
      raw.fill(0)
    }
    return this.cached
  }
}

export interface SecretSourcePaths {
  filePath?: string | undefined
  fd?: number | undefined
}

/** Exactly one custody source. Two sources or none is a configuration error. */
export function secretSourceFromPaths(paths: SecretSourcePaths): SecretSource {
  const hasFile = paths.filePath !== undefined && paths.filePath.trim() !== ''
  const hasFd = paths.fd !== undefined
  if (hasFile && hasFd) {
    throw new M2bConfigError('key_source_ambiguous',
      'Configure exactly one key source: a 0400 file path or an inherited FD, not both')
  }
  if (!hasFile && !hasFd) {
    throw new M2bConfigError('key_source_missing',
      'No Sandcovery key source configured: set a 0400 file path or an inherited FD')
  }
  return hasFile ? new KeyFileSecretSource(paths.filePath as string) : new InheritedFdSecretSource(paths.fd as number)
}
