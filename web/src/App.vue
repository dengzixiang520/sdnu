<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import { PhPause, PhPlay, PhSignOut } from '@phosphor-icons/vue'
import AppSidebar from './components/AppSidebar.vue'
import DemoTour from './components/DemoTour.vue'
import DeskBackdropCanvas from './components/DeskBackdropCanvas.vue'
import GuidePet from './components/GuidePet.vue'
import { logoutAccount } from './api'
import { useIdentity, type WebRole } from './identity'

const route = useRoute()
const router = useRouter()
const { identity, update, clearSession } = useIdentity()
const backendOnline = ref<boolean | null>(null)
const BACKDROP_MOTION_KEY = 'zhq-backdrop-motion'

function loadBackdropMotion(): boolean {
  try {
    const saved = localStorage.getItem(BACKDROP_MOTION_KEY)
    if (saved === 'on') return true
    if (saved === 'off') return false
  } catch {
    // ignore storage failures
  }
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const backdropMotion = ref(loadBackdropMotion())

function toggleBackdropMotion() {
  backdropMotion.value = !backdropMotion.value
  try {
    localStorage.setItem(BACKDROP_MOTION_KEY, backdropMotion.value ? 'on' : 'off')
  } catch {
    // ignore storage failures
  }
}

const isPublicPage = computed(() => Boolean(route.meta.public))

const roleLabels: Record<WebRole, string> = {
  student: '学生',
  counselor: '辅导员',
  administrator: '管理员',
}

async function checkBackend() {
  try {
    const response = await fetch('/healthz')
    backendOnline.value = response.ok
  } catch {
    backendOnline.value = false
  }
}

function changeRole(event: Event) {
  update({ role: (event.target as HTMLSelectElement).value as WebRole })
}

async function handleLogout() {
  await logoutAccount()
  clearSession()
  router.replace('/login')
}

onMounted(checkBackend)
</script>

<template>
  <RouterView v-if="isPublicPage" />
  <template v-else>
    <!--
    THESIS: 把校园服务做成一张可展开的学习桌，而不是同款 AI 卡片陈列。
    OWN-WORLD: 墨蓝、纸白、暖绿与朱红；左侧书脊导航、模块专属工作台、右侧工具抽屉。
    STORY: 学生先看清当前任务，再进入专注流程，Agent 在需要时出现并保持可控。
    FIRST VIEWPORT: 左侧平台导航、中间模块主任务、右侧上下文工具；全身引导员停在内容边缘。
    FORM: 校园图书馆阅读桌，grounded candidate 3，seed 9aa25cc0。
    FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, and DESIGN.md
    -->
    <a class="skip-link" href="#main-content">跳到主要内容</a>
    <DeskBackdropCanvas :animate="backdropMotion" />
    <div class="app-shell">
      <AppSidebar />
      <div class="workspace">
        <header class="topbar">
          <div class="route-context">
            <span>{{ route.meta.section ?? '工作台' }}</span><b>/</b>
            <strong>{{ route.meta.title ?? '今日概览' }}</strong>
          </div>
          <div class="topbar-actions">
            <button
              class="motion-toggle"
              :class="{ active: backdropMotion }"
              type="button"
              :aria-pressed="backdropMotion"
              :title="backdropMotion ? '暂停背景山水长卷轮转' : '开启背景山水长卷轮转'"
              @click="toggleBackdropMotion"
            >
              <PhPause v-if="backdropMotion" :size="14" weight="bold" />
              <PhPlay v-else :size="14" weight="fill" />
              <span>{{ backdropMotion ? '画卷流转' : '画卷静止' }}</span>
            </button>
            <button class="service-state" type="button" title="重新检测后端服务" @click="checkBackend">
              <i :class="{ online: backendOnline === true, offline: backendOnline === false }"></i>
              {{ backendOnline === null ? '检测服务' : backendOnline ? '服务正常' : '后端离线' }}
            </button>
            <label class="role-switch" title="当前会话身份角色">
              <span>当前角色</span>
              <select :value="identity.role" @change="changeRole">
                <option value="student">学生</option>
                <option value="counselor">辅导员</option>
                <option value="administrator">管理员</option>
              </select>
            </label>
            <div class="user-chip" :title="`${identity.college} · ${roleLabels[identity.role]}`">
              <span>{{ (identity.displayName || '同').slice(0, 1) }}</span>
              <div>
                <strong>{{ identity.displayName || '同学' }}</strong>
                <small>{{ identity.userId }} · {{ roleLabels[identity.role] }}</small>
              </div>
            </div>
            <DemoTour />
            <button class="logout-btn" type="button" title="退出当前账号并返回登录页" @click="handleLogout">
              <PhSignOut :size="16" />
              <span>退出</span>
            </button>
          </div>
        </header>

        <main id="main-content" class="page-viewport">
          <RouterView v-slot="{ Component, route: currentRoute }">
            <Transition name="page" mode="out-in">
              <component :is="Component" :key="currentRoute.path" />
            </Transition>
          </RouterView>
        </main>

        <footer class="legal-footer"><span>智汇齐鲁 · 全域同频</span><span>隐私优先 · 最小必要授权 · 演示环境</span></footer>
      </div>
      <GuidePet />
    </div>
  </template>
</template>

<style scoped>
.motion-toggle {
  min-height: 34px;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.72rem;
  color: #556a66;
  background: var(--paper-warm, #f8f5ec);
  border: 1px solid rgba(23, 63, 67, 0.16);
  border-radius: 9px;
  font-size: 0.78rem;
  font-weight: 600;
  transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}

.motion-toggle.active {
  color: #173f43;
  background: #e5f1eb;
  border-color: rgba(53, 123, 110, 0.34);
}

.motion-toggle:hover {
  background: #dcece4;
  border-color: rgba(53, 123, 110, 0.45);
}

.logout-btn {
  min-height: 34px;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.35rem 0.72rem;
  color: #465d5a;
  background: var(--paper-warm, #f8f5ec);
  border: 1px solid rgba(23, 63, 67, 0.16);
  border-radius: 9px;
  font-size: 0.78rem;
  font-weight: 600;
  transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}

.logout-btn:hover {
  color: #a53c30;
  background: #fdf1ee;
  border-color: rgba(180, 59, 55, 0.32);
}
</style>
