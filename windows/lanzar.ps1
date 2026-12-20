# Maestria Clips · lanzador en Windows 10/11: arranca la app local y abre el navegador.
# Sin probar en un PC real (decisión del dueño).
#   windows\lanzar.ps1           arranca la app en http://127.0.0.1:4317 (o MCLIPS_PUERTO) y abre el navegador
#   windows\lanzar.ps1 -Simular  solo enseña lo que haría
# Equivale a mac/lanzar.sh. La app solo escucha en 127.0.0.1 (este equipo). Los datos quedan en
# %LOCALAPPDATA%\MaestriaClips\datos (o MCLIPS_DATOS), fuera de la carpeta de la app. Lo que pasa queda en
# %LOCALAPPDATA%\MaestriaClips\registros. Nunca pide ni guarda claves, contraseñas ni tokens.
[CmdletBinding()]
param([switch]$Simular)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'comun.ps1')

$Puerto = Get-Puerto
$Url = "http://127.0.0.1:$Puerto"
$App = Join-Path $Script:Raiz 'app'

Write-Host 'Maestria Clips · lanzador (Windows)'
if ($Simular) { Write-Host 'SIMULACIÓN: no se arranca nada.' }

if (-not (Test-Path -LiteralPath (Join-Path $App 'package.json') -PathType Leaf)) {
  Write-Host "No encuentro la app en $App. Abre antes «Instalar Maestria Clips.cmd»."; exit 1
}
if (-not $Simular) {
  if (-not (Test-Programa 'node')) { Write-Host 'Falta Node. Abre antes «Instalar Maestria Clips.cmd».'; exit 1 }
  if (-not (Test-Path -LiteralPath (Join-Path $App 'node_modules') -PathType Container)) {
    Write-Host 'Faltan las dependencias de la app. Abre antes «Instalar Maestria Clips.cmd».'; exit 1
  }
  # Si ya hay algo en el puerto, no se arranca otra copia: se abre la que está.
  if (Test-PuertoOcupado $Puerto) {
    Write-Host "Ya hay algo respondiendo en $($Url): se abre en el navegador."
    Start-Process $Url
    exit 0
  }
}

# Datos y Python de los motores, para la app (y, a través de ella, para los motores).
Assert-CarpetaDatos
$env:MCLIPS_DATOS = Get-CarpetaDatos
$py = Get-PythonMotores
if ($py) { $env:MCLIPS_PYTHON = $py }
Write-Host "  Carpeta de datos: $($env:MCLIPS_DATOS)"
Write-Host "  Python de los motores: $(if ($py) { $py } else { 'python (el del sistema)' })"
Write-Host "  Dirección: $Url (solo este equipo, 127.0.0.1)"

# La app compilada (next start). Si aún no está compilada, o hay código más nuevo que la compilación (p. ej. tras
# actualizar), se compila antes para no servir la versión vieja.
$buildId = Join-Path $App '.next\BUILD_ID'
$compilar = $false
$vieja = $null
if (-not (Test-Path -LiteralPath $buildId -PathType Leaf)) {
  $compilar = $true
} else {
  $cuando = (Get-Item -LiteralPath $buildId).LastWriteTimeUtc
  $fuentes = @('src', 'public', 'package.json', 'package-lock.json', 'next.config.ts', 'tsconfig.json', 'postcss.config.mjs') |
    ForEach-Object { Join-Path $App $_ } | Where-Object { Test-Path -LiteralPath $_ }
  foreach ($f in $fuentes) {
    $vieja = Get-ChildItem -LiteralPath $f -Recurse -File -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTimeUtc -gt $cuando } | Select-Object -First 1
    if (-not $vieja -and (Test-Path -LiteralPath $f -PathType Leaf) -and (Get-Item -LiteralPath $f).LastWriteTimeUtc -gt $cuando) { $vieja = Get-Item -LiteralPath $f }
    if ($vieja) { $compilar = $true; break }
  }
}
if ($vieja) { Write-Host "  La app compilada es anterior a $($vieja.Name): se vuelve a compilar." }

if ($Simular) {
  if ($compilar) { Write-Host "    [simulación] haría en $($App): npx next build (tarda unos minutos)" }
  Write-Host "    [simulación] haría: abrir $Url en el navegador cuando responda"
  Write-Host "    [simulación] haría en $($App): npx next start --hostname 127.0.0.1 --port $Puerto"
  exit 0
}

$registro = Start-Registro 'lanzar'
try {
  Write-Host "  Registro: $registro"
  New-Item -ItemType Directory -Force -Path $env:MCLIPS_DATOS | Out-Null
  if ($compilar) {
    if ($vieja) { Write-Host '  Preparando la versión nueva de la app (unos minutos)…' }
    else { Write-Host '  Preparando la app (solo la primera vez, unos minutos)…' }
    if ((Invoke-Programa 'npx.cmd' @('next', 'build') $App) -ne 0) { Write-Host 'No se pudo preparar la app. Revisa los mensajes de arriba.'; exit 1 }
  }
  # Abre el navegador en cuanto la app responda (hasta 60 s), sin parar el arranque.
  Start-Job -ArgumentList $Url, $Puerto -ScriptBlock {
    param($u, $p)
    for ($i = 0; $i -lt 60; $i++) {
      $c = New-Object System.Net.Sockets.TcpClient
      try { $c.Connect('127.0.0.1', $p); Start-Process $u; return } catch { Start-Sleep -Seconds 1 } finally { $c.Close() }
    }
  } | Out-Null
  Write-Host '  La app sigue encendida mientras esta ventana esté abierta; para apagarla, cierra la ventana (o pulsa Control+C).'
  exit (Invoke-Programa 'npx.cmd' @('next', 'start', '--hostname', '127.0.0.1', '--port', "$Puerto") $App)
} finally {
  Stop-Registro
}
