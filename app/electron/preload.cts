// Lo único de la computadora que la pantalla puede pedirle a la ventana.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { Arranque, Puente } from "../src/puente";

function escuchar<T>(canal: string, f: (dato: T) => void) {
  const g = (_e: IpcRendererEvent, dato: T) => f(dato);
  ipcRenderer.on(canal, g);
  return () => { ipcRenderer.off(canal, g); };
}
const puente: Puente = {
  arranque: () => ipcRenderer.invoke("arranque"),
  alCambiar: f => escuchar<Arranque>("arranque", f),
  continuar: () => ipcRenderer.send("continuar"),
  pausar: () => ipcRenderer.send("pausar"),
  verRegistro: () => ipcRenderer.send("ver-registro"),
  alGuardar: f => escuchar<string>("guardado", f),
  alNoGuardar: f => escuchar<void>("no-guardado", f),
  verArchivo: ruta => ipcRenderer.send("ver-archivo", ruta),
  tema: cual => ipcRenderer.send("tema", cual),
  verCarpeta: ruta => ipcRenderer.send("ver-carpeta", ruta),
};
contextBridge.exposeInMainWorld("nijimiya", puente);

// las preferencias de una versión con otro nombre pasan a este; el rojo no, porque era el color de fábrica
for (const k of Object.keys(localStorage)) {
  const punto = k.indexOf(".");
  if (punto < 1 || k.startsWith("nijimiya.")) continue;
  const v = localStorage.getItem(k)!, nueva = `nijimiya${k.slice(punto)}`;
  if (localStorage.getItem(nueva) === null && !(k.endsWith(".color") && v === "rojo")) localStorage.setItem(nueva, v);
  localStorage.removeItem(k);
}
