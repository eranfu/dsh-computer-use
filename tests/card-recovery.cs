// Integration fixture: only manipulates its own scratch WinForms window.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using DshComputerUse;

internal static class CardRecoveryTest
{
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static readonly string Cycle = Guid.NewGuid().ToString("D");
    static byte originalAlpha;
    static uint originalKey, originalLayerFlags;
    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "--helper")
            return (int)typeof(DshComputerUse.Native).Assembly.GetType("DshComputerUse.Program").GetMethod("Main", BindingFlags.Static | BindingFlags.NonPublic).Invoke(null, new object[] { new string[0] });
        using (var frame = new Bitmap(7, 5, PixelFormat.Format32bppRgb))
        {
            Check(!MagCapture.HasVisiblePixels(frame), "a black magnifier frame is unusable");
            frame.SetPixel(6, 4, Color.FromArgb(3, 2, 1));
            Check(!MagCapture.HasVisiblePixels(frame), "black-level noise is ignored");
            frame.SetPixel(6, 4, Color.FromArgb(0, 0, 4));
            Check(MagCapture.HasVisiblePixels(frame), "a dark frame with visible content is usable");
        }
        Form form = null, sentinel = null;
        int targetActivations = 0;
        bool interactiveFixture = args.Length == 0;
        var ready = new ManualResetEvent(false);
        var ui = new Thread(delegate() {
            Native.SetProcessDPIAware();
            form = new Form { Text = "DSH card recovery test", Left = 100, Top = 100, Width = 800, Height = 600, StartPosition = FormStartPosition.Manual };
            form.Activated += delegate { Interlocked.Increment(ref targetActivations); };
            form.Shown += delegate {
                if (interactiveFixture) {
                    sentinel = new Form { Text = "DSH recovery foreground witness", Width = 320, Height = 160 };
                    sentinel.Show();
                }
                ready.Set();
            };
            Application.Run(form);
        });
        ui.SetApartmentState(ApartmentState.STA); ui.Start(); ready.WaitOne();
        Process helper = null;
        try
        {
            IntPtr hwnd = (IntPtr)form.Invoke(new Func<IntPtr>(delegate { return form.Handle; }));
            if (args.Length > 0 && args[0] == "--window") {
                Console.WriteLine(Json.Serialize(new { hwnd = hwnd.ToInt64(), pid = Process.GetCurrentProcess().Id }));
                while (Console.ReadLine() != null) Console.WriteLine(Json.Serialize(new { placement = Placement(hwnd), ex = Native.GetWindowLong(hwnd, -20), iconic = Native.IsIconic(hwnd), visible = Native.IsWindowVisible(hwnd) }));
                return 0;
            }
            Check(interactiveFixture && sentinel != null, "expected a dedicated interactive Windows desktop");
            IntPtr witness = (IntPtr)form.Invoke(new Func<IntPtr>(delegate { return sentinel.Handle; }));
            Action armWitness = delegate {
                form.Invoke(new Action(delegate {
                    IntPtr front = Native.GetForegroundWindow();
                    Check(front == hwnd || front == witness, "foreground not owned by fixture; cannot qualify this run");
                    sentinel.Activate();
                    Check(Native.GetForegroundWindow() == witness, "foreground witness did not activate");
                    Interlocked.Exchange(ref targetActivations, 0);
                }));
            };
            Action<string> assertWitness = delegate(string label) {
                form.Invoke(new Action(delegate {
                    Check(Native.GetForegroundWindow() == witness, label + ": foreground witness changed");
                    Check(Interlocked.CompareExchange(ref targetActivations, 0, 0) == 0, label + ": target activated during recovery");
                }));
            };
            for (int scenario = 0; scenario < 4; scenario++) {
            int setting = scenario;
            form.Invoke(new Action(delegate {
                form.WindowState = FormWindowState.Normal;
                form.TopMost = setting == 1;
                form.Opacity = setting == 2 ? 0.9 : 1;
                if (setting == 3) form.WindowState = FormWindowState.Maximized;
            }));
            var before = Placement(hwnd);
            int ex = Native.GetWindowLong(hwnd, -20);
            Native.GetLayeredWindowAttributes(hwnd, out originalKey, out originalAlpha, out originalLayerFlags);
            helper = Start();
            Call(helper, "window_card", hwnd);
            Check((Native.GetWindowLong(hwnd, -20) & 0x80000) != 0, "card becomes layered");
            using (var other = Start()) {
                Check(Native.GetWindowLong(hwnd, -20) != ex || Json.Serialize(Placement(hwnd)) != Json.Serialize(before), "live helper's card remains active");
                other.StandardInput.Close(); other.WaitForExit();
            }
            armWitness();
            helper.Kill(); helper.WaitForExit(); helper.Dispose();
            helper = Start();
            Call(helper, "window_recover", hwnd);
            AssertRestored(hwnd, before, ex, "replacement helper");
            assertWitness("replacement helper");
            Call(helper, "window_card", hwnd);
            // A second claim or stale cycle must not consume the original snapshot.
            Call(helper, "window_card", hwnd, false);
            Call(helper, "window_uncard", hwnd, false, Guid.NewGuid().ToString("D"));
            armWitness();
            Call(helper, "window_uncard", hwnd);
            AssertRestored(hwnd, before, ex, "acknowledged cycle");
            assertWitness("acknowledged cycle");
            Call(helper, "window_card", hwnd);
            armWitness();
            helper.StandardInput.Close(); helper.WaitForExit();
            AssertRestored(hwnd, before, ex, "stdin EOF");
            assertWitness("stdin EOF");
            helper.Dispose(); helper = null;
            }
            // pet and minimize share the same owned native minimize operation.
            // Test the recovery half directly; TypeScript tests cover whether
            // HelperClient initiates it before receiving an acknowledgement.
            form.Invoke(new Action(delegate { form.WindowState = FormWindowState.Normal; form.Opacity = 1; form.TopMost = false; }));
            var original = Placement(hwnd);
            int normalStyle = Native.GetWindowLong(hwnd, -20);
            Native.GetLayeredWindowAttributes(hwnd, out originalKey, out originalAlpha, out originalLayerFlags);
            helper = Start();
            armWitness();
            Call(helper, "window_cmd", hwnd, true, Guid.NewGuid().ToString("D"), "minimize");
            Check(Native.IsIconic(hwnd), "fixture was not minimized before the simulated crash");
            assertWitness("owned minimize");
            helper.Kill(); helper.WaitForExit(); helper.Dispose(); helper = null;
            helper = Start();
            Check(Native.IsIconic(hwnd), "starting an unrelated helper must not restore a minimized window");
            assertWitness("replacement startup alone");
            Call(helper, "window_recover", hwnd); // normally issued by HelperClient for its layout-owning child
            AssertRestored(hwnd, original, normalStyle, "orphaned minimized window");
            assertWitness("orphaned minimized window");
            helper.StandardInput.Close(); helper.WaitForExit(); helper.Dispose(); helper = null;
            Console.WriteLine("PASS: card and owned minimize recovery without foreground takeover");
            return 0;
        }
        catch (Exception e) { Console.Error.WriteLine(e); return 1; }
        finally
        {
            if (helper != null) { if (!helper.HasExited) helper.Kill(); helper.Dispose(); }
            form.BeginInvoke(new Action(delegate { form.Close(); })); ui.Join();
        }
    }
    static Native.WINDOWPLACEMENT Placement(IntPtr hwnd)
    {
        var wp = new Native.WINDOWPLACEMENT(); wp.length = Marshal.SizeOf(wp);
        Native.GetWindowPlacement(hwnd, ref wp); return wp;
    }
    static void AssertRestored(IntPtr hwnd, Native.WINDOWPLACEMENT before, int ex, string label)
    {
        var after = Placement(hwnd);
        Check(Native.GetWindowLong(hwnd, -20) == ex, label + ": original opacity/layered/topmost styles restored");
        if ((ex & 0x80000) != 0 && originalLayerFlags != 0) {
            uint key, flags; byte alpha;
            Check(Native.GetLayeredWindowAttributes(hwnd, out key, out alpha, out flags) && key == originalKey && flags == originalLayerFlags && alpha == originalAlpha, label + ": original layered alpha restored");
        }
        Check(Native.IsWindowVisible(hwnd) && !Native.IsIconic(hwnd), label + ": visible");
        Check(Json.Serialize(after.rcNormalPosition) == Json.Serialize(before.rcNormalPosition), label + ": original normal rectangle restored (not forced maximization)");
    }
    static void Check(bool ok, string message) { if (!ok) throw new Exception("FAIL: " + message); }
    static Process Start()
    {
        var p = Process.Start(new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, "--helper") {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true
        });
        p.StandardOutput.ReadLine(); return p;
    }
    static void Call(Process p, string cmd, IntPtr hwnd, bool expected = true, string cycle = null, string mode = "card")
    {
        p.StandardInput.WriteLine(Json.Serialize(new { id = 1, cmd = cmd, hwnd = hwnd.ToInt64(), pid = Process.GetCurrentProcess().Id, cycle = cycle ?? Cycle, mode = mode, op = cmd == "window_cmd" ? "minimize" : null, x = 200, y = 200, width = 400, height = 300, opacity = 80 }));
        p.StandardInput.Flush();
        var reply = p.StandardOutput.ReadLine();
        Check(reply != null && reply.Contains(expected ? "\"ok\":true" : "\"ok\":false"), "helper response: " + reply);
    }
}
