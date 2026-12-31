// La ventana de Nijimiya.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, Notification, powerSaveBlocker, screen, session, shell, type Rectangle } from "electron";
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Arranque } from "../src/puente.js";
import { cuentaPendiente, descargar, faltantes } from "./modelos.js";
import { abrirMotor, apagarMotor, direccion, trabajo } from "./motor.js";
import { BASE, ESTANTE, PROGRAMA, ponerAlDia, REGISTRO } from "./rutas.js";

let ventana: BrowserWindow | null = null, estado: Arranque = { paso: "abriendo" }, cerrando = false, preguntando = false;
let bajada: AbortController | null = null;
let pedida = process.argv.includes("--descargar");      // se marcó al instalar: la primera descarga empieza sola
const guardados = new Set<string>(), MEDIDAS = join(BASE, "ventana.json"), TEMA = join(BASE, "tema.json");

function contar(a: Arranque) {
  estado = a;
  ventana?.webContents.send("arranque", a);
  ventana?.setProgressBar(a.paso === "descargando" ? a.hecho / a.total : -1);
}
const portada = () => ventana?.loadFile(join(PROGRAMA, "web", "arranque.html"));
/** Lo que se le dice a la persona. Los errores de Windows y de Electron traen un código y vienen en inglés; los de Nijimiya, no. */
function enClaro(e: Error) {
  const codigo = (e as NodeJS.ErrnoException).code;
  if (!codigo) return e.message;
  if (codigo === "ENOSPC") return "Se llenó el disco. Libera espacio y continúa: lo descargado no se pierde.";
  if (["EACCES", "EPERM", "EBUSY"].includes(codigo)) return "Windows no dejó guardar un archivo de Nijimiya. Suele ser el antivirus: espera un minuto y vuelve a intentarlo.";
  return "Algo falló al abrir Nijimiya. Vuelve a intentarlo.";
}
async function fallar(e: Error) {
  try { appendFileSync(REGISTRO, `\n${e.stack ?? e.message}\n`); } catch { /* «Ver detalles» no lo dirá */ }
  contar({ paso: "error", mensaje: enClaro(e) });
  if (!ventana?.webContents.getURL().includes("arranque.html")) await portada();
}

async function arrancar() {
  try {
    contar({ paso: "abriendo" });
    if (faltantes().length) {
      const c = await cuentaPendiente();
      contar({ paso: "faltan", ...c });
      if (pedida && c.libre > c.bytes + 1e9) { pedida = false; continuar(); }
      return;
    }
    await abrirMotor(fallar);
    await ventana?.loadURL(direccion());
  } catch (e) { if (!cerrando) await fallar(e as Error); }
}

/** Claro u oscuro, como se eligió en la pantalla o al instalar. Así la ventana ya abre de ese color. */
function ponerTema(t: unknown) {
  if (t === "claro" || t === "oscuro") nativeTheme.themeSource = t === "oscuro" ? "dark" : "light";
  ventana?.setBackgroundColor(fondo());
}
const fondo = () => nativeTheme.shouldUseDarkColors ? "#1b191d" : "#ffffff";

/** El botón de la portada: descargar, continuar o reintentar. */
async function continuar() {
  if (bajada) return;
  if (!faltantes().length) return arrancar();
  const c = bajada = new AbortController(), freno = powerSaveBlocker.start("prevent-app-suspension");
  try {
    await descargar(c.signal, a => contar({ paso: "descargando", ...a }));
    bajada = null;
    await arrancar();
  } catch (e) {
    bajada = null;
    if (cerrando) return;
    if (c.signal.aborted) await arrancar(); else await fallar(e as Error);
  } finally { powerSaveBlocker.stop(freno); }
}

function crearVentana() {
  let m: Partial<Rectangle> & { grande?: boolean } = {};
  try { m = JSON.parse(readFileSync(MEDIDAS, "utf8")); } catch { /* primera vez */ }
  // en la pantalla donde se cerró; si ya no está (un monitor que se desconectó), entera en la más cercana
  const { x = NaN, y = NaN } = m, sabe = Number.isFinite(x + y), pide = { width: m.width ?? 1360, height: m.height ?? 880 };
  const w = (sabe ? screen.getDisplayMatching({ x: Math.round(x), y: Math.round(y), width: Math.round(pide.width), height: Math.round(pide.height) }) : screen.getPrimaryDisplay()).workArea;
  const width = Math.min(pide.width, w.width), height = Math.min(pide.height, w.height), entre = (v: number, a: number, b: number) => Math.round(Math.max(a, Math.min(v, b)));
  const v = ventana = new BrowserWindow({
    width, height, ...(sabe ? { x: entre(x, w.x - 8, w.x + w.width - width + 8), y: entre(y, w.y, w.y + w.height - height + 8) } : {}), minWidth: Math.min(420, w.width), minHeight: Math.min(480, w.height),
    title: "Nijimiya", show: false, backgroundColor: fondo(),
    // sin corrector: descargaría diccionarios de internet, y Nijimiya no se conecta a nada
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs"), sandbox: true, contextIsolation: true, spellcheck: false },
  });
  v.once("ready-to-show", () => { if (m.grande) v.maximize(); v.show(); });
  v.on("page-title-updated", e => e.preventDefault());
  v.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  v.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(direccion() + "/")) e.preventDefault(); });
  v.webContents.on("context-menu", (_e, c) => {
    const puede = c.editFlags;
    if (c.isEditable) Menu.buildFromTemplate([
      { role: "undo", label: "Deshacer", enabled: puede.canUndo }, { type: "separator" },
      { role: "cut", label: "Cortar", enabled: puede.canCut }, { role: "copy", label: "Copiar", enabled: puede.canCopy }, { role: "paste", label: "Pegar", enabled: puede.canPaste },
      { type: "separator" }, { role: "selectAll", label: "Seleccionar todo" },
    ]).popup({ window: v });
    else if (c.selectionText.trim()) Menu.buildFromTemplate([{ role: "copy", label: "Copiar" }]).popup({ window: v });
  });
  v.on("close", async e => {
    if (cerrando) return;
    e.preventDefault();
    if (preguntando) return;
    preguntando = true;
    const t = await trabajo(), enFila = t?.cola.trabajando ? t.cola.mangas.filter(m => m.estado !== "lista" && m.estado !== "mal").length : 0;
    if (enFila || t?.obras.some(pendiente)) {
      const { response } = await dialog.showMessageBox(v, {
        type: "question", title: "Nijimiya", message: "Nijimiya todavía está traduciendo", detail: `${enFila > 1 ? `Quedan ${enFila} mangas en la cola. ` : ""}Si lo cierras, continuará donde se quedó la próxima vez que lo abras.`,
        buttons: ["Cerrar", "Seguir traduciendo"], defaultId: 1, cancelId: 1, noLink: true,
      });
      if (response !== 0) { preguntando = false; return; }
    }
    cerrando = true;
    try { writeFileSync(MEDIDAS, JSON.stringify({ ...v.getNormalBounds(), grande: v.isMaximized() })); } catch { /* no es importante */ }
    bajada?.abort();
    apagarMotor();
    v.destroy();
    app.quit();
  });
  portada();
}

/** Abre una carpeta de «Mangas de Nijimiya» y nada más: ni otra carpeta ni un archivo. */
function verCarpeta(ruta: unknown) {
  const p = resolve(ESTANTE, String(ruta ?? "")), dentro = relative(ESTANTE, p), fuera = dentro === ".." || dentro.startsWith(".." + sep) || isAbsolute(dentro);
  const existe = !fuera && statSync(p, { throwIfNoEntry: false })?.isDirectory();
  mkdirSync(ESTANTE, { recursive: true });
  shell.openPath(existe ? p : ESTANTE);
}

const pendiente = (o: { paginas: number; listas: number; errores: number; detenida: boolean }) => !o.detenida && o.listas + o.errores < o.paginas;

/** Avance en la barra de tareas, sin dejar que la computadora se duerma a medio capítulo. */
function vigilarTrabajo() {
  let freno = -1, antes = new Set<string>(), habiaCola = false;
  const avisar = (title: string, body: string, ruta: string) => {
    if (ventana?.isFocused()) return;
    const n = new Notification({ title, body });
    n.on("click", () => { ventana?.show(); ventana?.webContents.loadURL(`${direccion()}/#${ruta}`); });
    n.show();
  };
  setInterval(async () => {
    if (!ventana || cerrando || estado.paso !== "abriendo") return;
    const t = await trabajo();
    if (cerrando || !ventana || !t) return;
    const { obras, cola } = t, sueltos = obras.filter(o => pendiente(o) && !o.en_cola);
    const total = sueltos.reduce((s, o) => s + o.paginas, cola.trabajando ? cola.paginas : 0);
    ventana.setProgressBar(total ? sueltos.reduce((s, o) => s + o.listas + o.errores, cola.trabajando ? cola.hechas : 0) / total : -1);
    const avanza = total > 0 && !cola.lleno;      // con el disco lleno no hay nada que hacer: que descanse
    if (avanza && freno < 0) freno = powerSaveBlocker.start("prevent-app-suspension");
    if (!avanza && freno >= 0) { powerSaveBlocker.stop(freno); freno = -1; }
    for (const o of obras) if (antes.has(o.id) && !pendiente(o)) avisar("Tu manga está listo", `${o.nombre}: ${o.paginas === 1 ? "1 página" : `${o.paginas} páginas`}`, `${o.id}/leer`);
    antes = new Set(sueltos.map(o => o.id));
    // la cola avisa una sola vez, al final: cien avisos seguidos no sirven
    if (habiaCola && !cola.trabajando) {
      const listos = cola.listos === 1 ? "1 manga listo" : `${cola.listos} mangas listos`;
      const uno = cola.mangas.length === 1 && cola.listos === 1 && !cola.pausada ? cola.mangas[0] : null;
      if (cola.motivo) avisar("La cola se detuvo", cola.motivo, "cola");
      else if (uno) avisar("Tu manga está listo", uno.nombre, `${uno.id}/leer`);
      else if (!cola.pausada && cola.mangas.length) avisar("Terminó la cola", cola.problemas ? `${listos}. ${cola.problemas} con problemas.` : `${listos}.`, "cola");
    }
    habiaCola = cola.trabajando;
  }, 4000);
}

app.setAppUserModelId("local.nijimiya.app");
app.setToastActivatorCLSID("{64013057-F4ED-4FEA-87E6-AF1C499F5A30}");      // la marca de los avisos en Windows. Fija, para que al quitar Nijimiya se sepa cuál borrar: está también en instalador/Trabajo.cs
app.setPath("userData", join(BASE, "ventana"));
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (ventana?.isMinimized()) ventana.restore(); ventana?.show(); ventana?.focus(); });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => { cerrando = true; apagarMotor(); });
  ipcMain.handle("arranque", () => estado);
  ipcMain.on("continuar", continuar);
  ipcMain.on("pausar", () => bajada?.abort());
  ipcMain.on("ver-registro", () => shell.openPath(REGISTRO));
  ipcMain.on("ver-archivo", (_e, ruta: string) => { if (guardados.has(ruta)) shell.showItemInFolder(ruta); });
  ipcMain.on("tema", (_e, t) => { ponerTema(t); try { writeFileSync(TEMA, JSON.stringify(t)); } catch { /* se elige otra vez */ } });
  ipcMain.on("ver-carpeta", (_e, ruta) => verCarpeta(ruta));
  app.whenReady().then(() => {      // sin await aquí: Electron no arranca hasta que este módulo termina
    mkdirSync(BASE, { recursive: true });
    ponerAlDia();
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_w, permiso, responder) => responder(permiso === "fullscreen"));
    session.defaultSession.on("will-download", (_e, d) => {
      d.setSaveDialogOptions({ title: "Guardar tu manga", defaultPath: join(app.getPath("downloads"), d.getFilename()) });
      let cortada = false;      // si la persona cierra la ventana de guardar no hay nada que avisar; si se corta sola, sí
      d.on("updated", (_x, como) => { if (como === "interrupted") { cortada = true; d.cancel(); } });
      d.once("done", (_x, como) => {
        if (como === "completed") { guardados.add(d.getSavePath()); ventana?.webContents.send("guardado", d.getSavePath()); }
        else if (cortada || como === "interrupted") ventana?.webContents.send("no-guardado");
      });
    });
    ponerTema("claro");      // mientras no se elija otra cosa, aunque Windows esté en oscuro
    try { ponerTema(JSON.parse(readFileSync(TEMA, "utf8"))); } catch { /* todavía no se ha elegido */ }
    crearVentana();
    arrancar();
    vigilarTrabajo();
  });
}
