<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  PhArrowRight,
  PhEye,
  PhEyeSlash,
  PhIdentificationCard,
  PhLockKey,
  PhShieldCheck,
  PhSparkle,
} from '@phosphor-icons/vue'
import { loginAccount } from '../api'
import { useIdentity, type WebRole } from '../identity'
import SdnuEmblem3D from './SdnuEmblem3D.vue'

interface InkStamp {
  x: number
  y: number
  vx: number
  vy: number
  born: number
  seed: number
  rmax: number
}

const router = useRouter()
const route = useRoute()
const { setSession } = useIdentity()

const bookRef = ref<HTMLDivElement | null>(null)
const paperRef = ref<HTMLDivElement | null>(null)
const maskCanvasRef = ref<HTMLCanvasElement | null>(null)
const accountInputRef = ref<HTMLInputElement | null>(null)
const passwordInputRef = ref<HTMLInputElement | null>(null)

const role = ref<WebRole>('student')
const account = ref('202411900103')
const password = ref('sdnu2026')
const remember = ref(true)
const showPassword = ref(false)
const submitting = ref(false)
const accountError = ref('')
const passwordError = ref('')
const formNotice = ref('')
const formSuccess = ref('')

const pulseTick = ref(0)
const pointerX = ref(0)
const pointerY = ref(0)

const roleOptions: Array<{
  value: WebRole
  label: string
  hint: string
  sampleAccount: string
  samplePassword: string
  sampleOwner: string
}> = [
  {
    value: 'student',
    label: '学生',
    hint: '学号登录',
    sampleAccount: '202411900103',
    samplePassword: 'sdnu2026',
    sampleOwner: '林清川 · 信息科学与工程学院',
  },
  {
    value: 'counselor',
    label: '辅导员',
    hint: '工号登录',
    sampleAccount: 'T2024001',
    samplePassword: 'sdnu2026',
    sampleOwner: '陈知行 · 学生工作处',
  },
  {
    value: 'administrator',
    label: '管理员',
    hint: '管理账号',
    sampleAccount: 'ADMIN001',
    samplePassword: 'sdnu2026',
    sampleOwner: '平台管理员 · 信息化工作办公室',
  },
]

const activeRoleMeta = computed(
  () => roleOptions.find((item) => item.value === role.value) ?? roleOptions[0],
)

// Interactive book-page ink-bloom mask controller
let inkApi: {
  size: () => void
  ripple: (x: number, y: number, opts?: { count?: number; spread?: number; rmax?: number }) => void
  trail: (x: number, y: number) => void
  trailEnd: () => void
  dispose: () => void
} | null = null

function clientToCanvas(canvas: HTMLCanvasElement, clientX: number, clientY: number) {
  const rect = canvas.getBoundingClientRect()
  return {
    x: (clientX - rect.left) * (canvas.offsetWidth / Math.max(1, rect.width)),
    y: (clientY - rect.top) * (canvas.offsetHeight / Math.max(1, rect.height)),
  }
}

function createBookInkLayer(canvas: HTMLCanvasElement, host: HTMLDivElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const rStart = 12
  const lifetime = 1250
  const maxStamps = 220

  let w = 0
  let h = 0
  const stamps: InkStamp[] = []
  let running = false
  let rafId = 0

  function paintRicePaper() {
    if (!ctx) return
    ctx.globalCompositeOperation = 'source-over'
    ctx.clearRect(0, 0, w, h)

    // Warm Qilu rice-paper spread gradient (#fffef8 -> #f4f3ea)
    const grad = ctx.createLinearGradient(0, 0, w, h)
    grad.addColorStop(0, '#fffef8')
    grad.addColorStop(0.5, '#faf9f1')
    grad.addColorStop(1, '#f3f2e8')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)

    // Subtle stationery vertical margin hairlines on the reading desk spread
    ctx.strokeStyle = 'rgba(23, 63, 67, 0.045)'
    ctx.lineWidth = 1
    const step = 36
    for (let y = 44; y < h - 36; y += step) {
      ctx.beginPath()
      ctx.moveTo(28, y)
      ctx.lineTo(w - 28, y)
      ctx.stroke()
    }

    // Center spine valley shadow only in 2-page horizontal spread mode
    if (w >= 760) {
      const half = w / 2
      const spine = ctx.createLinearGradient(half - 54, 0, half + 54, 0)
      spine.addColorStop(0, 'rgba(23, 63, 67, 0)')
      spine.addColorStop(0.35, 'rgba(23, 63, 67, 0.08)')
      spine.addColorStop(0.5, 'rgba(13, 38, 41, 0.24)')
      spine.addColorStop(0.65, 'rgba(23, 63, 67, 0.08)')
      spine.addColorStop(1, 'rgba(23, 63, 67, 0)')
      ctx.fillStyle = spine
      ctx.fillRect(half - 54, 0, 108, h)
    }
  }

  function size() {
    if (!ctx) return
    w = host.clientWidth
    h = host.clientHeight
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    paintRicePaper()
  }

  function carveStamp(x: number, y: number, r: number, alpha: number, seed: number) {
    if (!ctx) return
    const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r)
    g.addColorStop(0, `rgba(0,0,0,${0.95 * alpha})`)
    g.addColorStop(0.52, `rgba(0,0,0,${0.86 * alpha})`)
    g.addColorStop(0.84, `rgba(0,0,0,${0.4 * alpha})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g

    ctx.beginPath()
    const segs = 36
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2
      const wobble =
        0.76 +
        0.14 * Math.sin(a * 3 + seed) +
        0.08 * Math.sin(a * 7 + seed * 1.7) +
        0.05 * Math.sin(a * 13 + seed * 0.8)
      const px = x + Math.cos(a) * r * wobble
      const py = y + Math.sin(a) * r * wobble
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
  }

  function loop() {
    if (!ctx) return
    const now = performance.now()
    paintRicePaper()
    ctx.globalCompositeOperation = 'destination-out'

    for (let i = stamps.length - 1; i >= 0; i--) {
      const s = stamps[i]
      const t = (now - s.born) / lifetime
      if (t >= 1) {
        stamps.splice(i, 1)
        continue
      }
      const ease = 1 - Math.pow(1 - t, 3)
      const r = rStart + (s.rmax - rStart) * ease
      const alpha = 1 - Math.pow(t, 1.55)
      const drift = ease * 30
      carveStamp(s.x + s.vx * drift, s.y + s.vy * drift, r, alpha, s.seed)
    }

    if (stamps.length) {
      rafId = requestAnimationFrame(loop)
    } else {
      running = false
    }
  }

  function start() {
    if (reduceMotion || running) return
    running = true
    rafId = requestAnimationFrame(loop)
  }

  function addStamp(x: number, y: number, opts?: { vx?: number; vy?: number; rmax?: number }) {
    if (stamps.length >= maxStamps) stamps.shift()
    stamps.push({
      x,
      y,
      vx: opts?.vx ?? 0,
      vy: opts?.vy ?? 0,
      born: performance.now(),
      seed: Math.random() * Math.PI * 2,
      rmax: (opts?.rmax ?? 175) * (0.85 + Math.random() * 0.3),
    })
  }

  function ripple(x: number, y: number, opts?: { count?: number; spread?: number; rmax?: number }) {
    const count = opts?.count ?? 7
    const spread = opts?.spread ?? 72
    const rmax = opts?.rmax ?? 180
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.55
      const d = spread * (0.18 + Math.random() * 0.85)
      addStamp(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.68, {
        vx: Math.cos(a) * 0.32,
        vy: Math.sin(a) * 0.28,
        rmax: rmax * (0.65 + Math.random() * 0.45),
      })
    }
    addStamp(x, y, { rmax: rmax * 1.05 })
    start()
  }

  let lastX: number | null = null
  let lastY: number | null = null

  function trail(x: number, y: number) {
    if (lastX !== null && lastY !== null) {
      const dx = x - lastX
      const dy = y - lastY
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 18))
      for (let i = 1; i <= steps; i++) {
        addStamp(lastX + (dx * i) / steps, lastY + (dy * i) / steps, { rmax: 112 })
      }
    } else {
      addStamp(x, y, { rmax: 112 })
    }
    lastX = x
    lastY = y
    start()
  }

  function trailEnd() {
    lastX = null
    lastY = null
  }

  const ro = new ResizeObserver(() => size())
  ro.observe(host)
  size()

  return {
    size,
    ripple,
    trail,
    trailEnd,
    dispose() {
      cancelAnimationFrame(rafId)
      ro.disconnect()
    },
  }
}

function rippleBehind(el: HTMLElement | null, opts?: { count?: number; spread?: number; rmax?: number }) {
  const canvas = maskCanvasRef.value
  if (!inkApi || !canvas || !el) return
  const r = el.getBoundingClientRect()
  const p = clientToCanvas(canvas, r.left + r.width / 2, r.top + r.height / 2)
  inkApi.ripple(p.x, p.y, opts)
}

function onBookPointerMove(e: PointerEvent) {
  const book = bookRef.value
  const canvas = maskCanvasRef.value
  if (book) {
    const r = book.getBoundingClientRect()
    pointerX.value = Math.max(-1, Math.min(1, ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1))
    pointerY.value = Math.max(-1, Math.min(1, ((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1))
  }
  if (e.pointerType !== 'touch' && inkApi && canvas) {
    const p = clientToCanvas(canvas, e.clientX, e.clientY)
    inkApi.trail(p.x, p.y)
  }
}

function onBookPointerLeave() {
  pointerX.value = 0
  pointerY.value = 0
  inkApi?.trailEnd()
}

function selectRole(next: WebRole) {
  role.value = next
  const meta = roleOptions.find((item) => item.value === next)
  if (meta) {
    account.value = meta.sampleAccount
    password.value = meta.samplePassword
  }
  accountError.value = ''
  passwordError.value = ''
  formNotice.value = ''
  pulseTick.value += 1
  rippleBehind(accountInputRef.value, { count: 8, spread: 80, rmax: 190 })
}

function onFieldInteract(target: 'account' | 'password', kind: 'focus' | 'input') {
  if (target === 'account') accountError.value = ''
  else passwordError.value = ''
  formNotice.value = ''
  pulseTick.value += 1
  const el = target === 'account' ? accountInputRef.value : passwordInputRef.value
  rippleBehind(el, kind === 'focus' ? { count: 9, spread: 86, rmax: 185 } : { count: 6, spread: 72, rmax: 170 })
}

function fillQuickSample() {
  const meta = activeRoleMeta.value
  account.value = meta.sampleAccount
  password.value = meta.samplePassword
  accountError.value = ''
  passwordError.value = ''
  formNotice.value = ''
  pulseTick.value += 1
  rippleBehind(accountInputRef.value, { count: 8, spread: 80, rmax: 185 })
}

async function handleSubmit() {
  accountError.value = ''
  passwordError.value = ''
  formNotice.value = ''
  formSuccess.value = ''

  const acc = account.value.trim()
  const pwd = password.value

  let valid = true
  if (!acc) {
    accountError.value = '请输入学号或工号'
    valid = false
  } else if (acc.length < 3) {
    accountError.value = '账号长度不少于 3 位'
    valid = false
  }

  if (!pwd) {
    passwordError.value = '请输入登录密码'
    valid = false
  } else if (pwd.length < 6) {
    passwordError.value = '密码长度不少于 6 位'
    valid = false
  }

  if (!valid) {
    rippleBehind(accountInputRef.value, { count: 6, spread: 90, rmax: 150 })
    return
  }

  submitting.value = true
  try {
    const session = await loginAccount(acc, pwd, role.value, remember.value)
    setSession(
      {
        token: session.token,
        userId: session.user_id,
        sessionId: session.session_id,
        role: session.role,
        displayName: session.display_name,
        college: session.college,
      },
      remember.value,
    )
    formSuccess.value = `验证通过，欢迎回到齐鲁校园阅读桌，${session.display_name}`
    pulseTick.value += 2

    const paper = paperRef.value
    if (inkApi && paper) {
      const cols = 4
      const rows = 3
      for (let x = 1; x <= cols; x++) {
        for (let y = 1; y <= rows; y++) {
          inkApi.ripple((paper.clientWidth * x) / (cols + 1), (paper.clientHeight * y) / (rows + 1), {
            count: 7,
            spread: 145,
            rmax: 235,
          })
        }
      }
    }

    const roleHome =
      session.role === 'administrator'
        ? '/admin'
        : session.role === 'counselor'
          ? '/counselor'
          : '/'
    const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
      ? route.query.redirect
      : roleHome
    setTimeout(() => {
      router.replace(redirect)
    }, 680)
  } catch (err) {
    formNotice.value = err instanceof Error ? err.message : '登录未能完成，请检查网络或服务状态'
    rippleBehind(passwordInputRef.value, { count: 6, spread: 80, rmax: 155 })
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  const canvas = maskCanvasRef.value
  const paper = paperRef.value
  if (canvas && paper) {
    inkApi = createBookInkLayer(canvas, paper)
    // Gentle opening ink breath near the left emblem corner so users immediately sense the living paper
    setTimeout(() => {
      if (!inkApi || !paper) return
      inkApi.ripple(paper.clientWidth * 0.24, paper.clientHeight * 0.78, {
        count: 5,
        spread: 64,
        rmax: 155,
      })
    }, 320)
  }
})

onBeforeUnmount(() => {
  inkApi?.dispose()
  inkApi = null
})
</script>

<template>
  <section class="desk-hero" aria-label="山东师范大学智汇齐鲁登录入口">
    <div class="desk-surface" aria-hidden="true"></div>

    <main class="book-stage">
      <div
        ref="bookRef"
        class="open-book"
        @pointermove="onBookPointerMove"
        @pointerleave="onBookPointerLeave"
      >
        <!-- Book-spine deep teal hardcover binding -->
        <div class="book-hardcover" aria-hidden="true"></div>
        <!-- Silk bookmark ribbon peeking out beneath the center spine -->
        <div class="book-ribbon" aria-hidden="true"></div>
        <div class="book-ground-shadow" aria-hidden="true"></div>

        <!-- Spread paper sheet -->
        <div ref="paperRef" class="book-spread">
          <!-- Hidden Qilu ink-wash landscape revealed through canvas ink bloom -->
          <div class="book-under-scene" aria-hidden="true"></div>
          <!-- Living rice-paper & ink-bloom mask layer -->
          <canvas ref="maskCanvasRef" class="book-ink-mask" aria-hidden="true"></canvas>

          <!-- ================= Left Page: 山东师范大学立体校徽 ================= -->
          <section class="spread-page spread-page--left" aria-label="山东师范大学校徽展示">
            <header class="folio-header">
              <span class="folio-tag">SDNU · 1950</span>
              <span class="folio-divider" aria-hidden="true"></span>
              <span class="folio-school">山东师范大学</span>
            </header>

            <div class="emblem-showcase">
              <SdnuEmblem3D
                :pulse-tick="pulseTick"
                :pointer-x="pointerX"
                :pointer-y="pointerY"
              />
            </div>

            <footer class="folio-inscription">
              <p class="motto-line">弘德明志 · 博学笃行</p>
              <h1 class="platform-brand">智汇齐鲁 · 全域同频</h1>
              <p class="platform-sub">智汇齐鲁全域同频智慧校园服务平台 V1.0</p>
              <span class="emblem-hint">
                <PhSparkle :size="14" weight="duotone" />
                拖动校徽可立体旋转 · 移动笔触晕开齐鲁水墨
              </span>
            </footer>
          </section>

          <!-- ================= Right Page: 统一身份登录 ================= -->
          <section class="spread-page spread-page--right" aria-label="校园账号登录">
            <div class="auth-folio">
              <div class="auth-heading">
                <span class="auth-kicker">UNIFIED CAMPUS ACCESS</span>
                <h2>校园身份登录</h2>
                <p>选择身份并核验学号或工号，进入对应权限的工作台</p>
              </div>

              <!-- Role selector tabs -->
              <div class="role-tabs" role="tablist" aria-label="登录身份角色">
                <button
                  v-for="item in roleOptions"
                  :key="item.value"
                  type="button"
                  role="tab"
                  class="role-tab"
                  :class="{ active: role === item.value }"
                  :aria-selected="role === item.value"
                  @click="selectRole(item.value)"
                >
                  <strong>{{ item.label }}</strong>
                  <small>{{ item.hint }}</small>
                </button>
              </div>

              <form class="auth-form" novalidate @submit.prevent="handleSubmit">
                <label class="auth-field" :class="{ 'is-error': accountError }">
                  <span class="auth-label">
                    <PhIdentificationCard :size="15" weight="duotone" />
                    {{ role === 'student' ? '学号' : role === 'counselor' ? '辅导员工号' : '管理员账号' }}
                  </span>
                  <input
                    ref="accountInputRef"
                    v-model="account"
                    class="auth-input"
                    type="text"
                    autocomplete="username"
                    :placeholder="`请输入${activeRoleMeta.hint}（如 ${activeRoleMeta.sampleAccount}）`"
                    @focus="onFieldInteract('account', 'focus')"
                    @input="onFieldInteract('account', 'input')"
                  />
                  <span class="auth-error">{{ accountError }}</span>
                </label>

                <label class="auth-field" :class="{ 'is-error': passwordError }">
                  <span class="auth-label">
                    <PhLockKey :size="15" weight="duotone" />
                    登录密码
                  </span>
                  <div class="password-box">
                    <input
                      ref="passwordInputRef"
                      v-model="password"
                      class="auth-input"
                      :type="showPassword ? 'text' : 'password'"
                      autocomplete="current-password"
                      placeholder="请输入 6 位以上登录密码"
                      @focus="onFieldInteract('password', 'focus')"
                      @input="onFieldInteract('password', 'input')"
                    />
                    <button
                      type="button"
                      class="password-toggle"
                      :aria-label="showPassword ? '隐藏密码' : '显示密码'"
                      @click="showPassword = !showPassword"
                    >
                      <PhEyeSlash v-if="showPassword" :size="18" />
                      <PhEye v-else :size="18" />
                    </button>
                  </div>
                  <span class="auth-error">{{ passwordError }}</span>
                </label>

                <div class="auth-meta-row">
                  <label class="remember-check">
                    <input v-model="remember" type="checkbox" />
                    <span>7 天内保持登录</span>
                  </label>
                  <button type="button" class="quick-fill-btn" @click="fillQuickSample">
                    重置为默认{{ activeRoleMeta.label }}账号
                  </button>
                </div>

                <p v-if="formNotice" class="auth-alert auth-alert--error" role="alert">{{ formNotice }}</p>
                <p v-if="formSuccess" class="auth-alert auth-alert--ok" role="status">{{ formSuccess }}</p>

                <button class="auth-submit" type="submit" :disabled="submitting">
                  <span>{{ submitting ? '正在核验身份…' : '登 录 进 入 工 作 台' }}</span>
                  <PhArrowRight :size="18" weight="bold" />
                </button>
              </form>

              <div class="account-guide">
                <div class="guide-row">
                  <PhShieldCheck :size="16" weight="duotone" />
                  <span>默认账号：<strong>{{ activeRoleMeta.sampleOwner }}</strong> · 密码 <code>sdnu2026</code></span>
                </div>
                <small>安全隔离网关校验令牌 · 多角色数据最小必要隔离</small>
              </div>
            </div>
          </section>

          <!-- Center book-spine crease -->
          <div class="book-spine-groove" aria-hidden="true"></div>
        </div>

        <!-- Crisp paper-thickness highlight along the top & bottom V-notches -->
        <svg class="book-notch-lines" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          <path
            d="M382 0 C430 0 470 4 500 22 C530 4 570 0 618 0"
            fill="none"
            stroke="rgba(255, 254, 248, 0.92)"
            stroke-width="1.3"
            vector-effect="non-scaling-stroke"
          />
          <path
            d="M382 1000 C430 1000 470 996 500 978 C530 996 570 1000 618 1000"
            fill="none"
            stroke="rgba(255, 254, 248, 0.88)"
            stroke-width="1.3"
            vector-effect="non-scaling-stroke"
          />
          <path
            d="M382 -2.5 C430 -2.5 470 1.5 500 19.5 C530 1.5 570 -2.5 618 -2.5"
            fill="none"
            stroke="rgba(16, 46, 49, 0.36)"
            stroke-width="1"
            vector-effect="non-scaling-stroke"
          />
          <path
            d="M382 1002.5 C430 1002.5 470 998.5 500 980.5 C530 998.5 570 1002.5 618 1002.5"
            fill="none"
            stroke="rgba(16, 46, 49, 0.36)"
            stroke-width="1"
            vector-effect="non-scaling-stroke"
          />
        </svg>
      </div>
    </main>
  </section>
</template>

<style scoped>
.desk-hero {
  --book-paper-mask: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%201000%201000'%20preserveAspectRatio='none'%3E%3Cpath%20d='M0%200%20H382%20C430%200%20470%204%20500%2022%20C530%204%20570%200%20618%200%20H1000%20V1000%20H618%20C570%201000%20530%20996%20500%20978%20C470%20996%20430%201000%20382%201000%20H0%20Z'%20fill='%23000'/%3E%3C/svg%3E");
  --book-cover-mask: url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%201000%201000'%20preserveAspectRatio='none'%3E%3Cpath%20d='M0%200%20H368%20C426%200%20474%203%20500%2012%20C526%203%20574%200%20632%200%20H1000%20V1000%20H632%20C574%201000%20526%20997%20500%20988%20C474%20997%20426%201000%20368%201000%20H0%20Z'%20fill='%23000'/%3E%3C/svg%3E");

  position: relative;
  width: 100%;
  min-height: 100dvh;
  overflow: hidden;
  isolation: isolate;
  background: #e9eee6;
  color: #172b2a;
}

/* Qilu reading desk backdrop */
.desk-surface {
  position: absolute;
  inset: 0;
  z-index: 0;
  background:
    radial-gradient(circle at 18% 18%, rgba(214, 168, 73, 0.14), transparent 34%),
    radial-gradient(circle at 84% 80%, rgba(23, 63, 67, 0.13), transparent 38%),
    radial-gradient(circle at 50% 50%, rgba(255, 254, 248, 0.55), transparent 70%),
    linear-gradient(155deg, #eef2eb 0%, #e4ece6 52%, #dce7e1 100%);
}

.desk-surface::after {
  content: '';
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(23, 63, 67, 0.06) 1px, transparent 1px);
  background-size: 28px 28px;
  opacity: 0.55;
}

.book-stage {
  position: relative;
  z-index: 2;
  min-height: 100dvh;
  padding: 28px 24px 44px;
  display: grid;
  place-items: center;
}

.open-book {
  position: relative;
  width: min(1180px, 90vw);
  height: min(700px, 84vh);
  min-height: 590px;
}

/* Deep Qilu Book-Spine Teal hardcover binding with antique-gold edge trim */
.book-hardcover {
  position: absolute;
  inset: -14px;
  border-radius: 15px;
  background:
    repeating-linear-gradient(118deg, rgba(255, 255, 255, 0.04) 0 2px, rgba(8, 26, 28, 0.08) 2px 5px),
    linear-gradient(160deg, #1e4f54 0%, #173f43 48%, #0f2c2f 100%);
  box-shadow:
    0 28px 54px rgba(17, 46, 49, 0.28),
    0 8px 18px rgba(17, 46, 49, 0.18),
    inset 0 1px 0 rgba(247, 220, 148, 0.35);
  -webkit-mask-image: var(--book-cover-mask);
  mask-image: var(--book-cover-mask);
  -webkit-mask-size: 100% 100%;
  mask-size: 100% 100%;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
}

.book-hardcover::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 15px;
  background:
    radial-gradient(170px 38px at 50% 2px, rgba(6, 20, 22, 0.52), rgba(6, 20, 22, 0) 78%),
    radial-gradient(170px 38px at 50% calc(100% - 2px), rgba(6, 20, 22, 0.56), rgba(6, 20, 22, 0) 78%);
  pointer-events: none;
}

.book-hardcover::after {
  content: '';
  position: absolute;
  inset: 5px;
  border-radius: 10px;
  border-left: 1.5px solid rgba(247, 220, 148, 0.36);
  border-right: 1.5px solid rgba(247, 220, 148, 0.36);
}

/* Crimson-coral silk bookmark ribbon extending below the book spine */
.book-ribbon {
  position: absolute;
  left: 50%;
  bottom: -44px;
  width: 24px;
  height: 46px;
  transform: translateX(-50%);
  z-index: 1;
  background: linear-gradient(180deg, #b84836 0%, #d8614d 68%, #c6513e 100%);
  clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 74%, 0 100%);
  box-shadow: 0 8px 14px rgba(155, 55, 40, 0.28);
}

.book-ground-shadow {
  position: absolute;
  left: 4%;
  right: 4%;
  bottom: -56px;
  height: 68px;
  border-radius: 50%;
  background: radial-gradient(ellipse at center, rgba(23, 63, 67, 0.28), rgba(23, 63, 67, 0) 74%);
  filter: blur(18px);
}

/* Open paper spread with curved center V-notches */
.book-spread {
  position: relative;
  z-index: 2;
  width: 100%;
  height: 100%;
  display: flex;
  border-radius: 8px;
  overflow: hidden;
  background: #fffef8;
  -webkit-mask-image: var(--book-paper-mask);
  mask-image: var(--book-paper-mask);
  -webkit-mask-size: 100% 100%;
  mask-size: 100% 100%;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  box-shadow:
    0 0 0 1px rgba(23, 63, 67, 0.14),
    inset 0 14px 22px -16px rgba(23, 63, 67, 0.16),
    inset 0 -16px 24px -16px rgba(23, 63, 67, 0.14);
}

.book-spread::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 4;
  pointer-events: none;
  background:
    radial-gradient(230px 26px at 50% 0, rgba(16, 46, 49, 0.22), rgba(16, 46, 49, 0) 72%),
    radial-gradient(230px 26px at 50% 100%, rgba(16, 46, 49, 0.2), rgba(16, 46, 49, 0) 72%);
}

.book-under-scene {
  position: absolute;
  inset: 0;
  z-index: 1;
  border-radius: 8px;
  background-image: url('/login/qilu-campus-scene.png');
  background-size: cover;
  background-position: center 62%;
  background-repeat: no-repeat;
}

.book-ink-mask {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: block;
  pointer-events: none;
}

.book-notch-lines {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 9;
  pointer-events: none;
  display: block;
  overflow: visible;
}

/* Pages & curved lighting */
.spread-page {
  position: relative;
  z-index: 3;
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

.spread-page--left::before,
.spread-page--right::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  width: 140px;
  z-index: 3;
  pointer-events: none;
}

.spread-page--left::before {
  right: 0;
  background: linear-gradient(
    to right,
    rgba(255, 254, 248, 0) 0%,
    rgba(255, 254, 248, 0.1) 35%,
    rgba(255, 254, 248, 0.22) 52%,
    rgba(255, 254, 248, 0) 84%
  );
}

.spread-page--right::before {
  left: 0;
  background: linear-gradient(
    to left,
    rgba(255, 254, 248, 0) 0%,
    rgba(255, 254, 248, 0.1) 35%,
    rgba(255, 254, 248, 0.22) 52%,
    rgba(255, 254, 248, 0) 84%
  );
}

.spread-page--left::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(
    to right,
    rgba(23, 63, 67, 0.08) 0%,
    rgba(23, 63, 67, 0.01) 5%,
    rgba(255, 255, 255, 0.04) 16%,
    rgba(23, 63, 67, 0.01) 46%,
    rgba(23, 63, 67, 0.04) 70%,
    rgba(23, 63, 67, 0.1) 88%,
    rgba(13, 38, 41, 0.17) 100%
  );
}

.spread-page--right::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(
    to left,
    rgba(23, 63, 67, 0.08) 0%,
    rgba(23, 63, 67, 0.01) 5%,
    rgba(255, 255, 255, 0.04) 16%,
    rgba(23, 63, 67, 0.01) 46%,
    rgba(23, 63, 67, 0.04) 70%,
    rgba(23, 63, 67, 0.1) 88%,
    rgba(13, 38, 41, 0.17) 100%
  );
}

.book-spine-groove {
  position: absolute;
  top: -14px;
  bottom: -20px;
  left: 50%;
  width: 120px;
  transform: translateX(-50%);
  z-index: 6;
  pointer-events: none;
  background: linear-gradient(
    to right,
    rgba(16, 46, 49, 0) 0%,
    rgba(16, 46, 49, 0.03) 22%,
    rgba(14, 38, 41, 0.14) 38%,
    rgba(10, 28, 30, 0.36) 50%,
    rgba(14, 38, 41, 0.14) 62%,
    rgba(16, 46, 49, 0.03) 78%,
    rgba(16, 46, 49, 0) 100%
  );
}

.book-spine-groove::after {
  content: '';
  position: absolute;
  top: 4%;
  bottom: 4%;
  left: 50%;
  width: 2px;
  transform: translateX(-50%);
  background: linear-gradient(
    to bottom,
    rgba(255, 254, 248, 0) 0%,
    rgba(255, 254, 248, 0.78) 10%,
    rgba(255, 254, 248, 0.35) 50%,
    rgba(255, 254, 248, 0.78) 90%,
    rgba(255, 254, 248, 0) 100%
  );
  opacity: 0.35;
}

/* ================= Left Page Content ================= */
.spread-page--left {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: center;
  padding: 36px 52px 34px 44px;
}

.folio-header {
  position: relative;
  z-index: 4;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  font-size: 0.78rem;
  letter-spacing: 0.16em;
  color: #536864;
}

.folio-tag {
  padding: 4px 10px;
  border: 1px solid rgba(23, 63, 67, 0.22);
  border-radius: 999px;
  color: #173f43;
  background: rgba(255, 254, 248, 0.74);
  font-weight: 700;
}

.folio-divider {
  width: 26px;
  height: 1px;
  background: rgba(23, 63, 67, 0.25);
}

.folio-school {
  font-family: "LXGW WenKai", "STKaiti", "KaiTi", serif;
  font-size: 1.02rem;
  letter-spacing: 0.18em;
  color: #173f43;
}

.emblem-showcase {
  position: relative;
  z-index: 4;
  flex: 1;
  width: 100%;
  display: grid;
  place-items: center;
  min-height: 260px;
}

.folio-inscription {
  position: relative;
  z-index: 4;
  text-align: center;
  display: grid;
  justify-items: center;
  gap: 6px;
}

.motto-line {
  margin: 0;
  padding: 3px 14px;
  border-radius: 999px;
  background: rgba(247, 220, 148, 0.35);
  border: 1px solid rgba(214, 168, 73, 0.42);
  color: #7c5617;
  font-family: "LXGW WenKai", "STKaiti", "KaiTi", serif;
  font-size: 0.94rem;
  letter-spacing: 0.24em;
}

.platform-brand {
  margin: 4px 0 0;
  font-family: "LXGW WenKai", "STKaiti", "KaiTi", serif;
  font-size: clamp(1.65rem, 2.3vw, 2.15rem);
  font-weight: 500;
  letter-spacing: 0.08em;
  color: #173f43;
}

.platform-sub {
  margin: 0;
  font-size: 0.86rem;
  color: #5c6f6b;
  letter-spacing: 0.06em;
}

.emblem-hint {
  margin-top: 6px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.74rem;
  color: #397f72;
  opacity: 0.9;
}

/* ================= Right Page Content ================= */
.spread-page--right {
  display: grid;
  place-items: center;
  padding: 34px 48px 34px 56px;
}

.auth-folio {
  position: relative;
  z-index: 4;
  width: min(416px, 100%);
  padding: 30px 32px 26px;
  border: 1.5px solid rgba(23, 63, 67, 0.2);
  border-radius: 20px;
  background: rgba(255, 254, 248, 0.84);
  backdrop-filter: blur(4px);
  box-shadow:
    0 14px 32px rgba(23, 63, 67, 0.09),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
}

.auth-folio::before {
  content: '';
  position: absolute;
  inset: 6px;
  border: 1px solid rgba(57, 127, 114, 0.14);
  border-radius: 15px;
  pointer-events: none;
}

.auth-heading {
  margin-bottom: 18px;
}

.auth-kicker {
  display: inline-block;
  font-size: 0.7rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #d8614d;
}

.auth-heading h2 {
  margin: 4px 0 4px;
  font-family: "LXGW WenKai", "STKaiti", "KaiTi", serif;
  font-size: 1.85rem;
  font-weight: 500;
  letter-spacing: 0.06em;
  color: #173f43;
}

.auth-heading p {
  margin: 0;
  font-size: 0.82rem;
  color: #637470;
}

.role-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-bottom: 18px;
  padding: 4px;
  background: #edf2ed;
  border: 1px solid #d5dfd9;
  border-radius: 13px;
}

.role-tab {
  display: grid;
  gap: 1px;
  padding: 8px 6px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #4b615d;
  text-align: center;
  transition: background 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
}

.role-tab strong {
  font-size: 0.86rem;
}

.role-tab small {
  font-size: 0.68rem;
  opacity: 0.75;
}

.role-tab:hover:not(.active) {
  background: rgba(255, 254, 248, 0.65);
  color: #173f43;
}

.role-tab.active {
  background: #173f43;
  color: #fffef8;
  box-shadow: 0 5px 14px rgba(23, 63, 67, 0.22);
}

.role-tab.active small {
  color: #f7dc94;
  opacity: 1;
}

.auth-form {
  display: grid;
  gap: 10px;
}

.auth-field {
  display: grid;
  gap: 5px;
}

.auth-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.82rem;
  font-weight: 650;
  color: #2f4b48;
}

.auth-input {
  width: 100%;
  min-height: 44px;
  padding: 10px 14px;
  border: 1.5px solid #c6d4cd;
  border-radius: 12px;
  background: rgba(255, 254, 248, 0.94);
  font-size: 0.94rem;
  color: #172b2a;
  transition: border-color 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
}

.auth-input::placeholder {
  color: #98a8a3;
}

.auth-input:focus {
  outline: none;
  border-color: #397f72;
  background: #ffffff;
  box-shadow: 0 0 0 4px rgba(57, 127, 114, 0.14);
}

.auth-field.is-error .auth-input {
  border-color: #c24b3a;
  box-shadow: 0 0 0 4px rgba(194, 75, 58, 0.12);
}

.auth-error {
  min-height: 16px;
  font-size: 0.74rem;
  color: #b63d3d;
}

.password-box {
  position: relative;
}

.password-box .auth-input {
  padding-right: 42px;
}

.password-toggle {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #5d736e;
}

.password-toggle:hover {
  background: #eaf1ec;
  color: #173f43;
}

.auth-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: -2px 0 4px;
}

.remember-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8rem;
  font-weight: 500;
  color: #506561;
  cursor: pointer;
}

.remember-check input {
  width: 15px;
  height: 15px;
  min-height: 0;
  accent-color: #173f43;
  cursor: pointer;
}

.quick-fill-btn {
  padding: 2px 4px;
  border: 0;
  background: transparent;
  color: #397f72;
  font-size: 0.78rem;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.quick-fill-btn:hover {
  color: #173f43;
}

.auth-alert {
  margin: 0;
  padding: 8px 11px;
  border-radius: 10px;
  font-size: 0.8rem;
  line-height: 1.5;
}

.auth-alert--error {
  color: #9e3030;
  background: #fdeeea;
  border: 1px solid #efc7be;
}

.auth-alert--ok {
  color: #1f6450;
  background: #e3f2ea;
  border: 1px solid #b8dbca;
}

.auth-submit {
  width: 100%;
  min-height: 48px;
  margin-top: 2px;
  padding: 12px 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  border: 0;
  border-radius: 13px;
  background: linear-gradient(135deg, #1d5155 0%, #173f43 58%, #102f32 100%);
  color: #fffef8;
  font-size: 0.96rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  box-shadow:
    0 12px 24px rgba(23, 63, 67, 0.26),
    inset 0 1px 0 rgba(247, 220, 148, 0.28);
  transition: transform 0.14s ease, filter 0.2s ease, box-shadow 0.2s ease;
}

.auth-submit:hover:not(:disabled) {
  filter: brightness(1.08);
  box-shadow: 0 14px 28px rgba(23, 63, 67, 0.34);
}

.auth-submit:active:not(:disabled) {
  transform: translateY(1px);
}

.account-guide {
  margin-top: 16px;
  padding-top: 13px;
  border-top: 1px dashed #cfd9d2;
  display: grid;
  gap: 4px;
  color: #5b6e6a;
}

.guide-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.77rem;
  color: #2f514d;
}

.guide-row code {
  padding: 1px 5px;
  border-radius: 5px;
  background: #edf2ed;
  color: #173f43;
  font-family: Consolas, monospace;
}

.account-guide small {
  font-size: 0.71rem;
  color: #7b8b87;
}

@media (max-width: 960px) {
  .open-book {
    width: min(540px, 94vw);
    height: auto;
    min-height: 0;
  }

  .book-spread {
    flex-direction: column;
    -webkit-mask-image: none;
    mask-image: none;
  }

  .book-hardcover {
    -webkit-mask-image: none;
    mask-image: none;
  }

  .book-spine-groove,
  .book-notch-lines,
  .book-ribbon {
    display: none;
  }

  .spread-page--left {
    padding: 28px 24px 18px;
  }

  .emblem-showcase {
    min-height: 220px;
  }

  .spread-page--right {
    padding: 12px 20px 28px;
  }

  .auth-folio {
    width: 100%;
    padding: 24px 20px;
  }
}
</style>
