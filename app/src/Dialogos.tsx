import { useCallback, useEffect, useRef, useState } from "react";
import { api, intentar } from "./api";
import { Icono } from "./Icono";
import type { Editar, Elegido } from "./Taller";
import type { Bloque, Hoja } from "./tipos";

interface Props {
  id: string; hoja: Hoja; fuentes: Record<string, string>; general: string; elegido: Elegido | null;
  elegir: (e: Elegido | null) => void; editar: Editar; recibir: (h: Hoja) => void;
}

export function Dialogos({ id, hoja, fuentes, general, elegido, elegir, editar, recibir }: Props) {
  if (hoja.estado !== "lista" || !hoja.bloques.length)
    return <ol className="lista-dialogos"><li className="sin-textos">{hoja.estado === "lista" ? "No encontré texto en esta página, así que se queda igual."
      : hoja.estado === "error" ? "Esta página no se pudo procesar." : "Aquí podrás corregir cada texto cuando la página esté lista."}</li></ol>;
  return <ol className="lista-dialogos">{hoja.bloques.map((b, i) =>
    <Dialogo key={i} b={b} i={i} fuentes={fuentes} general={general} elegido={elegido?.i === i} enfocar={elegido?.i === i && elegido.enfocar}
      elegir={() => elegir({ i, enfocar: true })} editar={c => editar(hoja.n, i, c)}
      otra={() => intentar(async () => recibir(await api<Hoja>(`/obras/${id}/paginas/${hoja.n}/bloques/${i}/retraducir`, { method: "POST" })))} />)}</ol>;
}

function Dialogo({ b, i, fuentes, general, elegido, enfocar, elegir, editar, otra }: {
  b: Bloque; i: number; fuentes: Record<string, string>; general: string; elegido: boolean; enfocar: boolean;
  elegir: () => void; editar: (c: Partial<Bloque>) => void; otra: () => Promise<unknown>;
}) {
  const [texto, setTexto] = useState(b.traduccion);
  const [traduciendo, setTraduciendo] = useState(false);
  const caja = useRef<HTMLLIElement>(null), area = useRef<HTMLTextAreaElement>(null);
  const espera = useRef<{ reloj: number; texto: string } | null>(null), guardar = useRef(editar);
  useEffect(() => { guardar.current = editar; });

  // se guarda un momento después de dejar de escribir, o al salir de la página
  const enviar = useCallback(() => {
    const e = espera.current;
    if (!e) return;
    clearTimeout(e.reloj);
    espera.current = null;
    guardar.current({ traduccion: e.texto });
  }, []);
  useEffect(() => enviar, [enviar]);
  useEffect(() => { if (!espera.current) setTexto(b.traduccion); }, [b.traduccion]);
  useEffect(() => {
    if (!enfocar) return;
    caja.current?.scrollIntoView({ block: "nearest" });
    area.current?.focus({ preventScroll: true });
  }, [enfocar]);

  const duda = b.dudosa ? "Revisa este texto: el traductor no quedó seguro." : b.cabe === false && "No cabe bien en su burbuja. Prueba con una frase más corta.";
  const nota = duda && <span className="nota-duda">{duda}</span>, clase = `dialogo${b.oculto ? " oculto" : ""}`;
  if (!elegido) return <li ref={caja} className={clase}><button onClick={elegir}><span className="numero">{i + 1}</span><span><b lang="es">{b.oculto ? "Se queda como en el original" : texto || "Sin texto"}</b><span className="orig" lang={b.idioma}>{b.texto}</span>{nota}</span></button></li>;
  const letras: [string | null, string, string][] = [[null, "La del manga", general], ...Object.entries(fuentes).map(([k, v]): [string, string, string] => [k, v, k])];
  return <li ref={caja} className={`${clase} elegido`}><span className="numero">{i + 1}</span><div>
    <textarea ref={area} rows={1} spellCheck lang="es" aria-label={`Traducción del texto ${i + 1}`} value={texto}
      onChange={e => {
        const t = e.target.value;
        setTexto(t);
        clearTimeout(espera.current?.reloj);
        espera.current = { texto: t, reloj: window.setTimeout(enviar, 450) };
      }} />
    <span className="orig" lang={b.idioma}>{b.texto}</span>{nota}
    <div className="letras" role="radiogroup" aria-label="Letra">{letras.map(([k, v, f]) => <button key={v} role="radio" aria-checked={(b.fuente ?? null) === k} style={{ fontFamily: f }} onClick={() => editar({ fuente: k })}>¡Hola!<small>{v}</small></button>)}</div>
    <div className="herramientas">
      <button className="medio" onClick={() => editar({ escala: +(b.escala * .9).toFixed(3) })}>Más chica</button>
      <button className="medio" onClick={() => editar({ escala: +(b.escala * 1.11).toFixed(3) })}>Más grande</button>
      <button className="medio" title="Traducir de nuevo solo este texto" disabled={traduciendo}
        onClick={async () => { enviar(); setTraduciendo(true); await otra(); setTraduciendo(false); }}><Icono de="otra" t={18} />{traduciendo ? "Traduciendo…" : "Otra versión"}</button>
      <button className="medio" onClick={() => editar({ oculto: !b.oculto })}>{b.oculto ? "Usar la traducción" : "Dejar el original"}</button>
    </div></div></li>;
}
