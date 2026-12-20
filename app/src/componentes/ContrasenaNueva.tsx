"use client";
// E4 · página /contrasena-nueva. El enlace del email de Supabase Auth (flujo implícito de supabase-js, el que usa la app)
// vuelve con #access_token=…&refresh_token=…&type=recovery, o con #error=…&error_code=otp_expired si caducó o ya se usó.
// Los tokens se quitan enseguida de la barra de direcciones (y del historial) y solo viajan a POST /api/central/contrasena-nueva.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, KeyRound, RotateCcw } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { CampoContrasena } from "./CampoContrasena";
import { useIdioma } from "./Idioma";

const ET = "text-[12px] font-semibold text-[var(--texto-2)]";
const MIN = 8;
const MAX = 72;

type Estado = { fase: "leyendo" } | { fase: "caducado" } | { fase: "formulario"; access_token: string; refresh_token: string } | { fase: "hecho" };

/** Lee los tokens de recuperación del hash; null si no vienen, si es otro tipo de enlace o si Supabase devolvió un error. */
export function tokensDelHash(hash: string): { access_token: string; refresh_token: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const access_token = p.get("access_token");
  const refresh_token = p.get("refresh_token");
  if (p.get("error") || p.get("type") !== "recovery" || !access_token || !refresh_token) return null;
  return { access_token, refresh_token };
}

export function ContrasenaNueva() {
  const { t } = useIdioma();
  const [estado, setEstado] = useState<Estado>({ fase: "leyendo" });
  const [contrasena, setContrasena] = useState("");
  const [repetir, setRepetir] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; campo: "contrasena" | "repetir" } | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);

  // El hash se lee UNA vez: en StrictMode (next dev) el efecto corre dos veces y la segunda ya no lo encontraría.
  const leido = useRef<Estado | null>(null);
  useEffect(() => {
    if (!leido.current) {
      const tokens = tokensDelHash(window.location.hash);
      leido.current = tokens ? { fase: "formulario", ...tokens } : { fase: "caducado" };
      // Fuera de la URL: que no queden en el historial ni se copien al compartir la pantalla.
      if (window.location.hash) history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    const siguiente = leido.current;
    void Promise.resolve().then(() => setEstado(siguiente));
  }, []);

  useEffect(() => {
    if (estado.fase !== "leyendo") titulo.current?.focus();
  }, [estado.fase]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (estado.fase !== "formulario") return;
    setAviso(null);
    if (contrasena.length < MIN || contrasena.length > MAX) return setAviso({ texto: t("v2.e4.cn_corta"), campo: "contrasena" });
    if (contrasena !== repetir) return setAviso({ texto: t("v2.e4.cn_distintas"), campo: "repetir" });
    setGuardando(true);
    const r = await llamar<{ cambiada: boolean }>("/api/central/contrasena-nueva", {
      metodo: "POST",
      cuerpo: { access_token: estado.access_token, refresh_token: estado.refresh_token, contrasena },
    });
    setGuardando(false);
    if (!r.error) return setEstado({ fase: "hecho" });
    if (r.error.codigo === "enlace_caducado") return setEstado({ fase: "caducado" });
    setAviso({ texto: r.error.codigo === "error_red" ? t("app.error_red") : r.error.mensaje, campo: "contrasena" });
  }

  const mal = (c: "contrasena" | "repetir") => (aviso?.campo === c ? true : undefined);

  return (
    <main className="entra mx-auto flex w-full max-w-md flex-col gap-4 py-6" data-contrasena-nueva>
      <div className="vidrio tarjeta">
        {estado.fase === "leyendo" ? (
          <p className="sub" role="status">{t("v2.e4.cn_leyendo")}</p>
        ) : estado.fase === "caducado" ? (
          <div className="flex flex-col gap-3">
            <h1 ref={titulo} tabIndex={-1} className="flex items-center gap-2 text-lg font-bold outline-none"><KeyRound />{t("v2.e4.cn_titulo")}</h1>
            <p role="alert" className="aviso-caja [overflow-wrap:anywhere]">{t("v2.e4.cn_caducado")}</p>
            <p className="sub">{t("v2.e4.cn_caducado_sub")}</p>
            <div className="fila"><span className="sp" /><Link href="/ajustes#contrasena" className="btn btn-borde"><RotateCcw />{t("v2.e4.cn_ir_ajustes")}</Link></div>
          </div>
        ) : estado.fase === "hecho" ? (
          <div className="flex flex-col gap-3">
            <h1 ref={titulo} tabIndex={-1} className="flex items-center gap-2 text-lg font-bold outline-none"><KeyRound />{t("v2.e4.cn_titulo")}</h1>
            <p role="status" className="aviso-caja info">{t("v2.e4.cn_hecho")}</p>
            <div className="fila"><span className="sp" /><Link href="/bienvenida" className="btn btn-primario">{t("v2.e4.cn_ir_entrar")}<ArrowRight /></Link></div>
          </div>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(e) => void guardar(e)} noValidate>
            <h1 ref={titulo} tabIndex={-1} className="flex items-center gap-2 text-lg font-bold outline-none"><KeyRound />{t("v2.e4.cn_titulo")}</h1>
            <p className="sub">{t("v2.e4.cn_sub")}</p>
            <label className="flex flex-col gap-1.5">
              <span className={ET}>{t("v2.e4.cn_contrasena")}</span>
              <CampoContrasena name="contrasena" autoComplete="new-password" value={contrasena} onChange={(e) => setContrasena(e.target.value)} maxLength={MAX} aria-invalid={mal("contrasena")} aria-describedby={mal("contrasena") ? "cn-aviso cn-ayuda" : "cn-ayuda"} />
              <span id="cn-ayuda" className="sub">{t("v2.e4.cn_ayuda")}</span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={ET}>{t("v2.e4.cn_repetir")}</span>
              <CampoContrasena name="repetir" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} maxLength={MAX} aria-invalid={mal("repetir")} aria-describedby={mal("repetir") ? "cn-aviso" : undefined} />
            </label>
            <div className="fila"><span className="sp" /><button type="submit" className="btn btn-primario" disabled={guardando}><KeyRound />{guardando ? t("v2.e4.cn_guardando") : t("v2.e4.cn_guardar")}</button></div>
            {aviso && <p id="cn-aviso" role="alert" className="aviso-caja [overflow-wrap:anywhere]">{aviso.texto}</p>}
          </form>
        )}
      </div>
    </main>
  );
}
