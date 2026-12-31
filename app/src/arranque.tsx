import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Icono } from "./Icono";
import { Marca } from "./Marca";
import type { Arranque } from "./puente";
import "./estilo.css";

const gb = (b: number) => (b / 1e9).toFixed(b < 1e10 ? 1 : 0).replace(".", ",") + " GB";
const falta = (s: number) => s < 90 ? "falta cerca de 1 minuto" : s < 5400 ? `faltan unos ${Math.round(s / 60)} minutos` : `faltan unas ${(s / 3600).toFixed(1).replace(".", ",")} horas`;
const REPISAS = 4;

/** Lo primero que se ve al abrir el programa. La primera vez se descargan los modelos, y con cada parte se arma una repisa. */
function Portada() {
  const [a, setA] = useState<Arranque>({ paso: "abriendo" });
  const [tarda, setTarda] = useState(false);
  useEffect(() => {      // recién instalado, el antivirus revisa cada archivo la primera vez
    setTarda(false);
    const r = setTimeout(() => setTarda(true), 6000);
    return () => clearTimeout(r);
  }, [a.paso]);
  useEffect(() => { window.nijimiya?.arranque().then(setA); return window.nijimiya?.alCambiar(setA); }, []);
  const g = window.nijimiya, parte = a.paso === "descargando" ? a.hecho / a.total : 0;
  return <main className="armando">
    <h1 aria-label="Nijimiya"><Marca /></h1>
    {(a.paso === "faltan" || a.paso === "descargando") && <div className="armando-librero" role={a.paso === "descargando" ? "progressbar" : undefined} aria-label="Descarga" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(parte * 100)}>
      {Array.from({ length: REPISAS }, (_, i) => <span key={i}><i style={{ width: `${Math.max(0, Math.min(1, parte * REPISAS - (REPISAS - 1 - i))) * 100}%` }} /></span>)}</div>}
    <section role="status">
      {a.paso === "abriendo" && <><i className="giro" aria-hidden="true" /><p>Abriendo…</p>{tarda && <p>La primera vez puede tardar cerca de un minuto.</p>}</>}
      {a.paso === "faltan" && <>
        <h2>Vamos a armar tu librero</h2>
        <p><b>Falta descargar lo que lee y traduce: {gb(a.bytes)}, una sola vez.</b> Después, Nijimiya funciona sin internet y tus mangas nunca salen de tu computadora.</p>
        {a.libre < a.bytes + 1e9
          ? <p className="nota-cola mal">Necesitas {gb(a.bytes + 1e9)} libres y solo tienes {gb(a.libre)}. Libera espacio y vuelve a intentarlo.</p>
          : <button className="grande vivo" autoFocus onClick={g?.continuar}><Icono de="baja" />Descargar</button>}
      </>}
      {a.paso === "descargando" && <>
        <h2>{a.comprobando ? "Revisando que todo esté bien" : "Armando tu librero"}</h2>
        <p><b>{gb(a.hecho)} de {gb(a.total)}{!a.comprobando && a.velocidad > 1e4 && `, ${falta((a.total - a.hecho) / a.velocidad)}`}.</b> Puedes seguir usando tu computadora. Si cierras Nijimiya, la descarga continúa donde se quedó.</p>
        <button className="grande" onClick={g?.pausar}><Icono de="pausa" />Pausar</button>
      </>}
      {a.paso === "error" && <>
        <h2>Algo no salió bien</h2>
        <p className="nota-cola mal">{a.mensaje}</p>
        <div className="fila"><button className="grande" onClick={g?.verRegistro}>Ver detalles</button><button className="grande vivo" onClick={g?.continuar}>Reintentar</button></div>
      </>}
    </section>
  </main>;
}
createRoot(document.getElementById("raiz")!).render(<Portada />);
