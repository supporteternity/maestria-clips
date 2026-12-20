"use client";
// Kit de marca del carrusel (C5; regla 56): handle, color, ángulo, ropa y tope de imágenes al día con GET/PUT
// /api/carruseles/marca; fotos del personaje (máx. 2) y referencias de estilo (máx. 3) con POST/DELETE
// /api/carruseles/marca/fotos. Con `completa: false` dice qué falta: sin eso Codex no puede generar.
import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, ImagePlus, Save, Trash2 } from "lucide-react";
import type { MarcaCarrusel } from "@/contratos/tipos";
import { llamar } from "@/lib/llamar";
import { colorValido } from "@/lib/estilo-enlace-ui";
import { caben, cuerpoMarca, handleValido, mensajeErrorCarrusel, MAX_BYTES_FOTO, textoFalta } from "@/lib/carruseles-ui";
import type { ErrorApi } from "@/lib/errores-ui";
import { AvisoFallo, type Fallo } from "./Estados";
import { Esqueleto } from "./Logs";
import { useIdioma } from "./Idioma";

export interface EstadoMarcaCarrusel {
  marca: MarcaCarrusel;
  completa: boolean;
  falta: string[];
}

export const ANCLA_MARCA_CARRUSEL = "marca-carrusel";

type Campos = Pick<MarcaCarrusel, "handle" | "azul" | "angulo" | "ropa" | "tope_imagenes_dia">;
const campos = (m: MarcaCarrusel): Campos => ({ handle: m.handle, azul: m.azul, angulo: m.angulo, ropa: m.ropa, tope_imagenes_dia: m.tope_imagenes_dia });

/** Lee el kit (lo usan esta tarjeta y el detalle, para avisar antes de generar). */
export function useMarcaCarrusel() {
  const [estado, setEstado] = useState<EstadoMarcaCarrusel | null>(null);
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const cargar = useCallback(async () => {
    const r = await llamar<EstadoMarcaCarrusel>("/api/carruseles/marca");
    if (r.error) return setFallo(r.estado === 401 ? "sin_sesion" : "red");
    setFallo(null);
    setEstado(r.datos);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);
  return { estado, fallo, cargar };
}

export function KMarcaCarrusel() {
  const { t } = useIdioma();
  const { estado, fallo, cargar } = useMarcaCarrusel();
  return (
    <section id={ANCLA_MARCA_CARRUSEL} className="vidrio tarjeta scroll-mt-24" aria-labelledby="car-marca-titulo" data-car-marca>
      <h2 id="car-marca-titulo" className="titulo-seccion flex items-center gap-2"><BadgeCheck aria-hidden="true" />{t("car.marca.titulo")}</h2>
      <p className="sub mt-2">{t("car.marca.sub")}</p>
      {fallo ? (
        <div className="mt-3"><AvisoFallo tipo={fallo} reintentar={() => void cargar()} /></div>
      ) : !estado ? (
        <div className="mt-3"><Esqueleto filas={3} alto="h-12" /></div>
      ) : (
        <FormularioMarca estado={estado} alCambiar={cargar} />
      )}
    </section>
  );
}

export function FormularioMarca({ estado, alCambiar }: { estado: EstadoMarcaCarrusel; alCambiar: () => Promise<void> | void }) {
  const { t, idioma } = useIdioma();
  const [f, setF] = useState<Campos>(campos(estado.marca));
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  // Al volver a leer el kit (tras guardar o subir), el formulario se pone al día.
  useEffect(() => {
    setF(campos(estado.marca));
  }, [estado.marca]);

  const cuerpo = cuerpoMarca(campos(estado.marca), f);
  const cambios = Object.keys(cuerpo).length > 0;
  const handleMal = f.handle.trim() !== "" && !handleValido(f.handle);
  const azulMal = !colorValido(f.azul);
  const topeMal = !Number.isInteger(f.tope_imagenes_dia) || f.tope_imagenes_dia < 1;

  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    setAviso(null);
    setGuardando(true);
    const r = await llamar<unknown>("/api/carruseles/marca", { metodo: "PUT", cuerpo });
    setGuardando(false);
    if (r.error) return setAviso({ ok: false, texto: mensajeErrorCarrusel(r.error, idioma) });
    setAviso({ ok: true, texto: t("car.marca.guardado") });
    await alCambiar();
  }

  const ayuda = (id: string, clave: Parameters<typeof t>[0], mal?: Parameters<typeof t>[0] | false) => (
    <p id={id} className="sub mt-1">{mal ? t(mal) : t(clave)}</p>
  );

  return (
    <div className="mt-3 flex flex-col gap-4">
      {estado.completa ? (
        <p role="status" className="aviso-ro"><BadgeCheck className="i14" aria-hidden="true" />{t("car.marca.completa")}</p>
      ) : (
        <p role="status" className="aviso-caja [overflow-wrap:anywhere]" data-car-marca-falta>{t("car.marca.falta", { falta: textoFalta(estado.falta, idioma) })}</p>
      )}

      {/* Tres tarjetas: Identidad (@, color, tope), Personaje (fotos, ángulo, ropa) y Referencias de estilo. Un solo
          formulario guarda los campos de las dos primeras; las fotos se suben al momento. */}
      <form onSubmit={guardar} className="flex flex-col gap-4" noValidate>
        <fieldset className="rounded-[14px] border border-[var(--borde)] p-3" data-car-marca-tarjeta="identidad">
          <legend className="px-1 text-[14px] font-semibold">{t("car.marca.identidad")}</legend>
          <div className="grid gap-x-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="et" htmlFor="car-m-handle">{t("car.marca.handle")}</label>
              <input id="car-m-handle" value={f.handle} onChange={(e) => setF({ ...f, handle: e.target.value })} placeholder="@tucuenta" autoComplete="off" autoCapitalize="none" aria-describedby="car-m-handle-ayuda" aria-invalid={handleMal || undefined} />
              {ayuda("car-m-handle-ayuda", "car.marca.handle_ayuda", handleMal && "car.marca.handle_mal")}
            </div>
            <div className="min-w-0">
              <label className="et" htmlFor="car-m-azul">{t("car.marca.azul")}</label>
              <span className="flex items-center gap-2">
                <input type="color" value={colorValido(f.azul) ? f.azul : "#000000"} onChange={(e) => setF({ ...f, azul: e.target.value.toUpperCase() })} className="!h-10 !w-12 flex-none cursor-pointer !p-1" aria-label={t("car.marca.azul")} />
                <input id="car-m-azul" value={f.azul} onChange={(e) => setF({ ...f, azul: e.target.value.trim() })} className="!w-auto min-w-0 flex-1 font-mono" aria-invalid={azulMal || undefined} placeholder="#1F7AF5" />
              </span>
            </div>
          </div>
          <label className="et" htmlFor="car-m-tope">{t("car.marca.tope")}</label>
          <input id="car-m-tope" type="number" min={1} step={1} inputMode="numeric" value={Number.isFinite(f.tope_imagenes_dia) ? f.tope_imagenes_dia : ""} onChange={(e) => setF({ ...f, tope_imagenes_dia: e.target.value === "" ? NaN : Number(e.target.value) })} aria-describedby="car-m-tope-ayuda" aria-invalid={topeMal || undefined} className="tabular-nums sm:!w-40" />
          {ayuda("car-m-tope-ayuda", "car.marca.tope_ayuda")}
        </fieldset>

        <fieldset className="flex min-w-0 flex-col rounded-[14px] border border-[var(--borde)] p-3" data-car-marca-tarjeta="personaje">
          <legend className="px-1 text-[14px] font-semibold">{t("car.marca.personaje")}</legend>
          <Fotos tipo="foto" lista={estado.marca.fotos} alCambiar={alCambiar} />
          <label className="et" htmlFor="car-m-angulo">{t("car.marca.angulo")}</label>
          <input id="car-m-angulo" value={f.angulo} onChange={(e) => setF({ ...f, angulo: e.target.value })} maxLength={200} aria-describedby="car-m-angulo-ayuda" />
          {ayuda("car-m-angulo-ayuda", "car.marca.angulo_ayuda")}
          <label className="et" htmlFor="car-m-ropa">{t("car.marca.ropa")}</label>
          <input id="car-m-ropa" value={f.ropa} onChange={(e) => setF({ ...f, ropa: e.target.value })} maxLength={200} aria-describedby="car-m-ropa-ayuda" />
          {ayuda("car-m-ropa-ayuda", "car.marca.ropa_ayuda")}
        </fieldset>

        <div className="fila">
          <span className="sp" />
          <button className="btn btn-primario" data-car-marca-guardar disabled={guardando || !cambios || handleMal || azulMal || topeMal}>
            <Save aria-hidden="true" />
            {guardando ? t("car.guardando") : t("car.marca.guardar")}
          </button>
        </div>
        {aviso && <p role={aviso.ok ? "status" : "alert"} className={`aviso-caja [overflow-wrap:anywhere] ${aviso.ok ? "info" : ""}`}>{aviso.texto}</p>}
      </form>

      <div className="rounded-[14px] border border-[var(--borde)] p-3" data-car-marca-tarjeta="estilos">
        <Fotos tipo="estilo" lista={estado.marca.estilos} alCambiar={alCambiar} />
      </div>
    </div>
  );
}

function Fotos({ tipo, lista, alCambiar }: { tipo: "foto" | "estilo"; lista: { nombre: string; url: string }[]; alCambiar: () => Promise<void> | void }) {
  const { t, idioma } = useIdioma();
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const id = `car-m-${tipo}`;
  const titulo = t(tipo === "foto" ? "car.marca.fotos" : "car.marca.estilos");
  const hayHueco = caben(tipo, lista.length);

  async function subir(archivo: File) {
    setAviso(null);
    if (archivo.size > MAX_BYTES_FOTO) return setAviso({ ok: false, texto: t("car.marca.grande") });
    setOcupado("subir");
    const form = new FormData();
    form.set("tipo", tipo);
    form.set("archivo", archivo);
    let error: ErrorApi | null = null;
    try {
      const res = await fetch("/api/carruseles/marca/fotos", { method: "POST", body: form, credentials: "same-origin", cache: "no-store" });
      if (!res.ok) error = (await res.json().catch(() => null))?.error ?? { codigo: "error_red", mensaje: "" };
    } catch {
      error = { codigo: "error_red", mensaje: "" };
    }
    setOcupado(null);
    if (entrada.current) entrada.current.value = "";
    if (error) return setAviso({ ok: false, texto: mensajeErrorCarrusel(error, idioma) });
    setAviso({ ok: true, texto: t("car.marca.subida", { nombre: archivo.name }) });
    await alCambiar();
  }

  async function quitar(nombre: string) {
    setAviso(null);
    setOcupado(nombre);
    const r = await llamar<unknown>(`/api/carruseles/marca/fotos/${encodeURIComponent(nombre)}`, { metodo: "DELETE" });
    setOcupado(null);
    if (r.error && r.estado !== 404) return setAviso({ ok: false, texto: mensajeErrorCarrusel(r.error, idioma) });
    await alCambiar();
  }

  return (
    <div role="group" aria-labelledby={`${id}-titulo`} className="flex flex-col gap-2" data-car-fotos={tipo}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 id={`${id}-titulo`} className="text-[14px] font-semibold">{titulo}</h3>
        <span className="chip gris tabular-nums">{lista.length}/{tipo === "foto" ? 2 : 3}</span>
      </div>
      <p className="sub">{t(tipo === "foto" ? "car.marca.fotos_ayuda" : "car.marca.estilos_ayuda")}</p>
      <ul className="flex flex-wrap gap-2.5">
        {lista.map((f, i) => (
          <li key={f.nombre} className="relative">
            <img src={f.url} alt={t(tipo === "foto" ? "car.marca.foto_alt" : "car.marca.estilo_alt", { n: i + 1 })} className="h-[110px] w-[88px] rounded-[12px] border border-[var(--borde)] object-cover" />
            <button
              type="button"
              className="btn btn-borde btn-peq absolute bottom-1 right-1 !min-h-0 !px-1.5 !py-1"
              aria-label={t("car.marca.quitar", { nombre: f.nombre })}
              title={t("car.marca.quitar", { nombre: f.nombre })}
              disabled={!!ocupado}
              onClick={() => void quitar(f.nombre)}
            >
              <Trash2 className="i14" aria-hidden="true" />
            </button>
          </li>
        ))}
        {hayHueco && (
          <li>
            <label className={`flex h-[110px] w-[88px] cursor-pointer flex-col items-center justify-center gap-1 rounded-[12px] border border-dashed border-[var(--borde-fuerte)] text-center text-[12px] font-semibold text-[var(--texto-2)] ${ocupado ? "opacity-60" : ""}`}>
              <ImagePlus aria-hidden="true" />
              {ocupado === "subir" ? t("car.marca.subiendo") : t("car.marca.subir")}
              <input
                ref={entrada}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                aria-label={`${t("car.marca.subir")}: ${titulo}`}
                disabled={!!ocupado}
                onChange={(e) => {
                  const a = e.target.files?.[0];
                  if (a) void subir(a);
                }}
              />
            </label>
          </li>
        )}
      </ul>
      {!hayHueco && <p className="sub">{t("car.marca.lleno")}</p>}
      {aviso && <p role={aviso.ok ? "status" : "alert"} className={`aviso-caja [overflow-wrap:anywhere] ${aviso.ok ? "info" : ""}`}>{aviso.texto}</p>}
    </div>
  );
}
