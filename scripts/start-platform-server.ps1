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

  if ($null -ne $northStarRoute) {
    $routePid = [int]$northStarRoute.pid
    $routeProcess = Get-Process -Id $routePid -ErrorAction SilentlyContinue
    if ($null -ne $routeProcess) {
      $registeredAt = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$northStarRoute.registeredAt).LocalDateTime
      $expectedNode = [System.IO.Path]::GetFullPath($portlessNode)
      $actualNode = [System.IO.Path]::GetFullPath($routeProcess.Path)
      $createdForThisRoute = ($routeProcess.StartTime -ge $registeredAt.AddMinutes(-5)) -and ($routeProcess.StartTime -le $registeredAt.AddSeconds(2))
      $ownsRoute = ($routeProcess.ProcessName -ieq "node") -and ($actualNode -ieq $expectedNode) -and $createdForThisRoute

      if (-not $ownsRoute) {
        throw "North Star 路由 PID $routePid 目前由無法確認的程序持有；為安全起見，沒有停止任何服務。請在該服務的原命令視窗按 Ctrl+C，再執行啟動器。"
      }
      $forceRestart = $true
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
& $portlessNode $portlessCli @portlessArgs 2>&1 | ForEach-Object {
  $line = $_.ToString()
  Write-Host $line
  if ($line -match "North Star V4 local demo:") {
    Start-Process $url
  }
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
