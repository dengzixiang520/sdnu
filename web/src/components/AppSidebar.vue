<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import {
  PhBookOpenText,
  PhBooks,
  PhCalendarDots,
  PhChalkboardTeacher,
  PhFileText,
  PhHeart,
  PhHouse,
  PhList,
  PhPushPin,
  PhRocketLaunch,
  PhShieldCheck,
  PhTrophy,
  PhX,
} from '@phosphor-icons/vue'
import { useIdentity } from '../identity'

interface NavItem {
  path: string
  icon: unknown
  label: string
  hint: string
  chapter?: string
}

interface NavGroup {
  id: string
  title: string
  items: NavItem[]
}

const PIN_KEY = 'zhq-sidebar-pinned'

function loadPinned(): boolean {
  try {
    return localStorage.getItem(PIN_KEY) === '1'
  } catch {
    return false
  }
}

const route = useRoute()
const { identity } = useIdentity()
const hovered = ref(false)
const pinned = ref(loadPinned())
const mobileOpen = ref(false)

const isExpanded = computed(() => pinned.value || hovered.value)

function togglePin() {
  pinned.value = !pinned.value
  try {
    localStorage.setItem(PIN_KEY, pinned.value ? '1' : '0')
  } catch {
    // ignore storage failures
  }
}

const baseGroups: NavGroup[] = [
  {
    id: 'home',
    title: '卷首',
    items: [
      { path: '/', icon: PhHouse, label: '今日概览', hint: '齐鲁书案' },
    ],
  },
  {
    id: 'domains',
    title: '五域',
    items: [
      { path: '/wellbeing', icon: PhHeart, label: '暖心空间', hint: '心育陪伴', chapter: '壹' },
      { path: '/dormitory', icon: PhCalendarDots, label: '宿舍协同', hint: '课表与账目', chapter: '贰' },
      { path: '/academic', icon: PhBookOpenText, label: '学习成长', hint: '复试与规划', chapter: '叁' },
      { path: '/innovation', icon: PhRocketLaunch, label: '双创孵化', hint: '竞赛与组队', chapter: '肆' },
      { path: '/documents', icon: PhFileText, label: '文档工坊', hint: '公文规范化', chapter: '伍' },
    ],
  },
  {
    id: 'records',
    title: '铭录',
    items: [
      { path: '/points', icon: PhTrophy, label: '积分中心', hint: '等级与兑换' },
      { path: '/evidence', icon: PhBooks, label: '规则依据', hint: '出处与透明' },
    ],
  },
]

const groups = computed<NavGroup[]>(() => {
  const role = identity.value.role
  if (role === 'administrator') {
    return [
      {
        id: 'governance',
        title: '治理',
        items: [
          { path: '/admin', icon: PhShieldCheck, label: '管理控制台', hint: '审核与审计' },
          { path: '/counselor', icon: PhChalkboardTeacher, label: '辅导员台账', hint: '预警与寄语' },
        ],
      },
      ...baseGroups,
    ]
  }
  if (role === 'counselor') {
    return [
      {
        id: 'counselor',
        title: '育人',
        items: [
          { path: '/counselor', icon: PhChalkboardTeacher, label: '辅导员工作台', hint: '预警与台账' },
        ],
      },
      ...baseGroups,
    ]
  }
  return baseGroups
})

function isActive(path: string) {
  return path === '/' ? route.path === '/' : route.path.startsWith(path)
}
</script>

<template>
  <button class="mobile-menu" type="button" aria-label="打开导航" @click="mobileOpen = true">
    <PhList :size="22" />
  </button>

  <aside
    class="sidebar spine-book"
    :class="{ expanded: isExpanded, pinned, 'mobile-open': mobileOpen }"
    @mouseenter="hovered = true"
    @mouseleave="hovered = false"
  >
    <!-- 线装书脊四眼装订线饰 -->
    <span class="spine-stitch" aria-hidden="true">
      <i></i><i></i><i></i><i></i>
    </span>

    <!-- 书脊顶标：立体校徽 + 院校题名 + 固定/自动折叠图钉 -->
    <div class="sidebar-brand">
      <RouterLink to="/" class="brand-seal" title="回到今日书案">
        <img src="/login/sdnu-emblem.png" alt="山东师范大学校徽" />
      </RouterLink>
      <div class="brand-copy">
        <strong>山东师范大学</strong>
        <small>智汇齐鲁 · 书脊目录</small>
      </div>
      <button
        class="pin-btn"
        :class="{ active: pinned }"
        type="button"
        :aria-pressed="pinned"
        :title="pinned ? '取消固定（悬停自动展开）' : '固定展开左侧目录'"
        @click.stop="togglePin"
      >
        <PhPushPin :size="15" :weight="pinned ? 'fill' : 'regular'" />
      </button>
      <button class="mobile-close" type="button" aria-label="关闭导航" @click="mobileOpen = false">
        <PhX :size="20" />
      </button>
    </div>

    <!-- 分卷书签导航 -->
    <nav class="sidebar-nav" aria-label="主导航">
      <div v-for="group in groups" :key="group.id" class="nav-group">
        <div class="nav-group-head" aria-hidden="true">
          <span>{{ group.title }}</span>
          <i></i>
        </div>
        <div class="nav-group-items">
          <RouterLink
            v-for="link in group.items"
            :key="link.path"
            :to="link.path"
            class="side-link"
            :class="{ active: isActive(link.path) }"
            :title="isExpanded ? undefined : `${link.label} · ${link.hint}`"
            @click="mobileOpen = false"
          >
            <span class="side-bookmark-edge" aria-hidden="true"></span>
            <span class="side-icon" aria-hidden="true">
              <component :is="link.icon" :size="20" :weight="isActive(link.path) ? 'fill' : 'duotone'" />
            </span>
            <span class="side-label">
              <strong>{{ link.label }}</strong>
              <small>{{ link.hint }}</small>
            </span>
            <em v-if="link.chapter" class="side-chapter">{{ link.chapter }}</em>
          </RouterLink>
        </div>
      </div>
    </nav>

    <!-- 书脊底款：朱砂印记 + 在线脉冲 -->
    <div class="sidebar-foot">
      <span class="profile-mark" aria-hidden="true">
        同
        <i class="live-dot"></i>
      </span>
      <div class="foot-copy">
        <strong>Agent 联邦在线</strong>
        <small>安全隔离网关常驻</small>
      </div>
    </div>

    <!-- 呼应登录页的朱砂书签丝带微饰 -->
    <span class="spine-ribbon-tip" aria-hidden="true"></span>
  </aside>

  <button v-if="mobileOpen" class="sidebar-backdrop" type="button" aria-label="关闭导航" @click="mobileOpen = false"></button>
</template>
