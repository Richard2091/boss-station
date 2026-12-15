<#
.SYNOPSIS
  老板工作台 一键安装（Windows 10/11，不需要管理员权限）。

.DESCRIPTION
  双击项目根目录的「安装老板工作台.bat」即可，它会调用本脚本。做的事：
    1. 找 Python 3.10-3.13 和 Node.js 18+（没有时可用 winget 装）
    2. 建 backend\.venv，装后端依赖；装 MCP 连接器依赖
    3. 生成 backend\.env（随机密钥和管理员密码）、默认微信规则、初始化数据库
    4. （可选，需本人同意）配置微信只读读取
    5. 接入 WorkBuddy：连接器 boss-workbench、技能、专家「董事长办公室」
    6. 桌面图标、开机后台自启，启动并打开工作台
  重复运行是安全的：已有的配置、数据、微信规则都会保留。

.EXAMPLE
  .\install.ps1                          # 交互安装
  .\install.ps1 -Preset chairman -Yes    # 全部用默认值，不提问（不会开启微信读取）
#>
[CmdletBinding()]
param(
    [ValidateSet('chairman', 'default', 'retail')]
    [string]$Preset = '',
    [ValidateRange(1024, 65535)]
    [int]$Port = 8000,
    [string]$Python = '',
    [string]$WeChatDbStorage = '',
    [string]$PipIndexUrl = '',
    [string]$NpmRegistry = '',
    [switch]$NoAutostart,
    [switch]$NoDesktopShortcut,
    [switch]$NoWorkBuddy,
    [switch]$NoStart,
    [switch]$NoBrowser,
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
$McpDir = Join-Path $Repo 'mcp-server'
$Helper = Join-Path $PSScriptRoot 'setup_helper.py'
$IconFile = Join-Path $PSScriptRoot 'boss.ico'
$ServePy = Join-Path $Backend 'serve.py'
$VenvDir = Join-Path $Backend '.venv'
$VenvPy = Join-Path $VenvDir 'Scripts\python.exe'
$VenvPyw = Join-Path $VenvDir 'Scripts\pythonw.exe'
$AppName = '老板工作台'
$StartupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) "$AppName（后台服务）.lnk"
$DesktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk"
if ($env:WORKBUDDY_CONFIG_DIR) { $WbHome = $env:WORKBUDDY_CONFIG_DIR } else { $WbHome = Join-Path $env:USERPROFILE '.workbuddy' }
$TotalSteps = 8

# ------------------------------------------------------------------ 输出与交互
function Write-Step([int]$N, [string]$Text) {
    Write-Host ''
    Write-Host "[$N/$TotalSteps] $Text" -ForegroundColor Cyan
}
function Write-Done([string]$Text) { Write-Host "      OK  $Text" -ForegroundColor Green }
function Write-Note([string]$Text) { Write-Host "      !   $Text" -ForegroundColor Yellow }
function Stop-Install([string]$Text) {
    Write-Host ''
    Write-Host "安装没有完成：$Text" -ForegroundColor Red
    Write-Host '处理好之后重新双击「安装老板工作台.bat」即可，已完成的部分不会重复做。'
    exit 1
}
function Confirm-Choice([string]$Question, [bool]$Default) {
    if ($Yes) { return $Default }
    if ($Default) { $suffix = '[Y/n]' } else { $suffix = '[y/N]' }
    $ans = Read-Host "      $Question $suffix"
    if ([string]::IsNullOrWhiteSpace($ans)) { return $Default }
    return $ans.Trim().ToLower().StartsWith('y')
}
function Invoke-Checked([string]$Exe, [string[]]$Arguments, [string]$What) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { Stop-Install "$What 失败（退出码 $LASTEXITCODE），上面有具体原因" }
}
function Update-PathFromRegistry {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $env:Path = "$machine;$user"
}

# ------------------------------------------------------------------ Python
function Test-PythonCandidate([string]$Exe, [string[]]$PreArgs) {
    $ErrorActionPreference = 'Continue'
    try {
        $out = & $Exe @PreArgs -c "import sys;print(sys.version_info[0],sys.version_info[1],sys.executable,sep='|')" 2>$null
    } catch { return $null }
    if ($LASTEXITCODE -ne 0 -or -not $out) { return $null }
    $parts = ([string]($out | Select-Object -Last 1)).Trim().Split('|')
    if ($parts.Count -lt 3) { return $null }
    try { $ver = [version]("{0}.{1}" -f $parts[0], $parts[1]) } catch { return $null }
    if ($ver -lt [version]'3.10' -or $ver -ge [version]'3.14') { return $null }
    if ($parts[2] -like '*\WindowsApps\*') { return $null }
    return [pscustomobject]@{ Exe = $parts[2]; Version = "$ver" }
}
function Find-Python {
    if ($Python) { return Test-PythonCandidate $Python @() }
    if (Get-Command py -ErrorAction SilentlyContinue) {
        foreach ($v in '3.12', '3.13', '3.11', '3.10') {
            $c = Test-PythonCandidate 'py' @("-$v")
            if ($c) { return $c }
        }
    }
    foreach ($name in 'python', 'python3') {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($cmd -and $cmd.Source -notlike '*\WindowsApps\*') {
            $c = Test-PythonCandidate $cmd.Source @()
            if ($c) { return $c }
        }
    }
    $roots = @("$env:LOCALAPPDATA\Programs\Python", "$env:ProgramFiles", "${env:ProgramFiles(x86)}")
    foreach ($v in '312', '313', '311', '310') {
        foreach ($r in $roots) {
            if (-not $r) { continue }
            $exe = Join-Path $r "Python$v\python.exe"
            if (Test-Path $exe) {
                $c = Test-PythonCandidate $exe @()
                if ($c) { return $c }
            }
        }
    }
    return $null
}

# ------------------------------------------------------------------ Node.js
function Get-NodeVersion([string]$Exe) {
    $ErrorActionPreference = 'Continue'
    try { $out = & $Exe --version 2>$null } catch { return $null }
    if ($LASTEXITCODE -ne 0 -or -not $out) { return $null }
    try { return [version](([string]($out | Select-Object -Last 1)).Trim().TrimStart('v')) } catch { return $null }
}
function Find-Node {
    # 1) 系统 Node（不在 WorkBuddy 目录里的）
    $cmd = Get-Command node -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd -and $cmd.Source -notlike "*\.workbuddy\*") {
        $v = Get-NodeVersion $cmd.Source
        if ($v -and $v.Major -ge 18) {
            $npm = Join-Path (Split-Path $cmd.Source) 'npm.cmd'
            if (-not (Test-Path $npm)) {
                $n = Get-Command npm.cmd -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($n) { $npm = $n.Source } else { $npm = '' }
            }
            return [pscustomobject]@{ Exe = $cmd.Source; Npm = $npm; Version = "$v"; Bundled = $false }
        }
    }
    # 2) WorkBuddy 自带的 Node：取最新版本
    $base = Join-Path $WbHome 'binaries\node\versions'
    if (Test-Path $base) {
        $best = $null; $bestVer = $null
        foreach ($d in Get-ChildItem $base -Directory) {
            $exe = Join-Path $d.FullName 'node.exe'
            if (-not (Test-Path $exe)) { continue }
            $v = Get-NodeVersion $exe
            if ($v -and $v.Major -ge 18 -and (-not $bestVer -or $v -gt $bestVer)) { $best = $d.FullName; $bestVer = $v }
        }
        if ($best) {
            $npm = Join-Path $best 'npm.cmd'
            if (-not (Test-Path $npm)) { $npm = '' }
            return [pscustomobject]@{ Exe = (Join-Path $best 'node.exe'); Npm = $npm; Version = "$bestVer"; Bundled = $true }
        }
    }
    return $null
}

# ------------------------------------------------------------------ 后端进程
function Test-OurBackend([int]$P) {
    try {
        $req = [System.Net.HttpWebRequest]::Create("http://127.0.0.1:$P/health")
        $req.Proxy = $null
        $req.Timeout = 2000
        $resp = $req.GetResponse()
        try {
            $body = (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd()
        } finally { $resp.Close() }
        return ($body -match '"status"\s*:\s*"ok"')
    } catch { return $false }
}
function Test-PortBusy([int]$P) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $iar = $client.BeginConnect('127.0.0.1', $P, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(500)) { return $false }
        try { $client.EndConnect($iar) } catch { return $false }
        return $true
    } catch { return $false } finally { $client.Close() }
}
function Stop-OurBackend {
    $pidFile = Join-Path $Backend 'logs\backend.pid'
    if (-not (Test-Path $pidFile)) { return $false }
    $stopped = $false
    $procId = 0
    if ([int]::TryParse("$(Get-Content $pidFile -Raw)".Trim(), [ref]$procId)) {
        $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($p -and $p.ProcessName -match '^pythonw?$') {
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
            try { $p.WaitForExit(10000) | Out-Null } catch { }
            $stopped = $true
        }
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    return $stopped
}
function New-Shortcut([string]$Path, [string]$Arguments, [string]$Description) {
    $shell = New-Object -ComObject WScript.Shell
    $lnk = $shell.CreateShortcut($Path)
    $lnk.TargetPath = $VenvPyw
    $lnk.Arguments = $Arguments
    $lnk.WorkingDirectory = $Backend
    $lnk.Description = $Description
    if (Test-Path $IconFile) { $lnk.IconLocation = "$IconFile,0" }
    $lnk.Save()
}

# ================================================================== 开始
Write-Host ''
Write-Host '  ==============================================' -ForegroundColor Cyan
Write-Host "    $AppName  一键安装" -ForegroundColor Cyan
Write-Host '    数据只存在这台电脑；对外消息一律先起草、经本人确认' -ForegroundColor DarkCyan
Write-Host '  ==============================================' -ForegroundColor Cyan
Write-Host "  安装位置：$Repo"

if ($Repo -match '[\u0000-\u001f"]') { Stop-Install '项目路径里有特殊字符，请把文件夹放到普通路径下（例如 D:\老板工作台）' }

# ---------------- 1. 模板
Write-Step 1 '选择行业模板'
if (-not $Preset) {
    $envFile = Join-Path $Backend '.env'
    $existing = ''
    if (Test-Path $envFile) {
        $m = Select-String -Path $envFile -Pattern '^\s*WECHAT_TENANT\s*=\s*(\S+)' -Encoding UTF8 | Select-Object -First 1
        if ($m) { $existing = $m.Matches[0].Groups[1].Value }
    }
    if ($existing -in 'chairman', 'default', 'retail') {
        $Preset = $existing
        Write-Done "沿用上次安装的模板：$Preset"
    } elseif ($Yes) {
        $Preset = 'chairman'
    } else {
        Write-Host '      1. 董事长 / 多业态集团（地产 + 矿山 + 商会，含「董事长办公室」专家团）[默认]'
        Write-Host '      2. 通用企业（按大区看经营）'
        Write-Host '      3. 零售连锁（按门店群看经营）'
        $ans = Read-Host '      输入序号后回车'
        switch ("$ans".Trim()) { '2' { $Preset = 'default' } '3' { $Preset = 'retail' } default { $Preset = 'chairman' } }
    }
}
Write-Done "模板：$Preset    端口：$Port"

# ---------------- 2. Python / Node
Write-Step 2 '检查运行环境（Python、Node.js）'
$py = Find-Python
if (-not $py -and -not $Python -and (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Note '没找到 Python 3.10-3.13'
    if (Confirm-Choice '现在用 winget 安装 Python 3.12（只装给当前用户，需要联网）？' $true) {
        winget install -e --id Python.Python.3.12 --scope user
        Update-PathFromRegistry
        $py = Find-Python
    }
}
if (-not $py) {
    if ($Python) { Stop-Install "指定的 Python 不可用或版本不在 3.10-3.13：$Python" }
    Stop-Install '需要 Python 3.10-3.13：到 https://www.python.org/downloads/ 下载 3.12 安装（勾选 Add python.exe to PATH）'
}
Write-Done "Python $($py.Version)：$($py.Exe)"

$node = Find-Node
if (-not $node -and (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Note '没找到 Node.js 18+（WorkBuddy 自带的也没找到）'
    if (Confirm-Choice '现在用 winget 安装 Node.js LTS（需要联网）？' $true) {
        winget install -e --id OpenJS.NodeJS.LTS
        Update-PathFromRegistry
        $node = Find-Node
    }
}
if (-not $node) { Stop-Install '需要 Node.js 18 以上：装好 WorkBuddy（自带 Node），或到 https://nodejs.org 安装 LTS 版' }
$NodeExe = $node.Exe
if ($node.Bundled) {
    # WorkBuddy 升级时可能删掉旧版本目录；复制一份到项目里，连接器不受影响
    $runtimeDir = Join-Path $Repo 'runtime\node'
    New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
    $NodeExe = Join-Path $runtimeDir 'node.exe'
    $same = (Test-Path $NodeExe) -and ((Get-Item $NodeExe).Length -eq (Get-Item $node.Exe).Length) -and ((Get-NodeVersion $NodeExe) -eq [version]$node.Version)
    if (-not $same) { Copy-Item $node.Exe $NodeExe -Force }
    Write-Done "Node.js $($node.Version)（WorkBuddy 自带，已复制到 runtime\node）"
} else {
    Write-Done "Node.js $($node.Version)：$NodeExe"
}

# 重新安装时先停掉旧的后台服务（否则依赖文件被占用、也跑不到新代码）
if (Stop-OurBackend) { Write-Done '已停止正在运行的旧版后台服务' }

# ---------------- 3. 依赖
Write-Step 3 '安装依赖（第一次需要几分钟，需要联网）'
if (-not (Test-Path $VenvPy)) {
    Invoke-Checked $py.Exe @('-m', 'venv', $VenvDir) '创建 Python 虚拟环境'
}
$pipArgs = @('-m', 'pip', 'install', '--disable-pip-version-check', '-r', (Join-Path $Backend 'requirements.txt'))
if ($PipIndexUrl) { $pipArgs += @('-i', $PipIndexUrl) }
Invoke-Checked $VenvPy $pipArgs '安装后端依赖（pip）'
Write-Done '后端依赖已就绪（backend\.venv）'

$sdkDir = Join-Path $McpDir 'node_modules\@modelcontextprotocol\sdk'
if (-not (Test-Path $sdkDir)) {
    if (-not $node.Npm) { Stop-Install '缺少 npm，无法安装连接器依赖：请安装 Node.js LTS（自带 npm）后重试' }
    $npmArgs = @('install', '--omit=dev', '--no-audit', '--no-fund')
    if ($NpmRegistry) { $npmArgs += "--registry=$NpmRegistry" }
    Push-Location $McpDir
    try {
        $env:Path = (Split-Path $node.Exe) + ';' + $env:Path
        & $node.Npm @npmArgs
        $code = $LASTEXITCODE
    } finally { Pop-Location }
    if ($code -ne 0) { Stop-Install "安装连接器依赖（npm）失败（退出码 $code）" }
}
Write-Done '连接器依赖已就绪（mcp-server\node_modules）'

# ---------------- 4. 微信只读读取（可选）
Write-Step 4 '微信只读读取（可选）'
$WeChatDb = $WeChatDbStorage
$WeChatKey = ''
if ($WeChatDb) {
    if (-not $Yes) {
        $sec = Read-Host '      微信数据库密钥（64 位十六进制；已解密的目录直接回车）' -AsSecureString
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
        try { $WeChatKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
    } elseif ($env:WECHAT_DB_KEY) {
        $WeChatKey = $env:WECHAT_DB_KEY
    }
} elseif (-not $Yes) {
    Write-Host '      在本机读取微信电脑版的聊天记录，用于晨报、急事提醒和查找：'
    Write-Host '      只读，不会用这个微信发任何消息；数据不出这台电脑；隐私遮罩默认开启。'
    Write-Host '      必须是微信账号本人知情并同意。还需要本人提供数据库密钥（本工具不负责获取密钥）。'
    if (Confirm-Choice '微信账号本人已同意，现在开启吗？' $false) {
        $found = @(& $VenvPy $Helper detect-wechat | Where-Object { $_ -and $_.Trim() })
        if ($found.Count -eq 1) {
            Write-Host "      找到微信数据目录：$($found[0])"
            if (Confirm-Choice '用这个目录？' $true) { $WeChatDb = $found[0] }
        } elseif ($found.Count -gt 1) {
            for ($i = 0; $i -lt $found.Count; $i++) { Write-Host ("      {0}. {1}" -f ($i + 1), $found[$i]) }
            $ans = Read-Host '      输入要读取的账号序号（直接回车跳过）'
            $idx = 0
            if ([int]::TryParse("$ans".Trim(), [ref]$idx) -and $idx -ge 1 -and $idx -le $found.Count) { $WeChatDb = $found[$idx - 1] }
        } else {
            Write-Note '没自动找到微信数据目录（微信 4.x 默认在 文档\xwechat_files\wxid_xxx\db_storage）'
            $ans = Read-Host '      粘贴 db_storage 目录路径（直接回车跳过）'
            if ("$ans".Trim()) { $WeChatDb = "$ans".Trim().Trim('"') }
        }
        if ($WeChatDb) {
            $sec = Read-Host '      微信数据库密钥（64 位十六进制，输入时不显示；直接回车 = 以后再配）' -AsSecureString
            $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
            try { $WeChatKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
            if (-not $WeChatKey) {
                # 加密目录没有密钥读不了，干脆先不写，免得每次启动报错
                $WeChatDb = ''
                Write-Note '没有密钥，先不开启。拿到密钥后重新运行安装即可'
            }
        }
    }
}
if ($WeChatKey) {
    $WeChatKey = $WeChatKey.Trim()
    if ($WeChatKey -notmatch '^[0-9a-fA-F]{64}$') {
        Write-Note '密钥格式不对（应为 64 位十六进制），已忽略，微信读取先不开启'
        $WeChatKey = ''
        if (-not $WeChatDbStorage) { $WeChatDb = '' }
    }
}
if ($WeChatDb) { Write-Done "微信只读读取：$WeChatDb" } else { Write-Done '微信只读读取：本次不改动（以后重新运行安装即可开启）' }

# ---------------- 5. 配置与数据
Write-Step 5 '生成本机配置、初始化数据'
$envArgs = @($Helper, 'env', '--preset', $Preset, '--port', "$Port")
if ($WeChatDb) { $envArgs += @('--wechat-db', $WeChatDb) }
if ($WeChatKey) {
    $envArgs += '--wechat-key-stdin'
    $WeChatKey | & $VenvPy @envArgs
    $code = $LASTEXITCODE
    $WeChatKey = ''
} else {
    & $VenvPy @envArgs
    $code = $LASTEXITCODE
}
if ($code -ne 0) { Stop-Install '生成 backend\.env 失败' }
Invoke-Checked $VenvPy @($Helper, 'hooks') '生成默认微信规则'
Invoke-Checked $VenvPy @($Helper, 'seed', '--preset', $Preset, '--node', $NodeExe) '初始化数据库'

# ---------------- 6. WorkBuddy
Write-Step 6 '接入 WorkBuddy（连接器、技能、专家）'
$WbDone = $false
if ($NoWorkBuddy) {
    Write-Note '按参数跳过'
} else {
    Invoke-Checked $VenvPy @($Helper, 'workbuddy', '--preset', $Preset, '--port', "$Port", '--node', $NodeExe) '接入 WorkBuddy'
    $WbDone = Test-Path $WbHome
}

# ---------------- 7. 快捷方式
Write-Step 7 '桌面图标与开机自启'
if (-not (Test-Path $VenvPyw)) { Stop-Install "找不到 $VenvPyw" }
if ($NoDesktopShortcut) {
    Write-Note '按参数跳过桌面图标'
} else {
    New-Shortcut $DesktopLnk "`"$ServePy`" --open" '打开老板工作台（没启动会先在后台启动）'
    Write-Done "桌面图标：$AppName"
}
if ($NoAutostart) {
    Write-Note '按参数跳过开机自启'
} else {
    New-Shortcut $StartupLnk "`"$ServePy`"" '开机在后台启动老板工作台（无窗口）'
    Write-Done '开机后自动在后台启动（无窗口）'
}

# ---------------- 8. 启动
Write-Step 8 '启动工作台'
$Url = "http://127.0.0.1:$Port/"
$Started = $false
if ($NoStart) {
    Write-Note '按参数跳过启动'
} else {
    if (Test-OurBackend $Port) {
        Write-Note "端口 $Port 上已经有一个工作台在运行（不是本安装启动的），继续使用它；建议重启电脑后用新版本"
        $Started = $true
    } elseif (Test-PortBusy $Port) {
        Stop-Install "端口 $Port 被别的程序占用：换个端口重新安装，例如 安装老板工作台.bat -Port 8010"
    } else {
        Start-Process -FilePath $VenvPyw -ArgumentList "`"$ServePy`"" -WorkingDirectory $Backend -WindowStyle Hidden
        $deadline = (Get-Date).AddSeconds(60)
        while ((Get-Date) -lt $deadline) {
            if (Test-OurBackend $Port) { $Started = $true; break }
            Start-Sleep -Milliseconds 700
        }
        if (-not $Started) { Stop-Install "后台服务 60 秒内没有启动成功，日志见 $(Join-Path $Backend 'logs\backend.log')" }
    }
    Write-Done "工作台已运行：$Url"
    if (-not $NoBrowser) { Start-Process $Url }
}

# ================================================================== 小结
Write-Host ''
Write-Host '  ==============================================' -ForegroundColor Green
Write-Host '    安装完成' -ForegroundColor Green
Write-Host '  ==============================================' -ForegroundColor Green
if ($NoDesktopShortcut) { Write-Host "  工作台地址：$Url" } else { Write-Host "  工作台地址：$Url（桌面图标「$AppName」）" }
Write-Host '  管理员账号：admin，密码在 backend\.env 的 ADMIN_PASSWORD（本机打开会自动登录，一般用不到）'
if ($WbDone) {
    Write-Host ''
    Write-Host '  接下来在 WorkBuddy 里做三件事：' -ForegroundColor Cyan
    Write-Host '    1. 完全退出并重新打开 WorkBuddy，在 MCP / 连接器 里找到 boss-workbench，点「信任」'
    if ($Preset -eq 'chairman') {
        $expertDir = Join-Path $WbHome 'plugins\marketplaces\my-experts\plugins\chairman-office'
        Write-Host '    2. 在「专家」里找到「董事长办公室」；如果没看到，对 WorkBuddy 说：'
        Write-Host "       用专家管理技能注册这个专家：$expertDir"
    } else {
        Write-Host '    2. 对 WorkBuddy 说「今天有什么需要我拍板的？」试试'
    }
    Write-Host '    3. 按 workbuddy\README.md 建项目、建晨报定时任务（复制粘贴即可）'
} elseif (-not $NoWorkBuddy) {
    Write-Host ''
    Write-Note '这台电脑还没装 WorkBuddy：装好后重新双击「安装老板工作台.bat」，会自动接入'
}
Write-Host ''
Write-Host '  卸载：双击「卸载老板工作台.bat」（默认保留数据）'
Write-Host ''
exit 0
