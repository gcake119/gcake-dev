import { createHash } from 'node:crypto';
import matter from 'gray-matter';
import { parse } from 'yaml';
import { z } from 'zod';

export const manifestSchema = z.object({
  schemaVersion: z.literal(1), source: z.literal('gcake119/ithome-2026'),
  revision: z.string().regex(/^[a-f0-9]{40}$/), builtAt: z.iso.datetime(),
  publicationState: z.enum(['active', 'completed']),
  posts: z.array(z.object({ day: z.number().int().min(1).max(30), slug: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) })).max(30),
}).superRefine((m, ctx) => {
  if (new Set(m.posts.map(p => p.day)).size !== m.posts.length || m.posts.some(p => p.slug !== `day-${String(p.day).padStart(2, '0')}`)) ctx.addIssue({ code: 'custom', message: 'Invalid or duplicate Day' });
  if ((m.publicationState === 'completed') !== (m.posts.length === 30)) ctx.addIssue({ code: 'custom', message: 'Publication state contradicts public count' });
});

export async function collectSnapshot(input: unknown, fetchText: (url: string) => Promise<string>) {
  const manifest = manifestSchema.parse(input);
  const posts = [];
  for (const entry of manifest.posts) {
    const sourceUrl = `https://raw.githubusercontent.com/${manifest.source}/${manifest.revision}/src/content/ironman/${entry.slug}.md`;
    const markdown = await fetchText(sourceUrl);
    if (createHash('sha256').update(markdown).digest('hex') !== entry.sha256) throw new Error(`Source hash mismatch: ${entry.slug}`);
    const parsed = matter(markdown);
    if (parsed.data.day !== entry.day || parsed.data.draft !== false || !parsed.content.trim() || typeof parsed.data.title !== 'string' || !Number.isFinite(new Date(parsed.data.publishDate).getTime())) throw new Error(`Invalid public article: ${entry.slug}`);
    posts.push({ sha256: entry.sha256, slug: entry.slug, day: entry.day, sourceUrl, markdown, canonicalUrl: `https://gcake119.github.io/ithome-2026/day/${String(entry.day).padStart(2, '0')}/` });
  }
  return { generated: true, generatedAt: new Date().toISOString(), source: manifest.source, revision: manifest.revision, sourceBuiltAt: manifest.builtAt, publicationState: manifest.publicationState, posts };
}

/** After completion validate entirely offline; never contact the retired source. */
export async function resumeOrSync(previous: unknown, fetchText: (url: string) => Promise<string>) {
  const prior = z.object({ source: z.literal('gcake119/ithome-2026'), publicationState: z.enum(['active', 'completed']), revision: z.string().regex(/^[a-f0-9]{40}$/), sourceBuiltAt: z.iso.datetime(), posts: z.array(z.object({ day: z.number(), slug: z.string(), markdown: z.string(), sha256: z.string().optional() })) }).parse(previous);
  if (prior.publicationState === 'completed') {
    const manifest = manifestSchema.parse({ schemaVersion: 1, source: prior.source, revision: prior.revision, builtAt: prior.sourceBuiltAt, publicationState: 'completed', posts: prior.posts });
    const bodies = new Map(prior.posts.map(p => [p.slug, p.markdown]));
    const verified = await collectSnapshot(manifest, async url => bodies.get(url.split('/').at(-1)!.replace(/\.md$/, ''))!);
    return { ...verified, frozen: true };
  }
  const manifest = JSON.parse(await fetchText('https://gcake119.github.io/ithome-2026/blog-sync.json'));
  return collectSnapshot(manifest, fetchText);
}

function checkWrittenDate(markdown: string, slug: string, scheduledDay?: string) {
  // Keep the raw header on repeated reads. Bare YAML timestamps may already have rolled over.
  const header = matter(markdown, {});
  const value = header.data.publishDate instanceof Date
    ? parse(header.matter, {
        merge: true,
        // Preserve explicitly tagged !!timestamp values as well as ordinary dates.
        customTags: [{ tag: 'tag:yaml.org,2002:timestamp', resolve: (value: string) => value }],
      }).publishDate
    : header.data.publishDate;
  if (scheduledDay) {
    // The published source requires a top-level, day-only scalar, optionally quoted.
    const raw = /^publishDate:[ \t]*(.*)$/m.exec(header.matter)?.[1].trim();
    if (value !== scheduledDay || ![scheduledDay, `"${scheduledDay}"`, `'${scheduledDay}'`].includes(raw ?? '')) {
      throw new Error(`Invalid publication date: ${slug} (expected ${scheduledDay}, owner review required)`);
    }
    return;
  }
  if (typeof value !== 'string') return;

  // Compare the written calendar day without applying the timestamp's UTC offset.
  const text = value.trim().replace(/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+/i, '');
  const iso = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?!\d)/.exec(text);
  if (iso) {
    const [, year, month, day] = iso;
    const calendar = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    if (new Date(calendar).getUTCDate() === Number(day)) return;
  } else {
    const monthFirst = /^(?:\d{1,2}|[a-z]+)[-./ ]+(\d{1,2}),?[-./ ]+\d{4}(?!\d)/i;
    const dayFirst = /^(\d{1,2})[-./ ]+[a-z]+[-./ ]+\d{4}(?!\d)/i;
    const date = monthFirst.exec(text) ?? dayFirst.exec(text);
    if (!date || new Date(`${date[0]} UTC`).getUTCDate() === Number(date[1])) return;
  }
  throw new Error(`Invalid publication date: ${slug}`);
}

/** Current delivery contract: an independent completed manifest is the trust anchor. */
export async function restoreCompletedSnapshot(previous: unknown, pinned: unknown) {
  const expected = manifestSchema.parse(pinned);
  if (expected.publicationState !== 'completed') throw new Error('COMPLETED_MANIFEST_REQUIRED');
  const candidate = z.object({
    source: z.literal('gcake119/ithome-2026'), publicationState: z.literal('completed'),
    revision: z.string(), posts: z.array(z.object({day:z.number(),slug:z.string(),sha256:z.string()})).length(30),
  }).parse(previous);
  if (candidate.revision !== expected.revision) throw new Error('COMPLETED_REVISION_MISMATCH');
  for (const entry of expected.posts) {
    const post = candidate.posts.find(p => p.day === entry.day && p.slug === entry.slug);
    if (post?.sha256 !== entry.sha256) throw new Error(`Completed hash mismatch: ${entry.slug}`);
  }
  const restored = await resumeOrSync(previous, async () => { throw new Error('RETIRED_SOURCE_FORBIDDEN'); });
  // Only this revision has a confirmed 30-day schedule in ithome.config.json.
  const scheduled = expected.revision === 'bad9d573e90b068abbd87e63e58969694dee2053';
  for (const post of restored.posts) {
    const day = scheduled ? new Date(Date.UTC(2026, 8, 9 + post.day - 1)).toISOString().slice(0, 10) : undefined;
    checkWrittenDate(post.markdown, post.slug, day);
  }
  return restored;
}
