<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  PhBellRinging,
  PhCalendarCheck,
  PhChatCenteredText,
  PhDownloadSimple,
  PhFileText,
  PhShieldWarning,
  PhUserFocus,
} from '@phosphor-icons/vue'
import { command, fetchCounselorSummary, type CounselorSummaryPayload } from '../api'
import { useIdentity } from '../identity'

const { identity } = useIdentity()
const isAuthorized = computed(() => identity.value.role === 'counselor' || identity.value.role === 'administrator')

const loading = ref(false)
const error = ref('')
const notice = ref('')
const summary = ref<CounselorSummaryPayload | null>(null)

const queryStudentId = ref('202411900103')
const profileLoading = ref(false)
const studentProfile = ref<Record<string, unknown> | null>(null)

const wallTopic = ref('学习陪伴')
const wallContent = ref('')
const wallSending = ref(false)

const ledgerStudentId = ref('202411900103')
const ledgerStudentName = ref('林清川')
const ledgerSummary = ref('阶段性学业节奏偏紧，已共同梳理本周复习计划并约定下周复盘。')
const ledgerFollowup = ref('下周三晚自习后跟进一次作业与睡眠情况')
const ledgerSaved = ref<Array<Record<string, unknown>>>([])
const ledgerSaving = ref(false)

async function loadOverview() {
  if (!isAuthorized.value) return
  loading.value = true
  error.value = ''
  try {
    summary.value = await fetchCounselorSummary()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '暂时无法加载辅导员工作台数据'
  } finally {
    loading.value = false
  }
}

async function loadStudentProfile() {
  if (!queryStudentId.value.trim()) return
  profileLoading.value = true
  error.value = ''
  try {
    const res = await command('wellbeing', 'student_profile', '', { student_id: queryStudentId.value.trim() })
    studentProfile.value = (res.data as Record<string, unknown>) || null
  } catch (err) {
    error.value = err instanceof Error ? err.message : '学生一页纸查询失败'
  } finally {
    profileLoading.value = false
  }
}

async function submitWallMessage() {
  if (!wallContent.value.trim()) return
  wallSending.value = true
  error.value = ''
  notice.value = ''
  try {
    await command('wellbeing', 'publish_wall_message', '', {
      message: { topic: wallTopic.value, content: wallContent.value.trim() },
    })
    wallContent.value = ''
    notice.value = '匿名寄语已发布至学生端暖心空间寄语墙。'
    await loadOverview()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '寄语发布失败'
  } finally {
    wallSending.value = false
  }
}

async function submitLedger() {
  if (!ledgerStudentId.value.trim() || !ledgerSummary.value.trim()) return
  ledgerSaving.value = true
  error.value = ''
  notice.value = ''
  try {
    const res = await command('wellbeing', 'create_talk_ledger', '', {
      ledger: {
        student_id: ledgerStudentId.value.trim(),
        counselor_name: identity.value.displayName || '辅导员',
        meeting_at: new Date().toISOString(),
        location: '学院辅导员办公室',
        topics: [ledgerSummary.value.trim()],
        agreed_actions: [ledgerFollowup.value.trim() || '保持日常沟通'],
      },
    })
    if (res.data) {
      ledgerSaved.value.unshift({
        student_name: ledgerStudentName.value.trim() || ledgerStudentId.value.trim(),
        ...(res.data as Record<string, unknown>),
      })
    }
    notice.value = '谈心台账草稿已生成，可导出存档。'
  } catch (err) {
    error.value = err instanceof Error ? err.message : '谈心台账保存失败'
  } finally {
    ledgerSaving.value = false
  }
}

function exportLedgerCsv() {
  const rows = [
    ['学号', '姓名', '辅导员', '风险档位', '谈心要点', '后续跟进'],
    ...ledgerSaved.value.map((item) => [
      String(item.student_id ?? ''),
      String(item.student_name ?? ''),
      String(item.counselor_name ?? ''),
      String(item.risk_level ?? ''),
      Array.isArray(item.key_points) ? item.key_points.join('；') : String(item.summary ?? ''),
      Array.isArray(item.agreed_actions) ? item.agreed_actions.join('；') : '',
    ]),
  ]
  const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `谈心台账_${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

onMounted(async () => {
  await loadOverview()
  if (isAuthorized.value) {
    await loadStudentProfile()
  }
})
</script>

<template>
  <section class="role-desk">
    <header class="desk-head">
      <div>
        <span class="desk-eyebrow">育人协同 · 辅导员端工作台</span>
        <h1>预警分级、一页纸与谈心台账</h1>
        <p>面向学生工作处与学院辅导员：查看脱敏预警信号、受理谈心预约、记录台账并匿名发布寄语，不读取学生随笔原文。</p>
      </div>
      <div class="head-links">
        <RouterLink class="desk-link" to="/wellbeing">进入暖心空间完整台账</RouterLink>
        <RouterLink class="desk-link" to="/dormitory">查看宿舍检查简报</RouterLink>
      </div>
    </header>

    <div v-if="!isAuthorized" class="guard-box">
      <PhShieldWarning :size="28" weight="duotone" />
      <div>
        <strong>当前账号为学生身份，无法访问辅导员工作台</strong>
        <p>请点击顶栏「退出」，改用辅导员工号（如 T2024001）或管理员账号重新登录。</p>
      </div>
      <RouterLink class="desk-btn" to="/">返回今日工作台</RouterLink>
    </div>

    <template v-else>
      <p v-if="error" class="msg-bar error">{{ error }}</p>
      <p v-if="notice" class="msg-bar ok">{{ notice }}</p>

      <div class="kpi-row">
        <article class="kpi-card">
          <span><PhBellRinging :size="16" weight="duotone" /> 当前关注预警</span>
          <strong>{{ summary?.alerts.length ?? 0 }} 条</strong>
          <small>仅含档位、次数与触发时间</small>
        </article>
        <article class="kpi-card">
          <span><PhCalendarCheck :size="16" weight="duotone" /> 谈心预约申请</span>
          <strong>{{ summary?.bookings.length ?? 0 }} 条</strong>
          <small>学生自愿提交的约谈时段</small>
        </article>
        <article class="kpi-card">
          <span><PhChatCenteredText :size="16" weight="duotone" /> 已发匿名寄语</span>
          <strong>{{ summary?.wall_messages.length ?? 0 }} 条</strong>
          <small>展示在学生端暖心空间寄语墙</small>
        </article>
        <article class="kpi-card">
          <span><PhFileText :size="16" weight="duotone" /> 学生反馈累计</span>
          <strong>{{ summary?.feedback.total ?? 0 }} 条</strong>
          <small>有用率 {{ Math.round(((summary?.feedback.helpful_rate ?? 0) as number) * 100) }}%</small>
        </article>
      </div>

      <div class="desk-grid">
        <!-- 左上：学生情况一页纸与隐私边界 -->
        <article class="desk-card">
          <div class="card-head">
            <h2><PhUserFocus :size="18" weight="duotone" /> 学生情况一页纸（隔离随笔原文）</h2>
            <span class="scope-tag">AUTHORIZED_STAFF</span>
          </div>
          <div class="inline-form">
            <input v-model="queryStudentId" type="text" placeholder="输入学号（如 202411900103）" />
            <button class="desk-btn" type="button" :disabled="profileLoading" @click="loadStudentProfile">
              {{ profileLoading ? '查询中...' : '调取一页纸' }}
            </button>
          </div>
          <div v-if="studentProfile" class="profile-box">
            <div class="profile-meta">
              <span>学号：<b>{{ studentProfile.student_id }}</b></span>
              <span>当前档位：<em class="tier-pill">{{ studentProfile.alert_level }}</em></span>
              <span>7 天打卡：<b>{{ studentProfile.checkin_count ?? 0 }} 次</b></span>
            </div>
            <p class="boundary-tip">{{ summary?.privacy_boundary || '仅展示档位、次数与时间，不返回学生随笔与对话原文。' }}</p>
            <ul v-if="Array.isArray(studentProfile.next_steps) && studentProfile.next_steps.length" class="step-list">
              <li v-for="(step, idx) in (studentProfile.next_steps as string[])" :key="idx">{{ step }}</li>
            </ul>
          </div>
        </article>

        <!-- 右上：谈心台账快速登记与导出 -->
        <article class="desk-card">
          <div class="card-head">
            <h2><PhFileText :size="18" weight="duotone" /> 谈心谈话台账登记与导出</h2>
            <button class="ghost-btn" type="button" :disabled="!ledgerSaved.length" @click="exportLedgerCsv">
              <PhDownloadSimple :size="15" /> 导出 CSV
            </button>
          </div>
          <div class="two-col">
            <label>学号<input v-model="ledgerStudentId" type="text" /></label>
            <label>学生姓名<input v-model="ledgerStudentName" type="text" /></label>
          </div>
          <label class="full-label">谈心要点<textarea v-model="ledgerSummary" rows="2"></textarea></label>
          <label class="full-label">后续跟进计划<input v-model="ledgerFollowup" type="text" /></label>
          <button class="desk-btn" type="button" :disabled="ledgerSaving" @click="submitLedger">
            {{ ledgerSaving ? '保存中...' : '生成台账记录' }}
          </button>
          <ul v-if="ledgerSaved.length" class="mini-list">
            <li v-for="(item, idx) in ledgerSaved.slice(0, 3)" :key="idx">
              <b>{{ item.student_name }}（{{ item.student_id }}）</b> · 档位 {{ item.risk_level }} · {{ item.archive_status }}
            </li>
          </ul>
        </article>

        <!-- 左下：预警信号与预约清单 -->
        <article class="desk-card">
          <div class="card-head">
            <h2><PhBellRinging :size="18" weight="duotone" /> 预警信号与谈心预约列表</h2>
            <button class="ghost-btn" type="button" :disabled="loading" @click="loadOverview">刷新数据</button>
          </div>
          <div v-if="summary && summary.alerts.length" class="mini-list">
            <div v-for="(al, idx) in summary.alerts.slice(0, 5)" :key="idx" class="alert-row">
              <strong>{{ al.user_id || al.student_id || '学生' }}</strong>
              <span class="tier-pill">{{ al.level || al.alert_level || '关注' }}</span>
              <small>{{ al.reason || al.summary || '连续情绪偏低触发关注' }}</small>
            </div>
          </div>
          <p v-else class="empty-note">当前无高危预警积压；学生触发橙/红档或主动提交约谈申请后将实时列示在此处。</p>
        </article>

        <!-- 右下：匿名辅导员寄语墙发布 -->
        <article class="desk-card">
          <div class="card-head">
            <h2><PhChatCenteredText :size="18" weight="duotone" /> 匿名寄语墙发布（面向全体学生）</h2>
          </div>
          <div class="inline-form">
            <select v-model="wallTopic">
              <option value="学习陪伴">学习陪伴</option>
              <option value="考前减压">考前减压</option>
              <option value="宿舍相处">宿舍相处</option>
              <option value="成长鼓励">成长鼓励</option>
            </select>
            <input v-model="wallContent" type="text" placeholder="写一句给同学们的温暖寄语（前台匿名展示）" />
            <button class="desk-btn" type="button" :disabled="wallSending" @click="submitWallMessage">发布</button>
          </div>
          <ul class="mini-list">
            <li v-for="(m, idx) in (summary?.wall_messages ?? []).slice(0, 4)" :key="idx">
              <span class="topic-tag">{{ m.topic || '寄语' }}</span> {{ m.content }}
            </li>
          </ul>
        </article>
      </div>
    </template>
  </section>
</template>

<style scoped>
.role-desk {
  display: flex;
  flex-direction: column;
  gap: 1.15rem;
}
.desk-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 1rem;
  flex-wrap: wrap;
}
.desk-eyebrow {
  font-size: 0.78rem;
  font-weight: 700;
  color: #2f6c64;
  letter-spacing: 0.08em;
}
.desk-head h1 {
  margin: 0.2rem 0 0.3rem;
  font-size: 1.65rem;
  color: #173f43;
}
.desk-head p {
  margin: 0;
  color: #546966;
  font-size: 0.9rem;
}
.head-links {
  display: flex;
  gap: 0.6rem;
}
.desk-link {
  padding: 0.48rem 0.85rem;
  border-radius: 9px;
  border: 1px solid rgba(23, 63, 67, 0.22);
  background: rgba(252, 249, 241, 0.88);
  color: #173f43;
  font-size: 0.82rem;
  font-weight: 600;
  text-decoration: none;
}
.desk-link:hover {
  background: #e5f1eb;
}
.guard-box {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1.25rem;
  border-radius: 14px;
  background: rgba(253, 241, 238, 0.92);
  border: 1px solid rgba(180, 59, 55, 0.28);
  color: #7c2623;
}
.kpi-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.85rem;
}
.kpi-card {
  padding: 0.95rem 1.05rem;
  border-radius: 14px;
  background: rgba(252, 249, 242, 0.88);
  border: 1px solid rgba(23, 63, 67, 0.14);
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
.kpi-card span {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.8rem;
  color: #4f6461;
}
.kpi-card strong {
  font-size: 1.45rem;
  color: #173f43;
}
.kpi-card small {
  font-size: 0.76rem;
  color: #6b7d79;
}
.desk-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}
.desk-card {
  padding: 1.1rem 1.2rem;
  border-radius: 15px;
  background: rgba(252, 249, 242, 0.9);
  border: 1px solid rgba(23, 63, 67, 0.14);
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.6rem;
}
.card-head h2 {
  margin: 0;
  font-size: 1rem;
  color: #173f43;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}
.scope-tag {
  font-size: 0.7rem;
  font-family: ui-monospace, Consolas, monospace;
  padding: 0.18rem 0.5rem;
  border-radius: 6px;
  background: #e5f1eb;
  color: #173f43;
}
.inline-form {
  display: flex;
  gap: 0.5rem;
}
.inline-form input,
.inline-form select,
.two-col input,
.full-label input,
.full-label textarea {
  padding: 0.48rem 0.68rem;
  border-radius: 8px;
  border: 1px solid rgba(23, 63, 67, 0.22);
  background: #fffdf8;
  font-size: 0.85rem;
  color: #1e3233;
}
.inline-form input {
  flex: 1;
}
.two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6rem;
}
.two-col label,
.full-label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.8rem;
  color: #4f6461;
}
.desk-btn {
  padding: 0.5rem 0.95rem;
  border-radius: 9px;
  border: none;
  background: #173f43;
  color: #fff;
  font-size: 0.84rem;
  font-weight: 600;
  cursor: pointer;
  align-self: flex-start;
  text-decoration: none;
}
.desk-btn:hover {
  background: #1f555a;
}
.ghost-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.34rem 0.68rem;
  border-radius: 8px;
  border: 1px solid rgba(23, 63, 67, 0.22);
  background: transparent;
  color: #173f43;
  font-size: 0.78rem;
  cursor: pointer;
}
.profile-box {
  padding: 0.85rem;
  border-radius: 10px;
  background: rgba(235, 244, 239, 0.72);
  border: 1px solid rgba(47, 108, 100, 0.2);
}
.profile-meta {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
  font-size: 0.85rem;
  color: #173f43;
}
.tier-pill {
  font-style: normal;
  padding: 0.1rem 0.45rem;
  border-radius: 6px;
  background: #173f43;
  color: #fff;
  font-size: 0.75rem;
}
.boundary-tip {
  margin: 0.45rem 0;
  font-size: 0.78rem;
  color: #3f5d59;
}
.step-list,
.mini-list {
  margin: 0;
  padding-left: 1.15rem;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: 0.83rem;
  color: #253b3c;
}
.alert-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.45rem 0.6rem;
  border-radius: 8px;
  background: rgba(255, 253, 248, 0.9);
  border: 1px solid rgba(23, 63, 67, 0.12);
}
.topic-tag {
  display: inline-block;
  padding: 0.08rem 0.42rem;
  border-radius: 5px;
  background: #e5f1eb;
  color: #173f43;
  font-size: 0.74rem;
  margin-right: 0.3rem;
}
.empty-note {
  margin: 0;
  font-size: 0.84rem;
  color: #637673;
}
.msg-bar {
  margin: 0;
  padding: 0.6rem 0.9rem;
  border-radius: 9px;
  font-size: 0.84rem;
}
.msg-bar.ok {
  background: #e5f1eb;
  color: #173f43;
}
.msg-bar.error {
  background: #fdf1ee;
  color: #a53c30;
}
</style>
