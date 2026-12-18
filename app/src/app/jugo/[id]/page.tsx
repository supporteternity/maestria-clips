import { FichaJugo } from "@/componentes/JJugo";

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FichaJugo id={id} />;
}
