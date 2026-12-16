# SPDX-License-Identifier: GPL-3.0-or-later
# Use a Windows x64 Developer PowerShell with the MSVC tools on PATH.
[CmdletBinding()]
param([switch]$WithVodka, [switch]$Offline)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$revision = '926b76cb0a931daeb6f8bf04cd99907f4ff2f1cf'

function Invoke-BuildStep {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed with exit code $LASTEXITCODE" }
}

Push-Location -LiteralPath $project
try {
    $npmArgs = @('ci', '--ignore-scripts', '--no-fund', '--no-audit')
    if ($Offline) { $npmArgs += '--offline' }
    Invoke-BuildStep npm.cmd $npmArgs
    Invoke-BuildStep npm.cmd @('test')
    Invoke-BuildStep npm.cmd @('run', 'build')
    Invoke-BuildStep node.exe @('scripts/stage.mjs')
    $flags = @('--edition', '2024', '--remap-path-prefix', "$env:USERPROFILE=build")
    Invoke-BuildStep rustc.exe ($flags + @('--test', 'build/native/main.rs', '-o', 'build/receiver-tests.exe'))
    Invoke-BuildStep '.\build\receiver-tests.exe' @()
    Invoke-BuildStep rustc.exe ($flags + @('-O', '-C', 'strip=symbols', 'build/native/main.rs', '-o', 'build/ApexLook.exe'))
    Write-Host 'Built build\ApexLook.exe'
    if (!$WithVodka) { return }

    $source = Join-Path $project 'build\vodka'
    $archive = Join-Path $project 'upstream.zip'
    if (Test-Path -LiteralPath $source) { throw 'Use a fresh checkout. build\vodka already exists.' }
    if (Test-Path -LiteralPath $archive) {
        # Verify the exact upstream snapshot in this release's source bundle.
        if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne '59EC58CBFF1CB750F52B8110705F6BAC0F54512D64532049C4AA92415332898F') {
            throw 'Unexpected upstream archive checksum'
        }
        New-Item -ItemType Directory -Path $source | Out-Null
        Expand-Archive -LiteralPath $archive -DestinationPath $source
        Invoke-BuildStep git.exe @('-C', $source, 'init', '--quiet')
    } else {
        if ($Offline) { throw 'The offline runner build needs upstream.zip from the source bundle.' }
        Invoke-BuildStep git.exe @('-c', 'core.autocrlf=false', 'clone', '--depth', '1', '--branch', 'v0.7.5',
            'https://github.com/skuza-oss/vodka.git', $source)
        $head = git.exe -C $source rev-parse HEAD
        if ($LASTEXITCODE -ne 0 -or $head -ne $revision) { throw 'Unexpected VODKA revision' }
    }
    $patch = Join-Path $project 'integrations\vodka\camera.patch'
    Invoke-BuildStep git.exe @('-C', $source, 'apply', '--check', $patch)
    Invoke-BuildStep git.exe @('-C', $source, 'apply', $patch)
    Invoke-BuildStep node.exe @('scripts/stage.mjs', $source)

    Push-Location -LiteralPath $source
    try {
        $env:VODKA_BUILD_ID = '926b76c-apexlook-web'
        $env:CARGO_ENCODED_RUSTFLAGS = '--remap-path-prefix=' + $env:USERPROFILE + '=build' + [char]31 + '-Cdebuginfo=0'
        $env:CARGO_PROFILE_RELEASE_DEBUG = '0'
        $env:CARGO_PROFILE_RELEASE_STRIP = 'symbols'
        $env:CARGO_PROFILE_RELEASE_LTO = 'thin'
        $env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '8'
        $env:CARGO_TARGET_DIR = Join-Path $source 'target'
        $common = @('--release', '--locked', '--target', 'x86_64-pc-windows-msvc')
        if ($Offline) { $common += '--offline' }
        Invoke-BuildStep cargo.exe (@('test') + $common + @('-p', 'larp-hle', '--lib', 'mouselook::apexlook'))
        Invoke-BuildStep cargo.exe (@('build') + $common + @('-p', 'larp', '--bin', 'vodka'))
        Copy-Item -LiteralPath 'target\x86_64-pc-windows-msvc\release\vodka.exe' -Destination '..\vodka.exe'
        Copy-Item -LiteralPath 'target\shader-replace' -Destination '..\shader-replace' -Recurse
        Write-Host 'Built build\vodka.exe and build\shader-replace'
    } finally { Pop-Location }
} finally { Pop-Location }
