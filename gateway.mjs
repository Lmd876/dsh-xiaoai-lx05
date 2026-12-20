#!/usr/bin/env node
/**
 * dsh-xiaoai-voice-gateway
 *
 * A localhost-only OpenAI-compatible HTTP endpoint used by xiaogpt.
 * It forwards the latest user utterance to one persistent DSH ACP session in
 * the shared default-workspace. DSH stays the sole brain and owns memory.
 */
import http from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { ClientSideConnection, PROTOCOL_VERSION, ndJsonStream } from '@agentclientprotocol/sdk';

const ROOT = dirname(fileURLToPath(import.meta.url));
// The shared DSH workspace. Defaults to the directory from which the gateway is launched.
const WORKSPACE = resolve(process.env.XIAOAI_VOICE_WORKSPACE || process.cwd());
const MEMORY_DIR = join(WORKSPACE, 'memory');
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');
// Set these two paths for your own DSH installation (see README / docs/DEPLOYMENT.md).
// On Windows Desktop, XIAOAI_DSH_EXE is usually the DeepSeek Harness executable;
// XIAOAI_DSH_BIN is .../app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js.
const DSH_EXE = process.env.XIAOAI_DSH_EXE || process.env.DSH_NODE_EXECUTABLE || '';
const DSH_BIN = process.env.XIAOAI_DSH_BIN || '';
const PATCH = join(ROOT, 'xiaoai.patch.yml');
const STATE_DIR = resolve(process.env.XIAOAI_VOICE_STATE_DIR || join(ROOT, 'state'));
const SESSION_FILE = join(STATE_DIR, 'dsh-session.json');
const SECRET_FILE = join(STATE_DIR, 'gateway-secret.json');
const LOG_FILE = join(STATE_DIR, 'gateway.log');
const HOST = '127.0.0.1';
const PORT = Number(process.env.XIAOAI_VOICE_PORT || 18765);
const MODEL_ID = 'dsh-xiaoai';
const MEMORY_TIME_ZONE = process.env.XIAOAI_MEMORY_TIME_ZONE || 'Asia/Shanghai';
const REQUEST_TIMEOUT_MS = Math.max(10_000, Number(process.env.XIAOAI_VOICE_TIMEOUT_MS || 180_000));
const MAX_BODY = 256 * 1024;
const ALLOW_MEMORY_TOOLS = process.env.XIAOAI_VOICE_ALLOW_MEMORY !== '0';
const MEMORY_MCP = {
  name: 'xiaoai-shared-memory',
  command: process.execPath,
  args: [join(ROOT, 'memory_mcp.mjs')],
  env: [
    { name: 'XIAOAI_VOICE_WORKSPACE', value: WORKSPACE },
    { name: 'XIAOAI_MEMORY_DIR', value: MEMORY_DIR },
    { name: 'XIAOAI_VOICE_STATE_DIR', value: STATE_DIR },
    { name: 'XIAOAI_MEMORY_TIME_ZONE', value: MEMORY_TIME_ZONE },
  ],
};

mkdirSync(STATE_DIR, { recursive: true });

function rotateIfNeeded(file, maxBytes = 5 * 1024 * 1024) {
  try {
    if (existsSync(file) && readFileSync(file).length > maxBytes) renameSync(file, `${file}.1`);
  } catch { /* logging must never crash the bridge */ }
}
function writeJsonAtomic(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, file);
}
function log(level, event, fields = {}) {
  const line = JSON.stringify({ at: new Date().toISOString(), level, event, ...fields });
  try {
    rotateIfNeeded(LOG_FILE);
    appendFileSync(LOG_FILE, `${line}\n`, 'utf8');
  } catch { /* ignore log write failures */ }
  if (level === 'error' || event === 'ready' || event === 'session' || event === 'permission') {
    console.error(line);
  }
}

function loadOrCreateSecret() {
  try {
    const saved = JSON.parse(readFileSync(SECRET_FILE, 'utf8'));
    if (typeof saved.token === 'string' && saved.token.length >= 32) return saved.token;
  } catch { /* first run */ }
  const token = randomBytes(32).toString('hex');
  writeJsonAtomic(SECRET_FILE, { token, createdAt: new Date().toISOString() });
  return token;
}
const API_TOKEN = loadOrCreateSecret();

function loadSavedSession() {
  try {
    const saved = JSON.parse(readFileSync(SESSION_FILE, 'utf8'));
    return typeof saved.sessionId === 'string' && saved.sessionId ? saved : null;
  } catch { return null; }
}

function isInside(parent, candidate) {
  const relative = resolve(parent).toLowerCase() === resolve(candidate).toLowerCase()
    ? '' : resolve(candidate).slice(resolve(parent).length);
  return resolve(candidate).toLowerCase().startsWith(resolve(parent).toLowerCase() + sep.toLowerCase());
}
function preview(value, max = 600) {
  try {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    return text && text.length > max ? `${text.slice(0, max)}…` : text;
  } catch { return undefined; }
}

class AcpBridge {
  constructor() {
    this.process = null;
    this.connection = null;
    this.creating = null;
    this.connected = false;
    this.activeSessionId = null;
    this.collector = null;
    this.hadError = false;
    this.pendingTools = new Map();
  }

  async ensureConnection() {
    if (this.connection && this.connected) return this.connection;
    if (this.creating) return this.creating;
    this.creating = this.startConnection();
    try { return await this.creating; }
    finally { this.creating = null; }
  }

  async startConnection() {
    if (!DSH_EXE || !DSH_BIN) {
      throw new Error('Set XIAOAI_DSH_EXE and XIAOAI_DSH_BIN to your DeepSeek Harness executable and CLI entry.');
    }
    log('info', 'dsh_spawn', { exe: DSH_EXE, profile: 'acp', workspace: WORKSPACE, patch: PATCH });
    const child = spawn(DSH_EXE, [DSH_BIN, '--profile', 'acp', '--patch', PATCH], {
      cwd: WORKSPACE,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DSH_HOME },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.process = child;
    this.connected = false;
    child.stderr.on('data', (chunk) => {
      const text = String(chunk).trim();
      if (!text) return;
      rotateIfNeeded(LOG_FILE);
      appendFileSync(LOG_FILE, `${JSON.stringify({ at: new Date().toISOString(), level: 'info', event: 'dsh_child_stderr', text: text.slice(-4000) })}\n`, 'utf8');
    });
    child.on('error', (error) => log('error', 'dsh_child_error', { message: String(error?.message || error) }));
    child.on('exit', (code, signal) => {
      log('warn', 'dsh_child_exit', { code, signal });
      if (this.process === child) { this.process = null; this.connection = null; this.connected = false; }
    });

    const connection = new ClientSideConnection((_agent) => ({
      sessionUpdate: async (params) => this.onSessionUpdate(params),
      requestPermission: async (params) => this.onPermissionRequest(params),
    }), ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));

    const init = await connection.initialize({
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: 'dsh-xiaoai-voice-gateway', version: '0.1.0' },
      clientCapabilities: {},
    });
    this.connection = connection;
    this.connected = true;
    log('info', 'dsh_initialized', { protocolVersion: init?.protocolVersion, agentInfo: init?.agentInfo?.name || init?.agentInfo?.title });
    return connection;
  }

  async ensureSession() {
    const connection = await this.ensureConnection();
    if (this.activeSessionId) return this.activeSessionId;
    const saved = loadSavedSession();
    if (saved?.sessionId) {
      try {
        const resumed = await connection.resumeSession({ sessionId: saved.sessionId, cwd: WORKSPACE, mcpServers: [MEMORY_MCP] });
        this.activeSessionId = saved.sessionId;
        this.logSessionInfo('resumed', saved.sessionId, resumed);
        await this.configureVoiceSession(connection, saved.sessionId);
        return this.activeSessionId;
      } catch (error) {
        log('warn', 'resume_failed', { message: String(error?.message || error).slice(0, 1000) });
      }
    }
    const created = await connection.newSession({ cwd: WORKSPACE, mcpServers: [MEMORY_MCP] });
    this.activeSessionId = created.sessionId;
    writeJsonAtomic(SESSION_FILE, {
      sessionId: created.sessionId,
      workspace: WORKSPACE,
      profile: 'acp',
      policy: 'memory-only-mcp-v1',
      createdAt: new Date().toISOString(),
    });
    this.logSessionInfo('created', created.sessionId, created);
    await this.configureVoiceSession(connection, created.sessionId);
    return this.activeSessionId;
  }

  async configureVoiceSession(connection, sessionId) {
    // ACP sessions report their live option values. The profile-level default
    // for reasoning is "high"; voice replies use a lower setting for latency.
    const wanted = process.env.XIAOAI_VOICE_REASONING || 'low';
    try {
      const updated = await connection.setSessionConfigOption({ sessionId, configId: 'reasoning_effort', value: wanted });
      const reasoning = updated?.configOptions?.find((o) => o.id === 'reasoning_effort');
      log('info', 'voice_session_configured', { sessionId, reasoningEffort: reasoning?.currentValue ?? wanted });
    } catch (error) {
      log('warn', 'voice_session_config_failed', { sessionId, message: String(error?.message || error).slice(0, 500) });
    }
  }

  logSessionInfo(action, sessionId, response) {
    // Session ids and config option metadata are operational, not secrets. Do not log transcripts.
    const options = Array.isArray(response?.configOptions) ? response.configOptions : undefined;
    let summary;
    if (options) {
      summary = options.map((o) => ({ id: o.id, currentValue: o.currentValue, options: Array.isArray(o.options) ? o.options.map((v) => v.value) : undefined }));
    }
    log('info', 'session', { action, sessionId, ...(summary ? { configOptions: summary } : {}) });
  }

  onSessionUpdate(params) {
    const update = params?.update;
    if (!update) return;
    const type = update.sessionUpdate;
    if (type === 'agent_message_chunk' && update.content?.type === 'text' && typeof update.content.text === 'string') {
      if (this.collector && params.sessionId === this.activeSessionId) this.collector.push(update.content.text);
      return;
    }
    if (type === 'agent_thought_chunk') {
      if (params.sessionId === this.activeSessionId && update.content?.type === 'text') this.collector?.noteThought(update.content.text);
      return;
    }
    if (type === 'tool_call' || type === 'tool_call_update') {
      const id = update.toolCallId || 'unknown';
      if (type === 'tool_call') this.pendingTools.set(id, update);
      log('info', 'tool_update', {
        type, id, title: update.title, kind: update.kind, status: update.status,
        locations: Array.isArray(update.locations) ? update.locations.map((l) => l.path) : undefined,
      });
      return;
    }
  }

  async onPermissionRequest(params) {
    const tc = params?.toolCall || {};
    const kind = tc.kind;
    const title = tc.title || '';
    const locations = Array.isArray(tc.locations) ? tc.locations.map((l) => l.path).filter(Boolean) : [];
    const raw = tc.rawInput;
    const rawPaths = [];
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const key of ['path', 'file_path', 'filePath', 'filename', 'file']) {
        if (typeof raw[key] === 'string') rawPaths.push(raw[key]);
      }
      if (Array.isArray(raw.edits)) {
        for (const edit of raw.edits) if (typeof edit?.path === 'string') rawPaths.push(edit.path);
      }
    }
    const allPaths = [...locations, ...rawPaths];
    const insideMemory = allPaths.length > 0 && allPaths.every((p) => isInside(MEMORY_DIR, p));
    const memoryTool = /memory|记忆/i.test(`${title} ${JSON.stringify(raw || {})}`) && allPaths.length > 0 && insideMemory;
    const isRead = kind === 'read' && allPaths.every((p) => isInside(WORKSPACE, p));
    const allow = ALLOW_MEMORY_TOOLS && (memoryTool || (isRead && insideMemory));
    log('warn', 'permission', {
      decision: allow ? 'allow' : 'deny', kind, title, paths: allPaths,
      rawKeys: raw && typeof raw === 'object' ? Object.keys(raw) : undefined,
      rawPreview: allow ? undefined : preview(raw, 1200),
      optionKinds: Array.isArray(params?.options) ? params.options.map((o) => o.kind) : undefined,
    });
    if (allow) {
      const option = params.options?.find((o) => o.kind === 'allow_once') || params.options?.find((o) => o.kind === 'allow_always');
      if (option) return { outcome: { outcome: 'selected', optionId: option.optionId } };
    }
    return { outcome: { outcome: 'cancelled' } };
  }

  async prompt(text) {
    const sessionId = await this.ensureSession();
    const connection = this.connection;
    if (this.collector) throw new Error('gateway_busy');
    const collector = {
      chunks: [], thoughtChars: 0,
      push(chunk) { this.chunks.push(chunk); },
      noteThought(chunk) { this.thoughtChars += chunk.length; },
      text() { return this.chunks.join('').trim(); },
    };
    this.collector = collector;
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(async () => {
          try { await connection.cancel({ sessionId }); } catch { /* ignore */ }
          reject(Object.assign(new Error('voice_prompt_timeout'), { code: 'timeout' }));
        }, REQUEST_TIMEOUT_MS);
      });
      const result = await Promise.race([
        connection.prompt({ sessionId, prompt: [{ type: 'text', text }] }),
        timeout,
      ]);
      const reply = collector.text();
      if (!reply) throw Object.assign(new Error('dsh_returned_empty_reply'), { code: 'empty' });
      log('info', 'turn_complete', { chars: reply.length, thoughtChars: collector.thoughtChars, stopReason: result?.stopReason });
      return reply;
    } finally {
      clearTimeout(timer);
      if (this.collector === collector) this.collector = null;
    }
  }

  dispose() {
    this.activeSessionId = null;
    this.connected = false;
    if (this.process) {
      try { this.process.kill(); } catch { /* ignore */ }
      this.process = null;
    }
    this.connection = null;
  }
}

const bridge = new AcpBridge();
let promptChain = Promise.resolve();

function enqueuePrompt(text) {
  const run = promptChain.then(() => bridge.prompt(text));
  promptChain = run.catch(() => {});
  return run;
}

function sendJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': body.length, 'cache-control': 'no-store' });
  res.end(body);
}
function authorized(req) {
  const header = req.headers.authorization;
  return typeof header === 'string' && header === `Bearer ${API_TOKEN}`;
}
function readJsonBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('body_too_large'), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(Object.assign(new Error('invalid_json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
function messageText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter((p) => p?.type === 'text' && typeof p.text === 'string').map((p) => p.text).join('\n');
  return '';
}
function latestUserMessage(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'user') return messageText(messages[i].content).trim();
  }
  return '';
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true, service: 'dsh-xiaoai-voice-gateway', connected: bridge.connected, sessionConfigured: Boolean(loadSavedSession()), busy: Boolean(bridge.collector) });
      return;
    }
    if (!authorized(req)) {
      sendJson(res, 401, { error: { message: 'Unauthorized', type: 'invalid_request_error', code: 'invalid_api_key' } });
      return;
    }
    if (req.method === 'GET' && (url.pathname === '/v1/models' || url.pathname === '/models')) {
      sendJson(res, 200, { object: 'list', data: [{ id: MODEL_ID, object: 'model', created: 0, owned_by: 'deepseek-harness-local' }] });
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/v1/chat/completions' || url.pathname === '/chat/completions')) {
      const body = await readJsonBody(req);
      const text = latestUserMessage(body.messages);
      if (!text) { sendJson(res, 400, { error: { message: 'No user text in messages', type: 'invalid_request_error' } }); return; }
      log('info', 'turn_start', { inputChars: text.length, clientMessages: Array.isArray(body.messages) ? body.messages.length : 0, stream: Boolean(body.stream) });
      const started = Date.now();
      try {
        const reply = await enqueuePrompt(text);
        const elapsedMs = Date.now() - started;
        const id = `chatcmpl-${Date.now().toString(36)}`;
        const created = Math.floor(Date.now() / 1000);
        if (body.stream) {
          res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
          const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model: MODEL_ID, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
          res.write(chunk({ role: 'assistant', content: reply }));
          res.write(chunk({}, 'stop'));
          res.write('data: [DONE]\n\n');
          res.end();
        } else {
          sendJson(res, 200, {
            id, object: 'chat.completion', created, model: MODEL_ID,
            choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
          });
        }
        log('info', 'http_turn_ok', { elapsedMs, replyChars: reply.length });
      } catch (error) {
        log('error', 'turn_failed', { code: error?.code, message: String(error?.message || error).slice(0, 1000) });
        sendJson(res, error?.code === 'timeout' ? 504 : 502, { error: { message: String(error?.message || error).slice(0, 500), type: 'dsh_voice_error', code: error?.code || 'dsh_error' } });
      }
      return;
    }
    sendJson(res, 404, { error: { message: 'Not found', type: 'invalid_request_error' } });
  } catch (error) {
    log('error', 'http_handler_error', { message: String(error?.stack || error).slice(0, 2000) });
    if (!res.headersSent) sendJson(res, error?.status || 500, { error: { message: String(error?.message || error).slice(0, 300), type: 'gateway_error' } });
    else try { res.end(); } catch { /* ignore */ }
  }
});

server.listen(PORT, HOST, () => {
  log('info', 'ready', { host: HOST, port: PORT, workspace: WORKSPACE, memoryDir: MEMORY_DIR, model: MODEL_ID, timeoutMs: REQUEST_TIMEOUT_MS });
  console.log(`DSH XiaoAi voice gateway listening on http://${HOST}:${PORT} (workspace: ${WORKSPACE})`);
});

async function shutdown(signal) {
  log('info', 'shutdown', { signal });
  bridge.dispose();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (error) => log('error', 'uncaught_exception', { message: String(error?.stack || error).slice(0, 3000) }));
process.on('unhandledRejection', (error) => log('error', 'unhandled_rejection', { message: String(error?.stack || error).slice(0, 3000) }));
