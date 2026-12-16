# Maestria Clips · instalación en Windows 10/11. Se puede ejecutar varias veces.
# Sin probar en un PC real (decisión del dueño).
#   windows\instalar.ps1                instala lo que falte de lo que se puede preparar desde aquí, preguntando antes de cada cosa
#   windows\instalar.ps1 -Simular       solo enseña lo que haría: no instala, no descarga, no crea ni cambia nada
#   windows\instalar.ps1 -Comprobar     solo mira qué hay y qué falta y dice cómo instalarlo
#   windows\instalar.ps1 -SinPreguntas  no pregunta nada y no instala nada de lo que pediría permiso: solo dice qué falta
# Equivale a mac/instalar.sh. Los programas del sistema (ffmpeg, Python, Node, whisper-cli, yt-dlp, git, exiftool) NO se
# instalan solos: si falta alguno, se dice cómo instalarlo (página oficial o la línea de winget para pegar). Desde aquí
# solo se prepara, preguntando antes: Claude Code (instalador oficial), el entorno de Python de los motores (.venv\),
# los modelos (Whisper y YuNet, en la carpeta de datos), HyperFrames y su Chromium, y las dependencias de npm.
# Datos de la persona en %LOCALAPPDATA%\MaestriaClips\datos (o MCLIPS_DATOS): nunca se borran ni se vacían.
# Nunca pide ni guarda claves, contraseñas ni tokens. No necesita permisos de administrador.
[CmdletBinding()]
param([switch]$Simular, [switch]$Comprobar, [switch]$SinPreguntas)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'comun.ps1')

$Datos = Get-CarpetaDatos
$Requirements = Join-Path $Script:Raiz 'motores\requirements.txt'
$UrlModelo = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$($Script:ModeloWhisper)"
$UrlYuNet = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/$($Script:YuNet)"

if ($Comprobar) {
  Write-Host 'Maestria Clips · comprobación (Windows)'
  Write-Host "Carpeta de la app: $($Script:Raiz)"
  Write-Host "Carpeta de datos: $Datos"
  Write-Host 'Comprobación (solo mira; no instala nada):'
  if (Show-Requisitos) { Write-Host ''; Write-Host 'Todo está en su sitio.'; exit 0 }
  Write-Host ''; Write-Host 'Falta algo (arriba, con cómo instalarlo). No se ha instalado ni descargado nada.'
  exit 1
}

# Pregunta sí/no antes de instalar o descargar. Sin respuesta es «no»; con -SinPreguntas, «no».
function Confirm-Paso([string]$Que, [switch]$SiPorDefecto) {
  if ($Simular) { Write-Host "  -> preguntaría: ¿instalo $Que?"; return $true }
  if ($SinPreguntas) { Write-Host "    (sin preguntas: no se instala $Que)"; return $false }
  if ($SiPorDefecto) {
    $r = Read-Host "  -> ¿Instalo $Que? Pulsa Intro para sí, o escribe n y pulsa Intro para no. (S/n)"
    return (-not $r) -or ($r -match '^[sS]')
  }
  $r = Read-Host "  -> ¿Instalo $Que? (s/n)"
  return [bool]($r -match '^[sS]')
}
# Ejecuta un paso, o en simulación solo lo enseña. Devuelve $true si fue bien.
function Invoke-Paso([string]$Programa, [string[]]$Argumentos, [string]$Carpeta = '') {
  if ($Simular) {
    $donde = if ($Carpeta) { " en $Carpeta" } else { '' }
    Write-Host "    [simulación] haría$($donde): $Programa $($Argumentos -join ' ')"
    return $true
  }
  return ((Invoke-Programa -Programa $Programa -Argumentos $Argumentos -Carpeta $Carpeta) -eq 0)
}
# Descarga un archivo (modelos). En simulación solo lo enseña.
function Save-Descarga([string]$Url, [string]$Destino) {
  if ($Simular) { Write-Host "    [simulación] haría: descargar $Url en $Destino"; return $true }
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Destino) | Out-Null
    $temporal = "$Destino.descargando"
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -Uri $Url -OutFile $temporal -UseBasicParsing
    Move-Item -LiteralPath $temporal -Destination $Destino -Force
    return $true
  } catch {
    Write-Host "    ! No se pudo descargar ($($_.Exception.Message)). ¿Hay conexión a internet?"
    return $false
  }
}

$registro = if ($Simular) { '' } else { Start-Registro 'instalar' }
try {
  Write-Host 'Maestria Clips · instalación (Windows)'
  if ($Simular) { Write-Host 'SIMULACIÓN: no se instala, no se descarga y no se cambia nada.' }
  Write-Host "Carpeta de la app: $($Script:Raiz)"
  Write-Host "Carpeta de datos: $Datos"
  if ($registro) { Write-Host "Registro: $registro" }
  $faltan = $false

  # 1. Programas del sistema: solo se miran. Si falta alguno, se dice cómo instalarlo (no se instala solo).
  foreach ($id in @('ffmpeg', 'ffprobe', 'node', 'git', 'yt_dlp', 'exiftool')) {
    $r = $Script:Requisitos | Where-Object { $_.Id -eq $id }
    if (& $r.Hay) { Write-Host "  [ok] $($r.Nombre)" }
    else { Write-Host "  [falta] $($r.Nombre) -> $($r.ComoInstalar)"; $faltan = $true }
  }
  if (Test-Programa 'whisper-cli') { Write-Host '  [ok] whisper-cli' }
  else {
    $r = $Script:Requisitos | Where-Object { $_.Id -eq 'whisper' }
    Write-Host "  [falta] whisper-cli (transcripción) -> $($r.ComoInstalar)"; $faltan = $true
  }

  # 2. Python de los motores en .venv\ (dentro de la carpeta de la app). Se crea con el lanzador py (Python 3.14 si
  #    está, la versión con la que se probaron los paquetes) o con el python que haya. El alias de la Tienda de
  #    Microsoft (WindowsApps\python.exe) no sirve: abre la Tienda.
  if (Test-PaquetesPython) {
    Write-Host "  [ok] paquetes de Python de los motores ($(Get-PythonMotores))"
  } else {
    Write-Host '  · faltan los paquetes de Python de los motores (se instalan en .venv\, dentro de la carpeta de la app)'
    $base = $null
    if ((Test-Programa 'py') -and (Get-SalidaPrograma 'py' @('-3.14', '--version'))) { $base = @('py', '-3.14') }
    elseif ((Test-Programa 'py') -and (Get-SalidaPrograma 'py' @('-3', '--version'))) { $base = @('py', '-3') }
    else {
      $python = Get-Command 'python' -ErrorAction SilentlyContinue
      if ($python -and $python.Source -notmatch 'WindowsApps' -and (Get-SalidaPrograma 'python' @('--version'))) { $base = @('python') }
    }
    if (-not $base -and -not $Simular) {
      $r = $Script:Requisitos | Where-Object { $_.Id -eq 'python' }
      Write-Host "    (no instalados: primero hace falta Python) -> $($r.ComoInstalar)"; $faltan = $true
    } else {
      if (-not $base) { $base = @('py', '-3') }
      $ok = Confirm-Paso 'los paquetes de Python de los motores (en .venv\)'
      if ($ok -and -not (Test-Path -LiteralPath $Script:PythonVenv -PathType Leaf)) {
        $ok = Invoke-Paso $base[0] (@($base | Select-Object -Skip 1) + @('-m', 'venv', $Script:Venv))
      }
      if ($ok) { $ok = Invoke-Paso $Script:PythonVenv @('-m', 'pip', 'install', '-r', $Requirements) }
      if (-not $ok) { Write-Host '    (no instalados)'; $faltan = $true }
    }
  }

  # 3. Claude Code: si falta, se ofrece el instalador oficial de Anthropic (sí por defecto). Entrar con la cuenta lo
  #    hace siempre la persona en su navegador (claude auth login): este script no ve ni guarda nada de esa sesión.
  if (-not (Test-Programa 'claude')) {
    Write-Host "  · falta Claude Code (la app lo necesita: trabaja con tu cuenta de Claude). Instalador oficial: $($Script:InstaladorClaude)"
    if (Confirm-Paso 'Claude Code' -SiPorDefecto) {
      if ($Simular) { Write-Host "    [simulación] haría: $($Script:InstaladorClaude)" }
      else {
        try {
          [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
          Invoke-Expression (Invoke-RestMethod -Uri 'https://claude.ai/install.ps1' -UseBasicParsing)
          $env:Path = "$(Join-Path $env:USERPROFILE '.local\bin');$env:Path"
        } catch {
          Write-Host "    ! No se pudo instalar Claude Code ($($_.Exception.Message)). Prueba más tarde o pega en PowerShell: $($Script:InstaladorClaude)"
        }
      }
    }
  }
  if (Test-Programa 'claude') {
    $estado = Get-SalidaPrograma 'claude' @('auth', 'status', '--json')
    if ($estado -match '"loggedIn":\s*true') { Write-Host '  [ok] Claude Code (con tu sesión)' }
    else {
      Write-Host '  · Claude Code está instalado pero sin sesión. Para entrar se abre el navegador y entras tú con tu cuenta (este instalador no ve ni guarda nada).'
      if ($Simular) { Write-Host '  -> preguntaría: ¿abro el inicio de sesión de Claude?'; $faltan = $true }
      elseif (-not $SinPreguntas -and ((Read-Host '  -> ¿Abro el inicio de sesión de Claude? Pulsa Intro para sí, o escribe n. (S/n)') -notmatch '^[nN]')) {
        if ((Invoke-Programa 'claude' @('auth', 'login')) -ne 0) { Write-Host '    ! No se pudo abrir el inicio de sesión. Cuando quieras, escribe en PowerShell: claude auth login'; $faltan = $true }
      } else { $faltan = $true }
    }
  } elseif (-not $Simular) {
    Write-Host "  [falta] Claude Code -> pega en PowerShell: $($Script:InstaladorClaude) y después escribe: claude auth login"; $faltan = $true
  }

  # 4. Carpeta de datos (solo se crea si no existe; nunca se vacía).
  if (Test-Path -LiteralPath $Datos -PathType Container) { Write-Host "  [ok] $Datos (se conserva tal cual)" }
  elseif ($Simular) { Write-Host "    [simulación] haría: crear $Datos" }
  else { New-Item -ItemType Directory -Force -Path $Datos | Out-Null; Write-Host "  · creada la carpeta de datos $Datos" }

  # 5. Modelos en <datos>\modelos\: Whisper (transcripción) y YuNet (detector de caras del recorte vertical).
  if (Test-ModeloWhisper $Datos) { Write-Host '  [ok] modelo de Whisper' }
  else {
    Write-Host "  · falta el modelo de Whisper $($Script:ModeloWhisper) (se descarga de Hugging Face)"
    if (-not ((Confirm-Paso "el modelo $($Script:ModeloWhisper)") -and (Save-Descarga $UrlModelo (Join-Path $Datos "modelos\$($Script:ModeloWhisper)")))) { Write-Host '    (no descargado)'; $faltan = $true }
  }
  if (Test-YuNet $Datos) { Write-Host '  [ok] detector de caras YuNet' }
  elseif ($env:MCLIPS_YUNET_MODELO) { Write-Host "  ! MCLIPS_YUNET_MODELO apunta a un archivo que no existe: $env:MCLIPS_YUNET_MODELO"; $faltan = $true }
  else {
    Write-Host '  · falta el detector de caras YuNet (se descarga de OpenCV Zoo, ~230 KB)'
    if (-not ((Confirm-Paso 'el detector de caras YuNet') -and (Save-Descarga $UrlYuNet (Join-Path $Datos "modelos\$($Script:YuNet)")))) { Write-Host '    (no descargado)'; $faltan = $true }
  }

  # 6. HyperFrames y su Chromium: los motores los usan SIN red, así que se bajan aquí (preguntando antes).
  $env:HYPERFRAMES_NO_TELEMETRY = '1'; $env:DO_NOT_TRACK = '1'; $env:HYPERFRAMES_NO_UPDATE_CHECK = '1'
  $hayNpx = Test-Programa 'npx.cmd'
  if (Test-Hyperframes) { Write-Host "  [ok] HyperFrames $($Script:VersionHyperframes) (caché de npx)" }
  elseif (-not $hayNpx -and -not $Simular) { Write-Host '  [falta] HyperFrames: primero hace falta Node (trae npx)'; $faltan = $true }
  else {
    Write-Host "  · falta HyperFrames $($Script:VersionHyperframes) (títulos y edición de los vídeos; se baja de npm)"
    if (-not ((Confirm-Paso "HyperFrames $($Script:VersionHyperframes)") -and (Invoke-Paso 'npx.cmd' @('--yes', "hyperframes@$($Script:VersionHyperframes)", '--version')))) { Write-Host '    (no descargado)'; $faltan = $true }
  }
  if (Test-ChromiumHyperframes) { Write-Host '  [ok] Chromium de HyperFrames' }
  elseif (-not $hayNpx -and -not $Simular) { Write-Host '  [falta] Chromium de HyperFrames: primero hace falta Node (trae npx)'; $faltan = $true }
  else {
    Write-Host "  · falta el navegador de HyperFrames ($(Join-Path $Script:CacheHyperframes 'chrome'), unos 210 MB; lo necesita aunque tengas Google Chrome)"
    if (-not ((Confirm-Paso 'el navegador de HyperFrames') -and (Invoke-Paso 'npx.cmd' @('--yes', "hyperframes@$($Script:VersionHyperframes)", 'browser', 'ensure')))) { Write-Host '    (no preparado)'; $faltan = $true }
  }

  # 7. Dependencias de la app y del CLI (npm; también se pregunta).
  foreach ($dir in @('app', 'cli')) {
    $carpeta = Join-Path $Script:Raiz $dir
    if (-not (Test-Path -LiteralPath (Join-Path $carpeta 'package.json') -PathType Leaf)) { continue }
    if (-not (Test-Programa 'npm.cmd') -and -not $Simular) { Write-Host "  [falta] dependencias de $dir\: primero hace falta Node (trae npm)"; $faltan = $true; continue }
    Write-Host "  · dependencias de $dir\"
    if (-not ((Confirm-Paso "las dependencias de $dir\ (npm)") -and (Invoke-Paso 'npm.cmd' @('install', '--no-fund', '--no-audit') $carpeta))) { Write-Host '    (no instaladas)'; $faltan = $true }
  }

  Write-Host ''
  if ($Simular) { Write-Host 'Fin de la simulación. No se ha cambiado nada.'; exit 0 }
  if ($faltan) {
    Write-Host 'Instalación incompleta: falta algo de lo de arriba. Vuelve a abrir «Instalar Maestria Clips.cmd» cuando lo tengas.'
    exit 1
  }
  Write-Host 'Listo. Para abrir la app: doble clic en «Abrir Maestria Clips.cmd» (en la carpeta windows).'
  exit 0
} finally {
  if ($registro) { Stop-Registro }
}
