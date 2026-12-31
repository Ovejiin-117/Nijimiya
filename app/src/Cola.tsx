import { useMemo, useState, type ReactNode } from "react";
import { usar } from "./api";
import { arrastra, useDestino } from "./arrastre";
import { paginas, partesDe, pedirCola } from "./biblioteca";
import { envio, faltaron } from "./enviar";
import { duracion } from "./estados";
import { Hueco } from "./Hueco";
import { Icono } from "./Icono";
import { Portada } from "./Portada";
import type { Recibir } from "./recibir";
import { Repisas, type Monton } from "./Repisas";
import type { EstadoCola, MangaCola } from "./tipos";

const MUCHOS = 12, SE_VEN = 5;      // con muchos ya listos, se ven los últimos: lo que se está haciendo queda a la vista
const gigas = (b: number) => `${(b / 1e9).toLocaleString("es", { maximumFractionDigits: b < 1e10 ? 1 : 0 })} GB`;
export const parteDe = (m: MangaCola) => (m.listas + m.errores) / Math.max(1, m.paginas);

/** A qué hora acaba, de cinco en cinco minutos. */
const enCinco = (segundos: number) => new Date(Math.ceil((Date.now() + segundos * 1000) / 300_000) * 300_000);
const hora = (d: Date) => d.toLocaleTimeString("es", { hour: "numeric", minute: "2-digit" });
function cuando(segundos: number) {
  const d = enCinco(segundos), dia = new Date(d).setHours(0, 0, 0, 0), dias = Math.round((dia - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  const cual = dias === 0 ? "hoy" : dias === 1 ? "mañana" : `el ${d.toLocaleDateString("es", dias < 7 ? { weekday: "long" } : { day: "numeric", month: "long" })}`;
  return `${cual} a ${d.getHours() % 12 === 1 ? "la" : "las"} ${hora(d)}`;
}

/** Cómo va la cola, en palabras. */
export function resumen(cola: EstadoCola) {
  const buenos = cola.mangas.filter(m => m.estado !== "mal").length, faltan = cola.paginas - cola.hechas, a = cola.falta === null ? "" : cuando(cola.falta);
  return {
    buenos, faltan, pendientes: cola.mangas.filter(m => m.estado !== "lista" && m.estado !== "mal").length,
    grave: cola.motivo ? "La cola se detuvo" : cola.sin_sitio ? "El disco está casi lleno" : cola.pausada && faltan ? "En pausa" : "",
    termina: !faltan ? "Ya terminó" : a ? `Termina ${a}` : "En un par de minutos te digo cuánto tarda",
    corto: !faltan ? "Ya terminó" : a ? `Todo listo ${a.replace(/^hoy /, "")}` : "Calculando cuánto tarda",
    pausar: () => pedirCola("/pausa", "POST", { pausada: !cola.pausada }),
  };
}

/** Los que se traducen, formados en una repisa. Cada uno ocupa lo que tarda. */
export function Cola({ cola, bateria, r }: { cola: EstadoCola; bateria: boolean; r: Recibir }) {
  const enviando = usar(envio), fuera = usar(faltaron), s = resumen(cola);
  const noCaben = !cola.sin_sitio && cola.pesara > cola.libre - 2e9;
  const agregando = enviando && <p className="nota-cola"><b>Agregando {enviando.hechos + 1} de {enviando.total}: «{enviando.nombre}».</b> No cierres Nijimiya hasta que termine de agregar.</p>;
  if (!cola.mangas.length) return <Vacia r={r}>{agregando}</Vacia>;
  const listos = `${cola.listos === 1 ? "1 manga listo" : `${cola.listos} mangas listos`}`;
  return <>
    <div className="cola-titulo">
      <div><h1>{!s.buenos ? "Nada que traducir" : s.grave || (!s.faltan ? enviando ? "Agregando más" : "Ya terminó" : cola.falta === null ? "Empezando" : s.termina)}</h1>
        <p role="status">{!s.buenos ? "Ninguno de estos archivos se pudo abrir." : !s.faltan ? `${listos}.` : <>Van {cola.listos} de {s.buenos === 1 ? "1 manga" : `${s.buenos} mangas`}. {s.pendientes === 1 ? "Falta 1" : `Faltan ${s.pendientes}`}, {paginas(s.faltan)}{cola.falta === null ? `. ${s.termina}` : s.grave ? "" : `, ${duracion(cola.falta)}`}.</>}</p></div>
      <div className="fila">
        {cola.mangas.some(m => m.errores) && <button className="grande" onClick={() => pedirCola("/reintentar")}><Icono de="otra" />Reintentar lo que falló</button>}
        {cola.listos > 0 && <button className="grande" title="Los mangas se quedan en tu librero" onClick={() => pedirCola("/limpiar")}>Quitar los listos</button>}
        {s.faltan > 0 && <button className={cola.pausada ? "grande vivo" : "grande"} onClick={s.pausar}><Icono de={cola.pausada ? "sigue" : "pausa"} />{cola.pausada ? "Continuar" : "Pausar"}</button>}
      </div>
    </div>
    <div className="notas-cola">
      {agregando}
      {cola.motivo && <p className="nota-cola mal" role="alert">{cola.motivo} <b>Reinicia Nijimiya y pulsa «Continuar».</b></p>}
      {cola.sin_sitio && <p className="nota-cola mal" role="alert"><b>Quedan {gigas(cola.libre)}.</b> La cola sigue sola en cuanto liberes espacio.</p>}
      {fuera && <p className="nota-cola mal" role="alert">{fuera}</p>}
      {noCaben && <p className="nota-cola mal">Estos mangas van a ocupar unos {gigas(cola.pesara)} y en tu disco quedan {gigas(cola.libre)}. Al llenarse, la cola espera a que liberes espacio.</p>}
      {cola.pausada && !cola.motivo && s.faltan > 0 && <p className="nota-cola mal"><b>Pulsa «Continuar» antes de irte.</b></p>}
      {!s.faltan && cola.problemas > 0 && !enviando && <p className="nota-cola mal">{cola.problemas === 1 ? "1 tuvo problemas" : `${cola.problemas} tuvieron problemas`}: están abajo, al principio.</p>}
      {cola.trabajando && !cola.sin_sitio && !enviando && <p className="nota-cola">{bateria ? <><b>Antes de irte, conecta la laptop a la corriente:</b> con la batería no alcanza.</> : <><b>Ya te puedes ir.</b> Deja la computadora conectada, con la tapa abierta y Nijimiya abierto.</>}</p>}
    </div>
    <Formados cola={cola} />
  </>;
}

/** Sin nada que traducir: se ve cómo se van a formar. */
function Vacia({ r, children }: { r: Recibir; children?: ReactNode }) {
  return <div className="cola-vacia"><h1>No hay nada en la cola</h1><p className="explica">Los mangas que agregues se forman aquí. Cada uno ocupa lo que tarda en traducirse, y abajo dice a qué hora termina.</p>{children}<span className="hueco" />
    <div className="cola-huecos"><Hueco r={r} clase="mediano" t={56} titulo="Agregar mangas" />{[52, 30, 42].map((n, i) => <span key={n} aria-hidden="true" style={{ flexGrow: n, opacity: [.7, .45, .25][i] }} />)}</div>
    <div className="tabla" aria-hidden="true" />
    <div className="cola-huecos horas" aria-hidden="true">{[36, 52, 30, 42].map((n, i) => <span key={n} className="cola-hora" style={{ flexGrow: n, opacity: [1, .7, .45, .25][i] }}><b>--:--</b></span>)}</div></div>;
}

/** Primero lo que tuvo problemas, para cambiarlo antes de irse; después lo que ya está, lo que se está haciendo y lo que espera. */
function Formados({ cola }: { cola: EstadoCola }) {
  const [todos, setTodos] = useState(false);
  const { malos, listos, haciendo, espera } = useMemo(() => {
    const otros = cola.mangas.filter(m => m.estado !== "lista" && m.estado !== "mal");
    return { malos: cola.mangas.filter(m => m.estado === "mal" || (m.estado === "lista" && m.errores)), listos: cola.mangas.filter(m => m.estado === "lista" && !m.errores), haciendo: otros.filter(m => m.estado !== "espera"), espera: otros.filter(m => m.estado === "espera") };
  }, [cola.mangas]);
  const guardados = haciendo.length + espera.length && listos.length > MUCHOS && !todos ? listos.length - SE_VEN : 0, van = [...malos, ...listos.slice(guardados), ...haciendo, ...espera];
  const media = van.reduce((s, m) => s + m.paginas, 0) / van.length || 1, ancho = (m: MangaCola) => Math.round(Math.max(118, Math.min(250, 140 * m.paginas / media)));

  // lo que falta de cada uno, en la parte de tiempo que le toca
  const porPagina = cola.falta === null || cola.pausada || cola.motivo ? null : cola.falta / Math.max(1, cola.paginas - cola.hechas);
  let suma = 0;
  const horas = new Map([...haciendo, ...espera].map(m => { suma += Math.max(0, m.paginas - m.listas - m.errores); return [m.id, porPagina === null ? "--:--" : hora(enCinco(suma * porPagina))]; }));
  const movibles = espera.filter(m => !m.abierta).map(m => m.id), mover = (id: string, antes: string) => {
    const sin = movibles.filter(x => x !== id), i = sin.indexOf(antes);
    if (id !== antes) pedirCola("/orden", "POST", { ids: movibles.indexOf(id) < movibles.indexOf(antes) ? [...sin.slice(0, i + 1), id, ...sin.slice(i + 1)] : [...sin.slice(0, i), id, ...sin.slice(i)] });
  };
  const montones: Monton[] = [
    ...(guardados ? [{ clave: "guardados", piezas: [{ clave: "g", ancho: 118, nodo: <button className="cola-guardados" onClick={() => setTodos(true)}><strong>+{guardados}</strong>ya listos</button> }], letrero: <span className="cola-hora" /> }] : []),
    ...van.map((m): Monton => { const mover_ = movibles.includes(m.id) && movibles.length > 1; return { clave: m.id, piezas: [{ clave: "m", ancho: ancho(m), nodo: <Formado m={m} sigue={m === espera[0] && !cola.pausada} primero={mover_ && m.id !== movibles[0]} mover={mover_ ? mover : undefined} pausada={cola.pausada} /> }], letrero: <span className="cola-hora"><b>{m.estado === "mal" ? "" : m.estado === "lista" ? m.errores ? "" : <Icono de="listo" t={17} /> : horas.get(m.id)}</b></span> }; }),
  ];
  return <><Repisas clase="estira formados" aparte={5} montones={montones} etiqueta="En la cola" />
    {horas.size > 0 && <p className="explica">Cada manga ocupa lo que tarda, y abajo dice a qué hora termina.{movibles.length > 1 && " Puedes arrastrar los que esperan para cambiar el orden."}</p>}</>;
}

const danadas = (m: MangaCola) => m.ignoradas ? `. ${m.ignoradas === 1 ? "1 imagen no se pudo usar: está dañada o pesa más de 80 MB" : `${m.ignoradas} imágenes no se pudieron usar: están dañadas o pesan más de 80 MB`}` : "";

function Formado({ m, sigue, primero, pausada, mover }: { m: MangaCola; sigue?: boolean; primero?: boolean; pausada: boolean; mover?: (id: string, antes: string) => void }) {
  const mal = m.estado === "mal", haciendo = m.estado === "traduciendo" || m.estado === "abriendo", parte = mal ? 0 : parteDe(m), { titulo, numero } = partesDe(m.nombre);
  const [encima, suelta] = useDestino("cola", id => mover?.(id, m.id));
  const [clase, texto] = mal ? ["mal", m.error] : m.estado === "lista" ? m.errores ? ["mal", `${m.errores === 1 ? "1 página no se pudo" : `${m.errores} páginas no se pudieron`} traducir`] : ["", `Listo${danadas(m)}`]
    : m.estado === "abriendo" ? ["ahora", "Abriendo…"] : haciendo ? ["ahora", `${m.listas} de ${m.paginas}${pausada ? ", en pausa" : ""}`] : ["", sigue ? `Sigue, ${paginas(m.paginas)}` : paginas(m.paginas)];
  return <div className={`formado ${clase}${encima ? " encima" : ""}${mover ? " se-mueve" : ""}`} {...(mover ? { ...arrastra("cola", m.id), ...suelta } : {})}>
    {mal ? <span className="cola-mal" aria-hidden="true">!</span> : <Portada src={m.abierta ? `/api/obras/${m.id}/paginas/1/vista.jpg?ancho=560&l=${Math.min(1, m.listas)}` : `/api/cola/${m.id}/mini.jpg`} parte={parte} />}
    {haciendo && <strong className="cola-cifra">{Math.floor(parte * 100)}%</strong>}
    <div className="cola-hacer">
      {(mal || (m.estado === "espera" && !m.abierta)) && <button className="cuadro" title="Quitar de la cola" aria-label={`Quitar ${m.nombre} de la cola`} onClick={() => pedirCola(`/${m.id}`, "DELETE")}><Icono de="equis" /></button>}
      {primero && <button className="cuadro" title="Poner primero" aria-label={`Poner primero ${m.nombre}`} onClick={() => pedirCola(`/${m.id}/primero`)}><Icono de="sube" /></button>}
      {m.listas > 0 && <a className="cuadro" href={`#${m.id}/leer`} draggable={false} title={haciendo ? "Leer lo que va" : "Leer"} aria-label={`Leer ${m.nombre}`}><Icono de="libro" t={22} /></a>}
    </div>
    <div className="formado-pie" title={m.nombre}><b>{titulo}</b><span>{numero !== null && <>Vol. {numero}<br /></>}{texto}</span></div>
  </div>;
}
