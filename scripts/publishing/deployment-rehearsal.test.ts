import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import YAML from 'yaml';
test('manual Pages has no queue writer, even when legacy flag is true',async()=>{
 const workflow=YAML.parse(await fs.readFile('.github/workflows/deploy-pages.yml','utf8'));
 assert.equal(workflow.jobs.prepare,undefined);assert.equal(workflow.jobs.confirm,undefined);
 assert.equal(workflow.permissions.contents,'read');assert.equal(workflow.concurrency.group,'pages');
 assert.deepEqual(Object.keys(workflow.on),['workflow_dispatch']);
 for(const name of ['build','deploy']) {
  assert.match(workflow.jobs[name].if,/inputs.mode != 'secret-check'/);
  assert.match(workflow.jobs[name].if,/refs\/heads\/main/);
  assert.doesNotMatch(JSON.stringify(workflow.jobs[name]),/EDITORIAL_GIT_TOKEN|permission-contents.*write|editorial:release|release-orchestrate/);
 }
 assert.match(workflow.jobs.deploy.steps[0].run,/test "\$current" = "\$SOURCE_REVISION"/);
});
test('PR CI validates the candidate without deployment credentials or production writes',async()=>{
 const workflow=YAML.parse(await fs.readFile('.github/workflows/validate-pr.yml','utf8'));
 assert.deepEqual(workflow.on.pull_request.branches,['main']);
 assert.equal(workflow.on.pull_request_target,undefined);
 assert.deepEqual(workflow.permissions,{contents:'read'});
 assert.equal(workflow.env.EDITORIAL_RELEASE_ENABLED,'false');
 assert.equal(workflow.env.HERMES_RSS_NOTIFY_ENABLED,'false');
 assert.deepEqual(Object.keys(workflow.jobs),['validate']);
 assert.equal(workflow.jobs.validate.environment,undefined);
 const checkout=workflow.jobs.validate.steps.find((step:any)=>step.uses?.startsWith('actions/checkout@'));
 assert.equal(checkout.with['persist-credentials'],false);
 assert.equal(checkout.with['fetch-depth'],0,'release validation requires full history');
 const run=workflow.jobs.validate.steps.map((step:any)=>step.run??'').join('\n');
 for(const command of ['pnpm test','pnpm check','pnpm build:all','pnpm release:dry-run','pnpm editorial:rehearse'])assert.ok(run.includes(command));
 assert.doesNotMatch(JSON.stringify(workflow),/secrets\.|deploy-pages@|wrangler|git push|--live/);
});

test('manual Secret acceptance isolates environment credentials and excludes every publication job',async()=>{
 const w=YAML.parse(await fs.readFile('.github/workflows/deploy-pages.yml','utf8'));
 assert.equal(w.on.workflow_dispatch.inputs.mode.default,'deploy');
 assert.deepEqual(w.on.workflow_dispatch.inputs.mode.options,['deploy','republish-blog-domain','secret-check']);
 const pre=w.jobs['secret-check-preflight'], probe=w.jobs['secret-check'];
 assert.ok(pre&&probe,'Independent Secret acceptance jobs required');
 assert.equal(pre.environment,undefined);
 assert.match(pre.if,/workflow_dispatch/);assert.match(pre.if,/inputs.mode == 'secret-check'/);
 assert.match(pre.if,/refs\/heads\/feat\/editorial-release-queue/);
 assert.equal(probe.needs,'secret-check-preflight');assert.equal(probe.environment,'editorial-release');
 assert.deepEqual(probe.permissions,{contents:'read'});
 const auth=probe.steps.find((x:any)=>x.id==='acceptance-app');
 assert.equal(auth.with['permission-contents'],'read');assert.equal(auth.with['skip-token-revoke'],undefined);
 assert.deepEqual(Object.entries(auth.with).filter(([name])=>name.startsWith('permission-')),[['permission-contents','read']]);
 assert.equal(auth.with['private-key'],'${{ secrets.EDITORIAL_APP_PRIVATE_KEY }}');
 assert.equal(auth.with.repositories,'${{ github.event.repository.name }}');
 assert.match(auth.uses,/create-github-app-token@[a-f0-9]{40}$/);
 assert.doesNotMatch(JSON.stringify(probe),/checkout@|pnpm|editorial:release|release-orchestrate|deploy-pages@|wrangler|sendMessage|git push/);
 for(const name of ['build','deploy'])assert.match(w.jobs[name].if,/inputs.mode != 'secret-check'/,name);
});
test('manual blog republication rejects a changed main or a different content source', async () => {
 const workflow = YAML.parse(await fs.readFile('.github/workflows/deploy-pages.yml', 'utf8'));
 const gate = workflow.jobs.deploy.steps[0];
 const main = 'b'.repeat(40);
 const published = workflow.env.BLOG_DEPLOYMENT_SHA;
 const directory = await fs.mkdtemp(join(tmpdir(), 'gcake-blog-deploy-'));
 try {
  await fs.writeFile(join(directory, 'gh'), '#!/bin/sh\nprintf "%s\\n" "$CURRENT_SHA"\n', { mode: 0o700 });
  const run = (overrides: Record<string, string> = {}) => spawnSync('/bin/bash', ['-e', '-c', gate.run], {
   env: {
    PATH: directory + ':' + process.env.PATH,
    REPOSITORY: 'gcake119/gcake-dev',
    MODE: 'republish-blog-domain',
    GITHUB_SHA: main,
    CURRENT_SHA: main,
    BLOG_DEPLOYMENT_SHA: published,
    SOURCE_REVISION: published,
    ...overrides,
   },
  }).status;
  assert.equal(run(), 0);
  assert.notEqual(run({ CURRENT_SHA: 'c'.repeat(40) }), 0);
  assert.notEqual(run({ SOURCE_REVISION: main }), 0);
  assert.equal(run({ MODE: 'deploy', SOURCE_REVISION: main }), 0);
  assert.notEqual(run({ MODE: 'deploy' }), 0);
 } finally {
  await fs.rm(directory, { recursive: true, force: true });
 }
});
test('Secret acceptance preflight rejects SHA drift and enabled gates before Secret access',async()=>{
 const w=YAML.parse(await fs.readFile('.github/workflows/deploy-pages.yml','utf8'));
 const step=w.jobs['secret-check-preflight']?.steps[0];assert.ok(step,'Pre-secret gate required');
 const sha='a'.repeat(40);
 const run=(override:Record<string,string>)=>spawnSync('/bin/bash',['-e','-c',step.run],{encoding:'utf8',env:{PATH:process.env.PATH,EXPECTED_SHA:sha,ACTUAL_SHA:sha,QUEUE_ENABLED:'false',CMS_ENABLED:'false',...override}});
 assert.equal(run({}).status,0);
 for(const config of [{EXPECTED_SHA:'bad'},{ACTUAL_SHA:'b'.repeat(40)},{QUEUE_ENABLED:'true'},{CMS_ENABLED:'true'}] as Record<string,string>[])assert.notEqual(run(config).status,0);
});

test('Secret identity acceptance accepts installation schema and rejects scope drift without printing token',async()=>{
 const w=YAML.parse(await fs.readFile('.github/workflows/deploy-pages.yml','utf8'));
 const step=w.jobs['secret-check'].steps.at(-1);
 const dir=await fs.mkdtemp(join(tmpdir(),'gcake-secret-shell-'));
 try {
  const fixture=dir+'/fixture.json';
  await fs.writeFile(dir+'/gh', '#!/bin/sh\n[ "$1" = api ] && [ "$2" = --hostname ] && [ "$3" = github.com ] || exit 2\ncase "$4" in\n/installation/repositories) cat "$FIXTURE";;\n/repos/gcake119/gcake-dev/contents/package.json) [ "$FAIL_CONTENTS" != 1 ] || exit 1; printf "{\\"type\\":\\"file\\",\\"path\\":\\"package.json\\"}";;\n*) exit 2;;\nesac\n',{mode:0o700});
  const run=async(repo:any,env:Record<string,string>={})=>{
   await fs.writeFile(fixture,JSON.stringify({total_count:1,repositories:[repo]}));
   return spawnSync('/bin/bash',['-e','-c',step.run],{encoding:'utf8',env:{PATH:dir+':'+process.env.PATH,RUNNER_TEMP:dir,FIXTURE:fixture,APP_SLUG:'gcake-editorial-release',INSTALLATION:'170331414',GH_TOKEN:'synthetic-never-print',...env}});
  };
  const repo={full_name:'gcake119/gcake-dev',permissions:{pull:true,push:false,admin:false,maintain:false}};
  assert.equal((await run(repo)).status,0);
  // Installation repository responses legitimately omit user permission booleans.
  assert.equal((await run({full_name:'gcake119/gcake-dev'})).status,0);
  assert.equal((await run({...repo,permissions:{contents:'read',metadata:'read'}})).status,0);
  assert.notEqual((await run({...repo,permissions:{contents:'write',metadata:'read'}})).status,0);
  for(const [value,env] of [[{...repo,full_name:'other/repo'},{}],[{...repo,permissions:{pull:true,push:true}},{}],[repo,{APP_SLUG:'other-app'}],[repo,{INSTALLATION:'1'}]] as [any,Record<string,string>][]) {
   const result=await run(value,env); assert.notEqual(result.status,0);assert.doesNotMatch(result.stdout+result.stderr,/synthetic-never-print/);
  }
  assert.notEqual((await run(repo,{FAIL_CONTENTS:'1'})).status,0,'Content read failure must stop acceptance');
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('D1 delivery rejects a stale Pages artifact after a concurrent CMS edit without writer credentials',async()=>{
 const w=YAML.parse(await fs.readFile('.github/workflows/editorial-release.yml','utf8'));
 const step=w.jobs.deploy.steps.find((s:any)=>s.name==='Reject stale D1 publication artifact');
 assert.ok(step,'D1 deployment requires current-main comparison');
 assert.equal(step.env.SOURCE_REVISION,'${{ needs.release.outputs.release_sha }}');
 assert.equal(w.jobs.deploy.permissions.contents,'read');
 assert.doesNotMatch(JSON.stringify(w.jobs.deploy),/PRIVATE_KEY|AUTOMATION_SECRET|permission-contents.*write/);
 const dir=await fs.mkdtemp(join(tmpdir(),'gcake-d1-deploy-'));
 try {
  await fs.writeFile(dir+'/gh','#!/bin/sh\nprintf "%s\\n" "$CURRENT_SHA"\n',{mode:0o700});
  const run=(current:string)=>spawnSync('/bin/bash',['-e','-c',step.run],{encoding:'utf8',env:{PATH:dir+':'+process.env.PATH,REPOSITORY:'gcake119/gcake-dev',SOURCE_REVISION:'a'.repeat(40),CURRENT_SHA:current}});
  assert.equal(run('a'.repeat(40)).status,0);
  assert.notEqual(run('b'.repeat(40)).status,0);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

// Execute the checked-in run scripts with local command fixtures. This proves Bash
// exit propagation; action execution and GitHub status reporting remain remote evidence.
test('PR run scripts stop on shared, dry-run or rehearsal failure without provider access', async () => {
 const workflow=YAML.parse(await fs.readFile('.github/workflows/validate-pr.yml','utf8'));
 const job=workflow.jobs.validate;
 assert.equal(job.if,undefined,'every change type requires the complete union');
 assert.equal(job['continue-on-error'],undefined);
 assert.equal(workflow.on.pull_request.paths,undefined);
 assert.equal(workflow.on.pull_request['paths-ignore'],undefined);
 const steps=job.steps.filter((step:any)=>step.run);
 for(const step of steps) {
  if(step.id==='ci_source_admission') {
   assert.equal(step.if,undefined);
   assert.equal(step.shell,'bash --noprofile --norc -e -o pipefail {0}');
  } else {
   assert.equal(step.if,"${{ steps.ci_source_admission.outcome == 'success' }}",'trusted checks may only depend on source admission');
   assert.equal(step.shell,undefined,'use runner default Bash fail-fast semantics');
  }
  assert.equal(step['continue-on-error'],undefined);
 }
 const commands=['install --frozen-lockfile','exec playwright install --with-deps chrome',
  'test','check','build:all','release:dry-run','editorial:rehearse'];
 const dir=await fs.mkdtemp(join(tmpdir(),'gcake-pr-shell-'));
 try {
  await fs.mkdir(join(dir,'scripts','ci'),{recursive:true});
  await fs.copyFile('scripts/ci/prepare-validation.sh',join(dir,'scripts','ci','prepare-validation.sh'));
  await fs.symlink('/bin/bash',join(dir,'bash'));
  const githubEnv=join(dir,'github-env');await fs.writeFile(githubEnv,'');
  await fs.writeFile(join(dir,'pnpm'),`#!/bin/bash
[[ "$EDITORIAL_RELEASE_ENABLED" == false && "$HERMES_RSS_NOTIFY_ENABLED" == false ]] || exit 92
printf '%s\\n' "$*" >> "$TRACE"
[[ "$*" != "$FAIL_COMMAND" ]] || exit 73
`,{mode:0o700});
  // The Linux namespace preparation is acknowledged locally, never run via sudo.
  await fs.writeFile(join(dir,'sudo'),`#!/bin/bash
[[ "$*" == 'install -d -m 1777 /private/tmp' ]] || exit 93
`,{mode:0o700});
  const script=steps.map((step:any)=>step.run).join('\n');
  for(const failure of ['',...commands]) {
   const trace=join(dir,'trace');await fs.writeFile(trace,'');
   const result=spawnSync('/bin/bash',['--noprofile','--norc','-e','-o','pipefail','-c',script],{
    cwd:dir,encoding:'utf8',env:{PATH:dir,TRACE:trace,FAIL_COMMAND:failure,CI_SOURCE_TRUSTED:'true',RUNNER_ENVIRONMENT:'github-hosted',GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',GITHUB_JOB:'validate',GITHUB_ENV:githubEnv,RUNNER_TEMP:dir,...workflow.env},
   });
   assert.equal(result.error,undefined);
   assert.equal(result.status,failure?73:0,`${failure || 'success'}: ${result.stderr}`);
   const observed=(await fs.readFile(trace,'utf8')).trim().split('\n');
   assert.deepEqual(observed,failure?commands.slice(0,commands.indexOf(failure)+1):commands);
  }
 } finally {await fs.rm(dir,{recursive:true,force:true});}
});

test('Mint validation fixes the dedicated runner and rejects untrusted source before checkout',async()=>{
 for(const name of ['validate-pr','validate-editorial']) {
  const w=YAML.parse(await fs.readFile(`.github/workflows/${name}.yml`,'utf8'));
  assert.deepEqual(w.jobs.validate['runs-on'],['self-hosted','Linux','X64','repo-gcake-dev']);
  const gate=w.jobs.validate.steps[0];
  assert.equal(gate.id,'ci_source_admission');
  assert.match(gate.env.CI_SOURCE_TRUSTED,/head\.repo\.full_name == github\.repository/);
  assert.match(gate.run,/CI_SOURCE_REQUIRES_ISOLATED_SELF_HOSTED_RUNNER/);
  assert.deepEqual(w.permissions,{contents:'read'});
  assert.equal(w.jobs.validate.environment,undefined);
  assert.equal(w.env.EDITORIAL_RELEASE_ENABLED,'false');assert.equal(w.env.HERMES_RSS_NOTIFY_ENABLED,'false');
 }
});

test('Mint preparation rejects wrong account and socket before environment publication',async()=>{
 const helper=join(process.cwd(),'scripts/ci/prepare-validation.sh');
 const root=await fs.mkdtemp(join(tmpdir(),'gcake-mint-prepare-'));
 try {
  const bin=join(root,'bin');await fs.mkdir(bin);
  const out=join(root,'env');await fs.writeFile(out,'');
  await fs.writeFile(join(bin,'id'),'#!/bin/sh\ncase "$1" in -un) echo "${TEST_USER:-other}";; -u) echo 995;; esac\n',{mode:0o700});
  const run=(extra:Record<string,string>={})=>spawnSync('/bin/bash',[helper],{encoding:'utf8',env:{PATH:bin+':/usr/bin:/bin',RUNNER_ENVIRONMENT:'self-hosted',GITHUB_REPOSITORY:'gcake119/gcake-dev',RUNNER_NAME:'mint-gcake-dev',GITHUB_ENV:out,RUNNER_TEMP:root,DOCKER_HOST:'unix:///wrong.sock',...extra}});
  const other=run();assert.notEqual(other.status,0);assert.match(other.stderr,/MINT_CI_ACCOUNT/);
  const wrong=run({TEST_USER:'ci-runner'});assert.notEqual(wrong.status,0);assert.match(wrong.stderr,/MINT_CI_DOCKER_SOCKET/);
  assert.equal(await fs.readFile(out,'utf8'),'');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});


test('manual Admin Worker uses isolated Mint tools without weakening production gates', async () => {
 const workflow=YAML.parse(await fs.readFile('.github/workflows/deploy-admin-worker.yml','utf8'));
 assert.deepEqual(Object.keys(workflow.on),['workflow_dispatch']);
 assert.deepEqual(workflow.permissions,{contents:'read'});
 assert.deepEqual(workflow.concurrency,{group:'admin-worker-production','cancel-in-progress':false});
 const job=workflow.jobs.deploy;
 assert.equal(job.if,"github.ref == 'refs/heads/main'");
 assert.equal(job.environment,'production');
 assert.deepEqual(job['runs-on'],['self-hosted','Linux','X64','repo-gcake-dev']);
 const steps=job.steps;
 const checkout=steps.findIndex((s:any)=>s.uses?.startsWith('actions/checkout@'));
 const prepare=steps.findIndex((s:any)=>s.run==='bash scripts/ci/prepare-validation.sh prepare');
 const pnpm=steps.findIndex((s:any)=>s.uses?.startsWith('pnpm/action-setup@'));
 assert.equal(steps[checkout].with['persist-credentials'],false);
 assert.ok(checkout<prepare && prepare<pnpm);
 assert.equal(steps[pnpm].with.dest,'${{ runner.temp }}/gcake-pnpm-${{ github.run_id }}-${{ github.run_attempt }}-${{ github.job }}');
 const gates=steps.findIndex((s:any)=>s.name==='Test and build affected workspaces');
 assert.equal(steps[gates].run.trim(),'pnpm --filter @gcake/admin test\npnpm --filter @gcake/admin-worker test\npnpm build:admin\npnpm build:worker');
 const remote=steps.map((s:any,i:number)=>({s,i})).filter(({s}:any)=>s.uses?.startsWith('cloudflare/wrangler-action@'));
 assert.deepEqual(remote.map(({s}:any)=>s.with.command),['d1 migrations apply CMS_DB --env production --remote','deploy --env production']);
 assert.ok(remote.every(({s,i}:any)=>i>gates && !s['continue-on-error']));
 assert.equal(job['continue-on-error'],undefined);
});
