/** Simple content-addressed stores for tests, CLIs and small PoCs. */
import { readFile } from 'node:fs/promises'
import type { ArtifactStore } from './adapter.ts'

/** A store backed by a map of artifact id to bytes. */
export class InMemoryArtifactStore implements ArtifactStore {
  private readonly entries: Map<string, Uint8Array>

  constructor(entries: Record<string, Uint8Array> = {}) {
    this.entries = new Map(Object.entries(entries))
  }

  set(id: string, bytes: Uint8Array): void {
    this.entries.set(id, bytes)
  }

  async read(id: string): Promise<Uint8Array> {
    const bytes = this.entries.get(id)
    if (!bytes) throw new Error(`Unknown artifact: ${id}`)
    return bytes
  }
}

/** A store backed by a map of artifact id to local file path. */
export class FileArtifactStore implements ArtifactStore {
  constructor(private readonly paths: Record<string, string>) {}

  async read(id: string): Promise<Uint8Array> {
    const path = this.paths[id]
    if (!path) throw new Error(`Unknown artifact: ${id}`)
    return readFile(path)
  }
}