import { useEffect, useRef, useState } from "react";
import { api, intentar, preguntar } from "./api";
import { sePierde } from "./estados";
import { Icono } from "./Icono";
import { leerOpciones, Opcion } from "./Opciones";
import type { Obra } from "./tipos";

interface Props {
  obra: Obra; pagina: number; fuentes: Record<string, string>; cerrar: () => void; guardada: (o: Obra) => void;
  rehacer: (c: { todo: boolean }) => Promise<unknown>; borrar: () => void;
}

/** «original = traducción», una por línea. mal: la primera que no se entiende y por qué, para no perderla sin avisar. */
function leerFijos(texto: string): { fijos: Record<string, string>; mal: string } {
  const fijos: Record<string, string> = {};
  for (const l of texto.split("\n").map(x => x.trim()).filter(Boolean)) {
    const [, de, a] = l.match(/^([^=＝]*)[=＝](.*)$/)?.map(x => x.trim()) ?? [];
    if (!de || !a) return { fijos, mal: `Falta algo en «${l}». Escríbelo como «Straw Hat = Sombrero de Paja», o borra esa línea.` };
    if (/[=＝]/.test(a)) return { fijos, mal: `«${l}» tiene dos signos =. Deja uno solo, o sepáralo en dos líneas.` };
    if (Object.hasOwn(fijos, de)) return { fijos, mal: `«${de}» está dos veces. Deja solo una.` };
    fijos[de] = a;
  }
  return { fijos, mal: "" };
}

export function AjustesObra({ obra, pagina, fuentes, cerrar, guardada, rehacer, borrar }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null), form = useRef<HTMLFormElement>(null);
  const [guardando, setGuardando] = useState(false), [malFijos, setMalFijos] = useState("");
  const a = obra.ajustes;
  useEffect(() => { dialogo.current?.showModal(); }, []);

  const guardar = (otraVez: boolean) => intentar(async () => {
    const f = form.current!, datos = new FormData(f);
    const { fijos, mal } = leerFijos(String(datos.get("glosario")));
    setMalFijos(mal);
    if (mal) { f.querySelector<HTMLElement>("[name=glosario]")!.focus(); return; }
    const nuevos = { ...leerOpciones(f), fuente: datos.get("fuente"), glosario: fijos };
    const todo = "idioma" in nuevos && nuevos.idioma !== a.idioma;
    if (otraVez && sePierde(obra.hojas, todo) && !await preguntar(todo
      ? "Al cambiar el idioma se vuelve a leer cada página. Se pierde lo que hayas corregido a mano en este manga."
      : "Este manga se tradujo con una versión anterior de Nijimiya. Si corregiste textos a mano, se van a perder.", "Volver a traducir")) return;
    setGuardando(true);
    try { guardada(await api("/obras/" + obra.id, { method: "PATCH", json: { ajustes: nuevos, pagina } })); }
    finally { setGuardando(false); }
    cerrar();
    if (otraVez) await rehacer({ todo });
  });

  return <dialog ref={dialogo} onClose={cerrar}>
    <form ref={form} className="cajon" onSubmit={e => { e.preventDefault(); guardar(false); }}>
      <header><h2>Ajustes de este manga</h2><button type="button" className="redondo" aria-label="Cerrar" onClick={cerrar}><Icono de="equis" t={24} /></button></header>
      <fieldset className="fuentes"><legend>Letra de los diálogos</legend>
        {Object.entries(fuentes).map(([k, v]) => <label key={k} style={{ fontFamily: k }}><input type="radio" name="fuente" value={k} defaultChecked={k === a.fuente} />¡Hola!<small>{v}</small></label>)}</fieldset>
      <div className="opciones dos"><Opcion nombre="mayusculas" valor={a.mayusculas} /><Opcion nombre="efectos" valor={a.efectos} /><Opcion nombre="variante" valor={a.variante} /><Opcion nombre="idioma" valor={a.idioma} /><Opcion nombre="derecha_a_izquierda" valor={a.derecha_a_izquierda} /></div>
      <label className="glosario">Nombres y términos fijos, uno por línea
        <textarea name="glosario" rows={4} placeholder={"進撃 = Shingeki\nStraw Hat = Sombrero de Paja"} defaultValue={Object.entries(a.glosario ?? {}).map(p => p.join(" = ")).join("\n")} aria-invalid={!!malFijos} onChange={() => setMalFijos("")} /></label>
      {malFijos && <p className="nota-cola mal" role="alert">{malFijos}</p>}
      <p className="nota">La letra, las mayúsculas y las onomatopeyas cambian al guardar. Lo demás se aplica al volver a traducir, y los textos que corregiste a mano se quedan como están.</p>
      <div className="pie">
        <button className="boton peligro" type="button" onClick={() => { cerrar(); borrar(); }}>Eliminar este manga</button>
        <span className="hueco" />
        <button className="boton" type="button" disabled={guardando} onClick={() => guardar(true)}>Guardar y volver a traducir</button>
        <button className="boton fuerte" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  </dialog>;
}
