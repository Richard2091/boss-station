# 仅供本项目本机验收。使用独立的数据目录和工作助手配置目录。
param([int]$Port=8000, [switch]$ReplaceLegacy, [string]$RootOverride='')
$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath "$PSScriptRoot/..").FullName
$source = if ($RootOverride) { (Get-Item -LiteralPath $RootOverride).FullName } else { $root }
$preview = Join-Path $root '.local-check/preview'
$data = Join-Path $preview 'data'
[System.IO.Directory]::CreateDirectory($preview) | Out-Null
$env:BOSS_STATION_DATA = $data
$env:BOSS_STATION_LOCAL = '1'
$env:WORKBUDDY_CONFIG_DIR = Join-Path $preview '工作助手'
$env:BOSS_STATION_BUILD = (git -C $root rev-parse --short HEAD).Trim()
$env:BOSS_STATION_INSTANCE = [guid]::NewGuid().ToString('N')
$env:PYTHONUTF8='1'
$py = (py -3.12 -c 'import sys;print(sys.executable)').Trim()
$server = Join-Path $source 'core/desktop.py'
if (!(Test-Path -LiteralPath $server -PathType Leaf)) { throw '缺少客户版服务入口' }
$control = Join-Path $data 'logs/service.json'
$url = "http://127.0.0.1:$Port"
$listen = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Where-Object LocalAddress -EQ '127.0.0.1' | Select-Object -First 1
if ($listen) {
    $program = Get-CimInstance Win32_Process -Filter "ProcessId=$($listen.OwningProcess)"
    $old = Invoke-RestMethod -Uri "$url/health" -TimeoutSec 3
    if ($old.app -eq 'boss-station' -and $old.local_only -and (Test-Path -LiteralPath $control) -and
        $old.instance -eq (Get-Content -LiteralPath $control -Raw -Encoding utf8 | ConvertFrom-Json).instance -and
        $program.CommandLine.Contains($root) -and $program.CommandLine.Contains('desktop.py')) {
        Remove-Item -LiteralPath $control
    } elseif ($ReplaceLegacy -and $old.version -eq '2.6.0' -and $old.status -eq 'ok' -and
            $program.CommandLine.Contains((Join-Path $root 'core\main.py')) -and $program.Name -eq 'pythonw.exe') {
        Stop-Process -Id $program.ProcessId -ErrorAction Stop
    } else { throw '此端口由其他服务使用，保留原服务' }
    Wait-Process -Id $program.ProcessId -Timeout 8 -ErrorAction SilentlyContinue
    if (Get-Process -Id $program.ProcessId -ErrorAction SilentlyContinue) { throw '原服务未退出，已中止' }
}
$proc = Start-Process -FilePath $py -WindowStyle Hidden -WorkingDirectory $source -ArgumentList @('-I','-B','-X','utf8',('"'+$server+'"'),'--strict-port','--port',"$Port") -RedirectStandardError "$preview/stderr.log" -RedirectStandardOutput "$preview/stdout.log" -PassThru
for ($i=0; $i -lt 32; $i++) {
    Start-Sleep -Milliseconds 250
    if ($proc.HasExited) { throw (Get-Content "$preview/stderr.log" -Raw -Encoding UTF8) }
    try { $health = Invoke-RestMethod -Uri "$url/health" -TimeoutSec 2 } catch { continue }
    if ($health.instance -ne $env:BOSS_STATION_INSTANCE) { throw '校验失败，非本次启动的服务' }
    $ov = Invoke-RestMethod -Uri "$url/api/overview" -TimeoutSec 4
    if (!$ov.local_only -or $ov.knowledge.builtin -lt 7) { throw '总览数据校验失败' }
    [pscustomobject]@{url=$url;version=$health.version;build=$health.build;guides=$ov.knowledge.builtin;pid=$proc.Id;status=$health.status} | ConvertTo-Json
    exit 0
}
throw '本机服务未通过启动检查'
