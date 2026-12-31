import type { ReactNode } from "react";
import { usar } from "./api";
import { Logo } from "./App";
import { Buscador } from "./Buscador";
import { parteDe, resumen } from "./Cola";
import { envio } from "./enviar";
import { Icono, type NombreIcono } from "./Icono";
import { Barra, Portada } from "./Portada";
import { ponerTema, tema, type Tema } from "./tema";
import type { EstadoCola } from "./tipos";

export type Seccion = "" | "autor" | "serie" | "etiqueta" | "cola" | "agregar";
const SECCIONES: [Seccion, string, NombreIcono, string][] = [["", "", "casa", "Tus mangas"], ["autor", "indice/autor", "persona", "Autores"], ["serie", "indice/serie", "libro", "Historias"], ["etiqueta", "indice/etiqueta", "etiqueta", "Etiquetas"], ["cola", "cola", "reloj", "Cola"]];

/** El menú de la izquierda. dentro: el autor del estante que se está viendo. */
export function Lado({ aqui, dentro, fuera, cola }: { aqui: Seccion; dentro?: string; fuera: boolean; cola: EstadoCola | null }) {
  const s = cola && resumen(cola), pendientes = s?.pendientes ?? 0;
  return <header className="lado-menu">
    <Logo />
    <nav aria-label="Secciones">{SECCIONES.map(([k, va, i, t]) => <a key={k} href={`#${va}`} aria-current={aqui === k ? "page" : undefined}><Icono de={i} t={21} />{t}
      {k === "cola" && (pendientes ? <b aria-label={`${pendientes} pendientes`}>{pendientes}</b> : !!cola?.problemas && <b className="ojo" title="Hay mangas con problemas" aria-label="Hay mangas con problemas">!</b>)}</a>)}</nav>
    <Buscador fuera={fuera} dentro={dentro} />
    <span className="hueco" />
    {cola && <Ahora cola={cola} aqui={aqui} />}
    <a className="grande vivo" href="#agregar" aria-current={aqui === "agregar" ? "page" : undefined}><Icono de="mas" />Agregar mangas</a>
    <ClaroOscuro />
  </header>;
}

const TEMAS: [Tema, NombreIcono, string][] = [["claro", "sol", "Claro"], ["oscuro", "luna", "Oscuro"]];
function ClaroOscuro() {
  const t = usar(tema);
  return <div className="claro-oscuro" role="radiogroup" aria-label="Cómo se ve Nijimiya">{TEMAS.map(([k, i, n]) => <button key={k} role="radio" aria-checked={t === k} onClick={() => ponerTema(k)}><Icono de={i} t={18} />{n}</button>)}</div>;
}
/** El mismo cambio en un solo botón, para donde no está el menú. */
export function BotonTema() {
  const otro: Tema = usar(tema) === "claro" ? "oscuro" : "claro", dice = `Cambiar a ${otro}`;
  return <button className="cuadro" aria-label={dice} title={dice} onClick={() => ponerTema(otro)}><Icono de={otro === "claro" ? "sol" : "luna"} t={22} /></button>;
}

/** Lo que se está haciendo. Si no hay nada que contar, no aparece. */
function Ahora({ cola, aqui }: { cola: EstadoCola; aqui: Seccion }) {
  const enviando = usar(envio), s = resumen(cola), m = cola.mangas.find(m => m.estado === "traduciendo") ?? cola.mangas.find(m => m.estado === "abriendo"), n = cola.borradores.filter(b => !b.error).length;
  const [a, dentro]: [Seccion?, ReactNode?] = enviando ? ["agregar", <><i className="giro" aria-hidden="true" /><span><b>Agregando {enviando.hechos + 1} de {enviando.total}</b>No cierres Nijimiya</span></>]
    : s.pendientes ? ["cola", <>{m && <span className="ahora-mini"><Portada src={`/api/cola/${m.id}/mini.jpg`} parte={parteDe(m)} /></span>}
        <span><b>{s.grave || (m ? "Traduciendo" : "Por empezar")}</b>{m ? <>{m.listas + m.errores} de {m.paginas} páginas<br /></> : s.pendientes === 1 ? "Falta 1 manga" : `Faltan ${s.pendientes} mangas`}{!s.grave && m && s.corto}{m && <Barra parte={parteDe(m)} />}</span></>]
    : n ? ["agregar", <span><b>{n === 1 ? "1 manga sin empezar" : `${n} mangas sin empezar`}</b>Falta pulsar «Traducir»</span>] : [];
  return a && a !== aqui ? <a className="ahora" href={`#${a}`}>{dentro}</a> : null;
}
