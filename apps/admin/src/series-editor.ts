import YAML from 'yaml';
import type { QueueView, SeriesSource } from '@gcake/admin-contract';
import { releaseEstimate, releaseLabel } from './release-presentation';

export interface AdminSeriesPost { slug: string; status: string; workingTitle?: string }
export interface AdminSeriesSection { id: string; title: string; status: string; posts: AdminSeriesPost[]; [key: string]: unknown }
export interface AdminSeriesManifest { slug: string; title: string; status: string; sections: AdminSeriesSection[]; [key: string]: unknown }

export function parseSeriesManifest(source: string): AdminSeriesManifest {
  const manifest = YAML.parse(source) as AdminSeriesManifest;
  if (!manifest || typeof manifest.slug !== 'string' || !Array.isArray(manifest.sections)) throw new Error('INVALID_SERIES');
  return manifest;
}

export function seriesOrdinal(manifest: AdminSeriesManifest, section: number, index: number) {
  return manifest.sections.slice(0, section).reduce((n, chapter) => n + chapter.posts.length, index + 1);
}

function writingTarget(manifest: AdminSeriesManifest) {
  const next = (manifest.editorial as { nextPost?: string } | undefined)?.nextPost;
  const posts = manifest.sections.flatMap(section => section.posts);
  const index = posts.findIndex(post => post.slug === next);
  const post = posts[index];
  if (!next || !post || !['planned', 'draft'].includes(post.status)) return;
  return { slug: next, number: index + 1, title: post.workingTitle?.trim() };
}

export function nextWritingTarget(item: SeriesSource) {
  try {
    const manifest = parseSeriesManifest(item.source);
    const posts = manifest.sections.flatMap(section => section.posts);
    if (manifest.slug !== item.slug || posts.length !== item.postCount ||
        ((manifest.source as { type?: string } | undefined)?.type ?? 'local') !== 'local') return;
    const target = writingTarget(manifest);
    if (!target?.title || !/^[a-z0-9][a-z0-9-]*$/.test(target.slug) || posts.filter(post => post.slug === target.slug).length !== 1) return;
    const current = (manifest.editorial as { currentPost?: string }).currentPost;
    if (item.writingFinalized != null && (item.writingFinalized !== target.number - 1 ||
        current !== posts[target.number - 2]?.slug)) return;
    const post = posts[target.number - 1];
    const section = manifest.sections.find(section => section.posts.includes(post));
    if (!section?.id) return;
    return {
      ...target, title: target.title, status: post.status, baseCommitSha: item.baseCommitSha,
      membership: { slug: item.slug, title: item.title, sectionId: section.id, position: section.posts.indexOf(post) },
    };
  } catch {
    return undefined;
  }
}

export function seriesOverview(item: SeriesSource, queue?: QueueView) {
  const unknown = { order: [], next: '篇目待確認', publication: '發布狀態待確認' };
  try {
    const manifest = parseSeriesManifest(item.source);
    const posts = manifest.sections.flatMap(section => section.posts);
    if (manifest.slug !== item.slug || posts.length !== item.postCount) return unknown;
    const target = writingTarget(manifest);
    const members = queue?.items.filter(row => row.seriesSlug === item.slug) ?? [];
    const plan = queue?.plan.filter(slot => members.some(row => row.slug === slot.slug)) ?? [];
    const order = posts.map((post, index) => {
      const record = queue?.releases.find(r => !r.unlockedAt && r.slug === post.slug && r.seriesSlug === item.slug);
      const row = members.find(r => r.slug === post.slug);
      const scheduled = plan.find(p => p.slug === post.slug);
      const marker = ({planned:'規劃中', draft:'未列入排程', ready:'待發布', published:'已標記公開'} as Record<string,string>)[post.status];
      const state = record ? releaseLabel(record.state) : row?.postPaused || row?.seriesPaused ? '已暫停' :
        scheduled ? releaseEstimate(scheduled.releaseAt) : marker ?? '狀態待確認';
      return { ...post, state, release:record?.state, number:index + 1, next:target?.slug === post.slug };
    });
    const next = target?.title ? `第 ${target.number} 篇・${target.title}` :
      !posts.length ? '尚未規劃' : item.writingFinalized === posts.length && !target ? '全系列已定稿' : unknown.next;
    if (!queue) return { order, next, publication: unknown.publication };
    const slot = plan.find(entry => order.some(post => post.slug === entry.slug));
    const scheduled = order.find(post => post.slug === slot?.slug);
    const notes = [];
    const verified = order.filter(post => post.release === 'verified-public').length;
    if (verified) notes.push(`已確認公開 ${verified} 篇`);
    for (const post of order) {
      if (post.release && post.release !== 'verified-public')
        notes.push(`第 ${post.number} 篇${post.state}`);
    }
    if (members.some(row => row.seriesPaused)) notes.push('系列已暫停');
    else if (slot && scheduled) notes.push(`第 ${scheduled.number} 篇${releaseEstimate(slot.releaseAt)}${queue.enabled ? '' : '（自動發布未啟用）'}`);
    else if (order.some(post => post.status === 'published' && !post.release)) notes.push('公開結果待確認');
    else if (order.some(post => post.status === 'ready' && !post.release)) notes.push('待發布，尚無預計時段');
    else if (!notes.length) notes.push('尚未安排');
    return { order, next, publication: notes.join(' · ') };
  } catch {
    return unknown;
  }
}

export function serializeSeriesManifest(manifest: AdminSeriesManifest): string {
  return YAML.stringify(manifest, { lineWidth: 0 });
}

export function createSeriesManifest(title: string, slug: string): AdminSeriesManifest {
  return {
    slug,
    title: title.trim(),
    status: 'planned',
    featured: false,
    editorial: { currentPost: undefined, nextPost: undefined },
    source: { type: 'local' },
    canonical: { mode: 'local' },
    sections: [],
  };
}

export function updateSeriesMetadata(
  manifest: AdminSeriesManifest,
  patch: Partial<Pick<AdminSeriesManifest, 'title' | 'slug'>>,
): AdminSeriesManifest {
  return { ...manifest, ...patch };
}

export function seriesDeleteConfirmation(title: string, postCount: number): string {
  const articles = postCount > 0 ? ` ${postCount} 篇文章` : '文章';
  return `確定刪除系列「${title}」？這會移除系列設定，但不會刪除${articles}；原系列文章會成為無系列文章。`;
}

export function addSeriesSection(manifest: AdminSeriesManifest): AdminSeriesManifest {
  const existingIds = new Set(manifest.sections.map((section) => section.id));
  let chapterNumber = 1;
  while (existingIds.has(`chapter-${chapterNumber}`)) chapterNumber += 1;
  return {
    ...manifest,
    sections: [
      ...manifest.sections,
      { id: `chapter-${chapterNumber}`, title: '新章節', status: 'planned', posts: [] },
    ],
  };
}

export function updateSeriesSection(
  manifest: AdminSeriesManifest,
  sectionId: string,
  patch: Partial<Pick<AdminSeriesSection, 'id' | 'title' | 'status'>>,
): AdminSeriesManifest {
  return {
    ...manifest,
    sections: manifest.sections.map((section) => section.id === sectionId ? { ...section, ...patch } : section),
  };
}

export function moveSeriesSection(manifest: AdminSeriesManifest, index: number, delta: -1 | 1): AdminSeriesManifest {
  const target = index + delta;
  if (target < 0 || target >= manifest.sections.length) return manifest;
  const sections = manifest.sections.map((section) => ({ ...section, posts: section.posts.map((post) => ({ ...post })) }));
  const [section] = sections.splice(index, 1);
  if (section) sections.splice(target, 0, section);
  return { ...manifest, sections };
}

export function removeEmptySeriesSection(manifest: AdminSeriesManifest, sectionId: string): AdminSeriesManifest {
  const section = manifest.sections.find((item) => item.id === sectionId);
  if (!section || section.posts.length > 0) return manifest;
  return { ...manifest, sections: manifest.sections.filter((item) => item.id !== sectionId) };
}

export function moveSeriesPost(manifest: AdminSeriesManifest, sectionId: string, index: number, delta: -1 | 1): AdminSeriesManifest {
  return {
    ...manifest,
    sections: manifest.sections.map((section) => {
      if (section.id !== sectionId) return section;
      const target = index + delta;
      if (target < 0 || target >= section.posts.length) return section;
      const posts = section.posts.map((post) => ({ ...post }));
      const [post] = posts.splice(index, 1);
      if (post) posts.splice(target, 0, post);
      return { ...section, posts };
    }),
  };
}

export function addSeriesPost(
  manifest: AdminSeriesManifest,
  sectionId: string,
  post: AdminSeriesPost,
): AdminSeriesManifest {
  if (manifest.sections.some((section) => section.posts.some((item) => item.slug === post.slug))) return manifest;
  return {
    ...manifest,
    sections: manifest.sections.map((section) => section.id === sectionId
      ? { ...section, posts: [...section.posts, { ...post }] }
      : section),
  };
}
