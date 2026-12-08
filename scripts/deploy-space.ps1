param(
    [string]$DockerHost = 'tcp://192.168.1.100:2375',
    [switch]$SkipVendor,
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$env:DOCKER_HOST = $DockerHost
$space = Resolve-Path (Join-Path $PSScriptRoot '..')
Push-Location $space
try {
    if (-not $SkipVendor) {
        & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'prepare-vendor.ps1')
        if ($LASTEXITCODE -ne 0) { throw 'prepare-vendor failed' }
    }

    if (-not $SkipBuild) {
        docker compose --progress plain -p lemon-space -f docker-compose.remote.yml build api web
        if ($LASTEXITCODE -ne 0) { throw 'docker compose build failed' }
    }

    docker compose -p lemon-space -f docker-compose.remote.yml up -d
    if ($LASTEXITCODE -ne 0) { throw 'docker compose up failed' }

    Start-Sleep -Seconds 8
    $health = Invoke-RestMethod 'http://192.168.1.100:3040/api/space/health' -TimeoutSec 20
    Write-Host ("API health: status={0} bases={1} tasks={2}" -f $health.status, $health.bases, $health.tasks) -ForegroundColor Green

    $web = Invoke-WebRequest 'http://192.168.1.100:4240/' -UseBasicParsing -TimeoutSec 20
    Write-Host ("Web :4240 -> HTTP {0}" -f $web.StatusCode) -ForegroundColor Green

    $proxy = Invoke-RestMethod 'http://192.168.1.100:4240/api/space/health' -TimeoutSec 20
    Write-Host ("Web proxy /api/space/health -> {0}" -f $proxy.status) -ForegroundColor Green
} finally {
    Pop-Location
}
