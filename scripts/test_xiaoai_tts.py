"""Native XiaoAi TTS smoke test using your local MiService login token.

Run with the Python from your xiaogpt virtual environment, from anywhere:
    <venv>/Scripts/python.exe scripts/test_xiaoai_tts.py "测试播报"

It reads scripts/device-list.json (written by login_ui.py) and ~/.mi.token.
Nothing is printed except the hardware model, the boolean TTS result and
non-sensitive playback status fields.
"""
from __future__ import annotations

import asyncio
import json
import ssl
import sys
from pathlib import Path

import truststore
from aiohttp import ClientSession, ClientTimeout, TCPConnector
from miservice import MiNAService
from xiaogpt.xiaogpt import MiAccount

ROOT = Path(__file__).resolve().parent
sys.stdout.reconfigure(encoding="utf-8")


async def main() -> int:
    text = sys.argv[1] if len(sys.argv) > 1 else "小爱音箱接入测试。小爱同学保留原功能，我还可以和你多聊几句。"
    devices = json.loads((ROOT / "device-list.json").read_text(encoding="utf-8"))
    device = next((d for d in devices if str(d.get("hardware", "")).upper() == "LX05"), None)
    if not device:
        print("No LX05 device in scripts/device-list.json")
        return 1
    token_path = str(Path.home() / ".mi.token")
    tls = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    async with ClientSession(connector=TCPConnector(ssl=tls), timeout=ClientTimeout(total=45)) as session:
        account = MiAccount(session, "", "", token_path)
        mina = MiNAService(account)
        before = await mina.player_get_status(device["deviceID"])
        ok = await mina.text_to_speech(device["deviceID"], text)
        after = await mina.player_get_status(device["deviceID"])
        print(json.dumps({"hardware": device.get("hardware"), "tts_success": bool(ok), "status_before": before, "status_after": after}, ensure_ascii=False))
        return 0 if ok else 2


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
