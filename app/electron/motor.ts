// Enciende el motor de Nijimiya (el servidor local), lo vigila y lo vuelve a levantar si se cae.
import { app } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, openSync, renameSync, statSync, writeSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { BASE, ESTANTE, LLAMA, PROGRAMA, PYTHON, REGISTRO } from "./rutas.js";

let proceso: ChildProcess | null = null, puerto = 0, apagado = false, caidas: number[] = [];
export const direccion = () => `http://127.0.0.1:${puerto}`;

const libre = (p: number) => new Promise<boolean>(listo => {
  const s = createServer().once("error", () => listo(false)).listen({ port: p, host: "127.0.0.1", exclusive: true }, () => s.close(() => listo(true)));
});
/** Dos puertos seguidos: uno para la pantalla y otro para el traductor. */
async function buscarPuerto() {
  for (let p = 7862; p < 7962; p += 2) if (await libre(p) && await libre(p + 1)) return p;
  throw new Error("No encontré un puerto libre en tu computadora.");
}

async function encender(alCaer: () => void) {
  // se agrega al final: si el motor se cae, lo último que dijo explica por qué
  try { if (statSync(REGISTRO).size > 1_000_000) renameSync(REGISTRO, REGISTRO.replace(".log", ".anterior.log")); } catch { /* primera vez */ }
  const registro = openSync(REGISTRO, "a");
  writeSync(registro, `\n===== ${new Date().toLocaleString("es-MX")} · Nijimiya ${app.getVersion()} =====\n`);
  const p = proceso = spawn(PYTHON, ["-E", "-s", "-u", "-X", "utf8", "servidor.py", "--sin-navegador"], {
    cwd: PROGRAMA, windowsHide: true, stdio: ["ignore", registro, registro],
    env: { ...process.env, TRADUCTOR_MANGA_HOME: BASE, TRADUCTOR_MANGA_DATOS: join(BASE, "mangas"), TRADUCTOR_MANGA_ESTANTE: ESTANTE, TRADUCTOR_MANGA_LLAMA: LLAMA, TRADUCTOR_MANGA_PUERTO: String(puerto), NIJIMIYA_VENTANA: String(process.pid) },
  });
  closeSync(registro);
  let vivo = true;
  p.once("error", () => { vivo = false; });
  p.once("exit", () => { vivo = false; });
  for (const fin = Date.now() + 120_000; Date.now() < fin && vivo && !apagado;) {
    if (await fetch(direccion() + "/api/estado", { signal: AbortSignal.timeout(3000) }).then(r => r.ok, () => false)) {
      if (vivo) p.once("exit", () => { if (!apagado) alCaer(); }); else break;
      return;
    }
    await esperar(200);
  }
  p.kill();
  throw new Error("El motor de Nijimiya no pudo arrancar. Cierra otros programas pesados y vuelve a intentarlo.");
}

/** alFallar: se llama si el motor se cae y ya no se puede levantar. */
export async function abrirMotor(alFallar: (e: Error) => void) {
  puerto ||= await buscarPuerto();
  const levantar = async () => {
    caidas = [...caidas.filter(t => Date.now() - t < 180_000), Date.now()];
    try {
      if (caidas.length > 3) throw new Error("El motor de Nijimiya se cerró varias veces seguidas. Reinicia tu computadora y vuelve a intentarlo.");
      await encender(levantar);      // mismo puerto: la pantalla se reconecta sola
    } catch (e) { if (!apagado) alFallar(e as Error); }
  };
  await encender(levantar);
}
export function apagarMotor() {
  apagado = true;
  proceso?.kill();
}

interface Avance { id: string; nombre: string; paginas: number; listas: number; errores: number; en_cola: boolean; detenida: boolean }
interface Cola { lleno: boolean; mangas: { id: string; nombre: string; estado: string }[]; trabajando: boolean; pausada: boolean; motivo: string | null; paginas: number; hechas: number; listos: number; problemas: number }
export interface Trabajo { obras: Avance[]; cola: Cola }
/** Lo que hay por traducir, o null si el motor no contesta ahora. */
export async function trabajo(): Promise<Trabajo | null> {
  if (!puerto) return null;
  const pedir = async <T>(que: string) => (await fetch(`${direccion()}/api/${que}`, { signal: AbortSignal.timeout(5000) })).json() as Promise<T>;
  try { const [obras, cola] = await Promise.all([pedir<Avance[]>("obras"), pedir<Cola>("cola")]); return { obras, cola }; } catch { return null; }
}
