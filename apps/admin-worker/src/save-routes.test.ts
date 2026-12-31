import assert from 'node:assert/strict';
import test from 'node:test';
import { createCmsSession, InMemorySessionStore } from './auth';
import { RepositoryConflictError } from './git-writes';
import { advanceWriting, InvalidSeriesError } from './series-validation';
import {
  createPhase1Handler,
  type GitHubContentWriter,
  type GitHubContentReader,
  type OAuthClient,
  type SeriesWriteValidator,
} from './router';

const noOAuth: OAuthClient = {
  authorizationUrl: () => '',
  exchangeCode: async () => '',
  fetchIdentity: async () => ({ githubUserId: '119', login: 'gcake119' }),
};

async function handler(
  writer: GitHubContentWriter,
  seriesValidator: SeriesWriteValidator = {
    validateAndSerialize: (manifest) => ({
      path: `src/content/series/${manifest.slug}.yaml`,
      yaml: `slug: ${manifest.slug}\n`,
    }),
  },
  reader?: GitHubContentReader,
) {
  const sessions = new InMemorySessionStore();
  await createCmsSession({ githubUserId: '119', login: 'gcake119' }, sessions, {
    now: () => 1_000,
    randomToken: () => 'session',
    randomCsrfToken: () => 'csrf',
  });
  return createPhase1Handler({
    oauth: noOAuth,
    sessions,
    githubWrites: writer,
    github: reader ?? { listPosts: async () => [], getPost: async () => undefined, listSeries: async () => [], getSeries: async (slug) => ['missing', 'agent-workflows', 'new-series'].includes(slug) ? undefined : ({ slug, title: slug, postCount: 0, path: `src/content/series/${slug}.yaml`, source: '', baseBlobSha: 'blob', baseCommitSha: 'base' }), getLatestDeployment: async () => undefined },
    seriesValidator,
    allowedGitHubUserIds: new Set(['119']),
    oauthStateSecret: 'secret',
    now: () => 1_001,
  });
}

test('series route validates before Git writes and returns actionable issues', async () => {
  let calls = 0;
  const handle = await handler({
    save: async () => { calls += 1; return { commitSha: 'commit', paths: [] }; },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  }, {
    validateAndSerialize: () => { throw new InvalidSeriesError(['sections[0].posts[0] 找不到文章。']); },
  });
  const response = await handle(new Request('https://admin.test/api/v1/series/ai-camp', {
    method: 'POST',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({
      expectedBlobSha: 'series-old',
      expectedBaseCommitSha: 'commit-old',
      manifest: { slug: 'ai-camp', title: 'AI Camp', sections: [] },
    }),
  }));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'INVALID_SERIES',
      message: '系列資料未通過驗證。',
      details: { issues: ['sections[0].posts[0] 找不到文章。'] },
    },
  });
  assert.equal(calls, 0);
});

test('series route saves exactly one canonical YAML file with optimistic revisions', async () => {
  const requests: Parameters<GitHubContentWriter['save']>[0][] = [];
  const handle = await handler({
    save: async (request) => {
      requests.push(request);
      return { commitSha: 'commit-new', paths: request.files.map((file) => file.path) };
    },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  }, {
    validateAndSerialize: () => ({ path: 'src/content/series/ai-camp.yaml', yaml: 'slug: ai-camp\nsections: []\n' }),
  });
  const response = await handle(new Request('https://admin.test/api/v1/series/ai-camp', {
    method: 'PUT',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({
      expectedBlobSha: 'series-old',
      expectedBaseCommitSha: 'commit-old',
      manifest: { slug: 'ai-camp', title: 'AI Camp', sections: [] },
    }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(requests, [{
    expectedBaseCommitSha: 'commit-old',
    message: 'Update series ai-camp',
    files: [{
      path: 'src/content/series/ai-camp.yaml',
      expectedBlobSha: 'series-old',
      source: 'slug: ai-camp\nsections: []\n',
    }],
  }]);
});

test('series create writes an empty canonical manifest and expects target absence', async () => {
  const requests: Parameters<GitHubContentWriter['save']>[0][] = [];
  const handle = await handler({
    save: async (request) => {
      requests.push(request);
      return { commitSha: 'commit-new', paths: request.files.map((file) => file.path) };
    },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  }, {
    validateAndSerialize: (manifest) => ({
      path: `src/content/series/${manifest.slug}.yaml`,
      yaml: `slug: ${manifest.slug}\ntitle: ${manifest.title}\nstatus: planned\nsections: []\n`,
    }),
  });
  const response = await handle(new Request('https://admin.test/api/v1/series', {
    method: 'POST',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Agent Workflows', slug: 'agent-workflows', expectedBaseCommitSha: 'commit-old' }),
  }));
  assert.equal(response.status, 201);
  assert.deepEqual(requests, [{
    expectedBaseCommitSha: 'commit-old',
    message: 'Create series agent-workflows',
    files: [{
      path: 'src/content/series/agent-workflows.yaml',
      source: 'slug: agent-workflows\ntitle: Agent Workflows\nstatus: planned\nsections: []\n',
    }],
  }]);
});

test('series rename is one delete-and-create save request with preserved manifest order', async () => {
  const requests: Parameters<GitHubContentWriter['save']>[0][] = [];
  const handle = await handler({
    save: async (request) => {
      requests.push(request);
      return { commitSha: 'commit-new', paths: request.files.map((file) => file.path) };
    },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  }, {
    validateAndSerialize: (manifest) => ({
      path: `src/content/series/${manifest.slug}.yaml`,
      yaml: 'slug: new-series\nsections:\n  - id: start\n    posts:\n      - slug: one\n      - slug: two\n',
    }),
  });
  const response = await handle(new Request('https://admin.test/api/v1/series/old-series', {
    method: 'PUT',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({
      expectedBlobSha: 'series-old', expectedBaseCommitSha: 'commit-old',
      manifest: { slug: 'new-series', title: 'Series', status: 'active', sections: [{ id: 'start', posts: [{ slug: 'one' }, { slug: 'two' }] }] },
    }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(requests[0]?.files, [
    { path: 'src/content/series/old-series.yaml', expectedBlobSha: 'series-old' },
    { path: 'src/content/series/new-series.yaml', source: 'slug: new-series\nsections:\n  - id: start\n    posts:\n      - slug: one\n      - slug: two\n' },
  ]);
});

test('series delete requires confirmation and deletes only the manifest path', async () => {
  const requests: Parameters<GitHubContentWriter['save']>[0][] = [];
  const handle = await handler({
    save: async (request) => {
      requests.push(request);
      return { commitSha: 'commit-new', paths: request.files.map((file) => file.path) };
    },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  });
  const request = (confirmed: boolean) => new Request('https://admin.test/api/v1/series/agents', {
    method: 'DELETE',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({ expectedBlobSha: 'series-old', expectedBaseCommitSha: 'commit-old', confirmed }),
  });
  assert.equal((await handle(request(false))).status, 400);
  assert.equal(requests.length, 0);
  assert.equal((await handle(request(true))).status, 200);
  assert.deepEqual(requests[0]?.files, [{ path: 'src/content/series/agents.yaml', expectedBlobSha: 'series-old' }]);
});

test('series conflict returns current revision details and creates no silent overwrite', async () => {
  const handle = await handler({
    save: async () => { throw new RepositoryConflictError(
      'SERIES_CONFLICT', 'src/content/series/agents.yaml', 'series-old', 'series-new', 'commit-new',
    ); },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  });
  const response = await handle(new Request('https://admin.test/api/v1/series/agents', {
    method: 'DELETE',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({ expectedBlobSha: 'series-old', expectedBaseCommitSha: 'commit-old', confirmed: true }),
  }));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'SERIES_CONFLICT',
      message: '系列已在 GitHub 更新，沒有覆蓋較新版本。',
      details: { currentBlobSha: 'series-new', currentCommitSha: 'commit-new' },
    },
  });
});

test('coherent article-plus-series save validates YAML before one Git transaction', async () => {
  const requests: Parameters<GitHubContentWriter['save']>[0][] = [];
  const handle = await handler({
    save: async (request) => {
      requests.push(request);
      return { commitSha: 'commit-new', paths: request.files.map((file) => file.path) };
    },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  }, {
    validateAndSerialize: (manifest) => ({
      path: `src/content/series/${manifest.slug}.yaml`,
      yaml: `slug: ${manifest.slug}\nstatus: active\nsections: []\n`,
    }),
  });
  const response = await handle(new Request('https://admin.test/api/v1/posts/new-post', {
    method: 'POST',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({
      expectedBaseCommitSha: 'commit-old', message: 'Update article and series',
      files: [
        { path: 'src/content/posts/new-post.md', expectedBlobSha: 'post-old', source: 'post source' },
        { path: 'src/content/series/ai-camp.yaml', expectedBlobSha: 'series-old', source: 'slug: ai-camp\nstatus: active\nsections: []\n' },
      ],
    }),
  }));
  assert.equal(response.status, 200);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0]?.files.map((file) => file.path), [
    'src/content/posts/new-post.md', 'src/content/series/ai-camp.yaml',
  ]);
});

test('standalone article creation writes one post file without a series manifest or relationship fields', async () => {
  const requests: Parameters<GitHubContentWriter['save']>[0][] = [];
  const handle = await handler({
    save: async (request) => {
      requests.push(request);
      return { commitSha: 'commit-new', paths: request.files.map((file) => file.path) };
    },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  });
  const source = '---\ntitle: 單篇文章\nstatus: draft\ntopics: []\ndistribution:\n  mode: full\n---\n\n正文\n';
  const response = await handle(new Request('https://admin.test/api/v1/posts/standalone', {
    method: 'POST',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({
      expectedBaseCommitSha: 'commit-old', message: 'Create standalone',
      files: [{ path: 'src/content/posts/standalone.md', source }],
    }),
  }));

  assert.equal(response.status, 200);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0]?.files, [{ path: 'src/content/posts/standalone.md', source }]);
  assert.doesNotMatch(requests[0]?.files[0]?.source ?? '', /series:|section:|order:|standalone:/);
});

test('post save route rejects paths outside the addressed post and validated series directory', async () => {
  let calls = 0;
  const handle = await handler({
    save: async () => { calls += 1; return { commitSha: 'commit', paths: [] }; },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  });
  const request = (path: string) => new Request('https://admin.test/api/v1/posts/safe-post', {
    method: 'POST',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({
      expectedBaseCommitSha: 'commit-old', message: 'Update safe-post',
      files: [{ path, expectedBlobSha: 'post-old', source: 'updated' }],
    }),
  });

  assert.equal((await handle(request('src/content/posts/other-post.md'))).status, 400);
  assert.equal((await handle(request('src/config.ts'))).status, 400);
  assert.equal(calls, 0);
});

test('post rename route delegates a bounded rename request instead of generic file deletion', async () => {
  const requests: Array<{
    slug: string; newSlug: string; source: string;
    expectedBlobSha: string; expectedBaseCommitSha: string;
  }> = [];
  const handle = await handler({
    save: async () => ({ commitSha: 'commit', paths: [] }),
    renamePost: async (request) => {
      requests.push(request);
      return { commitSha: 'commit-new', paths: ['src/content/posts/new-slug.md', 'src/content/posts/old-slug.md'] };
    },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  });
  const response = await handle(new Request('https://admin.test/api/v1/posts/old-slug', {
    method: 'POST',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({
      expectedBlobSha: 'post-old', expectedBaseCommitSha: 'commit-old',
      newSlug: 'new-slug', source: 'updated source',
    }),
  }));

  assert.equal(response.status, 200);
  assert.deepEqual(requests, [{
    slug: 'old-slug', newSlug: 'new-slug', source: 'updated source',
    expectedBlobSha: 'post-old', expectedBaseCommitSha: 'commit-old',
  }]);
});

test('post rename route rejects an invalid target slug before repository writes', async () => {
  let calls = 0;
  const handle = await handler({
    save: async () => ({ commitSha: 'commit', paths: [] }),
    renamePost: async () => { calls += 1; return { commitSha: 'commit', paths: [] }; },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  });
  const response = await handle(new Request('https://admin.test/api/v1/posts/old-slug', {
    method: 'POST',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({
      expectedBlobSha: 'post-old', expectedBaseCommitSha: 'commit-old',
      newSlug: '../escape', source: 'updated source',
    }),
  }));

  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});

test('save route returns 409 revision details and never hides an optimistic conflict', async () => {
  let calls = 0;
  const handle = await handler({
    save: async () => {
      calls += 1;
      throw new RepositoryConflictError(
        'ARTICLE_CONFLICT', 'src/content/posts/post.md', 'old', 'new', 'commit-new',
      );
    },
    deletePost: async () => ({ kind: 'confirmation-required' }),
  });
  const response = await handle(new Request('https://admin.test/api/v1/posts/post', {
    method: 'POST',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({
      expectedBaseCommitSha: 'commit-old',
      message: 'Update post',
      files: [{ path: 'src/content/posts/post.md', expectedBlobSha: 'old', source: 'draft' }],
    }),
  }));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    error: {
      code: 'ARTICLE_CONFLICT',
      message: 'GitHub 上的內容已更新，未覆蓋較新的版本。',
      details: { currentBlobSha: 'new', currentCommitSha: 'commit-new' },
    },
  });
  assert.equal(calls, 1);
});

test('write routes require CSRF before invoking repository writes', async () => {
  let calls = 0;
  const handle = await handler({
    save: async () => { calls += 1; return { commitSha: 'commit', paths: [] }; },
    deletePost: async () => { calls += 1; return { kind: 'deleted', commitSha: 'commit' }; },
  });
  const response = await handle(new Request('https://admin.test/api/v1/posts/post', {
    method: 'POST',
    headers: { cookie: 'gcake_session=session', 'content-type': 'application/json' },
    body: '{}',
  }));
  assert.equal(response.status, 403);
  assert.equal(calls, 0);
});

test('delete route reports references and cannot delete without explicit confirmation', async () => {
  const handle = await handler({
    save: async () => ({ commitSha: 'commit', paths: [] }),
    deletePost: async (input) => input.confirmed
      ? { kind: 'blocked', seriesReferences: ['ai-camp'] }
      : { kind: 'confirmation-required' },
  });
  const request = (confirmed: boolean) => new Request('https://admin.test/api/v1/posts/post', {
    method: 'DELETE',
    headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({ expectedBlobSha: 'blob', expectedBaseCommitSha: 'commit', confirmed }),
  });
  assert.equal((await handle(request(false))).status, 400);
  const referenced = await handle(request(true));
  assert.equal(referenced.status, 409);
  assert.equal((await referenced.json()).error.code, 'REFERENCED_RESOURCE');
});

test('post save cannot smuggle a post deletion through an omitted source', async () => {
  let writes = 0;
  const handle = await handler({ save: async () => { writes++; return { commitSha: 'bad', paths: [] }; }, deletePost: async () => ({ kind: 'confirmation-required' }) });
  const response = await handle(new Request('https://admin.test/api/v1/posts/article', {
    method: 'POST', headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Delete', expectedBaseCommitSha: 'base', files: [{ path: 'src/content/posts/article.md', expectedBlobSha: 'blob' }] }),
  }));
  assert.equal(response.status, 400);
  assert.equal(writes, 0);
});

for (const method of ['PUT', 'DELETE']) test(`missing series ${method} returns 404 without writes`, async () => {
  let writes = 0;
  const handle = await handler({ save: async () => { writes++; return { commitSha: 'bad', paths: [] }; }, deletePost: async () => ({ kind: 'confirmation-required' }) });
  const response = await handle(new Request('https://admin.test/api/v1/series/missing', {
    method, headers: { cookie: 'gcake_session=session', 'x-csrf-token': 'csrf', 'content-type': 'application/json' },
    body: JSON.stringify({ manifest: { slug: 'missing', title: 'Missing', sections: [] }, expectedBlobSha: 'blob', expectedBaseCommitSha: 'base', confirmed: true }),
  }));
  assert.equal(response.status, 404);
  assert.equal(writes, 0);
});

for (const [method, path] of [['POST', '/series'], ['PUT', '/series/demo'], ['DELETE', '/series/demo']] as const) {
  test(`series ${method} rejects absent auth and invalid CSRF before writing`, async () => {
    let writes = 0;
    const handle = await handler({ save: async () => { writes++; return { commitSha: 'bad', paths: [] }; }, deletePost: async () => ({ kind: 'confirmation-required' }) });
    for (const [headers, expected] of [[{}, 401], [{cookie: 'gcake_session=session', 'x-csrf-token': 'wrong'}, 403]] as const) {
      const response = await handle(new Request('https://admin.test/api/v1'+path, { method, headers, body: '{}' }));
      assert.equal(response.status, expected);
    }
    assert.equal(writes, 0);
  });
}

test('寫作定稿只一起保存系列與交接，拒絕過期、錯篇、空稿與重複定稿', async () => {
  const writes: Parameters<GitHubContentWriter['save']>[0][] = [];
  const posts = [{slug:'one',status:'draft',workingTitle:'首篇'}, {slug:'two',status:'planned',workingTitle:'下篇'}];
  const manifest = {slug:'notes',title:'筆記',editorial:{nextPost:'one'},sections:[{id:'first',posts}]};
  const article = {slug:'one',title:'首篇',status:'draft',body:'內文',source:'原文',path:'one.md',
    frontmatter:{series:'notes',status:'draft'},series:[{slug:'notes',title:'筆記',sectionId:'first',position:0}],
    baseCommitSha:'rev',baseBlobSha:'article'};
  let count = 0;
  const handle = await handler({
    save: async input => { writes.push(input); return {commitSha:'new',paths:input.files.map(f=>f.path)}; },
    deletePost: async () => ({kind:'confirmation-required'}),
  }, {validateAndSerialize: data => ({path:'src/content/series/notes.yaml',yaml:JSON.stringify(data)})}, {
    listPosts:async()=>[],listSeries:async()=>[],getLatestDeployment:async()=>undefined,
    getPost:async()=>article,
    getSeries:async()=>({slug:'notes',title:'筆記',source:JSON.stringify(manifest),postCount:posts.length,
      path:'src/content/series/notes.yaml',baseCommitSha:'rev',baseBlobSha:'series'}),
    getWritingHandoff:async()=>({sha:'record',content:`## 目前總覽\n- 已討論並正式定稿：${count} 篇。\n- 下一篇：第 1 篇〈首篇〉\n## 歷史\n- 已討論並正式定稿：0 篇。`}),
  });
  const send = (revision='rev') => handle(new Request('https://admin.test/api/v1/posts/one',{
    method:'POST',headers:{cookie:'gcake_session=session','x-csrf-token':'csrf','content-type':'application/json'},
    body:JSON.stringify({action:'confirm-writing',expectedBaseCommitSha:revision,expectedBlobSha:'article',seriesSlug:'notes'}),
  }));
  assert.equal((await send()).status,200);
  assert.deepEqual(writes[0].files.map(f=>[f.path,f.expectedBlobSha]),[
    ['src/content/series/notes.yaml','series'],['docs/editorial/notes/progress-and-handoff.md','record']]);
  assert.ok(writes[0].files[0].source);
  assert.ok(writes[0].files[1].source);
  const updated = JSON.parse(writes[0].files[0].source);
  assert.deepEqual(updated.editorial,{currentPost:'one',nextPost:'two'});
  assert.equal(updated.sections[0].posts[0].status,'draft');
  assert.match(writes[0].files[1].source,/正式定稿：1 篇。.*第 2 篇〈下篇〉.*## 歷史\n- 已討論並正式定稿：0 篇。/s);
  assert.match(writes[0].files[1].source,/第 2 篇啟動.*待補/s);
  assert.equal((await send('old')).status,409);
  posts[0].workingTitle='錯篇';
  assert.equal((await send()).status,409);
  posts[0].workingTitle='首篇';
  count=1;
  assert.equal((await send()).status,409);
  count=0;
  manifest.editorial.nextPost='two';
  assert.equal((await send()).status,409);
  manifest.editorial.nextPost='one';
  article.body=' ';
  assert.equal((await send()).status,409);
  assert.equal(writes.length,1);
  article.body='內文';
  posts.pop();
  assert.equal((await send()).status,200);
  assert.ok(writes[1].files[0].source);
  assert.ok(writes[1].files[1].source);
  assert.deepEqual(JSON.parse(writes[1].files[0].source).editorial,{currentPost:'one'});
  assert.match(writes[1].files[1].source,/全系列已定稿/);
});

test('第 2 篇起必須能核對上一篇，保留歷史啟動提示與發布限制', () => {
  const record = '## 目前總覽\n- 已討論並正式定稿：1 篇。\n- 下一篇：第 2 篇〈第二題〉\n- 發布狀態：第 1 篇正文與 manifest 均為 draft。沒有開始連載授權。\n## 第 2 篇啟動\n原始提示';
  const manifest = {slug:'notes',title:'筆記',status:'planned',editorial:{nextPost:'two'},
    sections:[{id:'s',title:'章',status:'planned' as const,posts:[{slug:'one',status:'draft' as const},{slug:'two',status:'planned' as const,workingTitle:'第二題'}]}]};
  assert.equal(advanceWriting(manifest,'two',record),undefined);
  const updated = advanceWriting({...manifest,editorial:{...manifest.editorial,currentPost:'one'}},'two',record);
  assert.match(updated!.handoff,/沒有開始連載授權。.*原始提示.*全系列已定稿/s);
});
