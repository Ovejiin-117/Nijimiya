import { app } from "electron";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { mudar } from "./antes.js";

/** La carpeta que se eligió al instalar. Adentro va todo: «Programa», «Datos» y «Mangas de Nijimiya». Los nombres están también en instalador/Trabajo.cs. */
const CARPETA = app.isPackaged ? dirname(dirname(process.execPath)) : "", JUNTO = !!CARPETA && existsSync(join(CARPETA, "Datos"));
/** Modelos, mangas y registro. Queda fuera del programa: así una actualización no los toca. */
export const BASE = process.env.TRADUCTOR_MANGA_HOME ?? (JUNTO ? join(CARPETA, "Datos") : join(homedir(), ".traductor-manga"));
/** Los ZIP ya traducidos, por autor y por historia. A la vista, junto al programa. */
const CASA = process.env.TRADUCTOR_MANGA_HOME ?? (JUNTO ? CARPETA : homedir());
export let ESTANTE = join(CASA, "Mangas de Nijimiya");
export const REGISTRO = join(BASE, "nijimiya.log");
/** Se llama una vez al abrir: si había una versión con otro nombre, sus mangas pasan a la carpeta de ahora. */
export const ponerAlDia = () => { ESTANTE = mudar(CASA, BASE, ESTANTE); };
const RECURSOS = app.isPackaged ? process.resourcesPath : app.getAppPath();
export const PROGRAMA = join(RECURSOS, "programa");
export const PYTHON = join(RECURSOS, "python", "python.exe");
export const LLAMA = join(RECURSOS, "llama", "llama-server.exe");
