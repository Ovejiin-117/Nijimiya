import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { usar } from "./api";
import { Agregar } from "./Agregar";
import { irA } from "./App";
import { catalogo, CLASES, faltanDe, historiaDe, lectura, leerClave, llano, paginas, partesDe, porNombre, useBiblioteca, useLibros } from "./biblioteca";
import { Chip, decirla } from "./Chip";
import { abridor, Librero, Estante, lugarDe } from "./Carpetas";
import { Cola } from "./Cola";
import { envio } from "./enviar";
import { buscarCon, dejarDeBuscar, filtrar, filtro, leerPedido, ORDENES, quitarFiltros, type Filtro, type Orden, type Vista } from "./filtro";
import { Hueco } from "./Hueco";
import { Icono, type NombreIcono } from "./Icono";
import { claseDe, Indice } from "./Indice";
import { Lado } from "./Lado";
import { Mangas, type Elegidos } from "./Mangas";
import { Mas } from "./Mas";
import { Barra } from "./Portada";
import { useRecibir, type Recibir } from "./recibir";
import { color, COLORES, ponerColor } from "./tema";
import type { Leido, Resumen } from "./tipos";
import { Tapa } from "./Tomo";

const LECTURAS: [Filtro["lectura"], string][] = [["todos", "Todos"], ["nuevo", "Sin leer"], ["leyendo", "Leyendo"], ["leido", "Leídos"]];

/** El inicio, los estantes, los índices, la cola y agregar: comparten el menú, y en todas se pueden soltar archivos. */
export function Inicio({ ruta, vuelta, avisos, bateria, leido }: { ruta: string; vuelta: number; avisos: ReactNode; bateria: boolean; leido: Leido }) {
  const clase = claseDe(ruta), lugar = lugarDe(ruta), enCola = ruta === "cola", agregando = ruta === "agregar", enInicio = !(enCola || agregando || clase || lugar);
  const { obras, cola, fallo } = useBiblioteca(vuelta), libros = useLibros(), r = useRecibir(), enviando = usar(envio);
  const listo = obras && cola;
  useEffect(() => { scrollTo(0, 0); }, [ruta]);
  return <div className={r.encima ? "principal encima" : "principal"}>
    <Lado aqui={enCola ? "cola" : agregando ? "agregar" : clase ?? (lugar ? lugar.historia ? "serie" : "autor" : "")} fuera={!enInicio} dentro={lugar?.autor} cola={cola} />
    <div className="cuerpo">
      {avisos}
      {fallo && <p className="aviso apagado" role="alert"><b>No se pudieron abrir tus mangas.</b> Nijimiya lo está intentando de nuevo.</p>}
      {listo && (agregando ? <Agregar cola={cola} r={r} /> : <main className="pared">
        {enCola ? <Cola cola={cola} bateria={bateria} r={r} /> : clase ? <Indice key={clase} clase={clase} libros={libros} r={r} /> : lugar ? <Estante key={ruta} {...lugar} libros={libros} r={r} />
          : !libros.length && !enviando && !cola.borradores.length ? <Vacio r={r} /> : <Biblioteca obras={obras} libros={libros} leido={leido} r={r} />}
      </main>)}
    </div>
    <input ref={r.entrada} type="file" multiple hidden accept="image/*,.zip,.cbz" onChange={e => { r.elegidos(e.target.files); e.target.value = ""; }} />
    {r.encima && <div className="velo-soltar" aria-hidden="true"><b>¡Suéltalos!</b></div>}
  </div>;
}

/** Recién instalado no hay nada, y así se dice: todo lo que haya lo pone la persona. */
function Vacio({ r }: { r: Recibir }) {
  return <div className="vacio">
    <div className="vacio-estante"><Hueco r={r} clase="grandote" t={76} titulo="Suelta aquí tu primer manga"><span>Imágenes, ZIP o CBZ.<br />Uno o cien a la vez.</span></Hueco>
      <div><h1>Tu librero<br />está vacío</h1><p>Todo lo que haya aquí lo vas a poner tú: los mangas, sus autores, sus historias y las etiquetas que inventes.</p>
        <button className="grande vivo" onClick={() => r.elegir()}><Icono de="mas" />Elegir archivos</button></div></div>
    <div className="tabla" aria-hidden="true" />
  </div>;
}

/* ---------- lo que se está leyendo ---------- */
/** El que estás leyendo, a la mano, y otros dos para después. */
function ParaLeer({ obras }: { obras: Resumen[] }) {
  const c = usar(catalogo);
  const [o, otros] = useMemo(() => {
    const listas = obras.filter(o => o.listas > 0), ultimos = [...listas].sort((a, b) => (b.leida_en ?? 0) - (a.leida_en ?? 0));
    const de = (x: Resumen) => historiaDe(c, x) || partesDe(x.nombre).titulo, sinLeer = listas.filter(x => lectura(x) === "nuevo"), porDonde = new Map<string, Resumen>();
    for (const x of [...sinLeer].sort(porNombre)) if (!porDonde.has(de(x))) porDonde.set(de(x), x);      // cada historia se empieza por el primero que falta leer
    const nuevos = [...new Set([...sinLeer.map(x => porDonde.get(de(x))!), ...sinLeer])], o = ultimos.find(o => lectura(o) === "leyendo") ?? nuevos[0] ?? listas[0] ?? obras[0];
    const siguen = [...nuevos, ...ultimos.filter(x => lectura(x) === "leyendo")].filter(x => x !== o), historias = new Set(o ? [de(o)] : []);
    const variados = siguen.filter(x => { const h = de(x), si = !historias.has(h); historias.add(h); return si; });      // mejor de historias distintas
    return [o, [...new Set([...variados, ...siguen])].slice(0, 2)] as const;
  }, [obras, c]);
  if (!o) return null;
  const listos = obras.filter(x => x.listas === x.paginas), primero = listos.length === 1 && listos[0] === o && !o.leida, estado = lectura(o), leyendo = estado === "leyendo", titulo = leerClave(c, historiaDe(c, o))?.texto ?? partesDe(o.nombre).titulo;
  const resto = llano(o.nombre).startsWith(llano(titulo)) ? o.nombre.slice(titulo.length).replace(/^[\s,\-–:·]+/, "") : "", grande = primero ? "Tu primer manga está listo" : resto ? titulo : o.nombre;
  const quedan = Math.max(1, Math.round((o.paginas - (o.leida ?? 0)) * (Number(localStorage.getItem("nijimiya.ritmo")) || 15) / 60)), otrosVan = obras.filter(faltanDe).length;
  const dice = leyendo ? `página ${o.leida} de ${o.paginas}. ${quedan === 1 ? "Te queda cerca de 1 minuto." : `Te quedan unos ${quedan} minutos.`}` : !o.listas ? faltanDe(o) ? "se está traduciendo." : "no se pudo traducir." : `${faltanDe(o) ? `${o.listas} de ${o.paginas} páginas listas` : paginas(o.paginas)}.`;
  const antes = primero ? o.nombre : /^\d+$/.test(resto) ? `Vol. ${Number(resto)}` : resto, frase = antes ? `${antes}, ${dice}` : dice[0].toUpperCase() + dice.slice(1);
  const porLeer = obras.filter(x => x.listas && lectura(x) === "nuevo"), sorprender = () => { const l = porLeer.length ? porLeer : obras.filter(x => x.listas); irA(`${l[Math.floor(Math.random() * l.length)].id}/leer${porLeer.length ? "" : "/1"}`); };
  return <section className="para-leer" aria-label="Para leer">
    <div className="para-leer-libros"><Tapa o={o} ancho={primero ? 226 : 190} conFaja={!o.listas} />
      <div className="para-leer-texto"><h1 className={grande.length > 26 ? "largo" : undefined} title={o.nombre}>{grande}</h1><p>{frase}{primero && otrosVan > 0 && ` ${otrosVan === 1 ? "El otro se está traduciendo." : `Los otros ${otrosVan} se están traduciendo.`}`}</p>
        {leyendo && <Barra parte={o.leida! / o.paginas} />}
        <div className="fila"><a className="grande vivo" href={`#${o.id}${o.listas ? `/leer${estado === "leido" ? "/1" : ""}` : ""}`}><Icono de="libro" />{!o.listas ? "Ver cómo va" : leyendo ? "Seguir leyendo" : estado === "nuevo" ? "Empezar a leer" : "Leer otra vez"}</a>
          {obras.filter(x => x.listas).length > 1 && <button className="grande" title={porLeer.length ? "Abre al azar uno que no has leído" : "Abre uno al azar"} onClick={sorprender}><Icono de="dado" />Sorpréndeme</button>}</div></div>
      {otros.length > 0 && <div className="para-leer-otros">{otros.map(x => <Tapa key={x.id} o={x} ancho={132} />)}</div>}</div>
    <div className="tabla" aria-hidden="true" />
  </section>;
}

/* ---------- la biblioteca ---------- */
const MAS_USADAS = 12, VISTAS: [string, NombreIcono, string][] = [["lomos", "lomos", "De lomo, por autor"], ["portadas", "cuadros", "Con sus portadas"], ["fichas", "renglones", "Con todos sus datos"]];

function Biblioteca({ obras, libros, leido, r }: { obras: Resumen[]; libros: Resumen[]; leido: Leido; r: Recibir }) {
  const f = useDeferredValue(usar(filtro)), c = usar(catalogo);      // con cientos de mangas, escribir no espera a que se dibujen
  const [elegidos, setElegidos] = useState<Elegidos>(null), [verTodas, setVerTodas] = useState(false);
  const con = f.con.filter(k => leerClave(c, k)), sin = f.sin.filter(k => leerClave(c, k));
  const pedido = leerPedido(f.texto), busca = pedido.sin || pedido.antes ? "" : llano(pedido.busca);      // «-gore» y «autor:» eligen una sugerencia

  const visibles = useMemo(() => {
    const nombreDe = (k: string) => llano(leerClave(c, k)?.texto ?? "");
    const v = libros.filter(o => (f.lectura === "todos" || (o.listas > 0 && lectura(o) === f.lectura)) && con.every(k => o.etiquetas?.includes(k)) && !sin.some(k => o.etiquetas?.includes(k))
      && (!busca || llano(o.nombre).includes(busca) || o.etiquetas?.some(k => nombreDe(k).includes(busca))));
    if (f.orden === "nombre") v.sort(porNombre);
    if (f.orden === "nuevos") v.sort((a, b) => +!!a.espera - +!!b.espera || b.creada - a.creada);
    return v;
  }, [libros, c, f, busca]);

  // solo las etiquetas que tienen los mangas a la vista: ninguna combinación deja la lista vacía
  const usadas = useMemo(() => {
    const n = new Map<string, number>();
    for (const o of visibles) for (const k of o.etiquetas ?? []) n.set(k, (n.get(k) ?? 0) + 1);
    return [...n].filter(([k]) => !con.includes(k)).map(([k, cuantos]) => ({ p: leerClave(c, k)!, cuantos })).filter(x => x.p?.etiqueta.clase === "etiqueta")
      .sort((a, b) => b.cuantos - a.cuantos || a.p.texto.localeCompare(b.p.texto, "es"));
  }, [visibles, c, f.con]);

  const buscando = !!busca || con.length + sin.length > 0, hayFiltro = buscando || f.lectura !== "todos", vista = f.lomos && !elegidos ? "lomos" : f.vista;
  const abrir = abridor(obras, 0), ver = (k: string) => k === "lomos" ? (setElegidos(null), filtrar({ lomos: true })) : filtrar({ lomos: false, vista: k as Vista });
  const mas = <Hueco r={r} titulo="Suelta aquí más mangas" />;
  return <>
    {!buscando && <ParaLeer obras={obras} />}
    <div className="cabecera">
      <h2>{buscando ? visibles.length === 1 ? "1 manga" : `${visibles.length} mangas` : "Tus mangas"}</h2>
      <div className="pildoras" role="radiogroup" aria-label="Mostrar">{LECTURAS.map(([k, t]) => <button key={k} role="radio" aria-checked={f.lectura === k} onClick={() => filtrar({ lectura: k })}>{t}</button>)}</div>
      <div className="acciones">
        <select aria-label="Orden" value={f.orden} onChange={e => filtrar({ orden: e.target.value as Orden })}>{ORDENES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <div className="vistas" role="radiogroup" aria-label="Ver como">{VISTAS.map(([k, i, t]) => <button key={k} role="radio" aria-checked={vista === k} title={t} aria-label={t} onClick={() => ver(k)}><Icono de={i} /></button>)}</div>
        <Mas etiqueta="Más opciones" clase="cuadro" acciones={[
          { icono: "listo", texto: "Elegir varios", al: () => { if (f.lomos) filtrar({ lomos: false, vista: "portadas" }); setElegidos(new Set()); } },
          abrir && { icono: "carpeta", texto: "Abrir carpeta en Windows", al: abrir },
        ]} />
      </div>
    </div>
    {con.length + sin.length > 0 && <div className="buscadas" role="group" aria-label="Lo que buscas">{[...con, ...sin].map(k => { const p = leerClave(c, k)!, fuera = sin.includes(k); return <span key={k} className={fuera ? "buscada fuera" : "buscada"}>
      <button title={fuera ? "Cambiar a: que la tengan" : "Cambiar a: que no la tengan"} aria-label={`${fuera ? "Sin" : "Con"} ${decirla(p)}. Cambiar`} onClick={() => buscarCon(k, !fuera)}>{fuera ? "Sin" : "Con"}</button>
      <span>{p.etiqueta.clase !== "etiqueta" && <small>{CLASES[p.etiqueta.clase].una.toLowerCase()} </small>}<b>{p.texto}</b>{p.signo && <em>{p.signo}</em>}</span>
      <button aria-label={`Quitar ${decirla(p)} de la búsqueda`} onClick={() => dejarDeBuscar(k)}><Icono de="equis" t={16} /></button></span>; })}</div>}
    {(buscando || vista !== "lomos") && usadas.length > 0 && <div className="chips filtros" role="group" aria-label="Filtrar por etiqueta">
      {(verTodas ? usadas : usadas.slice(0, MAS_USADAS)).map(({ p, cuantos }) => <Chip key={p.clave} p={p} al={() => buscarCon(p.clave)}><small>{cuantos}</small></Chip>)}
      {usadas.length > MAS_USADAS && <button className="chip vacia" aria-expanded={verTodas} onClick={() => setVerTodas(!verTodas)}>{verTodas ? "Ver menos" : `Ver las otras ${usadas.length - MAS_USADAS}`}</button>}
    </div>}
    {hayFiltro && <p className="cuantos" role="status">{visibles.length === 1 ? "1 manga" : `${visibles.length} mangas`} de {libros.length}<button onClick={quitarFiltros}>Quitar filtros</button></p>}
    {!visibles.length && libros.length > 0 ? <p className="nada">Ningún manga coincide con lo que buscas.</p>
      : vista === "lomos" ? <Librero libros={visibles} orden={f.orden} relleno={hayFiltro ? undefined : mas} />
      : <Mangas lista={visibles} vista={vista} elegidos={elegidos} setElegidos={setElegidos} relleno={hayFiltro ? undefined : mas} />}
    {!buscando && <Pie leido={leido} />}
  </>;
}

/** Lo de abajo del inicio: lo que llevas leído en el mes y el color de Nijimiya. */
function Pie({ leido }: { leido: Leido }) {
  const c = usar(color), mes = new Date().toLocaleDateString("es", { month: "long" });
  return <footer className="pie-inicio">
    <p>{leido.paginas > 0 ? <>En {mes} llevas <b>{paginas(leido.paginas)}</b> {leido.paginas === 1 ? "leída" : "leídas"}{leido.mangas > 0 && <> y <b>{leido.mangas === 1 ? "1 manga terminado" : `${leido.mangas} mangas terminados`}</b></>}.</> : "Aquí verás cuánto llevas leído en el mes."}</p>
    <div role="radiogroup" aria-label="Color de Nijimiya"><span aria-hidden="true">Color de los detalles</span>{COLORES.map(([k, t]) => <button key={k} role="radio" aria-checked={c === k} aria-label={t} title={t} className="color" data-color={k} onClick={() => ponerColor(k)} />)}</div>
  </footer>;
}

