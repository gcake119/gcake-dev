const areas = ['articles', 'series', 'queue', 'releases', 'timeline', 'substack', 'website'] as const;
const actions = ['workspace', 'series-filter', 'release-view', 'timeline'] as const;
export type AgentArea = typeof areas[number];
export type AgentAction = typeof actions[number];
export type AgentRecord = { id: string; title: string; status?: string; time?: string };

export interface BrowserTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
  execute: (input: unknown) => Promise<Record<string, unknown>>;
}

export interface AdminToolContext {
  registerTool(tool: BrowserTool, options: { signal: AbortSignal }): void;
  unregisterTool?(name: string): void;
}

interface AdminAgent {
  available(): boolean;
  snapshot(): Record<string, unknown>;
  records(area: AgentArea): readonly AgentRecord[];
  act(action: AgentAction, value: string): Promise<Record<string, unknown>>;
}

const schema = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: 'object', properties, required, additionalProperties: false });

export function registerAdminAgent(context: AdminToolContext, admin: AdminAgent): () => void {
  const lifetime = new AbortController();
  const names: string[] = [];
  const register = (
    name: string, description: string, inputSchema: Record<string, unknown>,
    readOnlyHint: boolean, run: (input: Record<string, unknown>) => Record<string, unknown> | Promise<Record<string, unknown>>,
  ) => {
    const toolName = 'admin_' + name;
    context.registerTool({
      name: toolName, description, inputSchema, annotations: { readOnlyHint, untrustedContentHint: true },
      async execute(input) {
        if (lifetime.signal.aborted || !admin.available()) return { error: '後台目前無法提供資料。' };
        if (input != null && (typeof input !== 'object' || Array.isArray(input))) return { error: '參數格式錯誤。' };
        return run((input ?? {}) as Record<string, unknown>);
      },
    }, { signal: lifetime.signal });
    names.push(toolName);
  };

  const cleanup = () => {
    if (lifetime.signal.aborted) return;
    if (context.unregisterTool) for (const name of names) context.unregisterTool(name);
    lifetime.abort();
  };

  try {
    register('snapshot', '讀取目前的後台工作區與可查詢的範圍。', schema({}), true,
      () => ({ ...admin.snapshot(), areas, actions }));
    register('query', '查找後台的文章標題、系列、發布、Substack 或網站更新狀態。', schema({
      area: { type: 'string', enum: areas }, text: { type: 'string', maxLength: 150 },
      offset: { type: 'integer', minimum: 0 },
    }, ['area']), true, ({ area, text = '', offset = 0 }) => {
      if (!areas.includes(area as AgentArea) || typeof text !== 'string' || text.length > 150 ||
        typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) return { error: '查詢參數無效。' };
      const term = text.trim().toLocaleLowerCase('zh-TW');
      const records = admin.records(area as AgentArea).filter(record =>
        [record.id, record.title, record.status].some(field => field?.toLocaleLowerCase('zh-TW').includes(term)));
      return {
        items: records.slice(offset, offset + 50).map(({ id, title, status, time }) => ({
          id, title, ...(status === undefined ? {} : { status }), ...(time === undefined ? {} : { time }),
        })),
        total: records.length,
      };
    });
    register('act', '切換後台工作區、文章系列篩選、發布視圖或開啟指定時間線。', schema({
      action: { type: 'string', enum: actions }, value: { type: 'string', maxLength: 200 },
    }, ['action', 'value']), false, ({ action, value }) => {
      if (!actions.includes(action as AgentAction) || typeof value !== 'string' || !value || value.length > 200)
        return { error: '此操作不在後台唯讀工具範圍內。' };
      return admin.act(action as AgentAction, value);
    });
  } catch (error) {
    cleanup();
    throw error;
  }
  return cleanup;
}
