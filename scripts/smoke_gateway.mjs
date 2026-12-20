#!/usr/bin/env node
// Text-only smoke test for an already-running local gateway. Reads the random
// gateway token from state/gateway-secret.json; never prints the token or session id.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const state = process.env.XIAOAI_VOICE_STATE_DIR || join(ROOT, 'state');
const port = Number(process.env.XIAOAI_VOICE_PORT || 18765);
const { token } = JSON.parse(readFileSync(join(state, 'gateway-secret.json'), 'utf8'));
const text = process.argv.slice(2).join(' ').trim() || '请用一句简短的话回复：语音网关连接正常。';

const started = Date.now();
const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
  body: JSON.stringify({ model: 'dsh-xiaoai', stream: false, messages: [{ role: 'user', content: text }] }),
  signal: AbortSignal.timeout(180000),
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`HTTP ${res.status}: ${body?.error?.message || 'request failed'}`);
  process.exit(1);
}
console.log(`(${((Date.now() - started) / 1000).toFixed(2)}s) ${body.choices[0].message.content}`);
