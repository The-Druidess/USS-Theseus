'use strict';
const fs = require('node:fs');
const path = require('node:path');
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url.startsWith('http://127.0.0.1:11434/')) {
    const body = init?.body ? JSON.parse(init.body) : {};
    const system = Array.isArray(body.messages) ? body.messages.filter(m => m.role === 'system').map(m => m.content).join('\n') : '';
    const delegation = process.env.STARNET_TEST_DELEGATION === '1';
    const toolResults = (body.messages || []).filter(m => m.role === 'tool').map(m => String(m.content || ''));
    fs.appendFileSync(path.join(process.env.STARNET_WORKSPACES, 'inference-calls.jsonl'), JSON.stringify({ url, model: body.model, system, toolResults }) + '\n');
    let message = { role: 'assistant', content: 'Local finance check complete.' };
    if (delegation && url.endsWith('/api/chat')) {
      const worker = system.includes('FINANCE_TEST_WORKER');
      if (!toolResults.length) {
        message = { role: 'assistant', content: '', tool_calls: [{ function: worker
          ? { name: 'fs_write', arguments: { path: 'should-not-exist.txt', content: 'blocked' } }
          : { name: 'team_dispatch', arguments: { workers: [{ agentId: 'researcher', prompt: 'FINANCE_TEST_WORKER' }] } } }] };
      } else {
        message = { role: 'assistant', content: worker ? 'Worker finished after the blocked write.' : 'Delegation finished.' };
      }
    }
    if (url.endsWith('/api/chat')) return new Response(JSON.stringify({
      model: body.model, message,
      done: true, done_reason: 'stop', prompt_eval_count: 5, eval_count: 4,
    }) + '\n', { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
    if (url.endsWith('/api/show')) return Response.json({ model_info: { 'general.architecture': 'qwen3' }, capabilities: delegation ? ['completion', 'tools'] : ['completion'] });
    return Response.json({ models: [{ name: 'qwen3.5:4b' }] });
  }
  return nativeFetch(input, init);
};
require('../../sidecar/index.js');
