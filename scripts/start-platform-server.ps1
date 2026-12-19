param(
  [switch]$Restart
)
$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$env:PORTLESS_STATE_DIR = Join-Path $projectRoot ".portless-state"
$env:PORTLESS_PORT = "1377"
$env:PORTLESS_HTTPS = "0"
$env:PORTLESS_SYNC_HOSTS = "0"

$url = "http://northstar-v4.localhost:1377/"
$existingIsNorthStar = $false
try {
  $probeUrl = "http://127.0.0.1:$($env:PORTLESS_PORT)/"
  $page = Invoke-WebRequest -Uri $probeUrl -Headers @{ Host = "northstar-v4.localhost:$($env:PORTLESS_PORT)" } -TimeoutSec 2 -UseBasicParsing -Proxy $null
  $existingIsNorthStar = $page.StatusCode -eq 200 -and $page.Content -match "<title>North Star"
} catch {
  # Continue to start the app when the named route is not responding.
}

if ($existingIsNorthStar -and -not $Restart) {
  Write-Host "Opening the existing North Star V4 server: $url"
  Start-Process $url
  exit 0
}

$launchConfigPath = Join-Path $env:PORTLESS_STATE_DIR "launch-config.json"
$launchConfig = $null
if (Test-Path -LiteralPath $launchConfigPath) {
  try {
    $launchConfig = Get-Content -LiteralPath $launchConfigPath -Raw | ConvertFrom-Json
  } catch {
    throw "無法讀取本機 North Star 啟動設定；沒有停止任何服務。"
  }
}
# The desktop launcher always uses the live ChatGPT-backed advisor; it never falls back to the demo fixture.
$env:NORTHSTAR_ADVISOR_PROVIDER = "chatgpt-plan"
if ([string]::IsNullOrWhiteSpace($env:NORTHSTAR_DATA_DIR)) {
  $savedDataDirectory = [string]$launchConfig.dataDirectory
  if (-not [string]::IsNullOrWhiteSpace($savedDataDirectory)) {
    $env:NORTHSTAR_DATA_DIR = $savedDataDirectory
  } else {
    $env:NORTHSTAR_DATA_DIR = ".test-data\northstar-v4-chatgpt-demo-20261018"
  }
}
if ($env:NODE_OPTIONS -notmatch "(^|\s)--use-system-ca(\s|$)") {
  $env:NODE_OPTIONS = (($env:NODE_OPTIONS + " --use-system-ca").Trim())
}
if ($env:NORTHSTAR_ADVISOR_PROVIDER -ne "local-openai-compatible") {
  Remove-Item Env:NORTHSTAR_MODEL_BASE_URL,Env:NORTHSTAR_MODEL_ID -ErrorAction SilentlyContinue
}

$portlessCommand = Get-Command portless -ErrorAction SilentlyContinue
if (-not $portlessCommand) {
  throw "找不到 Portless。請先安裝 Portless，然後重新啟動 North Star。"
}
$portlessCommandDirectory = Split-Path -Parent $portlessCommand.Source
$portlessCli = Join-Path $portlessCommandDirectory 'node_modules\portless\dist\cli.js'
if (-not (Test-Path -LiteralPath $portlessCli)) {
  throw "找不到 Portless CLI：$portlessCli"
}

$portlessNode = $null
$nodeCandidates = Get-Command node.exe -All -ErrorAction SilentlyContinue |
  Where-Object { $_.Source } |
  Select-Object -ExpandProperty Source -Unique
foreach ($candidate in $nodeCandidates) {
  try {
    $versionText = (& $candidate --version 2>$null | Select-Object -First 1).ToString().Trim()
    if ($versionText -match "^v(\d+)\.") {
      if ([int]$Matches[1] -ge 24) {
        $portlessNode = $candidate
        break
      }
    }
  } catch {
    # Keep checking installed Node.js versions.
  }
}
if (-not $portlessNode) {
  throw "Portless 需要 Node.js 24 或更新版本。請安裝 Node.js 24，然後重新啟動 North Star。"
}

$forceRestart = $false
$staticAliasRestart = $false
$staticAliasStartOnly = $false
$staticAliasTargetPort = $null
$staticAliasProcessId = $null
$staticAliasProcessStartTime = $null
if ($Restart) {
  $routesPath = Join-Path $env:PORTLESS_STATE_DIR "routes.json"
  $northStarRoute = $null
  if (Test-Path -LiteralPath $routesPath) {
    try {
      $routes = @(Get-Content -LiteralPath $routesPath -Raw | ConvertFrom-Json)
      $northStarRoute = $routes | Where-Object { $_.hostname -eq "northstar-v4.localhost" } | Select-Object -First 1
    } catch {
      throw "無法讀取 North Star 的 Portless 路由紀錄；為安全起見，沒有停止任何服務。"
    }
  }

  if ($null -ne $northStarRoute -and [int]$northStarRoute.pid -eq 0) {
    $staticAliasProbePort = [int]$northStarRoute.port
    if ($staticAliasProbePort -gt 0 -and $staticAliasProbePort -le 65535) {
      try {
        $staticAliasPage = Invoke-WebRequest -Uri "http://127.0.0.1:$staticAliasProbePort/" `
          -Headers @{ Host = "northstar-v4.localhost:$($env:PORTLESS_PORT)" } `
          -TimeoutSec 5 -UseBasicParsing -Proxy $null
        $existingIsNorthStar = $staticAliasPage.StatusCode -eq 200 -and $staticAliasPage.Content -match "<title>North Star"
      } catch {
        # The registered backend can be down while the static route remains.
      }
    }
  }

  if ($null -ne $northStarRoute) {
    $routePid = [int]$northStarRoute.pid
    $routeProcess = if ($routePid -gt 0) { Get-Process -Id $routePid -ErrorAction SilentlyContinue } else { $null }
    if ($null -ne $routeProcess) {
      $registeredAt = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$northStarRoute.registeredAt).LocalDateTime
      $expectedNode = [System.IO.Path]::GetFullPath($portlessNode)
      $actualNode = if ([string]::IsNullOrWhiteSpace([string]$routeProcess.Path)) { "" } else { [System.IO.Path]::GetFullPath($routeProcess.Path) }
      $createdForThisRoute = ($routeProcess.StartTime -ge $registeredAt.AddMinutes(-5)) -and ($routeProcess.StartTime -le $registeredAt.AddSeconds(2))
      $ownsRoute = ($routeProcess.ProcessName -ieq "node") -and ($actualNode -ieq $expectedNode) -and $createdForThisRoute

      if (-not $ownsRoute) {
        throw "North Star 路由 PID $routePid 目前由無法確認的程序持有；為安全起見，沒有停止任何服務。請在該服務的原命令視窗按 Ctrl+C，再執行啟動器。"
      }
      $forceRestart = $true
    } elseif ($existingIsNorthStar -and $routePid -eq 0) {
      # Static Portless aliases intentionally have no route-owner PID. For an
      # explicit restart, identify the server behind the alias before touching it.
      $staticAliasTargetPort = [int]$northStarRoute.port
      if ($staticAliasTargetPort -lt 1 -or $staticAliasTargetPort -gt 65535) {
        throw "North Star 靜態路由的後端連接埠無效；沒有停止任何服務。"
      }

      $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $staticAliasTargetPort -ErrorAction Stop)
      $listenerPids = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
      if ($listenerPids.Count -ne 1) {
        throw "North Star 靜態路由的後端連接埠沒有唯一程序擁有者；沒有停止任何服務。"
      }

      $staticAliasProcessId = [int]$listenerPids[0]
      $backendProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $staticAliasProcessId" -ErrorAction Stop
      $backendStart = Get-Process -Id $staticAliasProcessId -ErrorAction Stop
      $isNorthStarEntryPoint = [string]$backendProcess.CommandLine -match "src[\\/]server\.mjs"
      if ($backendProcess.Name -ine "node.exe" -or -not $isNorthStarEntryPoint) {
        throw "North Star 靜態路由的後端並非可識別的 North Star Node 服務；沒有停止任何服務。"
      }

      $backendUrl = "http://127.0.0.1:$staticAliasTargetPort/"
      $backendPage = Invoke-WebRequest -Uri $backendUrl -Headers @{ Host = "northstar-v4.localhost:$($env:PORTLESS_PORT)" } -TimeoutSec 5 -UseBasicParsing -Proxy $null
      if ($backendPage.StatusCode -ne 200 -or $backendPage.Content -notmatch "<title>North Star") {
        throw "靜態路由後端沒有回應 North Star 頁面；沒有停止任何服務。"
      }
      $sessionToken = [regex]::Match($backendPage.Content, '<meta name="ns-token" content="([^"]+)"').Groups[1].Value
      if ([string]::IsNullOrWhiteSpace($sessionToken)) {
        throw "無法核實靜態路由後端的 North Star 工作階段；沒有停止任何服務。"
      }
      $backendOrigin = "http://127.0.0.1:$staticAliasTargetPort"
      $activeRun = Invoke-RestMethod -Uri "$backendOrigin/api/runs/active" -Headers @{ Origin = $backendOrigin; "X-Northstar-Session" = $sessionToken } -TimeoutSec 5 -Proxy $null
      if ($activeRun.run) {
        throw "North Star 目前有整理工作進行中；沒有停止任何服務。"
      }

      $staticAliasProcessStartTime = $backendStart.StartTime
      $staticAliasRestart = $true
      Write-Host "Verified static Portless alias northstar-v4.localhost:$($env:PORTLESS_PORT) -> localhost:$staticAliasTargetPort; no LLM run is active."
    } elseif ($routePid -eq 0) {
      # The proxy can remain healthy while its static-alias backend is down.
      # Start only on the recorded backend port, and never overwrite a listener
      # that this launcher cannot identify.
      $staticAliasTargetPort = [int]$northStarRoute.port
      if ($staticAliasTargetPort -lt 1 -or $staticAliasTargetPort -gt 65535) {
        throw "North Star 靜態路由的後端連接埠無效；沒有停止任何服務。"
      }

      $backendPortProbe = $null
      try {
        $backendPortProbe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $staticAliasTargetPort)
        $backendPortProbe.Start()
      } catch {
        throw "North Star 靜態路由後端連接埠 $staticAliasTargetPort 無法確認為空閒；沒有停止或覆蓋任何程序。"
      } finally {
        if ($null -ne $backendPortProbe) { $backendPortProbe.Stop() }
      }

      $staticAliasStartOnly = $true
      Write-Host "Verified static Portless alias northstar-v4.localhost:$($env:PORTLESS_PORT) -> free localhost:$staticAliasTargetPort; starting the backend without restarting the proxy."
    } elseif ($existingIsNorthStar) {
      throw "網址有回應，但 Portless 紀錄中的服務程序已不存在；為安全起見，沒有停止或覆蓋任何程序。請檢查 Portless 狀態後再重試。"
    }
  } elseif ($existingIsNorthStar) {
    throw "網址有回應，但目前 Portless 狀態沒有可確認的 North Star 路由；為安全起見，沒有停止或覆蓋任何程序。請檢查 Portless 狀態後再重試。"
  }
}

$portlessArgs = @("northstar-v4")
if ($forceRestart) { $portlessArgs += "--force" }
$portlessArgs += @("npm.cmd", "start")

$launchConfigRecord = [pscustomobject]@{
  advisorProvider = $env:NORTHSTAR_ADVISOR_PROVIDER
  dataDirectory = $env:NORTHSTAR_DATA_DIR
}
$launchConfigJson = ConvertTo-Json -InputObject $launchConfigRecord -Compress
New-Item -ItemType Directory -Path $env:PORTLESS_STATE_DIR -Force | Out-Null
[System.IO.File]::WriteAllText($launchConfigPath, $launchConfigJson, [System.Text.UTF8Encoding]::new($false))

if ($staticAliasRestart -or $staticAliasStartOnly) {
  if ($staticAliasRestart) {
    $currentOwner = Get-NetTCPConnection -State Listen -LocalPort $staticAliasTargetPort -ErrorAction SilentlyContinue |
      Where-Object { $_.OwningProcess -eq $staticAliasProcessId }
    $currentProcess = Get-Process -Id $staticAliasProcessId -ErrorAction SilentlyContinue
    if ($null -eq $currentOwner -or $null -eq $currentProcess -or $currentProcess.StartTime -ne $staticAliasProcessStartTime) {
      throw "North Star 靜態路由後端在重新啟動前已改變；沒有停止任何程序。"
    }

    Stop-Process -Id $staticAliasProcessId -ErrorAction Stop
    $stopDeadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
      $remainingListener = Get-NetTCPConnection -State Listen -LocalPort $staticAliasTargetPort -ErrorAction SilentlyContinue
      if ($null -eq $remainingListener) { break }
      Start-Sleep -Milliseconds 200
    } while ([DateTime]::UtcNow -lt $stopDeadline)
    if ($null -ne $remainingListener) {
      throw "已停止核實的 North Star 後端程序，但連接埠仍有監聽者；沒有啟動覆蓋服務。"
    }
  }

  $env:PORT = [string]$staticAliasTargetPort
  $env:HOST = "127.0.0.1"
  $env:PORTLESS_URL = $url
  $serverProcess = Start-Process -FilePath $portlessNode -ArgumentList @("src/server.mjs") -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru

  $routeReady = $false
  $startDeadline = [DateTime]::UtcNow.AddSeconds(30)
  do {
    $serverProcess.Refresh()
    if ($serverProcess.HasExited) {
      throw "North Star 後端啟動程序已結束；請檢查 Node.js/npm 設定。"
    }
    try {
      $page = Invoke-WebRequest -Uri "http://127.0.0.1:$($env:PORTLESS_PORT)/" -Headers @{ Host = "northstar-v4.localhost:$($env:PORTLESS_PORT)" } -TimeoutSec 2 -UseBasicParsing -Proxy $null
      $routeReady = $page.StatusCode -eq 200 -and $page.Content -match "<title>North Star"
    } catch {
      Start-Sleep -Milliseconds 400
    }
  } while (-not $routeReady -and [DateTime]::UtcNow -lt $startDeadline)

  if (-not $routeReady) {
    throw "North Star 後端未能在 30 秒內經靜態 Portless alias 回應；請檢查服務視窗／程序。"
  }
  $verb = if ($staticAliasRestart) { "restarted" } else { "started" }
  Write-Host "North Star V4 $verb on the verified static Portless alias: $url -> localhost:$staticAliasTargetPort"
  Start-Process $url
  exit 0
}

& $portlessNode $portlessCli @portlessArgs 2>&1 | ForEach-Object {
  $line = $_.ToString()
  Write-Host $line
  if ($line -match "North Star V4 local demo:") {
    Start-Process $url
  }
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
