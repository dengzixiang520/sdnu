<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  PhArrowRight,
  PhArrowUpRight,
  PhBookOpenText,
  PhBooks,
  PhCalendarDots,
  PhChatsCircle,
  PhCheckCircle,
  PhCircle,
  PhClock,
  PhFileText,
  PhGraduationCap,
  PhHeart,
  PhListChecks,
  PhRocketLaunch,
  PhSparkle,
  PhStar,
} from '@phosphor-icons/vue'
import { command, feedbackSummary, requestJson } from '../api'
import type { FeedbackSummary } from '../api'
import { useIdentity } from '../identity'

const router = useRouter()
const { identity } = useIdentity()

const greeting = ref('需要聊聊、整理日程或准备复试，都可以从这里开始。')
const loading = ref(false)
const error = ref('')

const now = ref(new Date())
/** 只在跨天时更新：驾驶舱里所有「今天」的判断都挂在它上面，避免每秒重算整块。 */
const todayStamp = ref(new Date())
let timer: number | undefined

const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const weekDaysEn = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const months = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
const monthsEn = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** 课表 / 计划里的星期一律用中文「周一…周日」；顺序与后端 _WEEKDAYS 一致。 */
const WEEK_ORDER = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
/** 与 points_service.LEVELS 保持一致的等级阶梯。 */
const LEVEL_LADDER = [
  { name: '新手', min: 0 },
  { name: '入门', min: 100 },
  { name: '进阶', min: 300 },
  { name: '熟练', min: 500 },
  { name: '精通', min: 1000 },
  { name: '大师', min: 2000 },
]
const PLAN_STORAGE_KEY = 'zhq-study-plan-v2'

interface TimetableEvent {
  title: string
  starts_at?: string
  ends_at?: string
  location?: string
  day_of_week?: string
  teacher?: string
}

interface PointsUser {
  user_id?: string
  total_points?: number
  level?: string
  badges?: string[]
}

interface HappyShare {
  share_id?: string
  id?: string
  author_id?: string
  author_name?: string
  content: string
  cheer_count?: number
  created_at?: string
}

interface PlanTask { title?: string; minutes?: number; kind?: string }
interface PlanDay { day?: string; date?: string; focus?: string; minutes?: number; tasks?: PlanTask[] }
interface StudyPlan {
  week_start?: string
  week_end?: string
  total_minutes?: number
  summary?: string
  days?: PlanDay[]
  checkpoint?: string
}

// ---------------------------------------------------------------- 时间工具

function pad2(value: number): string {
  return value.toString().padStart(2, '0')
}

function formatTime(date: Date): string {
  const hours = date.getHours().toString().padStart(2, '0')
  const minutes = date.getMinutes().toString().padStart(2, '0')
  return `${hours}:${minutes}`
}

function formatDate(date: Date) {
  return {
    day: date.getDate().toString(),
    month: months[date.getMonth()],
    monthEn: monthsEn[date.getMonth()],
    weekDay: weekDays[date.getDay()],
    weekDayEn: weekDaysEn[date.getDay()],
    year: date.getFullYear().toString()
  }
}

/** 本地日期键：2026-11-14。用于「今天」的跨天判断与分享归属判断。 */
function isoDayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/** 学习计划里 day.date 的格式是 %m-%d（如 11-14），必须同格式才能对齐 done 的键。 */
function monthDayKey(date: Date): string {
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

/**
 * 从 "2026-09-01T10:10:00" 这类无时区字符串里直接抠时分。
 * 不用 new Date()：课表里 starts_at 的日期是历史锚点（全是 2026-09-01），
 * 一旦走时区换算就会把「周五」的课算到别的日子上。
 */
function clockParts(value?: string): { clock: string; minutes: number } {
  if (!value) return { clock: '', minutes: -1 }
  const matched = String(value).match(/(\d{1,2}):(\d{2})/)
  if (!matched) return { clock: '', minutes: -1 }
  const hours = Number(matched[1])
  const minutes = Number(matched[2])
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return { clock: '', minutes: -1 }
  return { clock: `${pad2(hours)}:${pad2(minutes)}`, minutes: hours * 60 + minutes }
}

/** 星期归一：'周一' / '星期一' / '礼拜一' / '1' 都能落到「周一…周日」。 */
function normalizeWeekday(raw?: string): string | null {
  if (raw === undefined || raw === null) return null
  const text = String(raw).trim()
  if (!text) return null
  if (/^[1-7]$/.test(text)) return WEEK_ORDER[Number(text) - 1]
  const unified = text.replace(/^(星期|礼拜)/, '周')
  return WEEK_ORDER.includes(unified) ? unified : null
}

function getGreeting(date: Date): string {
  const hour = date.getHours()
  if (hour < 6) return '夜深了，注意休息'
  if (hour < 9) return '早上好'
  if (hour < 12) return '上午好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  if (hour < 22) return '晚上好'
  return '夜深了，注意休息'
}

/** 传统十二时辰：给书案罗盘增添东方时间刻度 */
function getShichen(date: Date): string {
  const names = ['子时', '丑时', '寅时', '卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '戌时', '亥时']
  const idx = Math.floor(((date.getHours() + 1) % 24) / 2)
  return names[idx] ?? '午时'
}

/** 近似二十四节气韵脚 */
function getSolarSeason(date: Date): string {
  const m = date.getMonth() + 1
  const d = date.getDate()
  if (m === 1) return d < 20 ? '小寒 · 冬深' : '大寒 · 岁末'
  if (m === 2) return d < 19 ? '立春 · 初暖' : '雨水 · 润物'
  if (m === 3) return d < 21 ? '惊蛰 · 萌动' : '春分 · 昼平'
  if (m === 4) return d < 20 ? '清明 · 景明' : '谷雨 · 生百谷'
  if (m === 5) return d < 21 ? '立夏 · 清和' : '小满 · 初盈'
  if (m === 6) return d < 21 ? '芒种 · 耕读' : '夏至 · 日长'
  if (m === 7) return d < 23 ? '小暑 · 温风' : '大暑 · 蝉鸣'
  if (m === 8) return d < 23 ? '立秋 · 凉风' : '处暑 · 暑退'
  if (m === 9) return d < 23 ? '白露 · 清晨' : '秋分 · 丹桂'
  if (m === 10) return d < 23 ? '寒露 · 澄明' : '霜降 · 枫红'
  if (m === 11) return d < 22 ? '立冬 · 初寒' : '小雪 · 初冬'
  return d < 22 ? '大雪 · 静读' : '冬至 · 岁安'
}

const heroPointer = ref({ x: 0, y: 0 })
function onHeroPointerMove(event: PointerEvent) {
  const el = event.currentTarget as HTMLElement | null
  if (!el) return
  const rect = el.getBoundingClientRect()
  const nx = ((event.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2
  const ny = ((event.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2
  heroPointer.value = { x: Math.round(nx * 100) / 100, y: Math.round(ny * 100) / 100 }
}
function onHeroPointerLeave() {
  heroPointer.value = { x: 0, y: 0 }
}

const studioModules = [
  { path: '/wellbeing', numeral: '壹', en: 'CARE & CALM', icon: PhHeart, title: '暖心空间', detail: '心情天气打卡、环境白噪音、私密手记与辅导员寄语墙', tone: 'teal', featured: true },
  { path: '/dormitory', numeral: '贰', en: 'LIVING TOGETHER', icon: PhCalendarDots, title: '宿舍协同', detail: 'AI 课表解析、值日冲突换班、AA 记账与寝室美好相册', tone: 'jade', featured: true },
  { path: '/academic', numeral: '叁', en: 'STUDY STUDIO', icon: PhBookOpenText, title: '学习成长', detail: '3D 模拟复试、笔记整理、周计划与学业预警自检', tone: 'indigo', featured: false },
  { path: '/innovation', numeral: '肆', en: 'INNOVATION LAB', icon: PhRocketLaunch, title: '双创孵化', detail: '竞赛情报流、技能组队匹配与九要素申报大纲', tone: 'coral', featured: false },
  { path: '/documents', numeral: '伍', en: 'DOCUMENT CRAFT', icon: PhFileText, title: '文档工坊', detail: '公文要素提取、格式逐条规范化与 DOCX 成品导出', tone: 'gold', featured: false },
]

async function wakeGuide() {
  loading.value = true
  error.value = ''
  try {
    greeting.value = (await command('wellbeing', 'greeting')).message
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '无法连接后端服务'
  } finally {
    loading.value = false
  }
}

/* 成长导言：每次进来一句，按当前状态选方向（学习动力/情绪管理/目标设定/自我认知），按天换文案。
   只给情绪能量，不派任务；读不到就整条不显示，不影响其它块。 */
interface GrowthNote { note: string; tag: string; level: string; checked_today: boolean }
const growthNote = ref<GrowthNote | null>(null)

async function loadGrowthNote() {
  try {
    growthNote.value = (await command('wellbeing', 'growth_note')).data as unknown as GrowthNote
  } catch {
    growthNote.value = null
  }
}

/* 学生评价：赛题把「用户评分」写进评审维度，所以把真实收到的条数摊在第一屏。
   一条都没有时也照实说，不假装有数据。 */
const feedbackStats = ref<FeedbackSummary | null>(null)

async function loadFeedbackStats() {
  try {
    feedbackStats.value = await feedbackSummary()
  } catch {
    feedbackStats.value = null
  }
}

// ---------------------------------------------------------------- 今日锚点

const dayKey = computed(() => isoDayKey(todayStamp.value))
const todayWeekday = computed(() => weekDays[todayStamp.value.getDay()])
const todayMmDd = computed(() => monthDayKey(todayStamp.value))
const nowMinutes = computed(() => now.value.getHours() * 60 + now.value.getMinutes())

// ---------------------------------------------------------------- 数据源 1：今天课程

const courses = ref<TimetableEvent[]>([])
const coursesState = ref<'loading' | 'ready' | 'error'>('loading')

async function loadCourses() {
  try {
    const result = await requestJson<{ success?: boolean; events?: TimetableEvent[]; message?: string }>(
      '/api/v1/timetable/saved', {}, '课表读取失败')
    courses.value = Array.isArray(result?.events) ? result.events : []
    coursesState.value = 'ready'
  } catch {
    // 没导入过课表时后端也返回 200 + 空数组，走到这里就是真的读不到。
    courses.value = []
    coursesState.value = 'error'
  }
}

interface TodayCourse { title: string; clock: string; minutes: number; endMinutes: number; location: string }

/**
 * 只按 day_of_week 过滤。starts_at 里的日期是 2026-09-01 的历史锚点，
 * 用它推星期会把所有课都算到同一天，所以这里刻意不碰 new Date(starts_at)。
 */
const todayCourses = computed<TodayCourse[]>(() => {
  const weekday = todayWeekday.value
  const list: TodayCourse[] = []
  for (const event of courses.value) {
    if (!event || typeof event.title !== 'string' || !event.title.trim()) continue
    if (normalizeWeekday(event.day_of_week) !== weekday) continue
    const start = clockParts(event.starts_at)
    const end = clockParts(event.ends_at)
    list.push({
      title: event.title,
      clock: start.clock,
      minutes: start.minutes,
      endMinutes: end.minutes > start.minutes ? end.minutes : start.minutes + 45,
      location: typeof event.location === 'string' ? event.location : '',
    })
  }
  return list.sort((a, b) => a.minutes - b.minutes)
})

/** 一周有多少节有效课程：day_of_week 认不出来的一律不计，宁可少算也不按锚点日期瞎猜。 */
const weekCourseCount = computed(() => {
  let count = 0
  for (const event of courses.value) {
    if (!event || typeof event.title !== 'string' || !event.title.trim()) continue
    if (!normalizeWeekday(event.day_of_week)) continue
    count += 1
  }
  return count
})

// ---------------------------------------------------------------- 数据源 2：积分等级

const pointsUser = ref<PointsUser | null>(null)
const pointsState = ref<'loading' | 'ready' | 'error'>('loading')

async function loadPoints() {
  try {
    const userId = identity.value.userId || 'demo-student'
    const result = await requestJson<{ success?: boolean; data?: { user?: PointsUser | null } }>(
      `/api/v1/points/user/${encodeURIComponent(userId)}`, {}, '积分读取失败')
    pointsUser.value = result?.data?.user ?? null
    pointsState.value = 'ready'
  } catch {
    pointsUser.value = null
    pointsState.value = 'error'
  }
}

function levelOf(total: number) {
  let index = 0
  for (let cursor = 0; cursor < LEVEL_LADDER.length; cursor += 1) {
    if (total >= LEVEL_LADDER[cursor].min) index = cursor
  }
  return { current: LEVEL_LADDER[index], next: LEVEL_LADDER[index + 1] ?? null }
}

// ---------------------------------------------------------------- 数据源 3：本周计划（localStorage）

const planData = ref<StudyPlan | null>(null)
const doneMap = ref<Record<string, boolean>>({})
const planNotice = ref('')

function loadPlan() {
  planNotice.value = ''
  try {
    const raw = localStorage.getItem(PLAN_STORAGE_KEY)
    if (!raw) {
      planData.value = null
      doneMap.value = {}
      return
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      planData.value = null
      doneMap.value = {}
      return
    }
    const record = parsed as Record<string, unknown>
    const plan = record.plan
    planData.value = plan && typeof plan === 'object' && !Array.isArray(plan) ? (plan as StudyPlan) : null
    const storedDone = record.done
    doneMap.value = storedDone && typeof storedDone === 'object' && !Array.isArray(storedDone)
      ? { ...(storedDone as Record<string, boolean>) }
      : {}
  } catch {
    // 旧版本或损坏的缓存直接当作没有计划，不让整页崩掉。
    planData.value = null
    doneMap.value = {}
  }
}

/**
 * 只改 done 字段，其余（goal/hours/major/deadline/weak/plan）原样写回，
 * 这样学习计划页读到的结构与它自己 persist() 写出来的完全一致。
 */
function writeStoredDone(done: Record<string, boolean>): boolean {
  try {
    const raw = localStorage.getItem(PLAN_STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    const base = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? { ...(parsed as Record<string, unknown>) }
      : {}
    base.done = done
    localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(base))
    return true
  } catch {
    return false
  }
}

interface DashTask { key: string; title: string; minutes: number; done: boolean }

/** 今天那一格：先按日期精确命中，日期对不上再退回星期（兼容只存了 day 的旧计划）。 */
const todayPlanDay = computed<PlanDay | null>(() => {
  const days = planData.value?.days
  if (!Array.isArray(days) || !days.length) return null
  const byDate = days.find((day) => day && typeof day.date === 'string' && day.date === todayMmDd.value)
  if (byDate) return byDate
  return days.find((day) => day && normalizeWeekday(day.day) === todayWeekday.value) ?? null
})

const todayPlanTasks = computed<DashTask[]>(() => {
  const day = todayPlanDay.value
  const tasks = day?.tasks
  if (!day || !Array.isArray(tasks)) return []
  const date = typeof day.date === 'string' ? day.date : ''
  const list: DashTask[] = []
  for (const task of tasks) {
    if (!task || typeof task.title !== 'string' || !task.title.trim()) continue
    // 与 StudyPlan.vue 的 taskKey() 完全一致：`${day.date}|${task.title}`
    const key = `${date}|${task.title}`
    list.push({
      key,
      title: task.title,
      minutes: typeof task.minutes === 'number' ? task.minutes : 0,
      done: Boolean(doneMap.value[key]),
    })
  }
  return list
})

const todayTasks = computed(() => todayPlanTasks.value.slice(0, 3))
const todayDoneCount = computed(() => todayPlanTasks.value.filter((task) => task.done).length)

function toggleTask(key: string) {
  if (!key) return
  const next: Record<string, boolean> = { ...doneMap.value, [key]: !doneMap.value[key] }
  doneMap.value = next
  planNotice.value = writeStoredDone(next) ? '' : '浏览器存储写不进去，这次勾选只在本次会话有效。'
}

const planStats = computed<{ total: number; done: number; percent: number } | null>(() => {
  const days = planData.value?.days
  if (!Array.isArray(days) || !days.length) return null
  let total = 0
  let done = 0
  for (const day of days) {
    if (!day || !Array.isArray(day.tasks)) continue
    const date = typeof day.date === 'string' ? day.date : ''
    for (const task of day.tasks) {
      if (!task || typeof task.title !== 'string') continue
      total += 1
      if (doneMap.value[`${date}|${task.title}`]) done += 1
    }
  }
  if (!total) return null
  return { total, done, percent: Math.round((done / total) * 100) }
})

// ---------------------------------------------------------------- 数据源 4：美好记录

const shares = ref<HappyShare[]>([])
const sharePick = ref<HappyShare | null>(null)

async function loadShares() {
  try {
    const result = await command('wellbeing', 'happy_shares')
    const raw = result.data?.shares
    const list = Array.isArray(raw) ? (raw as HappyShare[]) : []
    const usable = list.filter((item) => item && typeof item.content === 'string' && item.content.trim())
    shares.value = usable
    sharePick.value = usable.length ? usable[Math.floor(Math.random() * usable.length)] : null
  } catch {
    // 分享墙是可选的锦上添花：读不到就整张卡不渲染，不占位、不报错。
    shares.value = []
    sharePick.value = null
  }
}

interface TodayShare extends HappyShare { clock: string; order: number }

const todayShares = computed<TodayShare[]>(() => {
  const list: TodayShare[] = []
  for (const share of shares.value) {
    if (!share || typeof share.content !== 'string') continue
    if (!share.created_at) continue
    const stamp = new Date(share.created_at)
    if (Number.isNaN(stamp.getTime())) continue
    if (isoDayKey(stamp) !== dayKey.value) continue
    list.push({ ...share, clock: formatTime(stamp), order: stamp.getHours() * 60 + stamp.getMinutes() })
  }
  return list.sort((a, b) => b.order - a.order)
})

// ---------------------------------------------------------------- 驾驶舱指标

const courseMetric = computed(() => {
  if (coursesState.value === 'error') {
    return { value: '—', unit: '', caption: '课表暂时读不到', empty: true }
  }
  if (coursesState.value === 'loading') {
    return { value: '—', unit: '', caption: '正在读今天的课表', empty: true }
  }
  const list = todayCourses.value
  const weekCount = weekCourseCount.value
  if (!list.length) {
    // 周末和空档日不该显示成「0 节」的灰卡，改报本周总量，信息量更大。
    return {
      value: String(weekCount),
      unit: '节',
      caption: weekCount ? `今天没课 · 本周共 ${weekCount} 节` : '课表里还没有课程',
      empty: weekCount === 0,
    }
  }
  const nowAt = nowMinutes.value
  const live = list.find((item) => item.minutes <= nowAt && item.endMinutes > nowAt)
  const next = list.find((item) => item.minutes >= nowAt)
  const focus = live ?? next ?? list[list.length - 1]
  const prefix = live ? '正在上' : next ? '下一节' : '最后一节'
  const where = focus.location ? ` · ${focus.location}` : ''
  const when = focus.clock ? ` ${focus.clock}` : ''
  return {
    value: String(weekCount),
    unit: '节',
    caption: `今天 ${list.length} 节 · ${prefix} ${focus.title}${when}${where}`,
    empty: false,
  }
})

const planMetric = computed(() => {
  const stats = planStats.value
  if (!stats) return { value: '—', unit: '', caption: '还没排本周计划', empty: true }
  return {
    value: `${stats.percent}%`,
    unit: '',
    caption: `${stats.done}/${stats.total} 项完成`,
    empty: false,
  }
})

const pointsMetric = computed(() => {
  if (pointsState.value === 'loading') {
    return { value: '—', unit: '', caption: '正在读积分', empty: true }
  }
  if (pointsState.value === 'error') {
    return { value: '—', unit: '', caption: '积分暂时读不到', empty: true }
  }
  const user = pointsUser.value
  if (!user) {
    // 后端对没有积分记录的用户返回 user: null；不要显示成 0 分。
    return { value: '—', unit: '', caption: '暂无积分记录，去积分中心看看', empty: true }
  }
  const total = Number(user.total_points ?? 0)
  const ladder = levelOf(total)
  const levelName = (user.level ?? '').trim() || ladder.current.name
  const caption = ladder.next
    ? `${levelName} · 距${ladder.next.name}还差 ${Math.max(0, ladder.next.min - total)} 分`
    : `${levelName} · 已经到顶了`
  return { value: total.toLocaleString('zh-CN'), unit: '分', caption, empty: false }
})

const shareMetric = computed(() => {
  const pick = sharePick.value
  if (!pick) return null
  const text = pick.content.trim().replace(/\s+/g, ' ')
  if (!text) return null
  const clipped = text.length > 20 ? `${text.slice(0, 20)}…` : text
  const author = (pick.author_name ?? '').trim() || '同学'
  const cheers = typeof pick.cheer_count === 'number' ? pick.cheer_count : 0
  return {
    value: clipped,
    caption: cheers > 0 ? `${author} · ${cheers} 次鼓励` : author,
  }
})

// ---------------------------------------------------------------- 今日动态轴

interface TimelineItem { id: string; time: string; text: string; kind: 'course' | 'share' | 'plan'; order: number }

const timeline = computed<TimelineItem[]>(() => {
  const items: TimelineItem[] = []

  // id 里带上序号：同一门课同一天可能有多条记录，重复 key 会让 Vue 报警。
  todayCourses.value.forEach((course, index) => {
    items.push({
      id: `course-${index}-${course.clock}-${course.title}`,
      time: course.clock || '今天',
      text: course.location ? `${course.title} · ${course.location}` : course.title,
      kind: 'course',
      order: course.minutes,
    })
  })

  todayShares.value.forEach((share, index) => {
    const content = share.content.trim().replace(/\s+/g, ' ')
    if (!content) return
    const clipped = content.length > 28 ? `${content.slice(0, 28)}…` : content
    const author = (share.author_name ?? '').trim() || '同学'
    const mine = Boolean(share.author_id) && share.author_id === identity.value.userId
    items.push({
      id: `share-${index}-${share.share_id ?? share.id ?? share.clock}`,
      time: share.clock,
      text: mine ? `你记录了：${clipped}` : `${author} 分享了：${clipped}`,
      kind: 'share',
      order: share.order,
    })
  })

  if (todayDoneCount.value > 0) {
    items.push({
      id: 'plan-today',
      time: '今日',
      text: `今天已完成 ${todayDoneCount.value} 项计划`,
      kind: 'plan',
      // 没有具体时刻的汇总条目固定排在最下面。
      order: -1,
    })
  }

  return items.sort((a, b) => b.order - a.order).slice(0, 5)
})

// ---------------------------------------------------------------- 生命周期

onMounted(() => {
  timer = window.setInterval(() => {
    const tick = new Date()
    now.value = tick
    // 跨天时刷新「今天」，驾驶舱会自己换到新的一天。
    if (isoDayKey(tick) !== isoDayKey(todayStamp.value)) todayStamp.value = tick
  }, 1000)

  // 五个数据源各自独立失败，互不阻塞：任何一块挂掉都只影响它自己那张卡。
  loadPlan()
  void loadCourses()
  void loadPoints()
  void loadShares()
  void loadGrowthNote()
  void loadFeedbackStats()
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <section class="folio-dashboard">
    <!-- ==================== 卷首开篇：去白卡，直接铺在齐鲁青绿洒金宣纸上 ==================== -->
    <header
      class="scroll-hero"
      @pointermove="onHeroPointerMove"
      @pointerleave="onHeroPointerLeave"
    >
      <div class="hero-editorial">
        <div class="hero-meta-row">
          <span class="hero-edition">{{ formatDate(now).year }} · 齐鲁书案</span>
          <i aria-hidden="true"></i>
          <span class="hero-college">{{ identity.college || '山东师范大学' }}</span>
          <span class="hero-season">{{ getSolarSeason(now) }}</span>
        </div>

        <div class="hero-title-lockup">
          <h1>
            {{ getGreeting(now) }}，<br />
            <em>{{ identity.displayName || '同学' }}</em>
          </h1>
          <span class="vermilion-seal" aria-hidden="true">齐鲁<br />同频</span>
        </div>

        <p class="hero-lead">
          心育陪伴、宿舍协同、学业成长、双创孵化与公文规范，在同一幅校园长卷上自然衔接。
          所见皆为真实操作记录，不虚构数据，也不擅自越界代劳。
        </p>

        <!-- 成长导言：融入卷首的竹青书签 -->
        <aside v-if="growthNote" class="epigraph-bookmark" :class="`is-${growthNote.level}`">
          <span class="epigraph-seal">{{ growthNote.tag }}</span>
          <p>{{ growthNote.note }}</p>
        </aside>
      </div>

      <!-- 右侧：齐鲁时辰罗盘（墨青鎏金动态罗盘 + 实时时钟 + 学生真实评价） -->
      <aside class="astrolabe-card" aria-label="今日时辰与学生评价">
        <!-- 动态几何罗盘背景（响应鼠标轻微视差） -->
        <svg
          class="astrolabe-svg"
          viewBox="0 0 260 260"
          aria-hidden="true"
          :style="{ transform: `translate3d(${heroPointer.x * 8}px, ${heroPointer.y * 6}px, 0)` }"
        >
          <g class="ring-slow" transform-origin="130 130">
            <circle cx="130" cy="130" r="112" fill="none" stroke="rgba(247,220,148,0.18)" stroke-width="1" stroke-dasharray="3 7" />
            <circle cx="130" cy="130" r="96" fill="none" stroke="rgba(247,220,148,0.12)" stroke-width="1" />
            <circle cx="130" cy="18" r="2.6" fill="#f7dc94" opacity="0.7" />
            <circle cx="242" cy="130" r="2" fill="#f7dc94" opacity="0.45" />
          </g>
          <g class="ring-reverse" transform-origin="130 130">
            <circle cx="130" cy="130" r="74" fill="none" stroke="rgba(169,212,200,0.16)" stroke-width="1" stroke-dasharray="14 8" />
            <line x1="130" y1="42" x2="130" y2="54" stroke="rgba(247,220,148,0.35)" stroke-width="1.2" />
            <line x1="130" y1="206" x2="130" y2="218" stroke="rgba(247,220,148,0.35)" stroke-width="1.2" />
            <line x1="42" y1="130" x2="54" y2="130" stroke="rgba(247,220,148,0.35)" stroke-width="1.2" />
            <line x1="206" y1="130" x2="218" y2="130" stroke="rgba(247,220,148,0.35)" stroke-width="1.2" />
          </g>
        </svg>

        <div class="astrolabe-header">
          <span class="shichen-pill">{{ getShichen(now) }} · {{ formatDate(now).weekDay }}</span>
          <span class="date-roman">{{ formatDate(now).monthEn }} {{ formatDate(now).day }}</span>
        </div>

        <div class="astrolabe-center">
          <div class="astrolabe-clock">{{ formatTime(now) }}</div>
          <div class="astrolabe-subdate">
            {{ formatDate(now).year }}年 {{ formatDate(now).month }}{{ formatDate(now).day }}日 · 弘德明志
          </div>
        </div>

        <div class="astrolabe-rule" aria-hidden="true"></div>

        <div v-if="feedbackStats" class="astrolabe-feedback">
          <div class="almanac-fb-head">
            <span class="almanac-fb-label"><PhChatsCircle :size="14" weight="duotone" /> 学生真实评价</span>
            <span v-if="feedbackStats.total" class="almanac-fb-rate">有用率 {{ feedbackStats.rate }}%</span>
          </div>
          <p v-if="feedbackStats.total" class="almanac-fb-copy">
            累计 <strong>{{ feedbackStats.total }}</strong> 条真实反馈<template v-if="feedbackStats.by_target.length"> · 聚焦「{{ feedbackStats.by_target[0].target_name }}」</template>
          </p>
          <p v-else class="almanac-fb-copy">
            在各模块结果下方点一次「有用」，这里即刻汇总真实评分。
          </p>
        </div>
        <div v-else class="astrolabe-feedback">
          <p class="almanac-fb-copy">三层记忆与安全网关常驻守护，切换任意模块即可延续上下文。</p>
        </div>
      </aside>
    </header>

    <!-- ==================== ① 半透明宣纸账页条（4 项实时脉搏） ==================== -->
    <section class="ledger-strip" aria-label="今日指标">
      <button type="button" class="ledger-cell is-course" :class="{ 'is-empty': courseMetric.empty }" @click="router.push('/dormitory')">
        <span class="ledger-label"><PhGraduationCap :size="15" weight="duotone" />本周课程</span>
        <span class="ledger-value">{{ courseMetric.value }}<em v-if="courseMetric.unit">{{ courseMetric.unit }}</em></span>
        <span class="ledger-caption">{{ courseMetric.caption }}</span>
      </button>

      <button type="button" class="ledger-cell is-plan" :class="{ 'is-empty': planMetric.empty }" @click="router.push('/academic/plan')">
        <span class="ledger-label"><PhListChecks :size="15" weight="duotone" />本周计划</span>
        <span class="ledger-value">{{ planMetric.value }}</span>
        <span class="ledger-caption">{{ planMetric.caption }}</span>
      </button>

      <button type="button" class="ledger-cell is-points" :class="{ 'is-empty': pointsMetric.empty }" @click="router.push('/points')">
        <span class="ledger-label"><PhStar :size="15" weight="duotone" />成长积分</span>
        <span class="ledger-value">{{ pointsMetric.value }}<em v-if="pointsMetric.unit">{{ pointsMetric.unit }}</em></span>
        <span class="ledger-caption">{{ pointsMetric.caption }}</span>
        <PhArrowRight class="ledger-arrow" :size="14" />
      </button>

      <button v-if="shareMetric" type="button" class="ledger-cell is-share" @click="router.push('/wellbeing')">
        <span class="ledger-label"><PhHeart :size="15" weight="duotone" />美好记录</span>
        <span class="ledger-value is-text">{{ shareMetric.value }}</span>
        <span class="ledger-caption">{{ shareMetric.caption }}</span>
        <PhArrowRight class="ledger-arrow" :size="14" />
      </button>
    </section>

    <!-- ==================== ② 五域策展廊（2+3 书卷典藏版式，含实时脉搏） ==================== -->
    <section class="studio-section" aria-label="平台五个模块">
      <header class="section-bar">
        <div class="section-bar-title">
          <span class="chapter-bar" aria-hidden="true"></span>
          <h2>五域工作台</h2>
          <span>一卷五域 · 按当下所需直接落笔</span>
        </div>
        <RouterLink to="/evidence" class="evidence-pill">
          <PhBooks :size="15" weight="duotone" />
          <span>每条规则的依据</span>
          <PhArrowUpRight :size="13" />
        </RouterLink>
      </header>

      <div class="studio-curated">
        <RouterLink
          v-for="mod in studioModules"
          :key="mod.path"
          :to="mod.path"
          :class="['folio-tile', `tone-${mod.tone}`, { 'is-featured': mod.featured }]"
        >
          <span class="tile-corner-ornament" aria-hidden="true"></span>
          <div class="tile-top">
            <span class="tile-numeral">{{ mod.numeral }}</span>
            <span class="tile-icon" aria-hidden="true">
              <component :is="mod.icon" :size="20" weight="duotone" />
            </span>
          </div>

          <div class="tile-content">
            <strong>{{ mod.title }}</strong>
            <small class="tile-en">{{ mod.en }}</small>
            <p>{{ mod.detail }}</p>
          </div>

          <footer class="tile-foot">
            <span class="tile-live">
              <template v-if="mod.path === '/wellbeing' && shareMetric">最新：{{ shareMetric.value }}</template>
              <template v-else-if="mod.path === '/dormitory'">{{ courseMetric.empty ? '支持课表截图与 AA 分摊' : `本周已排 ${courseMetric.value} 节课程` }}</template>
              <template v-else-if="mod.path === '/academic'">{{ planMetric.empty ? 'AI 复试 · 笔记 · 学业预警' : `本周计划 ${planMetric.value}` }}</template>
              <template v-else-if="mod.path === '/innovation'">竞赛库 · 组队 · 九要素大纲</template>
              <template v-else>格式校对 · 公文成品导出</template>
            </span>
            <em>进入 <PhArrowUpRight :size="13" /></em>
          </footer>
        </RouterLink>
      </div>
    </section>

    <!-- ==================== ③ 今日待办 + 今日动态（双页摊开） ==================== -->
    <section class="desk-spread">
      <article class="folio-panel dash-todo">
        <header class="folio-panel-head">
          <div class="folio-panel-title">
            <h3>今日待办</h3>
            <span class="folio-panel-meta">
              {{ todayWeekday }}
              <template v-if="todayPlanTasks.length"> · 已完成 {{ todayDoneCount }}/{{ todayPlanTasks.length }}</template>
            </span>
          </div>
          <button type="button" class="folio-link-btn" @click="router.push('/academic/plan')">
            周计划 <PhArrowRight :size="13" />
          </button>
        </header>

        <ul v-if="todayTasks.length" class="dash-task-list">
          <li v-for="task in todayTasks" :key="task.key">
            <button
              type="button"
              class="dash-check"
              :aria-pressed="task.done"
              :aria-label="task.done ? `取消完成：${task.title}` : `标记完成：${task.title}`"
              @click="toggleTask(task.key)"
            >
              <PhCheckCircle v-if="task.done" :size="20" weight="fill" />
              <PhCircle v-else :size="20" />
            </button>
            <span class="dash-task-title" :class="{ 'is-done': task.done }">{{ task.title }}</span>
            <em v-if="task.minutes > 0" class="dash-task-min">{{ task.minutes }}′</em>
          </li>
        </ul>

        <div v-else class="dash-empty">
          <PhCalendarDots :size="18" weight="duotone" />
          <span>{{ planData ? '今天这一格是空的，留点余地也挺好。' : '还没有排本周计划，先把大目标拆成一周。' }}</span>
          <button type="button" class="soft-button compact-btn" @click="router.push('/academic/plan')">
            去排计划 <PhArrowRight :size="13" />
          </button>
        </div>

        <p v-if="planNotice" class="dash-notice">{{ planNotice }}</p>
      </article>

      <article class="folio-panel dash-timeline">
        <header class="folio-panel-head">
          <div class="folio-panel-title">
            <h3>今日动态</h3>
            <span class="folio-panel-meta"><PhClock :size="12" weight="bold" /> 最近 {{ timeline.length }} 条</span>
          </div>
        </header>

        <ol v-if="timeline.length" class="dash-axis">
          <li v-for="item in timeline" :key="item.id" :class="`is-${item.kind}`">
            <time>{{ item.time }}</time>
            <p>{{ item.text }}</p>
          </li>
        </ol>
        <div v-else class="dash-empty">
          <PhSparkle :size="18" weight="duotone" />
          <span>今天的课程、打卡与美好分享会按时间汇聚在这里。</span>
        </div>
      </article>
    </section>

    <!-- ==================== ④ 暖心引导员控制台 + 平台运行脉络 ==================== -->
    <section class="desk-footer-spread">
      <article class="agent-folio">
        <div class="agent-folio-head">
          <span class="agent-badge"><i aria-hidden="true"></i> 暖心引导员 · Super Agent</span>
          <span class="agent-sub">本地安全网关守护</span>
        </div>
        <div class="agent-folio-body">
          <p class="agent-quote">{{ greeting }}</p>
          <p v-if="error" class="inline-error">{{ error }}</p>
        </div>
        <div class="agent-folio-actions">
          <button class="gold-action" type="button" :disabled="loading" @click="wakeGuide">
            {{ loading ? '连接中…' : '唤醒引导员' }}
          </button>
          <button class="ink-ghost-action" type="button" @click="router.push('/wellbeing')">
            进入暖心空间 <PhArrowRight :size="14" />
          </button>
        </div>
      </article>

      <aside class="folio-panel status-folio">
        <header class="folio-panel-head">
          <div class="folio-panel-title">
            <h3>运行脉络</h3>
            <span class="folio-panel-meta">6 项业务 Skill 已挂载</span>
          </div>
        </header>

        <dl class="status-ledger">
          <div>
            <dt>三层记忆</dt>
            <dd>SQLite 持久化 / 可切换</dd>
          </div>
          <div>
            <dt>安全隔离网关</dt>
            <dd class="is-ok">脱敏 · 防注入常驻</dd>
          </div>
          <div>
            <dt>身份认证</dt>
            <dd>本地签名会话 · 预留学校 SSO</dd>
          </div>
        </dl>

        <button class="soft-button status-cta" type="button" @click="router.push('/documents')">
          <span>前往文档工坊体验公文规范化</span>
          <PhArrowRight :size="14" />
        </button>
      </aside>
    </section>
  </section>
</template>

<style scoped>
.folio-dashboard {
  max-width: 1340px;
  margin: 0 auto;
  display: grid;
  gap: 24px;
  padding-bottom: 36px;
}

/* ==================== 卷首开篇（直接铺在齐鲁画卷上，不加厚重白框） ==================== */
.scroll-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.38fr) minmax(320px, 0.88fr);
  gap: 28px;
  align-items: center;
  padding: 16px 4px 6px;
}

.hero-editorial {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
}

.hero-meta-row {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  color: #48635e;
  margin-bottom: 14px;
}

.hero-meta-row i {
  width: 24px;
  height: 1px;
  background: rgba(23, 63, 67, 0.28);
}

.hero-season {
  padding: 2px 10px;
  border-radius: 999px;
  background: rgba(255, 253, 245, 0.72);
  border: 1px solid rgba(212, 164, 69, 0.42);
  color: #7d5717;
  font-family: var(--font-serif);
  font-size: 0.78rem;
  letter-spacing: 0.1em;
}

.hero-title-lockup {
  display: flex;
  align-items: flex-end;
  gap: 18px;
}

.hero-title-lockup h1 {
  margin: 0;
  font-family: var(--font-serif);
  font-size: clamp(2.45rem, 4.3vw, 3.85rem);
  font-weight: 500;
  line-height: 1.08;
  letter-spacing: 0.02em;
  color: #133539;
  text-shadow: 0 2px 18px rgba(255, 253, 245, 0.85);
}

.hero-title-lockup h1 em {
  font-style: normal;
  color: #2c7164;
}

/* 朱砂竖排印章：直接呼应中国传统书画题款 */
.vermilion-seal {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 40px;
  height: 44px;
  margin-bottom: 6px;
  border: 1.5px solid rgba(188, 66, 48, 0.78);
  border-radius: 6px;
  background: rgba(188, 66, 48, 0.08);
  color: #b53d2c;
  font-family: var(--font-serif);
  font-size: 0.76rem;
  font-weight: 700;
  line-height: 1.15;
  letter-spacing: 0.1em;
  text-align: center;
  box-shadow: inset 0 0 0 2px rgba(255, 253, 246, 0.7);
  transform: rotate(-3deg);
}

.hero-lead {
  margin: 16px 0 0;
  max-width: 52ch;
  color: #465d59;
  font-size: 0.95rem;
  line-height: 1.82;
}

/* 成长导言书签 */
.epigraph-bookmark {
  margin-top: 20px;
  padding: 12px 16px;
  display: inline-flex;
  align-items: baseline;
  gap: 10px;
  max-width: 100%;
  border-radius: 13px;
  background: rgba(255, 253, 246, 0.78);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(53, 123, 110, 0.22);
  box-shadow: 0 8px 20px -12px rgba(23, 63, 67, 0.16);
}

.epigraph-seal {
  flex: none;
  padding: 2px 10px;
  border-radius: 999px;
  background: rgba(53, 123, 110, 0.14);
  color: #1f574c;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.epigraph-bookmark p {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 0.98rem;
  line-height: 1.65;
  color: #20403c;
}

.epigraph-bookmark.is-yellow {
  background: rgba(255, 251, 238, 0.84);
  border-color: rgba(212, 164, 69, 0.36);
}

.epigraph-bookmark.is-yellow .epigraph-seal {
  background: rgba(212, 164, 69, 0.22);
  color: #7c5816;
}

.epigraph-bookmark.is-orange,
.epigraph-bookmark.is-red {
  background: rgba(255, 245, 242, 0.86);
  border-color: rgba(200, 82, 61, 0.28);
}

.epigraph-bookmark.is-orange .epigraph-seal,
.epigraph-bookmark.is-red .epigraph-seal {
  background: rgba(200, 82, 61, 0.16);
  color: #933223;
}

/* ==================== 右侧：齐鲁时辰罗盘（墨青鎏金动态仪） ==================== */
.astrolabe-card {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
  padding: 24px 26px 22px;
  border-radius: 20px;
  color: #f4faf7;
  background:
    radial-gradient(circle at 82% 24%, rgba(247, 220, 148, 0.14), transparent 52%),
    radial-gradient(circle at 14% 88%, rgba(57, 127, 114, 0.28), transparent 56%),
    linear-gradient(155deg, #1b4d51 0%, #153b3f 56%, #0f2b2e 100%);
  border: 1px solid rgba(247, 220, 148, 0.28);
  box-shadow:
    0 24px 48px -18px rgba(13, 39, 41, 0.48),
    inset 0 1px 0 rgba(247, 220, 148, 0.32);
  overflow: hidden;
}

.astrolabe-card::after {
  content: '';
  position: absolute;
  inset: 7px;
  border-radius: 14px;
  border: 1px solid rgba(247, 220, 148, 0.16);
  pointer-events: none;
}

.astrolabe-svg {
  position: absolute;
  right: -54px;
  top: -42px;
  width: 248px;
  height: 248px;
  pointer-events: none;
  transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.ring-slow {
  animation: astrolabe-spin 42s linear infinite;
}

.ring-reverse {
  animation: astrolabe-spin 64s linear infinite reverse;
}

@keyframes astrolabe-spin {
  to {
    transform: rotate(360deg);
  }
}

.astrolabe-header {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.shichen-pill {
  padding: 3px 11px;
  border-radius: 999px;
  background: rgba(247, 220, 148, 0.15);
  border: 1px solid rgba(247, 220, 148, 0.34);
  color: #f8e2a4;
  font-family: var(--font-serif);
  font-size: 0.8rem;
  letter-spacing: 0.12em;
}

.date-roman {
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: #9ec0b8;
}

.astrolabe-center {
  position: relative;
  z-index: 1;
  display: grid;
  gap: 4px;
  padding: 4px 0;
}

.astrolabe-clock {
  font-family: var(--font-sans);
  font-size: clamp(2.55rem, 3.6vw, 3.25rem);
  font-weight: 700;
  letter-spacing: 0.04em;
  line-height: 1;
  color: #fffef6;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 4px 18px rgba(8, 24, 26, 0.45);
}

.astrolabe-subdate {
  font-family: var(--font-serif);
  font-size: 0.88rem;
  letter-spacing: 0.1em;
  color: #c8dfd8;
}

.astrolabe-rule {
  position: relative;
  z-index: 1;
  height: 1px;
  background: linear-gradient(90deg, rgba(247, 220, 148, 0.38), rgba(247, 220, 148, 0.06));
}

.astrolabe-feedback {
  position: relative;
  z-index: 1;
  display: grid;
  gap: 5px;
}

.almanac-fb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.almanac-fb-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.74rem;
  font-weight: 600;
  color: #bcd6cf;
}

.almanac-fb-rate {
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(247, 220, 148, 0.18);
  border: 1px solid rgba(247, 220, 148, 0.34);
  color: #f8e2a4;
  font-size: 0.7rem;
  font-weight: 700;
}

.almanac-fb-copy {
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.6;
  color: #d7e7e2;
}

.almanac-fb-copy strong {
  color: #fffef9;
}

/* ==================== ① 半透明宣纸账页条 ==================== */
.ledger-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  background: rgba(255, 253, 246, 0.82);
  backdrop-filter: blur(3px);
  border: 1px solid rgba(23, 63, 67, 0.14);
  border-radius: 18px;
  box-shadow: var(--shadow-paper);
  overflow: hidden;
}

.ledger-cell {
  position: relative;
  display: grid;
  gap: 6px;
  align-content: start;
  padding: 18px 22px;
  text-align: left;
  color: var(--ink);
  background: transparent;
  border: 0;
  border-right: 1px solid rgba(23, 63, 67, 0.11);
  transition: background 0.18s ease;
}

.ledger-cell:last-child {
  border-right: 0;
}

.ledger-cell::before {
  content: '';
  position: absolute;
  top: 0;
  left: 18px;
  right: 18px;
  height: 2px;
  border-radius: 0 0 2px 2px;
  background: var(--green);
  transform: scaleX(0);
  transform-origin: left;
  transition: transform 0.24s ease;
}

.ledger-cell.is-course::before { background: #2c6d82; }
.ledger-cell.is-plan::before { background: var(--green); }
.ledger-cell.is-points::before { background: var(--gold); }
.ledger-cell.is-share::before { background: var(--coral); }

.ledger-cell:hover {
  background: rgba(255, 254, 249, 0.7);
}

.ledger-cell:hover::before {
  transform: scaleX(1);
}

.ledger-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 0.76rem;
  font-weight: 650;
  letter-spacing: 0.04em;
}

.ledger-value {
  display: block;
  color: var(--navy);
  font-size: 1.95rem;
  font-weight: 750;
  line-height: 1.1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}

.ledger-value em {
  margin-left: 3px;
  font-style: normal;
  font-size: 0.86rem;
  font-weight: 600;
  color: var(--muted);
}

.ledger-value.is-text {
  font-family: var(--font-serif);
  font-size: 1.04rem;
  font-weight: 500;
  line-height: 1.48;
  letter-spacing: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.ledger-cell.is-empty .ledger-value {
  color: #9fad9e;
}

.ledger-caption {
  color: var(--muted);
  font-size: 0.78rem;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.ledger-arrow {
  position: absolute;
  top: 18px;
  right: 18px;
  color: var(--muted);
  opacity: 0.45;
  transition: transform 0.16s ease, opacity 0.16s ease;
}

.ledger-cell:hover .ledger-arrow {
  opacity: 0.95;
  transform: translateX(3px);
}

/* ==================== ② 五域策展廊（2 + 3 典藏书页排版） ==================== */
.studio-section {
  display: grid;
  gap: 14px;
}

.section-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 0 2px;
}

.section-bar-title {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.chapter-bar {
  width: 28px;
  height: 3px;
  border-radius: 2px;
  background: linear-gradient(90deg, #b84836, #d4a445);
}

.section-bar-title h2 {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 1.42rem;
  font-weight: 500;
  color: var(--navy);
  letter-spacing: 0.06em;
}

.section-bar-title span {
  font-size: 0.8rem;
  color: var(--muted);
  letter-spacing: 0.04em;
}

.evidence-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 999px;
  background: rgba(255, 253, 246, 0.82);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(23, 63, 67, 0.22);
  color: var(--navy);
  font-size: 0.78rem;
  font-weight: 650;
  text-decoration: none;
  transition: background 0.16s ease, border-color 0.16s ease, transform 0.16s ease;
}

.evidence-pill:hover {
  background: var(--green-soft);
  border-color: var(--green);
  transform: translateY(-1px);
}

/* 6 列网格：前 2 张各占 3 列（宽版特色书页），后 3 张各占 2 列（典藏三栏） */
.studio-curated {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 16px;
}

.folio-tile {
  grid-column: span 2;
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
  padding: 22px 24px 18px;
  text-decoration: none;
  color: var(--ink);
  background: linear-gradient(172deg, rgba(255, 254, 248, 0.86) 0%, rgba(246, 242, 230, 0.8) 100%);
  backdrop-filter: blur(3px);
  border: 1px solid rgba(23, 63, 67, 0.15);
  border-radius: 16px;
  box-shadow: var(--shadow-paper);
  overflow: hidden;
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.22s ease, border-color 0.22s ease;
}

.folio-tile.is-featured {
  grid-column: span 3;
  padding: 24px 26px 20px;
}

.folio-tile.tone-teal {
  background: linear-gradient(168deg, rgba(247, 253, 250, 0.88) 0%, rgba(233, 244, 239, 0.8) 100%);
}

.folio-tile.tone-jade {
  background: linear-gradient(168deg, rgba(249, 252, 253, 0.88) 0%, rgba(234, 243, 246, 0.8) 100%);
}

/* 悬停时左侧升起一条朱砂/鎏金丝带 */
.folio-tile::after {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: linear-gradient(180deg, #b84836 0%, #d4a445 100%);
  transform: scaleY(0);
  transform-origin: top;
  transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.folio-tile:hover {
  transform: translateY(-4px);
  border-color: rgba(23, 63, 67, 0.3);
  box-shadow: var(--shadow-paper-hover);
}

.folio-tile:hover::after {
  transform: scaleY(1);
}

/* 右上角几何圆纹角饰 */
.tile-corner-ornament {
  position: absolute;
  top: 12px;
  right: 14px;
  width: 38px;
  height: 38px;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96' viewBox='0 0 96 96'%3E%3Cg fill='none' stroke='%23173f43' stroke-opacity='.34' stroke-width='1.3'%3E%3Ccircle cx='28' cy='28' r='12'/%3E%3Ccircle cx='68' cy='66' r='16'/%3E%3Ccircle cx='72' cy='22' r='4.5'/%3E%3C/g%3E%3Ccircle cx='22' cy='72' r='2.5' fill='%23d4a445' fill-opacity='.65'/%3E%3C/svg%3E") no-repeat center / contain;
  opacity: 0.45;
  pointer-events: none;
  transition: opacity 0.22s ease, transform 0.3s ease;
}

.folio-tile:hover .tile-corner-ornament {
  opacity: 0.85;
  transform: rotate(12deg);
}

.tile-top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.tile-numeral {
  font-family: var(--font-serif);
  font-size: 1.75rem;
  font-weight: 500;
  line-height: 1;
  color: rgba(23, 63, 67, 0.82);
}

.tile-icon {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 10px;
}

.tone-teal .tile-icon { background: rgba(53, 123, 110, 0.14); color: #205c51; }
.tone-jade .tile-icon { background: rgba(44, 109, 130, 0.14); color: #1f5569; }
.tone-indigo .tile-icon { background: rgba(45, 68, 107, 0.13); color: #2c436b; }
.tone-coral .tile-icon { background: rgba(200, 82, 61, 0.13); color: #a93f2e; }
.tone-gold .tile-icon { background: rgba(212, 164, 69, 0.18); color: #835c14; }

.tile-content {
  display: grid;
  gap: 4px;
}

.tile-content strong {
  font-family: var(--font-serif);
  font-size: 1.24rem;
  font-weight: 500;
  color: var(--navy);
  letter-spacing: 0.04em;
}

.tile-en {
  font-size: 0.65rem;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: #7c8d88;
}

.tile-content p {
  margin: 4px 0 0;
  font-size: 0.83rem;
  line-height: 1.65;
  color: #536662;
}

.tile-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 2px;
  padding-top: 12px;
  border-top: 1px dashed rgba(23, 63, 67, 0.18);
  font-size: 0.76rem;
}

.tile-live {
  color: #596d68;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-foot em {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-style: normal;
  font-weight: 700;
  color: #b54534;
}

.folio-tile:hover .tile-foot em {
  text-decoration: underline;
  text-underline-offset: 3px;
}

/* ==================== ③ 今日待办 + 今日动态 ==================== */
.desk-spread {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}

.folio-panel {
  padding: 20px 22px;
  background: rgba(255, 253, 246, 0.82);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(23, 63, 67, 0.14);
  border-radius: 18px;
  box-shadow: var(--shadow-paper);
}

.folio-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  margin-bottom: 14px;
  border-bottom: 1px dashed rgba(23, 63, 67, 0.16);
}

.folio-panel-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}

.folio-panel-title h3 {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 1.2rem;
  font-weight: 500;
  color: var(--navy);
}

.folio-panel-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.74rem;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.folio-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: rgba(255, 254, 249, 0.8);
  color: var(--navy);
  font-size: 0.74rem;
  font-weight: 600;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.folio-link-btn:hover {
  background: var(--green-soft);
  border-color: var(--green);
}

.dash-task-list {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dash-task-list li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 10px;
  transition: background 0.14s ease;
}

.dash-task-list li:hover {
  background: rgba(23, 63, 67, 0.045);
}

.dash-check {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  padding: 0;
  color: var(--green);
  background: transparent;
  border: 0;
  border-radius: 8px;
}

.dash-check:hover {
  background: var(--green-soft);
}

.dash-task-title {
  min-width: 0;
  color: var(--ink);
  font-size: 0.9rem;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.dash-task-title.is-done {
  color: #95a39f;
  text-decoration: line-through;
}

.dash-task-min {
  color: var(--muted);
  font-size: 0.74rem;
  font-style: normal;
  font-variant-numeric: tabular-nums;
}

.dash-empty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  color: var(--muted);
  font-size: 0.86rem;
  line-height: 1.6;
}

.dash-empty > span {
  flex: 1 1 12rem;
}

.compact-btn {
  min-height: 34px;
  padding: 6px 12px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.78rem;
}

.dash-notice {
  margin: 10px 0 0;
  color: var(--danger);
  font-size: 0.78rem;
}

/* 动态时间轴 */
.dash-axis {
  position: relative;
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0 0 0 18px;
  list-style: none;
}

.dash-axis::before {
  content: '';
  position: absolute;
  left: 4px;
  top: 6px;
  bottom: 6px;
  width: 1px;
  background: linear-gradient(rgba(23, 63, 67, 0.2), rgba(23, 63, 67, 0.03));
}

.dash-axis li {
  position: relative;
  display: grid;
  gap: 2px;
}

.dash-axis li::before {
  content: '';
  position: absolute;
  left: -17px;
  top: 6px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--green);
  box-shadow: 0 0 0 3px var(--paper);
}

.dash-axis li.is-course::before { background: #2c6d82; }
.dash-axis li.is-share::before { background: var(--gold); }
.dash-axis li.is-plan::before { background: var(--green); }

.dash-axis time {
  color: var(--muted);
  font-size: 0.72rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.dash-axis p {
  margin: 0;
  color: var(--ink);
  font-size: 0.86rem;
  line-height: 1.55;
}

/* ==================== ④ 底部双页：暖心引导员 + 运行脉络 ==================== */
.desk-footer-spread {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.9fr);
  gap: 18px;
}

.agent-folio {
  position: relative;
  padding: 24px 26px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 18px;
  border-radius: 18px;
  color: #f4faf7;
  background:
    radial-gradient(circle at 86% 20%, rgba(247, 220, 148, 0.13), transparent 46%),
    var(--surface-ink);
  border: 1px solid rgba(247, 220, 148, 0.24);
  box-shadow: var(--shadow-ink);
}

.agent-folio::after {
  content: '';
  position: absolute;
  inset: 7px;
  border-radius: 12px;
  border: 1px solid rgba(247, 220, 148, 0.14);
  pointer-events: none;
}

.agent-folio-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.agent-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.76rem;
  font-weight: 650;
  letter-spacing: 0.06em;
  color: var(--gold-soft);
}

.agent-badge i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #5bd09c;
  box-shadow: 0 0 0 4px rgba(91, 208, 156, 0.18);
}

.agent-sub {
  font-size: 0.72rem;
  color: #9ebcb5;
}

.agent-quote {
  margin: 0;
  max-width: 34ch;
  font-family: var(--font-serif);
  font-size: clamp(1.3rem, 2vw, 1.65rem);
  font-weight: 400;
  line-height: 1.55;
  color: #fffef9;
}

.agent-folio-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.gold-action {
  min-height: 40px;
  padding: 0 18px;
  border: 0;
  border-radius: 10px;
  background: linear-gradient(135deg, #faebb9 0%, #ecc774 100%);
  color: #143538;
  font-size: 0.86rem;
  font-weight: 700;
  box-shadow: 0 8px 18px -6px rgba(8, 22, 24, 0.45);
  transition: filter 0.16s ease, transform 0.14s ease;
}

.gold-action:hover:not(:disabled) {
  filter: brightness(1.05);
}

.gold-action:active:not(:disabled) {
  transform: translateY(1px);
}

.ink-ghost-action {
  min-height: 40px;
  padding: 0 16px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(255, 254, 248, 0.24);
  border-radius: 10px;
  background: rgba(255, 254, 248, 0.06);
  color: #f3faf7;
  font-size: 0.84rem;
  font-weight: 600;
  transition: background 0.16s ease, border-color 0.16s ease;
}

.ink-ghost-action:hover {
  background: rgba(255, 254, 248, 0.14);
  border-color: rgba(247, 220, 148, 0.45);
}

/* 运行脉络 */
.status-folio {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
}

.status-ledger {
  margin: 0;
  display: grid;
  gap: 2px;
}

.status-ledger > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 0;
  border-bottom: 1px solid var(--line);
  font-size: 0.84rem;
}

.status-ledger > div:last-child {
  border-bottom: 0;
}

.status-ledger dt {
  color: var(--muted);
}

.status-ledger dd {
  margin: 0;
  font-weight: 600;
  color: var(--ink);
  text-align: right;
}

.status-ledger dd.is-ok {
  color: #246a5c;
}

.status-cta {
  width: 100%;
  min-height: 40px;
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.82rem;
}

/* ==================== 响应式 ==================== */
@media (max-width: 1020px) {
  .scroll-hero,
  .desk-spread,
  .desk-footer-spread {
    grid-template-columns: 1fr;
  }

  .studio-curated {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .folio-tile,
  .folio-tile.is-featured {
    grid-column: span 1;
  }

  .ledger-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .ledger-cell {
    border-bottom: 1px solid rgba(23, 63, 67, 0.11);
  }
}

@media (max-width: 620px) {
  .studio-curated,
  .ledger-strip {
    grid-template-columns: 1fr;
  }

  .ledger-cell {
    border-right: 0;
  }

  .vermilion-seal {
    width: 34px;
    height: 38px;
    font-size: 0.68rem;
  }

  .folio-panel,
  .agent-folio,
  .astrolabe-card {
    padding: 18px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ring-slow,
  .ring-reverse {
    animation: none;
  }
}
</style>
