@echo off
rem Maestria Clips - abrir (doble clic en el Explorador de archivos).
rem Sin probar en un PC real (decision del duenio).
rem Lanza lanzar.ps1, que esta en esta misma carpeta: arranca la app y abre el navegador.
rem La app sigue encendida mientras esta ventana este abierta; para apagarla, cierra la ventana (o pulsa Control+C).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0lanzar.ps1" %*
set ESTADO=%ERRORLEVEL%
if not "%ESTADO%"=="0" (
  echo.
  echo No se pudo abrir Maestria Clips ^(mira los mensajes de arriba^). Si es la primera vez, abre antes "Instalar Maestria Clips.cmd".
  pause
)
exit /b %ESTADO%
