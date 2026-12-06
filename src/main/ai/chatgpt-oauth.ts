import { createServer, type Server } from 'http'
import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { app, shell } from 'electron'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { v4 as uuid } from 'uuid'
import type { ChatGptConnectionInfo } from '../../shared/types'
import { deleteSecret, getSecret, setSecret } from '../secure-storage'

const APP_NAME = 'DocSpace'
const AUTHORIZE_URL = 'https://auth.openai.com/api/accounts/authorize'
const TOKEN_URL = 'https://auth.openai.com/api/accounts/oauth/token'
const REVOKE_URL = 'https://auth.openai.com/api/accounts/oauth/revoke'
const JWKS_URL = 'https://auth.openai.com/.well-known/jwks.json'
const ISSUER = 'https://auth.openai.com'
const RESOURCE = 'https://api.openai.com/v1'
const DYNAMIC_CLIENT_ID = 'dynamic_agent_client'
const SHARING_SCOPE = 'chatgpt.tokens.use.direct'
const SCOPES = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
const CALLBACK_PATH = '/auth/callback'
const SECRET_KEY = 'chatgpt:oauth'
const REGISTRATION_KEY = 'chatgpt:registration'
const AUTH_TIMEOUT_MS = 5 * 60 * 1000
const REFRESH_SKEW_MS = 60_000

const jwks = createRemoteJWKSet(new URL(JWKS_URL))
const randomValue = (): string => randomBytes(32).toString('base64url')

export interface ChatGptCredentialRecord {
  email?: string
  name?: string
  issuer: string
  subject: string
  client_id: string
  ext_agent_host_id: string
  id_token: string
  access_token: string
  refresh_token?: string
  token_type: string
  expires_at: number
  scopes: string[]
  saved_at: string
}

interface RegistrationStub {
  client_id: string
  ext_agent_host_id: string
  email?: string
}

interface CallbackResult {
  code: string
  clientId: string
  scope?: string | null
}

interface PendingAuth {
  state: string
  server: Server
  port: number
  resolve: (value: CallbackResult) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  settled: boolean
}

let pending: PendingAuth | null = null
let refreshLock: Promise<string> | null = null
let signInLock: Promise<ChatGptConnectionInfo> | null = null

function chatgptDir(): string {
  const dir = join(app.getPath('userData'), 'chatgpt')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function hostIdPath(): string {
  return join(chatgptDir(), 'host.json')
}

export function getOrCreateHostId(): string {
  const file = hostIdPath()
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as { hostId?: string }
      if (parsed.hostId?.startsWith('urn:uuid:')) return parsed.hostId
    } catch {
      // regenerate below
    }
  }
  const hostId = `urn:uuid:${uuid()}`
  writeFileSync(file, JSON.stringify({ hostId }, null, 2), { mode: 0o600 })
  return hostId
}

export function readCredential(): ChatGptCredentialRecord | null {
  const raw = getSecret(SECRET_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as ChatGptCredentialRecord
    if (!parsed?.access_token || !parsed?.client_id || !parsed?.subject) return null
    return parsed
  } catch {
    return null
  }
}

function writeCredential(record: ChatGptCredentialRecord): void {
  setSecret(SECRET_KEY, JSON.stringify(record))
  writeRegistration({
    client_id: record.client_id,
    ext_agent_host_id: record.ext_agent_host_id,
    email: record.email
  })
}

export function clearCredential(): void {
  deleteSecret(SECRET_KEY)
}

function readRegistration(): RegistrationStub | null {
  const fromCred = readCredential()
  if (fromCred?.client_id && fromCred.client_id !== DYNAMIC_CLIENT_ID) {
    return {
      client_id: fromCred.client_id,
      ext_agent_host_id: fromCred.ext_agent_host_id || getOrCreateHostId(),
      email: fromCred.email
    }
  }
  const raw = getSecret(REGISTRATION_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as RegistrationStub
    if (!parsed?.client_id || parsed.client_id === DYNAMIC_CLIENT_ID) return null
    return parsed
  } catch {
    return null
  }
}

function writeRegistration(stub: RegistrationStub): void {
  setSecret(REGISTRATION_KEY, JSON.stringify(stub))
}

function clearRegistration(): void {
  deleteSecret(REGISTRATION_KEY)
}

export function getChatGptConnectionInfo(): ChatGptConnectionInfo {
  const record = readCredential()
  if (!record) {
    return { connected: false, planSharing: false }
  }
  return {
    connected: true,
    planSharing: record.scopes.includes(SHARING_SCOPE),
    email: record.email,
    name: record.name
  }
}

function parseScopes(scope?: string | null): string[] {
  if (!scope) return []
  return scope
    .split(/[\s+]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function htmlPage(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    body { font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b0f14; color: #e8eef7; }
    main { max-width: 28rem; padding: 2rem; text-align: center; }
    h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
    p { margin: 0; color: #9aa7b8; line-height: 1.5; }
  </style>
</head>
<body><main><h1>${title}</h1><p>${body}</p></main></body>
</html>`
}

function closePending(error?: Error): void {
  if (!pending) return
  const current = pending
  pending = null
  clearTimeout(current.timer)
  try {
    current.server.close()
  } catch {
    // ignore
  }
  if (!current.settled && error) {
    current.settled = true
    current.reject(error)
  }
}

async function exchangeCode(input: {
  clientId: string
  code: string
  verifier: string
  redirectUri: string
}): Promise<{
  access_token: string
  refresh_token?: string
  id_token: string
  token_type?: string
  expires_in?: number
  scope?: string
}> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: input.clientId,
    code: input.code,
    code_verifier: input.verifier,
    redirect_uri: input.redirectUri,
    resource: RESOURCE
  })
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json'
    },
    body
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    const err = new Error(`Token exchange failed (${res.status}): ${text || res.statusText}`)
    ;(err as Error & { code?: string }).code =
      text.includes('invalid_grant') ? 'invalid_grant' : 'token_exchange_failed'
    throw err
  }
  return (await res.json()) as {
    access_token: string
    refresh_token?: string
    id_token: string
    token_type?: string
    expires_in?: number
    scope?: string
  }
}

async function verifyIdToken(
  idToken: string,
  audience: string,
  nonce: string
): Promise<{ subject: string; email?: string; name?: string }> {
  const { payload } = await jwtVerify(idToken, jwks, {
    issuer: ISSUER,
    audience,
    algorithms: ['RS256'],
    clockTolerance: 30
  })
  if (payload.nonce !== nonce) {
    throw new Error('ID token nonce mismatch')
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('ID token missing subject')
  }
  return {
    subject: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    name: typeof payload.name === 'string' ? payload.name : undefined
  }
}

function listenForCallback(state: string): Promise<{
  result: Promise<CallbackResult>
  redirectUri: string
  close: () => void
}> {
  return new Promise((resolveListen, rejectListen) => {
    const server = createServer((req, res) => {
      const current = pending
      if (!current || current.server !== server || current.settled) {
        res.writeHead(404).end('Not found')
        return
      }

      let url: URL
      try {
        url = new URL(req.url ?? '/', `http://127.0.0.1:${current.port}`)
      } catch {
        res.writeHead(400).end('Invalid request')
        return
      }

      const expectedHost = `127.0.0.1:${current.port}`
      if (
        req.method !== 'GET' ||
        req.headers.host !== expectedHost ||
        url.pathname !== CALLBACK_PATH
      ) {
        res.writeHead(404).end('Not found')
        return
      }

      const returnedState = Buffer.from(url.searchParams.get('state') ?? '')
      const expectedState = Buffer.from(state)
      if (
        url.searchParams.getAll('state').length !== 1 ||
        returnedState.length !== expectedState.length ||
        !timingSafeEqual(returnedState, expectedState)
      ) {
        res.writeHead(400).end('Invalid sign-in state')
        return
      }

      // Respond immediately so the browser does not retry the one-time code.
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store'
      })

      if (url.searchParams.has('error')) {
        const error = url.searchParams.get('error')
        const description = url.searchParams.get('error_description') || ''
        const combined = `${error ?? ''} ${description}`
        const message = isWorkspaceScopeError(combined)
          ? 'This ChatGPT app registration is locked to another workspace. DocSpace will register again with your current account.'
          : error === 'access_denied'
            ? 'Sign-in cancelled or ChatGPT plan usage was not granted'
            : `OAuth error: ${error}${description ? ` — ${description}` : ''}`
        res.end(htmlPage('Sign-in failed', message))
        current.settled = true
        clearTimeout(current.timer)
        pending = null
        current.server.close()
        const err = new Error(message) as Error & { code?: string }
        if (isWorkspaceScopeError(combined)) err.code = 'workspace_scope_denied'
        current.reject(err)
        return
      }

      const code = url.searchParams.get('code')
      const returnedClientId = url.searchParams.get('client_id')
      const registration = readRegistration()
      const clientId = returnedClientId ?? registration?.client_id
      if (
        !code ||
        url.searchParams.getAll('code').length !== 1 ||
        url.searchParams.getAll('client_id').length > 1 ||
        !clientId ||
        clientId === DYNAMIC_CLIENT_ID ||
        !/^[a-zA-Z0-9_-]{1,200}$/.test(clientId) ||
        (registration?.client_id &&
          returnedClientId &&
          registration.client_id !== returnedClientId)
      ) {
        const message = 'ChatGPT did not complete app registration. Please try signing in again.'
        res.end(htmlPage('Sign-in failed', message))
        current.settled = true
        clearTimeout(current.timer)
        pending = null
        current.server.close()
        current.reject(new Error(message))
        return
      }

      res.end(
        htmlPage(
          'Return to DocSpace',
          'Finishing your ChatGPT connection. You can close this tab.'
        )
      )

      current.settled = true
      clearTimeout(current.timer)
      pending = null
      current.server.close()
      current.resolve({
        code,
        clientId,
        scope: url.searchParams.get('scope')
      })
    })

    server.once('error', (err) => {
      rejectListen(err instanceof Error ? err : new Error('Could not start OAuth callback server'))
    })

    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close()
        rejectListen(new Error('Could not bind OAuth callback port'))
        return
      }

      const result = new Promise<CallbackResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          closePending(new Error('Sign-in timed out. Try again.'))
        }, AUTH_TIMEOUT_MS)

        pending = {
          state,
          server,
          port: address.port,
          resolve,
          reject,
          timer,
          settled: false
        }
      })

      // Prevent unhandled rejection if caller aborts before awaiting.
      void result.catch(() => undefined)

      resolveListen({
        result,
        redirectUri: `http://127.0.0.1:${address.port}${CALLBACK_PATH}`,
        close: () => {
          clearTimeout(pending?.timer)
          try {
            server.close()
          } catch {
            // ignore
          }
          if (pending?.server === server) pending = null
        }
      })
    })
  })
}

function isWorkspaceScopeError(message: string): boolean {
  const lower = message.toLowerCase()
  return (
    lower.includes('workspace_scope') ||
    lower.includes('3p_login_workspace_scope_denied') ||
    lower.includes('only available to members of its workspace')
  )
}

function clearOrphanRegistration(): void {
  // Stubs without a successful credential email are leftovers from failed attempts.
  // Reusing them rebinds the browser flow to the wrong ChatGPT workspace.
  if (readCredential()) return
  const reg = readRegistration()
  if (reg && !reg.email) clearRegistration()
}

async function authorizeOnce(options?: {
  forceConsent?: boolean
  forceNewRegistration?: boolean
  /** In-memory client from a just-issued registration (invalid_grant recovery). */
  reuseClientId?: string
}): Promise<ChatGptCredentialRecord> {
  const hostId = getOrCreateHostId()
  const existingCred = readCredential()
  const registration = options?.forceNewRegistration ? null : readRegistration()
  const issuedClientId =
    options?.reuseClientId ||
    existingCred?.client_id ||
    (registration?.email ? registration.client_id : undefined)
  const isNewRegistration = !issuedClientId
  const clientId = issuedClientId ?? DYNAMIC_CLIENT_ID

  const state = randomValue()
  const nonce = randomValue()
  const verifier = randomValue()
  const challenge = createHash('sha256').update(verifier).digest('base64url')

  const listener = await listenForCallback(state)
  try {
    const authParams = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: listener.redirectUri,
      scope: SCOPES,
      resource: RESOURCE,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: challenge
    })
    authParams.set('ext_agent_host_id', hostId)
    if (isNewRegistration) {
      authParams.set('agent_name_hint', APP_NAME)
    } else if (registration?.email || existingCred?.email) {
      // Prefer login_hint only — keep ID tokens out of process/browser argv.
      authParams.set('login_hint', registration?.email || existingCred?.email || '')
    }
    if (options?.forceConsent) {
      authParams.set('prompt', 'consent')
    }

    const authUrl = `${AUTHORIZE_URL}?${authParams.toString()}`
    await shell.openExternal(authUrl)

    const callback = await listener.result

    let token: Awaited<ReturnType<typeof exchangeCode>>
    try {
      token = await exchangeCode({
        clientId: callback.clientId,
        code: callback.code,
        verifier,
        redirectUri: listener.redirectUri
      })
    } catch (err) {
      const code = (err as Error & { code?: string }).code
      if (code === 'invalid_grant') {
        // Keep issued client in memory for one immediate retry — do not persist
        // a workspace-bound registration until sign-in succeeds.
        const retry = new Error(
          'ChatGPT authorization code expired during exchange. Retrying with the issued app registration…'
        )
        ;(retry as Error & { code?: string; issuedClientId?: string }).code = 'invalid_grant_retry'
        ;(retry as Error & { issuedClientId?: string }).issuedClientId = callback.clientId
        throw retry
      }
      throw err
    }

    if (!token.access_token || !token.id_token) {
      throw new Error('Token response incomplete')
    }

    const identity = await verifyIdToken(token.id_token, callback.clientId, nonce)
    if (existingCred && !options?.forceNewRegistration && existingCred.subject !== identity.subject) {
      throw new Error('Signed-in account does not match the saved ChatGPT registration')
    }

    const scopes = parseScopes(token.scope)
    const grantedScopes = scopes.length ? scopes : parseScopes(callback.scope)
    const expiresIn = typeof token.expires_in === 'number' ? token.expires_in : 3600
    const record: ChatGptCredentialRecord = {
      email: identity.email,
      name: identity.name,
      issuer: ISSUER,
      subject: identity.subject,
      client_id: callback.clientId,
      ext_agent_host_id: hostId,
      id_token: token.id_token,
      access_token: token.access_token,
      refresh_token: token.refresh_token ?? existingCred?.refresh_token,
      token_type: token.token_type || 'Bearer',
      expires_at: Date.now() + expiresIn * 1000,
      scopes: grantedScopes,
      saved_at: new Date().toISOString()
    }
    writeCredential(record)
    return record
  } finally {
    listener.close()
  }
}

async function signInWithChatGptInternal(options?: {
  forceNewRegistration?: boolean
}): Promise<ChatGptConnectionInfo> {
  if (pending) {
    closePending(new Error('Another ChatGPT sign-in is already in progress'))
    await new Promise((r) => setTimeout(r, 50))
  }

  if (options?.forceNewRegistration) {
    resetChatGptRegistration()
  } else {
    clearOrphanRegistration()
  }

  const toInfo = (record: ChatGptCredentialRecord): ChatGptConnectionInfo => ({
    connected: true,
    planSharing: record.scopes.includes(SHARING_SCOPE),
    email: record.email,
    name: record.name
  })

  try {
    return toInfo(
      await authorizeOnce({ forceNewRegistration: options?.forceNewRegistration })
    )
  } catch (err) {
    const error = err as Error & { code?: string; issuedClientId?: string }
    // Official recovery: registration may succeed while the one-time code fails.
    if (error.code === 'invalid_grant_retry' && error.issuedClientId) {
      return toInfo(
        await authorizeOnce({
          forceConsent: true,
          reuseClientId: error.issuedClientId
        })
      )
    }
    // Issued client is bound to another ChatGPT workspace — register DocSpace fresh.
    if (isWorkspaceScopeError(error.message) || error.code === 'workspace_scope_denied') {
      resetChatGptRegistration()
      return toInfo(await authorizeOnce({ forceNewRegistration: true }))
    }
    throw err
  }
}

export async function signInWithChatGpt(options?: {
  /** Register a new OpenAI app client (use when switching ChatGPT account/workspace). */
  forceNewRegistration?: boolean
}): Promise<ChatGptConnectionInfo> {
  if (signInLock) return signInLock
  signInLock = signInWithChatGptInternal(options).finally(() => {
    signInLock = null
  })
  return signInLock
}

async function refreshAccessToken(record: ChatGptCredentialRecord): Promise<ChatGptCredentialRecord> {
  if (!record.refresh_token) {
    throw new Error('ChatGPT session expired. Sign in again.')
  }
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: record.client_id,
    refresh_token: record.refresh_token,
    resource: RESOURCE
  })
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json'
    },
    body
  })
  if (!res.ok) {
    clearCredential()
    const text = await res.text().catch(() => '')
    throw new Error(`ChatGPT token refresh failed (${res.status}). Sign in again. ${text}`)
  }
  const token = (await res.json()) as {
    access_token: string
    refresh_token?: string
    id_token?: string
    token_type?: string
    expires_in?: number
    scope?: string
  }
  if (!token.access_token) {
    clearCredential()
    throw new Error('ChatGPT token refresh returned no access token')
  }
  const scopes = token.scope ? parseScopes(token.scope) : record.scopes
  const expiresIn = typeof token.expires_in === 'number' ? token.expires_in : 3600
  const next: ChatGptCredentialRecord = {
    ...record,
    access_token: token.access_token,
    refresh_token: token.refresh_token ?? record.refresh_token,
    id_token: token.id_token ?? record.id_token,
    token_type: token.token_type || record.token_type,
    expires_at: Date.now() + expiresIn * 1000,
    scopes,
    saved_at: new Date().toISOString()
  }
  writeCredential(next)
  return next
}

export async function getValidAccessToken(): Promise<string> {
  const record = readCredential()
  if (!record) throw new Error('Sign in with ChatGPT to continue')
  if (!record.scopes.includes(SHARING_SCOPE)) {
    throw new Error(
      'ChatGPT plan usage is not enabled for DocSpace. Reconnect and allow plan usage, or manage it in ChatGPT settings.'
    )
  }
  if (record.expires_at - REFRESH_SKEW_MS > Date.now()) {
    return record.access_token
  }

  if (!refreshLock) {
    refreshLock = refreshAccessToken(record)
      .then((next) => next.access_token)
      .finally(() => {
        refreshLock = null
      })
  }
  return refreshLock
}

export async function signOutChatGpt(): Promise<void> {
  if (pending) {
    closePending(new Error('Sign-in cancelled'))
  }
  const record = readCredential()
  if (record?.refresh_token) {
    try {
      const body = new URLSearchParams({
        token: record.refresh_token,
        token_type_hint: 'refresh_token',
        client_id: record.client_id
      })
      await fetch(REVOKE_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body
      })
    } catch {
      // Local sign-out still proceeds; user can disconnect in ChatGPT settings.
    }
  }
  // Drop the issued client_id so the next sign-in can pick any account/workspace.
  resetChatGptRegistration()
}

/** Fully forget the issued app registration (next sign-in registers DocSpace again). */
export function resetChatGptRegistration(): void {
  clearCredential()
  clearRegistration()
}

export function openChatGptUsageSettings(): Promise<void> {
  return shell.openExternal('https://chatgpt.com/#settings/Usage').then(() => undefined)
}
