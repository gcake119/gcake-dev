import type { QueueView } from '@gcake/admin-contract';
import { statusPresentation, type DraftStatus } from './substack-status';

const labels: Record<string, string> = {
  'waiting-eligibility': '待排程',
  queued: '可排程',
  'committed-slot': '時段已鎖定',
  publishing: '發布中',
  'awaiting-verification': '待公開確認',
  'verified-public': '已公開驗證',
  failed: '發布失敗',
  'verification-unknown': '驗證異常',
  paused: '已暫停',
};
export const releaseLabel = (state: string) => labels[state] ?? '狀態待確認';
export function releaseEstimate(at?: string, locked = false) {
  if (!at) return '尚無預計時段';
  return (
    (locked ? '鎖定 ' : '預計 ') +
    new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(at)) +
    ' 起'
  );
}
export function seriesProgress(manifest: { sections: readonly { posts: readonly { status: string }[] }[] }) {
  const posts = manifest.sections.flatMap((s) => s.posts);
  return {
    ready: posts.filter((p) => ['ready', 'published'].includes(p.status)).length,
    published: posts.filter((p) => p.status === 'published').length,
    total: posts.length,
  };
}
export const eligibilityReason = (code?: string) =>
  ({
    PAUSED: '已暫停',
    SERIES_PREDECESSOR_HELD: '前一篇尚未恢復候選資格，後續篇目暫緩。',
    INCOMPLETE_SERIES: '系列尚未符合排程條件，或檔案與狀態不一致。',
    LEGACY_SCHEDULE_REQUIRES_ADOPTION: '保留舊日期；請明確選擇自動排程後才納入候選。',
    MISSED_FIXED_SLOT: '固定時段已錯過，請取消固定並重新預覽。',
  })[code ?? ''] ??
  (code ? '排程條件待確認，請查看文章與系列狀態。' : '符合排程條件');

type Schedule = Pick<QueueView, 'items' | 'releases' | 'plan' | 'blockedSeries' | 'enabled'>;

export function seriesHold(queue: Schedule | undefined, seriesSlug?: string) {
  if (!seriesSlug) return;
  const reasons = queue?.blockedSeries.filter(row => row.seriesSlug === seriesSlug).flatMap(row => row.reasons) ?? [];
  const incomplete = new Set(reasons.filter(reason => reason.startsWith('Incomplete post: ')));
  const holds = [
    incomplete.size ? `系列還有 ${incomplete.size} 篇未標記待發布` : '',
    reasons.includes('SERIES_RELEASE_APPROVAL_REQUIRED') && '等待系列發布授權',
    reasons.includes('MANIFEST_PAUSED') && '系列已暫停',
    reasons.includes('FUTURE_PREDECESSOR') && '等待前篇發布日期',
    reasons.some(reason => ['STARTED_SERIES_ORDER_CHANGED','NONCONTIGUOUS_PUBLICATION'].includes(reason)) && '請核對系列發布順序',
  ].filter(Boolean);
  if (holds.length) return holds.join(' · ');
  if (reasons.length) return '請核對系列篇目與文章狀態';
}

export function scheduleStatus(queue: Schedule | undefined, slug: string): {label: string; time?: string} {
  const unknown = { label: '排程待確認' };
  if (!queue) return unknown;
  const records = queue.releases.filter(row => !row.unlockedAt && row.slug === slug);
  if (records.length > 1) return { label: '紀錄待確認' };
  const automation = queue.enabled ? '' : ' · 自動發布未啟用';
  const record = records[0];
  if (record) return {
    label: releaseLabel(record.state),
    time: record.state === 'committed-slot' && record.slot ? releaseEstimate(record.slot,true) + '（台北時間）' + automation : undefined,
  };
  const item = queue.items.find(row => row.slug === slug);
  if (item?.postPaused || item?.seriesPaused || item?.state === 'paused') return {label:'已暫停'};
  if (item?.reason && item.reason !== 'INCOMPLETE_SERIES') return {label:eligibilityReason(item.reason)};
  const hold = seriesHold(queue,item?.seriesSlug);
  if (hold || item?.reason) return {label:hold ?? eligibilityReason(item?.reason)};
  const slot = queue.plan.find(row => row.slug === slug);
  if (slot) return {label:'預計發布',time:releaseEstimate(slot.releaseAt) + '（台北時間）' + automation};
  if (item?.state === 'queued' && item.contentStatus === 'ready')
    return {label:'可排程 · 尚無預計時段' + automation};
  return unknown;
}

// Match by article, never by title or list position. Only this Substack page is known.
export function publicationResults(
  queue: Schedule | undefined,
  drafts: readonly DraftStatus[], titles?: Record<string,string>,
) {
  const platform = new Map(drafts.map(row => [row.slug, {row,view:statusPresentation(row)}]));
  const active = (queue?.releases ?? []).filter(r => !r.unlockedAt);
  const ready = queue?.items.filter(row => row.contentStatus === 'ready').map(row => row.slug) ?? [];
  const listed = new Set([...active.map(r => r.slug), ...(queue?.plan ?? []).map(p => p.slug), ...ready]);
  const slugs = new Set([...listed, ...platform.keys()]);
  return [...slugs].map(slug => {
    const item = platform.get(slug);
    const status = scheduleStatus(queue,slug);
    const blog = !queue ? '尚未取得' : !listed.has(slug) ? '尚無發布紀錄' : status.label;
    return {slug, title:titles?.[slug] ?? queue?.items.find(i => i.slug === slug)?.title ?? slug,
      blog, schedule:status.time, publication:item?.view.publication, attention:item?.view.attention ||
        (item && (item.row.sync.unresolvedOperation || ['conflict','foreground-required','reconciliation-required'].includes(item.row.sync.status) ||
          item.row.publication.state === 'reconciliation_required') ? '需人工查核' : '')};
  });
}
