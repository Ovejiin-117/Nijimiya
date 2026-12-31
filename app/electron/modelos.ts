// Descarga de los modelos la primera vez. Se puede pausar o cerrar: continúa donde se quedó.
import { net } from "electron";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, open, rename, rm, statfs } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { BASE } from "./rutas.js";

interface Modelo { ruta: string; url: string; sha256: string; bytes: number }
const MODELOS: Modelo[] = JSON.parse(readFileSync(new URL("../modelos.json", import.meta.url), "utf8"));
const lugar = (m: Modelo) => join(BASE, "models", m.ruta);
const pesa = (f: string) => existsSync(f) ? statSync(f).size : 0;
export interface Avance { hecho: number; total: number; velocidad: number; comprobando: boolean }

export const faltantes = () => MODELOS.filter(m => pesa(lugar(m)) !== m.bytes);

export async function cuentaPendiente() {
  await mkdir(join(BASE, "models"), { recursive: true });
  const d = await statfs(BASE);
  return { bytes: faltantes().reduce((s, m) => s + m.bytes - Math.min(m.bytes, pesa(lugar(m) + ".parte")), 0), libre: d.bavail * d.bsize };
}

const PAGINA = "Tu internet contesta con una página en vez del archivo, como pasa en hoteles y escuelas. Abre tu navegador, mira si te pide entrar con una cuenta y continúa: lo descargado no se pierde.";

/** Pide lo que falta de un archivo. Si pasan 30 s sin recibir nada, corta para volver a intentar. */
async function traer(m: Modelo, parte: string, senal: AbortSignal, suma: (n: number) => void) {
  const llevo = pesa(parte), corte = new AbortController(), parar = () => corte.abort();
  let vigia = setTimeout(parar, 30_000);
  senal.addEventListener("abort", parar);
  if (senal.aborted) parar();
  try {
    const r = await net.fetch(m.url, { signal: corte.signal, headers: llevo ? { Range: `bytes=${llevo}-` } : {} });
    if (!r.ok || !r.body) throw new Error(`El servidor respondió ${r.status}`);
    const sigue = r.status === 206, mide = Number(r.headers.get("content-length"));
    // antes de tocar lo que ya se tiene: ¿de verdad es el archivo? Los chicos pueden venir comprimidos y medir otra cosa
    if (r.headers.get("content-type")?.includes("text/html")) throw new Error(PAGINA);
    if (m.bytes > 10_000_000 && mide && mide !== m.bytes - (sigue ? llevo : 0)) throw new Error(`Se esperaban ${m.bytes} bytes y llegan ${mide}`);
    if (llevo && !sigue) suma(-llevo);
    const archivo = await open(parte, sigue ? "a" : "w");
    try {
      for await (const trozo of r.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(vigia);
        vigia = setTimeout(parar, 30_000);
        await archivo.writeFile(trozo);
        suma(trozo.length);
      }
    } finally { await archivo.close(); }
  } finally { clearTimeout(vigia); senal.removeEventListener("abort", parar); }
}

async function huella(f: string, senal: AbortSignal) {
  const h = createHash("sha256");
  for await (const trozo of createReadStream(f, { highWaterMark: 1 << 22, signal: senal })) h.update(trozo);
  return h.digest("hex");
}

export async function descargar(senal: AbortSignal, avisar: (a: Avance) => void) {
  const lista = faltantes(), total = MODELOS.reduce((s, m) => s + m.bytes, 0);
  let hecho = total - lista.reduce((s, m) => s + m.bytes, 0) + lista.reduce((s, m) => s + Math.min(m.bytes, pesa(lugar(m) + ".parte")), 0);
  let ultimo = 0, muestras: [number, number][] = [[Date.now(), hecho]];
  const contar = (comprobando = false) => {
    const t = Date.now();
    if (t - ultimo < 300 && !comprobando) return;
    ultimo = t;
    muestras = [...muestras.filter(x => t - x[0] < 15_000), [t, hecho]];
    const [t0, h0] = muestras[0];
    avisar({ hecho, total, velocidad: t > t0 ? Math.max(0, (hecho - h0) / (t - t0) * 1000) : 0, comprobando });
  };
  contar();
  for (const m of lista) {
    const parte = lugar(m) + ".parte";
    await mkdir(dirname(parte), { recursive: true });
    if (pesa(parte) > m.bytes) { hecho -= m.bytes; await rm(parte); }
    for (let fallos = 0; pesa(parte) < m.bytes;) {
      senal.throwIfAborted();
      const antes = pesa(parte);
      try {
        await traer(m, parte, senal, n => { hecho += n; contar(); });
        if (pesa(parte) < m.bytes) throw new Error("Llegó incompleto");      // sin esto, una respuesta corta se pediría sin fin
      }
      catch (e) {
        senal.throwIfAborted();
        if ((e as NodeJS.ErrnoException).code === "ENOSPC") throw e;
        fallos = pesa(parte) > antes ? 1 : fallos + 1;      // si algo avanzó, la cuenta vuelve a empezar
        if (fallos > 6) throw new Error((e as Error).message === PAGINA ? PAGINA : "No se pudo descargar. Revisa tu internet y continúa: lo descargado no se pierde.");
        await esperar(1500 * fallos, undefined, { signal: senal });
      }
    }
    contar(true);
    if (await huella(parte, senal) !== m.sha256) {
      await rm(parte);
      throw new Error("Un archivo llegó dañado y se descartó. Vuelve a intentarlo.");
    }
    for (let i = 0; ; i++) try { await rename(parte, lugar(m)); break; } catch (e) { if (i > 14) throw e; await esperar(1000, undefined, { signal: senal }); }      // el antivirus lo está revisando
  }
}
