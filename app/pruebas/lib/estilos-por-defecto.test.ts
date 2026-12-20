// Prueba real 20-dic: al editar con varios estilos salen marcados los 5 validados más recientes (los ids son ULID: más
// nuevo, id mayor), no los 5 primeros de la lista, que eran los de prueba más antiguos.
import { describe, expect, it } from "vitest";
import { estilosPorDefecto } from "@/lib/edicion-ui";

const e = (id: string) => ({ id });

describe("estilosPorDefecto", () => {
  it("los 5 más recientes, del más nuevo al más viejo", () => {
    const lista = ["01M9M5", "01M9M6", "01M9MB", "01M9V8", "01MA67A", "01MA67B", "01MA67C"].map(e);
    expect(estilosPorDefecto(lista)).toEqual(["01MA67C", "01MA67B", "01MA67A", "01M9V8", "01M9MB"]);
  });
  it("con menos de 5, todos; sin ninguno, ninguno", () => {
    expect(estilosPorDefecto([e("B"), e("A")])).toEqual(["B", "A"]);
    expect(estilosPorDefecto([])).toEqual([]);
  });
});
