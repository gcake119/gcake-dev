<script setup lang="ts">
import { Timeline, TimelineItem, TimelineTime } from '@ui-sdk/vue/timeline';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/vue/collapsible';
import { Button } from '@ui-sdk/vue/button';
import AdminSelect from './AdminSelect.vue';
import { SelectItem } from '@ui-sdk/vue/select';
import { confirm } from '@ui-sdk/vue/alert-dialog';
import { ref, onMounted, computed, nextTick } from 'vue';
import type { SeriesSource, QueueView, QueueControl, ReleaseRecord, OverridePreview } from '@gcake/admin-contract';
import { publicationStatusLabel, safeMessage } from './workflow-presentation';
import { createPreviewRequests } from './release-preview';
import { releaseLabel, releaseEstimate, eligibilityReason, scheduleStatus } from './release-presentation';
const props = defineProps<{ csrfToken: string; compact?: boolean; writingSeries?: readonly (SeriesSource & { nextWriting?: string })[]; seriesTitles?: Record<string, string> }>();
const emit = defineEmits<{ loaded: [QueueView | undefined]; 'view-publishing': []; 'view-series': [slug: string]; 'write-next': [slug: string] }>();
const queue = ref<QueueView>();
const message = ref('');
const busy = ref(false);
const queueActions = ref<Record<string, string>>({});
const recordActions = ref<Record<string, string>>({});
const knownFixed = ref<Record<string, string>>({});
const seriesGroups = computed(() => [...new Set(queue.value?.items.map(i => i.seriesSlug).filter((v): v is string => Boolean(v)))].map(slug => ({slug, title: props.seriesTitles?.[slug] ?? '所屬系列', paused: queue.value?.items.some(i => i.seriesSlug === slug && i.seriesPaused) ?? false})));
function isFixed(slug: string): boolean { return Boolean(knownFixed.value[slug]) && Date.parse(knownFixed.value[slug]) > Date.now(); }
function cancelOverride() { clearPreview(); overrideSlug.value = ''; }
async function applyQueueAction(slug: string) {
  const action = queueActions.value[slug];
  const item = queue.value?.items.find(i => i.slug === slug);
  if (!item) return;
  if (action === 'time') await openOverride(slug, item.estimatedAt);
  else if (action === 'pause') await control({action: item.postPaused ? 'resume' : 'pause', slug});
  else if (action === 'auto') await control({action:'adopt-auto',slug});
  else if (action === 'cancel' && isFixed(slug)) await control({action:'cancel-override',slug});
}
async function applyRecordAction(record: ReleaseRecord) {
  const action = recordActions.value[record.id];
  if (action === 'check') await operation('reverify', record.id);
  else if (action === 'retry') await operation('retry', record.id);
  else if (action === 'unlock') await unlock(record.slug);
}

const tab = ref('預計發布');
const toolsOpen = ref(false);
function openTools(view = tab.value) {
  tab.value = view;
  toolsOpen.value = true;
}
const detail = ref<ReleaseRecord>();
const preview = ref<OverridePreview>();
const overrideSlug = ref('');
const overrideDate = ref('');
const overrideInput = ref<HTMLInputElement>();
const previewRequests = createPreviewRequests();
function clearPreview() {
  previewRequests.invalidate();
  preview.value = undefined;
}
async function openOverride(slug: string, estimatedAt?: string) {
  overrideSlug.value = slug;
  overrideDate.value = estimatedAt
    ? new Date(Date.parse(estimatedAt) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
    : '';
  clearPreview();
  await nextTick();
  overrideInput.value?.scrollIntoView({ block: 'center' });
  overrideInput.value?.focus({ preventScroll: true });
}
const plannedItems = computed(() =>
  [...(queue.value?.items.filter((i) => i.contentStatus === 'ready') ?? [])].sort(
    (a, b) => (a.estimatedAt ?? 'z').localeCompare(b.estimatedAt ?? 'z') || (a.order ?? 0) - (b.order ?? 0) || a.slug.localeCompare(b.slug),
  ),
);
const needsAttention = computed(
  () => queue.value?.items.filter((i) => i.reason || ['failed', 'verification-unknown'].includes(i.state)) ?? [],
);
const homeAlerts = computed(() => needsAttention.value.filter(item =>
  ['failed', 'verification-unknown'].includes(item.state) ||
  (item.reason && !['PAUSED', 'INCOMPLETE_SERIES', 'SERIES_PREDECESSOR_HELD'].includes(item.reason)),
));
function showAlert() {
  const alert = homeAlerts.value[0];
  if (!alert) return;
  const record = queue.value?.releases.find(r => r.slug === alert.slug && !r.unlockedAt);
  openTools(record && ['failed','verification-unknown'].includes(record.state) ? '執行紀錄' : '需處理');
}
async function request(path: string, body?: unknown) {
  const response = await fetch('/api/v1/releases' + path, {
    credentials: 'same-origin',
    ...(body
      ? {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-csrf-token': props.csrfToken,
          },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error?.message ?? '發布佇列無法載入。');
  return value;
}
async function load() {
  clearPreview();
  knownFixed.value = {};
  busy.value = true;
  try {
    queue.value = await request('');
    emit('loaded', queue.value!);
    message.value = '';
  } catch (e) {
    queue.value = undefined;
    emit('loaded', undefined);
    message.value = e instanceof Error ? e.message : '載入失敗。';
  } finally {
    busy.value = false;
  }
}
async function control(input: QueueControl) {
  if (busy.value) return;
  clearPreview();
  busy.value = true;
  try {
    queue.value = await request('/action', input);
    knownFixed.value = input.action === 'override' && input.releaseAt ? { [input.slug]: input.releaseAt } : {};
    if (input.action === 'override') overrideSlug.value = '';
    emit('loaded', queue.value!);
    clearPreview();
    message.value = '操作已保存；預計時段不代表已公開。';
  } catch (e) {
    message.value = e instanceof Error ? e.message : '操作失敗。';
  } finally {
    busy.value = false;
  }
}
async function operation(path: string, id: string) {
  if (busy.value) return;
  busy.value = true;
  try {
    detail.value = await request('/' + path, { id });
    await load();
    message.value = path === 'reverify' ? '已檢查公開頁與 RSS；請查看個別證據。' : '已提出安全重試。';
  } catch (e) {
    message.value = e instanceof Error ? e.message : '操作失敗。';
  } finally {
    busy.value = false;
  }
}
let detailRequest = 0;
async function showDetail(id: string) {
  const sequence = ++detailRequest;
  try {
    const result: ReleaseRecord = await request('/' + encodeURIComponent(id));
    if (sequence !== detailRequest || result.id !== id) return false;
    detail.value = result;
    return true;
  } catch (e) {
    if (sequence === detailRequest) message.value = e instanceof Error ? e.message : '無法載入紀錄。';
    return false;
  }
}
async function previewSlot() {
  if (busy.value) return;
  busy.value = true;
  try {
    const result = await previewRequests.run<OverridePreview>(() => request('/preview', {
      slug: overrideSlug.value,
      releaseAt: overrideDate.value + 'T07:00:00+08:00',
    }));
    if (result) {
      preview.value = result;
      message.value = '';
    }
  } catch (e) {
    message.value = e instanceof Error ? e.message : '預覽失敗。';
  } finally { busy.value = false; }
}
async function unlock(slug: string) {
  if (await confirm({
    title: '確認重新計算這篇文章的發布時間？',
    description: '只有確定尚未儲存發布內容的衝突才能解除。',
    confirmLabel: '重新安排',
    cancelLabel: '取消',
  })) await control({ action: 'unlock', slug, confirmed: true });
}
onMounted(load);
function readTimeline() {
  const record = detail.value;
  return record?.events.map(event => ({
    id: record.id,
    title: releaseLabel(event.type),
    time: event.at,
  })) ?? [];
}
defineExpose({ openTools, load, showDetail, readTimeline, tab });
</script>
<template>
  <section class="panel release-queue" :class="{ 'release-compact': props.compact }" :aria-label="props.compact ? '寫作工作台' : '發布管理'">
    <header v-if="!props.compact" class="panel-heading">
      <div>
        <h2 id="release-queue-title">接下來的發布</h2>
      </div>
      <div role="group" aria-label="排程查詢操作">
        <Button class="secondary-action" type="button" :disabled="busy" pending-announcement="處理中" @click="load">重新整理</Button>
      </div>
    </header>
    <div v-if="props.compact" class="home-summary">
      <section v-for="item in props.writingSeries" :key="item.slug">
        <h2><a href="#series" @click.prevent="emit('view-series', item.slug)">{{ item.title }}</a></h2>
        <div class="writing-meter">
          <progress v-if="item.postCount" :value="item.writingFinalized" :max="item.postCount" :aria-label="item.title + ' 定稿進度'"></progress>
          已定稿 {{ item.writingFinalized }}／{{ item.postCount }} 篇
        </div>
        <div v-if="item.writingFinalized !== item.postCount" class="home-row">
          <span>下一篇寫作</span>
          <a v-if="item.nextWriting" href="#editor-title" @click.prevent="emit('write-next', item.slug)">{{ item.nextWriting }}</a>
          <span v-else>篇目待確認</span>
        </div>
      </section>
      <p v-if="!props.writingSeries?.length">尚無可確認的定稿進度</p>
      <template v-if="queue">
        <div class="home-row">
          <span>下一篇發布</span>
          <a href="#publishing" @click.prevent="tab = '預計發布'; toolsOpen = false; emit('view-publishing')">
            <template v-if="queue.plan.length">{{ queue.items.find(i => i.slug === queue!.plan[0].slug)?.title ?? '文章標題待確認' }} · {{ releaseEstimate(queue.plan[0].releaseAt) }}（台北時間）</template>
            <template v-else>尚未安排</template>
            <template v-if="!queue.enabled && queue.plan.length"> · 自動發布尚未啟用</template>
          </a>
        </div>
        <a v-if="homeAlerts.length" class="home-alert" href="#publishing" @click.prevent="showAlert(); emit('view-publishing')">
          <span v-if="homeAlerts.length > 1">{{ homeAlerts.length }} 篇需處理 · </span>{{ homeAlerts[0].title }} · {{ ['failed', 'verification-unknown'].includes(homeAlerts[0].state) ? releaseLabel(homeAlerts[0].state) : eligibilityReason(homeAlerts[0].reason) }}
          　查看 →
        </a>
      </template>
    </div>
    <p v-if="message" role="status">{{ safeMessage(message, '目前無法完成排程操作，請重新查看狀態後再試。') }}</p>
    <p v-if="!queue && !message" role="status">正在載入發布安排…</p>
    <template v-if="queue && !props.compact">
      <p class="release-note">每週一、四，台北時間 07:00 起 · {{ queue.enabled ? '自動發布已啟用' : '自動發布尚未啟用' }}</p>
      <ol v-if="queue.plan.length" class="upcoming">
        <li v-for="slot in queue.plan.slice(0, 3)" :key="slot.slug">
          <strong>{{ queue.items.find(item => item.slug === slot.slug)?.title ?? slot.slug }}</strong>
          <span>{{ releaseEstimate(slot.releaseAt) }}</span>
        </li>
      </ol>
      <p v-else>尚無預計發布時段</p>
      <button v-if="homeAlerts?.length" type="button" class="release-alert"
        @click="showAlert()">
        <span v-if="homeAlerts.length > 1">{{ homeAlerts.length }} 篇需處理 · </span>{{ homeAlerts[0].title }} · {{ ['failed','verification-unknown'].includes(homeAlerts[0].state) ? releaseLabel(homeAlerts[0].state) : eligibilityReason(homeAlerts[0].reason) }}　查看 →
      </button>
      <details class="release-tools" :open="toolsOpen" @toggle="toolsOpen = ($event.currentTarget as HTMLDetailsElement).open">
        <summary>所有排程與執行紀錄</summary>
        <div class="admin-select-field release-view">
          <AdminSelect label="查看內容" v-model="tab">
            <SelectItem value="預計發布">預計發布</SelectItem>
            <SelectItem value="執行紀錄">執行紀錄</SelectItem>
            <SelectItem value="需處理">需處理</SelectItem>
          </AdminSelect>
        </div>
        <ul v-if="tab !== '執行紀錄'" class="release-list">
          <li v-for="item in tab === '需處理' ? needsAttention : plannedItems" :key="item.slug">
            <div class="release-item-copy">
              <strong class="release-title">{{ item.title }}</strong>
              <span class="release-context">{{ item.seriesSlug ? (props.seriesTitles?.[item.seriesSlug] ?? '系列文章') + (item.order == null ? '' : '／第 ' + (item.order + 1) + ' 篇') : '獨立文章' }}</span>
              <span v-if="item.estimatedAt" class="release-time">{{ releaseEstimate(item.estimatedAt, item.state !== 'queued') }}</span>
              <span class="release-state">{{ scheduleStatus(queue, item.slug).label }}</span>
            </div>
            <div class="release-actions" role="group" :aria-label="`發布文章操作 ${item.title}`">
              <Collapsible class="queue-more">
                <CollapsibleTrigger>查看與調整</CollapsibleTrigger>
                <CollapsiblePanel hidden-until-found>
                  <p>{{ scheduleStatus(queue, item.slug).label }}</p>
                  <p v-if="isFixed(item.slug)">已固定時間：{{ releaseEstimate(knownFixed[item.slug]) }}</p>
                  <p v-else class="release-note">尚無固定時間的確認結果，因此不提供取消固定的操作。</p>
                  <div class="admin-select-field">
                    <AdminSelect label="處理方式" v-model="queueActions[item.slug]" placeholder="請選擇">
                      <SelectItem value="time">調整發布時間</SelectItem>
                      <SelectItem value="pause">{{ item.postPaused ? '恢復這篇的排程' : '暫停這篇的排程' }}</SelectItem>
                      <SelectItem v-if="item.reason === 'LEGACY_SCHEDULE_REQUIRES_ADOPTION'" value="auto">採用自動安排</SelectItem>
                      <SelectItem v-if="isFixed(item.slug)" value="cancel">恢復自動安排</SelectItem>
                    </AdminSelect>
                  </div>
                  <Button class="secondary-action" type="button" :disabled="busy || !queueActions[item.slug]" pending-announcement="處理中" @click="applyQueueAction(item.slug)">執行選擇</Button>
                </CollapsiblePanel>
              </Collapsible>
            </div>
          </li>
        </ul>
        <p v-if="tab === '需處理' && !needsAttention.length" class="empty">目前沒有需要處理的文章。</p>
        <p v-if="tab === '預計發布' && !plannedItems.length" class="empty">目前沒有待發布文章，請檢查文章的待發布標記與排程條件。</p>
        <ul v-if="tab === '執行紀錄'" class="release-list">
          <li v-for="r in queue.releases" :key="r.id">
            <div>
              <strong>{{ queue.items.find(i => i.slug === r.slug)?.title ?? '文章發布紀錄' }}</strong>
              <span>{{ r.unlockedAt ? '已解除原安排，保留紀錄' : releaseLabel(r.state) }} · {{ releaseEstimate(r.slot, true) }}</span>
              <span>公開頁面：{{ r.pageVerifiedAt ? '已確認' : '待確認' }}／訂閱更新：{{ r.rssGuid ? '已出現' : '待確認' }}／Telegram：尚未回報</span>
            </div>
            <div class="release-actions">
              <Button type="button" class="secondary-action" pending-announcement="處理中" @click="showDetail(r.id)">查看時間線</Button>
              <Collapsible v-if="!r.unlockedAt && ['failed','verification-unknown'].includes(r.state)">
                <CollapsibleTrigger>檢查與恢復</CollapsibleTrigger>
                <CollapsiblePanel hidden-until-found role="group" aria-label="發布紀錄恢復操作">
                  <div class="admin-select-field">
                    <AdminSelect label="處理方式" v-model="recordActions[r.id]" placeholder="請選擇">
                      <SelectItem value="check">檢查公開結果</SelectItem>
                      <SelectItem v-if="queue.enabled && r.state === 'failed'" value="retry">重試失敗的發布</SelectItem>
                      <SelectItem v-if="r.state === 'failed' && ['GIT_CONFLICT', 'ELIGIBILITY_CHANGED'].includes(r.error ?? '') && !r.unlockedAt && !r.commitSha" value="unlock">重新安排衝突文章</SelectItem>
                    </AdminSelect>
                  </div>
                  <p class="release-note">結果未知時先檢查公開頁面，不直接重複發布。</p>
                  <Button type="button" class="secondary-action" :disabled="busy || !recordActions[r.id]" pending-announcement="處理中" @click="applyRecordAction(r)">執行選擇</Button>
                </CollapsiblePanel>
              </Collapsible>
            </div>
          </li>
        </ul>
        <p v-if="tab === '執行紀錄' && !queue.releases.length" class="empty">尚無發布紀錄。</p>
        <Collapsible v-if="seriesGroups.length" class="series-release-settings">
          <CollapsibleTrigger>整個系列的安排</CollapsibleTrigger>
          <CollapsiblePanel hidden-until-found>
            <p class="release-note">這裡的暫停只影響本站安排，不代表 Substack 已解除排程。</p>
            <div v-for="group in seriesGroups" :key="group.slug" class="series-release-row">
              <strong>{{ group.title }}</strong>
              <div role="group" :aria-label="`系列排程操作 ${group.title}`">
                <Button type="button" class="secondary-action" :disabled="busy" pending-announcement="處理中" @click="control({action: group.paused ? 'resume' : 'pause',scope:'series',slug:group.slug})">{{ group.paused ? '恢復整個系列' : '暫停整個系列' }}</Button>
              </div>
            </div>
          </CollapsiblePanel>
        </Collapsible>
        <p class="release-note">Telegram 通知由外部監控處理，目前未回報。</p>
        <Collapsible v-for="blocked in queue.blockedSeries" :key="blocked.seriesSlug" class="release-blocked">
          <CollapsibleTrigger>{{ props.seriesTitles?.[blocked.seriesSlug] ?? '系列' }}：仍有待完成內容</CollapsibleTrigger>
          <CollapsiblePanel hidden-until-found>
            <ul>
              <li v-for="reason in blocked.reasons" :key="reason">{{ safeMessage(reason, '請查看系列內尚未標記待發布、缺少內容或狀態不一致的文章。') }}</li>
            </ul>
          </CollapsiblePanel>
        </Collapsible>
      </details>
        <form v-if="overrideSlug" class="release-override" @submit.prevent="previewSlot">
          <p class="eyebrow">調整發布時間</p>
          <h3>{{ queue.items.find(i => i.slug === overrideSlug)?.title ?? '選定文章' }}</h3>
          <template v-if="!preview">
            <label>
              預計發布日期
              <input ref="overrideInput" v-model="overrideDate" type="date" required @input="clearPreview">
            </label>
            <p>週一或週四，台北時間 07:00 起。先查看與其他文章的安排是否衝突。</p>
            <div role="group" aria-label="時間調整預覽操作" class="context-actions">
              <Button class="primary-action" type="submit" :disabled="busy">查看影響</Button>
              <Button class="secondary-action" type="button" @click="cancelOverride">取消</Button>
            </div>
          </template>
          <div v-else class="release-preview">
            <p v-if="preview.conflicts.length" role="alert">目前無法調整：{{ preview.conflicts.map(reason => safeMessage(reason, '這個時間已有安排或不符合發布條件，請返回修改。')).join('、') }}</p>
            <h4>影響 {{ preview.affected.length }} 篇文章</h4>
            <p class="release-note">尚未儲存。確認後才會固定時間。</p>
            <ul class="release-changes">
              <li v-for="change in preview.affected" :key="change.slug">
                <strong>{{ queue.items.find(i => i.slug === change.slug)?.title ?? '受影響文章' }}</strong>
                <dl>
                  <div>
                    <dt>原時間</dt>
                    <dd>{{ releaseEstimate(change.before) }}</dd>
                  </div>
                  <div>
                    <dt>調整後</dt>
                    <dd>{{ releaseEstimate(change.after) }}</dd>
                  </div>
                </dl>
              </li>
            </ul>
            <div role="group" aria-label="確認時間調整操作" class="context-actions">
              <Button type="button" class="primary-action" :disabled="busy || preview.conflicts.length > 0" pending-announcement="處理中" @click="control({action:'override',slug:overrideSlug,releaseAt:preview.releaseAt,version:preview.version,revision:preview.revision})">確認調整</Button>
              <Button type="button" class="secondary-action" @click="clearPreview">返回修改</Button>
            </div>
          </div>
        </form>
        <section v-if="detail" class="release-timeline" aria-label="發布事件時間線">
          <h3>發布時間線</h3>
          <Button v-if="!detail.unlockedAt && !['verified-public','failed','verification-unknown'].includes(detail.state)" type="button" class="secondary-action" :disabled="busy" @click="operation('reverify',detail.id)">檢查公開結果</Button>
          <p>公開結果：{{ releaseLabel(detail.state) }}。網站更新：{{ publicationStatusLabel(detail.deployment?.state) }}。</p>
          <p>最後確認：{{ detail.verifiedAt ?? detail.pageVerifiedAt ?? '尚未確認' }}／下次檢查：{{ detail.nextRetryAt ?? '未安排' }}</p>
          <p v-if="detail.error">{{ safeMessage(detail.error, '處理遇到問題，請先檢查公開結果，再依目前狀態處理。') }}</p>
          <Timeline aria-label="發布事件" class="release-events">
            <TimelineItem v-for="event in detail.events" :key="`${event.at}:${event.type}:${event.detail ?? ''}`">
              <TimelineTime :datetime="event.at">{{ new Date(event.at).toLocaleString('zh-TW', {timeZone:'Asia/Taipei'}) }}</TimelineTime>
              {{ releaseLabel(event.type) }}
              <span v-if="event.detail">　{{ safeMessage(event.detail, '處理紀錄已保留，請以目前公開狀態為準。') }}</span>
            </TimelineItem>
          </Timeline>
        </section>
    </template>
  </section>
</template>
<style scoped>
.upcoming{list-style:none;margin:var(--space-12) 0;padding:0}
.upcoming li{display:flex;gap:var(--space-12);justify-content:space-between;padding:var(--space-12) 0;border-bottom:1px solid var(--rule-soft);overflow-wrap:anywhere}
.upcoming span{color:var(--accent);flex-shrink:0}
.release-alert{display:block;background:none;border:none;padding:0;color:var(--danger);cursor:pointer;text-align:left}
.release-tools summary{cursor:pointer;color:var(--accent);padding:var(--space-12) 0}
@media(max-width:760px){.upcoming li{flex-direction:column;gap:var(--space-4)}}

.release-queue{padding:var(--space-20) 0;min-width:0}
.home-summary{display:grid;gap:var(--space-12);overflow-wrap:anywhere;line-height:1.6}
.home-summary h2{font-size:var(--text-heading);margin:0}
.home-summary h2 a{color:var(--ink);text-decoration:none}
.home-summary h2 a:hover{text-decoration:underline}
.writing-meter{display:flex;gap:var(--space-12);align-items:center;margin:var(--space-12) 0;font-size:var(--text-small)}
.writing-meter progress{accent-color:var(--accent);width:min(16rem,45%);height:12px}
.home-row{display:grid;grid-template-columns:6em minmax(0,1fr);gap:var(--space-8)}
.home-row>span:first-child{color:var(--muted)}
.home-alert{color:var(--danger);font-weight:650;justify-self:start}
@media(max-width:480px){.home-row{grid-template-columns:1fr;gap:0}}
.release-summary{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1.3fr) auto;gap:var(--space-20);margin:var(--space-16) 0}.release-summary dt{font-size:var(--text-small);line-height:1.7;color:var(--muted)}.release-summary dd{margin:0;font-weight:650;line-height:1.6}.release-policy{margin-block:var(--space-24);color:var(--ink-soft)}.release-policy span{margin-left:var(--space-16)}.release-policy p,.release-note,.release-context,.release-state{font-size:var(--text-small);line-height:1.7;color:var(--muted)}.release-view{display:grid;gap:var(--space-8);max-width:15rem}.release-list{list-style:none;padding:0;margin:var(--space-16) 0}.release-list>li{display:flex;justify-content:space-between;gap:var(--space-32);padding:var(--space-24) 0;border-bottom:1px solid var(--rule)}.release-list span{display:block;margin-top:var(--space-4)}.release-item-copy{min-width:0;flex:1}.release-title{font-size:var(--text-body)}.release-time{color:var(--accent);font-weight:650}.release-actions{display:flex;align-items:start;gap:var(--space-8);max-width:22rem}.queue-more{min-width:7rem}.release-actions :deep([data-slot="collapsible"]){max-width:16rem}.release-actions :deep(.admin-select){width:100%}.release-queue input{min-height:var(--control-size);border:1px solid var(--rule);border-radius:var(--radius-control);background:var(--paper);color:var(--ink);font:inherit;font-size:var(--text-body);padding:var(--space-8) var(--space-8);max-width:100%}.release-queue label{display:grid;gap:var(--space-8);font-size:var(--text-small);line-height:1.7;color:var(--muted)}.release-queue :deep([data-slot="collapsible-trigger"]){min-height:var(--control-size);cursor:pointer;color:var(--accent);padding:var(--space-8) 0}.release-queue button{min-height:var(--control-size);font-size:var(--text-body)}.series-release-settings,.release-blocked{border-top:1px solid var(--rule);margin-top:var(--space-16);padding-top:var(--space-8)}.series-release-row{display:flex;align-items:center;justify-content:space-between;gap:var(--space-16);padding:var(--space-16) 0}.release-override,.release-timeline{padding:var(--space-24);margin-top:var(--space-24);background:var(--paper-deep);border:1px solid var(--rule)}.release-override h3{font-size:var(--text-heading)}.release-preview{margin-top:var(--space-16)}.release-changes{list-style:none;padding:0}.release-changes>li{padding:var(--space-16) 0;border-bottom:1px solid var(--rule)}.release-changes dl{display:grid;grid-template-columns:1fr 1fr;gap:var(--space-16)}.release-changes dd{margin:0}.release-changes dt{font-size:var(--text-small);line-height:1.7;color:var(--muted)}.queue-item-detail{margin-top:var(--space-16);font-size:var(--text-small);line-height:1.7}.release-timeline{overflow-wrap:anywhere}@media(max-width:760px){.release-summary{grid-template-columns:1fr}.release-list>li{flex-direction:column;gap:var(--space-16)}.release-actions{max-width:100%;flex-wrap:wrap}.release-policy span{display:block;margin-left:0}.series-release-row{align-items:start;flex-direction:column}.release-changes dl{grid-template-columns:1fr}.release-override{padding:var(--space-16)}}
/* Shared disclosure and field/action rhythm; actual distances are browser-verified. */
.release-actions :deep([data-slot="collapsible-panel"]) > button { margin-top:var(--space-16); }
.release-actions :deep([data-slot="collapsible-panel"]) > p { margin-bottom:var(--space-12); }
.release-actions :deep([data-slot="collapsible-panel"]) > .admin-select-field + p { margin-top:var(--space-8); margin-bottom:0; }
.release-override { display:grid; gap:var(--space-12); }
.release-override > p, .release-override > h3 { margin:0; }
.release-override > .context-actions { margin-top:var(--space-4); }
.release-preview { display:grid; gap:var(--space-12); margin-top:0; }
.release-preview > p, .release-preview > h4, .release-preview > ul { margin:0; }
.release-preview > ul:empty { display:none; }
.release-preview > .context-actions { margin-top:var(--space-4); }
.release-blocked :deep([data-slot="collapsible-panel"]) > ul { margin:0; padding-left:var(--space-24); }
.release-events { font: inherit; }
</style>
