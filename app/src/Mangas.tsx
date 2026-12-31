import { useCallback, useState, type ReactNode } from "react";
import { usar } from "./api";
import { catalogo } from "./biblioteca";
import { DialogoEtiquetas } from "./Etiquetas";
import { Icono } from "./Icono";
import { Repisas } from "./Repisas";
import type { Clase, Resumen } from "./tipos";
import { LetreroManga, Tapa, TomoFicha } from "./Tomo";

export type Elegidos = Set<string> | null;
const ANCHO = 156;

/** Una lista de mangas de frente, y lo que se puede hacer con uno o con varios: cambiarlos de autor o ponerles etiquetas. elegidos: null si no se está eligiendo. relleno: lo que va después del último. */
export function Mangas({ lista, vista, elegidos, setElegidos, relleno }: { lista: Resumen[]; vista: "portadas" | "fichas" | "volumenes"; elegidos: Elegidos; setElegidos: (e: Elegidos | ((e: Elegidos) => Elegidos)) => void; relleno?: ReactNode }) {
  const c = usar(catalogo), [dialogo, setDialogo] = useState<{ ids: string[]; clase?: Clase } | null>(null);
  const elegir = useCallback((id: string) => setElegidos(e => { const n = new Set(e); if (!n.delete(id)) n.add(id); return n; }), [setElegidos]);
  const cambiar = useCallback((id: string, clase?: Clase) => setDialogo({ ids: [id], clase }), []);
  const van = lista.filter(o => !o.espera), vivos = elegidos ? van.filter(o => elegidos.has(o.id)).map(o => o.id) : [], todos = vivos.length === van.length;
  const si = (o: Resumen) => elegidos ? elegidos.has(o.id) : undefined;
  return <>
    {vista === "fichas" ? <ul className="tomos-ficha">{lista.map(o => <TomoFicha key={o.id} o={o} catalogo={c} elegido={si(o)} alElegir={elegir} cambiar={cambiar} />)}</ul>
      : <Repisas clase="de-frente" aparte={18} parejos={[146, 184]} relleno={elegidos ? undefined : relleno} minRelleno={104} montones={lista.map(o => ({ clave: o.id,
        piezas: [{ clave: "tapa", ancho: ANCHO, nodo: <Tapa o={o} elegido={si(o)} alElegir={elegir} /> }], letrero: <LetreroManga o={o} catalogo={c} elegido={si(o)} cambiar={cambiar} numero={vista === "volumenes"} /> }))} />}
    {elegidos && <div className="barra-elegidos" role="region" aria-label="Mangas elegidos"><b role="status">{vivos.length === 1 ? "1 elegido" : `${vivos.length} elegidos`}</b>
      <button className="medio" onClick={() => setElegidos(new Set(todos ? [] : van.map(o => o.id)))}>{todos ? "Ninguno" : "Todos"}</button>
      <button className="medio" disabled={!vivos.length} onClick={() => setDialogo({ ids: vivos, clase: "autor" })}><Icono de="carpeta" t={18} />Autor e historia</button>
      <button className="medio" disabled={!vivos.length} onClick={() => setDialogo({ ids: vivos })}><Icono de="etiqueta" t={18} />Etiquetas</button>
      <button className="medio fuerte" onClick={() => setElegidos(null)}>Terminar</button></div>}
    {dialogo && <DialogoEtiquetas ids={dialogo.ids} inicial={dialogo.clase} cerrar={() => setDialogo(null)} />}
  </>;
}
