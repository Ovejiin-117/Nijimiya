import { useEffect, useId, useRef, useState } from "react";
import { api, intentar, preguntar, usar } from "./api";
import { irA } from "./App";
import { catalogo, cola as datoCola, mismo, paginas, pedirCola } from "./biblioteca";
import { envio, faltaron, traducir } from "./enviar";
import { ListaDe } from "./Etiquetas";
import { Hueco } from "./Hueco";
import { Icono } from "./Icono";
import { ajustesElegidos, ComoLosQuieres } from "./Opciones";
import type { Recibir } from "./recibir";
import type { Borrador, Clase, EstadoCola } from "./tipos";

/* Lo que se escribe se guarda en orden, y «Traducir» espera a que termine de guardarse. */
let guardando: Promise<unknown> = Promise.resolve();
type Datos = Partial<Record<"nombre" | "autor" | "historia", string>>;
const guardar = (ids: string[], datos: Datos) => guardando = guardando.then(() => intentar(async () => datoCola.poner(await api<EstadoCola>("/cola", { method: "PATCH", json: { ids, ...datos } }))));
const propuesta = (b: Borrador): Datos => ({ ...(!b.autor && b.propone.autor ? { autor: b.propone.autor } : {}), ...(!b.historia && b.propone.historia ? { historia: b.propone.historia } : {}) });
const propone = (b: Borrador) => !b.error && Object.keys(propuesta(b)).length > 0;

/** Lo que se acaba de agregar: de quién es cada uno y cómo se traduce. Nada empieza hasta pulsar «Traducir». */
export function Agregar({ cola, r }: { cola: EstadoCola; r: Recibir }) {
  const llegando = usar(envio), fuera = usar(faltaron), [entrando, setEntrando] = useState(false), [ultimo, setUltimo] = useState("");
  const lista = cola.borradores, buenos = lista.filter(b => !b.error).length, porLlegar = llegando ? llegando.total - llegando.hechos : 0, van = buenos + porLlegar;
  const enFila = cola.mangas.filter(m => m.estado !== "lista" && m.estado !== "mal").at(-1), conPropuesta = lista.filter(propone);
  const empezar = () => intentar(async () => {
    setEntrando(true);
    try { await guardando; await traducir(ajustesElegidos()); irA("cola"); } finally { setEntrando(false); }
  });
  const vaciar = () => intentar(async () => { if (await preguntar(`¿Quitar los ${lista.length} de esta lista? Tus archivos no se borran.`, "Quitar")) await pedirCola("/borradores", "DELETE"); });

  return <main className="agregar">
    <section className="agregar-lista" aria-label="Mangas nuevos">
      {!lista.length && !llegando ? <>
        <h1>Agregar mangas</h1><p className="explica">Cada ZIP o CBZ es un manga. También puedes soltar imágenes o carpetas.</p>
        <div className="agregar-vacio"><Hueco r={r} clase="grandote" t={76} titulo="Suéltalos aquí"><span className="grande fuerte">Elegir archivos</span></Hueco></div><div className="tabla" aria-hidden="true" /></>
      : <>
        <header><div><h1>{van === 1 ? "1 manga nuevo" : `${van} mangas nuevos`}</h1><p>Escribe de quién {van === 1 ? "es" : "es cada uno"}, ahora o después.</p></div>{lista.length > 1 && !llegando && <button className="medio" onClick={vaciar}>Quitar todos</button>}</header>
        {llegando && <p className="agregando" role="status"><i className="giro" aria-hidden="true" /><span>Agregando {llegando.hechos + 1} de {llegando.total}<small>{llegando.nombre}</small></span></p>}
        {conPropuesta.length > 1 && <div className="propuesta"><p>Los archivos de {conPropuesta.length} dicen de quién son o de qué historia.</p><button className="medio" onClick={() => conPropuesta.forEach(b => guardar([b.id], propuesta(b)))}>Usar lo que dicen</button></div>}
        <ul>{lista.map(b => <Llega key={b.id} b={b} alPoner={() => setUltimo(b.id)} otros={ultimo === b.id && b.autor ? lista.filter(x => x.id !== b.id && !x.autor && !x.error) : []} />)}</ul>
        <button className="agregar-mas" data-suelta="" onClick={() => r.elegir()}><Icono de="mas" t={24} />Soltar o elegir más archivos</button></>}
      {[r.error, fuera].map(e => e && <p key={e} className="nota-cola mal" role="alert">{e}</p>)}
    </section>
    <section className="agregar-como" aria-label="Cómo se traducen">
      <ComoLosQuieres />
      <div><p>{!van ? "Primero agrega un manga." : cola.pausada && enFila ? "La cola está en pausa: empiezan cuando la continúes." : enFila ? `Entran a la cola después de «${enFila.nombre}».` : van === 1 ? "Te aviso cuando esté listo." : "Se traducen solos, uno tras otro."}</p>
        <button className="grande vivo" disabled={!van || entrando} onClick={empezar}>{van > 1 ? `Traducir los ${van}` : "Traducir"}</button></div>
    </section>
    <ListaDe id="l-autor" clase="autor" /><ListaDe id="l-serie" clase="serie" />
  </main>;
}

const seQuedan = ({ ignoradas: n, paginas: p }: Borrador) => p === 9999 ? `Solo caben 9,999 páginas en un manga: ${n === 1 ? "1 imagen se queda" : `${n} imágenes se quedan`} fuera.`
  : n === 1 ? "1 imagen pesa más de 80 MB y se queda fuera." : `${n} imágenes pesan más de 80 MB y se quedan fuera.`;

/** Un manga recién llegado, en su repisa, con su autor y su historia para escribirlos ahí mismo. */
function Llega({ b, otros, alPoner }: { b: Borrador; otros: Borrador[]; alPoner: () => void }) {
  const p = propuesta(b), dicen = Object.values(p), quitar = <button className="redondo" aria-label={`Quitar ${b.nombre}`} title="Quitar de la lista" onClick={() => pedirCola(`/${b.id}`, "DELETE")}><Icono de="equis" /></button>;
  return <li><div className="llega">
    {b.error ? <span className="llega-mini mal" aria-hidden="true">!</span> : <img className="llega-mini" src={`/api/cola/${b.id}/mini.jpg`} alt="" loading="lazy" draggable={false} />}
    {b.error ? <div><div className="llega-nombre"><b title={b.nombre}>{b.nombre}</b>{quitar}</div><p className="nota-cola mal">{b.error}</p></div> : <div>
      <div className="llega-nombre"><Dato_ clase="titulo" valor={b.nombre} etiqueta="Nombre" maximo={120} obligatorio al={nombre => guardar([b.id], { nombre })} /><small>{paginas(b.paginas)}</small>{quitar}</div>
      <div className="llega-datos">
        <Dato_ valor={b.autor} etiqueta="Autor" sin="Sin autor" clase="autor" maximo={200} al={autor => { guardar([b.id], { autor }); alPoner(); }} />
        <Dato_ valor={b.historia} etiqueta="Historia" sin="Sin historia" clase="serie" maximo={100} al={historia => guardar([b.id], { historia })} /></div>
      {b.ignoradas > 0 && <p className="nota-cola mal">{seQuedan(b)}</p>}
      {dicen.length > 0 && <div className="llega-dice"><span>El archivo dice {dicen.map(d => `«${d}»`).join(" y ")}.</span><button className="medio" onClick={() => { guardar([b.id], p); if (p.autor) alPoner(); }}>{dicen.length > 1 ? "Usarlos" : p.autor ? "Usarlo de autor" : "Usarlo de historia"}</button></div>}
      {otros.length > 0 && <div className="llega-dice"><button className="medio" onClick={() => guardar(otros.map(x => x.id), { autor: b.autor })}>Poner «{b.autor}» también {otros.length === 1 ? "al otro que no tiene autor" : `a los otros ${otros.length} sin autor`}</button></div>}
    </div>}
  </div><div className="tabla delgada" aria-hidden="true" /></li>;
}

/** Un renglón que se guarda al salir de él o con Entrar. Mientras se escribe, lo que llegue del servidor no lo borra. */
function Dato_({ valor, etiqueta, sin, clase, maximo, obligatorio, al }: { valor: string; etiqueta: string; sin?: string; clase: "titulo" | Clase; maximo: number; obligatorio?: boolean; al: (v: string) => void }) {
  const c = usar(catalogo), id = useId(), caja = useRef<HTMLInputElement>(null), [texto, setTexto] = useState(valor), titulo = clase === "titulo";
  useEffect(() => { if (document.activeElement !== caja.current) setTexto(valor); }, [valor]);
  const nuevo = !titulo && texto.trim() && texto.split(clase === "autor" ? "," : "\n").some(n => n.trim() && !c.etiquetas.some(e => e.clase === clase && mismo(e, n.trim())));
  const salir = () => { const t = texto.replace(/\s+/g, " ").trim(); if (obligatorio && !t) return setTexto(valor); setTexto(t); if (t !== valor) al(t); };
  return <div className={titulo ? "dato titulo" : "dato"}>{!titulo && <label htmlFor={id}>{etiqueta}{nuevo && <em>{clase === "autor" ? "Nuevo" : "Nueva"}</em>}</label>}
    <input ref={caja} id={id} value={texto} maxLength={maximo} placeholder={sin} aria-label={titulo ? etiqueta : undefined} title={clase === "autor" ? "Si son varios, sepáralos con comas" : undefined} list={titulo ? undefined : `l-${clase}`} autoComplete="off" spellCheck={false}
      onChange={e => setTexto(e.target.value)} onBlur={salir} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setTexto(valor); }} /></div>;
}
