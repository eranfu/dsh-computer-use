// Window enumeration, focus/manage commands, system tray restore, and Start Menu / Registry app index (C# 5).

using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;
using Microsoft.Win32;

namespace DshComputerUse
{
    internal static class Windows
    {
        static readonly bool SelfElevated = CheckSelfElevated();

        static bool CheckSelfElevated()
        {
            try { return new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator); }
            catch (Exception) { return false; }
        }

        public static bool IsElevatedBlocked(uint pid)
        {
            if (SelfElevated || pid <= 4 || pid == (uint)Process.GetCurrentProcess().Id) return false;
            IntPtr h = Native.OpenProcess(0x1000, false, pid);
            if (h == IntPtr.Zero) return Marshal.GetLastWin32Error() == 5;
            try
            {
                IntPtr tok;
                if (Native.OpenProcessToken(h, 0x0008, out tok))
                {
                    Native.CloseHandle(tok);
                    return false;
                }
                return Marshal.GetLastWin32Error() == 5;
            }
            finally { Native.CloseHandle(h); }
        }

        public static string ExePath(uint pid)
        {
            IntPtr h = Native.OpenProcess(0x1000, false, pid);
            if (h == IntPtr.Zero) return "";
            try
            {
                var sb = new StringBuilder(1024); int size = sb.Capacity;
                return Native.QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString() : "";
            }
            finally { Native.CloseHandle(h); }
        }

        public static Dictionary<string, object> Describe(IntPtr hwnd)
        {
            var d = new Dictionary<string, object>();
            if (hwnd == IntPtr.Zero || !Native.IsWindow(hwnd)) return d;
            uint pid; Native.GetWindowThreadProcessId(hwnd, out pid);
            int len = Native.GetWindowTextLength(hwnd);
            var title = new StringBuilder(Math.Max(len + 1, 2)); Native.GetWindowText(hwnd, title, title.Capacity);
            var cls = new StringBuilder(256); Native.GetClassName(hwnd, cls, cls.Capacity);
            Native.RECT rc;
            if (Native.DwmGetWindowAttribute(hwnd, 9, out rc, Marshal.SizeOf(typeof(Native.RECT))) != 0) Native.GetWindowRect(hwnd, out rc);
            string path = ExePath(pid);
            d["hwnd"] = hwnd.ToInt64();
            d["title"] = title.ToString();
            d["className"] = cls.ToString();
            d["pid"] = (long)pid;
            d["exe"] = path.Length > 0 ? Path.GetFileName(path) : "";
            d["path"] = path;
            d["x"] = rc.Left; d["y"] = rc.Top; d["width"] = rc.Right - rc.Left; d["height"] = rc.Bottom - rc.Top;
            d["minimized"] = Native.IsIconic(hwnd);
            d["maximized"] = Native.IsZoomed(hwnd);
            if (IsElevatedBlocked(pid)) d["elevated"] = true;
            return d;
        }

        public static List<object> List()
        {
            var list = new List<object>();
            IntPtr fg = Native.GetForegroundWindow();
            uint self = (uint)Process.GetCurrentProcess().Id;
            Native.EnumWindowsProc cb = delegate (IntPtr h, IntPtr data)
            {
                // Own windows first: GetWindowTextLength on them is a sent message
                // that waits for the overlay's UI thread.
                uint pid; Native.GetWindowThreadProcessId(h, out pid);
                if (pid == self) return true;
                if (!Native.IsWindowVisible(h) || Native.GetWindowTextLength(h) == 0) return true;
                if (Native.GetWindow(h, 4) != IntPtr.Zero) return true; // owned popup
                int ex = Native.GetWindowLong(h, -20);
                if ((ex & 0x80) != 0 && (ex & 0x40000) == 0) return true; // tool window
                int cloaked;
                if (Native.DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
                var d = Describe(h);
                d["foreground"] = h == fg;
                list.Add(d);
                return true;
            };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
            return list;
        }

        public static Dictionary<string, object> At(int x, int y)
        {
            IntPtr h = Native.WindowFromPoint(new Native.POINT(x, y));
            if (h != IntPtr.Zero) h = Native.GetAncestor(h, 2); // GA_ROOT
            uint pid = 0;
            if (h != IntPtr.Zero) Native.GetWindowThreadProcessId(h, out pid);
            uint cardPid = CardLayer.Pid();
            if (h == IntPtr.Zero || pid == (uint)Process.GetCurrentProcess().Id || (cardPid != 0 && pid == cardPid) || SeeThrough(pid))
            {
                // Our own status pill is under the point (it dodges before the
                // click): report the topmost foreign window there instead.
                IntPtr found = IntPtr.Zero;
                uint self = (uint)Process.GetCurrentProcess().Id;
                Native.EnumWindowsProc cb = delegate (IntPtr w, IntPtr data)
                {
                    if (!Native.IsWindowVisible(w)) return true;
                    uint p; Native.GetWindowThreadProcessId(w, out p);
                    if (p == self || (cardPid != 0 && p == cardPid) || SeeThrough(p)) return true; // our overlay, the DSH card, game overlays
                    if ((Native.GetWindowLong(w, -20) & 0x20) != 0) return true; // WS_EX_TRANSPARENT
                    if (Native.IsIconic(w)) return true;
                    int cloaked;
                    if (Native.DwmGetWindowAttribute(w, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
                    Native.RECT rc; Native.GetWindowRect(w, out rc);
                    if (x >= rc.Left && x < rc.Right && y >= rc.Top && y < rc.Bottom) { found = w; return false; }
                    return true;
                };
                Native.EnumWindows(cb, IntPtr.Zero);
                GC.KeepAlive(cb);
                h = found;
            }
            return Describe(h);
        }

        /** Full-screen overlays that never take input themselves (NVIDIA / Xbox Game Bar...). */
        static readonly string[] Overlays = { "nvidia overlay.exe", "nvsphelper64.exe", "gamebar.exe", "gamebarftserver.exe" };

        static bool SeeThrough(uint pid)
        {
            if (pid == 0) return false;
            string exe = Path.GetFileName(ExePath(pid)).ToLowerInvariant();
            return Array.IndexOf(Overlays, exe) >= 0;
        }

        /**
         * Apps that run without any visible window (closed to the system tray):
         * per program, its largest hidden, titled, unowned top-level window.
         */
        public static List<object> Background(bool withTray)
        {
            uint self = (uint)Process.GetCurrentProcess().Id;
            var visible = new HashSet<uint>();
            var best = new Dictionary<uint, KeyValuePair<IntPtr, int>>();
            Native.EnumWindowsProc cb = delegate (IntPtr h, IntPtr data)
            {
                uint pid; Native.GetWindowThreadProcessId(h, out pid);
                if (pid == self || pid == 0) return true;
                if (Native.GetWindow(h, 4) != IntPtr.Zero) return true; // owned
                if (Native.IsWindowVisible(h))
                {
                    int cloaked;
                    bool isCloaked = Native.DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0;
                    if (!isCloaked && Native.GetWindowTextLength(h) > 0) visible.Add(pid);
                    return true;
                }
                if (Native.GetWindowTextLength(h) == 0) return true;
                var cls = new StringBuilder(256); Native.GetClassName(h, cls, cls.Capacity);
                string c = cls.ToString();
                if (c == "ConsoleWindowClass" || c == "IME" || c == "MSCTFIME UI" || c.StartsWith("GDI+")) return true;
                Native.RECT rc; Native.GetWindowRect(h, out rc);
                int area = (rc.Right - rc.Left) * (rc.Bottom - rc.Top);
                if (rc.Right - rc.Left < 240 || rc.Bottom - rc.Top < 160) return true;
                KeyValuePair<IntPtr, int> seen;
                if (!best.TryGetValue(pid, out seen) || seen.Value < area) best[pid] = new KeyValuePair<IntPtr, int>(h, area);
                return true;
            };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
            // Programs whose other process shows a window are not in the background.
            var shownExes = new HashSet<string>();
            foreach (var pid in visible) shownExes.Add(Path.GetFileName(ExePath(pid)).ToLowerInvariant());
            var byExe = new Dictionary<string, Dictionary<string, object>>();
            foreach (var pair in best)
            {
                if (visible.Contains(pair.Key)) continue;
                var d = Describe(pair.Value.Key);
                string exe = ((string)d["exe"]).ToLowerInvariant();
                if (exe.Length == 0 || shownExes.Contains(exe) || exe == "explorer.exe" || exe == "textinputhost.exe" || exe == "shellexperiencehost.exe" || exe == "searchhost.exe" || exe == "startmenuexperiencehost.exe") continue;
                Dictionary<string, object> prev;
                if (byExe.TryGetValue(exe, out prev) && Convert.ToInt32(prev["width"]) * Convert.ToInt32(prev["height"]) >= pair.Value.Value) continue;
                byExe[exe] = d;
            }
            // Looking through the notification area takes a second or more; skip it when only the list matters.
            if (!withTray) return new List<object>(byExe.Values);
            var owners = Tray.WindowsByPid();
            var exeOf = new Dictionary<uint, string>();
            foreach (var pid in owners.Keys) exeOf[pid] = Path.GetFileName(ExePath(pid));
            foreach (var d in byExe.Values) d["tray"] = Tray.HasIcon((string)d["exe"], owners, exeOf);
            return new List<object>(byExe.Values);
        }

        /** Visible, titled, unowned windows of these processes. */
        public static IntPtr ShownWindowOf(HashSet<uint> pids)
        {
            IntPtr found = IntPtr.Zero; int bestArea = 0;
            Native.EnumWindowsProc cb = delegate (IntPtr h, IntPtr data)
            {
                if (!Native.IsWindowVisible(h) || Native.GetWindowTextLength(h) == 0 || Native.GetWindow(h, 4) != IntPtr.Zero) return true;
                uint pid; Native.GetWindowThreadProcessId(h, out pid);
                if (!pids.Contains(pid)) return true;
                int cloaked;
                if (Native.DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
                Native.RECT rc; Native.GetWindowRect(h, out rc);
                int area = (rc.Right - rc.Left) * (rc.Bottom - rc.Top);
                if (area > bestArea) { bestArea = area; found = h; }
                return true;
            };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
            return found;
        }

        public static Dictionary<string, object> Focus(IntPtr hwnd)
        {
            if (!Native.IsWindow(hwnd)) throw new Exception("window no longer exists");
            if (Native.IsIconic(hwnd)) { Native.ShowWindow(hwnd, 9); Thread.Sleep(150); }
            if (Native.GetForegroundWindow() != hwnd)
            {
                IntPtr fg = Native.GetForegroundWindow();
                uint pid;
                uint fgThread = Native.GetWindowThreadProcessId(fg, out pid);
                uint cur = Native.GetCurrentThreadId();
                bool attached = fgThread != 0 && fgThread != cur && Native.AttachThreadInput(cur, fgThread, true);
                try
                {
                    Native.BringWindowToTop(hwnd);
                    Native.SetForegroundWindow(hwnd);
                }
                finally { if (attached) Native.AttachThreadInput(cur, fgThread, false); }
                Thread.Sleep(60);
                if (Native.GetForegroundWindow() != hwnd)
                {
                    Native.SwitchToThisWindow(hwnd, true);
                    Thread.Sleep(120);
                }
                if (Native.GetForegroundWindow() != hwnd)
                {
                    // Holding Alt lifts the foreground lock; a no-op VK keeps the
                    // Alt release from opening the target's menu bar.
                    var inputs = new Native.INPUT[3];
                    var down = new Native.INPUT(); down.type = Native.INPUT_KEYBOARD; down.u.ki.wVk = 0x12; down.u.ki.dwExtraInfo = Native.Marker;
                    Native.SendInput(1, new[] { down }, Marshal.SizeOf(typeof(Native.INPUT)));
                    Native.SetForegroundWindow(hwnd);
                    var noop = new Native.INPUT(); noop.type = Native.INPUT_KEYBOARD; noop.u.ki.wVk = 0xFF; noop.u.ki.dwExtraInfo = Native.Marker;
                    var noopUp = noop; noopUp.u.ki.dwFlags = Native.KEYEVENTF_KEYUP;
                    var up = down; up.u.ki.dwFlags = Native.KEYEVENTF_KEYUP;
                    inputs[0] = noop; inputs[1] = noopUp; inputs[2] = up;
                    Native.SendInput(3, inputs, Marshal.SizeOf(typeof(Native.INPUT)));
                    Thread.Sleep(120);
                }
                if (Native.GetForegroundWindow() != hwnd)
                {
                    // Last resort: restoring a minimized window always activates it.
                    bool zoomed = Native.IsZoomed(hwnd);
                    Native.ShowWindow(hwnd, 6); // SW_MINIMIZE
                    Thread.Sleep(150);
                    Native.ShowWindow(hwnd, zoomed ? 3 : 9); // SW_MAXIMIZE / SW_RESTORE
                    Thread.Sleep(200);
                }
            }
            var d = Describe(hwnd);
            d["focused"] = Native.GetForegroundWindow() == hwnd;
            return d;
        }

        // A snapshot belongs to the window object: destroying/reusing an HWND (even
        // in the same process) does not transfer its properties to the replacement.
        const string Prefix = "DSH.ComputerUse.Layout.v2.";
        const int Card = 1, Minimized = 2, SW_SHOWNOACTIVATE = 4, SW_SHOWMINNOACTIVE = 7;
        const uint NOACTIVATE = 0x0010, NOOWNERZORDER = 0x0200;
        static readonly int Self = Process.GetCurrentProcess().Id;
        // A restarted helper can reuse a PID. EOF owns only cycles this instance saved.
        static readonly Dictionary<IntPtr, Guid> Active = new Dictionary<IntPtr, Guid>();
        static bool OwnerExited(int owner)
        {
            if (owner <= 0) return false;
            try { using (var p = Process.GetProcessById(owner)) return p.HasExited; }
            catch (ArgumentException) { return true; }
            catch (Exception) { return false; }
        }
        static readonly string[] Fields = { "owner", "pid", "kind", "cycle0", "cycle1", "cycle2", "cycle3", "left", "top", "right", "bottom", "ex", "key", "alpha", "layerFlags", "restoring" };
        // Serialize cooperating helpers, including an orphan sweep racing a new card.
        static readonly Mutex LayoutGate = new Mutex(false, @"Local\DSH.ComputerUse.Layout.v2");
        static T Locked<T>(Func<T> f)
        {
            try { if (!LayoutGate.WaitOne(5000)) throw new Exception("Host layout is busy"); }
            catch (AbandonedMutexException) { } // the former helper died holding the mutex
            try { return f(); } finally { LayoutGate.ReleaseMutex(); }
        }

        static int Field(IntPtr h, string name) { return Native.GetProp(h, Prefix + name).ToInt32(); }
        static void Put(IntPtr h, string name, int value)
        {
            if (!Native.SetProp(h, Prefix + name, new IntPtr(value))) throw new Exception("Cannot save host layout: " + name);
        }
        static void Clear(IntPtr h) { Active.Remove(h); foreach (string name in Fields) Native.RemoveProp(h, Prefix + name); }
        static bool SameProcess(IntPtr h, uint pid)
        {
            uint actual;
            return pid != 0 && Native.GetWindowThreadProcessId(h, out actual) != 0 && actual == pid;
        }
        static void RequireOwner(IntPtr h, uint pid, Guid cycle, int kind, int owner)
        {
            if (!SameProcess(h, pid) || Field(h, "owner") != owner || owner == 0 || Field(h, "pid") != unchecked((int)pid) || Field(h, "kind") != kind || Cycle(h) != cycle)
                throw new Exception("Original host layout ownership no longer matches");
        }
        static Guid Cycle(IntPtr h)
        {
            var bytes = new byte[16];
            for (int i = 0; i < 4; i++) BitConverter.GetBytes(Field(h, "cycle" + i)).CopyTo(bytes, 4 * i);
            return new Guid(bytes);
        }
        static Native.WINDOWPLACEMENT Placement(IntPtr h)
        {
            var wp = new Native.WINDOWPLACEMENT(); wp.length = Marshal.SizeOf(wp);
            if (!Native.GetWindowPlacement(h, ref wp)) throw new Exception("Cannot read host window placement");
            return wp;
        }
        static void Save(IntPtr h, uint pid, Guid cycle, int kind)
        {
            var rect = Placement(h).rcNormalPosition;
            uint key, flags; byte alpha;
            int ex = Native.GetWindowLong(h, -20);
            if (!Native.GetLayeredWindowAttributes(h, out key, out alpha, out flags) && kind == Card && (ex & 0x80000) != 0)
                throw new Exception("Cannot safely save layered host window");
            try {
                Put(h, "left", rect.Left); Put(h, "top", rect.Top); Put(h, "right", rect.Right); Put(h, "bottom", rect.Bottom);
                Put(h, "ex", ex); Put(h, "key", unchecked((int)key)); Put(h, "alpha", alpha); Put(h, "layerFlags", unchecked((int)flags));
                Put(h, "pid", unchecked((int)pid)); Put(h, "kind", kind);
                var bytes = cycle.ToByteArray();
                for (int i = 0; i < 4; i++) Put(h, "cycle" + i, BitConverter.ToInt32(bytes, 4 * i));
                Put(h, "owner", Self); // commit before touching visibility, placement or style
                Active[h] = cycle;
            } catch { Clear(h); throw; }
        }
        static void Place(IntPtr h, Native.WINDOWPLACEMENT wp, bool stayMinimized)
        {
            wp.flags = 0; // no async placement or restore-to-maximized
            wp.showCmd = stayMinimized ? SW_SHOWMINNOACTIVE : SW_SHOWNOACTIVATE;
            if (!Native.SetWindowPlacement(h, ref wp)) throw new Exception("Cannot set nonactivating host window placement");
        }

        // Private helper protocol, not an additional agent tool or generic window_cmd op.
        public static object Layout(Dictionary<string, object> r, string action)
        {
            IntPtr h = new IntPtr(Convert.ToInt64(r["hwnd"])); uint pid = Convert.ToUInt32(r["pid"]);
            Guid cycle = Guid.ParseExact(Args.Str(r, "cycle", ""), "D");
            string mode = Args.Str(r, "mode", ""); int kind = mode == "card" ? Card : mode == "minimize" ? Minimized : 0;
            if (cycle == Guid.Empty || kind == 0) throw new Exception("Invalid host layout");
            return Locked<object>(delegate {
                if (!SameProcess(h, pid)) throw new Exception("Host window no longer belongs to the original process");
                if (action != "apply") {
                    int owner = Field(h, "owner"); Guid active;
                    if (!(owner == Self && Active.TryGetValue(h, out active) && active == cycle) && !(action == "restore" && OwnerExited(owner)))
                        throw new Exception("Layout belongs to a different helper instance");
                    RequireOwner(h, pid, cycle, kind, owner);
                    if (action == "restore") Restore(h, pid, cycle, kind, owner, true);
                    else if (kind == Card && CardLayer.Hwnd == h && Field(h, "restoring") == 0) CardLayer.SetOpacity(Args.Int(r, "opacity", 100));
                    else throw new Exception("Card is no longer active");
                    return true;
                }
                if (!Native.IsWindowVisible(h) || Native.IsIconic(h)) throw new Exception("Host is not shown");
                if (Args.Bool(r, "reopened", false)) {
                    RequireOwner(h, pid, cycle, Minimized, Self);
                    if (kind != Card || Field(h, "restoring") != 0) throw new Exception("Invalid card transition");
                    Clear(h); // user has already undone minimization; snapshot the reopened layout
                }
                if (Field(h, "owner") != 0 || Native.GetProp(h, "DSH.ComputerUse.Card.v1.owner") != IntPtr.Zero)
                    throw new Exception("Host window already has a layout owner");
                if (kind == Card && CardLayer.Hwnd != IntPtr.Zero) throw new Exception("A host card is already attached");
                Save(h, pid, cycle, kind);
                try {
                    RequireOwner(h, pid, cycle, kind, Self);
                    if (kind == Minimized) {
                        Native.ShowWindow(h, SW_SHOWMINNOACTIVE);
                        if (!Native.IsIconic(h) && Native.IsWindowVisible(h)) throw new Exception("Minimization not confirmed");
                    } else {
                        if (Native.IsZoomed(h)) Place(h, Placement(h), false);
                        RequireOwner(h, pid, cycle, kind, Self);
                        CardLayer.Attach(h, delegate { return SameProcess(h, pid) && Field(h, "owner") == Self && Field(h, "kind") == Card && Cycle(h) == cycle; });
                        CardLayer.SetOpacity(Args.Int(r, "opacity", 100));
                        int x = Args.Int(r, "x", 0), y = Args.Int(r, "y", 0), w = Args.Int(r, "width", 0), height = Args.Int(r, "height", 0);
                        if (!Native.SetWindowPos(h, new IntPtr(-1), x, y, w, height, NOACTIVATE | NOOWNERZORDER)) throw new Exception("Cannot place host card");
                        Native.RECT rc;
                        if (!Native.GetWindowRect(h, out rc) || !Native.IsWindowVisible(h) || Native.IsIconic(h) || Native.IsZoomed(h)) throw new Exception("Host card not shown normally");
                        // Respect Electron's minimum size; anchor the actual card bottom-right.
                        if ((rc.Right != x + w || rc.Bottom != y + height) && !Native.SetWindowPos(h, new IntPtr(-1), x + w - (rc.Right - rc.Left), y + height - (rc.Bottom - rc.Top), 0, 0, 1 | NOACTIVATE | NOOWNERZORDER)) throw new Exception("Cannot anchor host card");
                    }
                    RequireOwner(h, pid, cycle, kind, Self);
                } catch {
                    Restore(h, pid, cycle, kind, Self); // unwind a known local partial change before replying
                    throw;
                }
                return new { hwnd = h.ToInt64(), pid = (long)pid, cycle = cycle.ToString("D"), mode = mode };
            });
        }

        static void Restore(IntPtr h, uint pid, Guid cycle, int kind, int owner, bool observeTray = false)
        {
            RequireOwner(h, pid, cycle, kind, owner);
            if (Field(h, "restoring") != 0) throw new Exception("Interrupted host layout restoration: outcome unknown, not replayed");
            Put(h, "restoring", 1);
            bool stayMinimized = kind == Card && Native.IsIconic(h);
            bool shown = Native.IsWindowVisible(h);
            if (kind == Card) {
                if (owner == Self && CardLayer.Hwnd == h) CardLayer.Detach();
                int ex = Field(h, "ex"); uint flags = unchecked((uint)Field(h, "layerFlags"));
                Native.SetWindowLong(h, -20, ex);
                if ((ex & 0x80000) != 0 && flags != 0 && !Native.SetLayeredWindowAttributes(h, unchecked((uint)Field(h, "key")), (byte)Field(h, "alpha"), flags)) throw new Exception("Cannot restore host opacity");
                if (!Native.SetWindowPos(h, new IntPtr((ex & 8) != 0 ? -1 : -2), 0, 0, 0, 0, 3 | NOACTIVATE | NOOWNERZORDER)) throw new Exception("Cannot restore host z-order");
                if (((Native.GetWindowLong(h, -20) ^ ex) & 0x80008) != 0) throw new Exception("Restored host layered/topmost style not confirmed");
                if ((ex & 0x80000) != 0 && flags != 0) {
                    uint key, restoredFlags; byte alpha;
                    if (!Native.GetLayeredWindowAttributes(h, out key, out alpha, out restoredFlags) || flags != restoredFlags
                        || ((flags & 2) != 0 && alpha != (byte)Field(h, "alpha")) || ((flags & 1) != 0 && key != unchecked((uint)Field(h, "key"))))
                        throw new Exception("Restored host opacity not confirmed");
                }
            }
            // A reopened minimized window, or a card the person maximized, needs no placement change.
            if (!shown || (kind == Card ? !Native.IsZoomed(h) : Native.IsIconic(h))) {
                RequireOwner(h, pid, cycle, kind, owner);
                var wp = Placement(h);
                wp.rcNormalPosition = new Native.RECT { Left = Field(h, "left"), Top = Field(h, "top"), Right = Field(h, "right"), Bottom = Field(h, "bottom") };
                Place(h, wp, stayMinimized);
            }
            if (kind == Card && observeTray) Thread.Sleep(1200); // bounded observation inside this transaction, not a queued restore
            RequireOwner(h, pid, cycle, kind, owner);
            if (!Native.IsWindowVisible(h) && !stayMinimized) {
                // Placement may make Electron hide to tray. The original HWND still carries
                // our complete receipt. Show it once without moving, reordering or activating.
                if (!Native.SetWindowPos(h, IntPtr.Zero, 0, 0, 0, 0, 0x0047 | NOACTIVATE | NOOWNERZORDER)) throw new Exception("Cannot show restored host; check the taskbar/tray");
                RequireOwner(h, pid, cycle, kind, owner);
            }
            if (!Native.IsWindowVisible(h) || (!stayMinimized && Native.IsIconic(h)))
                throw new Exception("Host is still hidden or minimized after layout restoration; check the host in the taskbar/tray");
            Clear(h);
        }

        public static void RecoverCards(bool own)
        {
            if (own && Active.Count == 0) return;
            Locked<object>(delegate {
                Native.EnumWindowsProc cb = delegate(IntPtr h, IntPtr unused) {
                    int owner = Field(h, "owner");
                    if (owner == 0 || (own ? owner != Self : owner == Self)) return true;
                    Guid active;
                    if (own ? !Active.TryGetValue(h, out active) || active != Cycle(h) : !OwnerExited(owner)) return true;
                    try { Restore(h, unchecked((uint)Field(h, "pid")), Cycle(h), Field(h, "kind"), owner); }
                    catch (Exception ex) { Console.Error.WriteLine("Recover host layout " + h + ": " + ex.Message); }
                    return true;
                };
                Native.EnumWindows(cb, IntPtr.Zero); GC.KeepAlive(cb);
                return null;
            });
        }

        public static object Command(IntPtr hwnd, string op)
        {
            if (!Native.IsWindow(hwnd)) throw new Exception("window no longer exists");
            switch (op)
            {
                case "minimize": Native.ShowWindow(hwnd, 6); break;
                case "maximize": Native.ShowWindow(hwnd, 3); break;
                case "restore": Native.ShowWindow(hwnd, 9); break;
                case "close": Native.PostMessage(hwnd, 0x0010, IntPtr.Zero, IntPtr.Zero); break;
                default: throw new Exception("unknown window op: " + op);
            }
            Thread.Sleep(150);
            return Describe(hwnd);
        }
    }

    /**
     * Bring a program that lives in the system tray back the way the user
     * would: click its notification-area icon (opening the "show hidden icons"
     * overflow first). Launching it again would start a second instance (QQ
     * shows a second login), and showing its hidden window directly leaves
     * Electron / Qt apps frozen.
     */
    internal static class Tray
    {
        [StructLayout(LayoutKind.Sequential)]
        struct NOTIFYICONIDENTIFIER { public int cbSize; public IntPtr hWnd; public uint uID; public Guid guidItem; }
        [DllImport("shell32.dll")] static extern int Shell_NotifyIconGetRect(ref NOTIFYICONIDENTIFIER id, out Native.RECT rect);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);

        static bool IconRect(IntPtr hwnd, uint id, out Rectangle rect)
        {
            var n = new NOTIFYICONIDENTIFIER(); n.cbSize = Marshal.SizeOf(typeof(NOTIFYICONIDENTIFIER)); n.hWnd = hwnd; n.uID = id;
            Native.RECT rc;
            bool ok = Shell_NotifyIconGetRect(ref n, out rc) == 0 && rc.Right > rc.Left;
            rect = ok ? new Rectangle(rc.Left, rc.Top, rc.Right - rc.Left, rc.Bottom - rc.Top) : Rectangle.Empty;
            return ok;
        }

        /** Top-level and message-only windows per process: tray icons are registered on one of them. */
        public static Dictionary<uint, List<IntPtr>> WindowsByPid()
        {
            var map = new Dictionary<uint, List<IntPtr>>();
            Action<IntPtr> add = delegate (IntPtr h)
            {
                uint pid; Native.GetWindowThreadProcessId(h, out pid);
                List<IntPtr> list;
                if (!map.TryGetValue(pid, out list)) map[pid] = list = new List<IntPtr>();
                list.Add(h);
            };
            Native.EnumWindowsProc cb = delegate (IntPtr h, IntPtr data) { add(h); return true; };
            Native.EnumWindows(cb, IntPtr.Zero);
            GC.KeepAlive(cb);
            IntPtr m = IntPtr.Zero;
            while ((m = FindWindowEx(new IntPtr(-3), m, null, null)) != IntPtr.Zero) add(m); // HWND_MESSAGE
            return map;
        }

        /** The icon's owner window and id. */
        static bool Find(HashSet<uint> pids, Dictionary<uint, List<IntPtr>> byPid, out IntPtr owner, out uint id)
        {
            var windows = new List<IntPtr>();
            foreach (var pid in pids) { List<IntPtr> list; if (byPid.TryGetValue(pid, out list)) windows.AddRange(list); }
            foreach (var h in windows)
            {
                // Icon ids are small; scan further only on windows that look like tray hosts.
                var cls = new StringBuilder(256); Native.GetClassName(h, cls, cls.Capacity);
                string c = cls.ToString().ToLowerInvariant();
                uint ids = c.Contains("tray") || c.Contains("notify") || c.Contains("icon") ? 128u : 16u;
                for (uint i = 0; i < ids; i++)
                {
                    Rectangle r;
                    if (IconRect(h, i, out r)) { owner = h; id = i; return true; }
                }
            }
            owner = IntPtr.Zero; id = 0;
            return false;
        }

        public static bool HasIcon(string exe, Dictionary<uint, List<IntPtr>> byPid, Dictionary<uint, string> exeOf)
        {
            // Process.GetProcessesByName is slow; the processes owning windows are enough here.
            var pids = new HashSet<uint>();
            foreach (var pair in exeOf)
                if (string.Equals(pair.Value, exe, StringComparison.OrdinalIgnoreCase)) pids.Add(pair.Key);
            IntPtr owner; uint id;
            return pids.Count > 0 && Find(pids, byPid, out owner, out id);
        }

        static HashSet<uint> Pids(string exe)
        {
            var pids = new HashSet<uint>();
            foreach (var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(exe))) { pids.Add((uint)p.Id); p.Dispose(); }
            return pids;
        }

        /** The taskbar's "show hidden icons" button. */
        static Rectangle Chevron()
        {
            Rectangle found = Rectangle.Empty;
            var worker = new Thread(delegate ()
            {
                try
                {
                    var tray = AutomationElement.RootElement.FindFirst(TreeScope.Children, new PropertyCondition(AutomationElement.ClassNameProperty, "Shell_TrayWnd"));
                    if (tray == null) return;
                    var buttons = tray.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button));
                    AutomationElement pick = null;
                    foreach (AutomationElement b in buttons)
                    {
                        string name = b.Current.Name ?? "";
                        if (name.Contains("隐藏的图标") || name.ToLowerInvariant().Contains("hidden icons") || b.Current.ClassName == "NotifyIconOverflowButton") { pick = b; break; }
                    }
                    if (pick == null)
                        foreach (AutomationElement b in buttons)
                            if (b.Current.ClassName == "SystemTray.NormalButton") { pick = b; break; }
                    if (pick == null) return;
                    var r = pick.Current.BoundingRectangle;
                    found = new Rectangle((int)r.X, (int)r.Y, (int)r.Width, (int)r.Height);
                }
                catch (Exception) { }
            });
            worker.IsBackground = true;
            worker.SetApartmentState(ApartmentState.MTA);
            worker.Start();
            worker.Join(4000);
            return found;
        }

        static void Click(Rectangle r, int count)
        {
            var d = new Dictionary<string, object>();
            d["x"] = r.X + r.Width / 2; d["y"] = r.Y + r.Height / 2; d["count"] = count;
            using (new PassThrough()) Input.Click(d);
        }

        static IntPtr WaitShown(HashSet<uint> pids, int ms)
        {
            var until = DateTime.UtcNow.AddMilliseconds(ms);
            do
            {
                IntPtr h = Windows.ShownWindowOf(pids);
                if (h != IntPtr.Zero) return h;
                Thread.Sleep(120);
            } while (DateTime.UtcNow < until);
            return IntPtr.Zero;
        }

        public static object Restore(string exe)
        {
            var result = new Dictionary<string, object>();
            var pids = Pids(exe);
            result["running"] = pids.Count > 0;
            IntPtr owner; uint id;
            if (pids.Count == 0 || !Find(pids, WindowsByPid(), out owner, out id)) { result["icon"] = false; return result; }
            result["icon"] = true;
            Rectangle icon; IconRect(owner, id, out icon);
            // An icon in the overflow reports the chevron's rectangle until the overflow is open.
            Rectangle chevron = Chevron();
            if (!chevron.IsEmpty && Math.Abs(chevron.X - icon.X) <= 2 && Math.Abs(chevron.Y - icon.Y) <= 2)
            {
                Click(chevron, 1);
                Thread.Sleep(450);
                IconRect(owner, id, out icon);
                result["overflow"] = true;
            }
            Click(icon, 1);
            IntPtr shown = WaitShown(pids, 1500);
            if (shown == IntPtr.Zero)
            {
                // Some apps restore on a double click only.
                Rectangle again;
                if (IconRect(owner, id, out again) && !(Math.Abs(chevron.X - again.X) <= 2 && Math.Abs(chevron.Y - again.Y) <= 2)) Click(again, 2);
                shown = WaitShown(pids, 1500);
            }
            if (shown != IntPtr.Zero) { result["window"] = Windows.Focus(shown); }
            return result;
        }
    }

    internal static class Apps
    {
        [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)]
        static extern int AssocQueryString(uint flags, uint str, string association, string verb, StringBuilder output, ref uint length);

        public static object OpenUrl(string value)
        {
            Uri url;
            if (!Uri.TryCreate(value, UriKind.Absolute, out url) || (url.Scheme != "http" && url.Scheme != "https"))
                throw new Exception("Expected an HTTP(S) URL");
            const uint executable = 2;
            var path = new StringBuilder(32768);
            uint length = (uint)path.Capacity;
            if (AssocQueryString(0, executable, url.Scheme, "open", path, ref length) != 0)
                throw new Exception("Could not resolve the default browser for " + url.Scheme);
            string exe = Path.GetFileName(path.ToString()).ToLowerInvariant();
            string flag;
            switch (exe)
            {
                case "chrome.exe": case "msedge.exe": case "brave.exe": case "vivaldi.exe": case "chromium.exe":
                    flag = "--new-window"; break;
                case "firefox.exe": flag = "-new-window"; break;
                default: throw new Exception("Cannot safely open a new window in the default browser (" + exe + ")");
            }
            string escapedUrl = url.AbsoluteUri.Replace("\"", "%22").Replace("\\", "%5C");
            using (var process = Process.Start(new ProcessStartInfo(path.ToString(), flag + " \"" + escapedUrl + "\"") { UseShellExecute = false })) { }
            return new Dictionary<string, object> { { "exe", exe } };
        }
        static List<KeyValuePair<string, string>> cache;
        static DateTime cachedAt;
        static readonly object Gate = new object();

        /// <summary>
        /// Listing the Start menu takes about two seconds the first time. Do it
        /// while the model is still thinking, not inside its first open_application.
        /// </summary>
        public static void Warm()
        {
            var worker = new Thread(delegate () { try { Windows.List(); } catch (Exception) { } try { All(); } catch (Exception) { } });
            worker.IsBackground = true;
            worker.SetApartmentState(ApartmentState.STA);
            worker.Start();
        }

        static List<KeyValuePair<string, string>> All()
        {
            lock (Gate) { return Load(); }
        }

        static void AddIfNew(List<KeyValuePair<string, string>> list, HashSet<string> seen, string name, string id)
        {
            if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(id)) return;
            string key = name.Trim().ToLowerInvariant() + "\u0000" + id.Trim().ToLowerInvariant();
            if (seen.Add(key)) list.Add(new KeyValuePair<string, string>(name.Trim(), id.Trim()));
        }

        static string ExtractExePath(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string s = raw.Trim();
            if (s.StartsWith("\""))
            {
                int end = s.IndexOf('"', 1);
                if (end > 1) s = s.Substring(1, end - 1);
            }
            else
            {
                int comma = s.IndexOf(',');
                if (comma > 0) s = s.Substring(0, comma);
            }
            s = s.Trim();
            if (!s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return "";
            return File.Exists(s) ? s : "";
        }

        static void ScanStartFolder(string dir, int depth, List<KeyValuePair<string, string>> list, HashSet<string> seen)
        {
            if (depth > 3 || string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
            try
            {
                foreach (var f in Directory.GetFiles(dir, "*.lnk"))
                {
                    string name = Path.GetFileNameWithoutExtension(f);
                    if (name.IndexOf("uninstall", StringComparison.OrdinalIgnoreCase) >= 0 || name.IndexOf("卸载", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                    AddIfNew(list, seen, name, "lnk:" + f);
                }
                foreach (var sub in Directory.GetDirectories(dir))
                    ScanStartFolder(sub, depth + 1, list, seen);
            }
            catch (Exception) { }
        }

        static void ScanRegistryApps(List<KeyValuePair<string, string>> list, HashSet<string> seen)
        {
            var roots = new RegistryKey[] { Registry.CurrentUser, Registry.LocalMachine };
            foreach (var root in roots)
            {
                // 1. App Paths (e.g. WeChat.exe, chrome.exe, code.exe)
                try
                {
                    using (var ap = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths"))
                    {
                        if (ap != null)
                        {
                            foreach (var subName in ap.GetSubKeyNames())
                            {
                                try
                                {
                                    using (var sub = ap.OpenSubKey(subName))
                                    {
                                        if (sub == null) continue;
                                        string exe = ExtractExePath(Convert.ToString(sub.GetValue(null)) ?? "");
                                        if (exe.Length > 0) AddIfNew(list, seen, Path.GetFileNameWithoutExtension(subName), "exe:" + exe);
                                    }
                                }
                                catch (Exception) { }
                            }
                        }
                    }
                }
                catch (Exception) { }

                // 2. Uninstall table DisplayName + DisplayIcon (.exe)
                var uninstallPaths = new string[] {
                    @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
                    @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
                };
                foreach (var upath in uninstallPaths)
                {
                    try
                    {
                        using (var uk = root.OpenSubKey(upath))
                        {
                            if (uk == null) continue;
                            foreach (var subName in uk.GetSubKeyNames())
                            {
                                try
                                {
                                    using (var sub = uk.OpenSubKey(subName))
                                    {
                                        if (sub == null) continue;
                                        string displayName = Convert.ToString(sub.GetValue("DisplayName")) ?? "";
                                        if (displayName.Length == 0) continue;
                                        string iconExe = ExtractExePath(Convert.ToString(sub.GetValue("DisplayIcon")) ?? "");
                                        if (iconExe.Length == 0) continue;
                                        if (iconExe.IndexOf("unins", StringComparison.OrdinalIgnoreCase) >= 0 || iconExe.IndexOf("setup", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                                        AddIfNew(list, seen, displayName, "exe:" + iconExe);
                                    }
                                }
                                catch (Exception) { }
                            }
                        }
                    }
                    catch (Exception) { }
                }
            }
        }

        static List<KeyValuePair<string, string>> Load()
        {
            if (cache != null && (DateTime.UtcNow - cachedAt).TotalSeconds < 600) return cache;
            var list = new List<KeyValuePair<string, string>>();
            var seen = new HashSet<string>();
            Type t = Type.GetTypeFromProgID("Shell.Application");
            dynamic shell = Activator.CreateInstance(t);
            try
            {
                dynamic folder = shell.NameSpace("shell:AppsFolder");
                foreach (dynamic item in folder.Items())
                {
                    string name = item.Name; string path = item.Path;
                    AddIfNew(list, seen, name, path);
                }
            }
            finally { Marshal.FinalReleaseComObject(shell); }
            // Desktop & Start Menu shortcuts: portable and classic apps often only live there.
            foreach (var folder in new[] {
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory),
                Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms),
            })
            {
                ScanStartFolder(folder, 0, list, seen);
            }
            // Registry App Paths & Uninstall executable locations.
            ScanRegistryApps(list, seen);
            cache = list; cachedAt = DateTime.UtcNow;
            return list;
        }

        public static List<object> Search(string query, int limit)
        {
            string q = query.Trim().ToLowerInvariant();
            var scored = new List<KeyValuePair<int, KeyValuePair<string, string>>>();
            foreach (var app in All())
            {
                string n = app.Key.ToLowerInvariant();
                int score = n == q ? 0 : n.StartsWith(q) ? 1 : n.Contains(q) ? 2 : (q.Length > 0 && q.Contains(n)) ? 3 : app.Value.ToLowerInvariant().Contains(q) ? 4 : -1;
                if (q.Length == 0) score = 5;
                if (score >= 0) scored.Add(new KeyValuePair<int, KeyValuePair<string, string>>(score * 1000 + Math.Min(n.Length, 999), app));
            }
            scored.Sort(delegate (KeyValuePair<int, KeyValuePair<string, string>> a, KeyValuePair<int, KeyValuePair<string, string>> b) { return a.Key.CompareTo(b.Key); });
            var result = new List<object>();
            for (int i = 0; i < scored.Count && i < limit; i++)
            {
                var d = new Dictionary<string, object>();
                d["name"] = scored[i].Value.Key; d["id"] = scored[i].Value.Value;
                result.Add(d);
            }
            return result;
        }

        public static object Launch(Dictionary<string, object> r)
        {
            string appId = Args.Str(r, "appId", "");
            string target = Args.Str(r, "target", "");
            string args = Args.Str(r, "args", "");
            ProcessStartInfo psi;
            if (appId.StartsWith("lnk:")) psi = new ProcessStartInfo(appId.Substring(4));
            else if (appId.StartsWith("exe:")) psi = new ProcessStartInfo(appId.Substring(4));
            else if (appId.Length > 0) psi = new ProcessStartInfo("explorer.exe", "shell:AppsFolder\\" + appId);
            else { psi = new ProcessStartInfo(target); if (args.Length > 0) psi.Arguments = args; }
            psi.UseShellExecute = true;
            using (var p = Process.Start(psi)) { }
            return null;
        }
    }

}
