import assert from 'node:assert/strict';
import test from 'node:test';
import { registerAdminAgent, type BrowserTool } from './admin-agent';

test('site tools scope reads and deny undeclared actions and inactive access', async () => {
  const tools = new Map<string, BrowserTool>();
  let active = false;
  const calls: string[] = [];
  const cleanup = registerAdminAgent({
    registerTool(tool, { signal }) {
      tools.set(tool.name, tool);
      signal.addEventListener('abort', () => tools.delete(tool.name));
    },
  }, {
    available: () => active,
    snapshot: () => ({ workspace: 'articles' }),
    records: () => [{ id: 'article', title: '介面驗收', status: '草稿' }],
    act: async (action, value) => { calls.push(action + ':' + value); return { ok: true }; },
  });

  const execute = (tool: string, input: unknown) => tools.get('admin_' + tool)!.execute(input);
  assert.deepEqual(await execute('snapshot', {}), { error: '後台目前無法提供資料。' });
  active = true;
  assert.deepEqual(await execute('query', { area: 'articles', text: '驗收' }), {
    items: [{ id: 'article', title: '介面驗收', status: '草稿' }], total: 1,
  });
  for (const action of ['publish', 'retry', 'unlock', 'delete', 'upload', 'press']) {
    assert.ok('error' in await execute('act', { action, value: 'article' }));
  }
  assert.ok('error' in await execute('query', { area: 'media' }));
  assert.deepEqual(calls, []);
  assert.deepEqual(await execute('act', { action: 'workspace', value: 'publishing' }), { ok: true });
  assert.deepEqual(calls, ['workspace:publishing']);
  cleanup();
  assert.equal(tools.size, 0);
});
