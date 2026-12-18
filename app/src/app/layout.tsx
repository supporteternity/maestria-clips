import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { AvisoSinRed } from "@/componentes/Conexion";
import { Cabecera } from "@/componentes/Cabecera";
import { AvisoMeta } from "@/componentes/AvisoMeta";
import { SCRIPT_TEMA } from "@/lib/tema";
import { SCRIPT_IDIOMA } from "@/lib/idioma-head";

// Sin `title`: lo pinta la Cabecera para cada pantalla (opción d); con él, Next lo pisaría con «Maestria Clips» al hidratar.
export const metadata: Metadata = {
  description: "Tu estudio de contenido local.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: SCRIPT_TEMA cambia la clase de <html> antes de que React hidrate (tema sin parpadeo, F0), y
// SCRIPT_IDIOMA su lang (U6-6, sin destello en español al recargar en inglés).
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_IDIOMA }} />
      </head>
      <body>
        <ProveedorIdioma>
          {/* F1: el marco (barra lateral + cabecera azul, o la barra de entrada sin sesión) envuelve cada pantalla. */}
          <Cabecera>
            <AvisoSinRed />
            <main id="contenido" className="contenido" tabIndex={-1}>
              {children}
            </main>
          </Cabecera>
          <AvisoMeta />
        </ProveedorIdioma>
      </body>
    </html>
  );
}
