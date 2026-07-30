import crypto from 'node:crypto'

export const splitBatches = (source) => source
  .split(/^\s*GO\s*;?\s*$/gim)
  .map((batch) => batch.trim())
  .filter(Boolean)

export const migrationChecksum = (source) => {
  const normalizedSource = source.replace(/\r\n?/g, '\n')
  return crypto.createHash('sha256').update(normalizedSource, 'utf8').digest('hex')
}
