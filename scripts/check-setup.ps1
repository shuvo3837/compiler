# CodeCompileX local setup check (Windows PowerShell 5.1+ / PowerShell 7).
# Local development only (not used by the online deployment). Read-only: reports what is installed and running; changes nothing.
# Usage from the project root:
#   powershell -ExecutionPolicy Bypass -File scripts\check-setup.ps1

$ErrorActionPreference = 'Continue'
$image = 'unicompiler-toolchain:local'
$ok = $true

function Write-Check($label, $passed, $detail) {
    $mark = if ($passed) { '[ OK ]' } else { '[FAIL]' }
    $color = if ($passed) { 'Green' } else { 'Red' }
    Write-Host ("{0} {1}" -f $mark, $label) -ForegroundColor $color
    if ($detail) { Write-Host "       $detail" }
}

# Node.js 22+
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
    $nodeVersion = (& node --version)
    $major = [int]($nodeVersion.TrimStart('v').Split('.')[0])
    Write-Check "Node.js $nodeVersion" ($major -ge 22) $(if ($major -lt 22) { 'Node.js 22 or newer is required.' })
    if ($major -lt 22) { $ok = $false }
} else {
    Write-Check 'Node.js' $false 'Install Node.js 22 LTS or newer from https://nodejs.org'
    $ok = $false
}

# WSL 2 (required by Docker Desktop on Windows Home; recommended elsewhere)
$wsl = Get-Command wsl.exe -ErrorAction SilentlyContinue
$wslOk = $false
if ($wsl) {
    & wsl.exe --status *> $null
    $wslOk = ($LASTEXITCODE -eq 0)
}
Write-Check 'WSL 2' $wslOk $(if (-not $wslOk) { 'Run "wsl --install" in an Administrator PowerShell, then restart Windows.' })

# Docker CLI and daemon
$docker = Get-Command docker -ErrorAction SilentlyContinue
if (-not $docker) {
    Write-Check 'Docker CLI' $false 'Install Docker Desktop from https://www.docker.com/products/docker-desktop/'
    $ok = $false
} else {
    $serverVersion = (& docker info --format '{{.ServerVersion}}' 2>$null)
    $daemonOk = ($LASTEXITCODE -eq 0 -and $serverVersion)
    Write-Check 'Docker daemon' $daemonOk $(if ($daemonOk) { "Docker Engine $serverVersion" } else { 'Start Docker Desktop and wait until it reports "Engine running".' })
    if (-not $daemonOk) { $ok = $false }

    if ($daemonOk) {
        & docker image inspect $image *> $null
        $imageOk = ($LASTEXITCODE -eq 0)
        Write-Check "Toolchain image $image" $imageOk $(if (-not $imageOk) { 'From backend\: docker build -t unicompiler-toolchain:local -f Dockerfile.toolchain .' })
        if (-not $imageOk) { $ok = $false }
    }
}

# Backend health (only if it is running)
try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3001/api/health' -TimeoutSec 15
    Write-Check 'Backend http://127.0.0.1:3001' $true $null
    $tools = [ordered]@{
        'gcc'   = $health.compilerAvailability.gcc
        'g++'   = $health.compilerAvailability.gpp
        'javac' = $health.javaCompilerAvailable
        'java'  = $health.javaRuntimeAvailable
    }
    foreach ($tool in $tools.Keys) {
        Write-Check "  $tool (via backend health)" ([bool]$tools[$tool]) $null
        if (-not $tools[$tool]) { $ok = $false }
    }
    if ($health.toolchainError) { Write-Host "       toolchainError: $($health.toolchainError)" -ForegroundColor Yellow }
} catch {
    Write-Check 'Backend http://127.0.0.1:3001' $false 'Not running. Start it with: cd backend; npm start'
    $ok = $false
}

Write-Host ''
if ($ok) { Write-Host 'Setup looks complete.' -ForegroundColor Green; exit 0 }
Write-Host 'Setup is incomplete; fix the [FAIL] items above (see README.md).' -ForegroundColor Yellow
exit 1
