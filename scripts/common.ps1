# Shared helpers for start.ps1 and stop.ps1. Windows PowerShell 5.1 compatible.

$Root = Split-Path -Parent $PSScriptRoot
$RunDir = Join-Path $Root '.run'
$AppName = 'AI Image Studio'

function Get-AppPort {
	$envFile = Join-Path $Root '.env'
	if (Test-Path $envFile) {
		$line = Get-Content $envFile | Where-Object { $_ -match '^\s*PORT\s*=\s*(\d+)\s*$' } | Select-Object -First 1
		if ($line -and $line -match '(\d+)') { return [int]$Matches[1] }
	}
	return 5199
}

# True when this app answers /api/health on the port.
function Test-AppRunning([int]$Port) {
	try {
		$res = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
		return $res.app -eq 'image-studio'
	} catch {
		return $false
	}
}

function Test-PortInUse([int]$Port) {
	return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

# A small message box. The scripts run hidden, so this is how they report back.
# $Seconds > 0 closes it on its own. Icon: 0x40 info, 0x30 warning, 0x10 error.
function Show-Message([string]$Text, [int]$Icon = 0x40, [int]$Seconds = 0) {
	# -Quiet on the calling script prints instead, for use from a terminal or tests.
	if ($script:Quiet) {
		Write-Output $Text
		return
	}
	$shell = New-Object -ComObject WScript.Shell
	[void]$shell.Popup($Text, $Seconds, $AppName, $Icon)
}

function Remove-RunFiles {
	foreach ($name in 'server.pid', 'shutdown-token') {
		$file = Join-Path $RunDir $name
		if (Test-Path $file) { Remove-Item $file -Force }
	}
}
