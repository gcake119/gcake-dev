import type { DeploymentObservation } from '@gcake/admin-contract';

const LEGACY_DATE = /^\d{4}-\d{2}-\d{2}$/;
const OFFSET_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function parsePublicationInstant(source: string): Date {
  const normalized = LEGACY_DATE.test(source) ? `${source}T00:00:00+08:00` : source;
  if (!LEGACY_DATE.test(source) && !OFFSET_DATE_TIME.test(source)) throw new Error('INVALID_PUBLICATION_TIME');
  const instant = new Date(normalized);
  if (!Number.isFinite(instant.getTime())) throw new Error('INVALID_PUBLICATION_TIME');
  const [year, month, day] = source.slice(0, 10).split('-').map(Number);
  if (year !== Number(source.slice(0, 4)) || month < 1 || month > 12 || day < 1 || day > 31) throw new Error('INVALID_PUBLICATION_TIME');
  const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(instant);
  if (LEGACY_DATE.test(source) && parts !== source) throw new Error('INVALID_PUBLICATION_TIME');
  return instant;
}

function taipeiMinute(instant: Date): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(instant).replace(' ', 'T');
}

export function serializeTaipeiSchedule(date: string, time: string): string {
  const value = `${date}T${time}:00+08:00`;
  const instant = parsePublicationInstant(value);
  const local = taipeiMinute(instant);
  if (local !== `${date}T${time}`) throw new Error('INVALID_PUBLICATION_TIME');
  return value;
}

export function applyTaipeiSchedule(source: string, date: string, time: string): string {
  let value = serializeTaipeiSchedule(date, time);
  const original = readScheduleValue(source);
  // The editor has minute precision. Reapplying unchanged fields must not truncate seconds.
  if (original && OFFSET_DATE_TIME.test(original) && taipeiMinute(parsePublicationInstant(original)) === date + 'T' + time) {
    value = value.slice(0, 16) + original.slice(16).replace(/(Z|[+-]\d{2}:\d{2})$/, '+08:00');
  }
  const match = source.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) throw new Error('INVALID_FRONTMATTER');
  const frontmatter = match[1]!;
  const next = /^publishedAt:/m.test(frontmatter)
    ? frontmatter.replace(/^publishedAt:.*$/m, `publishedAt: ${value}`)
    : `${frontmatter}\npublishedAt: ${value}`;
  return source.replace(match[0], `---\n${next}\n---\n`);
}

export function readScheduleValue(source: string): string | undefined {
  const header = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  const value = header?.match(/^publishedAt:[ \t]*(["']?)([^\s"']+)\1[ \t]*$/m)?.[2];
  if (!value) return undefined;
  try {
    parsePublicationInstant(value);
    // Check the source calendar date before an offset can move it to another day.
    const day = value.slice(0, 10);
    if (new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) !== day) return undefined;
    return value;
  } catch {
    return undefined;
  }
}

export function readScheduleFields(source: string): { date: string; time: string } | undefined {
  const value = readScheduleValue(source);
  if (!value) return undefined;
  const local = taipeiMinute(parsePublicationInstant(value));
  return { date: local.slice(0, 10), time: local.slice(11) };
}

export type ScheduleState = 'scheduled' | 'due-awaiting-build' | 'deployed-visible';

export function schedulePresentation(
  publishedAt: string,
  deployment?: Pick<DeploymentObservation, 'state' | 'completedAt'>,
  now = new Date(),
): { state: ScheduleState; label: string; detail: string } {
  const due = parsePublicationInstant(publishedAt);
  if (due.getTime() > now.getTime()) return {
    state: 'scheduled', label: '已排程', detail: '到達台北時間後，仍要等待一次成功的靜態部署才會出現在公開網站。',
  };
  const deployedAfterDue = deployment?.state === 'deployed'
    && !!deployment.completedAt
    && new Date(deployment.completedAt).getTime() >= due.getTime();
  if (!deployedAfterDue) return {
    state: 'due-awaiting-build', label: '時間已到，等待部署', detail: '排程時間已到，但尚無排程後完成的部署，因此不能視為已公開。',
  };
  return {
    state: 'deployed-visible', label: '排程後部署已完成', detail: '排程時間已到，後續部署也已完成；仍需以公開頁面驗證最終結果。',
  };
}
