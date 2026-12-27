# Installs crdesk from its latest GitHub release on Windows, for the current user, without admin:
#
#   irm https://crdesk.dev/install.ps1 | iex
#
# It downloads crdesk.exe for this system (x86-64 or ARM64), checks it against the checksum GitHub
# publishes for it, puts it in %LOCALAPPDATA%\Programs\crdesk, and adds that folder to your PATH.
# Run it again, or run `crdesk update`, to update.
#   CRDESK_BIN       the folder for crdesk.exe; then your PATH is left as it is
#   CRDESK_VERSION   a release to install, like 0.4.0 (default: the latest)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # the progress bar makes downloads much slower
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$repo = 'localhosthermit/crdesk'
$api = if ($env:CRDESK_API) { $env:CRDESK_API } else { 'https://api.github.com' } # another server with GitHub's API, for tests
$bin = if ($env:CRDESK_BIN) { $env:CRDESK_BIN } else { Join-Path $env:LOCALAPPDATA 'Programs\crdesk' }

# the machine's architecture, also when this PowerShell runs as x64 on an arm64 machine
$machine = try { [string][Runtime.InteropServices.RuntimeInformation]::OSArchitecture } catch { $env:PROCESSOR_ARCHITECTURE }
$arch = switch -regex ($machine) {
  '^(X64|AMD64)$' { 'x64' }
  '^(Arm64|ARM64)$' { 'arm64' }
  default { throw "crdesk install: no crdesk build for $machine" }
}

$url = if ($env:CRDESK_VERSION) { "$api/repos/$repo/releases/tags/v$($env:CRDESK_VERSION -replace '^v', '')" } else { "$api/repos/$repo/releases/latest" }
$release = Invoke-RestMethod -Uri $url -Headers @{ 'User-Agent' = 'crdesk-install' }
$version = $release.tag_name -replace '^v', ''
$name = "crdesk-$version-windows-$arch.exe"
$asset = $release.assets | Where-Object { $_.name -eq $name } | Select-Object -First 1
if (-not $asset -or $asset.digest -notmatch '^sha256:') { throw "crdesk install: crdesk $version has no $name with a checksum" }

$exe = Join-Path $bin 'crdesk.exe'
$previous = if (Test-Path $exe) { (& $exe --version 2>$null) -join '' } else { '' }
if ($previous -eq $version) {
  Write-Host "crdesk $version is already installed"
} else {
  New-Item -ItemType Directory -Force -Path $bin | Out-Null
  $tmp = Join-Path $bin ".crdesk-$PID.exe"
  $mb = if ($asset.size) { " ($([math]::Floor($asset.size / 1MB)) MB)" } else { '' }
  Write-Host "downloading crdesk $version for windows-$arch$mb..."
  try {
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $tmp -UseBasicParsing
    $got = (Get-FileHash -Path $tmp -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($got -ne $asset.digest.Substring(7)) { throw "crdesk install: the download's checksum doesn't match the release" }
    # A running crdesk.exe can't be overwritten, but it can be renamed out of the way.
    if (Test-Path $exe) {
      Remove-Item "$exe.old" -Force -ErrorAction SilentlyContinue
      Move-Item -Force $exe "$exe.old"
    }
    Move-Item $tmp $exe
  } finally {
    Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  }
  Remove-Item "$exe.old" -Force -ErrorAction SilentlyContinue # still in use if crdesk is running; crdesk removes it later
  Write-Host "installed crdesk $version at $exe"

  $path = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($env:CRDESK_BIN) {
    if (-not (($env:Path -split ';') -contains $bin)) { Write-Host "$bin isn't on your PATH: add it to run crdesk" }
  } elseif (-not (($path -split ';') -contains $bin)) {
    [Environment]::SetEnvironmentVariable('Path', ($(if ($path) { "$path;" } else { '' }) + $bin), 'User')
    $env:Path = "$env:Path;$bin"
    Write-Host "added $bin to your PATH; open a new terminal to use crdesk there"
  }
  if (-not $previous) {
    Write-Host 'start it in a repo with: crdesk up'
    Write-Host 'then set up your coding agent once, e.g.: crdesk install claude-code (crdesk install lists the others)'
  }
}
