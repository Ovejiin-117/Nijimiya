import { existsSync, readdirSync, renameSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";

/** Los registros que escribe el programa. Si en su carpeta hay otro, lo dejó una versión que se llamaba de otro modo, y así se sabe cómo. */
const MIOS = ["nijimiya", "traductor", "comprimir"];

function nombreDeAntes(base: string) {
  try { return readdirSync(base).map(f => /^([a-z]+)(\.anterior)?\.log$/.exec(f)?.[1]).find(n => n && !MIOS.includes(n)); } catch { return undefined; }
}
const borrar = (ruta: string) => { try { rmSync(ruta, { force: true }); } catch { /* no es importante */ } };

/** Pasa los mangas de una versión con otro nombre a la carpeta de ahora y borra lo que dejó. Devuelve la carpeta que se debe usar. */
export function mudar(casa: string, base: string, estante: string) {
  const nombre = nombreDeAntes(base);
  if (!nombre) return estante;
  const mangas = join(casa, `Mangas de ${nombre}`);
  if (existsSync(mangas)) {
    try { rmdirSync(estante); } catch { /* no está, o tiene algo adentro */ }
    // si Windows no deja, porque un ZIP está abierto, se sigue usando la de antes; el registro se queda para intentarlo la próxima vez
    if (!existsSync(estante)) try { renameSync(mangas, estante); } catch { return mangas; }
  }
  if (process.env.LOCALAPPDATA) {      // la copia que Windows guardó de su instalador
    const copia = join(process.env.LOCALAPPDATA, `${nombre}-updater`);
    borrar(join(copia, "installer.exe"));
    try { rmdirSync(copia); } catch { /* no está, o tiene algo más */ }
  }
  borrar(join(base, `${nombre}.log`));
  borrar(join(base, `${nombre}.anterior.log`));
  return estante;
}
