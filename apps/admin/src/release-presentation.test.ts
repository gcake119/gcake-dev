import { test } from 'node:test';
import assert from 'node:assert/strict';
import { releaseLabel, releaseEstimate, seriesProgress } from './release-presentation.js';
test('release presentation distinguishes estimates, verification and external notification', () => {
  assert.equal(releaseLabel('awaiting-verification'), '待公開確認');
  assert.equal(releaseLabel('verification-unknown'), '驗證異常');
  assert.match(releaseEstimate('2026-10-12T07:00:00+08:00'), /預計.*07:00 起/);
  const progress = seriesProgress({
    sections: [
      {
        posts: [{ status: 'published' }, { status: 'ready' }, { status: 'draft' }],
      },
    ],
  });
  assert.deepEqual(progress, { ready: 2, published: 1, total: 3 });
});

test('發布清單保留未排到時段的待發布文章，區分缺篇、待授權、暫停和可排程', async () => {
  const {publicationResults} = await import('./release-presentation.js');
  const item = {slug:'eleven',title:'第十一篇',seriesSlug:'blog',contentStatus:'ready',postPaused:false,seriesPaused:false,
    state:'waiting-eligibility',reason:'INCOMPLETE_SERIES',notification:'external-unreported' as const};
  const queue = {items:[item],plan:[],releases:[],enabled:true,blockedSeries:[{seriesSlug:'blog',reasons:['Incomplete post: twelve','Missing post file: twelve']}]};
  const first = () => publicationResults(queue,[])[0];
  assert.equal(first()?.slug,'eleven');
  assert.match(first().blog,/還有 1 篇/);
  assert.equal(first().publication,undefined);
  queue.blockedSeries[0].reasons=['SERIES_RELEASE_APPROVAL_REQUIRED'];
  assert.match(first().blog,/授權/);
  queue.blockedSeries=[];
  item.reason='PAUSED';
  assert.equal(first().blog,'已暫停');
  item.reason='';
  assert.match(first().blog,/待確認/);
  item.state='queued';
  assert.match(first().blog,/可排程.*尚無預計時段/);
  const planned = publicationResults({...queue,enabled:false,plan:[{slug:item.slug,releaseAt:'2027-02-08T07:00:00+08:00'}]},[])[0];
  assert.match(planned.schedule!,/預計.*07:00.*台北時間.*未啟用/);
});

test('鎖定時段仍提示自動發布未啟用，等待時段不能稱為已排程',async()=>{
  const {scheduleStatus,seriesHold} = await import('./release-presentation.js');
  const queue = {enabled:false,plan:[],items:[],releases:[{slug:'a',state:'committed-slot',slot:'2027-02-08T07:00:00+08:00'}],
    blockedSeries:[{seriesSlug:'series',reasons:['Incomplete post: a','SERIES_RELEASE_APPROVAL_REQUIRED']}]};
  assert.match(scheduleStatus(queue as any,'a').time!,/鎖定.*未啟用/);
  assert.match(seriesHold(queue as any,'series')!,/還有 1 篇.*授權/);
  assert.equal(scheduleStatus(undefined,'a').label,'排程待確認');
  assert.equal(scheduleStatus(queue as any,'missing').label,'排程待確認');
  assert.notEqual(releaseLabel('queued'),'已排程');
});
