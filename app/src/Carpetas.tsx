import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, brindis, intentar, usar } from "./api";
import { irA } from "./App";
import { autoresDe, catalogo, faltanDe, historiaDe, leerClave, lectura, llano, mini, numeroDe, obras, ordenar, paginas, porNombre, rutaDe, seriesDe, SIN_AUTOR, traer, useEtiquetar, type Serie } from "./biblioteca";
import { Chip } from "./Chip";
import { Cajon, DialogoEtiquetas, DialogoFicha, type Editable } from "./Etiquetas";
import { verTodo, type Orden } from "./filtro";
import { Hueco } from "./Hueco";
import { Icono } from "./Icono";
import { altoDe, Lomo } from "./Lomo";
import { Mangas, type Elegidos } from "./Mangas";
import { Mas } from "./Mas";
import type { Recibir } from "./recibir";
import { Repisas, type Monton } from "./Repisas";
import type { Catalogo, Clase, Resumen } from "./tipos";
import { LetreroManga, Tapa } from "./Tomo";

/* El librero: cada autor tiene su estante, y ahí están sus historias. En el disco están acomodados igual. */
/** Lo que se está viendo: el estante de un autor, una historia suya, o una historia que tiene mangas de varios autores o de ninguno. */
export interface Lugar { autor?: string; historia?: string }
export function lugarDe(ruta: string): Lugar | null {
  const m = ruta.match(/^autor\/([\w-]+)(?:\/([\w-]+))?$/), h = ruta.match(/^historia\/([\w-]+)$/);
  return m ? { autor: m[1], historia: m[2] } : h && { historia: h[1] };
}

export interface DeAutor { id: string; nombre: string; mangas: Resumen[] }
export const nombreDe = (c: Catalogo, id: string) => id === SIN_AUTOR ? "Sin autor" : leerClave(c, id)?.texto ?? "";
/** Los mangas de cada autor. Los que no tienen, al final. */
export function porAutor(c: Catalogo, libros: Resumen[], orden: Orden = "ultimo"): DeAutor[] {
  const m = new Map<string, DeAutor>();
  for (const o of libros) for (const id of autoresDe(c, o)) {
    if (!m.has(id)) m.set(id, { id, nombre: nombreDe(c, id), mangas: [] });
    m.get(id)!.mangas.push(o);
  }
  const l = [...m.values()];
  if (orden === "nombre") l.sort(porNombre);
  return l.sort((a, b) => +(a.id === SIN_AUTOR) - +(b.id === SIN_AUTOR));
}
export const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const enMangas = (n: number) => cuantos(n, "manga", "mangas");
const historiasY = (series: Serie[], mangas: number) => { const n = series.filter(s => !s.suelta).length; return n > 1 ? `${n} historias, ${enMangas(mangas)}` : enMangas(mangas); };

const Letrero = ({ href, nombre, detalle }: { href?: string; nombre: string; detalle: string }) => href ? <a className="letrero" href={`#${href}`} title={nombre}><b>{nombre}</b><small>{detalle}</small></a> : <span className="letrero" title={nombre}><b>{nombre}</b><small>{detalle}</small></span>;
/** desde: cuántos del principio de cada historia no van de lomo, porque ya están de frente. */
const lomos = (series: Serie[], ancho: number, alto: number, marcado?: string, desde = 0) => series.flatMap(s => s.mangas.slice(desde).map(o => ({ clave: o.id, ancho, nodo: <Lomo o={o} titulo={s.nombre} guia={s.mangas.find(x => !x.espera) ?? o} ancho={ancho} alto={altoDe(s.nombre, alto)} marcado={o.id === marcado} /> })));

/** Todos los mangas de lomo, en el estante de su autor. */
export function Librero({ libros, orden, relleno, ancho = 50, alto = 208 }: { libros: Resumen[]; orden: Orden; relleno?: ReactNode; ancho?: number; alto?: number }) {
  const c = usar(catalogo);
  const montones = useMemo(() => porAutor(c, libros, orden).map((a): Monton => {
    const series = seriesDe(c, a.mangas);
    return { clave: a.id, piezas: lomos(series, ancho, alto), minimo: Math.min(230, Math.max(96, a.nombre.length * 9.5)), letrero: <Letrero href={`autor/${a.id}`} nombre={a.nombre} detalle={historiasY(series, a.mangas.length)} /> };
  }), [c, libros, orden, ancho, alto]);
  return <Repisas montones={montones} sujetas relleno={relleno} etiqueta="Tus mangas, por autor" />;
}
/** Unos cuantos libros de lomo en una sola repisa: el estante de al lado, lo demás de un autor. */
export function UnaRepisa({ series, ancho = 48, alto = 182, marcado }: { series: Serie[]; ancho?: number; alto?: number; marcado?: string }) {
  return <Repisas junto={3} aparte={3} montones={[{ clave: "uno", piezas: lomos(series, ancho, alto, marcado) }]} clase="una" />;
}

/** Abre en Windows la carpeta donde están los ZIP. Solo existe en la ventana de Nijimiya. */
export function abridor(mangas: Resumen[], nivel: 0 | 1 | 2) {
  if (!window.nijimiya || !mangas.some(o => o.zip)) return null;
  return async () => {
    await traer().catch(() => {});      // si se acaba de mover, la ruta es otra
    const ruta = obras.leer()?.find(o => o.zip && mangas.some(m => m.id === o.id))?.zip!.ruta ?? "";
    window.nijimiya!.verCarpeta(ruta.split("/").slice(0, nivel).join("/"));
  };
}

/** Los archivos de estos mangas dicen de quién son. Se pone solo si la persona quiere. */
export function Propuesta({ mangas, para }: { mangas: Resumen[]; para?: "autor" | "serie" }) {
  const c = usar(catalogo), falta = (o: Resumen, k: "autor" | "serie") => !!o.propone?.[k]?.length && !o.etiquetas?.some(x => leerClave(c, x)?.etiqueta.clase === k);
  const van = mangas.filter(o => para ? falta(o, para) : falta(o, "autor") || falta(o, "serie"));
  if (!van.length) return null;
  const nombres = [...new Set(van.flatMap(o => [...(falta(o, "autor") ? o.propone!.autor! : []), ...(falta(o, "serie") ? o.propone!.serie! : [])]))];
  const usar_ = () => intentar(async () => {
    const r = await api<Catalogo & { cuantos: number }>("/etiquetas/propuestas", { method: "POST", json: { obras: van.map(o => o.id) } });
    catalogo.poner(r);
    await traer();
    brindis(r.cuantos === 1 ? "Listo: ya está en su lugar." : `Listo: ${r.cuantos} mangas ya están en su lugar.`);
  });
  return <div className="propuesta"><p>{van.length === 1 ? "Su archivo dice" : `Los archivos de ${van.length} dicen`} {nombres.slice(0, 3).map(n => `«${n}»`).join(", ")}{nombres.length > 3 && ` y ${nombres.length - 3} más`}.</p><button className="medio" onClick={usar_}>{van.length === 1 ? "Usarlo" : "Usarlos"}</button></div>;
}

const A_LA_VISTA = 7;
/** El estante de un autor, o una de sus historias. */
export function Estante({ autor, historia, libros, r }: Lugar & { libros: Resumen[]; r: Recibir }) {
  const c = usar(catalogo), [editando, setEditando] = useState<Editable | null>(null), [cambiando, setCambiando] = useState<{ ids: string[]; clase?: Clase } | null>(null), [trayendo, setTrayendo] = useState(false);
  const suyos = useMemo(() => autor ? libros.filter(o => autoresDe(c, o).includes(autor)) : libros, [libros, c, autor]);
  const mangas = useMemo(() => historia ? suyos.filter(o => historiaDe(c, o) === historia) : suyos, [suyos, c, historia]);
  const etiqueta = leerClave(c, historia ?? autor ?? "")?.etiqueta, titulo = etiqueta?.nombre ?? nombreDe(c, historia ?? autor!), suAutor = autor ?? etiqueta?.autor, nombreAutor = suAutor && nombreDe(c, suAutor);

  const estaban = useRef<string[]>([]);
  useEffect(() => {      // si todos se pasaron a otro estante, se va con ellos
    if (mangas.length) { estaban.current = mangas.map(o => o.id); return; }
    const o = libros.find(o => estaban.current.includes(o.id)), va = o && rutaDe(c, o);
    if (va && (historia ? historiaDe(c, o) === historia : !etiqueta)) irA(va);
  }, [mangas, libros, c, historia, etiqueta]);

  if (!mangas.length && !etiqueta) return <div className="nada"><p>{autor === SIN_AUTOR ? "Todos tus mangas tienen autor." : "Este estante ya no existe."}</p><button className="grande vivo" onClick={() => irA("")}>Ir a tus mangas</button></div>;
  const para = { ...(suAutor && suAutor !== SIN_AUTOR ? { autor: nombreAutor } : {}), ...(historia ? { historia: titulo } : {}) }, ids = mangas.filter(o => !o.espera).map(o => o.id);
  const migas = <nav className="migas" aria-label="Dónde estás"><a href={`#indice/${historia ? "serie" : "autor"}`}>{historia ? "Historias" : "Autores"}</a>{historia && suAutor && <><Icono de="sig" t={14} /><a href={`#autor/${suAutor}`}>{nombreAutor}</a></>}</nav>;
  const comun = { c, mangas, titulo, migas, r, para, ids, editar: () => setEditando({ clase: etiqueta!.clase, etiqueta }), cambiar: (clase?: Clase) => setCambiando({ ids, clase }), etiqueta: !!etiqueta };
  return <>
    {!mangas.length ? <SinMangas {...comun} esHistoria={!!historia} traer={libros.some(o => !o.espera) ? () => setTrayendo(true) : undefined} />
      : historia ? <DeHistoria {...comun} autor={suAutor ?? autoresDe(c, mangas[0])[0]} historia={historia} suyos={suyos} />
      : <DeAutor_ {...comun} autor={autor!} libros={libros} />}
    {editando && <DialogoFicha que={editando} cerrar={() => setEditando(null)} />}
    {cambiando && <DialogoEtiquetas ids={cambiando.ids} inicial={cambiando.clase} cerrar={() => setCambiando(null)} />}
    {trayendo && etiqueta && <DialogoTraer etiqueta={etiqueta} libros={libros} cerrar={() => setTrayendo(false)} />}
  </>;
}
interface Comun { c: Catalogo; mangas: Resumen[]; titulo: string; migas: ReactNode; r: Recibir; para: { autor?: string; historia?: string }; ids: string[]; editar: () => void; cambiar: (clase?: Clase) => void; etiqueta: boolean }

/** Recién creado: el estante está, y falta llenarlo. */
function SinMangas({ titulo, migas, r, para, editar, esHistoria, traer }: Comun & { esHistoria: boolean; traer?: () => void }) {
  return <>
    {migas}
    <div className="titulo-estante"><div><h1>{titulo}</h1><p>{esHistoria ? "Ya tiene su lugar. Todavía no tiene volúmenes." : "Su estante está listo. Todavía no tiene mangas."}</p></div><button className="grande" onClick={editar}><Icono de="lapiz" />Cambiar o eliminar</button></div>
    <div className="vacio abajo"><div className="vacio-estante"><Hueco r={r} para={para} clase="mediano" t={60} titulo={esHistoria ? "Suelta aquí el primero" : "Suelta aquí sus mangas"} />
      <div><button className="grande vivo" onClick={() => r.elegir(para)}><Icono de="mas" />Elegir archivos</button>{traer && <button className="grande" onClick={traer}><Icono de="libro" />Traer de los que ya tengo</button>}</div></div>
      <div className="tabla" aria-hidden="true" /></div>
  </>;
}

/** Sus historias: el primero de cada una de frente y los demás de lomo. */
function DeAutor_({ c, mangas, titulo, migas, r, para, ids, editar, cambiar, etiqueta, autor, libros }: Comun & { autor: string; libros: Resumen[] }) {
  const [elegidos, setElegidos] = useState<Elegidos>(null), [uno, setUno] = useState<{ id: string; clase?: Clase } | null>(null), series = useMemo(() => seriesDe(c, [...mangas].sort(porNombre)), [c, mangas]), abrir = abridor(mangas, 1);
  const sinLeer = mangas.filter(o => o.listas && lectura(o) === "nuevo").length, enCola = mangas.filter(o => faltanDe(o)).length, vacias = c.etiquetas.filter(e => e.clase === "serie" && e.autor === autor && !mangas.some(o => o.etiquetas?.includes(e.id)));
  const frase = [sinLeer && `${sinLeer} sin leer`, enCola && `${enCola} en la cola`].filter(Boolean).join(" y ");
  const montones: Monton[] = series.flatMap((s): Monton[] => s.suelta      // sin historia, cada uno con su letrero y su menú
    ? s.mangas.map(o => ({ clave: o.id, piezas: [{ clave: "tapa", ancho: 176, nodo: <Tapa o={o} /> }], letrero: <LetreroManga o={o} catalogo={c} cambiar={(id, clase) => setUno({ id, clase })} /> }))
    : [{ clave: s.id, piezas: [{ clave: "tapa", ancho: 176, nodo: <Tapa o={s.mangas[0]} /> }, ...lomos([s], 52, 248, undefined, 1)], minimo: 176, letrero: <Letrero href={`autor/${autor}/${s.id}`} nombre={s.nombre} detalle={enMangas(s.mangas.length)} /> }]);
  const vecinos = useMemo(() => { const l = porAutor(c, libros).filter(a => a.id !== SIN_AUTOR), i = l.findIndex(a => a.id === autor); return [...l.slice(i + 1), ...l.slice(0, Math.max(0, i))].slice(0, 6); }, [c, libros, autor]);
  return <>
    {migas}
    <div className="titulo-estante"><div><h1>{titulo}</h1><p>{historiasY(series, mangas.length)}.{frase && ` ${frase[0].toUpperCase()}${frase.slice(1)}.`}</p></div>
      {abrir && <button className="grande" title="Ver los ZIP traducidos en tu computadora" onClick={abrir}><Icono de="carpeta" />Abrir carpeta</button>}
      <Mas etiqueta="Más opciones" clase="cuadro" acciones={[
        etiqueta && { icono: "lapiz", texto: "Cambiar nombre o eliminar", al: editar },
        ids.length > 0 && { icono: "persona", texto: autor === SIN_AUTOR ? "Poner autor a todos" : "Cambiar de autor a todos", al: () => cambiar("autor") },
        ids.length > 0 && { icono: "listo", texto: "Elegir varios", al: () => setElegidos(new Set()) }]} /></div>
    {autor === SIN_AUTOR && <Propuesta mangas={mangas} />}
    {elegidos ? <Mangas lista={mangas} vista="portadas" elegidos={elegidos} setElegidos={setElegidos} />
      : <Repisas montones={[...montones, ...vacias.map((e): Monton => ({ clave: e.id, piezas: [{ clave: "nada", ancho: 176, nodo: <Hueco r={r} para={{ autor: titulo, historia: e.nombre }} clase="de-tapa" titulo="Suelta aquí el primero" /> }], letrero: <Letrero href={`historia/${e.id}`} nombre={e.nombre} detalle="Sin mangas" /> }))]} aparte={34} clase="de-frente" relleno={<Hueco r={r} para={para} titulo="Suelta aquí más mangas" />} />}
    {vecinos.length > 0 && <section className="al-lado"><h2>En el estante de al lado</h2><Librero libros={vecinos.flatMap(a => a.mangas)} orden="ultimo" ancho={46} alto={178} /></section>}
    {uno && <DialogoEtiquetas ids={[uno.id]} inicial={uno.clase} cerrar={() => setUno(null)} />}
  </>;
}

function DeHistoria({ c, mangas, titulo, migas, r, para, ids, editar, cambiar, autor, historia, suyos }: Comun & { autor: string; historia: string; suyos: Resumen[] }) {
  const [elegidos, setElegidos] = useState<Elegidos>(null), [todas, setTodas] = useState(false);
  const orden = useMemo(() => seriesDe(c, mangas)[0].mangas, [c, mangas]), numeros = orden.map(o => numeroDe(o.nombre)), numerada = !numeros.includes(null) && new Set(numeros).size === mangas.length, capitulos = mangas.some(o => /\b(cap|chap|ch\W?\d)/i.test(o.nombre));
  const leyendo = mangas.filter(o => o.listas && lectura(o) === "leyendo").sort((a, b) => (b.leida_en ?? 0) - (a.leida_en ?? 0))[0], sinLeer = orden.find(o => o.listas && lectura(o) === "nuevo"), toca = leyendo ?? sinLeer ?? orden.find(o => o.listas);
  const veces = new Map<string, number>();
  for (const o of mangas) for (const k of o.etiquetas ?? []) veces.set(k, (veces.get(k) ?? 0) + 1);
  const puestas = ordenar(c, [...veces.keys()]).filter(p => p.etiqueta.clase === "etiqueta").sort((a, b) => veces.get(b.clave)! - veces.get(a.clave)!), abrir = abridor(mangas, 2), foto = leyendo ?? orden.find(o => !o.espera);
  const cuantosSon = numerada && !capitulos ? cuantos(mangas.length, "volumen", "volúmenes") : enMangas(mangas.length), otras = useMemo(() => autor === SIN_AUTOR ? [] : seriesDe(c, suyos.filter(o => autoresDe(c, o).includes(autor) && historiaDe(c, o) !== historia)), [c, suyos, autor, historia]);
  const sigue = numerada ? <>Suelta aquí<br />el {capitulos ? "capítulo" : "volumen"} {Math.floor(Math.max(...numeros.map(Number))) + 1}</> : <>Suelta aquí<br />el que sigue</>;
  return <>
    <section className="de-historia"><div>
      {migas}<h1 className={titulo.length > 28 ? "largo" : undefined}>{titulo}</h1><p>{cuantosSon}, {paginas(mangas.reduce((s, o) => s + o.paginas, 0))}</p>
      {ids.length > 0 && <div className="chips">{(todas ? puestas : puestas.slice(0, A_LA_VISTA)).map(p => <Chip key={p.clave} p={p} titulo={`Ver todos con ${p.texto}`} al={() => verTodo(p.clave)} />)}
        {!todas && puestas.length > A_LA_VISTA && <button className="chip" onClick={() => setTodas(true)}>+{puestas.length - A_LA_VISTA}</button>}
        <button className="chip vacia" aria-label="Cambiar etiquetas" onClick={() => cambiar()}><Icono de={puestas.length ? "lapiz" : "mas"} t={16} />{!puestas.length && "Poner etiquetas"}</button></div>}
      <div className="fila">
        {toca && <a className="grande vivo" href={`#${toca.id}/leer${leyendo || sinLeer ? "" : "/1"}`}><Icono de="libro" />{leyendo ? `Seguir en la página ${leyendo.leida}` : !sinLeer ? "Leer otra vez" : numerada && sinLeer !== orden[0] ? `Leer el ${capitulos ? "capítulo" : "volumen"} ${numeroDe(sinLeer.nombre)}` : "Empezar a leer"}</a>}
        {abrir && <button className="grande" title="Ver los ZIP traducidos en tu computadora" onClick={abrir}><Icono de="carpeta" />Abrir carpeta</button>}
        <Mas etiqueta="Más opciones" clase="cuadro" acciones={[
          { icono: "lapiz", texto: "Cambiar nombre o eliminar", al: editar },
          ids.length > 0 && { icono: "persona", texto: "Cambiar el autor", al: () => cambiar("autor") },
          ids.length > 0 && { icono: "etiqueta", texto: "Etiquetas", al: () => cambiar() },
          ids.length > 0 && { icono: "listo", texto: "Elegir varios", al: () => setElegidos(new Set()) }]} /></div>
    </div>{foto && <div className="de-historia-foto" aria-hidden="true"><img key={foto.id} src={`/api/obras/${foto.id}/paginas/1/vista.jpg?l=${Math.min(1, foto.listas)}`} alt="" draggable={false} /></div>}</section>
    <Mangas lista={orden} vista={numerada ? "volumenes" : "portadas"} elegidos={elegidos} setElegidos={setElegidos} relleno={<Hueco r={r} para={{ ...para, ...(autor !== SIN_AUTOR ? { autor: nombreDe(c, autor) } : {}) }} titulo={sigue}><span>ZIP, CBZ o imágenes</span></Hueco>} />
    {otras.length > 0 && <section className="al-lado"><h2>Más de {nombreDe(c, autor)}</h2><UnaRepisa series={otras} ancho={52} alto={172} /></section>}
  </>;
}

/** Para llenar un estante nuevo con mangas que ya están en el librero. */
function DialogoTraer({ etiqueta, libros, cerrar }: { etiqueta: { id: string; nombre: string; clase: Clase }; libros: Resumen[]; cerrar: () => void }) {
  const [van, setVan] = useState<ReadonlySet<string>>(new Set()), [busca, setBusca] = useState(""), etiquetar = useEtiquetar(), c = usar(catalogo), b = llano(busca.trim());
  const lista = libros.filter(o => !o.espera && (!b || llano(o.nombre).includes(b))).sort(porNombre), pasar = (id: string) => setVan(v => { const n = new Set(v); if (!n.delete(id)) n.add(id); return n; });
  const traerlos = async () => {
    cerrar();
    const ids = [...van], antes = etiqueta.clase === "autor" ? [...new Set(libros.filter(o => van.has(o.id)).flatMap(o => autoresDe(c, o)))].filter(k => k !== SIN_AUTOR) : [];
    await etiquetar(ids, { poner: [etiqueta.id], quitar: antes });
  };
  return <Cajon titulo={`Traer a «${etiqueta.nombre}»`} cerrar={cerrar} clase="etiquetas">
    {libros.length > 8 && <label className="buscador"><Icono de="lupa" /><input type="search" autoFocus value={busca} placeholder="Buscar entre tus mangas" aria-label="Buscar entre tus mangas" onChange={e => setBusca(e.target.value)} /></label>}
    <ul className="traer">{lista.map(o => <li key={o.id}><label><input type="checkbox" checked={van.has(o.id)} onChange={() => pasar(o.id)} /><img src={mini(o)} alt="" loading="lazy" draggable={false} /><span><b>{o.nombre}</b><small>{etiqueta.clase === "autor" ? autoresDe(c, o).map(k => nombreDe(c, k)).join(", ") : nombreDe(c, historiaDe(c, o)) || "Sin historia"}</small></span></label></li>)}</ul>
    <div className="pie"><button className="boton" onClick={cerrar}>Cancelar</button><button className="boton fuerte" disabled={!van.size} onClick={traerlos}>{van.size > 1 ? `Traer ${van.size}` : "Traer"}</button></div>
  </Cajon>;
}
