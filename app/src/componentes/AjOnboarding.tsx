"use client";
// Ajustes → «Repetir onboarding» (V.ajustes de docs/maqueta-v2.html). Solo en modo central: al pulsar, monta el
// onboarding de la v2 (OnboardingV2), que lee y guarda el progreso en el central. En modo local no pinta nada.
// E3: con `enLinea`, solo el botón, al pie de la tarjeta «Conexiones de tu equipo» (como la maqueta).
import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { llamar } from "@/lib/llamar";
import { useIdioma } from "./Idioma";
import { OnboardingV2 } from "./OnboardingV2";

export function AjOnboarding({ enLinea = false }: { enLinea?: boolean } = {}) {
  const { t } = useIdioma();
  const [central, setCentral] = useState(false);
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    let vivo = true;
    void llamar<{ modo?: unknown; sesion_abierta?: unknown }>("/api/sesion").then((s) => {
      if (vivo && !s.error && s.datos.modo === "central" && s.datos.sesion_abierta === true) setCentral(true);
    });
    return () => {
      vivo = false;
    };
  }, []);
  if (!central) return null;
  if (enLinea) {
    return (
      <>
        <button type="button" className="btn btn-borde mt-3.5" onClick={() => setAbierto(true)}>
          <RotateCcw aria-hidden="true" />
          {t("v2.aj_onboarding_repetir")}
        </button>
        {abierto && <OnboardingV2 alCerrar={() => setAbierto(false)} />}
      </>
    );
  }
  return (
    <div className="vidrio tarjeta">
      <h2 className="flex items-center gap-2 text-base font-bold"><RotateCcw />{t("v2.aj_onboarding")}</h2>
      <p className="sub mt-1">{t("v2.aj_onboarding_sub")}</p>
      <button type="button" className="btn btn-borde mt-3.5" onClick={() => setAbierto(true)}>
        <RotateCcw aria-hidden="true" />
        {t("v2.aj_onboarding_repetir")}
      </button>
      {abierto && <OnboardingV2 alCerrar={() => setAbierto(false)} />}
    </div>
  );
}
