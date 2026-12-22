// Réplica idéntica (diseño 2026-12-22-replica-identica): P2 fundidos a negro, P4 color por plano, P6 cierre opcional y P7
// (cursiva, mayúsculas en la palabra clave, ritmo que se acelera). Mismas listas y rangos que motores/reelkit/kit/engine/estilo.py.
import { describe, it, expect } from "vitest";
import { EJEMPLO_REPLICA, EJEMPLO_REPLICA_SUELTAS, TRANSICIONES, esErrorDeReplica, sanearReplica, validarReplica } from "@/lib/replica";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { aplicarAjustes, cuerpoDeAjustes, leerAjustes } from "@/lib/ajustes-estilo";
import { fusionarMedido } from "@/lib/estilo-enlace";
import { aparienciaDeSpec } from "@/lib/apariencia";

const errores = (spec: Record<string, unknown>) => {
  const e: string[] = [];
  validarReplica(spec, e);
  return e;
};

const BUENO = {
  transitions: { kinds: ["fundido_negro"] },
  look: { entrada_negro_s: 0.8, salida_negro_s: 2, planos_bn: 0.5, oscurecer_antes_corte: true, caption: { italic: true } },
  captions: { max_words: 3, upper_clave: true },
  cta: { keyword: "PALABRA", desde_el_final: 4, activo: false },
  ritmo: { plano_medio_s: 2, acelera_final: 0.4 },
};

describe("validarReplica: claves de la réplica idéntica", () => {
  it("acepta lo bueno", () => {
    expect(TRANSICIONES).toContain("fundido_negro");
    expect(errores(BUENO)).toEqual([]);
    expect(errores({ look: { entrada_negro_s: 0, salida_negro_s: 0, planos_bn: 1 }, cta: { activo: true } })).toEqual([]);
  });

  it("rechaza lo que está fuera de rango o mal escrito, con la clave en el mensaje", () => {
    const e = errores({
      look: { entrada_negro_s: 1.6, salida_negro_s: "1", planos_bn: 1.2, oscurecer_antes_corte: "sí", caption: { italic: 1 } },
      captions: { upper_clave: "true" }, cta: { activo: 0 }, ritmo: { acelera_final: 2 },
    });
    for (const k of ["look.entrada_negro_s", "look.salida_negro_s", "look.planos_bn", "look.oscurecer_antes_corte", "look.caption.italic", "captions.upper_clave", "cta.activo", "ritmo.acelera_final"]) {
      expect(e.some((x) => x.startsWith(`«${k}»`)), k).toBe(true);
      expect(esErrorDeReplica(`«${k}» x`), k).toBe(true);
    }
  });

  it("sanear quita solo lo que no vale", () => {
    const { spec, quitado } = sanearReplica({ look: { planos_bn: 3, salida_negro_s: 1 }, captions: { max_words: 2, upper_clave: 1 }, cta: { keyword: "PALABRA", activo: "no" } });
    expect(quitado.sort()).toEqual(["captions.upper_clave", "cta.activo", "look.planos_bn"]);
    expect(spec).toEqual({ look: { salida_negro_s: 1 }, captions: { max_words: 2 }, cta: { keyword: "PALABRA" } });
  });

  it("el validador del estilo copiado las admite (captions.upper_clave y cta.activo incluidas)", () => {
    const r = validarSpecCopiado({ brand: { accent: "#111111", good: "#22C55E", bad: "#EF4444", ink: "#FFFFFF" }, scenes: [], ...BUENO });
    expect(r.ok ? [] : r.errores).toEqual([]);
  });

  it("EJEMPLO_REPLICA lleva una de cada y es válido", () => {
    expect(errores(JSON.parse(JSON.stringify(EJEMPLO_REPLICA)))).toEqual([]);
    const ej = EJEMPLO_REPLICA as unknown as Record<string, Record<string, unknown>>;
    expect(ej.transitions.kinds).toContain("fundido_negro");
    for (const k of ["entrada_negro_s", "salida_negro_s", "planos_bn", "oscurecer_antes_corte"]) expect(ej.look[k], k).toBeDefined();
    expect((ej.look.caption as Record<string, unknown>).italic).toBeDefined();
    expect(errores(JSON.parse(JSON.stringify(EJEMPLO_REPLICA_SUELTAS)))).toEqual([]);
  });

  it("lo medido manda en ritmo, pero acelera_final de Claude se queda", () => {
    const r = fusionarMedido({ ritmo: { plano_medio_s: 9, acelera_final: 0.3 } }, { ritmo: { plano_medio_s: 1.5, cortes_al_ritmo: false } } as never);
    expect(r.ritmo).toEqual({ plano_medio_s: 1.5, cortes_al_ritmo: false, acelera_final: 0.3 });
    expect(fusionarMedido({}, { ritmo: { plano_medio_s: 1.5, cortes_al_ritmo: false } } as never).ritmo).toEqual({ plano_medio_s: 1.5, cortes_al_ritmo: false });
  });
});

describe("P6: interruptor del cierre en los ajustes del estilo", () => {
  const SPEC = { cta: { keyword: "PALABRA", style: "texto" } };
  it("sin la clave, con cierre; con activo false, sin él", () => {
    expect(leerAjustes(SPEC).con_cierre).toBe(true);
    expect(leerAjustes({ cta: { activo: false } }).con_cierre).toBe(false);
  });
  it("apagar pone activo false; encender quita la clave (el spec vuelve a ser el de antes)", () => {
    const off = aplicarAjustes(SPEC, { con_cierre: false });
    expect(off.ok && off.spec.cta).toEqual({ keyword: "PALABRA", style: "texto", activo: false });
    const on = aplicarAjustes(off.ok ? off.spec : {}, { con_cierre: true });
    expect(on.ok && on.spec).toEqual(SPEC);
    const r = aplicarAjustes(SPEC, { con_cierre: "no" });
    expect(!r.ok && r.errores[0].campo).toBe("con_cierre");
    expect(cuerpoDeAjustes({ ...leerAjustes(SPEC), con_cierre: false })).toMatchObject({ con_cierre: false });
  });
  it("sin cierre no se pide la palabra del cierre", () => {
    expect(aparienciaDeSpec({ cta: { keyword: "PALABRA", activo: false } }).cierre).toBeNull();
    expect(aparienciaDeSpec({ cta: { keyword: "PALABRA" } }).cierre).toEqual({ texto: "", palabra: null });
  });
});
