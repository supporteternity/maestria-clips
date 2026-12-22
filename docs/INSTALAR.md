# Instalar Maestria Clips en tu Mac

Esta guía explica cómo instalar Maestria Clips, cómo abrirlo cada día y cómo conectarlo a Claude Code. No hace falta saber programar: casi todo se hace con doble clic.

Maestria Clips funciona entero en tu Mac. Tus vídeos, tus datos y tus claves se quedan en tu equipo.

## Antes de empezar

Necesitas:

- Un Mac con macOS reciente y conexión a internet (solo para la instalación y para publicar).
- **Homebrew**, el programa que instala las herramientas que usa Maestria Clips. Si no lo tienes, el instalador te pregunta y lo instala en la misma ventana: solo tendrás que escribir la contraseña de tu Mac (paso 1).
- Una cuenta de Claude que incluya **Claude Code** (por ejemplo, el plan Pro o Max). Maestria Clips trabaja con Claude usando tu propia cuenta. Si no tienes Claude Code, el instalador te ofrece instalarlo. Se explica en el paso 2.
- La carpeta de Maestria Clips en tu Mac. Te llega en un archivo `Maestria-Clips-AAAA-MM-DD.zip`: haz doble clic para descomprimirlo y deja la carpeta `Maestria Clips` en tu carpeta de inicio. No la cambies de sitio después de instalar. No hace falta ninguna cuenta de GitHub. (También se puede bajar de GitHub: mira «Si lo instalas desde GitHub», justo abajo.)

### Si lo instalas desde GitHub

En vez del `.zip`, puedes bajar Maestria Clips del repositorio público (no hace falta cuenta de GitHub):

1. Abre Terminal y escribe `git --version`. Si el Mac te ofrece instalar las «herramientas de línea de comandos», pulsa **Instalar** y espera a que acabe.
2. Pega esta línea y pulsa Intro. Deja la carpeta `Maestria Clips` en tu carpeta de inicio:

   ```
   git clone https://github.com/supporteternity/maestria-clips.git ~/"Maestria Clips"
   ```

3. Sigue con el paso 1: abre la carpeta `mac` y haz doble clic en **`Instalar Maestria Clips.command`**.

Lo de GitHub llega sin estilos y sin vídeos: la app empieza vacía. Tu primer estilo lo copias tú en **Estilos**, pegando el enlace de un reel. Para actualizar no hace falta ningún `.bundle`: haz doble clic en **`Actualizar Maestria Clips.command`** y baja solo la versión nueva de GitHub.

## 1. Instalar

1. Abre la carpeta de Maestria Clips y entra en la carpeta `mac`.
2. Haz doble clic en **`Instalar Maestria Clips.command`**. Se abre una ventana de Terminal.
3. El instalador mira qué tienes y qué falta. **Antes de instalar o descargar cada cosa te pregunta**: escribe `s` y pulsa Intro para aceptar, o `n` para saltarla.
4. Al terminar, la ventana te dice si todo ha ido bien. Pulsa Intro para cerrarla.

### Si te falta Homebrew

1. El instalador te pregunta: «¿Instalo Homebrew ahora? Te pedirá la contraseña de tu Mac…». **Pulsa Intro** para que lo instale.
2. Arranca el instalador oficial de Homebrew (<https://brew.sh>) en esa misma ventana. Cuando te pida la **contraseña de tu Mac**, escríbela y pulsa Intro. Mientras la escribes no se ve nada: es normal. Si te pregunta algo más, pulsa Intro para aceptar.
3. Tarda unos minutos. Al acabar, el instalador de Maestria Clips sigue solo con lo demás. No hace falta hacer nada de lo que Homebrew escribe al final, en «Next steps».

Si contestas que no (o algo falla), el instalador deja la línea oficial de Homebrew copiada en el portapapeles y te abre otra ventana de Terminal: pégala con **Cmd + V**, pulsa **Intro**, escribe la contraseña y, cuando termine, vuelve a abrir **`Instalar Maestria Clips.command`**. Es esta línea:

```
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

Si el Mac dice que no puede abrir el archivo porque es de un desarrollador no identificado: haz **clic derecho** sobre el archivo, elige **Abrir** y confirma con **Abrir**. Solo hace falta la primera vez. (También puedes ir a **Ajustes del Sistema → Privacidad y seguridad** y pulsar **Abrir igualmente**.)

Lo que instala o descarga (siempre preguntando antes):

| Qué | Para qué |
| --- | --- |
| ffmpeg | cortar y montar los vídeos |
| Node | la app y el comando `mclips` |
| Python | los motores que procesan los vídeos |
| whisper-cpp y su modelo (unos 470 MB) | transcribir lo que se dice en los vídeos |
| yt-dlp | traer vídeos a partir de un enlace |
| exiftool | leer los datos de los vídeos |
| Paquetes de Python de los motores | se instalan en una carpeta propia, `.venv`, dentro de la carpeta de Maestria Clips; no tocan el resto de tu Mac. Se crea con Python 3.14 si lo tienes (la versión con la que se probaron) y, si no, con el Python que haya |
| Claude Code (si no lo tienes) | trabajar con tu cuenta de Claude; se instala con el instalador oficial de Anthropic (paso 2) |
| Detector de caras YuNet (unos 230 KB) | que el recorte vertical siga a la persona que habla; sin él, el recorte se queda en el centro |
| Dependencias de la app | lo que necesitan la app y `mclips` para funcionar |

Puedes ejecutar el instalador las veces que quieras: lo que ya está instalado no se vuelve a instalar y **nunca borra nada**. Tus datos se conservan siempre.

### Comprobar que está todo

Si algo no funciona, abre Terminal, entra en la carpeta de Maestria Clips y escribe:

```
mac/instalar.sh --comprobar
```

Solo mira, no instala nada. Te dice qué falta y cómo ponerlo.

Si quieres que el instalador no pregunte nada (por ejemplo, para ver solo qué falta sin instalar), usa `mac/instalar.sh --sin-preguntas`: contesta «no» a todo y te dice qué falta.

## 2. Conectar Claude

Maestria Clips trabaja con **Claude Code**, el programa de Claude para el ordenador, y lo usa con tu propia cuenta de Claude (la app no te pide ninguna clave para esto). **Sin Claude conectado, la app no te deja seguir.**

1. **Instala Claude Code** si no lo tienes. El instalador (paso 1) te lo pregunta: «¿Instalo Claude Code? … (S/n)». **Pulsa Intro para que lo instale** (o escribe `n` y pulsa Intro si prefieres hacerlo tú). Usa el instalador oficial de Anthropic y no pide la contraseña del Mac.

   Si lo saltaste, puedes instalarlo a mano pegando esta línea en Terminal (es la de la guía oficial, <https://docs.claude.com/en/docs/claude-code/setup>):

   ```
   curl -fsSL https://claude.ai/install.sh | bash
   ```

2. **Entra con tu cuenta.** El instalador te pregunta «¿Abro el inicio de sesión de Claude?»: **pulsa Intro**. Se abre el navegador: entra con tu cuenta de Claude y acepta. Entras tú; el instalador no ve ni guarda nada de tu cuenta.

   Si contestaste que no, puedes hacerlo cuando quieras: abre Terminal, escribe esto y pulsa Intro:

   ```
   claude auth login
   ```
3. **Comprueba que está bien.** En Terminal, dentro de la carpeta de Maestria Clips, escribe:

   ```
   mac/instalar.sh --comprobar
   ```

   Debe salir una línea como `✓ Claude Code 2.1.0 (con tu sesión)`. Si dice «sin sesión», repite el paso 2. Si dice que falta Claude Code, repite el paso 1.

Solo hace falta una vez. Si un día cierras la sesión de Claude, la app te lo dirá: vuelve a escribir `claude auth login`.

## 3. Abrir la app

1. En la carpeta `mac`, haz doble clic en **`Abrir Maestria Clips.command`**.
2. La primera vez tarda unos minutos en prepararse. Después se abre sola en tu navegador, en la dirección `http://127.0.0.1:4317`.
3. La app sigue encendida mientras esa ventana de Terminal esté abierta. **Para apagarla, cierra la ventana** (o pulsa Control + C dentro de ella).

La app solo se puede abrir desde tu propio Mac: nadie de fuera puede entrar.

Consejo: arrastra `Abrir Maestria Clips.command` al Dock (a la derecha de la línea) para abrirla con un clic.

### Los estilos del equipo

El `.zip` trae los estilos de edición que ha preparado el equipo (están en la carpeta `estilos-incluidos`). Cuando crees tu cuenta en la bienvenida de la app (`/bienvenida`) y entres en **Estilos**, aparecen solos. La primera vez puede tardar unos segundos. Si borras uno, no vuelve. Las actualizaciones (`.bundle`) no traen estilos nuevos. Si lo instalaste desde GitHub no hay estilos del equipo: copia el primero desde un enlace en **Estilos**.

## 4. Conectar Claude Code (MCP)

Con esto, Claude Code puede usar Maestria Clips por ti: buscar vídeos de la competencia, transcribir, recortar, editar y preparar publicaciones. Claude solo hace lo que tu clave le permite y todo queda apuntado en la app.

### Paso 1: crea una clave en la app

1. Abre la app (paso 3).
2. En el menú, en **Marca y sistema**, entra en **Sistema**.
3. Busca el apartado **Claves de mclips y del MCP**.
4. Escribe un nombre, por ejemplo `Claude Code`, y pulsa **Crear clave**.
5. **Copia la clave.** Solo se enseña una vez. Si la pierdes, revócala y crea otra.

La clave es como una contraseña: no la compartas ni la pegues en documentos.

### Paso 2: dile a Claude Code dónde está Maestria Clips

Abre Terminal y escribe este comando, cambiando dos cosas:

- `PEGA_AQUI_TU_CLAVE` por la clave que copiaste.
- La ruta entre comillas por la de tu carpeta. Truco: escribe el comando hasta `-- node ` (con el espacio), y luego arrastra el archivo `mcp.ts` (está en la carpeta `cli` de Maestria Clips) a la ventana de Terminal; la ruta se escribe sola.

```
claude mcp add --scope user maestria-clips -e MCLIPS_CLAVE=PEGA_AQUI_TU_CLAVE -- node "/Users/tu-usuario/Maestria Clips/cli/mcp.ts"
```

`--scope user` hace que Maestria Clips esté disponible en Claude Code desde cualquier carpeta.

### Paso 3: comprueba que funciona

1. Escribe en Terminal:

   ```
   claude mcp list
   ```

   Debe aparecer `maestria-clips`. Si dice que no conecta, revisa que la app esté abierta (paso 3) y que la ruta y la clave estén bien.
2. Abre Claude Code y pídele, por ejemplo: «Usa Maestria Clips y dime qué cuentas tengo».

**La app tiene que estar abierta** para que Claude Code pueda usarla.

### Cambiar o quitar la conexión

- Para cambiar la clave: `claude mcp remove maestria-clips --scope user` y vuelve a hacer el paso 2 con la clave nueva.
- Para cortar el acceso de Claude Code al momento: en la app, **Sistema → Claves de mclips y del MCP**, pulsa **Revocar** en esa clave.
- Si cambiaste el puerto de la app con `MCLIPS_PUERTO`, añade también `-e MCLIPS_PUERTO=<puerto>` al comando del paso 2.

## 5. El comando mclips (opcional)

Lo mismo que hace Claude Code se puede hacer a mano desde Terminal, dentro de la carpeta de Maestria Clips:

```
export MCLIPS_CLAVE=PEGA_AQUI_TU_CLAVE
node cli/mclips.ts ayuda
```

## Actualizar

1. Cierra la app (cierra su ventana de Terminal).
2. Deja el archivo de actualización que te hemos mandado (`maestria-AAAA-MM-DD.bundle`) dentro de la carpeta `mac` de Maestria Clips. No hace falta borrar los anteriores: se usa siempre el más nuevo.
3. En la carpeta `mac`, haz doble clic en **`Actualizar Maestria Clips.command`**. Se abre una ventana de Terminal.
4. Al terminar, la ventana te dice si todo ha ido bien. Pulsa Intro para cerrarla y vuelve a abrir la app.

Si dice que el archivo «no es una actualización válida», pídelo otra vez: puede haber llegado incompleto. No se habrá cambiado nada.

Si lo prefieres, en Terminal, dentro de la carpeta de Maestria Clips: `mac/actualizar.sh`.

Si lo instalaste desde GitHub, no hace falta el paso 2: sin ningún `.bundle` en la carpeta `mac`, la actualización baja la versión nueva de GitHub.

Antes de actualizar hace una copia de tu base de datos en la carpeta `copias` de tus datos (también si los moviste a otro disco). Tus datos y tus claves se conservan.

También guarda una copia de la app instalada para volver a la versión de antes si algo falla. Cuando termina bien (o ha vuelto atrás sin problemas), esa copia se borra sola. Si no pudo volver atrás del todo, la deja y te dice dónde está para recuperarla.

## Mover tus datos a otro disco

Tus datos están en la carpeta `datos` de Maestria Clips. Para llevarlos a otro disco, cierra la app y usa:

```
mac/mover-datos.sh "/Volumes/MiDisco/Maestria datos"
```

Copia los datos, comprueba que están bien y, desde entonces, la app, el instalador, el lanzador y el actualizador usan la carpeta nueva. El original no se borra: bórralo tú cuando veas que todo funciona.

## Si algo falla

- **La ventana dice que falta algo:** vuelve a abrir `Instalar Maestria Clips.command` y acepta lo que falte.
- **Dice que falta Homebrew:** mira «Si te falta Homebrew» en el paso 1.
- **Recién instalado Claude Code, la ventana dice que no encuentra `claude`:** cierra la ventana de Terminal, abre otra y vuelve a abrir el instalador.
- **La app dice que Claude no está conectado o no está instalado:** haz el paso 2 (Conectar Claude) y vuelve a probar.
- **El navegador no abre la app:** espera un poco (la primera vez tarda) o abre `http://127.0.0.1:4317` a mano.
- **El recorte vertical no sigue a la persona:** falta el detector de caras YuNet. Ejecuta `mac/instalar.sh --comprobar` y después el instalador.
- **Claude Code no ve Maestria Clips:** comprueba que la app está abierta, que `claude mcp list` muestra `maestria-clips` y que la clave no está revocada.

## Para el equipo: preparar la entrega

En tu copia del repositorio, con todo guardado en git:

```
mac/empaquetar.sh ~/Desktop/entrega
```

Deja en esa carpeta el `.zip` (instalación nueva) y el `.bundle` (actualización) de hoy. Solo lleva lo guardado en git: nunca `datos/`, claves ni cambios sin guardar. Para ver qué haría sin crear nada: `mac/empaquetar.sh --simular ~/Desktop/entrega`.

Para que el `.zip` lleve los estilos validados del equipo, expórtalos antes y pásaselos (el `.bundle` y GitHub nunca los llevan):

```
mac/exportar-estilos.sh <carpeta de datos> ~/Desktop/estilos
mac/empaquetar.sh --estilos ~/Desktop/estilos ~/Desktop/entrega
```

El paquete es ligero (unos 1,5 MB los 23): spec, análisis y la foto del gancho de cada estilo. No lleva vídeos, transcripciones, reels de otros creadores ni nada de la marca del equipo.
