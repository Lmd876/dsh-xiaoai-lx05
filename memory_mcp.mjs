#!/usr/bin/env node
/**
 * Memory-only MCP server for the XiaoAi voice session.
 * The voice agent gets no shell, web, subagent, or generic filesystem tools;
 * it can only read the curated shared memory and append/replace memory entries
 * below this workspace's memory/ directory.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = resolve(process.env.XIAOAI_VOICE_WORKSPACE || process.cwd());
const MEMORY_DIR = resolve(process.env.XIAOAI_MEMORY_DIR || join(WORKSPACE, 'memory'));
const TIME_ZONE = process.env.XIAOAI_MEMORY_TIME_ZONE || 'Asia/Shanghai';
const STATE_DIR = resolve(process.env.XIAOAI_VOICE_STATE_DIR || join(HERE, 'state'));
const LOG = join(STATE_DIR, 'memory-mcp.log');
const MAX_READ_CHARS = 14000;
const MAX_LONG_TERM_CHARS = 24000;

if (!MEMORY_DIR.toLowerCase().startsWith(WORKSPACE.toLowerCase() + '\\') && MEMORY_DIR.toLowerCase() !== WORKSPACE.toLowerCase()) {
  throw new Error('XIAOAI_MEMORY_DIR must be inside the shared workspace');
}
mkdirSync(MEMORY_DIR, { recursive: true });
mkdirSync(STATE_DIR, { recursive: true });

function log(event, fields = {}) {
  try { appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), event, ...fields })}\n`, 'utf8'); } catch { /* ignore */ }
}
function dateKey(offsetDays = 0) {
  const ms = Date.now() + offsetDays * 86400000;
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}
function timeHM() {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}
function readLimited(path, max = MAX_READ_CHARS) {
  if (!existsSync(path)) return '';
  let text = readFileSync(path, 'utf8');
  if (text.length > max) text = `${text.slice(0, max)}\n…（内容较长，后面的部分已省略）`;
  return text.trim();
}
function cleanContent(input) {
  const normalized = String(input ?? '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim();
  if (!normalized) throw new Error('记忆内容不能为空。');
  if (normalized.length > 1500) throw new Error('单条记忆不能超过 1500 个字符。');
  if (/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) throw new Error('记忆内容包含不支持的控制字符。');
  return normalized;
}
function writeAtomic(path, text) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, path);
}

const server = new McpServer({ name: 'xiaoai-shared-memory', version: '0.1.0' }, { instructions: '读取或写入用户工作区中的共享长期记忆。只记录用户明确要求记住、且长期有用的简短事实、偏好或决定。绝不存储密码、验证码、API Key、银行卡等秘密。' });

server.registerTool('memory_read', {
  title: '读取共享记忆',
  description: '读取用户的长期共享记忆 memory/MEMORY.md，以及今天和昨天的小爱语音记忆日志。用户问到个人偏好、此前约定、历史或要求你记住/回忆时先调用。不要读取其他文件。',
  inputSchema: {},
}, async () => {
  const today = dateKey();
  const yesterday = dateKey(-1);
  const parts = ['【长期共享记忆 memory/MEMORY.md】', readLimited(join(MEMORY_DIR, 'MEMORY.md')) || '（尚无）'];
  for (const [label, day] of [['今天', today], ['昨天', yesterday]]) {
    const text = readLimited(join(MEMORY_DIR, `${day}.md`));
    parts.push(`\n【${label} ${day} 的记忆日志】`, text || '（尚无）');
  }
  log('memory_read', { today, yesterday, chars: parts.join('\n').length });
  return { content: [{ type: 'text', text: parts.join('\n') }] };
});

server.registerTool('memory_write', {
  title: '写入共享记忆',
  description: '把用户明确要求记住的长期有用信息写入共享记忆。scope=daily 追加到今天的 memory/YYYY-MM-DD.md；scope=long_term 写入 memory/MEMORY.md（可选 replace_text 必须与已有文字唯一匹配并替换它；否则追加为新的长期条目）。只保存简短事实/偏好/决定/待办，绝不保存密码、验证码、API Key 等秘密；写入后如实告诉用户已保存。',
  inputSchema: {
    scope: z.enum(['daily', 'long_term']).describe('daily 用于当天记录；long_term 用于稳定偏好、长期事实或重要决定。'),
    content: z.string().describe('要记住的简洁内容，不要包含密码、验证码、API Key 等秘密。'),
    replace_text: z.string().optional().describe('仅 long_term：如果已有条目需要更新，填原条目中唯一的一段文字，将用 content 替换它。'),
  },
}, async ({ scope, content, replace_text }) => {
  const clean = cleanContent(content);
  const nowDate = dateKey();
  const nowTime = timeHM();
  if (scope === 'daily') {
    if (replace_text) return { isError: true, content: [{ type: 'text', text: 'scope=daily 不支持 replace_text；当天日志只能追加。' }] };
    const path = join(MEMORY_DIR, `${nowDate}.md`);
    let current = existsSync(path) ? readFileSync(path, 'utf8') : `# ${nowDate}\n\n`;
    if (!current.endsWith('\n')) current += '\n';
    const lines = clean.split('\n').map((line, index) => index === 0 ? `- ${nowTime}（小爱语音）：${line}` : `  ${line}`).join('\n');
    if (current.includes(lines)) return { content: [{ type: 'text', text: '这条内容已经在今天的共享记忆里了，没有重复写入。' }] };
    current += `${lines}\n`;
    writeAtomic(path, current);
    log('memory_write_daily', { date: nowDate, chars: clean.length });
    return { content: [{ type: 'text', text: `已写入今天的共享记忆日志 memory/${nowDate}.md。` }] };
  }
  // long-term memory
  const path = join(MEMORY_DIR, 'MEMORY.md');
  let current = existsSync(path) ? readFileSync(path, 'utf8') : '# 长期记忆\n';
  if (replace_text) {
    const needle = String(replace_text);
    if (!needle.trim()) return { isError: true, content: [{ type: 'text', text: 'replace_text 不能为空。' }] };
    const first = current.indexOf(needle);
    if (first < 0) return { isError: true, content: [{ type: 'text', text: '没有在 MEMORY.md 找到要替换的原文字；请先调用 memory_read 核对，或改用追加方式。' }] };
    if (current.indexOf(needle, first + needle.length) >= 0) return { isError: true, content: [{ type: 'text', text: 'replace_text 匹配到不止一处；请提供更长的唯一原文。' }] };
    const next = current.slice(0, first) + clean + current.slice(first + needle.length);
    if (next.length > MAX_LONG_TERM_CHARS) return { isError: true, content: [{ type: 'text', text: '长期记忆文件将变得过长，请先精简已有内容。' }] };
    writeAtomic(path, next);
    log('memory_write_long_replace', { chars: clean.length });
    return { content: [{ type: 'text', text: '已更新共享长期记忆 MEMORY.md 中的对应条目。' }] };
  }
  const entry = `- ${nowDate}：${clean.replace(/\n/g, ' ')}`;
  if (current.includes(entry)) return { content: [{ type: 'text', text: '这条长期记忆已经存在，没有重复写入。' }] };
  if (!/\n## 小爱语音补充记忆\s*\n/.test(current)) {
    if (!current.endsWith('\n')) current += '\n';
    current += '\n## 小爱语音补充记忆\n\n';
  }
  const next = `${current}${entry}\n`;
  if (next.length > MAX_LONG_TERM_CHARS) return { isError: true, content: [{ type: 'text', text: '长期记忆文件将变得过长，请先精简已有内容。' }] };
  writeAtomic(path, next);
  log('memory_write_long_append', { chars: clean.length });
  return { content: [{ type: 'text', text: '已追加到共享长期记忆 MEMORY.md。' }] };
});

const transport = new StdioServerTransport();
await server.connect(transport);
log('started', { workspace: WORKSPACE, memoryDir: MEMORY_DIR });
