# Bật/tắt chế độ chống gỡ. Phải chạy bằng quyền quản trị (cha mẹ nhập mật khẩu quản trị Windows).
# -User là tài khoản Windows của con, -Exe là đường dẫn FamilyChat.exe đang chạy.
param(
  [ValidateSet("on", "off", "update")][string]$Action = "on",
  [Parameter(Mandatory)][string]$Exe,
  [Parameter(Mandatory)][string]$User,
  [switch]$Quiet
)
$ErrorActionPreference = "Stop"
$task = "FamilyChatGuard"
try {
  $sid = (New-Object Security.Principal.NTAccount($User)).Translate([Security.Principal.SecurityIdentifier]).Value
  $policies = "Registry::HKEY_USERS\$sid\Software\Microsoft\Windows\CurrentVersion\Policies"
  $system = "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System"
  $dir = Split-Path -Parent $Exe
  if ($Action -eq "update") {
    # mở khoá thư mục trong lúc bộ cài mới chạy (bằng tài khoản của con), xong thì khoá lại
    $before = (Get-Item $Exe).LastWriteTimeUtc
    Disable-ScheduledTask -TaskName $task | Out-Null
    try {
      icacls $dir /grant "*${sid}:(OI)(CI)F" /T /Q | Out-Null
      for ($i = 0; $i -lt 150; $i++) {
        Start-Sleep -Seconds 2
        $now = Get-Item $Exe -ErrorAction SilentlyContinue
        if ($now -and $now.LastWriteTimeUtc -ne $before) { Start-Sleep -Seconds 30; break }
      }
    } finally {
      icacls $dir /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*${sid}:(OI)(CI)RX" /T /Q | Out-Null
      icacls $dir /setowner "*S-1-5-32-544" /T /Q | Out-Null
      Enable-ScheduledTask -TaskName $task | Out-Null
    }
    $message = "Đã cập nhật FamilyChat và khoá lại chống gỡ."
  } elseif ($Action -eq "on") {
    foreach ($key in "$policies\Explorer", "$policies\System") { if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null } }
    Set-ItemProperty "$policies\Explorer" NoClose 1 -Type DWord      # ẩn Tắt máy, Khởi động lại trong Start
    Set-ItemProperty "$policies\Explorer" NoWinKeys 1 -Type DWord    # khoá phím tắt Windows
    Set-ItemProperty "$policies\System" DisableTaskMgr 1 -Type DWord # khoá Task Manager
    Set-ItemProperty $system shutdownwithoutlogon 0 -Type DWord      # ẩn nút nguồn ở màn đăng nhập
    powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS PBUTTONACTION 0 | Out-Null
    powercfg /setdcvalueindex SCHEME_CURRENT SUB_BUTTONS PBUTTONACTION 0 | Out-Null
    powercfg /setactive SCHEME_CURRENT | Out-Null
    # mỗi phút mở lại ứng dụng nếu bị tắt; tài khoản thường không xoá được tác vụ này
    $a = New-ScheduledTaskAction -Execute $Exe -Argument "--hidden"
    $t = @((New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)),
           (New-ScheduledTaskTrigger -AtLogOn -User $User))
    $p = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
    $s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
    Register-ScheduledTask -TaskName $task -Action $a -Trigger $t -Principal $p -Settings $s -Force | Out-Null
    # tài khoản của con chỉ được chạy, không được sửa hay xoá tệp ứng dụng
    icacls $dir /inheritance:r /grant:r "*S-1-5-32-544:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*${sid}:(OI)(CI)RX" /Q | Out-Null
    icacls $dir /setowner "*S-1-5-32-544" /T /Q | Out-Null
    $message = "Đã bật chống gỡ cho tài khoản $User. Đăng xuất rồi đăng nhập lại để có hiệu lực đầy đủ."
    $admins = Get-LocalGroupMember -SID "S-1-5-32-544" -ErrorAction SilentlyContinue
    if ($admins.SID.Value -contains $sid) { $message += "`n`nCẢNH BÁO: tài khoản $User đang là quản trị viên Windows nên vẫn gỡ được. Hãy đổi sang tài khoản thường (Standard)." }
  } else {
    Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
    Remove-ItemProperty "$policies\Explorer" NoClose, NoWinKeys -ErrorAction SilentlyContinue
    Remove-ItemProperty "$policies\System" DisableTaskMgr -ErrorAction SilentlyContinue
    Set-ItemProperty $system shutdownwithoutlogon 1 -Type DWord
    powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS PBUTTONACTION 3 | Out-Null
    powercfg /setdcvalueindex SCHEME_CURRENT SUB_BUTTONS PBUTTONACTION 3 | Out-Null
    powercfg /setactive SCHEME_CURRENT | Out-Null
    icacls $dir /setowner "*$sid" /T /Q | Out-Null
    icacls $dir /reset /T /Q | Out-Null
    $message = "Đã tắt chống gỡ. Đăng xuất rồi đăng nhập lại để có hiệu lực đầy đủ."
  }
} catch {
  $message = "Không thực hiện được: $($_.Exception.Message)"
  $failed = $true
}
if ($Quiet) { Write-Output $message } else {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show($message, "FamilyChat") | Out-Null
}
if ($failed) { exit 1 }
