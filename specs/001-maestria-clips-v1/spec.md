# Especificación: Maestria Clips v1 (una marca, en local)

**Rama**: `main` (sin rama de funcionalidad; el repo es local y aún sin commits)

**Creada**: 2026-12-08

**Estado**: Borrador

**Entrada**: «Construir la v1 de Maestria Clips: una app que se descarga y se usa en local (Mac primero, Windows después) para una sola marca. Flujo: Mi marca → Competencia → transcribir → estructura → guion → vídeo → Editor (5 versiones) → publicar Trial Reels → medir → pasar al feed a mano. Se maneja también desde Claude por CLI y MCP. La v2 (clippers, roles, servidor central) queda fuera.»

## Aclaraciones

### Sesión 2026-12-08

- Q: Si la persona olvida su contraseña de la app, ¿cómo recupera el acceso? → A: Con una clave de recuperación que la app muestra una vez al crear la cuenta.
- Q: ¿Qué hace la app con los vídeos pesados una vez publicados? → A: Los conserva, muestra cuánto ocupa cada cosa, avisa cuando queda poco disco y ofrece un botón de limpiar lo ya publicado con confirmación.
- Q: ¿Cuánto puede tardar como máximo generar las 5 versiones de un clip de 60 segundos en un Mac normal? → A: Hasta 10 minutos, con progreso visible y sin bloquear la app.
- Q: ¿La app debe tener un tope mensual de créditos de ScrapeCreators que respete? → A: Sí: tope configurable en Ajustes, aviso al llegar al 80 % y una confirmación extra explícita al alcanzarlo.
- Q: Si una publicación falla, ¿qué hace la app? → A: No reintenta sola: muestra el error en Errores y ofrece un botón de reintento, que antes comprueba que la publicación no se hizo ya.
- Q: ¿Entra en el Editor la captura de páginas oficiales con zoom del estilo reelkit? → A: Sí, es parte del estilo.
- Q: ¿De dónde sale la música? → A: La persona sube la suya en Mi marca, con licencia; nunca entra por defecto, solo si se pide en el chat de edición. Ver FR-044.
- Q: Sin internet, ¿qué debe poder hacer la app? → A: Abrir, revisar y editar vídeo ya subido; avisar claro y permitir reintentar lo que necesita red.
- Q: ¿Hay tamaño máximo de archivos subidos? → A: Sin límite fijo; avisa si supera 5 GB o si no cabe en el disco.

## Escenarios de usuario y pruebas *(obligatorio)*

La persona usuaria es el creador o la marca (sin perfil técnico) que instala la app en su propio equipo. Los escenarios van por orden de importancia; cada uno se puede probar solo y entrega valor por sí mismo.

### Historia 1 · Pasada de punta a punta con una cuenta de Instagram (Prioridad: P1)

La persona instala la app en un Mac, entra con email y contraseña, conecta solo Claude, añade una cuenta de competencia de Instagram, elige uno de sus mejores vídeos y lo transcribe. La app saca su estructura. Con una oferta y un cliente ideal escritos a mano, la persona escribe un guion, lo graba y lo sube. La app genera 5 versiones realmente distintas, la persona publica una como Trial Reel en una cuenta de prueba y, una hora después, ve sus métricas. Cada paso queda en Logs.

**Por qué esta prioridad**: demuestra que el producto entero funciona con datos reales. Hasta que la persona lo vea funcionando no se construye nada más.

**Prueba independiente**: con un Mac limpio y una cuenta de Instagram de prueba conectada, recorrer el flujo completo sin ayuda del equipo técnico y comprobar que el Trial Reel publicado sale de un vídeo de la competencia y muestra sus vistas reales.

**Escenarios de aceptación**:

1. **Dado** un Mac sin la app, **cuando** la persona sigue la guía de instalación, **entonces** llega al onboarding sin abrir una terminal ni editar archivos.
2. **Dado** el onboarding, **cuando** la persona conecta solo Claude, **entonces** puede entrar en la app y las demás conexiones (Zernio, ScrapeCreators, ElevenLabs, HeyGen) quedan como «pendientes» sin bloquearla.
3. **Dado** una cuenta de competencia, **cuando** la persona pide sus mejores vídeos, **entonces** la app enseña el coste en créditos antes de gastarlos y solo continúa si la persona confirma.
4. **Dado** un vídeo transcrito, **cuando** la persona pide la estructura, **entonces** recibe una estructura con gancho, desarrollo, prueba y llamada a la acción guardada en su biblioteca.
5. **Dado** un guion grabado y subido, **cuando** la persona pide las versiones, **entonces** salen 5 versiones que difieren en gancho, orden, final, encuadre, ritmo y audio, no solo en metadatos.
6. **Dado** una versión elegida, **cuando** la persona la publica, **entonces** se publica como Trial Reel con graduación manual en la cuenta de prueba y aparece con su estado.
7. **Dado** un Trial Reel publicado, **cuando** pasa una hora con la app abierta, **entonces** la app muestra vistas, likes, comentarios, compartidos, guardados y retención reales.
8. **Dado** cualquier paso del flujo, **cuando** se completa o falla, **entonces** queda registrado en Logs (quién: la persona, Claude o el sistema; qué; dónde) y los fallos aparecen en Errores.

---

### Historia 2 · Editor con recortar vídeos largos (Prioridad: P2)

La persona sube una carpeta con vídeos o pega enlaces (YouTube u otros sitios), y la app propone los mejores tramos de un vídeo largo (de 10 a 25 minutos, horizontal) como clips verticales que siguen la cara. Sobre cada clip aplica el estilo elegido y genera 5 versiones, con los cuatro formatos de título disponibles. Limpia metadatos, escribe la ubicación y crea las descripciones.

**Por qué esta prioridad**: es donde está el valor tras la pasada: sacar mucho material publicable de un solo vídeo largo.

**Prueba independiente**: con un vídeo real de 25 minutos, obtener clips verticales y 5 versiones por clip, y comprobar que ninguna copia solo cambia metadatos.

**Escenarios de aceptación**:

1. **Dado** un vídeo largo horizontal, **cuando** la persona pide recortar, **entonces** recibe clips verticales de unos 30 a 90 segundos que siguen a la persona que habla.
2. **Dado** un clip, **cuando** la persona elige un formato (vertical completo, con franjas negras y título, título subrayado o título que desaparece), **entonces** el resultado respeta ese formato.
3. **Dado** una versión terminada, **cuando** se «limpia y sube», **entonces** el archivo no conserva metadatos de origen y lleva la ubicación configurada.
4. **Dado** las 5 versiones de Instagram, **cuando** se generan las descripciones, **entonces** cada una lleva un gancho de 4 a 9 palabras sin emojis y las 5 comparten los mismos 5 hashtags.
5. **Dado** el Editor, **cuando** la persona lo maneja con botones o pidiéndoselo a Claude, **entonces** ambas vías producen el mismo resultado.
6. **Dado** un vídeo de otra fuente (URL), **cuando** la descarga falla, **entonces** la persona ve el motivo y puede subir el archivo a mano.

---

### Historia 3 · Trial Reels completos (Prioridad: P3)

La persona conecta sus redes y publica Trial Reels en Instagram y vídeos normales en TikTok, YouTube y Facebook. La app mide según la edad de cada publicación (con la app abierta o, si se activa, con la app cerrada; ver `docs/superpowers/specs/2026-12-21-b5-cadencia-metricas-design.md`), marca los ganadores y avisa de las reglas de publicación aprendidas. La persona decide a mano cuándo pasar un vídeo al feed y puede resubir ganadores.

**Por qué esta prioridad**: cierra el ciclo publicar, medir y repetir lo que funciona.

**Prueba independiente**: durante 3 días, publicar y medir Trial Reels en una cuenta de prueba sin intervenir salvo para pasar al feed, y ver ganadores y avisos coherentes.

**Escenarios de aceptación**:

1. **Dado** un mismo vídeo ya publicado en una cuenta, **cuando** la persona intenta repetirlo antes de 4 días, **entonces** la app lo impide o avisa con claridad.
2. **Dado** una cuenta con 10 Trial Reels publicados hoy, **cuando** intenta publicar otro, **entonces** la app lo bloquea.
3. **Dado** dos subidas seguidas, **cuando** pasan menos de 30 minutos, **entonces** la app las espacia (30 a 45 minutos).
4. **Dado** vídeos con al menos 48 horas de vida, **cuando** se calculan ganadores, **entonces** se marca el 20 % con más vistas (P80) y la persona puede añadir ganadores a mano.
5. **Dado** varias publicaciones del mismo vídeo, **cuando** se agrupan, **entonces** se reconocen como el mismo vídeo por huella de fotogramas, no por portada ni pie.
6. **Dado** más de 6 Trial Reels por cada reel de feed, **cuando** la persona publica, **entonces** la app muestra un aviso, sin bloquear.
7. **Dado** un vídeo con más de 10.000 vistas en 24 horas, **cuando** se mide, **entonces** aparece como «pegando» (umbral configurable).
8. **Dado** que la app estuvo cerrada, **cuando** se abre, **entonces** recupera las métricas que faltan.

---

### Historia 4 · Mi marca personalizable (Prioridad: P4)

La persona cambia el nombre y el logo (por defecto «Maestria» con su logo), escribe o sube en PDF, DOCX, TXT o MD su cliente ideal, su oferta, su competencia y su tono, y elige idioma e idioma de los textos generados y la ubicación por cuenta o igual para todas.

**Por qué esta prioridad**: hace que el contenido generado sea suyo.

**Prueba independiente**: cambiar nombre y logo y comprobar que salen en toda la app; subir una oferta y ver que un guion nuevo la usa.

**Escenarios de aceptación**:

1. **Dado** un logo y un nombre nuevos, **cuando** se guardan, **entonces** aparecen en el menú, la entrada y la bienvenida.
2. **Dado** un archivo de oferta subido, **cuando** se escribe un guion, **entonces** el guion usa su contenido.
3. **Dado** el idioma «español latino», **cuando** se genera texto, **entonces** se escribe «AI», no «IA».
4. **Dado** la interfaz en español o en inglés, **cuando** la persona cambia el idioma, **entonces** menús y botones cambian, y los textos generados siguen su propio ajuste.

---

### Historia 5 · Claude por CLI y MCP (Prioridad: P5)

La persona maneja la app desde Claude Code: las mismas acciones que la app (competencia, guiones, versiones, carruseles, publicar y métricas). Lo que publica o gasta créditos enseña antes una vista previa y solo se ejecuta con confirmación. Todo queda en Logs como «Claude · MCP» o «Claude · CLI».

**Por qué esta prioridad**: potencia a quien ya trabaja con Claude Code, pero necesita motores que ya funcionen.

**Prueba independiente**: desde Claude Code, crear 5 versiones y un carrusel sin abrir la app, y verlos en la app y en Logs.

**Escenarios de aceptación**:

1. **Dado** el MCP conectado, **cuando** Claude pide publicar, **entonces** recibe una vista previa y no publica hasta recibir confirmación.
2. **Dado** una acción de Claude, **cuando** termina, **entonces** aparece en Logs con su origen.

---

### Historia 6 · Carruseles (Prioridad: P6) *(vuelve a la v1 el 2026-12-14, decisión del dueño; construida en 219cb03. Las imágenes las genera Codex con una cuenta de pago de la persona: con el plan gratuito sale el error `codex_sin_imagenes`)*

La persona copia un carrusel de Instagram o parte de un guion. Claude redacta la ficha, la app comprueba cifras y textos, se generan las imágenes (sin pie ni contador), la persona corrige slides sueltos (regenerando de cero o editando la imagen, a su elección) y se obtienen JPG de 1080×1350 sin metadatos, con la ubicación, y la descripción con 5 hashtags.

**Por qué esta prioridad**: ya existe como producto separado; aquí se integra.

**Prueba independiente**: crear un carrusel desde un guion y otro desde uno de la competencia, y publicarlos.

**Escenarios de aceptación**:

1. **Dado** un guion, **cuando** se pide un carrusel, **entonces** se generan los slides y se entrega un ZIP de JPG 1080×1350 sin metadatos.
2. **Dado** un slide mal hecho, **cuando** la persona elige corregirlo, **entonces** puede escoger regenerarlo de cero o editar la imagen.
3. **Dado** una ficha con una cifra que no está en el original, **cuando** se comprueba, **entonces** la app la frena y avisa.

---

### Historia 7 · Crear vídeo con voz clonada, avatar o animado (Prioridad: P7)

Desde un guion, la persona graba con teleprompter, o genera el vídeo con su voz clonada (ElevenLabs, y VoiceStudio como opción instalada aparte), con su avatar (HeyGen) o animado con HyperFrames.

**Por qué esta prioridad**: ahorra grabar, pero depende de cuentas externas con coste y de piezas nunca probadas (HeyGen).

**Prueba independiente**: de un guion salen 3 vídeos (voz, avatar y animado) y al menos uno se da por bueno.

**Escenarios de aceptación**:

1. **Dado** un guion y una voz clonada, **cuando** se pide el vídeo, **entonces** se genera con esa voz y se puede llevar al Editor.
2. **Dado** que VoiceStudio no está instalado, **cuando** la persona usa la voz, **entonces** la app usa ElevenLabs sin errores.

---

### Historia 8 · Instalación y actualización para el cliente en Mac y Windows (Prioridad: P8)

Una persona ajena al equipo descarga la app, la instala sola siguiendo una guía, publica su primer Trial Reel y puede actualizar con un botón. Primero Mac; Windows cuando Mac esté definido. *En la v1 (decisión del dueño): solo Mac, y se actualiza con doble clic en «Actualizar Maestria Clips.command» y un archivo `.bundle` (FR-005, el botón, está fuera).*

**Por qué esta prioridad**: es el requisito para entregar la app, pero se construye sobre todo lo anterior.

**Prueba independiente**: una persona que no es del equipo instala y publica su primer Trial Reel sin ayuda, en Mac y luego en Windows.

**Escenarios de aceptación**:

1. **Dado** una versión nueva, **cuando** la persona pulsa «Actualizar», **entonces** se actualiza sin perder sus datos ni sus claves.
2. **Dado** Windows 10 u 11, **cuando** se sigue la guía, **entonces** se llega al mismo punto que en Mac. *(fuera de la v1, decisión del dueño)*

---

### Casos límite

- La app se cierra a mitad de una publicación: al abrir, no se duplica ni se pierde la publicación.
- Se agotan los créditos de ScrapeCreators, ElevenLabs o HeyGen: la app avisa antes y no falla en silencio.
- Zernio o Instagram devuelven un límite (por ejemplo, 429 de Facebook por exceso de Reels en 24 h): el error queda en Errores con su causa y se puede reintentar.
- Una sesión de Claude o de Codex caduca: la app pide reconectar y no pierde el trabajo.
- Un vídeo supera el límite de Instagram (300 MB, 15 minutos, no 9:16): la app avisa y propone ajustar antes de publicar.
- Un estilo nuevo falla la prueba de 5 segundos: no aparece en el menú.
- Falta ffmpeg, Python u otro programa: el onboarding lo detecta y explica cómo arreglarlo.
- Dos tareas pesadas a la vez (transcripción y render): se hacen una cada vez para no saturar el equipo.
- Falta espacio en disco al procesar un vídeo largo.
- Un enlace de vídeo está caído o es privado.

## Requisitos *(obligatorio)*

### Requisitos funcionales

**Instalación y conexiones**
- **FR-001**: El sistema DEBE instalarse en un Mac por una persona sin perfil técnico, sin abrir una terminal ni editar archivos.
- **FR-002**: La entrada DEBE pedir solo email y contraseña (cuenta local, guardada en el equipo del cliente). Al crearla, la app DEBE mostrar una vez una clave de recuperación con la que se restablece la contraseña sin perder datos ni claves.
- **FR-003**: El sistema DEBE exigir solo la conexión con Claude; las demás conexiones (Codex, Zernio, ScrapeCreators, ElevenLabs, HeyGen) DEBEN poder saltarse y pedirse cuando se usan. *En la v1, la bienvenida y Ajustes solo ofrecen Claude, Zernio y ScrapeCreators: ElevenLabs y HeyGen van con funciones que están fuera (decisión del dueño). Codex usa la sesión de la propia persona y solo hace falta para las imágenes de los carruseles.*
- **FR-004**: Las claves las escribe la persona en el onboarding y DEBEN guardarse cifradas en su equipo, sin aparecer nunca en el código, el chat ni la documentación.
- **FR-005** *(fuera de la v1, decisión del dueño)*: El sistema DEBE ofrecer un botón de «Actualizar» que conserve los datos y las claves.

**Mi marca**
- **FR-006**: La persona DEBE poder cambiar el nombre y el logo de la marca, con «Maestria» y su logo por defecto.
- **FR-007**: El cliente ideal, la oferta, la competencia y el tono DEBEN poder escribirse o subirse en PDF, DOCX, TXT o MD, y Claude DEBE usarlos al escribir guiones, carruseles y descripciones.
- **FR-008**: El idioma de los textos generados DEBE ser elegible entre español neutro, latino, de España e inglés; en español latino DEBE escribirse «AI».
- **FR-009**: La interfaz DEBE estar disponible en español e inglés.
- **FR-010**: La ubicación escrita en cada vídeo e imagen DEBE poder fijarse por cuenta social o igual para todas, con ciudad, estado, país, código y coordenadas, y la elige la persona en el onboarding.

**Competencia y guiones**
- **FR-011**: La persona DEBE poder añadir cuentas de competencia y ver sus vídeos ordenados por vistas o por veces sobre su media.
- **FR-012**: El sistema DEBE mostrar el coste en créditos antes de cada búsqueda o transcripción de competencia y pedir confirmación. La persona DEBE poder fijar un tope mensual de créditos en Ajustes; la app DEBE avisar al llegar al 80 % y pedir una confirmación extra explícita al alcanzarlo.
- **FR-013**: El sistema DEBE transcribir los vídeos propios en local, sin enviarlos a servicios externos.
- **FR-014**: El sistema DEBE extraer de un vídeo transcrito su estructura (gancho, desarrollo, prueba y CTA) y guardarla en una biblioteca.
- **FR-015**: El sistema DEBE escribir un guion a partir de una estructura, la oferta y el cliente ideal, con acciones de «otro gancho», «acortar» y «reforzar CTA».

**Crear vídeo**
- **FR-016**: El sistema DEBE ofrecer teleprompter para grabar el guion, y permitir llevar el bruto al Editor.
- **FR-017** *(fuera de la v1, decisión del dueño)*: El sistema DEBE poder generar vídeo con voz clonada (ElevenLabs; VoiceStudio opcional si está instalado), con avatar (HeyGen) y animado (HyperFrames).

**Editor**
- **FR-018**: El Editor DEBE aceptar bruto desde una carpeta o archivo local y desde enlaces de YouTube u otros sitios.
- **FR-019**: El sistema DEBE recortar vídeos largos en clips verticales que siguen la cara.
- **FR-020**: El Editor DEBE editar con HyperFrames usando los estilos que la persona le dé, y ofrecer «Añadir nuevo estilo» a partir de un reel de referencia, con una prueba de 5 segundos que lo valida antes de aparecer en el menú. *En la v1 (opción A, aprobada por el dueño), la prueba usa la muestra que sube la persona, de hasta 15 segundos.*
- **FR-021** *(fuera de la v1, decisión del dueño)*: Cada una de las 5 versiones DEBE cambiar gancho, orden de la información, final, encuadre, ritmo y audio; cambiar solo metadatos NO es suficiente.
- **FR-022**: El Editor DEBE ofrecer los cuatro formatos de título: vertical completo, vertical con franjas negras y título, completo con el título subrayado y completo con el título que desaparece.
- **FR-023**: El sistema DEBE limpiar metadatos y escribir la ubicación en cada vídeo e imagen entregados.
- **FR-024**: El sistema DEBE generar descripciones automáticas por plataforma; en Instagram, con 5 hashtags iguales en las 5 versiones y ganchos de 4 a 9 palabras sin emojis.
- **FR-025**: El Editor DEBE poder manejarse con botones o pidiéndoselo a Claude, con los mismos motores por detrás.

**Carruseles**
- **FR-026** *(en la v1 desde el 2026-12-14; las imágenes, con Codex de pago)*: El sistema DEBE crear carruseles copiando uno de Instagram o desde un guion, con ficha redactada por Claude, comprobación de cifras y textos, imágenes generadas sin pie ni contador, y entrega en JPG de 1080×1350 sin metadatos, con ubicación y descripción con 5 hashtags.
- **FR-027** *(en la v1 desde el 2026-12-14)*: Para corregir un slide, la persona DEBE poder elegir entre regenerarlo de cero o editar la imagen.

**Trial Reels y métricas**
- **FR-028**: El sistema DEBE publicar como Trial Reel con graduación manual en Instagram, y publicar de forma normal en TikTok, YouTube y Facebook, a través de Zernio. *En la v1, solo Instagram (decisión del dueño): TikTok, YouTube y Facebook quedan fuera.*
- **FR-028b**: Si una publicación falla, el sistema NO DEBE reintentarla por su cuenta: DEBE mostrar el error y ofrecer un botón de reintento que antes compruebe que la publicación no se hizo ya, para evitar duplicados.
- **FR-029**: El sistema DEBE medir vistas, likes, comentarios, compartidos, guardados y retención según la edad de la publicación (pasadas cada hora que solo leen las que tocan; ver `docs/superpowers/specs/2026-12-21-b5-cadencia-metricas-design.md`) mientras la app esté abierta, y recuperar los datos que falten al abrirla.
- **FR-030**: El sistema DEBE marcar «pegando» a los vídeos con más de 10.000 vistas en 24 horas (umbral configurable).
- **FR-031**: El sistema DEBE aplicar las reglas: mínimo 4 días entre repeticiones del mismo vídeo en la misma cuenta, máximo 10 Trial Reels al día por cuenta y 30 a 45 minutos entre subidas.
- **FR-032**: El sistema DEBE marcar como ganador al top 20 % de vistas (P80) con al menos 48 horas de vida, o por marca manual, y reconocer el mismo vídeo por huella de fotogramas.
- **FR-033** *(fuera de la v1, decisión del dueño)*: El sistema DEBE avisar, sin bloquear, cuando se supere un reel de feed por cada 6 Trial Reels.
- **FR-034**: Pasar un vídeo al feed y resubir ganadores DEBE decidirlo siempre una persona; no hay publicación automática.

**Claude por CLI y MCP**
- **FR-035**: El sistema DEBE ofrecer el comando `mclips` y un servidor MCP local que Claude Code lance, con las mismas acciones que la app.
- **FR-036**: Toda acción que publique o gaste créditos DEBE mostrar primero una vista previa y ejecutarse solo con confirmación.

**Sistema**
- **FR-037**: El sistema DEBE registrar en Logs qué se hizo, quién (la persona, Claude o el sistema) y dónde, desde el primer día.
- **FR-038**: El sistema DEBE registrar Errores con la opción de «marcar arreglados».
- **FR-039**: Los datos de la persona DEBEN vivir en una carpeta propia que nunca se sube a git, con la opción de moverla a otro disco. La app NO DEBE borrar vídeos por su cuenta: DEBE mostrar cuánto ocupa cada cosa, avisar cuando quede poco disco y ofrecer limpiar lo ya publicado solo con confirmación.
- **FR-040**: Los identificadores de marca y de persona DEBEN existir desde el principio, para que la v2 pueda trasladar los datos a un servidor central sin rehacer la v1.
- **FR-041**: El sistema DEBE ejecutar las tareas pesadas (transcribir, renderizar) una cada vez.
- **FR-042**: La interfaz DEBE seguir la maqueta `docs/maqueta-v1.html`: estilo Apple claro y azul, modo oscuro, accesible con «reducir movimiento» y «reducir transparencia».
- **FR-043**: El estilo del Editor DEBE poder buscar y capturar las páginas oficiales de lo que se menciona en el vídeo, mostrarlas con zoom y avisar antes del montaje si lo dicho contradice la página.
- **FR-044**: La música NO DEBE incluirse nunca por defecto. La persona sube sus pistas en Mi marca → Música, y la app avisa de que necesitan licencia. La música entra **solo** si la persona la pide en el chat de edición, al 20 % de volumen por defecto. Los estilos copiados que piden efectos de sonido (whooshes, golpes, pops) los llevan sintetizados con ffmpeg, sin archivos de terceros; los demás estilos van sin efectos. *(En la v1: F11, 12f4efc, migración 0014.)*
- **FR-045**: Sin conexión a internet, el sistema DEBE permitir abrir la app, revisar y editar vídeo ya subido; lo que necesita red (competencia, guiones, publicar y métricas) DEBE mostrar un aviso claro de «sin conexión» y permitir reintentar.
- **FR-046**: El sistema NO DEBE imponer un tamaño máximo a los archivos subidos, pero DEBE avisar antes de empezar si superan 5 GB o si no caben en el disco.

### Entidades clave

- **Persona**: quien usa la app; identificador, email y preferencias.
- **Marca**: nombre, logo, cliente ideal, oferta, competencia, tono, idioma y ubicación por defecto.
- **Conexión**: servicio externo (Claude, Codex, Zernio, ScrapeCreators, ElevenLabs, HeyGen) con su estado; la clave se guarda cifrada.
- **Cuenta social**: red, usuario, ubicación y estado de conexión.
- **Cuenta de competencia**: cuenta seguida y sus vídeos analizados.
- **Vídeo analizado**: vídeo de la competencia con sus métricas, transcripción y estructura.
- **Estructura**: gancho, desarrollo, prueba y CTA, guardada en la biblioteca.
- **Guion**: texto escrito con una estructura, la oferta y el cliente ideal.
- **Bruto**: vídeo de origen (archivo, carpeta o enlace).
- **Clip**: tramo vertical recortado de un bruto.
- **Estilo**: carpeta con ficha y motor, validado o no.
- **Versión**: una de las 5 variantes de un clip, con formato, descripción y huella de fotogramas.
- **Carrusel**: ficha, slides y descripción.
- **Publicación**: versión enviada a una cuenta, con tipo (Trial Reel o normal), estado y fecha.
- **Métrica**: lectura horaria de una publicación.
- **Ganador**: publicación o vídeo marcado por P80 o a mano.
- **Registro de actividad y Error**: qué se hizo, quién y dónde; fallos con estado «arreglado».

## Criterios de éxito *(obligatorio)*

### Resultados medibles

- **SC-001**: Una persona sin perfil técnico completa la instalación y el onboarding mínimo en menos de 30 minutos y sin ayuda del equipo.
- **SC-002**: En la pasada de punta a punta, se ve en la app un Trial Reel publicado que salió de un vídeo de la competencia, con sus vistas reales, y cada paso aparece en Logs.
- **SC-003**: De un vídeo de 25 minutos salen al menos 10 clips verticales y la persona da por buenos al menos 7.
- **SC-004**: El 100 % de las versiones entregadas difiere del original en gancho, encuadre, ritmo y audio, y ninguna conserva metadatos de origen. *En la v1 no se exige el gancho distinto dentro del vídeo (FR-021 está fuera, decisión del dueño): las versiones difieren en encuadre, título y huella.* Las 5 versiones de un clip de 60 segundos se generan en menos de 10 minutos en un Mac normal, con el progreso visible y sin bloquear la app.
- **SC-005**: Durante 3 días seguidos, una cuenta de prueba publica y mide Trial Reels sin intervención manual, salvo pasar al feed, y respeta el 100 % de las reglas (4 días, 10 al día, 30-45 min).
- **SC-006**: Desde Claude Code, la persona crea 5 versiones y un carrusel sin abrir la app, y ambos aparecen en la app y en Logs como «Claude · MCP» o «Claude · CLI».
- **SC-007**: Ninguna acción que gaste créditos o publique se ejecuta sin que la persona haya visto antes el coste o la vista previa y haya confirmado.
- **SC-008**: Una persona ajena al equipo instala la app sola y publica su primer Trial Reel, primero en Mac y después en Windows. *En la v1, solo Mac: Windows queda fuera (decisión del dueño).*
- **SC-009**: Tras una actualización, el 100 % de los datos y las claves siguen disponibles.

## Fuera de la v1

- Clippers, multicuentas de clippers, 6 roles, varios clientes y servidor central.
- Metas con aviso, pagos por vistas, revisión del director con copia en Drive, formación y fijados estilo YouTube.
- MCP por red con claves que crea el superadmin.
- Remotion y publicación automática (autopilot).
- Conexión directa con Google Drive y app de escritorio con instalador propio (Electron o Tauri).
- Medición con la app cerrada.
- Voz clonada y avatar (FR-017); gancho y orden distintos dentro de cada versión (FR-021); aviso de un reel de feed por cada 6 Trial Reels (FR-033); «Actualizar» real (FR-005: sigue la instrucción de `mac/actualizar.sh`).
- Publicar en TikTok, YouTube y Facebook (FR-028) y Windows (SC-008).

## Suposiciones

- La persona usa una sola marca y tiene suscripción de Claude. (ChatGPT/Codex hace falta para las imágenes de los carruseles, con una cuenta de pago.)
- Solo Mac en la v1; Windows 10/11 queda para después (decisión del dueño).
- Todo se publica a través de Zernio; el repositorio es privado y solo para clientes.
- Los estilos de HyperFrames los entrega el equipo más tarde; la primera pasada usa el estilo reelkit.
- Las métricas dependen de que la app esté abierta; Zernio guarda el histórico.
- Las pruebas con créditos de ScrapeCreators, ElevenLabs y HeyGen se dejan para el final y gastan lo mínimo.
- VoiceStudio es opcional, lo instala la persona aparte y se usa por su API local; no se empaqueta con la app. Esa API no está verificada.
- La descarga de vídeos con ScrapeCreators no está verificada; si no sirve, YouTube se descarga con otra herramienta de código abierto.
- Los datos, los vídeos y las claves se quedan en el equipo del cliente.
- Cada versión de Instagram respeta los límites de la API (100 publicaciones por 24 h, MP4 o MOV de 3 s a 15 min, máximo 300 MB, 9:16).
