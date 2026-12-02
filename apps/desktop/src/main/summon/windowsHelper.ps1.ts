/**
 * The PowerShell helper's script on Windows (FrontWindow.ts runs it, one process kept up while the
 * eye is on). Each line in is one question, each line out its JSON answer:
 * - `front <pid>`: the topmost real window not belonging to that process (Mates), in real pixels;
 * - `read <hwnd>`: that window's text and controls through UI Automation (ScreenText.ts), within
 *   READ_BUDGET_MS, skipping what's off screen and never reading a password field's value.
 * The C# is compiled once when the helper starts (Add-Type), so each question is quick.
 */

export const READ_BUDGET_MS = 800;
/** Enough controls to point at anything on a busy page, small enough for the mate to read. */
export const READ_MAX_ITEMS = 300;

export const WINDOWS_HELPER = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class MatesFront {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  static readonly string[] Shell = { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd" };
  public static void Aware() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {} }
  public static string Front(uint skip) {
    string found = null;
    EnumWindows((h, p) => {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int ex = GetWindowLong(h, -20);
      if ((ex & 0x80) != 0 || (ex & 0x08000000) != 0) return true;
      int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == skip) return true;
      var cls = new StringBuilder(256); GetClassName(h, cls, 256);
      if (Array.IndexOf(Shell, cls.ToString()) >= 0) return true;
      RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) return true;
      if (r.R - r.L < 80 || r.B - r.T < 80) return true;
      var title = new StringBuilder(512); GetWindowText(h, title, 512);
      found = pid + "\t" + r.L + "\t" + r.T + "\t" + (r.R - r.L) + "\t" + (r.B - r.T) + "\t" + h.ToInt64() + "\t" + title.ToString().Replace("\t", " ");
      return false;
    }, IntPtr.Zero);
    return found;
  }
}
'@
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Windows.Automation;
public static class MatesRead {
  static readonly HashSet<string> Skip = new HashSet<string> { "pane", "window", "titlebar", "scrollbar", "thumb", "separator", "toolbar", "menubar", "statusbar", "group", "custom" };
  static string Json(string s) {
    var b = new StringBuilder("\"");
    foreach (var c in s ?? "") {
      if (c == '"') b.Append("\\\"");
      else if (c == '\\') b.Append("\\\\");
      else if (c == '\n') b.Append("\\n");
      else if (c < 32) b.Append(' ');
      else b.Append(c);
    }
    return b.Append('"').ToString();
  }
  static string Clip(string s, int n) {
    if (string.IsNullOrEmpty(s)) return "";
    s = s.Trim();
    return s.Length > n ? s.Substring(0, n) : s;
  }
  static string TextOf(AutomationElement element, bool selection) {
    object found;
    if (!element.TryGetCurrentPattern(TextPattern.Pattern, out found)) return null;
    var pattern = (TextPattern)found;
    var text = new StringBuilder();
    foreach (var range in selection ? pattern.GetSelection() : pattern.GetVisibleRanges()) {
      text.Append(range.GetText(selection ? 2000 : 8000)).Append('\n');
      if (text.Length > 8000) break;
    }
    return text.ToString();
  }
  public static string Read(long hwnd, int budget, int cap) {
    var clock = Stopwatch.StartNew();
    AutomationElement root;
    try { root = AutomationElement.FromHandle(new IntPtr(hwnd)); } catch { return "{}"; }
    var cache = new CacheRequest();
    cache.Add(AutomationElement.NameProperty);
    cache.Add(AutomationElement.ControlTypeProperty);
    cache.Add(AutomationElement.BoundingRectangleProperty);
    cache.Add(AutomationElement.IsOffscreenProperty);
    cache.Add(AutomationElement.IsPasswordProperty);
    cache.Add(ValuePattern.Pattern);
    cache.Add(ValuePattern.ValueProperty);
    var walker = TreeWalker.ControlViewWalker;
    var items = new List<string>();
    string text = null, selected = null;
    bool partial = false;
    var stack = new Stack<AutomationElement>();
    // Where the window's text may be read whole: its documents, text areas and editors, largest first.
    var bodies = new List<KeyValuePair<double, AutomationElement>>();
    try {
      var first = walker.GetFirstChild(root, cache);
      if (first != null) stack.Push(first);
      while (stack.Count > 0) {
        if (clock.ElapsedMilliseconds > budget || items.Count >= cap) { partial = true; break; }
        var element = stack.Pop();
        try {
          var next = walker.GetNextSibling(element, cache);
          if (next != null) stack.Push(next);
          var info = element.Cached;
          if (info.IsOffscreen) continue;
          var role = info.ControlType.ProgrammaticName.Replace("ControlType.", "").ToLowerInvariant();
          var rect = info.BoundingRectangle;
          if ((role == "document" || role == "edit" || role == "text") && !rect.IsEmpty) bodies.Add(new KeyValuePair<double, AutomationElement>(rect.Width * rect.Height, element));
          var name = Clip(info.Name, 150);
          string value = "";
          object pattern;
          if (!info.IsPassword && element.TryGetCachedPattern(ValuePattern.Pattern, out pattern)) value = Clip(((ValuePattern)pattern).Cached.Value, 300);
          if ((name.Length > 0 || value.Length > 0) && !Skip.Contains(role) && !rect.IsEmpty && rect.Width >= 1 && rect.Height >= 1)
            items.Add("[" + Json(role) + "," + Json(name) + "," + Json(value) + "," + (int)rect.X + "," + (int)rect.Y + "," + (int)rect.Width + "," + (int)rect.Height + "]");
          var child = walker.GetFirstChild(element, cache);
          if (child != null) stack.Push(child);
        } catch (ElementNotAvailableException) { }
      }
    } catch { partial = true; }
    // The visible text and what you've selected in it, from the largest body that has any.
    bodies.Sort((a, b) => b.Key.CompareTo(a.Key));
    foreach (var body in bodies.GetRange(0, Math.Min(4, bodies.Count))) {
      if (clock.ElapsedMilliseconds > budget + 400) break;
      try {
        var visible = TextOf(body.Value, false);
        if (string.IsNullOrWhiteSpace(visible)) continue;
        text = visible;
        selected = TextOf(body.Value, true);
        break;
      } catch { }
    }
    return "{\"text\":" + (text == null ? "null" : Json(text)) + ",\"selected\":" + (selected == null ? "null" : Json(selected)) + ",\"partial\":" + (partial ? "true" : "false") + ",\"items\":[" + string.Join(",", items) + "]}";
  }
}
'@
[MatesFront]::Aware()
[Console]::Out.WriteLine('{"ready":true}')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $ask = $line.Split(' ')
    if ($ask[0] -eq 'read') { [Console]::Out.WriteLine([MatesRead]::Read([long]$ask[1], ${READ_BUDGET_MS}, ${READ_MAX_ITEMS})); continue }
    $found = [MatesFront]::Front([uint32]$ask[1])
    if (-not $found) { [Console]::Out.WriteLine('{}'); continue }
    $parts = $found.Split([char]9)
    $process = Get-Process -Id ([int]$parts[0]) -ErrorAction SilentlyContinue
    $app = if ($process -and $process.Description) { $process.Description } elseif ($process) { $process.ProcessName } else { '' }
    [Console]::Out.WriteLine((@{ app = $app; process = $(if ($process) { $process.ProcessName } else { '' }); handle = $parts[5]; title = $parts[6]; x = [int]$parts[1]; y = [int]$parts[2]; width = [int]$parts[3]; height = [int]$parts[4] } | ConvertTo-Json -Compress))
  } catch { [Console]::Out.WriteLine('{}') }
}
`;
