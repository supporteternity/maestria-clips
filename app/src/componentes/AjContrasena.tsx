"use client";
// Tarjeta «Contraseña» de Ajustes (spec 2026-12-19-cambiar-contrasena-design): en modo central y para TODOS los roles (también
// el superadmin, que no ve «Mi perfil»). Cambia la contraseña con la actual y la nueva (PUT /api/central/perfil/contrasena)
// o, si no recuerda la actual, pide el email de restablecer (POST, el de E4).
import { useEffect, useState } from "react";
import { KeyRound, Mail } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { CampoContrasena } from "./CampoContrasena";
import { useIdioma } from "./Idioma";

/** Etiqueta de campo como `label.et` de la maqueta. */
const ET = "text-[12px] font-semibold text-[var(--texto-2)]";
const MIN = 8;
const MAX = 72;

type Campo = "actual" | "nueva" | "repetir";

export function AjContrasenaVista() {
  const { t } = useIdioma();
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetir, setRepetir] = useState("");
  const [cambiando, setCambiando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string; campo?: Campo } | null>(null);

  const textoError = (e: { codigo: string; mensaje: string }) => (e.codigo === "error_red" ? t("app.error_red") : e.mensaje);

  async function cambiar(e: React.FormEvent) {
    e.preventDefault();
    setAviso(null);
    if (!actual) return setAviso({ ok: false, texto: t("v2.e4.cc_falta_actual"), campo: "actual" });
    if (nueva.length < MIN || nueva.length > MAX) return setAviso({ ok: false, texto: t("v2.e4.cn_corta"), campo: "nueva" });
    if (nueva !== repetir) return setAviso({ ok: false, texto: t("v2.e4.cn_distintas"), campo: "repetir" });
    setCambiando(true);
    const r = await llamar<{ cambiada: boolean }>("/api/central/perfil/contrasena", { metodo: "PUT", cuerpo: { actual, nueva } });
    setCambiando(false);
    if (r.error) {
      const campo = r.error.campo === "actual" || r.error.campo === "nueva" ? r.error.campo : undefined;
      return setAviso({ ok: false, texto: textoError(r.error), campo });
    }
    setActual("");
    setNueva("");
    setRepetir("");
    setAviso({ ok: true, texto: t("v2.e4.cc_hecho") });
  }

  async function pedirEmail() {
    setAviso(null);
    setEnviando(true);
    const r = await llamar<{ enviado: boolean }>("/api/central/perfil/contrasena", { metodo: "POST" });
    setEnviando(false);
    setAviso(r.error ? { ok: false, texto: textoError(r.error) } : { ok: true, texto: t("v2.e4.contrasena_enviada") });
  }

  const mal = (c: Campo) => (aviso && !aviso.ok && aviso.campo === c ? true : undefined);
  const ayuda = (c: Campo, extra?: string) => [mal(c) ? "contrasena-aviso" : null, extra].filter(Boolean).join(" ") || undefined;

  return (
    <div id="contrasena" className="vidrio tarjeta" data-contrasena>
      <h2 className="mb-3 flex items-center gap-2 text-base font-bold"><KeyRound />{t("v2.e4.cc_titulo")}</h2>
      <form className="flex flex-col gap-3" onSubmit={(e) => void cambiar(e)} noValidate>
        <label className="flex flex-col gap-1.5">
          <span className={ET}>{t("v2.e4.cc_actual")}</span>
          <CampoContrasena name="actual" value={actual} onChange={(e) => setActual(e.target.value)} maxLength={MAX} autoComplete="current-password" aria-invalid={mal("actual")} aria-describedby={ayuda("actual")} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={ET}>{t("v2.e4.cn_contrasena")}</span>
          <CampoContrasena name="nueva" value={nueva} onChange={(e) => setNueva(e.target.value)} maxLength={MAX} autoComplete="new-password" aria-invalid={mal("nueva")} aria-describedby={ayuda("nueva", "contrasena-ayuda")} />
          <span id="contrasena-ayuda" className="sub">{t("v2.e4.cn_ayuda")}</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={ET}>{t("v2.e4.cn_repetir")}</span>
          <CampoContrasena name="repetir" value={repetir} onChange={(e) => setRepetir(e.target.value)} maxLength={MAX} autoComplete="new-password" aria-invalid={mal("repetir")} aria-describedby={ayuda("repetir")} />
        </label>
        <div className="fila mt-1 flex-wrap gap-2">
          <button type="button" className="btn btn-borde whitespace-normal text-left" onClick={() => void pedirEmail()} disabled={enviando}>
            <Mail />{enviando ? t("v2.e4.contrasena_enviando") : t("v2.e4.cc_olvido")}
          </button>
          <span className="sp" />
          <button type="submit" className="btn btn-primario" disabled={cambiando}><KeyRound />{cambiando ? t("v2.e4.cc_cambiando") : t("v2.e4.contrasena")}</button>
        </div>
        {aviso && (
          <p id="contrasena-aviso" role={aviso.ok ? "status" : "alert"} className={`aviso-caja ${aviso.ok ? "info" : ""} [overflow-wrap:anywhere]`}>
            {aviso.texto}
          </p>
        )}
      </form>
    </div>
  );
}

/** Sección de GAjustes: solo en modo central (en local no hay contraseña del central que cambiar). */
export function AjContrasena() {
  const [central, setCentral] = useState(false);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const s = await llamar<{ modo?: string }>("/api/sesion");
      if (vivo && !s.error && s.datos.modo === "central") setCentral(true);
    })();
    return () => {
      vivo = false;
    };
  }, []);
  return central ? <AjContrasenaVista /> : null;
}
