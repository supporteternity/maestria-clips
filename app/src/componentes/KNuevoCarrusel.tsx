"use client";
// «Nuevo carrusel» (C5; maqueta-v2 V.carruseles): dos pestañas. «Copiar de Instagram»: enlace → vista previa del gasto
// (1 crédito de ScrapeCreators + Claude) → confirmar → 202 { trabajo_id, carrusel_id } y se abre su detalle, que sigue el
// trabajo. «Mi guion»: título + guion en bloques «SLIDE n» → 201 { carrusel } y se abre su detalle (no gasta). B3: con
// «Con mi plantilla (gratis)» el motor monta además los slides en local, sin Codex.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FilePlus2, Link2, PenLine, Search } from "lucide-react";
import type { CarruselPublico } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import { bloquesGuion, MAX_LAMINAS, mensajeErrorCarrusel, pareceCarruselInstagram } from "@/lib/carruseles-ui";
import { CajaGasto, useDosPasos } from "./KConfirmarGasto";
import { useIdioma } from "./Idioma";

type Modo = "instagram" | "guion";
type Imagenes = "codex" | "plantilla";

export const ANCLA_NUEVO_CARRUSEL = "car-nuevo";

export const rutaCarrusel = (id: string) => `/carruseles/${encodeURIComponent(id)}`;

/** B3: cómo salen las imágenes de un carrusel desde un guion. */
export function ElegirImagenes({ valor, alCambiar }: { valor: Imagenes; alCambiar: (v: Imagenes) => void }) {
  const { t } = useIdioma();
  return (
    <fieldset className="mt-3 flex flex-wrap gap-2" aria-describedby="car-imagenes-ayuda">
      <legend className="et mb-1.5">{t("v2.b3.imagenes")}</legend>
      {(["plantilla", "codex"] as const).map((v) => (
        <label key={v} className={`chip min-h-9 cursor-pointer gap-2 ${valor === v ? "" : "gris"}`}>
          <input type="radio" name="car-imagenes" value={v} checked={valor === v} onChange={() => alCambiar(v)} className="!w-auto" />
          {t(v === "plantilla" ? "v2.b3.plantilla" : "v2.b3.codex")}
        </label>
      ))}
      <p id="car-imagenes-ayuda" className="sub mt-1 w-full">{valor === "plantilla" ? t("v2.b3.plantilla_ayuda") : t("v2.b3.codex_ayuda")}</p>
    </fieldset>
  );
}

export function KNuevoCarrusel() {
  const { t, idioma } = useIdioma();
  const router = useRouter();
  const [modo, setModo] = useState<Modo>("instagram");
  const [enlace, setEnlace] = useState("");
  const [titulo, setTitulo] = useState("");
  const [guion, setGuion] = useState("");
  const [imagenes, setImagenes] = useState<Imagenes>("codex");
  const [creando, setCreando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);

  // El paso con gasto va contra /api/carruseles: vista previa en /api/carruseles/vista-previa.
  const dos = useDosPasos<{ trabajo_id: string; carrusel_id: string }>(
    "/api/carruseles",
    (r) => router.push(rutaCarrusel(r.carrusel_id)),
    (_e, texto) => setFallo(texto),
  );

  const enlaceMal = enlace.trim() !== "" && !pareceCarruselInstagram(enlace);
  const bloques = bloquesGuion(guion);

  async function verCoste(ev: React.FormEvent) {
    ev.preventDefault();
    setFallo(null);
    if (!pareceCarruselInstagram(enlace)) return setFallo(t("car.enlace_mal"));
    // La vista previa recibe el enlace; la confirmación, el modo (la API guarda el enlace con el token).
    await dos.pedir({ enlace: enlace.trim() });
  }

  async function confirmarInstagram() {
    // Regla 56: la confirmación lleva solo el modo (el enlace va con el token de la vista previa).
    await dos.confirmar({ modo: "instagram" });
  }

  async function crearGuion(ev: React.FormEvent) {
    ev.preventDefault();
    setFallo(null);
    if (bloques === 0) return setFallo(t("car.err.guion_sin_slides"));
    if (bloques > MAX_LAMINAS) return setFallo(t("car.guion_demasiadas", { n: bloques }));
    setCreando(true);
    const r = await llamar<{ carrusel: CarruselPublico }>("/api/carruseles", { metodo: "POST", cuerpo: { modo: "guion", titulo: titulo.trim(), guion, imagenes } });
    setCreando(false);
    if (r.error) return setFallo(mensajeErrorCarrusel(r.error, idioma));
    router.push(rutaCarrusel(r.datos.carrusel.id));
  }

  const pestana = (m: Modo, Icono: typeof Link2, clave: "car.nuevo_instagram" | "car.nuevo_guion") => (
    <button
      type="button"
      role="tab"
      id={`car-pestana-${m}`}
      aria-selected={modo === m}
      aria-controls={`car-panel-${m}`}
      onClick={() => {
        setModo(m);
        setFallo(null);
        dos.cancelar();
      }}
    >
      <Icono className="i14" aria-hidden="true" />
      {t(clave)}
    </button>
  );

  return (
    <div id={ANCLA_NUEVO_CARRUSEL} className="vidrio tarjeta scroll-mt-24" data-car-nuevo>
      <h2 className="titulo-seccion flex items-center gap-2"><FilePlus2 aria-hidden="true" />{t("car.nuevo")}</h2>
      <div className="pestanas my-3 flex-wrap" role="tablist" aria-label={t("car.nuevo")}>
        {pestana("instagram", Link2, "car.nuevo_instagram")}
        {pestana("guion", PenLine, "car.nuevo_guion")}
      </div>
      <p className="sub mb-1">{t("car.reglas_laminas")}</p>

      {modo === "instagram" ? (
        <form id="car-panel-instagram" role="tabpanel" aria-labelledby="car-pestana-instagram" onSubmit={verCoste} className="flex flex-col" noValidate>
          <label className="et" htmlFor="car-enlace">{t("car.enlace")}</label>
          <input
            id="car-enlace"
            type="url"
            inputMode="url"
            value={enlace}
            onChange={(e) => setEnlace(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            placeholder="https://www.instagram.com/p/…"
            aria-describedby="car-enlace-ayuda"
            aria-invalid={enlaceMal || undefined}
            disabled={!!dos.previa}
          />
          <p id="car-enlace-ayuda" className="sub mt-1">{enlaceMal ? t("car.enlace_mal") : t("car.enlace_ayuda")}</p>
          {!dos.previa && (
            <button className="btn btn-primario mt-4 w-full" data-car-ver-coste disabled={dos.preparando || !enlace.trim() || enlaceMal}>
              <Search aria-hidden="true" />
              {dos.preparando ? t("car.preparando") : t("car.ver_coste")}
            </button>
          )}
        </form>
      ) : (
        <form id="car-panel-guion" role="tabpanel" aria-labelledby="car-pestana-guion" onSubmit={crearGuion} className="flex flex-col" noValidate>
          <label className="et" htmlFor="car-titulo">{t("car.guion_titulo")}</label>
          <input id="car-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} autoComplete="off" />
          <label className="et" htmlFor="car-guion">{t("car.guion")}</label>
          <textarea
            id="car-guion"
            value={guion}
            onChange={(e) => setGuion(e.target.value)}
            rows={9}
            className="font-mono text-[13px]"
            placeholder={"SLIDE 1\n…\n\nSLIDE 2\n…"}
            aria-describedby="car-guion-ayuda car-guion-cuenta"
          />
          <p id="car-guion-ayuda" className="sub mt-1">{t("car.guion_ayuda")}</p>
          <p id="car-guion-cuenta" className={`mt-1 tabular-nums ${bloques > MAX_LAMINAS ? "aviso-caja" : "sub"}`} aria-live="polite">
            {bloques > MAX_LAMINAS ? t("car.guion_demasiadas", { n: bloques }) : bloques > 0 ? t("car.guion_bloques", { n: bloques }) : guion.trim() ? t("car.guion_sin_bloques") : ""}
          </p>
          <ElegirImagenes valor={imagenes} alCambiar={setImagenes} />
          <button className="btn btn-primario mt-4 w-full" data-car-crear disabled={creando || !titulo.trim() || bloques === 0 || bloques > MAX_LAMINAS}>
            <PenLine aria-hidden="true" />
            {creando ? t("car.creando") : t("car.crear")}
          </button>
        </form>
      )}

      {dos.previa && modo === "instagram" && (
        <div className="mt-3">
          <CajaGasto previa={dos.previa} enviando={dos.enviando} alConfirmar={() => void confirmarInstagram()} alCancelar={dos.cancelar} />
        </div>
      )}
      {fallo && <p role="alert" className="aviso-caja mt-3 [overflow-wrap:anywhere]">{fallo}</p>}
    </div>
  );
}
