import { useEffect, useRef, useState } from "react";
import { api, brindis, ErrorNijimiya, mensaje } from "./api";
import { irA } from "./App";
import { enProceso, fundir } from "./estados";
import type { Obra } from "./tipos";

/** Un manga abierto. Mientras tenga páginas en proceso, se mantiene al día solo. */
export function useObra(id: string, vuelta: number) {
  const [obra, setObra] = useState<Obra | null>(null);
  const cambios = useRef(0);      // una consulta que empezó antes del último cambio ya no sirve

  useEffect(() => {
    let vale = true;
    api("/obras/" + id).then(o => { if (vale) setObra(v => fundir(v, o)); }, e => {
      if (!vale) return;
      brindis(mensaje(e));
      if (!(e instanceof ErrorNijimiya && e.apagado)) irA("");
    });
    return () => { vale = false; };
  }, [id, vuelta]);

  const trabajando = !!obra && (obra.pintando || obra.hojas.some(enProceso));
  useEffect(() => {
    if (!trabajando) return;
    let sigue = true, reloj = 0;
    const paso = async () => {
      const antes = cambios.current;
      try { const o = await api("/obras/" + id); if (sigue && antes === cambios.current) setObra(v => fundir(v, o)); } catch { /* lo avisa la barra de arriba */ }
      if (sigue) reloj = window.setTimeout(paso, 1300);
    };
    reloj = window.setTimeout(paso, 1300);
    return () => { sigue = false; clearTimeout(reloj); };
  }, [id, trabajando]);

  return { obra, setObra, cambios, trabajando };
}
