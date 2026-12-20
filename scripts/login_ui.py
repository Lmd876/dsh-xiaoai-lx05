"""Local-only Xiaomi login dialog for the XiaoAi -> DSH bridge.

Credentials stay in memory. Only the normal MiService token file is written.
A non-secret status file lets the local assistant know when the user is done.
"""
from __future__ import annotations

import asyncio
import json
import os
import queue
import ssl
import threading
import time
import traceback
from pathlib import Path
import tkinter as tk
from tkinter import ttk

ROOT = Path(__file__).resolve().parent
TOKEN_PATH = Path.home() / ".mi.token"
STATUS_PATH = ROOT / "login-ui-status.json"
DEVICES_PATH = ROOT / "device-list.json"


def write_json_atomic(path: Path, value: object) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


class LoginWindow:
    def __init__(self) -> None:
        self.root = tk.Tk()
        self.root.title("小爱音箱接入 DSH · 小米账号登录")
        self.root.geometry("660x590")
        self.root.resizable(False, False)
        self.root.attributes("-topmost", True)
        self.root.protocol("WM_DELETE_WINDOW", self.on_close)
        self.busy = False
        self.session = None
        self.ui_queue: queue.Queue = queue.Queue()
        self.build_ui()
        self.root.after(50, self.drain_ui)
        self.report("idle", "等待你输入小米账号。")

    def build_ui(self) -> None:
        style = ttk.Style(self.root)
        try:
            style.theme_use("vista")
        except Exception:
            pass
        outer = ttk.Frame(self.root, padding=22)
        outer.pack(fill="both", expand=True)

        ttk.Label(outer, text="小米账号登录与设备检查", font=("Microsoft YaHei UI", 15, "bold")).pack(anchor="w")
        intro = (
            "账号和密码只在本机内存中用于登录小米服务，不会发到聊天或写入本项目文件。\n"
            "登录成功后，MiService 会把小米登录令牌保存到用户目录的 .mi.token。\n"
            "如果小米要求手机短信或邮箱验证，请直接在随后弹出的验证码窗口里输入。\n"
            "不要把密码或验证码发给助手，也不要截图分享。"
        )
        ttk.Label(outer, text=intro, justify="left", wraplength=600).pack(anchor="w", pady=(8, 16))

        form = ttk.Frame(outer)
        form.pack(fill="x")
        form.columnconfigure(1, weight=1)
        ttk.Label(form, text="小米账号").grid(row=0, column=0, sticky="w", padx=(0, 12), pady=7)
        self.user_var = tk.StringVar()
        self.user_entry = ttk.Entry(form, textvariable=self.user_var, width=42)
        self.user_entry.grid(row=0, column=1, sticky="ew", pady=7)
        ttk.Label(form, text="密码").grid(row=1, column=0, sticky="w", padx=(0, 12), pady=7)
        self.pass_var = tk.StringVar()
        self.pass_entry = ttk.Entry(form, textvariable=self.pass_var, show="•", width=42)
        self.pass_entry.grid(row=1, column=1, sticky="ew", pady=7)
        self.show_pw_var = tk.BooleanVar(value=False)
        ttk.Checkbutton(form, text="显示密码", variable=self.show_pw_var, command=self.toggle_password).grid(row=1, column=2, sticky="w", padx=(8, 0), pady=7)

        self.login_button = ttk.Button(outer, text="登录并查找小爱音箱", command=self.start_login)
        self.login_button.pack(pady=(16, 10))
        self.user_entry.focus_set()
        self.user_entry.bind("<Return>", lambda _e: self.pass_entry.focus_set())
        self.pass_entry.bind("<Return>", lambda _e: self.start_login())

        self.status_var = tk.StringVar(value="准备就绪")
        self.status_label = ttk.Label(outer, textvariable=self.status_var, font=("Microsoft YaHei UI", 10, "bold"), wraplength=600)
        self.status_label.pack(anchor="w", pady=(2, 8))

        ttk.Label(outer, text="本机检测到的小爱设备").pack(anchor="w")
        self.output = tk.Text(outer, height=13, width=74, wrap="word", state="disabled", font=("Microsoft YaHei UI", 10))
        self.output.pack(fill="both", expand=True, pady=(4, 0))

    def toggle_password(self) -> None:
        self.pass_entry.configure(show="" if self.show_pw_var.get() else "•")

    def ui(self, fn, *args) -> None:
        self.ui_queue.put((fn, args))

    def drain_ui(self) -> None:
        try:
            while True:
                fn, args = self.ui_queue.get_nowait()
                try:
                    fn(*args)
                except tk.TclError:
                    pass
        except queue.Empty:
            pass
        try:
            self.root.after(50, self.drain_ui)
        except tk.TclError:
            pass

    def append_text(self, text: str) -> None:
        self.output.configure(state="normal")
        self.output.insert("end", text + "\n")
        self.output.see("end")
        self.output.configure(state="disabled")

    def set_status(self, text: str) -> None:
        self.status_var.set(text)

    def report(self, state: str, message: str, **extra: object) -> None:
        try:
            write_json_atomic(STATUS_PATH, {"state": state, "message": message, "updatedAt": int(time.time()), **extra})
        except Exception:
            pass

    def worker_status(self, state: str, message: str, **extra: object) -> None:
        self.report(state, message, **extra)
        self.ui(self.set_status, message)
        if state not in ("authenticating",):
            self.ui(self.append_text, message)

    def start_login(self) -> None:
        if self.busy:
            return
        username = self.user_var.get().strip()
        password = self.pass_var.get()
        if not username or not password:
            self.set_status("请先填写小米账号和密码。")
            return
        self.busy = True
        self.login_button.configure(state="disabled")
        self.user_entry.configure(state="disabled")
        self.pass_entry.configure(state="disabled")
        self.report("authenticating", "正在连接小米账号，请稍候……")
        self.set_status("正在连接小米账号，请稍候……")
        threading.Thread(target=self.worker_entry, args=(username, password), daemon=True).start()

    def worker_entry(self, username: str, password: str) -> None:
        try:
            asyncio.run(self.async_login(username, password))
        except Exception as exc:
            self.worker_status("error", f"登录过程发生错误：{type(exc).__name__}: {str(exc)[:350]}")
            self.ui(self.finish_busy)
        finally:
            # Drop the only in-memory copies held by this window as soon as possible.
            self.ui(self.pass_var.set, "")

    def finish_busy(self) -> None:
        self.busy = False
        self.login_button.configure(state="normal")
        self.user_entry.configure(state="normal")
        self.pass_entry.configure(state="normal")

    async def ask_otp(self, method: str) -> str:
        loop = asyncio.get_running_loop()
        future = asyncio.get_running_loop().create_future()
        self.report("otp_required", f"小米要求 {method} 验证码，请在弹出的窗口输入。")
        self.ui(self.show_otp_dialog, method, loop, future)
        try:
            return await future
        except asyncio.CancelledError:
            raise

    def show_otp_dialog(self, method: str, loop: asyncio.AbstractEventLoop, future: asyncio.Future) -> None:
        self.set_status(f"小米要求 {method} 验证码，请查看手机短信或邮箱。")
        dialog = tk.Toplevel(self.root)
        dialog.title("小米安全验证")
        dialog.geometry("440x190")
        dialog.resizable(False, False)
        dialog.attributes("-topmost", True)
        dialog.transient(self.root)
        frame = ttk.Frame(dialog, padding=18)
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text=f"请输入小米发来的 {method} 验证码：", font=("Microsoft YaHei UI", 10, "bold")).pack(anchor="w")
        code_var = tk.StringVar()
        entry = ttk.Entry(frame, textvariable=code_var, width=32)
        entry.pack(anchor="w", pady=(10, 10))
        entry.focus_set()

        def submit(_event=None) -> None:
            code = code_var.get().strip()
            try:
                dialog.destroy()
            except Exception:
                pass
            if not future.done():
                loop.call_soon_threadsafe(future.set_result, code)
            self.set_status("已提交验证码，正在等待小米确认……")

        def cancel(_event=None) -> None:
            try:
                dialog.destroy()
            except Exception:
                pass
            if not future.done():
                loop.call_soon_threadsafe(future.set_result, "")
            self.set_status("已取消验证码输入。")

        row = ttk.Frame(frame)
        row.pack(anchor="w")
        ttk.Button(row, text="确认", command=submit).pack(side="left", padx=(0, 8))
        ttk.Button(row, text="取消", command=cancel).pack(side="left")
        entry.bind("<Return>", submit)
        dialog.protocol("WM_DELETE_WINDOW", cancel)
        dialog.grab_set()

    async def async_login(self, username: str, password: str) -> None:
        import truststore
        from aiohttp import ClientSession, ClientTimeout, TCPConnector
        from miservice import MiNAService
        from xiaogpt.xiaogpt import MiAccount

        try:
            # Use Windows' certificate store through truststore. The default
            # aiohttp context raised CERTIFICATE_VERIFY_FAILED for account.xiaomi.com
            # on this machine even though Windows and requests trusted it.
            tls = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            async with ClientSession(connector=TCPConnector(ssl=tls), timeout=ClientTimeout(total=90)) as session:
                account = MiAccount(session, username, password, str(TOKEN_PATH), otp_callback=self.ask_otp)
                ok = await account.login("micoapi")
                if not ok:
                    error = str(getattr(account, "_login_error", "") or "登录失败")
                    if "70016" in error:
                        friendly = "小米返回 70016：账号或密码验证未通过，也可能触发了登录风控。请确认账号是完整的手机号、邮箱或小米 ID，用“显示密码”检查是否输错；可先在浏览器确认能正常登录，然后在这里重试。"
                        self.report("error", friendly, detail=error[:700])
                        self.ui(self.set_status, friendly)
                        self.ui(self.append_text, friendly)
                    else:
                        self.worker_status("error", "小米登录未成功：" + error[:600])
                    return
                try:
                    devices = await MiNAService(account).device_list() or []
                except Exception as exc:
                    self.worker_status("error", f"已登录，但获取小爱设备列表失败：{type(exc).__name__}: {str(exc)[:350]}")
                    return
                fields = ("name", "hardware", "deviceID", "miotDID", "alias", "did", "model")
                summary = [{k: d.get(k) for k in fields if d.get(k) is not None} for d in devices if isinstance(d, dict)]
                write_json_atomic(DEVICES_PATH, summary)
                if not summary:
                    self.worker_status("logged_in_no_devices", "登录成功，但账号下没有检测到小爱音箱。请确认这台 LX05 绑定在当前账号下。")
                    return
                lines = ["小米登录成功，检测到以下小爱设备："]
                for d in summary:
                    lines.append(f"  • {d.get('name', '未命名')} | 型号 {d.get('hardware', '未知')} | miotDID {d.get('miotDID', '未知')} | 设备ID {d.get('deviceID', '未知')}")
                lines.append("请告诉助手“登录好了”，接下来由助手检查 LX05 的播报并接入 DSH。窗口现在可以关闭。")
                self.ui(self.append_text, "\n".join(lines))
                self.worker_status("success", f"小米登录成功，检测到 {len(summary)} 台小爱设备。请告诉助手“登录好了”。", deviceCount=len(summary))
        finally:
            self.ui(self.finish_busy)

    def on_close(self) -> None:
        self.pass_var.set("")
        self.root.destroy()

    def run(self) -> None:
        self.root.mainloop()


if __name__ == "__main__":
    LoginWindow().run()
