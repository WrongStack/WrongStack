# WrongStack standalone installer (Windows).
#
#   irm https://wrongstack.com/install.ps1 | iex
#
# Environment:
#   WSTACK_VERSION      release to install, e.g. 1.0.21 (default: latest)
#   WSTACK_INSTALL_DIR  target directory (default: %USERPROFILE%\.wrongstack\bin)
#   WSTACK_DOWNLOAD_BASE  mirror serving the release assets (overrides the version URL)
#   WSTACK_NO_MODIFY_PATH=1  leave the user PATH untouched
#
# Downloads the single self-contained executable, verifies it against the
# release's SHA256SUMS, installs it as wstack.exe with a `wrongstack` alias and
# adds the directory to the user PATH. No Node.js or npm is required.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$Repo = 'WrongStack/WrongStack'
$InstallDir = if ($env:WSTACK_INSTALL_DIR) { $env:WSTACK_INSTALL_DIR } else { Join-Path $HOME '.wrongstack\bin' }
# Windows on ARM gets the native arm64 build. A release that predates it has
# no arm64 entry in SHA256SUMS; the x64 build then runs under emulation.
# PROCESSOR_ARCHITEW6432 is set when this shell is itself an x64 process on ARM.
$Arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
$Assets = if ($Arch -eq 'ARM64') { @('wstack-windows-arm64.exe', 'wstack-windows-x64.exe') } else { @('wstack-windows-x64.exe') }
$Base = if ($env:WSTACK_DOWNLOAD_BASE) {
  $env:WSTACK_DOWNLOAD_BASE.TrimEnd('/')
} elseif ($env:WSTACK_VERSION) {
  "https://github.com/$Repo/releases/download/v$($env:WSTACK_VERSION.TrimStart('v'))"
} else {
  "https://github.com/$Repo/releases/latest/download"
}

# Move $Dir to the front of the user environment variable $Name; true if it
# changed. Reads and writes the registry value itself: the
# [Environment]::Get/SetEnvironmentVariable pair expands %VAR% on read and
# stores REG_SZ on write, which froze every %JAVA_HOME%\bin-style entry of the
# user PATH to its current value (or left it a literal never expanded again).
function Update-UserPath([string]$Name, [string]$Dir) {
  $Key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment')
  try {
    $Raw = [string]$Key.GetValue($Name, '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
    $Want = $Dir.TrimEnd('\')
    $Entries = @($Raw -split ';' | Where-Object { $_ })
    $IsDir = { param($Entry) [Environment]::ExpandEnvironmentVariables($Entry).TrimEnd('\') -eq $Want }
    if ($Entries.Count -gt 0 -and (& $IsDir $Entries[0])) { return $false }
    $Others = @($Entries | Where-Object { -not (& $IsDir $_) })
    $Key.SetValue($Name, ((@($Dir) + $Others) -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)
  } finally {
    $Key.Close()
  }
  # Tell Explorer (and so every new terminal) that the environment changed.
  if (-not ('WStackInstall.Native' -as [type])) {
    Add-Type -Namespace WStackInstall -Name Native -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)]
public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, UIntPtr wParam, string lParam, uint flags, uint timeout, out UIntPtr result);
'@
  }
  $Result = [UIntPtr]::Zero
  [void][WStackInstall.Native]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$Result)
  return $true
}

$Tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("wstack-install-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $Tmp | Out-Null
try {
  $Sums = Join-Path $Tmp 'SHA256SUMS'
  Invoke-WebRequest -Uri "$Base/SHA256SUMS" -OutFile $Sums -UseBasicParsing
  $SumLines = Get-Content $Sums

  $Asset = $null
  $ExpectedMatches = @()
  foreach ($Candidate in $Assets) {
    $ExpectedMatches = @()
    foreach ($Line in $SumLines) {
      $Parts = $Line.Trim() -split '\s+', 2
      if ($Parts.Count -eq 2 -and $Parts[1].TrimStart('*') -eq $Candidate) {
        $ExpectedMatches += $Parts[0].ToLower()
      }
    }
    if ($ExpectedMatches.Count -gt 0) { $Asset = $Candidate; break }
  }
  if (-not $Asset) { throw "SHA256SUMS has no entry for $($Assets -join ' or ')" }
  if ($ExpectedMatches.Count -ne 1) {
    throw "SHA256SUMS must contain exactly one entry for $Asset"
  }
  $Expected = $ExpectedMatches[0]

  Write-Host "Downloading $Asset..."
  $Exe = Join-Path $Tmp $Asset
  Invoke-WebRequest -Uri "$Base/$Asset" -OutFile $Exe -UseBasicParsing
  $Actual = (Get-FileHash -Algorithm SHA256 $Exe).Hash.ToLower()
  if ($Expected -ne $Actual) { throw "checksum mismatch for $Asset" }

  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  $Target = Join-Path $InstallDir 'wstack.exe'
  if (Test-Path $Target) {
    # A running wstack.exe cannot be overwritten, but it can be renamed.
    $Aside = "$Target.old"
    Remove-Item -Force $Aside -ErrorAction SilentlyContinue
    Move-Item -Force $Target $Aside
  }
  Move-Item -Force $Exe $Target
  Set-Content -Path (Join-Path $InstallDir 'wrongstack.cmd') -Value "@`"%~dp0wstack.exe`" %*" -Encoding Ascii

  $VersionOutput = & $Target version 2>$null
  $BinaryExitCode = $LASTEXITCODE
  $Version = $VersionOutput | Select-Object -First 1
  if ($BinaryExitCode -ne 0 -or -not $Version) {
    throw 'The installed binary could not run. Legacy packages have not been removed.'
  }
  # Change PATH only after the new binary has successfully run.
  $SessionHasInstallDir = @($env:Path -split ';' | Where-Object { $_ -and $_.TrimEnd('\') -eq $InstallDir.TrimEnd('\') }).Count -gt 0
  if (-not $env:WSTACK_NO_MODIFY_PATH) {
    if (Update-UserPath -Name 'Path' -Dir $InstallDir) {
      $SessionOthers = @($env:Path -split ';' | Where-Object { $_ -and $_.TrimEnd('\') -ne $InstallDir.TrimEnd('\') })
      $env:Path = (@($InstallDir) + $SessionOthers) -join ';'
      Write-Host "Put $InstallDir first on your user PATH (open a new terminal to pick it up)."
    } elseif (-not $SessionHasInstallDir) {
      # The user PATH already has it; only this terminal has not reloaded it.
      Write-Host "$InstallDir is already on your user PATH; open a new terminal to use wstack."
    }
  } elseif (-not $SessionHasInstallDir) {
    # WSTACK_NO_MODIFY_PATH: install.sh prints the line to add, so do the same.
    Write-Host ""
    Write-Host "WARNING: $InstallDir is not on your PATH. Editors, ACP clients and MCP bridges start wstack by name:" -ForegroundColor Yellow
    Write-Host "  Add it to your user PATH (System Properties -> Environment Variables) and open a new terminal."
  }
  Write-Host ""
  Write-Host "Installed $Version -> $Target"

  # Globals left by the old npm distribution (wrongstack / @wrongstack/cli via
  # npm, pnpm, yarn or bun) carry their own wstack shim that keeps shadowing
  # this binary, so they get removed. An interactive session is asked first
  # (default yes); a non-interactive run removes them without asking.
  $OldInstalls = @()
  foreach ($Pm in 'npm', 'pnpm', 'yarn', 'bun') {
    if (-not (Get-Command $Pm -ErrorAction SilentlyContinue)) { continue }
    $Root = $null
    try {
      switch ($Pm) {
        'npm' { $Root = & npm root -g 2>$null | Select-Object -First 1 }
        'pnpm' { $Root = & pnpm root -g 2>$null | Select-Object -First 1 }
        'yarn' {
          $YarnDir = & yarn global dir 2>$null | Select-Object -First 1
          if ($YarnDir) { $Root = Join-Path $YarnDir 'node_modules' }
        }
        'bun' {
          $BunHome = if ($env:BUN_INSTALL) { $env:BUN_INSTALL } else { Join-Path $HOME '.bun' }
          $Root = Join-Path $BunHome 'install\global\node_modules'
        }
      }
    } catch { $Root = $null }
    if (-not $Root) { continue }
    foreach ($Pkg in 'wrongstack', '@wrongstack/cli') {
      if (Test-Path -PathType Leaf (Join-Path $Root "$Pkg\package.json")) {
        $OldInstalls += [pscustomobject]@{ Pm = $Pm; Pkg = $Pkg }
      }
    }
  }

  if ($OldInstalls.Count -gt 0) {
    Write-Host ""
    Write-Host "Old WrongStack installs from the npm era are still on this machine:" -ForegroundColor Yellow
    $OldInstalls | ForEach-Object { Write-Host "  $($_.Pkg)  ($($_.Pm) global)" }
    Write-Host "They shadow the standalone binary, so they are coming off."
    $Answer = 'y'
    if (-not $env:WSTACK_MIGRATION -and [Environment]::UserInteractive -and -not [Console]::IsInputRedirected) {
      try { $Answer = Read-Host 'Uninstall them now? [Y/n]' } catch { $Answer = 'y' }
    }
    if ($Answer -match '^[nN]') {
      Write-Host "Kept. Until they are gone, wstack may keep running the old version." -ForegroundColor Yellow
    } else {
      $CleanupFailed = $false
      foreach ($Old in $OldInstalls) {
        $PmArgs = switch ($Old.Pm) {
          'npm' { @('uninstall', '-g', $Old.Pkg) }
          'pnpm' { @('remove', '-g', $Old.Pkg) }
          'yarn' { @('global', 'remove', $Old.Pkg) }
          'bun' { @('remove', '-g', $Old.Pkg) }
        }
        $Line = "$($Old.Pm) $($PmArgs -join ' ')"
        Write-Host "Uninstalling: $Line"
        $Ok = $false
        try { & $Old.Pm @PmArgs *> $null; $Ok = ($LASTEXITCODE -eq 0) } catch { $Ok = $false }
        if (-not $Ok) {
          $CleanupFailed = $true
          Write-Host "Failed (stop any running wstack and retry): $Line" -ForegroundColor Yellow
        }
      }
      if ($CleanupFailed -and $env:WSTACK_MIGRATION) {
        throw 'Binary installed, but legacy package cleanup is incomplete. Run the printed uninstall commands after stopping other WrongStack processes.'
      }
    }
  }

  # Anything else still reachable can shadow this one (the machine PATH is
  # searched before the user PATH).
  $Shadows = @(Get-Command wstack, wrongstack -All -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -and -not $_.Source.StartsWith($InstallDir, [StringComparison]::OrdinalIgnoreCase) } |
    ForEach-Object { $_.Source } | Sort-Object -Unique)
  if ($Shadows.Count -gt 0) {
    Write-Host ""
    Write-Host "Other WrongStack installs are still reachable and may run instead of this one:" -ForegroundColor Yellow
    $Shadows | ForEach-Object { Write-Host "  $_" }
  }
  Write-Host "Update later with: wstack update"
} finally {
  Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue
}
