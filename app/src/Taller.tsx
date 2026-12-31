import { memo, useCallback, useEffect, useRef, useState, type MouseEvent as MouseEventReact, type ReactNode } from "react";
import { AjustesObra } from "./Ajustes";
import { api, brindis, eliminar, guardarCambio, intentar, preguntar } from "./api";
import { irA, Logo, volver } from "./App";
import { Dialogos } from "./Dialogos";
import { ESTADOS, fundir, sePierde, tiempo } from "./estados";
import { Icono } from "./Icono";
import { BotonTema } from "./Lado";
import { Lienzo, type Vista } from "./Lienzo";
import type { Bloque, Hoja, Obra } from "./tipos";
import { useObra } from "./useObra";

export type Editar = (n: number, i: number, cambio: Partial<Bloque>) => void;
export interface Elegido { i: number; enfocar: boolean }
const VISTAS: [Vista, string][] = [["final", "Traducida"], ["comparar", "Comparar"], ["original", "Original"]];

export function Taller({ id, inicial, vuelta, fuentes, avisos }: { id: string; inicial: number; vuelta: number; fuentes: Record<string, string>; avisos: ReactNode }) {
  const { obra, setObra, cambios } = useObra(id, vuelta);
  const [actual, setActual] = useState(inicial);
  const [vista, setVista] = useState<Vista>("final");
  const [real, setReal] = useState(false);
  const [elegido, setElegido] = useState<Elegido | null>(null);
  const [ajustes, setAjustes] = useState(false);

  const recibir = useCallback((h: Hoja) => {
    cambios.current++;
    setObra(v => v && { ...v, hojas: v.hojas.map(x => x.n === h.n && h.version >= x.version ? h : x) });
  }, []);
  const editar = useCallback<Editar>((n, i, cambio) => {
    setObra(v => v && { ...v, hojas: v.hojas.map(h => h.n !== n ? h : { ...h, bloques: h.bloques.map((b, j) => j === i ? { ...b, ...cambio } : b) }) });
    intentar(async () => recibir(await guardarCambio<Hoja>(`/obras/${id}/paginas/${n}/bloques/${i}`, cambio)));
  }, [id, recibir]);
  const rehacer = useCallback((c: { paginas?: number[]; todo?: boolean }) => intentar(async () => {
    const o = await api(`/obras/${id}/rehacer`, { method: "POST", json: c });
    cambios.current++;
    setElegido(null);
    setObra(o);
  }), [id]);

  const paginas = obra?.paginas ?? 0;
  const ir = useCallback((n: number) => { if (n >= 1 && n <= paginas) { setActual(n); setElegido(null); } }, [paginas]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as Element).closest("input,textarea,select,dialog,[role=slider]")) return;
      if (e.key === "ArrowLeft") ir(actual - 1);
      if (e.key === "ArrowRight") ir(actual + 1);
      if (e.key === "Escape") setElegido(null);
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [actual, ir]);

  if (!obra) return <><header className="barra"><Logo /></header>{avisos}</>;
  const hoja = obra.hojas[actual - 1] ?? obra.hojas[0], lista = hoja.estado === "lista", v = lista ? vista : "original";
  const listas = obra.hojas.filter(h => h.estado === "lista").length, malas = obra.hojas.filter(h => h.estado === "error").length;
  const faltan = paginas - listas - malas;
  const otraVez = async () => {
    if (hoja.bloques.length && hoja.bloques.every(b => b.a_mano)) return brindis("Aquí todo lo corregiste a mano, y así se queda. Para cambiar un texto, elígelo y pide «Otra versión».");
    if (!sePierde([hoja]) || await preguntar("Esta página se tradujo con una versión anterior de Nijimiya. Si corregiste textos a mano, se van a perder.", "Volver a traducir")) rehacer({ paginas: [hoja.n] });
  };

  return <>
    <header className="barra">
      <Logo />
      <div className="barra-obra">
        <input key={obra.nombre} className="nombre-obra" aria-label="Nombre de la obra" maxLength={120} defaultValue={obra.nombre}
          onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onBlur={e => { const nombre = e.target.value.trim(); if (!nombre) e.target.value = obra.nombre; else if (nombre !== obra.nombre) intentar(async () => { const o = await api("/obras/" + id, { method: "PATCH", json: { nombre } }); setObra(x => fundir(x, o)); }); }} />
        <span className="avance" role="status">{obra.pintando ? "Cambiando la letra de todas las páginas…" : faltan ? `${listas} de ${paginas} páginas listas${tiempo(obra, faltan, " · faltan ")}` : malas ? `${malas} con problemas` : paginas > 1 ? `${paginas} páginas listas` : "Lista"}</span>
      </div>
      <div className="barra-acciones">
        <button className="grande fuerte" onClick={() => irA(`${id}/leer${actual > 1 ? `/${actual}` : ""}`)}><Icono de="libro" />Leer</button>
        <Descargar obra={obra} hoja={hoja} puede={listas > 0 && !obra.pintando} faltan={paginas - listas} />
        <button className="cuadro" aria-label="Ajustes de este manga" title="Ajustes de este manga" onClick={() => setAjustes(true)}><Icono de="ajustes" t={22} /></button>
        <BotonTema />
      </div>
      {faltan > 0 && <div className="barra-avance"><i style={{ width: `${Math.max(1.5, (listas + malas) / paginas * 100)}%` }} /></div>}
    </header>
    {avisos}
    <main className="taller">
      <section className="mesa" aria-label="Página">
        <div className="mesa-barra">
          <div className="pildoras" role="radiogroup" aria-label="Vista">{VISTAS.map(([k, t]) =>
            <button key={k} role="radio" aria-checked={v === k} disabled={!lista && k !== "original"} onClick={() => setVista(k)}>{t}</button>)}</div>
          <div className="paso">
            <button className="cuadro" aria-label="Página anterior" disabled={actual === 1} onClick={() => ir(actual - 1)}><Icono de="ant" /></button>
            <b>{actual} de {paginas}</b>
            <button className="cuadro" aria-label="Página siguiente" disabled={actual === paginas} onClick={() => ir(actual + 1)}><Icono de="sig" /></button>
          </div>
          <button className="medio ver-real" aria-pressed={real} title={real ? "Ver la página completa" : "Ver a tamaño real"} onClick={() => setReal(!real)}><Icono de="lupa" /><span>{real ? "Ver completa" : "Tamaño real"}</span></button>
        </div>
        <Lienzo obra={obra} hoja={hoja} vista={v} real={real} elegido={elegido} elegir={setElegido} editar={editar} reintentar={() => rehacer({ paginas: [hoja.n], todo: !hoja.bloques.some(b => b.a_mano) })} />
        <div className="tabla" aria-hidden="true" />
        <nav className="tira" aria-label="Páginas">{obra.hojas.map(h => <Miniatura key={h.n} id={id} n={h.n} version={h.version} estado={h.estado} elegida={h.n === actual} ir={ir} />)}</nav>
      </section>
      <aside className="dialogos" aria-label="Textos de la página">
        <div className="dialogos-cabeza"><h1>{hoja.bloques.length && lista ? hoja.bloques.length === 1 ? "1 texto" : `${hoja.bloques.length} textos` : "Textos"}</h1>
          <button className="medio" disabled={!lista && hoja.estado !== "error"} onClick={otraVez}><Icono de="otra" t={18} />Traducir de nuevo</button></div>
        <Dialogos key={actual} id={id} hoja={hoja} fuentes={fuentes} general={obra.ajustes.fuente} elegido={elegido} elegir={setElegido} editar={editar} recibir={recibir} />
      </aside>
    </main>
    {ajustes && <AjustesObra obra={obra} pagina={hoja.n} fuentes={fuentes} cerrar={() => setAjustes(false)}
      guardada={o => { cambios.current++; setObra(o); }} rehacer={rehacer}
      borrar={() => intentar(async () => { if (await eliminar(obra)) volver(); })} />}
  </>;
}

const Miniatura = memo(function Miniatura({ id, n, version, estado, elegida, ir }: { id: string; n: number; version: number; estado: Hoja["estado"]; elegida: boolean; ir: (n: number) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {      // la tira se corre sola, sin mover la ventana
    const tira = elegida && ref.current?.closest(".tira");
    if (!tira) return;
    const m = ref.current!.getBoundingClientRect(), t = tira.getBoundingClientRect();
    tira.scrollLeft += Math.min(0, m.left - t.left - 12) + Math.max(0, m.right - t.right + 12);
  }, [elegida]);
  const mal = estado === "error";
  return <button ref={ref} data-estado={estado} aria-current={elegida} aria-label={`Página ${n}${ESTADOS[estado] ? ", en proceso" : mal ? ", con problemas" : ""}`} onClick={() => ir(n)}>
    <img alt="" loading="lazy" src={`/api/obras/${id}/paginas/${n}/mini.jpg?v=${version}`} />
    <span>{mal ? `${n} ⚠` : n}</span>
  </button>;
});

function Descargar({ obra, hoja, puede, faltan }: { obra: Obra; hoja: Hoja; puede: boolean; faltan: number }) {
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    if (!abierto) return;
    const cerrar = (e: MouseEvent) => { if (!(e.target as Element).closest(".menu-caja > button")) setAbierto(false); };
    document.addEventListener("click", cerrar);
    return () => document.removeEventListener("click", cerrar);
  }, [abierto]);
  const base = `/api/obras/${obra.id}`;
  const bajar = (e: MouseEventReact<HTMLAnchorElement>) => {      // primero se pregunta: si no se puede, el motor dice por qué
    e.preventDefault();
    const a = Object.assign(document.createElement("a"), { href: e.currentTarget.href, download: "" });
    intentar(async () => { await api(`/obras/${obra.id}/exportar/puede`); a.click(); });
  };
  return <div className="menu-caja">
    <button className="grande vivo" disabled={!puede} aria-expanded={abierto} onClick={() => setAbierto(!abierto)}><Icono de="baja" />Descargar</button>
    {abierto && <div className="menu">
      {hoja.estado === "lista" && <a href={`${base}/paginas/${hoja.n}/final.png?v=${hoja.version}`} download={`${obra.nombre} ${String(hoja.n).padStart(Math.max(3, String(obra.paginas).length), "0")}.png`}>Esta página (PNG)</a>}
      <a href={`${base}/exportar?formato=cbz`} download onClick={bajar}>Todo en CBZ, para lectores de cómics</a>
      <a href={`${base}/exportar?formato=zip`} download onClick={bajar}>Todo en ZIP</a>
      {faltan > 0 && <p className="nota">{faltan === 1 ? "1 página todavía no está traducida: va" : `${faltan} páginas todavía no están traducidas: van`} como en el original.</p>}
    </div>}
  </div>;
}
