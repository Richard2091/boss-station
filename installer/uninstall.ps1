<#
.SYNOPSIS
  老板工作台 卸载（双击「卸载老板工作台.bat」调用本脚本）。

.DESCRIPTION
  停止后台服务、删除桌面图标和开机自启、从 WorkBuddy 移除连接器 / 技能 / 专家。
  默认保留数据（数据库、配置、微信规则），只有回答 y 才删除。项目文件夹本身请手动删除。
#>
[CmdletBinding()]
param(
    [switch]$PurgeData,
    [switch]$Yes
)

$ErrorActionPreference = 'Stop'
$Utf8 = New-Object System.Text.UTF8Encoding $false
try { [Console]::OutputEncoding = $Utf8 } catch { }
$OutputEncoding = $Utf8
$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'

$Repo = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Repo 'backend'
$Helper = Join-Path $PSScriptRoot 'setup_helper.py'
$VenvPy = Join-Path $Backend '.venv\Scripts\python.exe'
$AppName = '老板工作台'
$StartupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) "$AppName（后台服务）.lnk"
$DesktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk"

function Write-Done([string]$Text) { Write-Host "  OK  $Text" -ForegroundColor Green }
function Write-Note([string]$Text) { Write-Host "  !   $Text" -ForegroundColor Yellow }

Write-Host ''
Write-Host "  卸载 $AppName：$Repo" -ForegroundColor Cyan
Write-Host ''

# 1. 停止后台服务
$pidFile = Join-Path $Backend 'logs\backend.pid'
if (Test-Path $pidFile) {
    $procId = 0
    if ([int]::TryParse("$(Get-Content $pidFile -Raw)".Trim(), [ref]$procId)) {
        $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($p -and $p.ProcessName -match '^pythonw?$') {
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
            try { $p.WaitForExit(10000) | Out-Null } catch { }
            Write-Done '已停止后台服务'
        }
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
} else {
    Write-Done '后台服务没有在运行'
}

# 2. 快捷方式
foreach ($lnk in $DesktopLnk, $StartupLnk) {
    if (Test-Path $lnk) { Remove-Item $lnk -Force; Write-Done "已删除 $(Split-Path $lnk -Leaf)" }
}

# 3. WorkBuddy（只移除本项目装的东西；mcp.json 先备份）
$py = $null
if (Test-Path $VenvPy) {
    $py = $VenvPy
} else {
    foreach ($name in 'py', 'python') {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($cmd -and $cmd.Source -notlike '*\WindowsApps\*') { $py = $cmd.Source; break }
    }
}
if ($py) {
    & $py $Helper unworkbuddy
    if ($LASTEXITCODE -ne 0) { Write-Note 'WorkBuddy 部分没有清理干净，见上面的提示' }
} else {
    Write-Note '找不到 Python，跳过 WorkBuddy 清理：请在 WorkBuddy 里手动删除 boss-workbench 连接器和「董事长办公室」专家'
}

# 4. 数据（默认保留）
$purge = $PurgeData
if (-not $purge -and -not $Yes) {
    Write-Host ''
    Write-Host '  是否同时删除本机数据？包括：数据库、backend\.env（密钥和管理员密码）、微信规则、日志、Python 环境。' -ForegroundColor Yellow
    Write-Host '  删除后无法恢复。直接回车 = 保留（以后重新安装会接着用）。' -ForegroundColor Yellow
    $ans = Read-Host '  删除数据？[y/N]'
    $purge = "$ans".Trim().ToLower().StartsWith('y')
}
if ($purge) {
    $targets = @(
        (Join-Path $Backend 'boss_workbench.db'),
        (Join-Path $Backend '.env'),
        (Join-Path $Backend 'wechat_hooks.json'),
        (Join-Path $Backend 'logs'),
        (Join-Path $Backend '.venv'),
        (Join-Path $Repo 'runtime'),
        (Join-Path $Repo 'mcp-server\state.json')
    )
    foreach ($t in $targets) {
        if (Test-Path $t) {
            try { Remove-Item $t -Recurse -Force; Write-Done "已删除 $t" } catch { Write-Note "删不掉 $t（可能被占用）：$($_.Exception.Message)" }
        }
    }
} else {
    Write-Done '数据已保留（backend 目录下的数据库和配置）'
}

Write-Host ''
Write-Host '  卸载完成。如需彻底移除，关掉本窗口后手动删除整个项目文件夹即可。' -ForegroundColor Green
Write-Host '  WorkBuddy 正在运行的话，重启一下它，连接器和专家列表才会刷新。'
Write-Host ''
exit 0
