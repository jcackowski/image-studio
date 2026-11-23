# Stops AI Image Studio: a graceful shutdown first, a forced stop only if that doesn't finish.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File scripts\stop.ps1 [-Quiet]
param([switch]$Quiet)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$port = Get-AppPort
$pidFile = Join-Path $RunDir 'server.pid'
$tokenFile = Join-Path $RunDir 'shutdown-token'

function Say([string]$Text, [int]$Icon = 0x40) {
	Show-Message $Text $Icon 4
}

# 1. Not running: say so and clear stale files.
if (-not (Test-AppRunning $port)) {
	Remove-RunFiles
	Say "$AppName isn't running."
	exit 0
}

# 2. Graceful shutdown with the token the server wrote at startup.
$graceful = $false
if (Test-Path $tokenFile) {
	$token = (Get-Content $tokenFile -Raw).Trim()
	try {
		# Sent as JSON: SvelteKit's production CSRF check refuses form-type POSTs that carry no Origin,
		# which is what a bodyless PowerShell POST looks like. The app's own token check still applies.
		Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$port/api/shutdown" -Headers @{ 'x-shutdown-token' = $token } `
			-ContentType 'application/json' -Body '{}' -TimeoutSec 5 | Out-Null
		# adapter-node waits up to SHUTDOWN_TIMEOUT (30 s by default) for open requests.
		for ($i = 0; $i -lt 70; $i++) {
			Start-Sleep -Milliseconds 500
			if (-not (Test-PortInUse $port)) { $graceful = $true; break }
		}
	} catch {
		# Fall through to the forced stop below.
	}
}

# 3. Forced stop of the saved process if it's still up.
if (-not $graceful) {
	if (Test-Path $pidFile) {
		$serverPid = [int](Get-Content $pidFile -Raw).Trim()
		Stop-Process -Id $serverPid -Force -ErrorAction SilentlyContinue
		Start-Sleep -Milliseconds 500
	}
	if (Test-PortInUse $port) {
		Say "$AppName didn't stop. Close the node.exe process listening on port $port from Task Manager." 0x10
		exit 1
	}
	Remove-RunFiles
	Say "$AppName was stopped by force; the graceful shutdown didn't finish." 0x30
	exit 0
}

Remove-RunFiles
Say "$AppName stopped."
exit 0
