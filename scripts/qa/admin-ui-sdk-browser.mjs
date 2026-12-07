import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:4319';
const host = spawn(process.execPath, ['--import', 'tsx', 'scripts/qa/release-admin-host.ts', '--demo'], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
const hostExit = once(host, 'exit');
const ready = new Promise((resolve, reject) => {
  host.stdout.on('data', (data) => {
    if (String(data).includes('production disabled; writes memory only')) resolve();
  });
  host.once('exit', (code) => reject(new Error(`Local QA host exited: ${code}`)));
});
let browser;
let page;
try {
  await ready;
  browser = await chromium.launch({ executablePath: process.env.GCAKE_QA_CHROMIUM });
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(7000);
  await page.addInitScript(() => {
    const tools = new Map();
    Object.defineProperty(document, 'modelContext', { value: {
      registerTool(tool, { signal }) {
        tools.set(tool.name, tool);
        signal.addEventListener('abort', () => tools.delete(tool.name));
      },
    } });
    window.adminTestTool = (name, input) => tools.get('admin_' + name)?.execute(input);
  });
  const agent = (name, input = {}) => page.evaluate(({ name, input }) => window.adminTestTool(name, input), { name, input });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.stack));
  const writes = [];
  const previews = [];
  const planned = {
    slug: 'ui-planned', title: '介面驗收排程', contentStatus: 'ready', state: 'queued',
    estimatedAt: '2026-12-10T07:00:00+08:00', notification: 'external-unreported',
  };
  const statusReads = [];
  let signedIn = true;
  const substack = {
    schemaVersion: 1, slug: 'release-acceptance-demo', providerId: 'private-provider-id', version: 1,
    sync: { status: 'verified', checkedAt: '2026-12-07T00:00:00.000Z', unresolvedOperation: false },
    publication: { state: 'scheduled', confirmedTime: '2026-12-10T00:00:00.000Z' },
    delivery: { evidence: 'armed', subscriberReceipt: 'unknown' },
    attention: { pendingAction: null, code: null }, actions: [],
  };
  const item = { id: 'fixture-media', key: 'fixture.png', url: '/fixture.png', width: 20, height: 20, size: 12 };
  const chapter = { id: 'one', title: '驗收章節', status: 'planned', posts: [] };
  const manifest = { slug: 'ui-series', title: '介面驗收系列', status: 'planned', sections: [chapter] };
  const series = { ...manifest, postCount: 0, source: JSON.stringify(manifest) };
  const release = {
    id: 'ui-fixture-release', slug: 'release-acceptance-demo', state: 'failed', error: 'GIT_CONFLICT',
    events: [
      { at: '2026-12-07T00:00:00.000Z', type: 'queued' },
      { at: '2026-12-07T01:00:00.000Z', type: 'failed' },
    ],
  };
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'POST' && url.pathname === '/api/v1/releases/preview') {
      const input = request.postDataJSON();
      previews.push(input);
      return route.fulfill({ json: {
        version: 1, revision: 'preview-only', releaseAt: input.releaseAt, conflicts: [],
        before: [], after: [], affected: [{ slug: planned.slug, before: planned.estimatedAt, after: input.releaseAt }],
      } });
    }
    if (request.method() !== 'GET') {
      writes.push({ method: request.method(), path: url.pathname, body: request.postDataJSON() });
      if (url.pathname === '/api/v1/releases/action' && writes.at(-1).body.action === 'unlock') {
        return route.fulfill({ json: { enabled: true, items: [], plan: [], blockedSeries: [], releases: [release] } });
      }
      return route.fulfill({ status: 409, json: { error: { message: '本機驗收：拒絕未預期的寫入' } } });
    }
    if (url.pathname === '/api/v1/auth/session' && !signedIn) {
      return route.fulfill({ json: { authenticated: false } });
    }
    if (url.pathname === '/api/v1/series') {
      const response = await route.fetch({ timeout: 5000 });
      const catalog = await response.json();
      return route.fulfill({ response, json: { series: [series, ...catalog.series] } });
    }
    if (url.pathname === '/api/v1/series/' + series.slug) {
      return route.fulfill({ json: { ...series, baseBlobSha: 'fixture', baseCommitSha: 'fixture' } });
    }
    if (url.pathname === '/api/v1/media') return route.fulfill({ json: { media: [item] } });
    if (url.pathname === '/fixture.png') return route.fulfill({ status: 204 });
    if (url.pathname === '/api/v1/github/deployments/latest') {
      return route.fulfill({ json: { deployment: { state: 'deployed' } } });
    }
    if (url.pathname === '/api/v1/releases') {
      const response = await route.fetch({ timeout: 5000 });
      const queue = await response.json();
      return route.fulfill({ response, json: { ...queue, items: [planned, ...queue.items], releases: [release] } });
    }
    if (url.pathname === '/api/v1/releases/' + release.id) return route.fulfill({ json: release });
    if (url.pathname.startsWith('/api/v1/substack/drafts')) {
      statusReads.push(url.pathname + url.search);
      return url.search
        ? route.fulfill({ json: { schemaVersion: 1, drafts: [substack], page: { limit: 50, offset: 0, hasMore: false } } })
        : route.fulfill({ status: 404 });
    }
    return route.continue();
  });

  await page.goto(origin);
  await page.getByRole('heading', { name: '文章', exact: true }).waitFor();
  assert.equal((await agent('snapshot')).workspace, 'articles');
  const found = await agent('query', { area: 'articles', text: '本機驗收文章' });
  assert.equal(found.items[0].id, 'release-acceptance-demo');
  assert.equal((await agent('query', { area: 'series', text: '介面驗收' })).items[0].id, series.slug);
  assert.deepEqual(Object.keys(found.items[0]), ['id', 'title', 'status']);
  assert.ok((await agent('act', { action: 'delete', value: found.items[0].id })).error);
  assert.ok((await agent('act', { action: 'series-filter', value: 'standalone' })).ok);
  assert.equal((await agent('snapshot')).seriesFilter, 'standalone');
  assert.ok((await agent('act', { action: 'series-filter', value: 'all' })).ok);
  const filter = page.getByRole('combobox', { name: '依系列篩選' });
  await filter.press('Enter');
  await page.getByRole('option', { name: '無系列', exact: true }).waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.match(await filter.innerText(), /無系列/);
  const demoArticle = page.getByRole('button', { name: /本機驗收文章/ }).first();
  await demoArticle.click();

  const source = page.getByRole('textbox', { name: '文章原文' });
  const draft = '# 保留這篇未儲存的內容';
  await source.fill(draft);
  assert.ok((await agent('act', { action: 'workspace', value: 'series' })).error);
  assert.equal((await agent('snapshot')).workspace, 'post');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: /切換至預覽/ }).click();
  await page.getByRole('button', { name: /切換至並排/ }).click();
  const divider = page.getByRole('separator', { name: '調整編輯器與預覽寬度' });
  await divider.press('ArrowRight');
  await page.waitForFunction(() => localStorage.getItem('gcake:editor:split-ratio') === '55');
  const grip = await divider.boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + 100);
  await page.mouse.down();
  await page.mouse.move(grip.x + 65, grip.y + 100, { steps: 5 });
  await page.mouse.up();
  assert.ok(Number(await divider.getAttribute('aria-valuenow')) > 55);
  const scrollSync = page.getByRole('checkbox', { name: '左右同步捲動' });
  await scrollSync.press('Space');
  assert.equal(await scrollSync.getAttribute('aria-checked'), 'false');
  assert.equal(await source.inputValue(), draft);
  await page.setViewportSize({ width: 390, height: 844 });
  await divider.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: /切換至原文/ }).click();
  const confirmation = page.getByRole('alertdialog');
  await page.getByRole('button', { name: '其他管理' }).click();
  await page.getByRole('button', { name: '刪除文章' }).click();
  await confirmation.getByRole('button', { name: '取消' }).click();
  await confirmation.waitFor({ state: 'hidden' });
  assert.equal(writes.length, 0);
  assert.equal(await source.inputValue(), draft);
  await page.getByRole('link', { name: '系列', exact: true }).click();
  await page.getByRole('button', { name: '繼續編輯' }).click();
  assert.equal(await source.inputValue(), draft);

  const tools = page.getByRole('toolbar', { name: '文章編輯工具' });
  await tools.getByRole('button', { name: /切換至/ }).focus();
  await page.keyboard.press('ArrowRight');
  const mediaButton = tools.getByRole('button', { name: '插入圖片' });
  assert.ok(await mediaButton.evaluate((element) => element === document.activeElement));
  await page.keyboard.press('Enter');
  const media = page.getByRole('dialog', { name: '媒體庫' });
  await media.waitFor();
  assert.ok(await media.evaluate((element) => element.contains(document.activeElement)));
  const mediaSearch = media.getByRole('searchbox', { name: '搜尋媒體' });
  const searched = page.waitForRequest((request) => new URL(request.url()).searchParams.get('q') === 'fixture');
  await mediaSearch.fill('fixture');
  await searched;
  await media.getByRole('button', { name: '圖片管理' }).click();
  await media.getByRole('combobox', { name: '處理方式' }).click();
  await page.getByRole('option', { name: '刪除圖片' }).click();
  await page.getByRole('option', { name: '刪除圖片' }).waitFor({ state: 'hidden' });
  await media.getByRole('button', { name: '執行選擇' }).click();
  await confirmation.getByRole('button', { name: '取消' }).click();
  await confirmation.waitFor({ state: 'hidden' });
  assert.equal(writes.length, 0);
  await media.waitFor();
  await page.keyboard.press('Escape');
  await media.waitFor({ state: 'hidden' });
  assert.ok(await mediaButton.evaluate((element) => element === document.activeElement));
  assert.equal(await source.inputValue(), draft);

  await mediaButton.click();
  await media.getByRole('button', { name: '插入文章' }).click();
  await media.waitFor({ state: 'hidden' });
  assert.ok(await mediaButton.evaluate((element) => element === document.activeElement));
  assert.match(await source.inputValue(), /!\[fixture\]\(\/fixture\.png\)/);
  await page.getByRole('link', { name: '返回文章清單' }).click();
  await page.getByRole('button', { name: '捨棄修改並離開' }).click();
  assert.match(await filter.innerText(), /無系列/);

  await page.getByRole('link', { name: '系列', exact: true }).click();
  await page.getByRole('button', { name: /介面驗收系列/ }).click();
  await page.getByRole('button', { name: '章節設定' }).click();
  const chapterStatus = page.getByRole('combobox', { name: '章節進度' });
  await chapterStatus.click();
  await page.getByRole('option', { name: '進行中' }).click();
  await page.getByText('章節設定尚未儲存，只是這個畫面的暫存狀態。').waitFor();
  assert.match(await chapterStatus.innerText(), /進行中/);
  const addArticle = page.getByRole('combobox', { name: '加入無系列文章' });
  await addArticle.click();
  await page.getByRole('option', { name: /本機驗收文章/ }).click();
  await page.getByText(/已將.*加入系列/).waitFor();
  assert.match(await addArticle.innerText(), /選擇文章/);
  await page.getByRole('link', { name: '返回系列清單' }).click();
  await page.getByRole('button', { name: '捨棄修改並離開' }).click();
  assert.equal(writes.length, 0);

  assert.ok((await agent('act', { action: 'workspace', value: 'publishing' })).ok);
  assert.equal((await agent('query', { area: 'website' })).items[0].id, 'website');
  await page.getByRole('button', { name: '網站更新狀態' }).click();
  await page.getByText(/整個網站最近一次更新/).waitFor();
  const statusResponse = page.waitForResponse((response) => response.url().includes('/api/v1/substack/drafts?'));
  await page.getByRole('button', { name: '重新讀取狀態' }).click();
  assert.equal((await statusResponse).request().method(), 'GET');
  await page.getByRole('button', { name: '重新讀取狀態' }).waitFor();
  await page.getByText('已保存並驗證', { exact: true }).waitFor();
  const substackResult = await agent('query', { area: 'substack' });
  assert.equal(substackResult.items[0].id, substack.slug);
  assert.ok(!JSON.stringify(substackResult).includes(substack.providerId));

  const plannedActions = page.getByRole('group', { name: '發布文章操作 ' + planned.title });
  await plannedActions.getByRole('button', { name: '查看與調整' }).click();
  await plannedActions.getByRole('combobox', { name: '處理方式' }).click();
  await page.getByRole('option', { name: '調整發布時間' }).waitFor();
  assert.equal(await page.getByRole('option', { name: '恢復自動安排' }).count(), 0);
  await page.getByRole('option', { name: '調整發布時間' }).click();
  await plannedActions.getByRole('button', { name: '執行選擇' }).click();
  const dateInput = page.getByLabel('預計發布日期');
  assert.ok(await dateInput.evaluate((element) => element === document.activeElement));
  await dateInput.fill('2026-12-14');
  await page.getByRole('button', { name: '查看影響' }).click();
  await page.getByRole('heading', { name: '影響 1 篇文章' }).waitFor();
  assert.deepEqual(previews, [{ slug: planned.slug, releaseAt: '2026-12-14T07:00:00+08:00' }]);
  await page.getByRole('button', { name: '返回修改' }).click();
  await page.getByRole('group', { name: '時間調整預覽操作' }).getByRole('button', { name: '取消' }).click();
  assert.equal(writes.length, 0);

  const releaseView = page.getByRole('combobox', { name: '查看內容' });
  assert.ok((await agent('act', { action: 'release-view', value: '執行紀錄' })).ok);
  assert.equal((await agent('snapshot')).releaseView, '執行紀錄');
  assert.equal((await agent('query', { area: 'releases' })).items[0].id, release.id);
  assert.ok((await agent('act', { action: 'timeline', value: release.id })).ok);
  const timeline = await agent('query', { area: 'timeline' });
  assert.equal(timeline.items.length, 2);
  assert.ok(timeline.items.every(item => !('detail' in item)));
  assert.ok((await agent('act', { action: 'release-view', value: '預計發布' })).ok);
  await releaseView.click();
  await page.getByRole('option', { name: '執行紀錄' }).click();
  await page.getByRole('option', { name: '執行紀錄' }).waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '查看時間線' }).click();
  const events = page.getByRole('list', { name: '發布事件' });
  await events.waitFor();
  assert.equal(await events.getByRole('listitem').count(), 2);
  await page.getByRole('button', { name: '檢查與恢復' }).click();
  await page.getByRole('combobox', { name: '處理方式' }).click();
  await page.getByRole('option', { name: '重新安排衝突文章' }).click();
  await page.getByRole('option', { name: '重新安排衝突文章' }).waitFor({ state: 'hidden' });
  const restore = page.getByRole('group', { name: '發布紀錄恢復操作' }).getByRole('button', { name: '執行選擇' });
  await restore.click();
  await confirmation.waitFor();
  await page.keyboard.press('Escape');
  await confirmation.waitFor({ state: 'hidden' });
  assert.equal(writes.length, 0);
  await restore.click();
  await confirmation.getByRole('button', { name: '重新安排' }).click();
  await page.getByText('操作已保存；預計時段不代表已公開。').waitFor();
  assert.deepEqual(writes, [{
    method: 'POST', path: '/api/v1/releases/action',
    body: { action: 'unlock', slug: release.slug, confirmed: true },
  }]);
  assert.ok(statusReads.length >= 2);
  signedIn = false;
  await page.reload();
  await page.getByRole('link', { name: /GitHub/ }).waitFor();
  assert.equal(await agent('snapshot'), undefined);
  assert.deepEqual(errors, []);
  console.log('Admin browser passed: articles, series, editor split and keyboard, media, release preview and recovery, website and Substack reads.');
} catch (error) {
  if (page) {
    console.error((await page.locator('body').ariaSnapshot()).slice(-6500));
  }
  throw error;
} finally {
  host.kill();
  await browser?.close();
  await hostExit;
}
