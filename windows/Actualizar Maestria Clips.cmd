@echo off
rem Maestria Clips - actualizar (doble clic en el Explorador de archivos).
rem Sin probar en un PC real (decision del duenio).
rem Lanza actualizar.ps1, que esta en esta misma carpeta, y deja la ventana abierta para leer el resultado.
rem Acepta las mismas opciones que actualizar.ps1 (-Simular). Cierra la app antes de actualizar.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0actualizar.ps1" %*
set ESTADO=%ERRORLEVEL%
echo.
if "%ESTADO%"=="0" (
  echo Para abrir la app: doble clic en "Abrir Maestria Clips.cmd" ^(en esta misma carpeta^).
) else (
  echo No se ha actualizado ^(mira los mensajes de arriba^). Tus datos no se han tocado.
)
pause
exit /b %ESTADO%
