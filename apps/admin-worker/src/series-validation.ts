import YAML from 'yaml';

type PostStatus = 'planned' | 'draft' | 'ready' | 'published';
type SectionStatus = 'planned' | 'active' | 'completed';

export interface SeriesPost { readonly slug: string; readonly status: PostStatus; readonly workingTitle?: string }
export interface SeriesSection {
  readonly id: string; readonly title: string; readonly status: SectionStatus; readonly posts: readonly SeriesPost[];
}
export interface SeriesManifestInput {
  readonly slug: string; readonly title: string; readonly status: string;
  readonly source?: { readonly type?: 'local' | 'external' };
  readonly sections: readonly SeriesSection[];
  readonly editorial?: { readonly currentPost?: string; readonly nextPost?: string };
  readonly [key: string]: unknown;
}

export class InvalidSeriesError extends Error {
  readonly code = 'INVALID_SERIES' as const;
  constructor(readonly issues: readonly string[]) { super(issues.join('；')); }
}

const POST_STATUSES = new Set(['planned', 'draft', 'ready', 'published']);
const SECTION_STATUSES = new Set(['planned', 'active', 'completed']);

export function validateSeries(
  manifest: SeriesManifestInput,
  options: { readonly existingMarkdownSlugs: ReadonlySet<string>; readonly otherSeriesSlugs?: ReadonlySet<string> },
): void {
  const issues: string[] = [];
  if (typeof manifest.title !== 'string' || !manifest.title.trim()) issues.push('系列名稱不可為空白');
  if (!/^[a-z0-9][a-z0-9-]*$/.test(manifest.slug)) issues.push('系列 slug 不合法');
  if (options.otherSeriesSlugs?.has(manifest.slug)) issues.push('系列 slug 重複');
  const sections = new Set<string>();
  const posts = new Set<string>();
  for (const section of manifest.sections ?? []) {
    if (!section.id || sections.has(section.id)) issues.push(`段落 ID 重複：${section.id}`);
    sections.add(section.id);
    if (!SECTION_STATUSES.has(section.status)) issues.push(`段落狀態不合法：${section.status}`);
    for (const post of section.posts ?? []) {
      if (posts.has(post.slug)) issues.push(`文章重複：${post.slug}`);
      posts.add(post.slug);
      if (!POST_STATUSES.has(post.status)) issues.push(`文章狀態不合法：${post.status}`);
      if (manifest.source?.type !== 'external' && post.status !== 'planned' && !options.existingMarkdownSlugs.has(post.slug)) {
        issues.push(`找不到 Markdown：${post.slug}`);
      }
    }
  }
  for (const pointer of [manifest.editorial?.currentPost, manifest.editorial?.nextPost]) {
    if (pointer && !posts.has(pointer)) issues.push(`編輯指標無效：${pointer}`);
  }
  if (issues.length) throw new InvalidSeriesError(issues);
}

export function validateAndSerializeSeries(
  manifest: SeriesManifestInput,
  options: { readonly existingMarkdownSlugs: ReadonlySet<string>; readonly otherSeriesSlugs?: ReadonlySet<string> },
): { readonly yaml: string; readonly pathsToWrite: readonly [string] } {
  validateSeries(manifest, options);
  return {
    yaml: YAML.stringify(manifest, { lineWidth: 0 }),
    pathsToWrite: [`src/content/series/${manifest.slug}.yaml`],
  };
}

export function reorderSeriesPosts(
  manifest: SeriesManifestInput,
  sectionId: string,
  orderedSlugs: readonly string[],
): SeriesManifestInput {
  const sections = manifest.sections.map((section) => {
    if (section.id !== sectionId) return section;
    const bySlug = new Map(section.posts.map((post) => [post.slug, post]));
    if (orderedSlugs.length !== section.posts.length || orderedSlugs.some((slug) => !bySlug.has(slug))) {
      throw new InvalidSeriesError(['排序必須包含段落內所有文章且不可重複']);
    }
    return { ...section, posts: orderedSlugs.map((slug) => bySlug.get(slug)!) };
  });
  if (!sections.some((section) => section.id === sectionId)) throw new InvalidSeriesError([`找不到段落：${sectionId}`]);
  return { ...manifest, sections };
}

export function writingOverview(content: string) {
  const parts = content.split(/(?=^## )/m);
  const sections = parts.filter(part => /^## 目前總覽[ \t]*\r?$/m.test(part));
  if (sections.length !== 1) return;
  const lines = sections[0].split(/\r?\n/).filter(line => line.startsWith('- 已討論並正式定稿'));
  const match = lines.length === 1 && /^- 已討論並正式定稿：([0-9]+) 篇。$/.exec(lines[0]);
  if (match) return { section: sections[0], count: Number(match[1]) };
}

export function advanceWriting(manifest: SeriesManifestInput, slug: string, content: string) {
  const overview = writingOverview(content);
  const posts = manifest.sections.flatMap(section => section.posts);
  const index = posts.findIndex(post => post.slug === slug);
  if (!overview || overview.count !== index || manifest.source?.type === 'external' ||
      manifest.editorial?.nextPost !== slug || !['planned','draft'].includes(posts[index].status) ||
      manifest.editorial.currentPost !== posts[index-1]?.slug) return;
  const next = posts[index + 1];
  if (next && (!next.workingTitle?.trim() || /[\r\n]/.test(next.workingTitle) || !['planned','draft'].includes(next.status))) return;
  const pointers = overview.section.split(/\r?\n/).filter(line => line.startsWith('- 下一篇：'));
  const pointer = pointers.length === 1 && /^- 下一篇：第 (\d+) 篇〈(.+)〉(?:（候選標題）)?。?$/.exec(pointers[0]);
  if (!pointer || Number(pointer[1]) !== index + 1 || pointer[2] !== posts[index].workingTitle?.trim()) return;
  const count = index + 1;
  const nextLabel = next ? `第 ${count + 1} 篇〈${next.workingTitle!.trim()}〉（候選標題）。` : '全系列已定稿。';
  const section = overview.section
    .replace(/^- 已討論並正式定稿：\d+ 篇。/m, `- 已討論並正式定稿：${count} 篇。`)
    .replace(pointers[0], () => `- 下一篇：${nextLabel}`)
    .replace(/^- 發布狀態：第 [^。\r\n]*正文與 manifest 均為 draft[^。\r\n]*。/m,
      '- 發布狀態：寫作定稿不改變發布資格或排程。');
  const history = content.replace(overview.section, () => section)
    .replace(/^> 狀態：.*更新至第 \d+ 篇定稿。$/m, `> 狀態：更新至第 ${count} 篇定稿。`);
  const followUp = next
    ? `## 第 ${count + 1} 篇啟動\n\n${nextLabel}寫作提示待補，請先核對系列企劃與上一篇定稿。`
    : '全系列已定稿。發布安排另行確認。';
  const handoff = `${history.trimEnd()}\n\n## 第 ${count} 篇寫作定稿\n\n已確認儲存的草稿（${slug}）定稿。先前的啟動提示保留作為歷史紀錄。\n\n${followUp}\n`;
  const updated = {
    ...manifest,
    editorial: { ...manifest.editorial, currentPost: slug, nextPost: next?.slug },
    sections: manifest.sections.map(section => ({ ...section, posts: section.posts.map(post =>
      post.slug === slug ? { ...post, status: 'draft' as const } : post) })),
  };
  return { manifest: updated, handoff, count };
}
