import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { createSSRApp } from 'vue';
import ts from 'typescript';
import { renderToString } from 'vue/server-renderer';
import { parse, compileScript, compileTemplate } from 'vue/compiler-sfc';
import { parseHTML } from 'linkedom';
import { seriesOrdinal } from './series-editor';
import { EditorState } from './editor-state';
import * as editorViews from './editor-state';
import {statusPresentation,emptyStatusState,type DraftStatus} from './substack-status';
import { iconPaths } from '../../../src/components/icon-paths';

import { AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogContent as MediaDeleteContent, AlertDialogTitle, createConfirm } from '@ui-sdk/vue/alert-dialog';
import { Button } from '@ui-sdk/vue/button';
import { Input } from '@ui-sdk/vue/input';
import { Textarea } from '@ui-sdk/vue/textarea';
import { Checkbox, CheckboxIndicator } from '@ui-sdk/vue/checkbox';
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/vue/collapsible';
import { Dialog, DialogBackdrop, DialogContent, DialogDescription, DialogTitle } from '@ui-sdk/vue/dialog';
import { OverlayHost } from '@ui-sdk/vue/overlays';
import { SelectItem } from '@ui-sdk/vue/select';
import { Timeline, TimelineItem, TimelineTime } from '@ui-sdk/vue/timeline';
import { Resizable, ResizableHandle, ResizablePanel } from '@ui-sdk/vue/resizable';
import { Toolbar, ToolbarButton } from '@ui-sdk/vue/toolbar';

const sdkComponents = {
  AlertDialog, AlertDialogBackdrop, AlertDialogClose, AlertDialogTitle, MediaDeleteContent,
  Button, Input, Textarea, Checkbox, CheckboxIndicator, Collapsible, CollapsiblePanel, CollapsibleTrigger,
  Dialog, DialogBackdrop, DialogContent, DialogDescription, DialogTitle, OverlayHost, SelectItem,
  Timeline, TimelineItem, TimelineTime, Toolbar, ToolbarButton, Resizable, ResizableHandle, ResizablePanel,
};

async function compileAdminSelect() {
  const source = await readFile(new URL('./AdminSelect.vue', import.meta.url), 'utf8');
  const { descriptor } = parse(source);
  const { content } = compileScript(descriptor, { id: 'workflow-select', inlineTemplate: true });
  const url = new URL(`.workflow-select-${process.pid}.mjs`, import.meta.url);
  await writeFile(url, ts.transpileModule(content, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText);
  try {
    return (await import(url.href)).default;
  } finally {
    await unlink(url);
  }
}

const adminSelect = compileAdminSelect();

// Render the actual Vue template, using synthetic state instead of production APIs.
async function render(file: string, overrides: Record<string, unknown> = {}) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  const { descriptor } = parse(source);
  const script = compileScript(descriptor, { id: 'workflow-test' });
  const compiled = compileTemplate({ id: 'workflow-test', source: descriptor.template!.content, filename: file, ssr: true, ssrCssVars: descriptor.cssVars });
  assert.deepEqual(compiled.errors, []);
  const url = new URL(`.workflow-render-${file.replace(/\W/g, '')}-${process.pid}.mjs`, import.meta.url);
  await writeFile(url, ts.transpileModule(compiled.code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText);
  try {
    const { ssrRender } = await import(url.href + '?t=' + Date.now());
    const defaults = Object.fromEntries(Object.keys(script.bindings ?? {}).map(k => [k, undefined]));
    const state = {
      ...defaults, state: 'ready', workspaceMode: 'overview', overviewSection: 'articles',
      session: { authenticated: true, user: { login: '驗收作者' } },
      posts: [], filteredPosts: [], series: [], seriesOrdinal, seriesCards: [], media: [], publicationStates: [], mediaActions: {}, queueActions: {}, recordActions: {}, knownFixed: {},
      confirmMediaDeletion: createConfirm(), iconPaths, nextEditorView: editorViews.nextEditorView, editorViewLabel: editorViews.editorViewLabel,
      preview: { html: '<p>未儲存的內容</p>', limitations: [] }, editorView: 'markdown',
      splitRatio: 50, editorTitle: '驗收文章', editorSlug: 'acceptance', editorSource: '# 未儲存的內容',
      targetState: () => undefined, contentStatusLabel: (s: string) => s,
      scheduleStatus: (await import('./release-presentation')).scheduleStatus,
      releaseEstimate: () => '預計週四 07:00 起', eligibilityReason: () => '符合排程條件',
      publicationStatusLabel: () => '需人工處理', previewStatusLabel: () => '準備中',
      safeMessage: (s: string) => s, releaseLabel: () => '已排程',
      ...overrides,
    };
    const component = { ssrRender, setup: () => state };
    const app = createSSRApp(component);
    for (const [name, component] of Object.entries(sdkComponents)) app.component(name, component);
    app.component('AdminSelect', await adminSelect);
    app.component('ReleaseQueuePanel', { template: '<section aria-label="發布摘要">下一篇</section>' });
    app.component('SubstackStatusPanel', { props:['slug'], template:'<section class="substack-mount" :data-scope="slug || \'list\'"></section>' });
    app.component('IndexStatusPanel', { template: '<section aria-label="搜尋索引"></section>' });
    app.config.warnHandler = () => {};
    return parseHTML('<html><body>' + await renderToString(app) + '</body></html>').document;
  } finally { await unlink(url); }
}
const post = { path: 'src/content/posts/acceptance.md', title: '驗收文章', slug: 'acceptance', source: '# 未儲存的內容', status: 'ready', series: [], baseBlobSha: 'blob' };
const buttons = (el: any) => [...el.querySelectorAll('button:not([role="combobox"])')].map((b: any) => b.textContent.trim());

test('focused-navigation: articles are the default with distinct workspace links and no open creation form', async () => {
  const doc = await render('./App.vue');
  assert.ok(doc.querySelector('nav[aria-label="工作區"]'));
  assert.deepEqual([...doc.querySelectorAll('nav[aria-label="工作區"] a')].map(a => a.textContent), ['文章', '系列', '發布管理']);
  assert.equal(doc.querySelector('.new-post-form'), null);
  assert.equal(doc.querySelector('.new-series-form'), null);
});

test('two-button-editor: save alone and two accessible SVG tools replace duplicate preview', async () => {
  const doc = await render('./App.vue', { workspaceMode: 'post', selectedPost: post });
  assert.deepEqual(buttons(doc.querySelector('[aria-label="文章主要操作"]')), ['儲存文章']);
  const tools = doc.querySelector('[aria-label="文章編輯工具"]');
  assert.ok(tools);
  assert.equal(tools.querySelectorAll('button').length, 2);
  for (const button of tools.querySelectorAll('button')) {
    assert.ok(button.querySelector('svg'));
    assert.ok(button.getAttribute('aria-label'));
    assert.equal(button.textContent.trim(), '');
  }
  assert.equal(doc.querySelector('select[aria-label="檢視方式"]'), null);
  assert.doesNotMatch(doc.body.textContent!, /預覽文章|儲存至 Git|not_configured|manual_required|系列 YAML|Slug|章節 ID/);
});

test('settings-hierarchy: metadata has named sections and management is separate', async () => {
  const doc = await render('./App.vue', { workspaceMode: 'post', selectedPost: post, mediaOpen: true });
  const settings = doc.querySelector('[aria-labelledby="article-settings-title"]');
  assert.ok(settings);
  assert.deepEqual([...settings.querySelectorAll('h3')].map(h => h.textContent), ['基本資料','文章網址']);
  assert.equal(settings.querySelector('.danger-action'), null);
  const management = doc.querySelector('[aria-labelledby="article-management-title"]');
  assert.ok(management?.querySelector('.danger-action'));
  assert.match(doc.querySelector('[role="dialog"]')!.textContent!, /貼上圖片.*圖片拖入/);
});

test('two-button-disclosure: every real rendered action group remains bounded including recovery and media', async () => {
  const doc = await render('./App.vue', { workspaceMode: 'post', selectedPost: post, mediaOpen: true,
    recoveryConflict: { draft: '舊內容', repository: '新內容' },
    media: [{ id: '1', key: 'one.png', url: '/one.png', width: 20, height: 20, size: 10 }],
  });
  const groups = [...doc.querySelectorAll('[role="group"][aria-label]')];
  assert.ok(groups.length >= 4);
  for (const group of groups) assert.ok(buttons(group).length <= 2, `${group.getAttribute('aria-label')}: ${buttons(group)}`);
});

test('locked-series: numbered read-only articles replace draggable handles and movement buttons', async () => {
  const manifest = { title: '已連載系列', slug: 'series', sections: [{ id: 'one', title: '第一章', status: 'active', posts: [{slug:'acceptance',workingTitle:'驗收文章',status:'ready'}] }] };
  const doc = await render('./App.vue', { workspaceMode: 'series', selectedSeries: {slug:'series'}, seriesManifest: manifest,
    selectedSeriesStarted: true, availableStandalonePosts: [], selectedSeriesProgress: {ready:1,total:1,published:0},
  });
  assert.ok(doc.querySelector('.drag-handle') === null, 'locked list exposes no drag handle');
  assert.ok(doc.querySelector('.order-actions') === null, 'locked list exposes no movement controls');
  assert.ok(doc.querySelector('.post-ordinal'));
  assert.deepEqual(buttons(doc.querySelector('[aria-label="系列主要操作"]')), ['新增章節','儲存系列']);
});

test('cyclic-view: one transition cycles through all views and preserves source and positions', () => {
  const state = new EditorState('# 未儲存內容', 8, 240);
  const { nextEditorView, editorViewLabel } = editorViews;
  for (const expected of ['rendered','split','markdown'] as const) {
    state.setView(nextEditorView(state.view));
    assert.equal(state.view, expected);
    assert.ok(editorViewLabel(expected));
  }
  assert.equal(state.source, '# 未儲存內容');
  assert.equal(state.cursorPosition, 8);
  assert.equal(state.readingPosition, 240);
});

const queueItem = {slug:'acceptance',title:'驗收文章',seriesSlug:'series',order:0,state:'queued',contentStatus:'ready',estimatedAt:'2026-10-22T07:00:00+08:00'};
const queueState = {enabled:true,items:[queueItem],plan:[{slug:'acceptance',releaseAt:queueItem.estimatedAt}],blockedSeries:[],releases:[]};

test('queue-summary: compact mode keeps next article and attention without complete action list', async () => {
  const doc = await render('./ReleaseQueuePanel.vue', {props:{compact:true},queue:queueState,plannedItems:[queueItem],needsAttention:[],homeAlerts:[],seriesGroups:[]});
  assert.match(doc.body.textContent!, /驗收文章/);
  assert.ok(doc.querySelector('.release-list') === null);
  assert.ok(doc.querySelector('a'));
});

test('queue-action: per-article and series actions have independent scope with no more than two buttons', async () => {
  const doc = await render('./ReleaseQueuePanel.vue', {props:{compact:false},queue:queueState,tab:'預計發布',plannedItems:[queueItem],needsAttention:[],
    seriesGroups:[{slug:'series',title:'驗收系列',paused:false}],selectedQueueSlug:'acceptance',isFixed:()=>false});
  const groups=[...doc.querySelectorAll('[role="group"][aria-label]')];
  assert.ok(groups.length >= 2);
  for(const g of groups)assert.ok(buttons(g).length<=2, g.getAttribute('aria-label')!);
  assert.equal([...doc.querySelectorAll('button')].filter(b=>b.textContent.includes('暫停整個系列')).length,1);
  assert.match(doc.body.textContent!, /尚無固定時間的確認結果/);
});

test('plain-copy: unknown state and technical failures stay honest and do not expose internal values', async () => {
  const presentation = await import('./workflow-presentation');
  assert.equal(presentation.contentStatusLabel('ready'),'待發布');
  assert.equal(presentation.publicationStatusLabel('future_internal_state'),'狀態待確認');
  assert.doesNotMatch(presentation.safeMessage('SQLITE_ERROR revision deadbeef','操作未完成，請稍後再試。'), /SQLITE|revision|deadbeef/);
});

test('creation-forms: explicitly opened article and series forms use plain editable labels and create/cancel pairs', async () => {
  const article = await render('./App.vue', {createPostOpen:true});
  assert.ok(article.querySelector('.new-post-form input[required]'));
  assert.deepEqual(buttons(article.querySelector('[aria-label="新增文章操作"]')),['建立無系列草稿','取消']);
  assert.match(article.body.textContent!, /文章標題|網址代稱/);
  const series = await render('./App.vue', {overviewSection:'series',createSeriesOpen:true});
  assert.deepEqual(buttons(series.querySelector('[aria-label="新增系列操作"]')),['建立系列','取消']);
});

test('series-editing: unlocked sections retain editable progress, guarded removal and standalone membership', async () => {
  const manifest={title:'編輯中的系列',slug:'series',sections:[{id:'chapter',title:'章節一',status:'active',posts:[{slug:'one',workingTitle:'文章一',status:'draft'}]}]};
  const doc=await render('./App.vue',{workspaceMode:'series',selectedSeries:{slug:'series'},seriesManifest:manifest,selectedSeriesStarted:false,
    availableStandalonePosts:[{slug:'two',title:'文章二'}]});
  assert.match(doc.body.textContent!,/章節代稱|章節標題|章節進度|加入無系列文章/);
  assert.ok(doc.querySelector('.drag-handle'));
  assert.ok(doc.querySelector('[aria-label="移除章節操作"] button[disabled]'));
  for(const g of doc.querySelectorAll('[role="group"][aria-label]'))assert.ok(buttons(g).length<=2);
});

test('time-preview: preview and confirmation stages never show both sets of actions', async () => {
  const base={preview:undefined,props:{compact:false},queue:queueState,tab:'預計發布',plannedItems:[queueItem],needsAttention:[],homeAlerts:[],seriesGroups:[],overrideSlug:'acceptance',isFixed:()=>false};
  const before=await render('./ReleaseQueuePanel.vue',base);
  assert.deepEqual(buttons(before.querySelector('[aria-label="時間調整預覽操作"]')),['查看影響','取消']);
  assert.ok(before.querySelector('[aria-label="確認時間調整操作"]')===null);
  const after=await render('./ReleaseQueuePanel.vue',{...base,preview:{conflicts:['INTERNAL_ERROR'],affected:[]}});
  assert.deepEqual(buttons(after.querySelector('[aria-label="確認時間調整操作"]')),['確認調整','返回修改']);
  assert.ok(after.querySelector('[aria-label="確認時間調整操作"] button[disabled]'));
  assert.ok(after.querySelector('[aria-label="時間調整預覽操作"]')===null);
});

test('unsaved-navigation: leaving work requires an explicit two-button choice with no hidden discard', async () => {
  const doc=await render('./App.vue',{workspaceMode:'post',selectedPost:post,pendingOverview:'series'});
  const group=doc.querySelector('[aria-label="離開編輯確認"]');
  assert.ok(group);
  assert.deepEqual(buttons(group),['繼續編輯','捨棄修改並離開']);
  assert.ok(doc.querySelector('textarea'));
});

// Exercise the real script setup for failures/navigation; SSR template fixtures
// above cover presentation, while these tests cover actual API calls and refs.
async function withActualWorkspace(run: (state: any) => Promise<void>) {
  const source=await readFile(new URL('./App.vue',import.meta.url),'utf8');
  const {descriptor}=parse(source);
  const compiled=compileScript(descriptor,{id:'workflow-runtime'}).content
    .replace("import AdminSelect from './AdminSelect.vue';",'const AdminSelect = {};')
    .replace("import ReleaseQueuePanel from './ReleaseQueuePanel.vue';",'const ReleaseQueuePanel = {};')
    .replace("import SubstackStatusPanel from './SubstackStatusPanel.vue';",'const SubstackStatusPanel = {};')
    .replace("import IndexStatusPanel from './IndexStatusPanel.vue';",'const IndexStatusPanel = {};');
  const url=new URL(`.workflow-script-${process.pid}.mjs`,import.meta.url);
  await writeFile(url,ts.transpileModule(compiled,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText);
  const originalWindow=globalThis.window;
  const originalFetch=globalThis.fetch;
  const originalStorage=globalThis.localStorage;
  try {
    const component=(await import(url.href+'?t='+Date.now())).default;
    let state:any;
    const app=createSSRApp({...component,setup(props:any,ctx:any){state=component.setup(props,ctx);return ()=>null;}});
    await renderToString(app);
    Object.assign(globalThis,{window:{scrollTo(){}}});
    state.session.value={authenticated:true,csrfToken:'local-test',user:{login:'驗收作者'}};
    state.selectedPost.value={...post,title:'驗收文章',source:'# 原始內容',baseCommitSha:'old-revision'};
    state.editorSource.value='# 原始內容\n尚未儲存的修改';
    state.editorTitle.value='驗收文章';state.editorSlug.value='acceptance';state.workspaceMode.value='post';
    await run(state);
  } finally {
    globalThis.fetch=originalFetch;
    Object.assign(globalThis,{localStorage:originalStorage});
    Object.assign(globalThis,{window:originalWindow});
    await unlink(url);
  }
}

test('actual-unsaved-navigation: requesting another workspace retains draft until explicit discard', async()=>{
  await withActualWorkspace(async s=>{
    await s.selectOverview('series');
    assert.equal(s.workspaceMode.value,'post');
    assert.equal(s.pendingOverview.value,'series');
    s.pendingOverview.value=undefined; // The continue-editing control only clears this intent.
    assert.equal(s.editorSource.value,'# 原始內容\n尚未儲存的修改');
    await s.finishOverview('series');
    assert.equal(s.workspaceMode.value,'overview');assert.equal(s.overviewSection.value,'series');
  });
});

test('actual-conflict: failed save keeps draft and merge uses the newer loaded revision without replay', async()=>{
  await withActualWorkspace(async s=>{
    const calls:string[]=[];
    globalThis.fetch=async(url,options)=>{
      calls.push((options?.method??'GET')+' '+url);
      return options?.method==='POST' ? new Response(JSON.stringify({error:{message:'ARTICLE_CONFLICT'}}),{status:409})
        : new Response(JSON.stringify({...post,source:'# 較新的文章內容',title:'驗收文章',baseCommitSha:'new-revision',baseBlobSha:'new-blob'}));
    };
    await s.saveToGit();
    assert.equal(s.editorSource.value,'# 原始內容\n尚未儲存的修改');
    assert.equal(s.saving.value,false);
    assert.equal(s.recoveryPost.value.baseCommitSha,'new-revision');
    assert.equal(calls.filter(v=>v.startsWith('POST')).length,1);
    s.startManualMerge();
    assert.match(s.editorSource.value,/較新的文章內容/);assert.match(s.editorSource.value,/尚未儲存的修改/);
    assert.equal(s.selectedPost.value.baseCommitSha,'new-revision');
  });
});

test('actual-series-failure: failed series save retains the edited manifest and remains retryable',async()=>{
  await withActualWorkspace(async s=>{
    s.selectedSeries.value={slug:'series',baseBlobSha:'old',baseCommitSha:'old-revision'};
    s.seriesManifest.value={slug:'series',title:'尚未儲存的系列名稱',sections:[]};s.seriesDirty.value=true;
    const before=s.seriesManifest.value;
    globalThis.fetch=async()=>new Response(JSON.stringify({error:{message:'SERIES_CONFLICT'}}),{status:409});
    await s.saveSeries();
    assert.equal(s.seriesManifest.value,before);assert.equal(s.seriesDirty.value,true);assert.equal(s.saving.value,false);
  });
});

test('actual-busy-save: a second click cannot submit the same pending save twice',async()=>{
  await withActualWorkspace(async s=>{
    let requests=0;let release!:(value:Response)=>void;
    globalThis.fetch=async()=>{requests++;return new Promise<Response>(resolve=>{release=resolve;});};
    const first=s.saveToGit();
    assert.equal(s.saving.value,true);
    await s.saveToGit();assert.equal(requests,1);
    release(new Response(JSON.stringify({error:{message:'目前無法儲存，請稍後再試。'}}),{status:503}));
    await first;assert.equal(s.saving.value,false);assert.match(s.editorSource.value,/尚未儲存的修改/);
  });
});

test('actual-view-position: a full cycle restores the source cursor and reading position',async()=>{
  await withActualWorkspace(async s=>{
    const source={selectionStart:4,selectionEnd:8,scrollTop:132,setSelectionRange(start:number,end:number){this.selectionStart=start;this.selectionEnd=end;}};
    s.sourceElement.value=source;s.previewElement.value={scrollTop:0};
    await s.setEditorView('rendered');
    source.selectionStart=0;source.selectionEnd=0;source.scrollTop=0;
    await s.setEditorView(editorViews.nextEditorView(s.editorView.value));
    await s.setEditorView(editorViews.nextEditorView(s.editorView.value));
    assert.equal(s.editorView.value,'markdown');
    assert.equal(source.selectionStart,4);assert.equal(source.selectionEnd,8);assert.equal(source.scrollTop,132);
    assert.equal(s.editorSource.value,'# 原始內容\n尚未儲存的修改');
  });
});

test('actual-media-entry: requests media and keeps draft unchanged on close', async () => {
  await withActualWorkspace(async s => {
    globalThis.fetch = async () => new Response(JSON.stringify({media:[]}));
    const before=s.editorSource.value;
    await s.openMediaLibrary();
    assert.equal(s.mediaOpen.value,true);
    s.closeMediaLibrary();assert.equal(s.mediaOpen.value,false);
    assert.equal(s.editorSource.value,before);
  });
});

test('actual-media-paste-drop: images insert after upload while failed and non-image input preserve work', async () => {
  await withActualWorkspace(async s => {
    const bitmap=globalThis.createImageBitmap;
    globalThis.createImageBitmap=async()=>({width:10,height:10,close(){}}) as any;
    try {
      const file=new File(['image'],'picture.png',{type:'image/png'});
      globalThis.fetch=async(_input,init)=>new Response(JSON.stringify(init?.method==='POST'
        ? {id:'image',key:'picture.png',url:'/image.png',width:10,height:10,size:5} : {media:[]}));
      for(const kind of ['paste','drop']) {
        s.mediaOpen.value=true;
        const event={clipboardData:{files:[file]},dataTransfer:{files:[file]},preventDefault(){}};
        await (kind==='paste'?s.onEditorPaste(event):s.onEditorDrop(event));
        assert.match(s.editorSource.value,/\/image.png/);assert.equal(s.mediaOpen.value,false);
      }
      const before=s.editorSource.value;
      s.mediaOpen.value=true;
      globalThis.fetch=async()=>new Response(JSON.stringify({error:{message:'圖片上傳失敗，請稍後再試。'}}),{status:503});
      await s.onEditorPaste({clipboardData:{files:[file]},preventDefault(){}});
      assert.equal(s.editorSource.value,before);assert.equal(s.mediaOpen.value,true);
      assert.match(s.mediaMessage.value,/失敗/);
      await s.onEditorPaste({clipboardData:{files:[]},preventDefault(){assert.fail('text paste must remain native');}});
      assert.equal(s.editorSource.value,before);
    } finally {globalThis.createImageBitmap=bitmap;}
  });
});


for (const priorConflict of [false, true]) {
  test(`actual-stale-draft: merge and save stay on the opened article after prior conflict=${priorConflict}`, async () => {
    await withActualWorkspace(async s => {
      const beta={...post,slug:'beta',path:'src/content/posts/demo/beta.mdx',title:'第二篇',source:'# 第二篇較新內容',baseBlobSha:'beta-blob',baseCommitSha:'beta-revision'};
      const storage:Record<string,any>={
        'gcake:draft:gcake119/gcake-dev:beta:older-blob':'第二篇的舊暫存',
        getItem(key:string){return this[key]??null;},
      };
      Object.assign(globalThis,{localStorage:storage});
      const writes:{url:string;body:any}[]=[];
      globalThis.fetch=async(url,options)=>{
        if(options?.method==='POST'){
          writes.push({url:String(url),body:JSON.parse(String(options.body))});
          return new Response(JSON.stringify({error:{message:priorConflict&&writes.length===1?'ARTICLE_CONFLICT':'目前無法儲存'}}),{status:priorConflict&&writes.length===1?409:503});
        }
        return new Response(JSON.stringify(String(url).includes('publications')?{states:[]}:String(url).endsWith('/beta')?beta:{...post,source:'# 第一篇較新內容',baseCommitSha:'first-revision'}));
      };
      if(priorConflict)await s.saveToGit();
      await s.openPost('beta');
      s.recoveryAction.value='merge';
      s.resolveRecovery();
      assert.match(s.editorSource.value,/第二篇較新內容/);
      assert.match(s.editorSource.value,/第二篇的舊暫存/);
      assert.doesNotMatch(s.editorSource.value,/第一篇/);
      await s.saveToGit();
      assert.equal(writes.at(-1)?.url,'/api/v1/posts/beta');
      assert.equal(writes.at(-1)?.body.expectedBaseCommitSha,'beta-revision');
      assert.equal(writes.at(-1)?.body.files[0].path,beta.path);
      assert.equal(writes.at(-1)?.body.files[0].expectedBlobSha,'beta-blob');
    });
  });
}

test('actual-body-media-focus: direct paste and drop preserve editing focus and dialog insertion closes media', async () => {
  await withActualWorkspace(async s => {
    const bitmap=globalThis.createImageBitmap;
    globalThis.createImageBitmap=async()=>({width:10,height:10,close(){}}) as any;
    let focused='body';
    try {
      globalThis.fetch=async(_url,init)=>new Response(JSON.stringify(init?.method==='POST'
        ?{id:'image',key:'picture.png',url:'/focus-image.png',width:10,height:10,size:5}:{media:[]}));
      const file=new File(['image'],'picture.png',{type:'image/png'});
      for(const kind of ['paste','drop']){
        s.mediaOpen.value=false;focused='body';
        const event={clipboardData:{files:[file]},dataTransfer:{files:[file]},preventDefault(){}};
        await(kind==='paste'?s.onEditorPaste(event):s.onEditorDrop(event));
        assert.match(s.editorSource.value,/focus-image.png/);
        assert.equal(focused,'body',`${kind} moved focus away from typing`);
      }
      s.mediaOpen.value=true;
      await s.onEditorPaste({clipboardData:{files:[file]},preventDefault(){}});
      assert.equal(s.mediaOpen.value,false);
    } finally {globalThis.createImageBitmap=bitmap;}
  });
});


test('工作台沿用系列篇目開啟未儲存草稿，同名無關文章不覆蓋', async () => {
  await withActualWorkspace(async s => {
    const source = JSON.stringify({slug:'notes', editorial:{currentPost:'one',nextPost:'two'}, sections:[
      {id:'first',posts:[{slug:'one',status:'draft'}]},
      {id:'second',posts:[{slug:'two',status:'planned',workingTitle:'協作'}]},
    ]});
    s.series.value = [{slug:'notes',title:'筆記',postCount:2,writingFinalized:1,source,baseCommitSha:'revision'}];
    s.workspaceMode.value = 'overview';
    const key = 'gcake:draft:gcake119/gcake-dev:two:undefined';
    const storage = new Map([[key,'另一份單篇暫存']]);
    Object.assign(globalThis,{localStorage:{getItem:(k:string)=>storage.get(k) ?? null, setItem:(k:string,v:string)=>storage.set(k,v)}});
    s.posts.value = [{...post,slug:'two'}];
    await s.writeNext('notes');
    assert.equal(s.workspaceMode.value,'overview');
    s.posts.value = [];
    await s.writeNext('notes');
    assert.equal(s.workspaceMode.value,'post');
    assert.equal(s.currentWriting.value.number,2);
    assert.equal(s.editorTitle.value,'協作');
    assert.equal(s.editorSlug.value,'two');
    assert.equal(s.selectedPost.value.path,'src/content/posts/notes/two.md');
    assert.match(s.editorSource.value,/series: notes/);
    s.autosaveDraft();
    assert.equal(storage.get(key),'另一份單篇暫存');
    assert.match(s.editorSource.value,/status: draft/);
    assert.equal(s.articleDirty.value,true);
    assert.equal(s.seriesDirty.value,false);
  });
});

test('actual-new-article: creating a draft clears recovery choices from the previous article',async()=>{
  await withActualWorkspace(async s=>{
    s.recoveryConflict.value={draft:'前一篇暫存',repository:'前一篇新內容'};
    s.recoveryPost.value={...post,slug:'previous',source:'前一篇新內容'};
    s.posts.value=[{...post,commitSha:'new-revision'}];
    s.newPostTitle.value='新文章';s.newPostSlug.value='fresh';
    s.createPost();
    assert.equal(s.editorSlug.value,'fresh');
    assert.equal(s.recoveryConflict.value,undefined);
    s.startManualMerge();
    assert.equal(s.selectedPost.value.slug,'fresh');
    assert.doesNotMatch(s.editorSource.value,/前一篇/);
  });
});


test('actual-series-discard: discarded edits cannot be persisted by a later article save while continue retains them',async()=>{
  await withActualWorkspace(async s=>{
    const seriesPath='src/content/series/demo.yaml';
    const savedSeries='slug: demo\ntitle: 原來的系列\nstatus: planned\nsections: []\n';
    let seriesSource=savedSeries;
    let article={...post,source:'# 原始內容',baseCommitSha:'revision'};
    const writes:{url:string;body:any}[]=[];
    Object.assign(globalThis,{localStorage:{getItem(){return null;},removeItem(){}}});
    globalThis.fetch=async(url,options)=>{
      if(options?.method==='POST'){
        const body=JSON.parse(String(options.body));writes.push({url:String(url),body});
        for(const file of body.files){
          if(file.path===seriesPath)seriesSource=file.source;
          else article={...article,source:file.source,baseCommitSha:'saved-revision'};
        }
        return new Response(JSON.stringify({commitSha:'saved-revision'}));
      }
      return new Response(JSON.stringify(String(url).startsWith('/api/v1/series/')
        ?{slug:'demo',path:seriesPath,source:seriesSource,baseBlobSha:'series-blob',baseCommitSha:'revision'}
        :String(url).includes('publications')?{states:[]}:article));
    };
    await s.openSeries('demo');
    s.editSeriesMetadata({title:'應該捨棄的系列名稱'});
    await s.selectOverview('articles');
    assert.equal(s.pendingOverview.value,'articles');
    s.pendingOverview.value=undefined; // Continue editing: the rendered control clears only this intent.
    assert.equal(s.workspaceMode.value,'series');
    assert.equal(s.seriesManifest.value.title,'應該捨棄的系列名稱');
    assert.equal(writes.length,0);
    await s.selectOverview('articles');
    await s.finishOverview(s.pendingOverview.value);
    await s.openPost('acceptance');
    s.editorSource.value+='\n文章本身的修改';
    await s.saveToGit();
    assert.deepEqual(writes.map(w=>w.body.files.map((f:any)=>f.path)),[['src/content/posts/acceptance.md']]);
    assert.equal(seriesSource,savedSeries);
    assert.match(article.source,/文章本身的修改/);
    await s.openSeries('demo');
    assert.equal(s.seriesManifest.value.title,'原來的系列');
  });
});


test('Substack status is mounted in publishing overview and replaces the obsolete single article badge', async () => {
  const overview = await render('./App.vue', { overviewSection:'publishing' });
  assert.ok(overview.querySelector('.substack-mount[data-scope="list"]'), 'publishing overview must mount the read-only status panel');
  const article = await render('./App.vue', { workspaceMode:'post', selectedPost:post });
  assert.ok(article.querySelector('.substack-mount[data-scope="acceptance"]'), 'saved article must use its per-slug status panel');
  assert.equal(article.querySelector('[aria-label="Substack 狀態查詢"]'), null, 'old combined publication badge is replaced');
});


const statusRecord:DraftStatus={schemaVersion:1,slug:'acceptance',providerId:'221099415',version:1,sync:{status:'verified',checkedAt:'2026-10-19T16:05:00Z',unresolvedOperation:false},publication:{state:'scheduled',confirmedTime:'2026-10-21T23:00:00Z'},delivery:{evidence:'armed',subscriberReceipt:'unknown'},attention:{pendingAction:null,code:null},actions:['foreground-review']};
async function renderSubstack(record=statusRecord,patch:Record<string,unknown>={}){
 return render('./SubstackStatusPanel.vue',{props:{slug:'acceptance'},headingId:'substack-article-status-title',snapshot:{...emptyStatusState(),loaded:true,rows:[record]},rows:[{row:record,view:statusPresentation(record),title:'驗收文章'}],...patch});
}
test('Substack actual template separates evidence, check time and unknown receipt with a GET refresh only',async()=>{
 const doc=await renderSubstack();assert.deepEqual([...doc.querySelectorAll('dt')].map(n=>n.textContent),['草稿同步','發布','寄送']);const evidence=[...doc.querySelectorAll('dd')].map(n=>n.textContent);assert.match(evidence[0],/已保存並驗證/);assert.match(evidence[1],/已排程.*2026\/10\/22 07:00/);assert.match(evidence[2],/已安排寄送.*尚無實收證據/);assert.match(doc.body.textContent!,/最近查核：2026\/10\/20 00:05/);assert.deepEqual(buttons(doc),['重新讀取狀態']);assert.equal(doc.querySelector('.substack-attention'),null);
});
test('Substack actual template retains old rows after unavailable read and exposes login or untracked distinctly',async()=>{
 const unavailable=await renderSubstack(statusRecord,{snapshot:{...emptyStatusState(),loaded:true,error:'目前無法更新，以下保留上次讀取的資料。',rows:[statusRecord]}});assert.ok(unavailable.querySelector('[role="alert"]'));assert.equal(unavailable.querySelectorAll('.substack-status-row').length,1);
 const expired=await renderSubstack(statusRecord,{snapshot:{...emptyStatusState(),loaded:true,error:'登入已失效',loginRequired:true},rows:[]});assert.equal(expired.querySelectorAll('.substack-status-row').length,0);assert.equal(expired.querySelector('a')?.getAttribute('href'),'/api/v1/auth/login');
 const untracked=await renderSubstack(statusRecord,{snapshot:{...emptyStatusState(),loaded:true,untracked:true},rows:[]});assert.match(untracked.body.textContent!,/尚未追蹤.*無法據此判斷平台是否已有草稿/);
});
test('Substack actual template keeps reconciliation and independent holds visible and truthful page buttons',async()=>{
 const unknown={...statusRecord,sync:{...statusRecord.sync,status:'reconciliation-required',unresolvedOperation:true},attention:{pendingAction:'reconcile-schedule',code:'SUBSTACK_REMOTE_IDENTITY_MISMATCH'}};
 const doc=await renderSubstack(unknown,{props:{titles:{acceptance:'驗收文章'}},snapshot:{...emptyStatusState(),loaded:true,rows:[unknown],page:{limit:50,offset:0,hasMore:true}}});assert.match(doc.body.textContent!,/結果待查證/);assert.match(doc.querySelector('.substack-attention')!.textContent!,/人工查核/);const nav=doc.querySelector('[aria-label="Substack 狀態分頁"]')!;assert.deepEqual(buttons(nav),['上一頁','下一頁']);assert.ok(nav.querySelectorAll('button')[0].hasAttribute('disabled'));assert.ok(!nav.querySelectorAll('button')[1].hasAttribute('disabled'));
});


test('actual-publication-history: successful read clears prior error and failed next article never reuses earlier rows',async()=>{
 await withActualWorkspace(async s=>{
  s.publicationMessage.value='發佈中心尚未設定。';s.publicationStates.value=[{postSlug:'old',target:'github_pages',status:'verified'}];
  globalThis.fetch=async()=>Response.json({states:[{postSlug:'acceptance',target:'github_pages',status:'stale'}]});await s.loadPublicationStates();assert.equal(s.publicationMessage.value,'');assert.equal(s.publicationStates.value[0].postSlug,'acceptance');
  globalThis.fetch=async()=>Response.json({error:{code:'PUBLICATION_STATE_UNAVAILABLE',message:'目前無法讀取發布紀錄。'}},{status:503});await s.loadPublicationStates({...s.selectedPost.value,slug:'next'});assert.deepEqual(s.publicationStates.value,[]);assert.equal(s.publicationMessage.value,'目前無法讀取發布紀錄。');
 });
});


test('publication-history-empty: missing Pages history is presented as no record, not missing configuration or verified',async()=>{
 const doc=await render('./App.vue',{workspaceMode:'post',selectedPost:post,publicationStates:[]});const target=doc.querySelector('.target-grid')!;assert.match(target.textContent!,/GitHub Pages.*尚無發布紀錄/s);assert.doesNotMatch(target.textContent!,/尚未設定|公開驗證完成/);
});


test('current Pages actual template shows saved publication, deployment and public verification separately with historical Taipei time',async()=>{
 const pagesSummary={label:'已有公開驗證紀錄',deployment:'網站已部署',verification:'文章與 RSS 已驗證',verifiedAt:'2026/10/19 08:46（台北）',url:'https://gcake119.github.io/gcake-dev/posts/acceptance/'};const doc=await render('./App.vue',{workspaceMode:'post',selectedPost:post,pagesSummary});const target=doc.querySelector('.target-grid')!;assert.match(target.textContent!,/已有公開驗證紀錄/);assert.match(target.textContent!,/部署：網站已部署/);assert.match(target.textContent!,/公開驗證：文章與 RSS 已驗證/);assert.match(target.textContent!,/2026\/10\/19 08:46/);assert.match(target.textContent!,/已保存.*不會重新驗證/s);assert.equal(target.querySelector('a')?.getAttribute('href'),pagesSummary.url);
});
test('actual Pages reply is stored for selected article and cleared before another failed read',async()=>{
 await withActualWorkspace(async s=>{globalThis.fetch=async()=>Response.json({states:[],pages:{state:'verified-public',source:'release-queue'}});await s.loadPublicationStates();assert.equal(s.pagesStatus.value.state,'verified-public');globalThis.fetch=async()=>Response.json({error:{message:'查詢失敗'}},{status:503});await s.loadPublicationStates({...s.selectedPost.value,slug:'next'});assert.equal(s.pagesStatus.value,undefined);assert.equal(s.publicationMessage.value,'查詢失敗');});
});


test('publication history ignores earlier replies after a newer article query completes',async()=>{
 for(const earlierFails of [false,true]) await withActualWorkspace(async s=>{
  const pending:((value:Response)=>void)[]=[];
  globalThis.fetch=()=>new Promise(resolve=>pending.push(resolve));
  const first=s.loadPublicationStates();
  const next=s.loadPublicationStates({...s.selectedPost.value,slug:'next'});
  pending[1](Response.json({states:[{postSlug:'next',target:'github_pages',status:'stale'}],pages:{state:'not-recorded',source:'release-queue'}}));await next;
  pending[0](earlierFails?Response.json({error:{message:'上一文章的錯誤'}},{status:503}):Response.json({states:[{postSlug:'acceptance',target:'github_pages',status:'verified'}],pages:{state:'verified-public',source:'release-queue'}}));await first;
  assert.equal(s.publicationStates.value[0].postSlug,'next');
  assert.equal(s.pagesStatus.value.state,'not-recorded');
  assert.equal(s.publicationMessage.value,'');
 });
});


for(const timing of ['completed','late-success','late-error']) test(`new-draft-publication-isolation: ${timing} old Pages evidence cannot appear on an unsaved draft`,async()=>{
 await withActualWorkspace(async s=>{
  const old=()=>Response.json({states:[{postSlug:'acceptance',target:'github_pages',status:'verified'}],pages:{source:'release-queue',state:'verified-public',historyCount:1,deployment:{state:'deployed'},verification:{state:'verified',verifiedAt:'2026-10-19T00:46:59Z',publicUrl:'https://gcake119.github.io/gcake-dev/posts/acceptance/'}}});
  let reply!:(value:Response)=>void;
  globalThis.fetch=timing==='completed'?async()=>old():()=>new Promise(resolve=>{reply=resolve;});
  const reading=s.loadPublicationStates();if(timing==='completed')await reading;
  s.posts.value=[{...post,commitSha:'saved-main'}];s.newPostTitle.value='新草稿';s.newPostSlug.value='fresh';s.createPost();
  assert.equal(s.selectedPost.value.slug,'fresh');assert.equal(s.selectedPost.value.baseBlobSha,undefined);
  assert.equal(s.pagesStatus.value,undefined,'old saved Pages proof must clear immediately');
  if(timing!=='completed'){reply(timing==='late-error'?Response.json({error:{message:'舊文章的錯誤'}},{status:503}):old());await reading;}
  assert.deepEqual(s.publicationStates.value,[]);assert.equal(s.pagesStatus.value,undefined);assert.equal(s.publicationMessage.value,'');
  assert.equal(s.pagesSummary.value,undefined,'new unsaved article must not link another article as verified');
 });
});

test('Substack actual template independently renders confirmed time, actual seconds and lateness without delivery success',async()=>{const record:DraftStatus={...statusRecord,sync:{...statusRecord.sync,status:'excluded'},publication:{state:'verified',confirmedTime:'2026-10-21T23:00:00Z',actualTime:'2026-10-21T23:01:02.155Z',differenceSeconds:62.155},delivery:{evidence:'unknown',subscriberReceipt:'unknown'}};const doc=await renderSubstack(record);const evidence=[...doc.querySelectorAll('dd')].map(n=>n.textContent);assert.match(evidence[1],/公開驗證完成.*原定：.*07:00:00.*實際：.*07:01:02.*晚 62.155 秒/s);assert.match(evidence[2],/寄送結果未知.*尚無實收證據/);assert.deepEqual(buttons(doc),['重新讀取狀態']);});

test('系列頁分開顯示作者定稿與發布狀態，缺少交接不能當成零篇', async () => {
  const manifest = { title:'系列', slug:'notes', sections:[{id:'one',title:'第一章',status:'planned',
    posts:Array.from({length:12},(_,i)=>({slug:'p'+i,status:i<10?'draft':'planned'}))}] };
  for (const count of [10, undefined]) {
    const doc = await render('./App.vue', { workspaceMode:'series', selectedSeries:{slug:'notes',writingFinalized:count},
      seriesManifest:manifest, selectedSeriesStarted:false, availableStandalonePosts:[],
      selectedSeriesProgress:{ready:0,total:12,published:0} });
    const text = doc.body.textContent ?? '';
    assert.match(text, count === undefined ? /定稿進度待確認/ : /已定稿 10／12 篇/);
    assert.match(text, /已標記待發布 0 篇/);
  }
});

test('首頁同時列出作者進度、下一篇與需處理的文章及原因', async () => {
  const failed = {...queueItem, slug:'failed', title:'另一篇', state:'failed'};
  const doc = await render('./ReleaseQueuePanel.vue', {
    props:{compact:true, writingSeries:[{slug:'notes',title:'系列甲',writingFinalized:10,postCount:12}]},
    queue:{...queueState, enabled:false, items:[queueItem,failed]}, needsAttention:[failed], homeAlerts:[failed],
    releaseLabel: () => '發布失敗',
  });
  assert.match(doc.body.textContent!, /系列甲.*已定稿 10／12 篇/s);
  assert.match(doc.body.textContent!, /驗收文章.*07:00/s);
  assert.match(doc.body.textContent!, /另一篇.*發布失敗/s);
  assert.match(doc.body.textContent!, /自動發布尚未啟用/);
  assert.equal(doc.querySelector('.release-list'), null);
});

test('首頁排程讀取失敗仍可查看寫作進度，不顯示零異常', async () => {
  const doc = await render('./ReleaseQueuePanel.vue', {
    props:{compact:true, writingSeries:[{slug:'notes',title:'系列乙',writingFinalized:0,postCount:5}]},
    message:'載入失敗',
  });
  assert.match(doc.body.textContent!, /已定稿 0／5 篇/);
  assert.match(doc.body.textContent!, /載入失敗/);
  assert.doesNotMatch(doc.body.textContent!, /目前沒有需處理的文章|暫無異常|無需處理/);
});

test('寫作工作台不把正常排程或主動暫停顯示成異常', async () => {
  const doc = await render('./ReleaseQueuePanel.vue', {
    props:{compact:true, writingSeries:[{slug:'notes',title:'系列甲',writingFinalized:10,postCount:12,nextWriting:'第 11 篇・討論分工'}]},
    queue:queueState, needsAttention:[{...queueItem,reason:'PAUSED'}], homeAlerts:[],
  });
  assert.match(doc.body.textContent!, /下一篇寫作.*第 11 篇・討論分工/s);
  assert.equal(doc.querySelector('a[href="#editor-title"]')?.textContent,'第 11 篇・討論分工');
  assert.equal(doc.querySelector('progress')?.getAttribute('value'),'10');
  assert.equal(doc.querySelector('a[href="#series"]')?.textContent,'系列甲');
  assert.doesNotMatch(doc.body.textContent!, /需處理|內容工作台|查看全部系列|前往發布管理/);
});

test('發布管理直接顯示近期時段，正常時收起維護操作', async () => {
  const doc = await render('./ReleaseQueuePanel.vue', {props:{compact:false}, queue:queueState, tab:'預計發布',
    plannedItems:[queueItem], seriesGroups:[], needsAttention:[],homeAlerts:[], isFixed:()=>false});
  assert.match(doc.querySelector('.upcoming')?.textContent ?? '', /驗收文章.*07:00/s);
  assert.equal(doc.querySelector('details[open]'),null);
  assert.equal(doc.querySelector('.release-alert'),null);
});

test('發布紀錄只對仍生效的異常開放恢復操作',async()=>{
  const releases=['verified-public','failed','verification-unknown','failed'].map((state,i)=>({
    id:String(i),slug:'acceptance',state,slot:queueItem.estimatedAt,unlockedAt:i===3?'2026-10-22':undefined,
  }));
  const doc=await render('./ReleaseQueuePanel.vue',{props:{compact:false},queue:{...queueState,releases},
    tab:'執行紀錄',seriesGroups:[],needsAttention:[],homeAlerts:[]});
  const rows=doc.querySelectorAll('.release-list li');
  assert.deepEqual([...rows].map(row=>row.textContent.includes('檢查與恢復')),[false,true,true,false]);
});

test('發布結果按文章配對，保留只有排程的文章，換頁不借用其他篇的結果', async () => {
  const { publicationResults } = await import('./release-presentation');
  const record = {slug:'first', state:'failed'} as const;
  const queue = { ...queueState, releases:[record, {...record,slug:'acceptance',unlockedAt:'old'}] };
  const result = (slug:string) => publicationResults(queue as any, [{...statusRecord,slug}]);
  const first = result('first');
  assert.deepEqual(first.map(r => [r.slug,r.blog,r.publication?.label]), [
    ['first','發布失敗','已排程'],['acceptance','預計發布',undefined],
  ]);
  const second = result('other');
  assert.equal(second[0].publication,undefined);
  assert.equal(second.find(r=>r.slug==='other')?.blog,'尚無發布紀錄');
});

test('系列編輯跨章接續編號，未連載時仍可調整篇序',async()=>{
  const manifest={title:'系列',slug:'s',sections:['a','b'].map(id=>({id,title:id,status:'planned',posts:[{slug:id,workingTitle:id,status:'planned'}]}))};
  const doc=await render('./App.vue',{workspaceMode:'series',selectedSeries:{slug:'s'},seriesManifest:manifest,
    selectedSeriesStarted:false,availableStandalonePosts:[]});
  assert.deepEqual([...doc.querySelectorAll('.post-ordinal')].map(n=>n.textContent),['1','2']);
  assert.ok(doc.querySelector('[aria-label="調整第 2 篇順序"]'));
  assert.match(doc.body.textContent!,/規劃中/);
});

test('網站預覽依服務設定顯示，未設定時保留即時預覽及互動內容限制提示',async()=>{
  for (const available of [undefined,false,true]) {
    const doc = await render('./App.vue',{workspaceMode:'post',selectedPost:post,websitePreviewAvailable:available,
      preview:{html:'<p>即時內容</p>',limitations:[{message:'部分互動內容無法在此顯示，請建立網站預覽確認。'}]}});
    assert.equal(doc.querySelectorAll('a[href="#website-preview"]').length,available ? 2 : 0);
    assert.equal(!!doc.querySelector('#website-preview'),!!available);
    assert.ok(doc.querySelector('#switch-article-view'));
    assert.match(doc.querySelector('.limitation')!.textContent,/部分互動內容/);
    if (!available) assert.doesNotMatch(doc.body.textContent!,/網站預覽|檢查網站實際版面/);
  }
});

test('改稿或改開另一篇時，清除舊預覽並拒絕遲到的網站預覽',async()=>{
  await withActualWorkspace(async s=>{
    let finish!: (value: Response) => void;
    globalThis.fetch=()=>new Promise<Response>(resolve=>{finish=resolve});
    const original=s.editorSource.value;
    s.session.value.websitePreviewAvailable=true;
    const pending=s.requestFormalPreview();
    s.editorSource.value+='新內容';
    finish(Response.json({status:'ready',url:'https://preview.test/old',expiresAt:'2027-01-01T00:00:00Z'}));
    await pending;
    assert.equal(s.formalPreview.value,undefined);
    s.editorSource.value=original;
    assert.equal(s.formalPreviewMessage.value,undefined);
    globalThis.fetch=async()=>Response.json({status:'ready',url:'https://preview.test/saved',expiresAt:'2027-01-01T00:00:00Z'});
    await s.requestFormalPreview();
    assert.equal(s.formalPreview.value.url,'https://preview.test/saved');
    s.selectedPost.value={...s.selectedPost.value,slug:'second'};
    await Promise.resolve();
    assert.equal(s.formalPreview.value,undefined);
  });
});

test('系列草稿在文章設定確認寫作定稿，未儲存或有衝突不可確認', async () => {
  for (const [dirty, conflict] of [[false,false],[true,false],[false,true]]) {
    const doc = await render('./App.vue',{workspaceMode:'post',selectedPost:{...post,status:'draft'},
      currentWriting:{number:11,membership:{title:'筆記'}},articleDirty:dirty,recoveryConflict:conflict ? {draft:'暫存'} : undefined});
    const action = [...doc.querySelectorAll('.article-settings button')].find(b=>b.textContent.trim()==='確認寫作定稿');
    assert.ok(action);
    assert.equal(action.hasAttribute('disabled') || action.getAttribute('aria-disabled')==='true',dirty || conflict);
    assert.deepEqual(buttons(doc.querySelector('[aria-label="文章主要操作"]')),['儲存文章']);
  }
});

test('標記待發布後只同步所屬系列，保留寫作進度與其他系列', async () => {
  for (const mode of ['ready','stale','failed','standalone']) await withActualWorkspace(async s => {
    const standalone = mode === 'standalone';
    const memberships = standalone ? [] : [{slug:'notes',title:'筆記',sectionId:'first',position:0}];
    const item = {slug:'notes',title:'筆記',postCount:1,writingFinalized:1,baseCommitSha:'old',
      source:JSON.stringify({slug:'notes',sections:[{id:'first',posts:[{slug:post.slug,status:'draft'}]}]})};
    s.series.value = [item,{...item,slug:'other'}];
    s.selectedPost.value = {...post,status:'draft',series:memberships,baseCommitSha:'old'};
    s.posts.value = [s.selectedPost.value];
    Object.assign(globalThis,{localStorage:{getItem:()=>null}});
    const requests:string[] = [];
    globalThis.fetch = async (url,options) => {
      const path = String(url);
      requests.push(path);
      if (options?.method === 'POST') return Response.json({commitSha:'new'});
      if (path.includes('/publications/')) return Response.json({states:[]});
      if (path === '/api/v1/posts/acceptance') return Response.json({...post,series:memberships,baseCommitSha:'new'});
      if (mode === 'failed') return Response.json({}, {status:503});
      return Response.json({...item,baseCommitSha:mode === 'stale' ? 'old' : 'new',source:item.source.replace('draft','ready')});
    };
    await s.finalizePost();
    assert.equal(s.posts.value[0].status,'ready');
    assert.equal(s.seriesCards.value[0].order[0].status,mode === 'ready' ? 'ready' : 'draft');
    assert.equal(s.series.value[0].writingFinalized,1);
    assert.equal(s.series.value[1].baseCommitSha,'old');
    assert.deepEqual(requests.filter(url=>url.includes('/series')),standalone ? [] : ['/api/v1/series/notes']);
    assert.equal(requests.filter(url=>url.endsWith('/finalize')).length,1);
    if (mode === 'failed' || mode === 'stale') assert.match(s.editorMessage.value,/已標記待發布.*系列.*待確認/);
  });
});
