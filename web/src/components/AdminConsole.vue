<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  PhCheckCircle,
  PhCoins,
  PhLockKey,
  PhPackage,
  PhShieldCheck,
  PhShieldWarning,
  PhUsersThree,
  PhXCircle,
} from '@phosphor-icons/vue'
import {
  awardCompetitionPoints,
  command,
  fetchAdminOverview,
  type AdminOverviewPayload,
} from '../api'
import { useIdentity } from '../identity'

const { identity } = useIdentity()
const isAdmin = computed(() => identity.value.role === 'administrator')

const loading = ref(false)
const error = ref('')
const notice = ref('')
const overview = ref<AdminOverviewPayload | null>(null)

const awardStudentId = ref('202411900103')
const awardStudentName = ref('林清川')
const awardCompName = ref('第十六届全国大学生服务外包创新创业大赛')
const awardLevel = ref('national_second')
const awarding = ref(false)

const reviewPoints = ref<Record<string, number>>({})
const reviewNotes = ref<Record<string, string>>({})

async function loadOverview() {
  if (!isAdmin.value) return
  loading.value = true
  error.value = ''
  try {
    overview.value = await fetchAdminOverview()
    for (const item of overview.value.pending_competitions) {
      const id = String(item.submission_id ?? '')
      if (id && reviewPoints.value[id] === undefined) {
        const advice = item.scoring_advice as { suggested_points?: number } | undefined
        reviewPoints.value[id] = Number(advice?.suggested_points ?? 25)
        reviewNotes.value[id] = '官方赛事来源核验通过'
      }
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : '管理员控制台数据加载失败'
  } finally {
    loading.value = false
  }
}

async function handleReview(submissionId: string, approved: boolean) {
  error.value = ''
  notice.value = ''
  try {
    await command('innovation', 'review_competition', '', {
      submission_id: submissionId,
      decision: {
        approved,
        note: reviewNotes.value[submissionId] || (approved ? '官方赛事来源核验通过' : '信息不完整，退回修改'),
      },
    })
    notice.value = approved ? '竞赛投稿已审核通过并记录审核意见。' : '竞赛投稿已驳回。'
    await loadOverview()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '审核操作未能完成'
  }
}

async function handleAwardPoints() {
  if (!awardStudentId.value.trim() || !awardCompName.value.trim()) return
  awarding.value = true
  error.value = ''
  notice.value = ''
  try {
    const res = await awardCompetitionPoints({
      user_id: awardStudentId.value.trim(),
      user_name: awardStudentName.value.trim() || awardStudentId.value.trim(),
      competition_name: awardCompName.value.trim(),
      award_level: awardLevel.value,
    })
    notice.value = res.message || `已为 ${awardStudentName.value}（${awardStudentId.value}）发放竞赛积分。`
    await loadOverview()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '竞赛积分发放失败'
  } finally {
    awarding.value = false
  }
}

onMounted(loadOverview)
</script>

<template>
  <section class="admin-desk">
    <header class="desk-head">
      <div>
        <span class="desk-eyebrow">平台治理 · 管理员端控制台</span>
        <h1>竞赛审核、积分核发与安全审计</h1>
        <p>面向信息化办公室与平台管理员：执行竞赛 UGC 审核、核定发放竞赛获奖积分、监控兑换库存并检查三角色权限与网关审计。</p>
      </div>
      <div class="head-links">
        <button class="desk-btn" type="button" :disabled="loading" @click="loadOverview">
          {{ loading ? '同步中...' : '刷新平台状态' }}
        </button>
      </div>
    </header>

    <div v-if="!isAdmin" class="guard-box">
      <PhShieldWarning :size="28" weight="duotone" />
      <div>
        <strong>当前账号无管理员权限，控制台已拦截访问</strong>
        <p>请点击顶栏「退出」，改用管理员账号（如 ADMIN001）重新登录以查看审核与治理面板。</p>
      </div>
      <RouterLink class="desk-btn" to="/">返回工作台</RouterLink>
    </div>

    <template v-else>
      <p v-if="error" class="msg-bar error">{{ error }}</p>
      <p v-if="notice" class="msg-bar ok">{{ notice }}</p>

      <div class="kpi-row">
        <article class="kpi-card">
          <span><PhUsersThree :size="16" weight="duotone" /> 校园认证账号</span>
          <strong>{{ overview?.accounts.length ?? 0 }} 个</strong>
          <small>覆盖学生、辅导员、管理员三类角色</small>
        </article>
        <article class="kpi-card">
          <span><PhShieldCheck :size="16" weight="duotone" /> 待审竞赛投稿</span>
          <strong>{{ overview?.pending_competitions.length ?? 0 }} 条</strong>
          <small>经 SHA-256 指纹查重后进入人工终审</small>
        </article>
        <article class="kpi-card">
          <span><PhPackage :size="16" weight="duotone" /> 积分兑换商品</span>
          <strong>{{ overview?.exchange_products.length ?? 0 }} 类</strong>
          <small>服务端互斥锁保护库存扣减</small>
        </article>
        <article class="kpi-card">
          <span><PhLockKey :size="16" weight="duotone" /> 网关审计事件</span>
          <strong>{{ overview?.audit_events.length ?? 0 }} 条</strong>
          <small>限流、防注入与角色校验日志</small>
        </article>
      </div>

      <div class="desk-grid">
        <!-- 模块一：竞赛 UGC 审核大厅 -->
        <article class="desk-card">
          <div class="card-head">
            <h2><PhShieldCheck :size="18" weight="duotone" /> 竞赛信息 UGC 审核大厅</h2>
            <span class="scope-tag">ADMIN ONLY</span>
          </div>
          <div v-if="overview && overview.pending_competitions.length" class="review-list">
            <div v-for="item in overview.pending_competitions" :key="String(item.submission_id)" class="review-item">
              <div class="review-top">
                <strong>{{ item.competition_name || item.title }}（{{ item.edition || '2026' }}）</strong>
                <small>提交者：{{ item.submitter_id }} · 主办方：{{ item.organizer || '待补充' }}</small>
              </div>
              <p class="review-summary">{{ item.description || item.summary || '学生提报的赛事信息，等待管理员终审。' }}</p>
              <div class="review-controls">
                <input
                  v-model.number="reviewPoints[String(item.submission_id)]"
                  type="number"
                  min="0"
                  max="200"
                  style="width: 82px"
                  title="核定积分"
                />
                <input
                  v-model="reviewNotes[String(item.submission_id)]"
                  type="text"
                  placeholder="审核批注"
                  style="flex: 1"
                />
                <button class="ok-btn" type="button" @click="handleReview(String(item.submission_id), true)">
                  <PhCheckCircle :size="15" /> 通过
                </button>
                <button class="reject-btn" type="button" @click="handleReview(String(item.submission_id), false)">
                  <PhXCircle :size="15" /> 驳回
                </button>
              </div>
            </div>
          </div>
          <p v-else class="empty-note">当前待审队列为空；学生在双创孵化提交新赛事后，会先经指纹查重再汇入此列表。</p>
        </article>

        <!-- 模块二：竞赛获奖积分核发与库存监控 -->
        <article class="desk-card">
          <div class="card-head">
            <h2><PhCoins :size="18" weight="duotone" /> 竞赛获奖积分核发与库存监控</h2>
          </div>
          <div class="two-col">
            <label>获奖学号<input v-model="awardStudentId" type="text" /></label>
            <label>学生姓名<input v-model="awardStudentName" type="text" /></label>
          </div>
          <div class="two-col">
            <label>竞赛名称<input v-model="awardCompName" type="text" /></label>
            <label>
              获奖级别
              <select v-model="awardLevel">
                <option value="national_first">国家级一等奖</option>
                <option value="national_second">国家级二等奖</option>
                <option value="provincial_first">省级一等奖</option>
                <option value="school_first">校级一等奖</option>
              </select>
            </label>
          </div>
          <button class="desk-btn" type="button" :disabled="awarding" @click="handleAwardPoints">
            {{ awarding ? '发放中...' : '核定发放积分' }}
          </button>
          <div class="stock-strip">
            <span v-for="prod in (overview?.exchange_products ?? []).slice(0, 6)" :key="String(prod.id)" class="stock-chip">
              {{ prod.name }} · 余 {{ prod.stock }}
            </span>
          </div>
        </article>

        <!-- 模块三：校园三角色账号目录与权限矩阵 -->
        <article class="desk-card wide">
          <div class="card-head">
            <h2><PhUsersThree :size="18" weight="duotone" /> 校园认证账号目录与三角色权限边界</h2>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th>角色端</th>
                <th>默认入口路由</th>
                <th>数据作用域</th>
                <th>授权能力范围</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in (overview?.role_matrix ?? [])" :key="row.role">
                <td><strong>{{ row.label }}</strong></td>
                <td><code>{{ row.entry_route }}</code></td>
                <td>{{ row.scope }}</td>
                <td>{{ row.capabilities }}</td>
              </tr>
            </tbody>
          </table>
          <div class="account-strip">
            <span v-for="acc in (overview?.accounts ?? [])" :key="acc.user_id" class="acc-pill">
              <b>{{ acc.role_label }}</b> {{ acc.display_name }}（{{ acc.user_id }} · {{ acc.college }}）
            </span>
          </div>
        </article>
      </div>
    </template>
  </section>
</template>

<style scoped>
.admin-desk {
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
  color: #a53c30;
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
.desk-card.wide {
  grid-column: 1 / -1;
}
.card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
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
  background: #fdf1ee;
  color: #a53c30;
}
.review-list {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
}
.review-item {
  padding: 0.8rem;
  border-radius: 10px;
  background: #fffdf8;
  border: 1px solid rgba(23, 63, 67, 0.16);
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}
.review-top {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.review-summary {
  margin: 0;
  font-size: 0.82rem;
  color: #4b615e;
}
.review-controls {
  display: flex;
  gap: 0.45rem;
  align-items: center;
}
.review-controls input,
.two-col input,
.two-col select {
  padding: 0.44rem 0.65rem;
  border-radius: 8px;
  border: 1px solid rgba(23, 63, 67, 0.22);
  background: #fffdf8;
  font-size: 0.84rem;
}
.ok-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.42rem 0.72rem;
  border-radius: 8px;
  border: none;
  background: #1f6b5c;
  color: #fff;
  font-size: 0.8rem;
  cursor: pointer;
}
.reject-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.42rem 0.72rem;
  border-radius: 8px;
  border: 1px solid rgba(180, 59, 55, 0.35);
  background: #fdf1ee;
  color: #a53c30;
  font-size: 0.8rem;
  cursor: pointer;
}
.two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6rem;
}
.two-col label {
  display: flex;
  flex-direction: column;
  gap: 0.24rem;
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
.stock-strip,
.account-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}
.stock-chip,
.acc-pill {
  padding: 0.28rem 0.6rem;
  border-radius: 8px;
  background: #eef4f0;
  border: 1px solid rgba(23, 63, 67, 0.14);
  font-size: 0.78rem;
  color: #1f3c3e;
}
.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.82rem;
}
.data-table th,
.data-table td {
  text-align: left;
  padding: 0.52rem 0.65rem;
  border-bottom: 1px solid rgba(23, 63, 67, 0.12);
}
.data-table th {
  background: rgba(23, 63, 67, 0.06);
  color: #173f43;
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
