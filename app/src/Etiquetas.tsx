import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, brindis, intentar, mensaje, preguntar, usar } from "./api";
import { autoresDe, catalogo, CLASES, clavesDe, historiaDe, leerClave, llano, mismo, obras, ordenar, SIN_AUTOR, traer, useEtiquetar } from "./biblioteca";
import { Propuesta } from "./Carpetas";
import { Chip, decirla } from "./Chip";
import { Icono } from "./Icono";
import type { Catalogo, Clase, Etiqueta } from "./tipos";

/** Un cuadro de papel que se abre encima del librero. tapa: la portada de la que se habla. */
export function Cajon({ titulo, cerrar, clase = "", tapa, alEscape, children }: { titulo: string; cerrar: () => void; clase?: string; tapa?: string; alEscape?: () => boolean; children: ReactNode }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => {      // si hay que escribir un nombre, el cursor ya está ahí; si no, el navegador lo pondría en la X
    dialogo.current?.showModal();
    dialogo.current?.querySelector<HTMLElement>("form input:not([type=checkbox])")?.focus();
  }, []);
  return <dialog ref={dialogo} className={`${clase}${tapa ? " con-tapa" : ""}`} onClose={cerrar} onCancel={e => { if (alEscape?.()) e.preventDefault(); }} aria-label={titulo}>
    {tapa && <img className="cajon-tapa" src={tapa} alt="" draggable={false} />}
    <div className="cajon"><header><h2 title={titulo}>{titulo}</h2><button type="button" className="redondo" aria-label="Cerrar" onClick={cerrar}><Icono de="equis" t={24} /></button></header>{children}</div>
  </dialog>;
}

/** Una que existe, o una nueva de esa clase. */
export interface Editable { clase: Clase; etiqueta?: Etiqueta; nombre?: string; grupo?: string }
const CARPETAS: Clase[] = ["autor", "serie"], MUCHAS = 150;

/** Para poner etiquetas a uno o a varios mangas; o, aparte, para cambiarlos de autor o de historia. */
export function DialogoEtiquetas({ ids, inicial = "etiqueta", cerrar }: { ids: string[]; inicial?: Clase; cerrar: () => void }) {
  const caja = useRef<HTMLInputElement>(null);
  const c = usar(catalogo), todas = usar(obras) ?? [], etiquetar = useEtiquetar();
  const [clase, setClase] = useState(inicial), [busca, setBusca] = useState(""), [ficha, setFicha] = useState<Editable | null>(null), n = CLASES[clase], carpetas = CARPETAS.includes(inicial);
  useEffect(() => { if (!ficha) caja.current?.focus(); }, [ficha, clase]);

  const mangas = todas.filter(o => ids.includes(o.id));
  const cuantos = (k: string) => mangas.filter(o => o.etiquetas?.includes(k)).length;
  const puestas = ordenar(c, mangas.flatMap(o => o.etiquetas ?? [])).filter(p => carpetas === CARPETAS.includes(p.etiqueta.clase));
  const cambiar = (k: string) => etiquetar(ids, cuantos(k) === mangas.length ? { quitar: [k] } : { poner: [k] });
  const nombre = busca.trim(), b = llano(nombre);
  const suyas = useMemo(() => c.etiquetas.filter(e => e.clase === clase).sort((x, y) => x.nombre.localeCompare(y.nombre, "es", { numeric: true, sensitivity: "base" })), [c, clase]);
  const coincide = suyas.filter(e => !b || llano(e.nombre).includes(b) || llano(e.femenino ?? "").includes(b)), existe = suyas.some(e => mismo(e, nombre));

  // las historias del mismo autor van primero: casi siempre es una de esas
  const suAutor = mangas.length ? autoresDe(c, mangas[0])[0] : SIN_AUTOR, delAutor = new Set(clase === "serie" ? [...todas.filter(o => autoresDe(c, o).includes(suAutor)).map(o => historiaDe(c, o)), ...suyas.filter(e => e.autor === suAutor).map(e => e.id)] : []);
  const secciones: [string, Etiqueta[]][] = clase === "etiqueta" ? [...c.grupos.map((g): [string, Etiqueta[]] => [g, coincide.filter(e => e.grupo === g)]), [c.grupos.length ? "Sin sección" : "", coincide.filter(e => !e.grupo)]]
    : clase === "serie" ? [[suAutor === SIN_AUTOR ? "Sin autor" : `De ${leerClave(c, suAutor)?.texto}`, coincide.filter(e => delAutor.has(e.id))], ["Otras", coincide.filter(e => !delAutor.has(e.id)).slice(0, MUCHAS)]]
    : [["", coincide.slice(0, MUCHAS)]];

  const crear = () => intentar(async () => {
    const r = await api<Catalogo & { nueva: string }>("/etiquetas", { method: "POST", json: { nombre, clase } });
    catalogo.poner(r); setBusca("");
    await etiquetar(ids, { poner: [r.nueva] });
  });
  const alEntrar = () => {
    if (!b) return;
    const claves = coincide.flatMap(clavesDe), exacta = clase === "etiqueta" ? claves.filter(k => llano(leerClave(c, k)!.texto) === b) : suyas.filter(e => mismo(e, nombre)).map(e => e.id);
    const una = exacta.length === 1 ? exacta[0] : claves.length === 1 && clase === "etiqueta" ? claves[0] : null;
    if (una) { cambiar(una); setBusca(""); } else if (!existe && (clase !== "etiqueta" || !coincide.length)) crear();
  };
  const elegibles = (l: Etiqueta[]) => <div className="chips">{l.map(e => {
    const botones = clavesDe(e).map(k => { const cu = cuantos(k); return <Chip key={k} p={leerClave(c, k)!} marcada={cu === mangas.length ? true : cu ? "mixed" : false} al={() => cambiar(k)} />; });
    return botones.length > 1 ? <span key={e.id} className="par">{botones}</span> : botones[0];
  })}</div>;
  const primera = !suyas.length, pide = primera ? `Escribe ${clase === "serie" ? "su historia" : clase === "autor" ? "su autor" : "la primera"}` : `Buscar o crear ${n.un}`;

  return <Cajon titulo={ficha ? ficha.etiqueta ? "Cambiar etiqueta" : n.nueva : mangas.length === 1 ? mangas[0].nombre : `${mangas.length} mangas`} cerrar={cerrar} clase="etiquetas" tapa={mangas.length === 1 ? `/api/obras/${mangas[0].id}/paginas/1/vista.jpg?ancho=560&l=${Math.min(1, mangas[0].listas)}` : undefined} alEscape={() => { if (ficha) setFicha(null); return !!ficha; }}>
    {ficha ? <Ficha que={ficha} volver={() => setFicha(null)} creada={e => { if (e.femenino === null) { etiquetar(ids, { poner: [e.id] }); setBusca(""); } else setBusca(e.nombre); setFicha(null); }} /> : <>
      {carpetas && <div className="pildoras" role="radiogroup" aria-label="Qué vas a poner">{CARPETAS.map(k => <button key={k} role="radio" aria-checked={k === clase} onClick={() => { setClase(k); setBusca(""); }}>{CLASES[k].una}</button>)}</div>}
      {puestas.length > 0 && <section><h3>{mangas.length === 1 ? "Lo que ya tiene" : "Lo que ya tienen"}</h3><div className="chips">{puestas.map(p => {
        const cu = cuantos(p.clave);
        return <Chip key={p.clave} p={p} clase="puesta" decir={`Quitar ${decirla(p)}`} al={() => etiquetar(ids, { quitar: [p.clave] })}>{p.etiqueta.clase !== "etiqueta" && <small>{CLASES[p.etiqueta.clase].una.toLowerCase()}</small>}{cu < mangas.length && <small>{cu} de {mangas.length}</small>}<Icono de="equis" t={14} /></Chip>;
      })}</div></section>}
      {carpetas && <Propuesta mangas={mangas} />}
      {primera && <p className="primera">{clase === "etiqueta" ? "Todavía no tienes etiquetas. Escribe la primera:" : clase === "autor" ? "Todavía no tienes autores. Escribe el primero:" : "Todavía no tienes historias. Escribe la primera:"}</p>}
      <label className="buscador"><Icono de={primera ? clase === "autor" ? "persona" : clase === "serie" ? "libro" : "etiqueta" : "lupa"} /><input ref={caja} type="search" value={busca} maxLength={clase === "etiqueta" ? 40 : 100} placeholder={pide} aria-label={pide} onChange={e => setBusca(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); alEntrar(); } }} /></label>
      <div className="grupos">
        {b && !existe && <button className="grande vivo crear" onClick={crear}><Icono de="mas" />Crear «{nombre}» y {clase === "autor" || mangas.length > 1 ? "ponerlo" : "ponerla"}</button>}
        {secciones.map(([g, l]) => l.length > 0 && <section key={g || "todo"}>{g && <h3>{g}</h3>}{elegibles(l)}</section>)}
        {coincide.length > MUCHAS && clase !== "etiqueta" && <p className="nota">Hay {coincide.length - MUCHAS} más. Escribe parte del nombre para encontrarlos.</p>}
      </div>
      <div className="pie">
        {clase === "etiqueta" && !primera && <button className="boton" onClick={() => setFicha({ clase })}><Icono de="mas" t={16} />{n.nueva}</button>}
        {primera && clase === "etiqueta" && <p className="nota">Las que crees aquí te sirven para todos tus mangas.</p>}
        <span className="hueco" /><button className="boton fuerte" onClick={cerrar}>Listo</button>
      </div></>}
  </Cajon>;
}

/** El cuadro para crear, cambiar o eliminar una sola. creada: qué hacer con la nueva. */
export function DialogoFicha({ que, cerrar, creada }: { que: Editable; cerrar: () => void; creada?: (e: Etiqueta) => void }) {
  return <Cajon titulo={que.etiqueta ? `Cambiar ${CLASES[que.clase].una.toLowerCase()}` : CLASES[que.clase].nueva} cerrar={cerrar}><Ficha que={que} volver={cerrar} creada={e => { cerrar(); creada?.(e); }} /></Cajon>;
}

/** Propone el femenino cambiando la primera palabra: guerrero → guerrera, cazador de dragones → cazadora de dragones. */
const femeninoDe = (n: string) => n.replace(/^\S+/, p => /o$/i.test(p) ? p.slice(0, -1) + (p.endsWith("O") ? "A" : "a")
  : /(or|ón|án|ín|és)$/i.test(p) ? p.replace(/[óáíé](?=[ns]$)/i, v => v.normalize("NFD")[0]) + "a" : p);
const OTRA = "\u0000";

export function ListaDe({ id, clase }: { id: string; clase: Clase }) {
  return <datalist id={id}>{usar(catalogo).etiquetas.filter(e => e.clase === clase).map(e => <option key={e.id} value={e.nombre} />)}</datalist>;
}

function Ficha({ que, volver, creada }: { que: Editable; volver: () => void; creada: (e: Etiqueta) => void }) {
  const c = usar(catalogo), e = que.etiqueta, n = CLASES[que.clase], suelta = que.clase === "etiqueta", serie = que.clase === "serie";
  const [nombre, setNombre] = useState(e?.nombre ?? que.nombre ?? ""), [femenino, setFemenino] = useState(e?.femenino ?? ""), [variantes, setVariantes] = useState(e ? e.femenino !== null : false), [autor, setAutor] = useState(e?.autor ? leerClave(c, e.autor)?.texto ?? "" : "");
  const [suyo, setSuyo] = useState(!!e?.femenino), [grupo, setGrupo] = useState(e?.grupo ?? que.grupo ?? ""), [otra, setOtra] = useState(""), [mal, setMal] = useState("");
  const propuesto = suyo ? femenino : femeninoDe(nombre.trim());
  const usos = (obras.leer() ?? []).filter(o => o.etiquetas?.some(k => k.split(":")[0] === e?.id)).length;

  const guardar = async () => {
    try {
      const igual = e && !suelta && c.etiquetas.find(x => x.clase === e.clase && x.id !== e.id && mismo(x, nombre.trim()));
      if (igual) {      // dos nombres para lo mismo
        if (!await preguntar(`Ya tienes ${n.el} «${igual.nombre}». ¿Quieres juntarlos? Los mangas de «${e.nombre}» pasarán a «${igual.nombre}».`, "Juntar", false)) return;
        const r = await api<Catalogo>(`/etiquetas/${e.id}/juntar`, { method: "POST", json: { con: igual.id } });
        await traer();      // primero los mangas: si no, por un momento estarían sin autor
        catalogo.poner(r);
        return volver();
      }
      const r = await api<Catalogo & { nueva?: string }>(e ? `/etiquetas/${e.id}` : "/etiquetas", { method: e ? "PATCH" : "POST", json: { nombre, femenino: suelta && variantes ? propuesto : null, grupo: grupo === OTRA ? otra.trim() : grupo, clase: que.clase, ...(serie && !usos ? { autor: autor.trim() } : {}) } });
      catalogo.poner(r);
      if (e) { await traer(); volver(); } else creada(r.etiquetas.find(x => x.id === r.nueva)!);
    } catch (x) { setMal(mensaje(x)); }
  };
  const borrar = () => intentar(async () => {
    if (!await preguntar(`¿Eliminar ${n.el} «${e!.nombre}»?${usos ? ` Se quitará de ${usos === 1 ? "1 manga" : `${usos} mangas`}; los mangas no se borran.` : ""}`, "Eliminar")) return;
    const r = await api<Catalogo>(`/etiquetas/${e!.id}`, { method: "DELETE" });
    await traer();
    catalogo.poner(r);
    brindis(`Eliminé ${n.el} «${e!.nombre}».`);
    volver();
  });

  return <form className="ficha" onSubmit={x => { x.preventDefault(); guardar(); }}>
    <label>{suelta && variantes ? "En masculino" : "Nombre"}<input autoFocus value={nombre} maxLength={suelta ? 40 : 100} required onChange={x => { setNombre(x.target.value); setMal(""); }} /></label>
    {suelta && <><label className="casilla"><input type="checkbox" checked={variantes} onChange={x => setVariantes(x.target.checked)} /><span>Tiene variantes: ♂ y ♀</span></label>
      {variantes && <label>En femenino<input value={propuesto} maxLength={40} onChange={x => { setSuyo(true); setFemenino(x.target.value); setMal(""); }} /></label>}
      <label>Sección<select value={grupo} onChange={x => setGrupo(x.target.value)}><option value="">Sin sección</option>{c.grupos.map(g => <option key={g}>{g}</option>)}<option value={OTRA}>Crear una sección…</option></select></label>
      {grupo === OTRA && <label>Nombre de la sección<input autoFocus required maxLength={40} value={otra} onChange={x => setOtra(x.target.value)} /></label>}</>}
    {serie && !usos && <label>Autor, si quieres<input value={autor} maxLength={100} list="l-autor-ficha" autoComplete="off" onChange={x => setAutor(x.target.value)} /><ListaDe id="l-autor-ficha" clase="autor" /></label>}
    {!e && que.clase === "autor" && <p className="nota">Aparece su casilla en «Autores», lista para que le pongas mangas.</p>}
    {mal && <p className="error" role="alert">{mal}</p>}
    <div className="pie">{e && <button type="button" className="boton peligro" onClick={borrar}>Eliminar</button>}<span className="hueco" />
      <button type="button" className="boton" onClick={volver}>Cancelar</button><button className="boton fuerte">{e ? "Guardar" : `Crear ${n.una.toLowerCase()}`}</button></div>
  </form>;
}

/** Crear una sección o cambiarla, y elegir qué etiquetas van ahí. */
export function DialogoSeccion({ antes, cerrar }: { antes?: string; cerrar: () => void }) {
  const c = usar(catalogo), [nombre, setNombre] = useState(antes ?? ""), [mal, setMal] = useState(""), todas = c.etiquetas.filter(e => e.clase === "etiqueta");
  const [van, setVan] = useState<ReadonlySet<string>>(() => new Set(antes ? todas.filter(e => e.grupo === antes).map(e => e.id) : []));
  const guardar = async () => {
    try { catalogo.poner(await api<Catalogo>("/secciones", { method: antes ? "PATCH" : "POST", json: { antes, nombre, etiquetas: [...van] } })); cerrar(); } catch (x) { setMal(mensaje(x)); }
  };
  const borrar = () => intentar(async () => {
    if (!await preguntar(`¿Eliminar la sección «${antes}»? Sus etiquetas se quedan, sin sección.`, "Eliminar")) return;
    catalogo.poner(await api<Catalogo>(`/secciones?${new URLSearchParams({ nombre: antes! })}`, { method: "DELETE" }));
    cerrar();
  });
  return <Cajon titulo={antes ? "Cambiar sección" : "Nueva sección"} cerrar={cerrar}><form className="ficha" onSubmit={e => { e.preventDefault(); guardar(); }}>
    <label>Nombre<input autoFocus required maxLength={40} value={nombre} onChange={e => { setNombre(e.target.value); setMal(""); }} /></label>
    {todas.length > 0 && <fieldset><legend>Etiquetas que van aquí</legend><div className="chips">{todas.map(e => <button key={e.id} type="button" className="chip" aria-pressed={van.has(e.id)} title={e.grupo && e.grupo !== antes ? `Ahora está en «${e.grupo}»` : undefined} onClick={() => setVan(v => { const n = new Set(v); if (!n.delete(e.id)) n.add(e.id); return n; })}>{e.nombre}</button>)}</div></fieldset>}
    {mal && <p className="error" role="alert">{mal}</p>}
    <div className="pie">{antes && <button type="button" className="boton peligro" onClick={borrar}>Eliminar</button>}<span className="hueco" /><button type="button" className="boton" onClick={cerrar}>Cancelar</button><button className="boton fuerte">{antes ? "Guardar" : "Crear sección"}</button></div>
  </form></Cajon>;
}
