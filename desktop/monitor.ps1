# In ra tên ứng dụng đang ở phía trước, 5 giây một lần. Không đọc tiêu đề cửa sổ hay nội dung.
param([int]$ParentId = 0, [switch]$Once)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class FcWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint id);
}
"@
while ($true) {
  $id = [uint32]0
  [void][FcWin]::GetWindowThreadProcessId([FcWin]::GetForegroundWindow(), [ref]$id)
  $name = ""
  if ($id -ne 0) {
    $p = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($p) { $name = $p.Description; if (-not $name) { $name = $p.ProcessName } }
  }
  [Console]::WriteLine("app:" + $name)
  if ($Once) { break }
  if ($ParentId -and -not (Get-Process -Id $ParentId -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Seconds 5
}
