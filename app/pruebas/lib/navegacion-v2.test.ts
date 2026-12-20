import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { menuDe, enlacesDe, fueraDelRol, type ItemMenu } from "@/componentes/navegacion-v2";
import { rutaDe } from "@/componentes/navegacion";
import { TEXTOS } from "@/i18n/textos";
import { ROLES, type Rol } from "@/lib/central/tipos";

const APP = path.resolve(__dirname, "../../src/app");

/** El menú en la forma de `MENU` de docs/maqueta-v2.html: clave de pantalla o «|Grupo». */
const forma = (items: ItemMenu[]) => items.map((i) => ("grupo" in i ? `|${TEXTOS.es[i.grupo]}` : i.href));

describe("menuDe(rol): el MENU de la maqueta v2", () => {
  const esperado: Record<Rol, string[]> = {
    superadmin: ["/", "/clientes", "/equipo", "/clippers", "/cuentas", "|Ideas", "/competencia", "/videos#guiones", "|Crear", "/versiones", "/estilos", "/carruseles", "/jugo", "/fijados", "|Publicar", "/publicar", "/revision", "/trials", "/metricas", "/reels", "|Gestión", "/pagos", "/formacion", "/logs", "/logs?pestana=errores", "/sistema", "/ajustes", "/marca"],
    admin: ["/", "/clientes", "/equipo", "/clippers", "/cuentas", "|Ideas", "/competencia", "/videos#guiones", "|Crear", "/versiones", "/estilos", "/carruseles", "/jugo", "/fijados", "|Publicar", "/publicar", "/revision", "/trials", "/metricas", "/reels", "|Gestión", "/pagos", "/formacion", "/logs", "/logs?pestana=errores", "/ajustes", "/marca"],
    // 19-dic (decisión del dueño): el director tiene Equipo, para fijar la meta diaria de los clippers.
    director: ["/", "/equipo", "/clippers", "/cuentas", "|Ideas", "/competencia", "/videos#guiones", "|Crear", "/versiones", "/estilos", "/carruseles", "/jugo", "/fijados", "|Publicar", "/publicar", "/revision", "/trials", "/metricas", "/reels", "|Gestión", "/pagos", "/ajustes", "/marca"],
    admin_clippers: ["/", "/equipo", "/clippers", "/cuentas", "|Gestión", "/pagos", "/formacion", "/ajustes"],
    // Auditoría 20-dic §6.4: «Mis envíos» (/revision) en «Lo mío»; antes solo se llegaba desde la campana.
    clipper: ["/", "|Ideas", "/competencia", "/videos#guiones", "|Crear", "/versiones", "/carruseles", "/jugo", "/fijados", "|Lo mío", "/publicar", "/revision", "/cuentas", "/pagos", "/formacion", "/ajustes"],
    // Auditoría 18-dic: el usuario comparte su bruto en «Mis brutos» (/brutos).
    usuario: ["/", "/publicado", "/brutos", "/cuentas", "/ajustes"],
  };
  // 20-dic (dueño): vuelven las pantallas del menú local (Competencia, Guiones —que abre la página de Vídeos—, Publicar, Métricas, Reels y Mi marca).
  for (const rol of ROLES) it(rol, () => expect(forma(menuDe(rol))).toEqual(esperado[rol]));

  it("nombres propios del clipper (Hoy, Mis cuentas, Mis pagos) y del usuario (Mi panel)", () => {
    const nombre = (rol: Rol, href: string) => TEXTOS.es[enlacesDe(menuDe(rol)).find((e) => e.href === href)!.clave];
    expect(nombre("clipper", "/")).toBe("Hoy");
    expect(nombre("clipper", "/cuentas")).toBe("Mis cuentas");
    expect(nombre("clipper", "/pagos")).toBe("Mis pagos");
    expect(nombre("clipper", "/revision")).toBe("Mis envíos");
    expect(nombre("director", "/revision")).toBe("Revisión");
    expect(nombre("usuario", "/")).toBe("Mi panel");
    expect(nombre("usuario", "/brutos")).toBe("Mis brutos");
    expect(nombre("director", "/")).toBe("Inicio");
    expect(nombre("director", "/versiones")).toBe("Editar");
  });

  it("cada enlace tiene su página, su icono y su texto en los dos idiomas", () => {
    for (const rol of ROLES) {
      for (const e of enlacesDe(menuDe(rol))) {
        expect(fs.existsSync(path.join(APP, rutaDe(e.href), "page.tsx")), `falta la página de ${e.href}`).toBe(true);
        expect(e.icono, `${e.href} sin icono`).toBeTruthy();
        expect(TEXTOS.es[e.clave], `es.${e.clave}`).toBeTruthy();
        expect(TEXTOS.en[e.clave], `en.${e.clave}`).toBeTruthy();
      }
      for (const i of menuDe(rol)) if ("grupo" in i) expect(TEXTOS.en[i.grupo]).toBeTruthy();
    }
  });

  it("«Errores» lleva el contador", () => {
    expect(enlacesDe(menuDe("admin")).find((e) => e.href === "/logs?pestana=errores")?.contador).toBe("errores");
  });
});

describe("fueraDelRol: pantallas del menú v2 que el rol no tiene (auditoría 20-dic §6.3)", () => {
  it("lo que está en el menú del rol (y su detalle) no está fuera", () => {
    expect(fueraDelRol("clipper", "/")).toBe(false);
    expect(fueraDelRol("clipper", "/carruseles/abc")).toBe(false);
    expect(fueraDelRol("clipper", "/revision")).toBe(false);
    expect(fueraDelRol("superadmin", "/logs")).toBe(false);
  });
  it("pantallas del menú de otro rol, sí", () => {
    expect(fueraDelRol("clipper", "/clientes")).toBe(true);
    expect(fueraDelRol("usuario", "/versiones/x")).toBe(true);
    expect(fueraDelRol("admin", "/sistema")).toBe(true);
    expect(fueraDelRol("clipper", "/logs")).toBe(true);
  });
  it("las rutas de la v1 que enlazan las pantallas (publicar, vídeos, marca…) no se bloquean", () => {
    for (const rol of ["clipper", "usuario", "admin_clippers"] as const)
      for (const r of ["/publicar", "/videos", "/marca", "/competencia", "/metricas", "/reels", "/bienvenida", "/contrasena-nueva"]) expect(fueraDelRol(rol, r)).toBe(false);
  });
});
