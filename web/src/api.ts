import { useIdentity, type WebRole } from './identity'

export interface AgentResponse {
  success: boolean
  message: string
  data: Record<string, unknown>
  routed_to?: string
}

export interface LoginSessionResponse {
  token: string
  user_id: string
  session_id: string
  role: WebRole
  display_name: string
  college: string
  issued_at: string
  expires_at: string
}

export type ChatMode = 'wellbeing' | 'academic_interview'
export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface ChatStreamResult { providerOnline: boolean; escalated: boolean }

function identityHeaders(): Record<string, string> {
  const { identity } = useIdentity()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-User-Id': identity.value.userId || 'demo-student',
    'X-Session-Id': identity.value.sessionId || 'web-session-001',
    'X-User-Role': identity.value.role,
  }
  if (identity.value.token) {
    headers.Authorization = `Bearer ${identity.value.token}`
  }
  return headers
}

/** Authenticate campus credentials and obtain a signed session token. */
export async function loginAccount(
  account: string,
  password: string,
  role: WebRole,
  remember = true,
): Promise<LoginSessionResponse> {
  return await requestJson<LoginSessionResponse>('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account, password, role, remember }),
  }, '身份认证服务暂时不可用')
}

/** Revoke the active session token on the server. */
export async function logoutAccount(): Promise<void> {
  const { identity } = useIdentity()
  if (!identity.value.token) return
  try {
    await fetch('/api/v1/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${identity.value.token}` },
    })
  } catch {
    // Clearing client state proceeds even if backend is temporarily unreachable.
  }
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = await response.json() as { detail?: unknown; message?: unknown }
    const detail = body.detail ?? body.message
    if (typeof detail === 'string' && detail.trim()) return detail
  } catch {
    // Non-JSON error bodies (proxy HTML, empty responses) fall through.
  }
  return fallback
}

/**
 * Fetch a JSON endpoint and fail loudly.
 *
 * Bare `fetch` plus `console.log` hides every backend fault from the user: a 500 or a
 * proxy HTML page leaves the screen blank with no hint. This helper raises an Error with
 * the backend's own `detail`/`message` text so callers can show it.
 */
export async function requestJson<T>(input: string, init: RequestInit = {}, fallback = '服务暂时不可用'): Promise<T> {
  const response = await fetch(input, init)
  if (!response.ok) throw new Error(await readErrorMessage(response, fallback))
  return await response.json() as T
}

/** Call a bounded backend Skill action through the development API bridge. */
export async function command(capability: string, action: string, text = '', payload: Record<string, unknown> = {}): Promise<AgentResponse> {
  const response = await fetch('/api/v1/commands', {
    method: 'POST',
    headers: identityHeaders(),
    body: JSON.stringify({ capability, action, text, payload }),
  })
  if (!response.ok) throw new Error(await readErrorMessage(response, '服务暂时不可用'))
  const result = await response.json() as AgentResponse
  if (!result.success) throw new Error(result.message || '操作未完成')
  return result
}

/** Load the current session's owner-only conversation history. */
export async function chatHistory(mode: ChatMode): Promise<ChatMessage[]> {
  const response = await fetch(`/api/v1/chat/history?mode=${encodeURIComponent(mode)}`, { headers: identityHeaders() })
  if (!response.ok) throw new Error(await readErrorMessage(response, '无法读取对话记录'))
  const result = await response.json() as { messages: ChatMessage[] }
  return result.messages.filter((item) => item.role !== ('system' as ChatMessage['role']))
}

/** Stream one AI turn through the backend safety gateway. */
export async function streamChat(
  mode: ChatMode,
  message: string,
  metadata: Record<string, string>,
  onToken: (token: string) => void,
): Promise<ChatStreamResult> {
  const response = await fetch('/api/v1/chat/stream', {
    method: 'POST',
    headers: identityHeaders(),
    body: JSON.stringify({ mode, message, metadata }),
  })
  if (!response.ok) throw new Error(await readErrorMessage(response, '对话服务暂时不可用'))
  if (!response.body) throw new Error('当前浏览器不支持流式对话')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let providerOnline = true
  let escalated = false
  while (true) {
    const { done, value } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    const events = buffer.split('\n\n')
    buffer = events.pop() ?? ''
    for (const event of events) {
      const line = event.split('\n').find((item) => item.startsWith('data: '))
      if (!line) continue
      try {
        const payload = JSON.parse(line.slice(6)) as { type: string; value?: string | boolean }
        if (payload.type === 'token' && typeof payload.value === 'string') onToken(payload.value)
        if (payload.type === 'provider_online') providerOnline = Boolean(payload.value)
        if (payload.type === 'escalated') escalated = Boolean(payload.value)
      } catch {
        // Skip malformed SSE frames instead of aborting the whole stream.
      }
    }
    if (done) break
  }
  return { providerOnline, escalated }
}

/** 一处规范化改动：前端要逐条展示，所以依据一起带回来。 */
export interface NormalizeChange {
  index: number
  category: string
  target: string
  before: string
  after: string
  basis: string
}

export interface NormalizeChecklistItem {
  item: string
  present: boolean
  note: string
}

export interface NormalizeResult {
  doc_type: string
  doc_type_name: string
  paragraphs: number
  text_chars: number
  total_changes: number
  by_category: Record<string, number>
  level_counts: Record<string, number>
  changes: NormalizeChange[]
  warnings: string[]
  checklist: NormalizeChecklistItem[]
  standard: string
  rule: string
  token: string
  filename: string
  expires_in: number
}

export interface NormalizeResponse {
  success: boolean
  message: string
  data: NormalizeResult
}

/**
 * 上传一份已经写好的公文，让后端按国标重排版式。
 *
 * 这里不能复用 `identityHeaders()`：它固定写死 `Content-Type: application/json`，
 * 而 multipart 必须让浏览器自己带 boundary，手写会直接 400。
 */
export async function uploadDocumentForNormalize(file: File, docType: string): Promise<NormalizeResponse> {
  const { identity } = useIdentity()
  const form = new FormData()
  form.append('file', file)
  form.append('doc_type', docType)
  const headers: Record<string, string> = {
    'X-User-Id': identity.value.userId || 'demo-student',
    'X-Session-Id': identity.value.sessionId || 'web-session-001',
    'X-User-Role': identity.value.role,
  }
  if (identity.value.token) {
    headers.Authorization = `Bearer ${identity.value.token}`
  }
  const response = await fetch('/api/v1/documents/normalize', {
    method: 'POST',
    headers,
    body: form,
  })
  if (!response.ok) throw new Error(await readErrorMessage(response, '这份文档没能改成功'))
  return await response.json() as NormalizeResponse
}

/** 评价聚合：统计各功能模块的用户反馈条目与有用率。 */
export interface FeedbackTarget {
  target: string
  target_name: string
  total: number
  helpful: number
  rate: number
}

export interface FeedbackSummary {
  total: number
  helpful: number
  rate: number
  by_target: FeedbackTarget[]
  recent_notes: string[]
  covered_targets: string[]
  available_targets: { id: string; name: string }[]
  note: string
}

export interface FeedbackAck {
  success: boolean
  message: string
  data: { record_id: string; target: string; target_name: string; helpful: boolean }
}

export async function submitFeedback(target: string, helpful: boolean, note = ''): Promise<FeedbackAck> {
  return await requestJson<FeedbackAck>('/api/v1/feedback', {
    method: 'POST',
    headers: identityHeaders(),
    body: JSON.stringify({ target, helpful, note }),
  }, '评价没发出去')
}

export async function feedbackSummary(): Promise<FeedbackSummary> {
  const response = await requestJson<{ success: boolean; data: FeedbackSummary }>(
    '/api/v1/feedback/summary',
    {},
    '暂时读不到评价',
  )
  return response.data
}

/** 规则依据：查询平台各业务规则对应的标准与制度出处。 */
export interface EvidenceItem {
  rule: string
  how: string
  source: string
  url: string
}

export interface EvidenceGroup {
  id: string
  title: string
  summary: string
  items: EvidenceItem[]
}

export interface EvidencePayload {
  groups: EvidenceGroup[]
  total: number
  note: string
}

export async function loadEvidence(): Promise<EvidencePayload> {
  const response = await requestJson<{ success: boolean; data: EvidencePayload }>(
    '/api/v1/evidence',
    {},
    '暂时读不到依据清单',
  )
  return response.data
}

/** 五育分布：把积分折算成德智体美劳，对应教育部要求的「全要素横向评价」。 */
export interface FiveDimension {
  id: string
  label: string
  note: string
  points: number
  share: number
}

export interface FiveDimensionSummary {
  user_id: string
  total: number
  dimensions: FiveDimension[]
  unclassified: number
  unclassified_share: number
  summary: string
  note: string
}

export async function loadFiveDimensions(userId: string): Promise<FiveDimensionSummary> {
  const response = await requestJson<{ success: boolean; data: FiveDimensionSummary }>(
    `/api/v1/points/user/${encodeURIComponent(userId)}/five-dimensions`,
    {},
    '暂时读不到五育分布',
  )
  return response.data
}

export interface CounselorSummaryPayload {
  operator: { user_id: string; role: string }
  alerts: Array<Record<string, unknown>>
  bookings: Array<Record<string, unknown>>
  wall_messages: Array<Record<string, unknown>>
  feedback: { total: number; helpful_rate?: number; recent?: Array<Record<string, unknown>> }
  privacy_boundary: string
}

export async function fetchCounselorSummary(): Promise<CounselorSummaryPayload> {
  const response = await requestJson<{ success: boolean; data: CounselorSummaryPayload }>(
    '/api/v1/admin/counselor-summary',
    { headers: identityHeaders() },
    '当前账号暂无辅导员工作台访问权限',
  )
  return response.data
}

export interface AdminOverviewPayload {
  operator: { user_id: string; role: string }
  accounts: Array<{ user_id: string; display_name: string; role: string; role_label: string; college: string }>
  pending_competitions: Array<Record<string, unknown>>
  exchange_products: Array<Record<string, unknown>>
  leaderboard: Array<Record<string, unknown>>
  feedback: { total: number; helpful_rate?: number; recent?: Array<Record<string, unknown>> }
  audit_events: Array<Record<string, unknown>>
  role_matrix: Array<{ role: string; label: string; entry_route: string; scope: string; capabilities: string }>
}

export async function fetchAdminOverview(): Promise<AdminOverviewPayload> {
  const response = await requestJson<{ success: boolean; data: AdminOverviewPayload }>(
    '/api/v1/admin/overview',
    { headers: identityHeaders() },
    '仅管理员可读取平台管理控制台数据',
  )
  return response.data
}

export async function awardCompetitionPoints(payload: {
  user_id: string
  user_name: string
  award_level: string
  competition_name: string
}): Promise<{ success: boolean; message?: string; data?: Record<string, unknown> }> {
  return await requestJson<{ success: boolean; message?: string; data?: Record<string, unknown> }>(
    '/api/v1/points/competition',
    {
      method: 'POST',
      headers: identityHeaders(),
      body: JSON.stringify(payload),
    },
    '积分发放失败，请确认已使用管理员账号登录',
  )
}
