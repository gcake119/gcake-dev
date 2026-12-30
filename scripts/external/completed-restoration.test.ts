import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const snapshot=JSON.parse(await readFile('src/data/external/ithome-2026.generated.json','utf8'));
const pin=JSON.parse(await readFile('src/data/external/ithome-2026.completed-manifest.json','utf8'));

test('the restoration command uses the saved completed snapshot and atomically replaces old 19-post content',async()=> {
  const {restoreCompletedSnapshotFile}=await import('./restore-completed-ithome-2026');
  const dir=await mkdtemp(path.join(tmpdir(),'gcake-completed-'));
  try {
    const output=path.join(dir,'snapshot.json');await writeFile(output,JSON.stringify({...snapshot,publicationState:'active',posts:snapshot.posts.slice(0,19)}));
    const urls:string[]=[];
    await restoreCompletedSnapshotFile({output,manifest:pin,fetchText:async url=>{urls.push(url);return JSON.stringify(snapshot);}});
    const result=JSON.parse(await readFile(output,'utf8'));
    assert.equal(result.posts.length,30);assert.equal(result.publicationState,'completed');assert.equal(result.revision,pin.revision);
    assert.deepEqual(urls,['https://gcake119.github.io/gcake-dev/ithome-snapshot.json']);
    assert.deepEqual(await readdir(dir),['snapshot.json']);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('unavailable, active, incomplete, changed revision and body/hash tampering retain the previous file without source fallback',async()=> {
  const {restoreCompletedSnapshotFile}=await import('./restore-completed-ithome-2026');
  const tampered=structuredClone(snapshot);tampered.posts[0].markdown+='tampered';tampered.posts[0].sha256=createHash('sha256').update(tampered.posts[0].markdown).digest('hex');
  const values=[null,'invalid JSON',{...snapshot,publicationState:'active',posts:snapshot.posts.slice(0,19)},{...snapshot,posts:snapshot.posts.slice(0,29)},{...snapshot,revision:'a'.repeat(40)},tampered,{...snapshot,posts:snapshot.posts.map((p:any,i:number)=>i?p:{...p,markdown:'corrupt'})}];
  const dir=await mkdtemp(path.join(tmpdir(),'gcake-completed-failure-'));
  try {
    const output=path.join(dir,'snapshot.json');const before='previous-known-snapshot';await writeFile(output,before);
    for(const value of values) {
      const urls:string[]=[];
      await assert.rejects(restoreCompletedSnapshotFile({output,manifest:pin,fetchText:async url=> {
        urls.push(url);
        if(value===null)throw new Error('HTTP 503');return typeof value==='string'?value:JSON.stringify(value);
      }}));
      // An assertion thrown inside fetchText would satisfy assert.rejects itself.
      assert.deepEqual(urls,['https://gcake119.github.io/gcake-dev/ithome-snapshot.json']);
      assert.equal(await readFile(output,'utf8'),before);assert.deepEqual(await readdir(dir),['snapshot.json']);
    }
  } finally {await rm(dir,{recursive:true,force:true});}
});


test('the actual restoration CLI exits nonzero on bad snapshot before a following build can run',async()=> {
  const dir=await mkdtemp(path.join(tmpdir(),'gcake-completed-cli-'));
  try {
    const output=path.join(dir,'src/data/external/ithome-2026.generated.json');
    await import('node:fs/promises').then(fs=>fs.mkdir(path.dirname(output),{recursive:true}));
    await writeFile(path.join(dir,'src/data/external/ithome-2026.completed-manifest.json'),JSON.stringify(pin));
    await writeFile(output,'previous-local-snapshot');
    const fake=path.join(dir,'fetch.mjs');
    await writeFile(fake, `globalThis.fetch=async url=>{if(url!=='https://gcake119.github.io/gcake-dev/ithome-snapshot.json')throw new Error('source request forbidden');return Response.json(${JSON.stringify({...snapshot,publicationState:'active',posts:snapshot.posts.slice(0,19)})});};`);
    const runner=fileURLToPath(new URL('./restore-completed-ithome-2026.ts',import.meta.url));
    const result=spawnSync(process.execPath,['--import',import.meta.resolve('tsx'),'--import',fake,runner],{cwd:dir,encoding:'utf8'});
    assert.notEqual(result.status,0);assert.match(result.stderr,/completed|Invalid input/);
    assert.equal(await readFile(output,'utf8'),'previous-local-snapshot');
  } finally {await rm(dir,{recursive:true,force:true});}
});

// Independent calendar for the published revision. Other fixtures exercise calendar validity alone.
const publishedDates = [
  '09-09', '09-10', '09-11', '09-12', '09-13', '09-14', '09-15', '09-16', '09-17', '09-18',
  '09-19', '09-20', '09-21', '09-22', '09-23', '09-24', '09-25', '09-26', '09-27', '09-28',
  '09-29', '09-30', '10-01', '10-02', '10-03', '10-04', '10-05', '10-06', '10-07', '10-08',
].map(date => '2026-' + date);

for (const [date, valid, scheduled = false] of [
  ['2026-02-29', false], ['"2026-02-29"', false],
  ['2026-02-29T00:05:00+14:00', false], ['"2026-02-29T00:05:00+14:00"', false],
  ['2024-02-29', true], ['"2024-02-29T00:05:00+14:00"', true],
  ['2024-02-29T23:30:00-07:00', true],
  ['2026/02/29', false],
  ['2026.2.29', false],
  ['02/29/2026', false],
  ['2026/02/29 03:30:00 +0800', false],
  ['Feb 29, 2026', false],
  ['2024/02/29', true],
  ['2024.2.29', true],
  ['02/29/2024', true],
  ['2024/02/29 03:30:00 +0800', true],
  ['Feb 29, 2024', true],
  ['29 Feb 2026', false], ['29 Feb 2024', true],
  ["'2026-04-31'", false], ['2026-05-01', true],
  ['Thu, 29 Feb 2024', true], ['Sat, 29 Feb 2025', false],
  ['!!timestamp 2026-02-29', false], ['!!timestamp 2024-02-29', true],
  ['2026-10-08', true, true], ["'2026-10-08'", true, true], ['"2026-10-08"', true, true],
  ['2026-10-09', false, true], ['2026-02-29', false, true],
  ['10/08/26', false, true], ['2026-10-08T00:00:00', false, true], ['2026-10-08T00:00:00Z', false, true],
] as [string, boolean, boolean?][]) {
  test(`completed restoration ${scheduled ? 'fixed release' : 'calendar only'} ${valid ? 'keeps' : 'rejects'} original calendar date ${date} with matching hashes`, async () => {
    const { restoreCompletedSnapshotFile } = await import('./restore-completed-ithome-2026');
    const posts = Array.from({ length: 30 }, (_, i) => {
      const day = i + 1;
      const markdown = `---\nday: ${day}\ntitle: Day ${day}\ndraft: false\npublishDate: ${day === 30 ? date : scheduled ? publishedDates[i] : '2024-01-01'}\n---\nBody`;
      return { day, slug: `day-${String(day).padStart(2, '0')}`, markdown, sha256: createHash('sha256').update(markdown).digest('hex') };
    });
    const revision = scheduled ? 'bad9d573e90b068abbd87e63e58969694dee2053' : 'b'.repeat(40);
    const manifest = { ...pin, revision, posts: posts.map(({ day, slug, sha256 }) => ({ day, slug, sha256 })) };
    if (scheduled) posts.reverse();
    const dir = await mkdtemp(path.join(tmpdir(), 'gcake-completed-date-'));
    try {
      const output = path.join(dir, 'snapshot.json');
      await writeFile(output, 'previous-known-snapshot');
      const urls: string[] = [];
      const restore = restoreCompletedSnapshotFile({ output, manifest, fetchText: async url => {
        urls.push(url);
        return JSON.stringify({ ...snapshot, revision, posts });
      } });
      if (valid) {
        await restore;
        const restored = JSON.parse(await readFile(output, 'utf8'));
        assert.deepEqual(restored.posts.map((p: typeof posts[number]) => p.markdown), posts.map(p => p.markdown));
      } else {
        await assert.rejects(restore, /Invalid publication date: day-30/);
        assert.equal(await readFile(output, 'utf8'), 'previous-known-snapshot');
      }
      assert.deepEqual(urls, ['https://gcake119.github.io/gcake-dev/ithome-snapshot.json']);
      assert.deepEqual(await readdir(dir), ['snapshot.json']);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
}
