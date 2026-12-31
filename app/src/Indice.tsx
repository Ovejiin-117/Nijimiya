import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api, brindis, intentar, mensaje, usar } from "./api";
import { irA } from "./App";
import { autoresDe, catalogo, CLASES, clavesDe, leerClave, llano, porNombre, seriesDe, SIN_AUTOR, traer, useConteo, useEtiquetar, type Contada } from "./biblioteca";
import { arrastra, useDestino } from "./arrastre";
import { nombreDe, porAutor, type DeAutor } from "./Carpetas";
import { DialogoFicha, DialogoSeccion, ListaDe, type Editable } from "./Etiquetas";
import { verTodo } from "./filtro";
import { Icono } from "./Icono";
import { letraDe } from "./Lomo";
import { mini, numeroDe } from "./biblioteca";
import type { Recibir } from "./recibir";
import { Repisas, type Monton } from "./Repisas";
import type { Catalogo, Clase, Etiqueta, Resumen } from "./tipos";
import { Tapa } from "./Tomo";
import { useTono } from "./tono";

type Forma = "seccion" | "az" | "mas";
export const claseDe = (ruta: string) => (ruta.match(/^indice\/([a-z]+)$/)?.[1] ?? "") in CLASES ? ruta.slice(7) as Clase : null;
const alfabetico = (x: Contada, y: Contada) => porNombre({ nombre: x.p.texto }, { nombre: y.p.texto });
const enMangas = (n: number) => n === 1 ? "1 manga" : n ? `${n} mangas` : "Sin mangas";

/** Crea uno con solo escribir su nombre. */
async function crear(clase: Clase, nombre: string, mas: object = {}) {
  const r = await api<Catalogo & { nueva: string }>("/etiquetas", { method: "POST", json: { nombre, clase, ...mas } });
  catalogo.poner(r);
  return r.nueva;
}
/** El texto de un formulario de un solo renglón. */
const texto = (e: FormEvent<HTMLFormElement>, k = "nombre") => String(new FormData(e.currentTarget).get(k) ?? "").trim();

/** Todos los autores, las historias o las etiquetas. */
export function Indice({ clase, libros, r }: { clase: Clase; libros: Resumen[]; r: Recibir }) {
  const c = usar(catalogo), hay = c.etiquetas.some(e => e.clase === clase), [editando, setEditando] = useState<Editable | null>(null);
  const Vista = clase === "autor" ? Autores : clase === "serie" ? Historias : LasEtiquetas;
  return <><Vista c={c} libros={libros} hay={hay} editar={setEditando} r={r} />
    {editando && <DialogoFicha que={editando} cerrar={() => setEditando(null)} creada={clase === "etiqueta" ? undefined : e => irA(clase === "autor" ? `autor/${e.id}` : `historia/${e.id}`)} />}</>;
}
interface DeIndice { c: Catalogo; libros: Resumen[]; hay: boolean; editar: (e: Editable) => void; r: Recibir }

function Cabecera({ clase, forma, setForma, formas, busca, setBusca, cambiando, setCambiando, nueva, vacia }: { clase: Clase; forma: Forma; setForma: (f: Forma) => void; formas: [Forma, string][]; busca: string; setBusca: (s: string) => void; cambiando: boolean; setCambiando: (s: boolean) => void; nueva: () => void; vacia: boolean }) {
  const n = CLASES[clase], muchas = usar(catalogo).etiquetas.filter(e => e.clase === clase).length;
  return <><div className="cabecera de-indice"><h1>{n.varias}</h1>
    {!vacia && muchas > 1 && <div className="pildoras" role="radiogroup" aria-label="Ordenar">{formas.map(([k, t]) => <button key={k} role="radio" aria-checked={forma === k} onClick={() => setForma(k)}>{t}</button>)}</div>}
    {!vacia && <div className="acciones">
      {muchas > 8 && <label className="buscador"><Icono de="lupa" /><input type="search" value={busca} placeholder={`Buscar en ${n.varias.toLowerCase()}`} aria-label={`Buscar en ${n.varias.toLowerCase()}`} onChange={e => setBusca(e.target.value)} /></label>}
      <button className="medio" aria-pressed={cambiando} onClick={() => setCambiando(!cambiando)}><Icono de={cambiando ? "listo" : "lapiz"} t={18} />{cambiando ? "Terminar" : "Editar"}</button>
      <button className="medio vivo" onClick={nueva}><Icono de="mas" t={18} />{n.nueva}</button></div>}</div>
    {cambiando && <p className="cuantos" role="status">Pulsa {n.el} que quieras cambiar o eliminar.</p>}</>;
}

/* ---------- autores: un mueble con una casilla para cada uno ---------- */
function Autores({ c, libros, hay, editar }: DeIndice) {
  const [forma, setForma] = useState<Forma>("az"), [busca, setBusca] = useState(""), [cambiando, setCambiando] = useState(false), b = llano(busca.trim());
  const todos = useMemo(() => {
    const con = porAutor(c, libros), sin: DeAutor[] = c.etiquetas.filter(e => e.clase === "autor" && !con.some(a => a.id === e.id)).map(e => ({ id: e.id, nombre: e.nombre, mangas: [] }));
    return [...con, ...sin].sort((x, y) => +(x.id === SIN_AUTOR) - +(y.id === SIN_AUTOR) || (forma === "mas" ? y.mangas.length - x.mangas.length : 0) || porNombre(x, y));
  }, [c, libros, forma]), ver = todos.filter(a => llano(a.nombre).includes(b));
  const mueble = useRef<HTMLDivElement>(null), [columnas, setColumnas] = useState(3), casillas = Math.max(b ? 0 : 6, ver.length + (b ? 0 : 1)), faltan = Math.ceil(casillas / columnas) * columnas - ver.length - (b ? 0 : 1);      // el mueble siempre queda completo
  useLayoutEffect(() => {
    const medir = () => setColumnas(Math.max(1, getComputedStyle(mueble.current!).gridTemplateColumns.split(" ").length)), o = new ResizeObserver(medir);
    o.observe(mueble.current!); medir();
    return () => o.disconnect();
  }, []);
  return <>
    <Cabecera clase="autor" {...{ forma, setForma, busca, setBusca, cambiando, setCambiando }} formas={[["az", "De la A a la Z"], ["mas", "Con más mangas"]]} vacia={!hay} nueva={() => editar({ clase: "autor" })} />
    {!hay && <p className="explica">Cada autor tiene su casilla, y las casillas las creas tú.</p>}
    <div className="mueble" ref={mueble}>
      {ver.map(a => <Casilla key={a.id} a={a} c={c} libros={libros} editar={cambiando && a.id !== SIN_AUTOR ? () => editar({ clase: "autor", etiqueta: leerClave(c, a.id)!.etiqueta }) : undefined} />)}
      {!b && <NuevaCasilla primera={!hay} />}
      {Array.from({ length: faltan }, (_, i) => <div key={i} className="casilla-mueble libre" aria-hidden="true" />)}
    </div>
    {b && !ver.length && <p className="nada">Nada coincide con lo que buscas.</p>}
    <p className="explica">{hay ? "Para cambiar un manga de autor, arrástralo a otra casilla." : "También puedes escribir el autor al agregar un manga, y su casilla aparece aquí."}</p>
  </>;
}

const CABEN = 9;
function Casilla({ a, c, libros, editar }: { a: DeAutor; c: Catalogo; libros: Resumen[]; editar?: () => void }) {
  const etiquetar = useEtiquetar(), series = useMemo(() => seriesDe(c, [...a.mangas].sort(porNombre)), [c, a.mangas]), van = series.flatMap(s => s.mangas.map(o => ({ o, s }))).sort((x, y) => +!!x.o.espera - +!!y.o.espera), frente = van[0]?.o;
  const [encima, suelta] = useDestino("manga", id => {
    const o = libros.find(x => x.id === id), antes = o ? autoresDe(c, o).filter(k => k !== SIN_AUTOR) : [];
    if (!o || antes.includes(a.id) || (a.id === SIN_AUTOR && !antes.length)) return;
    etiquetar([id], { poner: a.id === SIN_AUTOR ? [] : [a.id], quitar: antes }).then(bien => bien && brindis(a.id === SIN_AUTOR ? `«${o.nombre}» quedó sin autor.` : `«${o.nombre}» ahora es de ${a.nombre}.`));
  });
  return <div className={encima ? "casilla-mueble encima" : "casilla-mueble"} {...suelta}>
    <a href={`#autor/${a.id}`} draggable={false} aria-label={`${a.nombre}. ${enMangas(a.mangas.length)}`}>
      <span className="casilla-libros">{frente && <span className="casilla-frente" title={frente.nombre} {...(frente.espera ? {} : arrastra("manga", frente.id))}><img src={mini(frente)} alt="" loading="lazy" draggable={false} className={frente.espera ? "gris" : undefined} /></span>}
        {van.slice(1, CABEN).map(({ o, s }) => <LomoMudo key={o.id} o={o} guia={s.mangas.find(x => !x.espera) ?? o} nombre={s.nombre} />)}{!van.length && <span className="casilla-nada">Todavía sin mangas</span>}</span>
      <span className="casilla-letrero"><b title={a.nombre}>{a.nombre}</b><small>{enMangas(a.mangas.length)}</small></span></a>
    {editar && <button className="casilla-tapa" aria-label={`Cambiar ${a.nombre}`} onClick={editar}><span className="cuadro"><Icono de="lapiz" /></span></button>}
  </div>;
}
function LomoMudo({ o, guia, nombre }: { o: Resumen; guia: Resumen; nombre: string }) {
  const tono = useTono(guia.espera ? undefined : guia.id, nombre), n = numeroDe(o.nombre), alto = 82 + [...nombre].reduce((s, l) => s + l.codePointAt(0)!, 0) % 4 * 4;
  return <span className={`lomo-mudo${o.espera || !o.listas ? " gris" : ""}`} title={o.nombre} style={{ ...tono, height: `${alto}%` }} {...(o.espera ? {} : arrastra("manga", o.id))}>{n}</span>;
}
function NuevaCasilla({ primera }: { primera: boolean }) {
  const [abierta, setAbierta] = useState(primera), [mal, setMal] = useState("");
  const guardar = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const n = texto(e); if (n) crear("autor", n).then(id => irA(`autor/${id}`), x => setMal(mensaje(x))); };
  return <div className="casilla-mueble nueva">{abierta ? <><span className="casilla-idea"><Icono de="persona" t={56} /><b>{primera ? "Tu primer autor" : "Nuevo autor"}</b>{mal && <small className="error" role="alert">{mal}</small>}</span>
    <form onSubmit={guardar}><input name="nombre" autoFocus={!primera} required maxLength={100} placeholder="Escribe su nombre" aria-label="Nombre del autor" autoComplete="off" onChange={() => setMal("")} /><button className="boton fuerte">Crear</button></form></>
    : <button className="casilla-mas" onClick={() => setAbierta(true)}><Icono de="mas" t={34} />Nuevo autor</button>}</div>;
}

/* ---------- historias: lomos grandes ---------- */
function Historias({ c, libros, hay, editar }: DeIndice) {
  const conteo = useConteo(), [forma, setForma] = useState<Forma>("az"), [busca, setBusca] = useState(""), [cambiando, setCambiando] = useState(false), b = llano(busca.trim());
  const todas = useMemo(() => c.etiquetas.filter(e => e.clase === "serie").map((e): Contada => ({ p: leerClave(c, e.id)!, cuantos: conteo.find(x => x.p.clave === e.id)?.cuantos ?? 0 })).sort((x, y) => (forma === "mas" ? y.cuantos - x.cuantos : 0) || alfabetico(x, y)), [c, conteo, forma]);
  const ver = todas.filter(x => llano(x.p.texto).includes(b)), hechos = todas.reduce((s, x) => s + x.cuantos, 0);
  if (!hay) return <PrimeraHistoria />;
  return <>
    <Cabecera clase="serie" {...{ forma, setForma, busca, setBusca, cambiando, setCambiando }} formas={[["az", "De la A a la Z"], ["mas", "Con más mangas"]]} vacia={false} nueva={() => editar({ clase: "serie" })} />
    {ver.length ? <Repisas clase="grandes" junto={0} aparte={7} parejos={[88, 118]} repartidos relleno={b ? undefined : <button className="hueco-libro" onClick={() => editar({ clase: "serie" })}><Icono de="mas" t={30} /><b>Nueva historia</b></button>}
      montones={ver.map((x): Monton => { const mangas = seriesDe(c, libros.filter(o => o.etiquetas?.includes(x.p.clave)))[0]?.mangas ?? [], autores = [...new Set(mangas.flatMap(o => autoresDe(c, o)))], e = x.p.etiqueta, de = mangas.length ? autores.length > 1 ? "Varios autores" : nombreDe(c, autores[0]) : e.autor ? nombreDe(c, e.autor) : "Sin mangas";
        return { clave: e.id, piezas: [{ clave: "lomo", ancho: 108, nodo: <LomoGrande nombre={e.nombre} guia={mangas.find(o => !o.espera)} href={autores.length === 1 ? `autor/${autores[0]}/${e.id}` : `historia/${e.id}`} dice={`${e.nombre}. ${de}, ${enMangas(x.cuantos)}`} editar={cambiando ? () => editar({ clase: "serie", etiqueta: e }) : undefined} /> }],
          letrero: <span className="letrero-historia" aria-hidden="true"><b>{x.cuantos}</b><small title={de}>{de}</small></span> }; })} />
      : <p className="nada">Nada coincide con lo que buscas.</p>}
    <p className="explica">{todas.length === 1 ? "1 historia" : `${todas.length} historias`}, {enMangas(hechos).toLowerCase()}. El número es cuántos volúmenes tienes de cada una.</p>
  </>;
}
function LomoGrande({ nombre, guia, href, dice, editar }: { nombre: string; guia?: Resumen; href: string; dice: string; editar?: () => void }) {
  const tono = useTono(guia?.id, nombre), alto = 404 - [...nombre].reduce((s, l) => s + l.codePointAt(0)!, 0) % 4 * 9, { r, t } = letraDe(nombre, 88, alto - 186, 25);
  return <a className={`lomo-grande${guia ? "" : " sin-tapa"}`} href={`#${href}`} aria-label={editar ? `Cambiar ${nombre}` : dice} title={nombre} style={{ ...tono, height: alto }} draggable={false} onClick={e => { if (editar) { e.preventDefault(); editar(); } }}>
    {guia ? <img src={`/api/obras/${guia.id}/paginas/1/vista.jpg?ancho=300&l=${Math.min(1, guia.listas)}`} alt="" loading="lazy" draggable={false} /> : <span className="lomo-grande-nada"><Icono de="libro" t={30} /></span>}
    <span className="lomo-titulo" style={{ fontSize: Math.max(12, t) }}>{r.map((x, i) => <span key={i}>{x}</span>)}</span>{editar && <span className="cuadro"><Icono de="lapiz" /></span>}</a>;
}
function PrimeraHistoria() {
  const [mal, setMal] = useState("");
  const guardar = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const n = texto(e); if (n) crear("serie", n, { autor: texto(e, "autor") }).then(id => irA(`historia/${id}`), x => setMal(mensaje(x))); };
  return <><div className="cabecera de-indice"><h1>Historias</h1></div><p className="explica">Una historia junta sus volúmenes: el 1, el 2, el 3 y los que sigan.</p>
    <div className="vacio abajo"><div className="vacio-estante primera-historia"><span className="hueco-lomo" aria-hidden="true"><Icono de="mas" t={44} /><b>Tu primera historia</b></span>
      <form className="cajon" onSubmit={guardar}><label>Nombre de la historia<input name="nombre" required maxLength={100} placeholder="Como la quieras llamar" autoComplete="off" onChange={() => setMal("")} /></label><label>Autor, si quieres<input name="autor" maxLength={100} placeholder="Escribe su nombre" list="l-autor-primera" autoComplete="off" /></label><ListaDe id="l-autor-primera" clase="autor" />{mal && <p className="error" role="alert">{mal}</p>}<button className="grande tinta">Crear historia</button></form></div>
      <div className="tabla" aria-hidden="true" /></div>
    <p className="explica">También puedes escribirla al agregar un manga.</p></>;
}

/* ---------- etiquetas: cajoncitos, por sección ---------- */
function LasEtiquetas({ c, libros, hay, editar }: DeIndice) {
  const conteo = useConteo(), [forma, setForma] = useState<Forma>("seccion"), [busca, setBusca] = useState(""), [cambiando, setCambiando] = useState(false), [seccion, setSeccion] = useState<{ antes?: string } | null>(null), b = llano(busca.trim());
  const todas = useMemo(() => c.etiquetas.filter(e => e.clase === "etiqueta").flatMap((e): Contada[] => {      // con variantes, un cajoncito por cada una que se usa
    const usadas = clavesDe(e).flatMap(k => conteo.filter(x => x.p.clave === k));
    return usadas.length ? usadas : [{ p: { ...leerClave(c, clavesDe(e)[0])!, signo: "" }, cuantos: 0 }];
  }).sort((x, y) => (forma === "mas" ? y.cuantos - x.cuantos : 0) || alfabetico(x, y)), [c, conteo, forma]);
  const ver = todas.filter(x => llano(x.p.texto).includes(b)), mayor = [...todas].sort((x, y) => y.cuantos - x.cuantos)[0], tapas = mayor?.cuantos ? libros.filter(o => !o.espera && o.etiquetas?.includes(mayor.p.clave)) : [];
  if (!hay) return <PrimeraEtiqueta />;
  const cajon = (x: Contada) => <Cajoncito key={x.p.clave} x={x} mover={forma === "seccion"} al={cambiando || !x.cuantos ? () => editar({ clase: "etiqueta", etiqueta: x.p.etiqueta }) : () => verTodo(x.p.clave)} editando={cambiando} />;
  const variadas = [...new Map(tapas.map(o => [seriesDe(c, [o])[0].id, o])).values()], muestra = [...variadas, ...tapas.filter(o => !variadas.includes(o))].slice(0, 7);
  return <>
    <Cabecera clase="etiqueta" {...{ forma, setForma, busca, setBusca, cambiando, setCambiando }} formas={[["seccion", "Por sección"], ["az", "De la A a la Z"], ["mas", "Más usadas"]]} vacia={false} nueva={() => editar({ clase: "etiqueta" })} />
    {!b && !cambiando && forma === "seccion" && tapas.length > 2 && <section className="cajon-abierto" aria-label="La más usada"><div aria-hidden="true">{muestra.map(o => <Tapa key={o.id} o={o} ancho={118} conFaja={false} />)}</div>
      <button onClick={() => verTodo(mayor.p.clave)}><b>{mayor.p.texto}{mayor.p.signo && ` ${mayor.p.signo}`}</b><span>{enMangas(mayor.cuantos)}, la más usada</span></button></section>}
    {forma === "seccion" ? <div className="secciones">
        {[...c.grupos, ""].map(g => { const v = ver.filter(x => x.p.etiqueta.grupo === g); return (g ? !b || v.length : v.length || !c.grupos.length) ? <Seccion key={g || "\u0000"} nombre={g} sola={!c.grupos.length} vacia={!v.length} nueva={() => editar({ clase: "etiqueta", grupo: g })} cambiar={() => setSeccion({ antes: g })} cajones={v.map(cajon)} buscando={!!b} /> : null; })}
        {!b && <button className="nueva-seccion" onClick={() => setSeccion({})}><Icono de="mas" t={22} />Nueva sección</button>}</div>
      : <div className="cajoncitos">{ver.map(cajon)}</div>}
    {!ver.length && b && <p className="nada">Nada coincide con lo que buscas.</p>}
    {forma === "seccion" && c.grupos.length > 0 && <p className="explica">Arrastra una etiqueta a otra sección para cambiarla de lugar.</p>}
    {seccion && <DialogoSeccion antes={seccion.antes} cerrar={() => setSeccion(null)} />}
  </>;
}
function Seccion({ nombre, sola, vacia, nueva, cambiar, cajones, buscando }: { nombre: string; sola: boolean; vacia: boolean; nueva: () => void; cambiar: () => void; cajones: React.ReactNode[]; buscando: boolean }) {
  const [encima, suelta] = useDestino("etiqueta", id => intentar(async () => {
    const e = catalogo.leer().etiquetas.find(x => x.id === id);
    if (e && e.grupo !== nombre) catalogo.poner(await api<Catalogo>(`/etiquetas/${id}`, { method: "PATCH", json: { grupo: nombre } }));
  }));
  return <section className={encima ? "encima" : undefined} {...suelta}>{!sola && <header><h2 className={nombre ? undefined : "sin"}>{nombre || "Sin sección"}</h2>{nombre && <button className="redondo" aria-label={`Cambiar la sección ${nombre}`} title="Cambiar esta sección" onClick={cambiar}><Icono de="lapiz" t={17} /></button>}</header>}
    <div className="cajoncitos">{cajones}{!buscando && <button className="cajoncito otra" onClick={nueva}><Icono de="mas" t={20} />{vacia ? "Primera etiqueta" : "Otra etiqueta"}</button>}</div></section>;
}
function Cajoncito({ x: { p, cuantos }, al, mover, editando }: { x: Contada; al: () => void; mover: boolean; editando: boolean }) {
  const e: Etiqueta = p.etiqueta, signo = p.signo || (e.femenino !== null ? "♂♀" : "");
  return <button className="cajoncito" onClick={al} aria-label={`${editando || !cuantos ? "Cambiar " : ""}${p.texto}${p.signo ? p.signo === "♂" ? ", masculino" : ", femenino" : ""}. ${enMangas(cuantos)}`} {...(mover ? arrastra("etiqueta", e.id) : {})}>
    <span className={`cajoncito-papel${p.signo === "♀" ? " f" : p.signo ? " m" : ""}`}><b>{p.texto}{signo && <em> {signo}</em>}</b>{editando ? <Icono de="lapiz" t={16} /> : <small>{cuantos}</small>}</span><i /></button>;
}
function PrimeraEtiqueta() {
  const [mal, setMal] = useState("");
  return <><div className="cabecera de-indice"><h1>Etiquetas</h1></div><p className="explica">Sirven para encontrar tus mangas a tu manera. No hay ninguna hecha: inventa las tuyas.</p>
    <form className="gran-cajon" onSubmit={e => { e.preventDefault(); const n = texto(e); if (n) crear("etiqueta", n).then(() => traer().catch(() => {}), x => setMal(mensaje(x))); }}><div><input name="nombre" required maxLength={40} placeholder="Escribe tu primera etiqueta" aria-label="Tu primera etiqueta" autoComplete="off" onChange={() => setMal("")} /><button className="grande tinta">Crear</button></div>{mal && <p className="error" role="alert">{mal}</p>}<i aria-hidden="true" /></form>
    <div className="cajoncitos" aria-hidden="true">{Array.from({ length: 20 }, (_, i) => <span key={i} className="cajoncito"><span className="cajoncito-papel libre" /><i /></span>)}</div>
    <p className="explica">Cuando tengas varias, puedes repartirlas en secciones con los nombres que tú quieras.</p></>;
}
