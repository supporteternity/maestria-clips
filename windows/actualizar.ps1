# Maestria Clips · actualización en Windows 10/11 (FR-005): conserva los datos de la persona.
# Sin probar en un PC real (decisión del dueño).
#   windows\actualizar.ps1           copia la base, baja la versión nueva (solo avance rápido; del .bundle más nuevo de la
#                                    carpeta windows si lo hay, o del repositorio) y actualiza dependencias
#   windows\actualizar.ps1 -Simular  solo enseña lo que haría: no copia, no baja ni instala nada
# Equivale a mac/actualizar.sh. Antes de tocar nada copia la base en <datos>\copias\ y guarda una copia de lo instalado
# (dependencias y app compilada); si algo falla, vuelve a la versión de antes. No fuerza nada en git ni pide permisos de
# administrador. Si hay cambios locales, se para. Nunca pide ni guarda claves, contraseñas ni tokens.
[CmdletBinding()]
param([switch]$Simular)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'comun.ps1')

$Raiz = $Script:Raiz
Assert-CarpetaDatos
$Datos = Get-CarpetaDatos
$Base = Join-Path $Datos 'maestria.db'
$Instalado = @('app\node_modules', 'app\.next', 'cli\node_modules')

# git -C <raíz> …: devuelve la salida ('' si falla) sin parar el script.
function Get-Git([string[]]$Argumentos) { return (Get-SalidaPrograma 'git' (@('-C', $Raiz) + $Argumentos)).Trim() }
function Invoke-Git([string[]]$Argumentos) { return ((Invoke-Programa 'git' (@('-C', $Raiz) + $Argumentos)) -eq 0) }
function Invoke-Paso([string]$Programa, [string[]]$Argumentos, [string]$Carpeta = '') {
  if ($Simular) {
    $donde = if ($Carpeta) { " en $Carpeta" } else { '' }
    Write-Host "    [simulación] haría$($donde): $Programa $($Argumentos -join ' ')"
    return $true
  }
  return ((Invoke-Programa -Programa $Programa -Argumentos $Argumentos -Carpeta $Carpeta) -eq 0)
}

$registro = if ($Simular) { '' } else { Start-Registro 'actualizar' }
$Respaldo = ''
try {
  Write-Host 'Maestria Clips · actualización (Windows)'
  if ($Simular) { Write-Host 'SIMULACIÓN: no se copia, no se baja y no se instala nada.' }
  Write-Host "Carpeta de la app: $Raiz"
  Write-Host "Carpeta de datos: $Datos"
  if ($registro) { Write-Host "Registro: $registro" }

  if (-not (Test-Programa 'git')) { Write-Host 'Falta git: instala Git for Windows de https://git-scm.com/download/win y vuelve a actualizar.'; exit 1 }
  if ((Get-Git @('rev-parse', '--is-inside-work-tree')) -ne 'true') { Write-Host 'Esta carpeta no es una copia de git: no se puede actualizar sola.'; exit 1 }
  if (Get-Git @('status', '--porcelain')) {
    Write-Host 'Hay cambios locales en la carpeta de la app (no en tus datos). No actualizo para no pisarlos.'
    Write-Host "Revísalos con: git -C `"$Raiz`" status"
    exit 1
  }

  # 0. Con la app encendida no se actualiza: la base cambia mientras se copia y la app vieja seguiría sirviendo.
  $Puerto = Get-Puerto
  if ($Simular) { Write-Host "    [simulación] haría: comprobar que la app no está encendida en http://127.0.0.1:$Puerto" }
  elseif (Test-PuertoOcupado $Puerto) {
    Write-Host "La app está encendida en http://127.0.0.1:$Puerto. Ciérrala (cierra su ventana) y vuelve a actualizar."; exit 1
  }

  # 1. Copia de la base ANTES de tocar nada, en la carpeta de datos (no está en git; se conserva siempre).
  if (Test-Path -LiteralPath $Base -PathType Leaf) {
    $copia = Join-Path $Datos ('copias\maestria-{0}.db' -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
    Write-Host "  · copia de $Base en $copia"
    if (-not (Invoke-Paso 'node' @((Join-Path $PSScriptRoot 'copia-base.cjs'), (Join-Path $Raiz 'app'), $Base, $copia))) {
      Write-Host 'No se pudo copiar la base. No actualizo para no arriesgar tus datos.'; exit 1
    }
  } else {
    Write-Host "  · no hay $Base todavía: nada que copiar"
  }

  # 2. Copia de lo instalado (dependencias y app compilada) dentro de .git\ de la app: si después fallan las
  #    dependencias o la compilación, se vuelve entera a la versión de antes. Los datos no se tocan nunca.
  $Antes = Get-Git @('rev-parse', 'HEAD')
  if ($Simular) {
    Write-Host '    [simulación] haría: copia de app\node_modules, app\.next y cli\node_modules dentro de .git\'
  } else {
    $dirGit = Get-Git @('rev-parse', '--absolute-git-dir')
    if (-not $dirGit -or -not (Test-Path -LiteralPath $dirGit -PathType Container)) { $dirGit = $env:TEMP }
    $Respaldo = Join-Path $dirGit ('mclips-respaldo.{0}' -f (Get-Date -Format 'yyyyMMddHHmmss'))
    New-Item -ItemType Directory -Force -Path $Respaldo | Out-Null
    foreach ($d in $Instalado) {
      $origen = Join-Path $Raiz $d
      if (-not (Test-Path -LiteralPath $origen)) { continue }
      # robocopy viene con Windows: sus códigos 0-7 son «bien».
      $codigo = Invoke-Programa 'robocopy.exe' @($origen, (Join-Path $Respaldo "antes\$d"), '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:1', '/W:1')
      if ($codigo -ge 8) { Write-Host "No pude guardar una copia de $d. No se ha cambiado nada de la app."; exit 1 }
    }
  }

  # Vuelve a la versión de antes (código, dependencias y app compilada) y explica qué pasó. Sale con 1.
  function Restore-Anterior([string]$Motivo) {
    Write-Host $Motivo
    Write-Host '  · vuelvo a la versión que tenías…'
    $escribenos = 'Tus datos no se han tocado, pero la app puede no abrir: escríbenos antes de usarla.'
    if (Get-Git @('status', '--porcelain')) {
      # Lo que cambiaron npm o la compilación se guarda con nombre (no se borra); si no, reset --keep no volvería.
      if (-not (Invoke-Git @('stash', 'push', '-q', '--include-untracked', '-m', ('maestria-actualizar {0} (cambios de npm/build al volver atrás)' -f (Get-Date -Format 'yyyy-MM-dd_HHmmss'))))) {
        Write-Host "No he podido apartar los cambios que dejó la actualización. $escribenos"; Write-Host "Copia de seguridad de la app: «$Respaldo»"; exit 1
      }
    }
    # --keep (nunca --hard): se niega si hubiera cambios locales que perder.
    if (-not $Antes -or -not (Invoke-Git @('reset', '-q', '--keep', $Antes))) {
      Write-Host "No he podido volver sola a la versión de antes. $escribenos"; Write-Host "Copia de seguridad de la app: «$Respaldo»"; exit 1
    }
    $fallos = 0
    foreach ($d in $Instalado) {
      $guardado = Join-Path $Respaldo "antes\$d"
      if (-not (Test-Path -LiteralPath $guardado)) { continue }
      try {
        $actual = Join-Path $Raiz $d
        if (Test-Path -LiteralPath $actual) {
          $fallida = Join-Path $Respaldo "fallida\$d"
          New-Item -ItemType Directory -Force -Path (Split-Path -Parent $fallida) | Out-Null
          Move-Item -LiteralPath $actual -Destination $fallida
        }
        Move-Item -LiteralPath $guardado -Destination $actual
      } catch { $fallos++ }
    }
    if ($fallos) {
      Write-Host "Volví al código de antes, pero no pude devolver $fallos parte(s) de la app instalada. $escribenos"
      Write-Host "Copia de seguridad de la app (para recuperarla a mano): «$Respaldo»"; exit 1
    }
    # El código vuelto a escribir es más nuevo que la compilación guardada, pero es el mismo: que el lanzador no recompile.
    $buildId = Join-Path $Raiz 'app\.next\BUILD_ID'
    if (Test-Path -LiteralPath $buildId) { (Get-Item -LiteralPath $buildId).LastWriteTime = Get-Date }
    Remove-Respaldo
    Write-Host 'No se ha actualizado: la app sigue en la versión de antes y abre como siempre. Tus datos no se han tocado.'
    Write-Host 'Revisa la conexión a internet y vuelve a actualizar. Si vuelve a fallar, mándanos los mensajes de arriba.'
    exit 1
  }
  # Borra el respaldo solo si es de verdad la carpeta que creó este script (mclips-respaldo.* dentro de .git\ o TEMP).
  function Remove-Respaldo {
    if (-not $Respaldo -or -not (Test-Path -LiteralPath $Respaldo -PathType Container)) { return }
    $item = Get-Item -LiteralPath $Respaldo -Force
    if ($item.Name -like 'mclips-respaldo.*' -and -not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -and $item.FullName -ne $Raiz) {
      Remove-Item -LiteralPath $item.FullName -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  # 3. Versión nueva: solo avance rápido. Si hay algún .bundle en la carpeta windows (el archivo de actualización que
  #    manda el equipo), se usa el más nuevo: así se actualiza sin GitHub ni credenciales. Si no, del repositorio.
  $noForzar = 'No se pudo actualizar sin forzar. No se ha cambiado nada de la app.'
  $bundle = Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.bundle' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
  if ($bundle) {
    $rama = Get-Git @('symbolic-ref', '--short', 'HEAD'); if (-not $rama) { $rama = 'main' }
    Write-Host "  · actualizar desde $($bundle.Name) (en la carpeta windows)"
    if (-not (Invoke-Git @('bundle', 'verify', '-q', $bundle.FullName))) {
      Write-Host "$($bundle.Name) no es una actualización válida para esta carpeta (¿está incompleto o es de otra versión?). Pide el archivo otra vez. No se ha cambiado nada de la app."
      Remove-Respaldo; exit 1
    }
    if (-not (Invoke-Paso 'git' @('-C', $Raiz, 'pull', '--ff-only', $bundle.FullName, $rama))) { Write-Host $noForzar; Remove-Respaldo; exit 1 }
  } else {
    Write-Host '  · bajar la versión nueva'
    if (-not (Invoke-Paso 'git' @('-C', $Raiz, 'pull', '--ff-only'))) {
      if (-not (Get-Git @('remote'))) { Write-Host 'No hay ningún archivo de actualización (.bundle) en la carpeta windows. Deja ahí el que te hemos mandado y vuelve a actualizar.' }
      else { Write-Host $noForzar }
      Remove-Respaldo; exit 1
    }
  }

  # 4. Dependencias (si fallan, vuelta atrás: compilar con dependencias a medias daría una app rota).
  foreach ($dir in @('app', 'cli')) {
    $carpeta = Join-Path $Raiz $dir
    if (-not (Test-Path -LiteralPath (Join-Path $carpeta 'package.json') -PathType Leaf)) { continue }
    Write-Host "  · dependencias de $dir\"
    if (-not (Invoke-Paso 'npm.cmd' @('install', '--no-fund', '--no-audit') $carpeta)) { Restore-Anterior "No se pudieron instalar las dependencias de $dir\ (¿hay internet?)." }
  }

  # 4a. HyperFrames de la versión nueva y su navegador (C7-3): los motores lo lanzan SIN red, así que se deja en la caché
  #     de npx ahora. La versión se lee del comun.ps1 ya actualizado (el cargado al empezar es el de antes). Sin internet,
  #     se avisa y la actualización sigue.
  $lineaHf = Select-String -LiteralPath (Join-Path $PSScriptRoot 'comun.ps1') -Pattern "VersionHyperframes = '([^']+)'" | Select-Object -First 1
  $hfNueva = if ($lineaHf) { $lineaHf.Matches[0].Groups[1].Value } else { '' }
  if ($hfNueva) {
    Write-Host "  · HyperFrames $hfNueva y su navegador"
    $env:HYPERFRAMES_NO_TELEMETRY = '1'; $env:DO_NOT_TRACK = '1'; $env:HYPERFRAMES_NO_UPDATE_CHECK = '1'
    if (-not ((Invoke-Paso 'npx.cmd' @('--yes', "hyperframes@$hfNueva", '--version')) -and (Invoke-Paso 'npx.cmd' @('--yes', "hyperframes@$hfNueva", 'browser', 'ensure')))) {
      Write-Host "    ! no se pudo dejar HyperFrames $hfNueva preparado (¿hay internet?): los títulos pueden fallar hasta que abras «Instalar Maestria Clips.cmd»"
    }
  }

  # 4b. Paquetes de Python de los motores (en .venv\). pip no vuelve atrás; si un motor fallara, se arregla con el instalador.
  if (Test-Path -LiteralPath $Script:PythonVenv -PathType Leaf) {
    Write-Host '  · paquetes de Python de los motores (.venv)'
    if (-not (Invoke-Paso $Script:PythonVenv @('-m', 'pip', 'install', '-r', (Join-Path $Raiz 'motores\requirements.txt')))) {
      Write-Host '    (no se pudieron actualizar: vuelve a abrir «Instalar Maestria Clips.cmd»)'
    }
  } else {
    Write-Host '  ! no hay .venv\ con los paquetes de Python de los motores: abre «Instalar Maestria Clips.cmd»'
  }

  # 5. Recompilar la app (el lanzador usa la versión compilada con next start).
  Write-Host '  · preparar la versión nueva de la app'
  if (-not (Invoke-Paso 'npx.cmd' @('next', 'build') (Join-Path $Raiz 'app'))) { Restore-Anterior 'No se pudo preparar la app nueva (al compilarla).' }
  Remove-Respaldo

  Write-Host ''
  if ($Simular) { Write-Host 'Fin de la simulación. No se ha cambiado nada.' }
  else { Write-Host "Actualizado. Tus datos siguen en $Datos." }
  exit 0
} finally {
  if ($registro) { Stop-Registro }
}
