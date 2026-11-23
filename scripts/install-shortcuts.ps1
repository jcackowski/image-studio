# Creates "AI Image Studio - Start" and "AI Image Studio - Stop" in a Start menu folder.
# Run once; running it again replaces them. Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install-shortcuts.ps1

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$folder = Join-Path ([Environment]::GetFolderPath('Programs')) $AppName
New-Item -ItemType Directory -Force -Path $folder | Out-Null

$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$shell = New-Object -ComObject WScript.Shell

$shortcuts = @(
	@{ Name = "$AppName - Start"; Script = 'start.ps1'; Icon = 'imageres.dll,-1023'; Description = "Start $AppName and open it in the browser" },
	@{ Name = "$AppName - Stop"; Script = 'stop.ps1'; Icon = 'imageres.dll,-5337'; Description = "Stop $AppName" }
)

foreach ($s in $shortcuts) {
	$path = Join-Path $folder "$($s.Name).lnk"
	$lnk = $shell.CreateShortcut($path)
	$lnk.TargetPath = $powershell
	$lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $PSScriptRoot $s.Script)`""
	$lnk.WorkingDirectory = $Root
	$lnk.WindowStyle = 7 # minimized, so the brief PowerShell start-up isn't a full window
	$lnk.IconLocation = $s.Icon
	$lnk.Description = $s.Description
	$lnk.Save()
	Write-Output "Created $path"
}
