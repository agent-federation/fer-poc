/**
 * Artifact transport for M2a (§4.5, §4.10 predicate 4).
 *
 * Metadata is never trusted: byte counts and SHA-256 digests are recomputed
 * from the transported bytes. Base64 is the frozen M1 encoding, decoded with
 * the strict M1 decoder. No host path is written or read here.
 */
import type { CollectedArtifact } from '../../adapter.ts'
import { sha256Digest } from '../digest.ts'
import { decodeStrictBase64 } from '../input-data.ts'
import { MvpArtifactSchema, type MvpArtifact } from '../response.ts'
import { M2aError } from './errors.ts'

/** Encode collected bytes, recomputing and cross-checking the declared metadata. */
export function encodeArtifact(artifact: CollectedArtifact): MvpArtifact {
  const bytes = artifact.data
  const recomputedBytes = bytes.length
  const recomputedDigest = sha256Digest(bytes)
  if (artifact.bytes !== recomputedBytes) {
    throw new M2aError('artifact_integrity_mismatch',
      `Artifact ${artifact.id} declares ${artifact.bytes} bytes but carries ${recomputedBytes}`)
  }
  if (artifact.digest !== recomputedDigest) {
    throw new M2aError('artifact_integrity_mismatch',
      `Artifact ${artifact.id} declares ${artifact.digest} but its bytes hash to ${recomputedDigest}`)
  }
  return MvpArtifactSchema.parse({
    id: artifact.id,
    path: artifact.path,
    digest: recomputedDigest,
    bytes: recomputedBytes,
    mediaType: artifact.mediaType,
    encoding: 'base64',
    data: Buffer.from(bytes).toString('base64'),
  })
}

/** Decode transported bytes, rejecting non-canonical base64 or inconsistent metadata. */
export function decodeArtifact(artifact: MvpArtifact): Uint8Array {
  const bytes = decodeStrictBase64(artifact.data)
  const recomputedDigest = sha256Digest(bytes)
  if (bytes.length !== artifact.bytes) {
    throw new M2aError('artifact_integrity_mismatch',
      `Artifact ${artifact.id} declares ${artifact.bytes} bytes but transports ${bytes.length}`)
  }
  if (recomputedDigest !== artifact.digest) {
    throw new M2aError('artifact_integrity_mismatch',
      `Artifact ${artifact.id} declares ${artifact.digest} but transports bytes hashing to ${recomputedDigest}`)
  }
  return bytes
}

/** The receipt-facing reference: transport fields (`encoding`, `data`) removed. */
export function artifactRef(artifact: MvpArtifact): Omit<MvpArtifact, 'encoding' | 'data'> {
  const { encoding: _encoding, data: _data, ...ref } = artifact
  return ref
}
