import type { AntigravityAccountState } from '../../shared/agent-accounts/antigravity/antigravity-account-types'
import {
  parseAntigravityNativeCredential,
  type AntigravityNativeCredential
} from './native-credential-codec'
import type { AntigravityKeychainRevision } from './native-macos-credentials'
import type {
  AntigravityAccountVault,
  StoredAntigravityAccount,
  VerifiedAntigravityLogin
} from './native-account-store'

/** Whether `current` is `account`'s login, refreshed or not. */
export function antigravityLoginMatches(
  account: StoredAntigravityAccount,
  current: AntigravityNativeCredential,
  parseCredential = parseAntigravityNativeCredential
): boolean {
  if (current.identity && account.subject) {
    return account.subject === current.identity.subject && account.authMethod === current.authMethod
  }
  // agy's token refresh stores no id_token but keeps the grant's refresh token.
  if (
    current.refreshToken &&
    account.authMethod === current.authMethod &&
    parseCredential(account.credentials).refreshToken === current.refreshToken
  ) {
    return true
  }
  return account.credentials === current.contents
}

export type AntigravityLoginView = Omit<VerifiedAntigravityLogin, 'fingerprint' | 'createdAt'>

/** A launch's restore failed. `holder`: the saved account agy's login holds, by evidence that is
 *  fresh and raised no dialog; null when there is none. */
export class AntigravityLaunchRestoreError extends Error {
  readonly holder: string | null
  constructor(cause: unknown, holder: string | null) {
    super(cause instanceof Error ? cause.message : String(cause), { cause })
    this.name = 'AntigravityLaunchRestoreError'
    this.holder = holder
  }
}

export type AntigravityKeychainRevisionRef =
  | string
  | Pick<AntigravityKeychainRevision, 'fingerprint' | 'createdAt'>

export function normalizeKeychainRevision(
  ref: AntigravityKeychainRevisionRef
): Pick<AntigravityKeychainRevision, 'fingerprint' | 'createdAt'> {
  return typeof ref === 'string' ? { fingerprint: ref } : ref
}

export function matchesKeychainRevision(
  stored: { fingerprint: string; createdAt?: string },
  revision: { fingerprint: string; createdAt?: string }
): boolean {
  return (
    stored.fingerprint === revision.fingerprint ||
    Boolean(stored.createdAt && revision.createdAt && stored.createdAt === revision.createdAt)
  )
}

export function stripStaleExpiresAt<T extends { expiresAt?: number }>(value: T): T {
  const next = { ...value }
  delete next.expiresAt
  return next
}

export function verifiedLoginEquals(
  cached: VerifiedAntigravityLogin | undefined,
  fingerprint: string,
  createdAt: string | undefined,
  next: AntigravityLoginView
): boolean {
  return (
    cached?.fingerprint === fingerprint &&
    cached.createdAt === createdAt &&
    cached.email === next.email &&
    cached.subject === next.subject &&
    cached.authMethod === next.authMethod &&
    cached.accountId === next.accountId &&
    cached.oauthGrant === next.oauthGrant &&
    cached.expiresAt === next.expiresAt &&
    cached.cannotRefresh === next.cannotRefresh &&
    cached.expiryRead === next.expiryRead
  )
}

/** `unread`: agy is signed in, but which account isn't known without reading its login. */
export function antigravityAccountState(
  vault: AntigravityAccountVault,
  login: AntigravityLoginView | 'unread' | null,
  restoresSelectionAtLaunch: boolean,
  now: number
): AntigravityAccountState {
  const known = login === 'unread' ? null : login
  const activeAccountId =
    known?.accountId && vault.accounts.some((entry) => entry.id === known.accountId)
      ? known.accountId
      : null
  return {
    accounts: vault.accounts.map((account) => {
      const {
        credentials: _credentials,
        usage: _usage,
        signedOutAt: _signedOutAt,
        ...summary
      } = account
      return summary
    }),
    activeAccountId,
    selectedAccountId: vault.selectedAccountId,
    ...(restoresSelectionAtLaunch ? { restoresSelectionAtLaunch: true as const } : {}),
    currentAccount:
      login === 'unread'
        ? { email: null, subject: null, authMethod: '', identityKnown: false, unread: true }
        : known
          ? {
              email: known.email,
              subject: known.subject,
              authMethod: known.authMethod,
              identityKnown: known.subject !== null,
              ...(known.expiresAt === undefined
                ? {}
                : known.expiresAt <= now
                  ? { expiredAt: known.expiresAt }
                  : { expiresIn: known.expiresAt - now }),
              ...(known.expiresAt !== undefined && known.cannotRefresh
                ? { cannotRefresh: true as const }
                : {})
            }
          : null
  }
}
