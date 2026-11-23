# Starts AI Image Studio hidden (if it isn't already running) and opens it in the browser.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File scripts\start.ps1 [-NoBrowser] [-Quiet]
# -Quiet prints messages instead of showing message boxes.
param([switch]$NoBrowser, [switch]$Quiet)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$port = Get-AppPort
$url = "http://127.0.0.1:$port"

function Open-App {
	if (-not $NoBrowser) { Start-Process $url }
}

# 1. Already running: just open it, so clicking Start twice never starts a second copy.
if (Test-AppRunning $port) {
	Open-App
	exit 0
}

# 2. Port taken by something else.
if (Test-PortInUse $port) {
	Show-Message "Port $port is already in use by another program, so $AppName can't start.`n`nClose that program, or change PORT in .env." 0x10
	exit 1
}

New-Item -ItemType Directory -Force -Path $RunDir | Out-Null
$outLog = Join-Path $RunDir 'server.log'
$errLog = Join-Path $RunDir 'server.err.log'

# 3. Build first if there is no build yet, or the source is newer than it.
$buildEntry = Join-Path $Root 'build\index.js'
$needsBuild = -not (Test-Path $buildEntry)
if (-not $needsBuild) {
	$builtAt = (Get-Item $buildEntry).LastWriteTimeUtc
	$newest = Get-ChildItem -Path (Join-Path $Root 'src') -Recurse -File | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
	$needsBuild = $newest -and $newest.LastWriteTimeUtc -gt $builtAt
}
if ($needsBuild) {
	$npm = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
	if (-not $npm) {
		Show-Message "npm was not found, so $AppName can't be built. Install Node.js and try again." 0x10
		exit 1
	}
	$build = Start-Process -FilePath $npm -ArgumentList 'run', 'build' -WorkingDirectory $Root -WindowStyle Hidden -Wait -PassThru `
		-RedirectStandardOutput (Join-Path $RunDir 'build.log') -RedirectStandardError (Join-Path $RunDir 'build.err.log')
	if ($build.ExitCode -ne 0) {
		Show-Message "The build failed, so $AppName didn't start.`n`nDetails: $(Join-Path $RunDir 'build.err.log')" 0x10
		exit 1
	}
}

# 4. Start the server itself (not through npm), hidden, with output in .run\.
$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $node) {
	Show-Message "Node.js was not found, so $AppName can't start." 0x10
	exit 1
}
Start-Process -FilePath $node -ArgumentList '--env-file=.env', 'build' -WorkingDirectory $Root -WindowStyle Hidden `
	-RedirectStandardOutput $outLog -RedirectStandardError $errLog | Out-Null

# 5. Wait for it to answer, then open the browser. The health check also triggers the
#    server's startup hook, which writes .run\server.pid and .run\shutdown-token.
for ($i = 0; $i -lt 30; $i++) {
	Start-Sleep -Milliseconds 500
	if (Test-AppRunning $port) {
		Open-App
		exit 0
	}
}
Show-Message "$AppName didn't respond within 15 seconds.`n`nDetails: $errLog" 0x10
exit 1
