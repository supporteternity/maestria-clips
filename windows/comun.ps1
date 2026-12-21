# Maestria Clips · piezas comunes de los scripts de Windows (instalar.ps1, lanzar.ps1 y actualizar.ps1 lo cargan).
# Sin probar en un PC real (decisión del dueño). Escrito para Windows PowerShell 5.1 (el que trae Windows 10/11).
# Nunca pide ni guarda claves, contraseñas ni tokens: las claves de las cuentas se ponen dentro de la app.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Carpeta del proyecto: la que contiene windows\ (este archivo está en windows\). MCLIPS_RAIZ manda (pruebas).
$Script:Raiz = if ($env:MCLIPS_RAIZ) { $env:MCLIPS_RAIZ } else { Split-Path -Parent $PSScriptRoot }

# Carpeta propia de Maestria Clips en el perfil de la persona (equivale a lo que en Mac queda junto a la app):
#   %LOCALAPPDATA%\MaestriaClips\datos      datos de la persona (base, vídeos, modelos); fuera del código
#   %LOCALAPPDATA%\MaestriaClips\registros  registro de cada ejecución de estos scripts
$Script:CarpetaUsuario = Join-Path $env:LOCALAPPDATA 'MaestriaClips'
$Script:Registros = Join-Path $Script:CarpetaUsuario 'registros'

# Datos (regla 21, igual que en Mac): MCLIPS_DATOS manda; si no, la primera línea de .mclips-datos; si no,
# %LOCALAPPDATA%\MaestriaClips\datos. La app y los motores reciben esta ruta en MCLIPS_DATOS (lanzar.ps1).
function Get-CarpetaDatos {
  if ($env:MCLIPS_DATOS) { return $env:MCLIPS_DATOS }
  $marca = Join-Path $Script:Raiz '.mclips-datos'
  if (Test-Path -LiteralPath $marca -PathType Leaf) {
    $primera = Get-Content -LiteralPath $marca -TotalCount 1 -Encoding UTF8
    if ($primera -and $primera.Trim()) { return $primera.Trim() }
  }
  return (Join-Path $Script:CarpetaUsuario 'datos')
}

# Datos movidos (.mclips-datos) a una carpeta que no está (disco sin conectar, carpeta renombrada): se para, como
# mac/lanzar.sh y mac/actualizar.sh. Crearla vacía haría que la app empezara de cero; actualizar seguiría sin copia.
function Assert-CarpetaDatos {
  if ($env:MCLIPS_DATOS) { return }
  $datos = Get-CarpetaDatos
  if ($datos -eq (Join-Path $Script:CarpetaUsuario 'datos')) { return }
  if (-not (Test-Path -LiteralPath $datos -PathType Container)) {
    Write-Host "No encuentro la carpeta de datos: $datos"
    Write-Host 'Si está en un disco externo, conecta el disco y vuelve a intentarlo. No se ha cambiado nada.'
    exit 1
  }
}

# Puerto de la app: 4317 o MCLIPS_PUERTO (1024-65535), como mac/lanzar.sh.
function Get-Puerto {
  $texto = if ($env:MCLIPS_PUERTO) { $env:MCLIPS_PUERTO } else { '4317' }
  $n = 0
  if (-not [int]::TryParse($texto, [ref]$n) -or $n -lt 1024 -or $n -gt 65535) {
    throw "MCLIPS_PUERTO no es un puerto válido (1024-65535): $texto"
  }
  return $n
}

# ¿Escucha algo en 127.0.0.1:<puerto>? (no depende de ninguna ruta de la app)
function Test-PuertoOcupado([int]$Puerto) {
  $cliente = New-Object System.Net.Sockets.TcpClient
  try {
    $intento = $cliente.BeginConnect('127.0.0.1', $Puerto, $null, $null)
    if (-not $intento.AsyncWaitHandle.WaitOne(2000)) { return $false }
    $cliente.EndConnect($intento)
    return $true
  } catch {
    return $false
  } finally {
    $cliente.Close()
  }
}

# Registro: cada script deja lo que escribe en %LOCALAPPDATA%\MaestriaClips\registros\<nombre>-<fecha>.log.
function Start-Registro([string]$Nombre) {
  New-Item -ItemType Directory -Force -Path $Script:Registros | Out-Null
  $archivo = Join-Path $Script:Registros ('{0}-{1}.log' -f $Nombre, (Get-Date -Format 'yyyyMMdd-HHmmss'))
  try { Start-Transcript -Path $archivo -Append | Out-Null } catch { Write-Host "  (no se pudo abrir el registro $archivo)" }
  return $archivo
}
function Stop-Registro {
  try { Stop-Transcript | Out-Null } catch { }
}

# ¿Existe este programa en el PATH? (.exe, .cmd…)
function Test-Programa([string]$Nombre) {
  return [bool](Get-Command $Nombre -ErrorAction SilentlyContinue)
}

# Ejecuta un programa de fuera y devuelve su código de salida. Su salida pasa por la consola (y así queda en el
# registro). Con 'Continue' dentro: en PowerShell 5.1, lo que un programa escribe en stderr no debe parar el script.
function Invoke-Programa {
  param([string]$Programa, [string[]]$Argumentos = @(), [string]$Carpeta = '')
  $antes = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  if ($Carpeta) { Push-Location -LiteralPath $Carpeta }
  try {
    & $Programa @Argumentos 2>&1 | ForEach-Object { Write-Host "    $_" }
    return $LASTEXITCODE
  } catch {
    Write-Host "    ! $($_.Exception.Message)"
    return 1
  } finally {
    if ($Carpeta) { Pop-Location }
    $ErrorActionPreference = $antes
  }
}

# Ejecuta un programa y devuelve su salida como texto ('' si no está o falla). Solo para comprobar versiones.
function Get-SalidaPrograma {
  param([string]$Programa, [string[]]$Argumentos = @())
  if (-not (Test-Programa $Programa)) { return '' }
  $antes = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $salida = & $Programa @Argumentos 2>&1 | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0) { return '' }
    return ($salida -join "`n")
  } catch {
    return ''
  } finally {
    $ErrorActionPreference = $antes
  }
}

# Python con el que la app lanzará los motores, en el mismo orden que lanzar.ps1: MCLIPS_PYTHON, .venv\ o ninguno.
$Script:Venv = Join-Path $Script:Raiz '.venv'
$Script:PythonVenv = Join-Path $Script:Venv 'Scripts\python.exe'
function Get-PythonMotores {
  if ($env:MCLIPS_PYTHON) { return $env:MCLIPS_PYTHON }
  if (Test-Path -LiteralPath $Script:PythonVenv -PathType Leaf) { return $Script:PythonVenv }
  return ''
}

# Versión de HyperFrames que fijan los motores (la misma que VERSION_HYPERFRAMES en app/src/lib/requisitos.ts).
$Script:VersionHyperframes = '0.10.10'
$Script:NodeMinimo = '22.18'
$Script:ModeloWhisper = 'ggml-small.bin'
$Script:YuNet = 'face_detection_yunet_2026may.onnx'
$Script:InstaladorClaude = 'irm https://claude.ai/install.ps1 | iex'
$Script:GuiaClaude = 'https://docs.claude.com/en/docs/claude-code/setup'

# ¿Está HyperFrames <versión> en la caché de npx? Solo lee package.json; no ejecuta ni descarga nada.
function Test-Hyperframes {
  $caches = @()
  if ($env:npm_config_cache) { $caches += $env:npm_config_cache }
  $caches += (Join-Path $env:LOCALAPPDATA 'npm-cache')
  foreach ($cache in $caches) {
    $npx = Join-Path $cache '_npx'
    if (-not (Test-Path -LiteralPath $npx)) { continue }
    foreach ($d in Get-ChildItem -LiteralPath $npx -Directory -ErrorAction SilentlyContinue) {
      $pkg = Join-Path $d.FullName 'node_modules\hyperframes\package.json'
      if (Test-Path -LiteralPath $pkg -PathType Leaf) {
        if ((Get-Content -LiteralPath $pkg -Raw) -match ('"version":\s*"' + [regex]::Escape($Script:VersionHyperframes) + '"')) { return $true }
      }
    }
  }
  return $false
}

# Chromium de HyperFrames: <perfil>\.cache\hyperframes\chrome con algo dentro.
$Script:CacheHyperframes = Join-Path $env:USERPROFILE '.cache\hyperframes'
function Test-ChromiumHyperframes {
  $chrome = Join-Path $Script:CacheHyperframes 'chrome'
  return [bool]((Test-Path -LiteralPath $chrome) -and (Get-ChildItem -LiteralPath $chrome -Force -ErrorAction SilentlyContinue | Select-Object -First 1))
}
# Google Chrome en sus carpetas de siempre (para las capturas de páginas oficiales, FR-043).
function Get-GoogleChrome {
  $sitios = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ }
  foreach ($s in $sitios) {
    $exe = Join-Path $s 'Google\Chrome\Application\chrome.exe'
    if (Test-Path -LiteralPath $exe -PathType Leaf) { return $exe }
  }
  return ''
}

function Test-ModeloWhisper([string]$Datos) {
  if ($env:MCLIPS_WHISPER_MODELO) { return (Test-Path -LiteralPath $env:MCLIPS_WHISPER_MODELO -PathType Leaf) }
  $modelos = Join-Path $Datos 'modelos'
  if (Test-Path -LiteralPath (Join-Path $modelos $Script:ModeloWhisper) -PathType Leaf) { return $true }
  return [bool](Get-ChildItem -LiteralPath $modelos -Filter 'ggml-*.bin' -File -ErrorAction SilentlyContinue | Select-Object -First 1)
}
function Test-YuNet([string]$Datos) {
  if ($env:MCLIPS_YUNET_MODELO) { return (Test-Path -LiteralPath $env:MCLIPS_YUNET_MODELO -PathType Leaf) }
  # El 2023mar de instalaciones anteriores también vale (mismos pesos; motores/recortar/ejecutar.py lo usa si falta el nuevo).
  $modelos = Join-Path $Datos 'modelos'
  return (Test-Path -LiteralPath (Join-Path $modelos $Script:YuNet) -PathType Leaf) -or (Test-Path -LiteralPath (Join-Path $modelos 'face_detection_yunet_2023mar.onnx') -PathType Leaf)
}
function Test-PaquetesPython {
  $py = Get-PythonMotores
  if (-not $py) { return $false }
  return [bool](Get-SalidaPrograma $py @('-c', 'import jsonschema, numpy, cv2; print(1)'))
}

# Requisitos del equipo. Los Id son los mismos que IdRequisito de app/src/lib/requisitos.ts (lo que la app comprueba en
# Ajustes), más lo que solo mira el instalador (node, git, exiftool, yunet). Una prueba los compara para que no se
# desincronicen. Cada uno: cómo se mira y cómo se instala en Windows (nunca se instala nada sin preguntar).
$Script:Requisitos = @(
  @{ Id = 'ffmpeg'; Nombre = 'ffmpeg'
     Hay = { Test-Programa 'ffmpeg' }
     ComoInstalar = 'descarga la versión «release essentials» de https://www.gyan.dev/ffmpeg/builds/, descomprímela y añade su carpeta bin al PATH (o en PowerShell: winget install Gyan.FFmpeg)' }
  @{ Id = 'ffprobe'; Nombre = 'ffprobe'
     Hay = { Test-Programa 'ffprobe' }
     ComoInstalar = 'viene con ffmpeg (misma descarga: winget install Gyan.FFmpeg)' }
  @{ Id = 'python'; Nombre = 'Python y los paquetes de los motores'
     Hay = { Test-PaquetesPython }
     ComoInstalar = 'instala Python 3 de https://www.python.org/downloads/windows/ (marca «Add python.exe to PATH») y vuelve a abrir «Instalar Maestria Clips.cmd»: prepara .venv con motores\requirements.txt' }
  @{ Id = 'whisper'; Nombre = 'whisper-cli y su modelo'
     Hay = { (Test-Programa 'whisper-cli') -and (Test-ModeloWhisper (Get-CarpetaDatos)) }
     ComoInstalar = 'descarga whisper-bin-x64.zip de https://github.com/ggml-org/whisper.cpp/releases, descomprímelo y añade la carpeta al PATH; el modelo lo descarga «Instalar Maestria Clips.cmd»' }
  @{ Id = 'yt_dlp'; Nombre = 'yt-dlp'
     Hay = { Test-Programa 'yt-dlp' }
     ComoInstalar = 'en PowerShell: winget install yt-dlp.yt-dlp (o descarga yt-dlp.exe de https://github.com/yt-dlp/yt-dlp/releases y ponlo en el PATH)' }
  @{ Id = 'claude'; Nombre = 'Claude Code'
     Hay = { Test-Programa 'claude' }
     ComoInstalar = "en PowerShell: $($Script:InstaladorClaude) (guía: $($Script:GuiaClaude)); después entra con: claude auth login" }
  @{ Id = 'navegador'; Nombre = 'navegador para las capturas (Google Chrome o el Chromium de HyperFrames)'
     Hay = { [bool](Get-GoogleChrome) -or (Test-ChromiumHyperframes) }
     ComoInstalar = "instala Google Chrome (google.com/chrome) o, en PowerShell: npx --yes hyperframes@$($Script:VersionHyperframes) browser ensure" }
  @{ Id = 'hyperframes'; Nombre = "HyperFrames $($Script:VersionHyperframes) (caché de npx)"
     Hay = { Test-Hyperframes }
     ComoInstalar = "abre «Instalar Maestria Clips.cmd» y acepta la descarga, o en PowerShell: npx --yes hyperframes@$($Script:VersionHyperframes) --version" }
  @{ Id = 'node'; Nombre = "Node $($Script:NodeMinimo) o más"
     Hay = { Test-NodeVersion }
     ComoInstalar = 'instala Node.js LTS de https://nodejs.org (o en PowerShell: winget install OpenJS.NodeJS.LTS)' }
  @{ Id = 'git'; Nombre = 'git (para actualizar)'
     Hay = { Test-Programa 'git' }
     ComoInstalar = 'instala Git for Windows de https://git-scm.com/download/win (o en PowerShell: winget install Git.Git)' }
  @{ Id = 'exiftool'; Nombre = 'exiftool'
     Hay = { Test-Programa 'exiftool' }
     ComoInstalar = 'descarga exiftool de https://exiftool.org y ponlo en el PATH (o en PowerShell: winget install OliverBetz.ExifTool)' }
  @{ Id = 'yunet'; Nombre = 'detector de caras YuNet'
     Hay = { Test-YuNet (Get-CarpetaDatos) }
     ComoInstalar = 'abre «Instalar Maestria Clips.cmd» y acepta la descarga (sin él, el recorte vertical solo centra)' }
)

function Test-NodeVersion {
  $v = (Get-SalidaPrograma 'node' @('--version')).Trim().TrimStart('v')
  if (-not $v) { return $false }
  try { return ([version]($v -replace '[^0-9.].*$', '')) -ge [version]$Script:NodeMinimo } catch { return $false }
}

# Escribe qué hay y qué falta (con cómo instalarlo). No instala nada. Devuelve $true si está todo.
function Show-Requisitos {
  $todo = $true
  foreach ($r in $Script:Requisitos) {
    if (& $r.Hay) { Write-Host "  [ok] $($r.Nombre)" }
    else { Write-Host "  [falta] $($r.Nombre) -> $($r.ComoInstalar)"; $todo = $false }
  }
  return $todo
}
