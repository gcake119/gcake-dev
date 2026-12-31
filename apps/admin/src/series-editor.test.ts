import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addSeriesSection,
  addSeriesPost,
  createSeriesManifest,
  moveSeriesPost,
  moveSeriesSection,
  parseSeriesManifest,
  nextWritingTarget,
  seriesOverview,
  removeEmptySeriesSection,
  serializeSeriesManifest,
  seriesDeleteConfirmation,
  updateSeriesMetadata,
  updateSeriesSection,
} from './series-editor';

test('reordering is local UI state and preserves every post', () => {
  const original = parseSeriesManifest('slug: demo\ntitle: Demo\nstatus: active\nsections:\n  - id: one\n    title: One\n    status: active\n    posts:\n      - slug: a\n        status: planned\n      - slug: b\n        status: planned\n');
  const moved = moveSeriesPost(original, 'one', 1, -1);
  assert.deepEqual(moved.sections[0]?.posts.map((post) => post.slug), ['b', 'a']);
  assert.deepEqual(original.sections[0]?.posts.map((post) => post.slug), ['a', 'b']);
});

test('adding a section creates the next unique chapter without mutating the source manifest', () => {
  const original = parseSeriesManifest('slug: demo\ntitle: Demo\nstatus: active\nsections:\n  - id: chapter-1\n    title: One\n    status: active\n    posts: []\n  - id: chapter-3\n    title: Three\n    status: planned\n    posts: []\n');

  const updated = addSeriesSection(original);

  assert.equal(updated.sections.at(-1)?.id, 'chapter-2');
  assert.equal(updated.sections.at(-1)?.title, '新章節');
  assert.equal(updated.sections.at(-1)?.status, 'planned');
  assert.deepEqual(updated.sections.at(-1)?.posts, []);
  assert.equal(original.sections.length, 2);
});

test('section details, order, and empty-section removal are editable without losing posts', () => {
  const original = parseSeriesManifest('slug: demo\ntitle: Demo\nstatus: active\nsections:\n  - id: one\n    title: One\n    status: active\n    posts:\n      - slug: a\n        status: planned\n  - id: two\n    title: Two\n    status: planned\n    posts: []\n');

  const edited = updateSeriesSection(original, 'one', { id: 'chapter-1', title: '第一章', status: 'completed' });
  const moved = moveSeriesSection(edited, 1, -1);
  const protectedManifest = removeEmptySeriesSection(moved, 'chapter-1');
  const removed = removeEmptySeriesSection(protectedManifest, 'two');

  assert.deepEqual(edited.sections[0], {
    id: 'chapter-1', title: '第一章', status: 'completed', posts: [{ slug: 'a', status: 'planned' }],
  });
  assert.deepEqual(moved.sections.map((section) => section.id), ['two', 'chapter-1']);
  assert.equal(protectedManifest.sections.length, 2);
  assert.deepEqual(removed.sections.map((section) => section.id), ['chapter-1']);
  assert.equal(original.sections[0]?.id, 'one');
});

test('a standalone post can be added through the manifest without article frontmatter fields', () => {
  const original = parseSeriesManifest('slug: demo\ntitle: Demo\nstatus: active\nsections:\n  - id: one\n    title: One\n    status: active\n    posts: []\n');
  const updated = addSeriesPost(original, 'one', { slug: 'standalone', status: 'draft' });
  const yaml = serializeSeriesManifest(updated);

  assert.deepEqual(updated.sections[0]?.posts, [{ slug: 'standalone', status: 'draft' }]);
  assert.match(yaml, /slug: standalone/);
  assert.doesNotMatch(yaml, /frontmatter|section:|order:/);
});

test('new series defaults are canonical and contain no articles', () => {
  assert.deepEqual(createSeriesManifest('Agent Workflows', 'agent-workflows'), {
    slug: 'agent-workflows', title: 'Agent Workflows', status: 'planned', featured: false,
    editorial: { currentPost: undefined, nextPost: undefined },
    source: { type: 'local' }, canonical: { mode: 'local' }, sections: [],
  });
});

test('series title and slug edits preserve membership, order, and unknown fields', () => {
  const original = parseSeriesManifest('slug: old-series\ntitle: Old\nstatus: active\ncustom: keep\neditorial:\n  currentPost: one\nsections:\n  - id: start\n    title: Start\n    status: active\n    posts:\n      - slug: one\n        status: draft\n      - slug: two\n        status: planned\n');
  const updated = updateSeriesMetadata(original, { title: 'New', slug: 'new-series' });
  assert.equal(updated.title, 'New');
  assert.equal(updated.slug, 'new-series');
  assert.equal(updated.custom, 'keep');
  assert.deepEqual(updated.editorial, { currentPost: 'one' });
  assert.deepEqual(updated.sections[0]?.posts.map((post) => post.slug), ['one', 'two']);
});

test('series deletion confirmation explicitly says articles remain', () => {
  assert.match(seriesDeleteConfirmation('Agent Workflows', 3), /不會刪除 3 篇文章/);
  assert.match(seriesDeleteConfirmation('Empty', 0), /不會刪除文章/);
});

test('下一篇依跨章篇序與編輯指標顯示，缺件時不猜題目', () => {
  const source = JSON.stringify({ slug:'notes', source:{type:'local'}, editorial:{nextPost:'two'}, sections:[
    {posts:[{slug:'one',status:'draft'}]},
    {id:'second',posts:[{slug:'two',status:'planned',workingTitle:'協作'}]},
  ]});
  const item = { slug:'notes', title:'筆記', postCount:2, source, path:'notes.yaml', baseCommitSha:'rev', baseBlobSha:'blob' };
  const target = nextWritingTarget(item);
  assert.equal(target?.number, 2);
  assert.equal(target?.title, '協作');
  assert.equal(target?.membership.sectionId, 'second');
  assert.equal(nextWritingTarget({...item, postCount:3}), undefined);
  for (const invalid of ['[', source.replace('two','missing'), source.replace('planned','published')]) {
    assert.equal(nextWritingTarget({...item,source:invalid}), undefined);
  }
});

test('各系列只採用自己的排程，定稿數與公開證據各自獨立', () => {
  const source = JSON.stringify({slug:'notes', editorial:{nextPost:'b'},sections:[
    {posts:[{slug:'a',status:'published'}]}, {posts:[{slug:'b',status:'planned',workingTitle:'下一題'}]},
  ]});
  const item = {slug:'notes',title:'系列',source,postCount:2,writingFinalized:1,path:'notes',baseCommitSha:'v1',baseBlobSha:'b1'};
  const queue = {enabled:true,version:1,revision:'v1',items:[],blockedSeries:[],seriesReadyAt:{},releases:[],
    plan:[{slug:'other',releaseAt:'2027-01-04T07:00:00+08:00'}]};
  const result = seriesOverview(item,queue);
  assert.equal(result.next,'第 2 篇・下一題');
  assert.equal(result.publication,'公開結果待確認');
  assert.equal(result.order[0].state,'已標記公開');
  const moved = { ...queue, items:[{slug:'b',seriesSlug:'different',title:'另一系列',contentStatus:'ready',
    state:'queued',postPaused:false,seriesPaused:false,notification:'external-unreported' as const}],
    plan:[{...queue.plan[0],slug:'b'}] };
  assert.equal(seriesOverview(item,moved).publication,'公開結果待確認');
  assert.equal(seriesOverview(item,moved).order[1].state,'規劃中');
  assert.equal(seriesOverview(item).publication,'發布狀態待確認');
  assert.equal(seriesOverview({...item,source:'['},queue).next,'篇目待確認');
});

test('交接數量或上一篇與篇序矛盾時，不開啟錯篇', () => {
  const source = JSON.stringify({slug:'notes',editorial:{currentPost:'one',nextPost:'two'},
    sections:[{id:'chapter',posts:[{slug:'one',status:'draft'},{slug:'two',status:'planned',workingTitle:'第二篇'}]}]});
  const item = {slug:'notes',title:'筆記',source,postCount:2,writingFinalized:1,path:'notes.yaml',baseCommitSha:'rev',baseBlobSha:'blob'};
  assert.equal(nextWritingTarget(item)?.number,2);
  assert.equal(nextWritingTarget({...item,writingFinalized:0}),undefined);
  assert.equal(nextWritingTarget({...item,source:source.replace('"currentPost":"one"','"currentPost":"other"')}),undefined);
});
