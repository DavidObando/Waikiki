<#
.SYNOPSIS
    Builds a self-contained Windows zip and optional Inno Setup installer for Waikiki.
.PARAMETER Runtime
    win-x64 (default) or win-arm64. Goo ships native libraries for both.
.PARAMETER Configuration
    Release (default) or Debug.
.PARAMETER OutputDir
    Where artifacts are written. Default: ./artifacts
.PARAMETER CreateInstaller
    Run Inno Setup 6 (iscc.exe) to produce a Setup.exe installer alongside the zip.
.PARAMETER SigningCertThumbprint
    Optional certificate thumbprint in the Windows certificate store to sign Waikiki.exe and Setup.exe.
.PARAMETER TimestampServer
    RFC 3161 timestamp server URL used during code signing.
#>
param(
    [string]$Runtime = "win-x64",
    [string]$Configuration = "Release",
    [string]$OutputDir = "./artifacts",
    [switch]$CreateInstaller,
    [string]$SigningCertThumbprint,
    [string]$TimestampServer = "http://timestamp.digicert.com"
)

$ErrorActionPreference = "Stop"
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$appDir = Join-Path $repoRoot "src/Waikiki.App"
$project = Join-Path $appDir "Waikiki.App.gsproj"

function Find-SignTool {
    $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $patterns = @(
        "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe",
        "${env:ProgramFiles}\Windows Kits\10\bin\*\x64\signtool.exe"
    )
    foreach ($pattern in $patterns) {
        $found = Get-Item $pattern -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
        if ($found) { return $found.FullName }
    }
    return $null
}

function Find-Iscc {
    $cmd = Get-Command iscc.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $candidates = @(
        "${env:LOCALAPPDATA}\Programs\Inno Setup 6\ISCC.exe",
        "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
        "${env:ProgramFiles}\Inno Setup 6\ISCC.exe"
    )
    foreach ($p in $candidates) {
        if (Test-Path $p) { return $p }
    }
    return $null
}

Push-Location $repoRoot
try {
    dotnet tool restore | Out-Null
    $version = (dotnet nbgv get-version -v SimpleVersion --project $appDir).Trim()
    Write-Host "=== Waikiki Windows build: $version ($Runtime, $Configuration) ==="

    New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
    $OutputDir = (Resolve-Path $OutputDir).Path
    $name = "Waikiki-$version-$Runtime"
    $stage = Join-Path $OutputDir $name
    if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
    $zip = Join-Path $OutputDir "$name.zip"
    if (Test-Path $zip) { Remove-Item -Force $zip }
    $installer = Join-Path $OutputDir "$name-Setup.exe"
    if (Test-Path $installer) { Remove-Item -Force $installer }

    dotnet publish $project -c $Configuration -r $Runtime --self-contained true `
        -p:PublishSingleFile=false -p:PublishTrimmed=false -o $stage
    if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed" }

    $signtool = $null
    if ($SigningCertThumbprint) {
        $signtool = Find-SignTool
        if (-not $signtool) { throw "signtool.exe not found. Install the Windows SDK or add signtool to PATH." }
        $exePath = Join-Path $stage "Waikiki.exe"
        & $signtool sign /sha1 $SigningCertThumbprint /fd sha256 /tr $TimestampServer /td sha256 $exePath
        if ($LASTEXITCODE -ne 0) { throw "Code signing failed for $exePath" }
    }

    Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip

    if ($CreateInstaller) {
        $iscc = Find-Iscc
        if (-not $iscc) { throw "Inno Setup (iscc.exe) not found. Install Inno Setup 6 or add it to PATH." }
        $issFile = Join-Path $repoRoot "src/InnoSetup/Waikiki setup.iss"
        if (-not (Test-Path $issFile)) { throw "Inno Setup script not found: $issFile" }
        $arch = $Runtime -replace '^win-', ''
        & $iscc $issFile `
            "/DMyAppVersion=$version" `
            "/DMySourceDir=$stage" `
            "/DMyArchitecture=$arch" `
            "/O$OutputDir"
        if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed with exit code $LASTEXITCODE" }
        if ($SigningCertThumbprint -and $signtool -and (Test-Path $installer)) {
            & $signtool sign /sha1 $SigningCertThumbprint /fd sha256 /tr $TimestampServer /td sha256 $installer
            if ($LASTEXITCODE -ne 0) { throw "Code signing failed for $installer" }
        }
    }

    Remove-Item -Recurse -Force $stage
    Write-Host ""
    Write-Host "Artifacts:"
    Write-Host "  Zip:       $zip"
    if ($CreateInstaller -and (Test-Path $installer)) {
        Write-Host "  Installer: $installer"
    }
}
finally {
    Pop-Location
}
