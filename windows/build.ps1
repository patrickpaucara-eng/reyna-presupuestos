param(
  [string]$Html = (Join-Path $PSScriptRoot '..\dist\Presupuestos.html'),
  [string]$Output = (Join-Path $PSScriptRoot '..\windows-output')
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$htmlPath = (Resolve-Path -LiteralPath $Html).Path
$htmlHash = (Get-FileHash -LiteralPath $htmlPath -Algorithm SHA256).Hash.ToLowerInvariant()
$outputPath = [IO.Path]::GetFullPath($Output)
New-Item -ItemType Directory -Force -Path $outputPath | Out-Null
$exe = Join-Path $outputPath 'ReynaPresupuestos.exe'
$publishedHtml = Join-Path $outputPath 'Presupuestos.html'
$manifest = Join-Path $outputPath 'SHA256SUMS.txt'
$report = Join-Path $outputPath 'WINDOWS_SMOKE.txt'
foreach ($path in @($exe, $manifest, $report)) {
  if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
}

# csc from the already installed .NET Framework 4.x: no runtime or build-time downloads.
$candidatePaths = @(
  (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
  (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$csc = $candidatePaths | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $csc) { throw 'No se halló el compilador de .NET Framework 4.x.' }
& $csc /nologo /target:winexe /platform:anycpu /optimize+ /warnaserror+ /codepage:65001 "/out:$exe" "/resource:$htmlPath,REYNA.Presupuestos.html" (Join-Path $PSScriptRoot 'Launcher.cs')
if ($LASTEXITCODE -ne 0) { throw "csc failed: $LASTEXITCODE" }

# Start the actual binary as a GUI process with an expected source checksum; wait for
# its exit code and require its explicit report rather than trusting the compile.
$negativeReportPath = Join-Path ([IO.Path]::GetTempPath()) ("reyna-negative-" + [guid]::NewGuid() + ".txt")
function Invoke-LauncherSmoke($ExpectedHash, $LogPath) {
  $p = Start-Process -FilePath $exe -ArgumentList @('--self-test', $ExpectedHash, ('"{0}"' -f $LogPath)) -PassThru
  if (-not $p.WaitForExit(20000)) {
    $p.Kill()
    throw 'El EXE no terminó la autoprueba en 20 segundos.'
  }
  return $p.ExitCode
}

try {
  $positive = Invoke-LauncherSmoke $htmlHash $report
  if ($positive -ne 0 -or -not (Test-Path -LiteralPath $report)) { throw "EXE smoke failed: $positive" }
  $smoke = Get-Content -LiteralPath $report -Raw
  if ($smoke -notmatch '^PASS: exact Windows EXE' -or $smoke -notmatch ("html\.sha256=" + $htmlHash)) {
    throw 'El informe de prueba no certifica el HTML esperado.'
  }

  $badHash = ('0' * 64)
  if ($badHash -eq $htmlHash) { $badHash = ('1' * 64) }
  $negative = Invoke-LauncherSmoke $badHash $negativeReportPath
  if ($negative -ne 1 -or -not (Test-Path -LiteralPath $negativeReportPath) -or
      (Get-Content -LiteralPath $negativeReportPath -Raw) -notmatch 'Embedded HTML SHA-256 differs') {
    throw 'El EXE no rechazó correctamente el hash alterado.'
  }
  Add-Content -LiteralPath $report -Encoding ASCII -Value "PASS: altered expected SHA-256 rejected (exit 1)."
}
finally {
  if (Test-Path -LiteralPath $negativeReportPath) { Remove-Item -LiteralPath $negativeReportPath }
}

Copy-Item -LiteralPath $htmlPath -Destination $publishedHtml -Force
if ((Get-FileHash -LiteralPath $publishedHtml -Algorithm SHA256).Hash -ne $htmlHash) {
  throw 'El HTML distribuible cambió durante la compilación.'
}
$exeHash = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
Add-Content -LiteralPath $report -Encoding ASCII -Value @("exe.sha256=$exeHash", "source.commit=$env:GITHUB_SHA")
@(
  "$exeHash  ReynaPresupuestos.exe",
  "$htmlHash  Presupuestos.html",
  "$((Get-FileHash -LiteralPath $report -Algorithm SHA256).Hash.ToLowerInvariant())  WINDOWS_SMOKE.txt"
) | Set-Content -LiteralPath $manifest -Encoding ASCII
Get-Content -LiteralPath $report
