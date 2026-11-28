import { computed, ref } from 'vue'

export type WebRole = 'student' | 'counselor' | 'administrator'

export interface CampusIdentity {
  token: string
  userId: string
  sessionId: string
  role: WebRole
  displayName: string
  college: string
  authenticated: boolean
}

const storageKey = 'zhq-campus-session'

const anonymousIdentity: CampusIdentity = {
  token: '',
  userId: '',
  sessionId: '',
  role: 'student',
  displayName: '',
  college: '山东师范大学',
  authenticated: false,
}

function readStoredSession(): CampusIdentity {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const raw = store.getItem(storageKey)
      if (!raw) continue
      const parsed = JSON.parse(raw) as Partial<CampusIdentity>
      if (parsed.authenticated && parsed.token && parsed.userId && parsed.sessionId) {
        return {
          ...anonymousIdentity,
          ...parsed,
          authenticated: true,
        }
      }
    } catch {
      // Ignore malformed storage entries and fall through to unauthenticated state.
    }
  }
  return { ...anonymousIdentity }
}

const identity = ref<CampusIdentity>(readStoredSession())

const roleNames: Record<WebRole, string> = {
  student: '学生端',
  counselor: '辅导员端',
  administrator: '管理端',
}

/** Reactive campus identity store backed by verified session tokens. */
export function useIdentity() {
  const isAuthenticated = computed(() => Boolean(identity.value.authenticated && identity.value.token))
  const label = computed(() => `${identity.value.displayName || '访客'} · ${roleNames[identity.value.role]}`)

  function setSession(next: Omit<CampusIdentity, 'authenticated'>, remember = true) {
    const full: CampusIdentity = { ...next, authenticated: true }
    identity.value = full
    try {
      sessionStorage.removeItem(storageKey)
      localStorage.removeItem(storageKey)
      const target = remember ? localStorage : sessionStorage
      target.setItem(storageKey, JSON.stringify(full))
    } catch {
      // Storage may be full or blocked; keep in-memory session active.
    }
  }

  function update(next: Partial<CampusIdentity>) {
    identity.value = { ...identity.value, ...next }
    if (!identity.value.authenticated) return
    try {
      const target = localStorage.getItem(storageKey) ? localStorage : sessionStorage
      target.setItem(storageKey, JSON.stringify(identity.value))
    } catch {
      // Keep in-memory state usable.
    }
  }

  function clearSession() {
    identity.value = { ...anonymousIdentity }
    try {
      sessionStorage.removeItem(storageKey)
      localStorage.removeItem(storageKey)
    } catch {
      // Ignore storage errors during logout.
    }
  }

  return { identity, isAuthenticated, label, setSession, update, clearSession }
}
