import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { aviso, brindis, conectado, guardarPendientes, pregunta, usar } from "./api";
import { Inicio } from "./Inicio";
import { Lector } from "./Lector";
import { Marca } from "./Marca";
import { Taller } from "./Taller";
import type { Leido } from "./tipos";

interface Servidor { desde: number; leido: Leido; bateria: boolean; lleno: boolean; fuentes: Record<string, string> }

const escucharRuta = (f: () => void) => { addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); };
export const irA = (id: string) => { location.hash = id; };
let ultimo = "";      // el último estante que se vio: ahí se regresa al terminar de leer
export const volver = () => irA(ultimo);

/** Pregunta cada tanto si Nijimiya sigue vivo; más seguido cuando está apagado. */
function useServidor() {
  const vivo = usar(conectado);
  const [s, poner] = useState<Servidor>({ desde: 0, leido: { paginas: 0, mangas: 0 }, bateria: false, lleno: false, fuentes: {} });
  useEffect(() => {
    let sigue = true, reloj = 0;
    const latir = async () => {
      try { const r = await fetch("/api/estado"), e: Servidor = await r.json(); if (sigue) poner(e); conectado.poner(true); }
      catch { conectado.poner(false); }
      if (sigue) reloj = window.setTimeout(latir, conectado.leer() ? 10000 : 2000);
    };
    latir();
    return () => { sigue = false; clearTimeout(reloj); };
  }, [vivo]);
  return { ...s, vivo };
}

export function App() {
  const { desde, leido, bateria, lleno, fuentes, vivo } = useServidor();
  const ruta = useSyncExternalStore(escucharRuta, () => location.hash.slice(1));
  const [, id, leer, pagina] = ruta.match(/^([0-9a-f]{10})(\/leer)?(?:\/([1-9]\d*))?$/) ?? [];      // #manga/3 corrige, #manga/leer/3 lee
  if (!id && ruta !== "agregar") ultimo = ruta;
  const [vuelta, setVuelta] = useState(0);      // sube cada vez que Nijimiya vuelve: todo se vuelve a cargar
  const cortes = useRef(0), visto = useRef("");
  useEffect(() => {
    if (!vivo) { cortes.current++; return; }
    if (!desde) return;
    const ahora = `${desde}/${cortes.current}`;      // también cuenta si se reinició tan rápido que nadie lo notó
    if ((visto.current || cortes.current) && visto.current !== ahora) guardarPendientes().then(() => setVuelta(v => v + 1));
    visto.current = ahora;
  }, [vivo, desde]);
  useEffect(() => window.nijimiya?.alGuardar(r => brindis(`Guardado: ${r.split(/[\\/]/).pop()}`, "Ver archivo", () => window.nijimiya?.verArchivo(r))), []);
  useEffect(() => window.nijimiya?.alNoGuardar(() => brindis("No se pudo guardar: la descarga se cortó. Mira si hay espacio en el disco y vuelve a intentarlo.")), []);

  useEffect(() => {      // fuera del inicio no se agregan mangas: que soltar un archivo no pase en silencio ni se abra solo
    if (!id) return;
    const con = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const sobre = (e: DragEvent) => { if (con(e)) e.preventDefault(); };
    const suelta = (e: DragEvent) => { if (con(e)) { e.preventDefault(); brindis("Para agregar mangas, vuelve al inicio y suéltalos ahí.", "Ir al inicio", () => irA("")); } };
    document.addEventListener("dragover", sobre); document.addEventListener("drop", suelta);
    return () => { document.removeEventListener("dragover", sobre); document.removeEventListener("drop", suelta); };
  }, [id]);

  const avisos = <>
    {!vivo && <p className="aviso apagado" role="alert">{window.nijimiya
      ? <><b>Nijimiya se está reiniciando.</b> Espera unos segundos: tu trabajo está guardado.</>
      : <><b>Nijimiya está apagado.</b> Ábrelo otra vez y esta página se reconecta sola.</>}</p>}
    {vivo && lleno && <p className="aviso lleno" role="alert"><b>El disco está lleno.</b> Libera espacio y Nijimiya sigue traduciendo solo.</p>}
    {vivo && bateria && <p className="aviso"><b>Tu laptop está usando la batería</b> y así traduce más lento. Conéctala a la corriente para ir más rápido.</p>}
  </>;
  return <>
    {!id ? <Inicio key={vuelta} ruta={ruta} vuelta={vuelta} avisos={avisos} bateria={bateria} leido={leido} />
      : leer ? <Lector key={id} id={id} inicial={Number(pagina ?? 0)} vuelta={vuelta} avisos={avisos} />
      : <Taller key={id} id={id} inicial={Number(pagina ?? 1)} vuelta={vuelta} fuentes={fuentes} avisos={avisos} />}
    <Brindis />
    <Confirmacion />
  </>;
}

export function Logo() {
  return <button className="logo" aria-label="Nijimiya, ir al inicio" onClick={() => irA("")}>
    <Marca /></button>;
}

function Brindis() {
  const a = usar(aviso), ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current!.hidePopover(); if (a) ref.current!.showPopover(); }, [a]);      // así queda por encima de los cuadros abiertos
  return <div ref={ref} popover="manual" className="brindis" role="status">{a?.texto}{a?.boton && <button className="boton chico" onClick={a.accion}>{a.boton}</button>}</div>;
}

function Confirmacion() {
  const p = usar(pregunta), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (p) ref.current?.showModal(); }, [p]);
  if (!p) return null;
  return <dialog ref={ref} className="confirmar" onCancel={e => { e.preventDefault(); p.responder(false); }}>
    <p>{p.texto}</p>
    <div className="pie"><span className="hueco" />
      <button className="boton" autoFocus onClick={() => p.responder(false)}>Cancelar</button>
      <button className={p.peligro ? "boton peligro" : "boton fuerte"} onClick={() => p.responder(true)}>{p.boton}</button></div>
  </dialog>;
}

