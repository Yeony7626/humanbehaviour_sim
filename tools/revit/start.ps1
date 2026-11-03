param(
    [Parameter(Mandatory=$true)][string]$ModelPath,
    [Parameter(Mandatory=$true)][string]$SessionRoot,
    [Parameter(Mandatory=$true)][string]$Python,
    [string]$Origin = 'http://127.0.0.1:5175',
    [string]$RevitRoot = 'C:\Program Files\Autodesk\Revit 2026',
    [string]$AssemblyPath = '',
    [string]$PythonPackages = '',
    [string]$EnclosureLevelId = '',
    [string[]]$EnclosureLevelIds = @(),
    [string[]]$GradeLevelIds = @()
)
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
if (!$AssemblyPath) { $AssemblyPath = Join-Path $PSScriptRoot 'addin/bin/Release/net10.0-windows/BehaviorSim.Revit.dll' }
$assembly = (Resolve-Path -LiteralPath $AssemblyPath).Path
$model = (Resolve-Path -LiteralPath $ModelPath).Path
New-Item -ItemType Directory -Path $SessionRoot -Force | Out-Null
$session = (Resolve-Path -LiteralPath $SessionRoot).Path
if (Get-Process -Name Revit -ErrorAction SilentlyContinue) { throw 'Close Revit after saving your work, then launch this connector. It does not attach to an already running instance.' }
$config = Join-Path $session 'config.json'
$captureConfig = @{ sessionRoot=$session; modelPath=$model }
if ($EnclosureLevelId) { $captureConfig.enclosureLevelId=$EnclosureLevelId }
if ($EnclosureLevelIds.Count) { $captureConfig.enclosureLevelIds=$EnclosureLevelIds }
if ($GradeLevelIds.Count) { $captureConfig.gradeLevelIds=$GradeLevelIds }
$captureConfig | ConvertTo-Json | Set-Content -LiteralPath $config -Encoding utf8
$addinFolder = Join-Path $env:APPDATA 'Autodesk/Revit/Addins/2026'
New-Item -ItemType Directory -Path $addinFolder -Force | Out-Null
$escapedAssembly = [System.Security.SecurityElement]::Escape($assembly)
$manifest = '<RevitAddIns><AddIn Type="Application"><Name>Behavior Sim Read-only Connector</Name><Assembly>' + $escapedAssembly + '</Assembly><AddInId>8BCC92F9-E18B-471F-B2F8-91E429193D01</AddInId><FullClassName>BehaviorSim.Revit.App</FullClassName><VendorId>BSIM</VendorId><VendorDescription>Local floor review connector</VendorDescription></AddIn></RevitAddIns>'
Set-Content -LiteralPath (Join-Path $addinFolder 'BehaviorSim.addin') -Value $manifest -Encoding utf8
$env:BEHAVIOR_SIM_REVIT_CONFIG = $config
Start-Process -FilePath (Join-Path $RevitRoot 'Revit.exe') -WindowStyle Hidden | Out-Null
$env:PYTHONPATH = $repoRoot + [IO.Path]::PathSeparator + $PythonPackages
Push-Location $repoRoot
try { & $Python -m tools.revit.bridge.serve --session $session --origin $Origin }
finally { Pop-Location }
