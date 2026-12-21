# Maestria Clips

App local para Mac que convierte vídeos largos de cara a cámara en clips verticales listos para Instagram.
Transcribe, busca los mejores tramos, recorta en vertical siguiendo a quien habla, edita con un estilo
(subtítulos, títulos, gráficos, B-roll, música) y saca 5 versiones de cada clip para publicarlas como Trial Reels.
También hace carruseles y mide lo publicado.

Todo funciona en tu Mac: los vídeos, los datos y las claves se quedan en tu equipo.

## Qué hay dentro

| Carpeta | Qué es |
|---|---|
| `app/` | La app (Next.js 16 + React 19, SQLite con `better-sqlite3`). Solo escucha en `127.0.0.1`. |
| `motores/` | Los motores en Python: transcribir (Whisper), recortar, limpiar, huella, versiones, reelkit (edición con HyperFrames), carrusel, objeto3d (Blender) y descargar. |
| `cli/` | El comando `mclips` y el servidor MCP para usar la app desde Claude Code. |
| `migraciones/` | El esquema de la base local. |
| `mac/` | Instalar, abrir y actualizar con doble clic, y empaquetar la entrega. |
| `central/` | v2 en construcción: central en Supabase (esquema, RLS por roles). |
| `specs/` | Especificaciones: `001` (v1, cerrada) y `002` (v2, en diseño). |
| `docs/INSTALAR.md` | La guía de instalación paso a paso, para quien no programa. |

## Requisitos

- macOS reciente (probado en Mac con chip de Apple).
- [Homebrew](https://brew.sh), Node 20 o superior y Python 3.14 (con 3.12 o superior suele funcionar).
- ffmpeg, whisper-cpp, yt-dlp y exiftool (el instalador los pone con Homebrew).
- Una cuenta de Claude con **Claude Code**: la app trabaja con Claude a través de tu propia cuenta.
- Opcional: Blender (objetos 3D) y claves de los servicios que quieras usar (Zernio para publicar,
  ScrapeCreators, Pixabay, Pexels, ElevenLabs, HeyGen). Las claves se pegan en **Ajustes → Conexiones**.

## Instalar en Mac

```sh
git clone https://github.com/supporteternity/maestria-clips.git
cd maestria-clips
mac/instalar.sh            # pregunta antes de instalar o descargar cada cosa
mac/instalar.sh --comprobar  # solo mira qué falta
```

Después abre la app con doble clic en `mac/Abrir Maestria Clips.command`.
La guía completa, paso a paso, está en [docs/INSTALAR.md](docs/INSTALAR.md).

Los datos de la app van a `datos/` (o a la carpeta de `MCLIPS_DATOS`) y nunca se suben a git.
Mira [.env.example](.env.example) para las variables opcionales.

## Cómo probar

```sh
cd app && npm ci && npx vitest run && npx tsc --noEmit && npx eslint .
cd ../cli && npm ci && npm test
cd .. && python3 -m pytest -q motores/
```

No lances `vitest` desde la raíz: cada paquete tiene su configuración.
Con `MCLIPS_SIMULAR=1` las integraciones responden con respuestas grabadas y no salen a internet ni gastan créditos.

## Estado

- **v1**: cerrada. App local completa: vídeos, clips, edición con estilos, versiones, carruseles, publicación con Zernio y métricas.
- **v2**: en construcción. Equipo con roles y un central en Supabase (`central/`, `specs/002-maestria-clips-v2/`).

## Licencia y marca

El código se publica con licencia [MIT](LICENSE).
El nombre «Maestria» y sus logos (`docs/marca/`, `app/public/`) son marcas del autor y no entran en la licencia MIT.

Código de terceros incluido: GSAP (`motores/comun/vendor/gsap.min.js`, licencia estándar de GreenSock; el aviso va
dentro del archivo), el reproductor de HyperFrames (`motores/comun/vendor/hyperframes-player/`, Apache-2.0, con su
LICENSE) y las plantillas de [spec-kit](https://github.com/github/spec-kit) (MIT) en `.specify/` y `.claude/skills/`.

## Seguridad

Para avisar de un fallo, mira [SECURITY.md](SECURITY.md).
