param(
    [string]$Workspace = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
)

$ErrorActionPreference = 'Stop'
$space = Resolve-Path (Join-Path $PSScriptRoot '..')
$vendorDir = Join-Path $space 'vendor'
if (Test-Path $vendorDir) { Remove-Item -Recurse -Force $vendorDir }
New-Item -ItemType Directory -Path $vendorDir | Out-Null

$packages = @(
    @{ src = 'lemon-actions\packages\core-combinator';           dst = 'core-combinator' },
    @{ src = 'lemon-actions\packages\core-combinator-sdk';       dst = 'core-combinator-sdk' },
    @{ src = 'lemon-actions\packages\lemon-contracts';           dst = 'lemon-contracts' },
    @{ src = 'lemon-actions\packages\lemon-media-hub-neurons';   dst = 'lemon-media-hub-neurons' },
    @{ src = 'lemon-actions\packages\lemon-seasons-neurons';     dst = 'seasons-neurons' },
    @{ src = 'lemon-space\packages\space-sdk';                   dst = 'space-sdk' },
    @{ src = 'lemon-themes';                                     dst = 'lemon-themes' },
    @{ src = 'lemon-heroes\packages\heroes-sdk';                 dst = 'heroes-sdk' },
    @{ src = 'lemon-tasks\packages\tasks-sdk';                   dst = 'tasks-sdk' },
    @{ src = 'lemon-tasks\web\projects\tasks-ui';                dst = 'tasks-ui'; noDist = $true },
    @{ src = 'lemon-universe\packages\universe-ui';              dst = 'universe-ui' }
)

foreach ($p in $packages) {
    $src = Join-Path $Workspace $p.src
    $dst = Join-Path $vendorDir $p.dst
    if (-not (Test-Path $src)) { throw "Missing vendor source: $src" }
    if (-not $p.noDist) {
        $dist = Join-Path $src 'dist'
        if (-not (Test-Path $dist)) { throw "Missing dist in $src (build it first)" }
    }
    robocopy $src $dst /E /NFL /NDL /NJH /NJS /XD node_modules .angular .git dist-test /XF *.log | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed for $src (exit $LASTEXITCODE)" }
    Write-Host ("vendored {0} -> vendor/{1} ({2} files)" -f $p.src, $p.dst, (Get-ChildItem $dst -Recurse -File).Count)
}

Write-Host "Vendor ready: $vendorDir" -ForegroundColor Green
