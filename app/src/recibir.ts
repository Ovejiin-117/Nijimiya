import { useCallback, useEffect, useRef, useState } from "react";
import { Dato, intentar, usar } from "./api";
import { irA } from "./App";
import { traer } from "./biblioteca";
import { agregar, enMangas, esImagen, esZip, soltados, type Destino } from "./enviar";

const MUCHAS = 5000;      // lo mismo que acepta el servidor
const error = new Dato("");
const varios = (n: string[]) => n.length > 4 ? `${n.slice(0, 3).join(", ")} y ${n.length - 3} más` : n.join(", ");

function recibir(archivos: File[], destino?: Destino) {
  const mangas = enMangas(archivos), otros = archivos.filter(a => !esZip(a) && !esImagen(a)), enormes = mangas.filter(m => m.archivos.length > MUCHAS);
  error.poner([otros.length && `Dejé fuera lo que no es una imagen, un ZIP o un CBZ: ${varios(otros.map(a => a.name))}.`,
    enormes.length && `Son demasiadas imágenes de una vez. Agrégalas en grupos de hasta ${MUCHAS.toLocaleString("es-MX")}, o ponlas en un ZIP.`].filter(Boolean).join(" "));
  const van = mangas.filter(m => !enormes.includes(m));
  if (van.length) agregar(van, destino).then(() => traer().catch(() => {}));
  if (archivos.length) irA("agregar");
}

/** Recibe archivos en toda la ventana. Los que se sueltan en el estante de un autor o de una historia son de ahí. */
export function useRecibir() {
  const [encima, setEncima] = useState(false), entrada = useRef<HTMLInputElement>(null), destino = useRef<Destino>(undefined);
  /** Abre la ventana para elegir archivos. */
  const elegir = useCallback((a?: Destino) => { destino.current = a; entrada.current?.click(); }, []);
  const elegidos = useCallback((l: FileList | null) => recibir([...l ?? []], destino.current), []);

  useEffect(() => {
    const conArchivos = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const sobre = (e: DragEvent) => { e.preventDefault(); if (conArchivos(e)) setEncima(true); };
    const fuera = (e: DragEvent) => { if (!e.relatedTarget) setEncima(false); };
    const suelta = (e: DragEvent) => {
      e.preventDefault(); setEncima(false);
      if (!conArchivos(e)) return;
      const d = (e.target as Element).closest<HTMLElement>("[data-suelta]")?.dataset;
      const va: Destino = { ...(d?.autor ? { autor: d.autor } : {}), ...(d?.historia ? { historia: d.historia } : {}) };
      intentar(async () => recibir(await soltados(e.dataTransfer!), va));
    };
    document.addEventListener("dragover", sobre); document.addEventListener("dragleave", fuera); document.addEventListener("drop", suelta);
    return () => { document.removeEventListener("dragover", sobre); document.removeEventListener("dragleave", fuera); document.removeEventListener("drop", suelta); };
  }, []);

  return { encima, entrada, elegir, elegidos, error: usar(error) };
}
export type Recibir = ReturnType<typeof useRecibir>;
