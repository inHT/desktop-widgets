"""桌面小组件宿主。一个透明窗口铺在工作区上，只有组件矩形接收点击。"""

import ctypes
import json
import logging
import sys
import threading
import traceback
from ctypes import wintypes
from pathlib import Path

import webview

APP_DIR = Path(__file__).resolve().parent
WEB_DIR = APP_DIR / "web"
STATE_PATH = APP_DIR / "data" / "state.json"
ERROR_LOG = APP_DIR / "data" / "error.log"
SAMPLE_ICS = APP_DIR.parent / "参考课表文件.ics"
WINDOW_TITLE = "桌面小组件"

logging.getLogger("webview").setLevel(logging.CRITICAL)
logging.getLogger("pywebview").setLevel(logging.CRITICAL)

user32 = ctypes.windll.user32
gdi32 = ctypes.windll.gdi32
dwmapi = ctypes.windll.dwmapi
kernel32 = ctypes.windll.kernel32

ERROR_ALREADY_EXISTS = 183
GWL_EXSTYLE = -20
GWLP_WNDPROC = -4
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_APPWINDOW = 0x00040000
SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
SWP_FRAMECHANGED = 0x0020
SWP_SHOWWINDOW = 0x0040
SWP_HIDEWINDOW = 0x0080
WM_WINDOWPOSCHANGING = 0x0046
WM_SYSCOMMAND = 0x0112
WM_TIMER = 0x0113
SC_MINIMIZE = 0xF020
WM_WIDGET_SUMMON = 0x8001
SUMMON_TIMER_ID = 1
ASFW_ANY = 0xFFFFFFFF
HWND_TOP = ctypes.c_void_p(0)
HWND_TOPMOST = ctypes.c_void_p(-1)

WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
WNDPROC = ctypes.WINFUNCTYPE(
    ctypes.c_ssize_t, wintypes.HWND, ctypes.c_uint, wintypes.WPARAM, wintypes.LPARAM
)

user32.GetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int]
user32.GetWindowLongPtrW.restype = ctypes.c_ssize_t
user32.SetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
user32.SetWindowLongPtrW.restype = ctypes.c_ssize_t
user32.SetWindowRgn.argtypes = [wintypes.HWND, wintypes.HRGN, wintypes.BOOL]
user32.SetWindowRgn.restype = ctypes.c_int
user32.SystemParametersInfoW.argtypes = [ctypes.c_uint, ctypes.c_uint, ctypes.c_void_p, ctypes.c_uint]
user32.SystemParametersInfoW.restype = wintypes.BOOL
user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
user32.FindWindowW.restype = wintypes.HWND
user32.FindWindowExW.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]
user32.FindWindowExW.restype = wintypes.HWND
user32.EnumWindows.argtypes = [WNDENUMPROC, wintypes.LPARAM]
user32.EnumWindows.restype = wintypes.BOOL
user32.EnumChildWindows.argtypes = [wintypes.HWND, WNDENUMPROC, wintypes.LPARAM]
user32.EnumChildWindows.restype = wintypes.BOOL
user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
user32.ShowWindow.restype = wintypes.BOOL
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.SetForegroundWindow.restype = wintypes.BOOL
user32.AllowSetForegroundWindow.argtypes = [wintypes.DWORD]
user32.AllowSetForegroundWindow.restype = wintypes.BOOL
user32.PostMessageW.argtypes = [wintypes.HWND, ctypes.c_uint, wintypes.WPARAM, wintypes.LPARAM]
user32.PostMessageW.restype = wintypes.BOOL
user32.SetTimer.argtypes = [wintypes.HWND, ctypes.c_size_t, ctypes.c_uint, ctypes.c_void_p]
user32.SetTimer.restype = ctypes.c_size_t
user32.KillTimer.argtypes = [wintypes.HWND, ctypes.c_size_t]
user32.KillTimer.restype = wintypes.BOOL
user32.SetParent.argtypes = [wintypes.HWND, wintypes.HWND]
user32.SetParent.restype = wintypes.HWND
user32.GetParent.argtypes = [wintypes.HWND]
user32.GetParent.restype = wintypes.HWND
user32.GetAncestor.argtypes = [wintypes.HWND, ctypes.c_uint]
user32.GetAncestor.restype = wintypes.HWND
user32.IsWindow.argtypes = [wintypes.HWND]
user32.IsWindow.restype = wintypes.BOOL
user32.IsIconic.argtypes = [wintypes.HWND]
user32.IsIconic.restype = wintypes.BOOL
user32.SetWindowPos.argtypes = [
    wintypes.HWND,
    ctypes.c_void_p,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_uint,
]
user32.SetWindowPos.restype = wintypes.BOOL
user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetWindowTextW.restype = ctypes.c_int
user32.SendMessageTimeoutW.argtypes = [
    wintypes.HWND,
    ctypes.c_uint,
    wintypes.WPARAM,
    wintypes.LPARAM,
    ctypes.c_uint,
    ctypes.c_uint,
    ctypes.POINTER(ctypes.c_size_t),
]
user32.SendMessageTimeoutW.restype = ctypes.c_ssize_t
user32.CallWindowProcW.argtypes = [
    ctypes.c_void_p,
    wintypes.HWND,
    ctypes.c_uint,
    wintypes.WPARAM,
    wintypes.LPARAM,
]
user32.CallWindowProcW.restype = ctypes.c_ssize_t
gdi32.CreateRoundRectRgn.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int]
gdi32.CreateRoundRectRgn.restype = wintypes.HRGN
gdi32.CreateRectRgn.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int]
gdi32.CreateRectRgn.restype = wintypes.HRGN
gdi32.CombineRgn.argtypes = [wintypes.HRGN, wintypes.HRGN, wintypes.HRGN, ctypes.c_int]
gdi32.CombineRgn.restype = ctypes.c_int
gdi32.DeleteObject.argtypes = [wintypes.HGDIOBJ]
gdi32.DeleteObject.restype = wintypes.BOOL
dwmapi.DwmSetWindowAttribute.argtypes = [wintypes.HWND, ctypes.c_uint, ctypes.c_void_p, ctypes.c_uint]
dwmapi.DwmSetWindowAttribute.restype = ctypes.c_long
dwmapi.DwmExtendFrameIntoClientArea.argtypes = [wintypes.HWND, ctypes.c_void_p]
dwmapi.DwmExtendFrameIntoClientArea.restype = ctypes.c_long
kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
kernel32.CreateMutexW.restype = wintypes.HANDLE
kernel32.GetLastError.restype = wintypes.DWORD
kernel32.SetLastError.argtypes = [wintypes.DWORD]


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class POINT(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


class WINDOWPOS(ctypes.Structure):
    _fields_ = [
        ("hwnd", wintypes.HWND),
        ("hwndInsertAfter", wintypes.HWND),
        ("x", ctypes.c_int),
        ("y", ctypes.c_int),
        ("cx", ctypes.c_int),
        ("cy", ctypes.c_int),
        ("flags", ctypes.c_uint),
    ]


user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(RECT)]
user32.GetWindowRect.restype = wintypes.BOOL
user32.ScreenToClient.argtypes = [wintypes.HWND, ctypes.POINTER(POINT)]
user32.ScreenToClient.restype = wintypes.BOOL


class MARGINS(ctypes.Structure):
    _fields_ = [
        ("cxLeftWidth", ctypes.c_int),
        ("cxRightWidth", ctypes.c_int),
        ("cyTopHeight", ctypes.c_int),
        ("cyBottomHeight", ctypes.c_int),
    ]


HOST = {"window": None, "form": None, "hwnd": None, "regions": None, "mutex": None}


def log_error(text):
    try:
        ERROR_LOG.parent.mkdir(parents=True, exist_ok=True)
        ERROR_LOG.write_text(text, encoding="utf-8")
    except OSError:
        pass


def as_hwnd(form):
    return wintypes.HWND(int(form.Handle.ToInt64()))


def find_widget_hwnd():
    found = []

    def consider(hwnd, lparam):
        buf = ctypes.create_unicode_buffer(64)
        user32.GetWindowTextW(hwnd, buf, 64)
        if buf.value == WINDOW_TITLE:
            found.append(hwnd)
            return False
        return True

    proc = WNDENUMPROC(consider)
    user32.EnumWindows(proc, 0)
    if found:
        return found[0]
    roots = []
    progman = user32.FindWindowW("Progman", None)
    if progman:
        roots.append(progman)
    worker = user32.FindWindowExW(None, None, "WorkerW", None)
    while worker:
        roots.append(worker)
        worker = user32.FindWindowExW(None, worker, "WorkerW", None)
    for root in roots:
        user32.EnumChildWindows(root, proc, 0)
        if found:
            return found[0]
    return None


def already_running():
    kernel32.SetLastError(0)
    HOST["mutex"] = kernel32.CreateMutexW(None, False, "Local\\UniversityDesktopWidgets")
    if kernel32.GetLastError() == ERROR_ALREADY_EXISTS:
        hwnd = find_widget_hwnd()
        if hwnd:
            # 桌面子窗口盖不住普通软件。把前台权限交给已在运行的那一个，让它自己置顶。
            user32.AllowSetForegroundWindow(ASFW_ANY)
            user32.ShowWindow(hwnd, 9)
            user32.PostMessageW(hwnd, WM_WIDGET_SUMMON, 0, 0)
        return True
    return False


def apply_region(hwnd, rects):
    combined = None
    for rect in rects:
        radius = max(8, int(rect["radius"]))
        hrgn = gdi32.CreateRoundRectRgn(
            int(rect["x"]),
            int(rect["y"]),
            int(rect["x"] + rect["w"] + 1),
            int(rect["y"] + rect["h"] + 1),
            radius * 2,
            radius * 2,
        )
        if not hrgn:
            continue
        if combined is None:
            combined = hrgn
        else:
            gdi32.CombineRgn(combined, combined, hrgn, 2)
            gdi32.DeleteObject(hrgn)
    if combined is None:
        combined = gdi32.CreateRectRgn(0, 0, 0, 0)
    user32.SetWindowRgn(hwnd, combined, True)


def make_window_transparent(hwnd):
    """关掉整窗云母/亚克力。毛玻璃只留在卡片自己的样式上。"""
    margins = MARGINS(-1, -1, -1, -1)
    dwmapi.DwmExtendFrameIntoClientArea(hwnd, ctypes.byref(margins))
    backdrop = ctypes.c_int(1)  # DWMSBT_NONE
    dwmapi.DwmSetWindowAttribute(hwnd, 38, ctypes.byref(backdrop), ctypes.sizeof(backdrop))


def work_area():
    area = RECT()
    user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(area), 0)
    return area


def desktop_host():
    cached = HOST.get("desktop_host")
    if cached and user32.IsWindow(cached):
        return cached
    progman = user32.FindWindowW("Progman", None)
    if progman and not HOST.get("desktop_spawned"):
        user32.SendMessageTimeoutW(progman, 0x052C, 0, 0, 0, 1000, None)
        HOST["desktop_spawned"] = True
    found = {"hwnd": progman}

    def enum(hwnd, lparam):
        view = user32.FindWindowExW(hwnd, None, "SHELLDLL_DefView", None)
        if view:
            found["hwnd"] = hwnd
            return False
        return True

    proc = WNDENUMPROC(enum)
    HOST["enum_proc"] = proc
    user32.EnumWindows(proc, 0)
    HOST["desktop_host"] = found["hwnd"]
    return found["hwnd"]


def apply_widget_styles(hwnd):
    style = user32.GetWindowLongPtrW(hwnd, GWL_EXSTYLE)
    style |= WS_EX_TOOLWINDOW
    style &= ~WS_EX_APPWINDOW
    user32.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style)
    user32.SetWindowPos(
        hwnd,
        None,
        0,
        0,
        0,
        0,
        SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
    )


def place_window(topmost):
    hwnd = HOST["hwnd"]
    area = work_area()
    width = area.right - area.left
    height = area.bottom - area.top
    apply_widget_styles(hwnd)
    make_window_transparent(hwnd)
    if topmost:
        form = HOST.get("form")
        if form is not None:
            # TopLevel 已经是真时，赋值会被 WinForms 直接跳过，桌面父窗口就卸不掉。
            try:
                form.SetTopLevel(False)
                form.SetTopLevel(True)
            except Exception:
                log_error(traceback.format_exc())
            try:
                form.TopMost = True
            except Exception:
                log_error(traceback.format_exc())
        style = user32.GetWindowLongPtrW(hwnd, -16)
        style = (style & ~0x40000000) | 0x80000000
        user32.SetWindowLongPtrW(hwnd, -16, style)
        HOST["desktop_parent"] = None
        user32.SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            area.left,
            area.top,
            width,
            height,
            SWP_SHOWWINDOW | SWP_FRAMECHANGED,
        )
        return
    parent = desktop_host()
    if parent:
        kernel32.SetLastError(0)
        user32.SetParent(hwnd, parent)
        HOST["desktop_parent"] = parent
        # WinForms 仍把它当顶级窗口时，系统会把父子关系改回去。这里改成真正的子窗口。
        style = user32.GetWindowLongPtrW(hwnd, -16)
        style = (style | 0x40000000) & ~0x80000000
        user32.SetWindowLongPtrW(hwnd, -16, style)
        user32.SetParent(hwnd, parent)
        pt = POINT(area.left, area.top)
        user32.ScreenToClient(parent, ctypes.byref(pt))
        user32.SetWindowPos(
            hwnd, HWND_TOP, pt.x, pt.y, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW
        )
    else:
        user32.SetWindowPos(
            hwnd, HWND_TOP, area.left, area.top, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW
        )
    make_window_transparent(hwnd)


def sync_summon_switch():
    window = HOST.get("window")
    if window is None:
        return
    try:
        window.evaluate_js("window.__widgetSummon&&window.__widgetSummon()")
    except Exception:
        log_error(traceback.format_exc())


def raise_widget():
    """在定时器里把卡片卸下桌面并置顶。此时已经离开窗口过程的嵌套调用。"""
    form = HOST.get("form")
    hwnd = HOST.get("hwnd")
    if form is None or not hwnd:
        return
    HOST["topmost"] = True
    try:
        place_window(True)
        paint_regions(form)
        user32.SetForegroundWindow(hwnd)
    except Exception:
        log_error(traceback.format_exc())
    threading.Thread(target=sync_summon_switch, daemon=True).start()


def wnd_proc(hwnd, msg, wparam, lparam):
    try:
        if msg == WM_WIDGET_SUMMON:
            user32.SetTimer(hwnd, SUMMON_TIMER_ID, 10, None)
            return 0
        if msg == WM_TIMER and int(wparam) == SUMMON_TIMER_ID:
            user32.KillTimer(hwnd, SUMMON_TIMER_ID)
            raise_widget()
            return 0
        if msg == WM_SYSCOMMAND and (int(wparam) & 0xFFF0) == SC_MINIMIZE:
            return 0
        if msg == 0x0005 and int(wparam) == 1 and not HOST.get("restoring"):
            HOST["restoring"] = True
            user32.ShowWindow(hwnd, 9)
            HOST["restoring"] = False
            return 0
        if msg == WM_WINDOWPOSCHANGING and lparam:
            pos = ctypes.cast(lparam, ctypes.POINTER(WINDOWPOS))
            flags = int(pos[0].flags)
            shrinking = int(pos[0].cx) < 400 and int(pos[0].cy) < 200 and not (flags & SWP_NOSIZE)
            if (flags & SWP_HIDEWINDOW) or int(pos[0].x) <= -30000 or shrinking:
                pos[0].flags = (flags & ~SWP_HIDEWINDOW) | SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW
    except Exception:
        if not HOST.get("wnd_proc_logged"):
            HOST["wnd_proc_logged"] = True
            log_error(traceback.format_exc())
    old = HOST.get("old_wnd_proc")
    if not old:
        return 0
    return user32.CallWindowProcW(old, hwnd, msg, wparam, lparam)


def install_guard(hwnd):
    if HOST.get("wnd_proc"):
        return
    proc = WNDPROC(wnd_proc)
    HOST["wnd_proc"] = proc
    addr = ctypes.cast(proc, ctypes.c_void_p).value
    old = user32.SetWindowLongPtrW(hwnd, GWLP_WNDPROC, addr)
    if old:
        HOST["old_wnd_proc"] = ctypes.c_void_p(old)


def lock_backdrop(form):
    def update_title_bar_theme():
        try:
            dark = bool(form.is_dark_theme())
        except Exception:
            dark = True
        mode = ctypes.c_int(1 if dark else 0)
        hwnd = HOST.get("hwnd") or as_hwnd(form)
        dwmapi.DwmSetWindowAttribute(hwnd, 20, ctypes.byref(mode), ctypes.sizeof(mode))
        make_window_transparent(hwnd)

    form.update_title_bar_theme = update_title_bar_theme


def ensure_parent():
    if HOST.get("topmost") or HOST.get("ensuring"):
        return
    hwnd = HOST.get("hwnd")
    parent = HOST.get("desktop_parent")
    if not hwnd or not parent:
        return
    current = user32.GetParent(hwnd)
    if int(current or 0) == int(parent):
        return
    HOST["ensuring"] = True
    try:
        place_window(False)
    finally:
        HOST["ensuring"] = False


def paint_regions(form):
    hwnd = HOST.get("hwnd")
    if hwnd:
        make_window_transparent(hwnd)
        ensure_parent()
    payload = HOST.get("regions") or {}
    css_width = float(payload.get("cssWidth") or 0)
    client_width = float(form.ClientSize.Width or 0)
    if css_width <= 1 or client_width <= 1:
        apply_region(hwnd, [])
        return
    scale = client_width / css_width
    rects = []
    for rect in payload.get("rects") or []:
        rects.append(
            {
                "x": round(float(rect["x"]) * scale),
                "y": round(float(rect["y"]) * scale),
                "w": max(1, round(float(rect["w"]) * scale)),
                "h": max(1, round(float(rect["h"]) * scale)),
                "radius": round(float(rect.get("radius") or 22) * scale),
            }
        )
    apply_region(hwnd, rects)


class Api:
    def bootstrap(self):
        state = None
        if STATE_PATH.exists():
            try:
                state = STATE_PATH.read_text(encoding="utf-8")
            except OSError:
                state = None
        sample = ""
        if not state and SAMPLE_ICS.exists():
            try:
                sample = SAMPLE_ICS.read_text(encoding="utf-8-sig")
            except OSError:
                sample = ""
        return {"state": state, "sampleIcs": sample}

    def save_state(self, text):
        STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp = STATE_PATH.with_suffix(".tmp")
        tmp.write_text(text if isinstance(text, str) else json.dumps(text), encoding="utf-8")
        tmp.replace(STATE_PATH)
        return True

    def pick_ics(self):
        window = HOST["window"]
        form = HOST["form"]
        holder = {}

        def work():
            parent = user32.GetParent(HOST["hwnd"]) if HOST.get("hwnd") else None
            rect = RECT()
            if parent:
                user32.GetWindowRect(HOST["hwnd"], ctypes.byref(rect))
                user32.SetParent(HOST["hwnd"], None)
                user32.SetWindowPos(
                    HOST["hwnd"],
                    HWND_TOP,
                    rect.left,
                    rect.top,
                    rect.right - rect.left,
                    rect.bottom - rect.top,
                    SWP_NOACTIVATE,
                )
            try:
                holder["files"] = window.create_file_dialog(
                    webview.FileDialog.OPEN,
                    allow_multiple=False,
                    file_types=("ICS (*.ics)",),
                )
            except Exception:
                holder["error"] = traceback.format_exc()
            finally:
                if parent and not HOST.get("topmost"):
                    place_window(False)
                    paint_regions(form)

        from System import Action

        form.Invoke(Action(work))
        if holder.get("error"):
            log_error(holder["error"])
            return ""
        files = holder.get("files")
        if not files:
            return ""
        return Path(files[0]).read_text(encoding="utf-8-sig")

    def set_regions(self, payload):
        HOST["regions"] = payload or {}
        form = HOST.get("form")
        if form is None:
            return True

        def work():
            try:
                paint_regions(form)
            except Exception:
                log_error(traceback.format_exc())

        from System import Action

        form.BeginInvoke(Action(work))
        return True

    def set_topmost(self, on):
        form = HOST.get("form")
        if form is None:
            HOST["topmost"] = bool(on)
            return True

        def work():
            HOST["topmost"] = bool(on)
            try:
                form.TopMost = bool(on)
            except Exception:
                log_error(traceback.format_exc())
            try:
                place_window(bool(on))
                paint_regions(form)
            except Exception:
                log_error(traceback.format_exc())

        from System import Action

        form.BeginInvoke(Action(work))
        return True

    def quit(self):
        window = HOST.get("window")
        if window is not None:
            window.destroy()
        return True


def on_shown():
    window = HOST["window"]
    form = window.native

    def work():
        try:
            import clr

            clr.AddReference("System.Drawing")
            HOST["form"] = form
            HOST["hwnd"] = as_hwnd(form)
            lock_backdrop(form)
            install_guard(HOST["hwnd"])
            # 先剪成空区域，避免整屏挡点击；页面布局好之后再换成组件矩形。
            apply_region(HOST["hwnd"], [])
            place_window(bool(HOST.get("topmost")))
            if HOST.get("regions"):
                paint_regions(form)
        except Exception:
            log_error(traceback.format_exc())

    from System import Action

    form.BeginInvoke(Action(work))


def run():
    if already_running():
        return
    api = Api()
    window = webview.create_window(
        WINDOW_TITLE,
        (WEB_DIR / "index.html").resolve().as_uri(),
        js_api=api,
        frameless=True,
        transparent=True,
        easy_drag=False,
        shadow=False,
        focus=True,
        on_top=False,
        width=1100,
        height=720,
        x=0,
        y=0,
        min_size=(200, 120),
        background_color="#000000",
        text_select=False,
        zoomable=False,
    )
    HOST["window"] = window
    window.events.shown += on_shown
    webview.start(gui="edgechromium", private_mode=True)


if __name__ == "__main__":
    try:
        run()
    except Exception:
        log_error(traceback.format_exc())
        raise
