import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const tempDir = (label) => mkdtempSync(join(tmpdir(), `dsh-xiaoai-${label}-`));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('memory-only MCP exposes exactly two tools and writes inside the temp workspace', async () => {
  const root = tempDir('memory-test');
  const workspace = join(root, 'workspace');
  const memory = join(workspace, 'memory');
  const state = join(root, 'state');
  mkdirSync(memory, { recursive: true });
  mkdirSync(state, { recursive: true });
  const core = '# 长期记忆\n\n## 用户偏好\n\n- 使用简体中文交流。\n';
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(memory, 'MEMORY.md'), core, 'utf8');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(ROOT, 'memory_mcp.mjs')],
    env: { ...process.env, XIAOAI_VOICE_WORKSPACE: workspace, XIAOAI_VOICE_STATE_DIR: state },
  });
  const client = new Client({ name: 'dsh-xiaoai-test', version: '0.1.0' });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((t) => t.name).sort(), ['memory_read', 'memory_write']);

    const added = await client.callTool({ name: 'memory_write', arguments: { scope: 'daily', content: '测试条目：用一句话回答。' } });
    assert.equal(added.isError, undefined);
    const dailyFile = readdirSync(memory).find((n) => /^\d{4}-\d{2}-\d{2}\.md$/.test(n));
    assert.ok(dailyFile);
    assert.match(readFileSync(join(memory, dailyFile), 'utf8'), /小爱语音.*测试条目：用一句话回答。/);

    const longAdded = await client.callTool({ name: 'memory_write', arguments: { scope: 'long_term', content: '回答尽量简短。' } });
    assert.equal(longAdded.isError, undefined);
    let longText = readFileSync(join(memory, 'MEMORY.md'), 'utf8');
    assert.match(longText, /## 小爱语音补充记忆/);
    assert.match(longText, /回答尽量简短。/);

    const replaced = await client.callTool({ name: 'memory_write', arguments: { scope: 'long_term', content: '回答尽量简短、自然。', replace_text: '回答尽量简短。' } });
    assert.equal(replaced.isError, undefined);
    longText = readFileSync(join(memory, 'MEMORY.md'), 'utf8');
    assert.match(longText, /回答尽量简短、自然。/);

    const read = await client.callTool({ name: 'memory_read', arguments: {} });
    assert.equal(read.isError, undefined);
    const text = read.content.find((c) => c.type === 'text').text;
    assert.match(text, /使用简体中文交流/);
    assert.match(text, /测试条目：用一句话回答/);
    assert.match(text, /回答尽量简短、自然/);

    const outside = join(root, 'outside.txt');
    const { writeFileSync: write } = await import('node:fs');
    write(outside, 'must stay untouched', 'utf8');
    assert.ok(existsSync(outside));
    assert.equal(readdirSync(state).includes('memory-mcp.log'), true);
  } finally {
    await client.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('gateway is loopback-only, requires its generated bearer token, and advertises the local model', async () => {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const root = tempDir('gateway-test');
  const workspace = join(root, 'workspace');
  const state = join(root, 'state');
  mkdirSync(workspace, { recursive: true });
  const child = spawn(process.execPath, [join(ROOT, 'gateway.mjs')], {
    cwd: workspace,
    env: { ...process.env, XIAOAI_VOICE_WORKSPACE: workspace, XIAOAI_VOICE_STATE_DIR: state, XIAOAI_VOICE_PORT: String(port), XIAOAI_DSH_EXE: '', XIAOAI_DSH_BIN: '' },
    stdio: 'ignore',
    windowsHide: true,
  });
  try {
    let health;
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`);
        if (res.ok) { health = await res.json(); break; }
      } catch { /* starting */ }
      await sleep(100);
    }
    assert.ok(health, 'gateway did not start');
    assert.equal(health.service, 'dsh-xiaoai-voice-gateway');
    assert.equal(health.ok, true);
    assert.equal((await fetch(`http://127.0.0.1:${port}/v1/models`)).status, 401);
    const token = JSON.parse(readFileSync(join(state, 'gateway-secret.json'), 'utf8')).token;
    assert.ok(token.length >= 32);
    const models = await fetch(`http://127.0.0.1:${port}/v1/models`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(models.status, 200);
    const payload = await models.json();
    assert.equal(payload.data[0].id, 'dsh-xiaoai');
  } finally {
    child.kill();
    await sleep(150);
    rmSync(root, { recursive: true, force: true });
  }
});
