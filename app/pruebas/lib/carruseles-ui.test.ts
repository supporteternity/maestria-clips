// C5 · Pantalla «Carruseles» (diseño 2026-12-14 carruseles §5; api-local.md regla 56). Lógica de vista sin React.
import { describe, it, expect } from "vitest";
import {
  accionesFase,
  etiquetaCasilla,
  alternarEleccion,
  anadirSlide,
  bloquesGuion,
  camposCabecera,
  camposSlide,
  cambiarCabecera,
  cambiarSlide,
  claseFase,
  claveFase,
  lineasGasto,
  mensajeErrorCarrusel,
  miniatura,
  pareceCarruselInstagram,
  pasosCarrusel,
  quitarSlide,
  textoFalta,
  trabajoVivo,
  urlConVersion,
  CASILLAS_SLIDE,
  caben,
  cuerpoMarca,
  errorDeFin,
  casillasVisibles,
  handleValido,
  MAX_BYTES_FOTO,
} from "@/lib/carruseles-ui";
import { TEXTOS, traducir } from "@/i18n/textos";
import type { CarruselPublico } from "@/contratos/tipos";

const BASE: CarruselPublico = {
  id: "01C",
  titulo: "Errores con la IA",
  origen: "guion",
  enlace_origen: null,
  slides: 2,
  cta: "GUÍA",
  fondo: "oscuro",
  fase: "ficha",
  ficha: { cabecera: { carrusel: "c_01c", slides: "2", cta: "GUÍA", fondo: "oscuro" }, slides: [{ titular: "Uno" }, { titular: "Dos", raro: "x" }] },
  avisos_ficha: [],
  imagenes: [],
  para_elegir: [],
  originales: [],
  descripcion: null,
  variaciones: [],
  trabajo: null,
  creado_en: "2026-12-14T10:00:00Z",
  actualizado_en: "2026-12-14T10:00:00Z",
};

describe("enlace de Instagram de un carrusel", () => {
  it("acepta /p/ (con o sin usuario delante) y rechaza reels y otras webs", () => {
    expect(pareceCarruselInstagram("https://www.instagram.com/p/ABC_12-x/")).toBe(true);
    expect(pareceCarruselInstagram(" https://instagram.com/p/ABC?img_index=1 ")).toBe(true);
    expect(pareceCarruselInstagram("https://www.instagram.com/maria/p/ABC/")).toBe(true);
    expect(pareceCarruselInstagram("https://www.instagram.com/reel/ABC/")).toBe(false);
    expect(pareceCarruselInstagram("https://example.com/p/ABC/")).toBe(false);
    expect(pareceCarruselInstagram("instagram.com/p/ABC")).toBe(false);
    expect(pareceCarruselInstagram("")).toBe(false);
  });
});

describe("guion en bloques «SLIDE n»", () => {
  it("cuenta los bloques; sin ninguno, 0", () => {
    expect(bloquesGuion("SLIDE 1\nHola\n\nSLIDE 2\nAdiós")).toBe(2);
    expect(bloquesGuion("slide 1: hola\nSlide 2 - adiós\nSLIDE 3")).toBe(3);
    expect(bloquesGuion("Un texto sin bloques")).toBe(0);
    expect(bloquesGuion("Este SLIDE 1 no empieza línea")).toBe(0);
  });
});

describe("fase", () => {
  it("cada fase tiene su texto en los dos idiomas y su chip", () => {
    for (const f of ["ficha", "generando", "revision", "elegir", "cerrado", "fallido"] as const) {
      expect(TEXTOS.es[claveFase(f)], f).toBeTruthy();
      expect(TEXTOS.en[claveFase(f)], f).toBeTruthy();
    }
    expect(claseFase("cerrado")).toBe("ok");
    expect(claseFase("fallido")).toBe("mal");
    expect(claseFase("elegir")).toBe("aviso");
    expect(claseFase("ficha")).toBe("gris");
  });

  it("pasos: los anteriores hechos, el actual en marcha", () => {
    expect(pasosCarrusel({ ...BASE, fase: "ficha" }).map((p) => p.estado)).toEqual(["va", "pendiente", "pendiente", "pendiente", "pendiente"]);
    expect(pasosCarrusel({ ...BASE, fase: "generando" }).map((p) => p.estado)).toEqual(["hecho", "va", "pendiente", "pendiente", "pendiente"]);
    expect(pasosCarrusel({ ...BASE, fase: "revision" }).map((p) => p.estado)).toEqual(["hecho", "hecho", "va", "pendiente", "pendiente"]);
    expect(pasosCarrusel({ ...BASE, fase: "revision", descripcion: "Hola" }).map((p) => p.estado)).toEqual(["hecho", "hecho", "hecho", "hecho", "va"]);
    expect(pasosCarrusel({ ...BASE, fase: "cerrado", descripcion: "Hola" }).map((p) => p.estado)).toEqual(["hecho", "hecho", "hecho", "hecho", "hecho"]);
    for (const p of pasosCarrusel(BASE)) expect(TEXTOS.en[p.clave]).toBeTruthy();
  });

  it("acciones según la fase", () => {
    expect(accionesFase({ ...BASE, fase: "ficha" })).toMatchObject({ editar: true, generar: true, corregir: false, elegir: false, cerrar: false, zip: false, publicar: false });
    expect(accionesFase({ ...BASE, fase: "generando" })).toMatchObject({ editar: false, generar: false, corregir: false, descripcion: false });
    const imgs = [{ n: 1, url: "/a", version: 1 }];
    expect(accionesFase({ ...BASE, fase: "revision", imagenes: imgs })).toMatchObject({ editar: true, generar: true, corregir: true, descripcion: true, cerrar: true, zip: false });
    expect(accionesFase({ ...BASE, fase: "revision", imagenes: [] })).toMatchObject({ cerrar: false, corregir: false });
    expect(accionesFase({ ...BASE, fase: "elegir" })).toMatchObject({ elegir: true, generar: false, cerrar: false });
    expect(accionesFase({ ...BASE, fase: "cerrado", imagenes: imgs })).toMatchObject({ editar: false, generar: false, corregir: false, cerrar: false, zip: true, publicar: true, descripcion: true });
    expect(accionesFase({ ...BASE, fase: "fallido" })).toMatchObject({ editar: true, generar: true });
  });

  it("rehacer la ficha: solo de Instagram con el original bajado y sin ficha (o fallido); sin ficha no se ofrece generar", () => {
    const orig = [{ n: 1, url: "/o/1" }];
    const sinFicha = { ...BASE, origen: "instagram" as const, originales: orig, ficha: { cabecera: {}, slides: [] }, slides: 0 };
    expect(accionesFase({ ...sinFicha, fase: "fallido" })).toMatchObject({ rehacerFicha: true, generar: false });
    expect(accionesFase({ ...sinFicha, fase: "ficha" })).toMatchObject({ rehacerFicha: true, generar: false });
    expect(accionesFase({ ...BASE, origen: "instagram", originales: orig, fase: "fallido" })).toMatchObject({ rehacerFicha: true, generar: true });
    expect(accionesFase({ ...BASE, origen: "instagram", originales: orig, fase: "revision" })).toMatchObject({ rehacerFicha: false });
    expect(accionesFase({ ...BASE, fase: "fallido" })).toMatchObject({ rehacerFicha: false });
    expect(accionesFase({ ...sinFicha, originales: [], fase: "fallido" })).toMatchObject({ rehacerFicha: false });
  });

  it("con un trabajo vivo no se ofrece nada que lance otro", () => {
    const vivo = { ...BASE, fase: "revision" as const, imagenes: [{ n: 1, url: "/a", version: 1 }], trabajo: { id: "t1", estado: "en_curso" as const, paso: null, error: null } };
    expect(trabajoVivo(vivo)).toBe(true);
    expect(accionesFase(vivo)).toMatchObject({ editar: false, generar: false, corregir: false, descripcion: false, cerrar: false });
    expect(trabajoVivo({ ...vivo, trabajo: { ...vivo.trabajo, estado: "hecho" } })).toBe(false);
    expect(trabajoVivo(BASE)).toBe(false);
  });
});

describe("ficha por casillas", () => {
  it("cabecera: cta y fondo siempre, luego las demás; las internas del kit no se enseñan", () => {
    expect(camposCabecera({ carrusel: "c_x", slides: "3", viral: "ninguno", bandera: "no", cta: "GUÍA" })).toEqual(["cta", "fondo", "bandera"]);
    expect(camposCabecera({})).toEqual(["cta", "fondo"]);
  });

  it("slide: las casillas conocidas en su orden y luego las que traiga de más", () => {
    expect(camposSlide({ raro: "x", titular: "y" })).toEqual([...CASILLAS_SLIDE.map((c) => c.k), "raro"]);
    for (const c of CASILLAS_SLIDE) {
      expect(TEXTOS.es[c.etiqueta], c.k).toBeTruthy();
      expect(TEXTOS.en[c.etiqueta], c.k).toBeTruthy();
    }
  });

  it("casillasVisibles: las cuatro principales siempre y las demás si tienen algo; el resto, en «Más casillas»", () => {
    expect(casillasVisibles({ titular: "a", manos: "saluda", raro: "" })).toEqual({
      principales: ["titular", "azul", "debajo", "personaje", "manos"],
      mas: ["arriba", "cta_grande", "idea", "texto_escena", "expresion", "texto", "raro"],
    });
  });

  it("cambiar no muta la ficha de partida", () => {
    const f = BASE.ficha;
    const g = cambiarCabecera(f, "cta", "LISTA");
    expect(g.cabecera.cta).toBe("LISTA");
    expect(f.cabecera.cta).toBe("GUÍA");
    const h = cambiarSlide(f, 1, "debajo", "abajo");
    expect(h.slides[1]).toEqual({ titular: "Dos", raro: "x", debajo: "abajo" });
    expect(f.slides[1]).toEqual({ titular: "Dos", raro: "x" });
  });

  it("añadir y quitar slides lleva la cuenta de la cabecera (si la tiene)", () => {
    const mas = anadirSlide(BASE.ficha);
    expect(mas.slides).toHaveLength(3);
    expect(mas.cabecera.slides).toBe("3");
    const menos = quitarSlide(mas, 0);
    expect(menos.slides.map((s) => s.titular)).toEqual(["Dos", ""]);
    expect(menos.cabecera.slides).toBe("2");
    expect(anadirSlide({ cabecera: {}, slides: [] }).cabecera).toEqual({});
    // Nunca se queda sin slides.
    expect(quitarSlide({ cabecera: {}, slides: [{ titular: "a" }] }, 0).slides).toHaveLength(1);
  });
});

describe("elegir las imágenes buenas en orden", () => {
  it("pulsar añade al final hasta el máximo; pulsar una elegida la quita", () => {
    expect(alternarEleccion([], 4, 2)).toEqual([4]);
    expect(alternarEleccion([4], 1, 2)).toEqual([4, 1]);
    expect(alternarEleccion([4, 1], 2, 2)).toEqual([4, 1]);
    expect(alternarEleccion([4, 1], 4, 2)).toEqual([1]);
  });
});

describe("imágenes", () => {
  it("la versión va en la URL para que el navegador no enseñe la vieja", () => {
    expect(urlConVersion("/api/carruseles/1/slides/2", 3)).toBe("/api/carruseles/1/slides/2?v=3");
    expect(urlConVersion("/api/x?a=1", 2)).toBe("/api/x?a=1&v=2");
  });
  it("miniatura: el slide 1, si no el primer original, si no nada", () => {
    expect(miniatura(BASE)).toBeNull();
    expect(miniatura({ ...BASE, originales: [{ n: 1, url: "/o/1" }] })).toBe("/o/1");
    expect(miniatura({ ...BASE, originales: [{ n: 1, url: "/o/1" }], imagenes: [{ n: 2, url: "/s/2", version: 1 }, { n: 1, url: "/s/1", version: 4 }] })).toBe("/s/1?v=4");
  });
});

describe("gasto de la vista previa", () => {
  it("solo las líneas con algo, con su número", () => {
    expect(lineasGasto({ creditos_scrapecreators: 1, imagenes_codex: 0, llamadas_claude: 1 })).toEqual([
      { clave: "car.gasto.scrapecreators", n: 1 },
      { clave: "car.gasto.claude", n: 1 },
    ]);
    expect(lineasGasto({ creditos_scrapecreators: 0, imagenes_codex: 5, llamadas_claude: 0, cupo: { gastadas_24h: 10, tope: 60 } })).toEqual([
      { clave: "car.gasto.codex", n: 5 },
      { clave: "car.gasto.cupo", n: 10, tope: 60, quedan: 50 },
    ]);
    expect(lineasGasto({ creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 0 })).toEqual([]);
  });
});

describe("errores en el idioma de la interfaz", () => {
  it("los códigos del carrusel tienen su texto en los dos idiomas", () => {
    for (const c of ["codex_limite", "codex_sin_imagenes", "codex_sin_cupo", "marca_incompleta", "no_es_carrusel", "codex_ocupado", "orden_dudoso", "claude_sin_sesion", "ficha_con_fallos", "fallo_carrusel", "carrusel_ocupado", "carrusel_cerrado", "no_cerrado", "guion_sin_slides", "limite_fotos", "sin_confirmacion"]) {
      expect(mensajeErrorCarrusel({ codigo: c, mensaje: "servidor" }, "es"), c).not.toBe("servidor");
      expect(mensajeErrorCarrusel({ codigo: c, mensaje: "servidor" }, "en"), c).not.toBe(mensajeErrorCarrusel({ codigo: c, mensaje: "servidor" }, "es"));
    }
  });
  it("errorDeFin saca el error del resultado de un trabajo fallido (objeto o texto con código aparte)", () => {
    expect(errorDeFin({ error: { codigo: "codex_limite", mensaje: "límite" } })).toEqual({ codigo: "codex_limite", mensaje: "límite" });
    expect(errorDeFin({ error: "No es un carrusel", codigo: "no_es_carrusel" })).toEqual({ codigo: "no_es_carrusel", mensaje: "No es un carrusel" });
    expect(errorDeFin({ ok: true })).toBeNull();
    expect(errorDeFin(null)).toBeNull();
  });
  it("un código desconocido deja el mensaje del servidor (o su mensaje_en en inglés); sin red, el aviso de la app", () => {
    expect(mensajeErrorCarrusel({ codigo: "otro", mensaje: "Algo" }, "es")).toBe("Algo");
    expect(mensajeErrorCarrusel({ codigo: "otro", mensaje: "Algo", mensaje_en: "Something" }, "en")).toBe("Something");
    expect(mensajeErrorCarrusel({ codigo: "error_red", mensaje: "" }, "en")).toBe(traducir("en", "app.error_red"));
    expect(mensajeErrorCarrusel(null, "es")).toBe(traducir("es", "trabajo.fallido"));
  });
});

describe("lo que falta del kit de marca", () => {
  it("nombres normales, no códigos; los desconocidos tal cual", () => {
    expect(textoFalta(["handle", "angulo", "ropa", "fotos", "estilos", "otra"], "es")).toBe("tu @ de Instagram, el ángulo, la ropa, una foto del personaje, una referencia de estilo, otra");
    expect(textoFalta(["foto", "azul"], "en")).toBe("a photo of the character, the brand colour");
  });
});

describe("kit de marca del carrusel", () => {
  it("handle con @ delante, sin espacios, letras, números, punto o guion bajo", () => {
    expect(handleValido("@maria.ia")).toBe(true);
    expect(handleValido(" @maria_ia ")).toBe(true);
    expect(handleValido("maria")).toBe(false);
    expect(handleValido("@mar ia")).toBe(false);
    expect(handleValido("@")).toBe(false);
  });
  it("cuerpo del PUT: solo lo que cambió, recortado; el color en mayúsculas", () => {
    const antes = { handle: "@a", azul: "#112233", angulo: "IA", ropa: "negra", tope_imagenes_dia: 60, fotos: [], estilos: [] };
    expect(cuerpoMarca(antes, { ...antes, handle: " @b ", tope_imagenes_dia: 40 })).toEqual({ handle: "@b", tope_imagenes_dia: 40 });
    expect(cuerpoMarca(antes, antes)).toEqual({});
    expect(cuerpoMarca(antes, { ...antes, azul: "#aabbcc" })).toEqual({ azul: "#AABBCC" });
    expect(cuerpoMarca(antes, { ...antes, azul: "#112233" })).toEqual({});
  });
  it("¿se puede subir otra?: 2 fotos y 3 referencias como mucho; 15 MB por archivo", () => {
    expect(caben("foto", 1)).toBe(true);
    expect(caben("foto", 2)).toBe(false);
    expect(caben("estilo", 2)).toBe(true);
    expect(caben("estilo", 3)).toBe(false);
    expect(MAX_BYTES_FOTO).toBe(15 * 1024 * 1024);
  });
});

describe("etiquetas de la cabecera de la ficha (recorrido en el navegador, 14-dic)", () => {
  it("bandera y cifras_confirmadas salen con nombre legible, no con su clave", () => {
    expect(etiquetaCasilla("cifras_confirmadas", "es")).toBe("Cifras que das por buenas");
    expect(etiquetaCasilla("bandera", "es")).toBe("Bandera (sí/no)");
    expect(etiquetaCasilla("cifras_confirmadas", "en")).toBe("Figures you vouch for");
  });
});
