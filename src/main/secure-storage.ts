import { safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'

function secretsPath(): string {
  const dir = join(app.getPath('userData'), 'secrets')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return join(dir, 'providers.json')
}

type SecretMap = Record<string, string>

function readMap(): SecretMap {
  const file = secretsPath()
  if (!existsSync(file)) return {}
  const raw = readFileSync(file)
  if (!safeStorage.isEncryptionAvailable()) {
    return JSON.parse(raw.toString('utf8')) as SecretMap
  }
  try {
    const decrypted = safeStorage.decryptString(raw)
    return JSON.parse(decrypted) as SecretMap
  } catch {
    return {}
  }
}

function writeMap(map: SecretMap): void {
  const payload = JSON.stringify(map)
  if (safeStorage.isEncryptionAvailable()) {
    writeFileSync(secretsPath(), safeStorage.encryptString(payload))
  } else {
    writeFileSync(secretsPath(), payload, 'utf8')
  }
}

export function setSecret(key: string, value: string): void {
  const map = readMap()
  map[key] = value
  writeMap(map)
}

export function getSecret(key: string): string | null {
  const map = readMap()
  return map[key] ?? null
}

export function deleteSecret(key: string): void {
  const map = readMap()
  delete map[key]
  writeMap(map)
}

export function hasSecret(key: string): boolean {
  return Boolean(getSecret(key))
}
