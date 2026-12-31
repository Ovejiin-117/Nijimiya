/** Lo que hace la ventana de Nijimiya antes de mostrar la pantalla principal. */
export type Arranque =
  | { paso: "abriendo" }
  | { paso: "faltan"; bytes: number; libre: number }
  | { paso: "descargando"; hecho: number; total: number; velocidad: number; comprobando: boolean }
  | { paso: "error"; mensaje: string };

/** Funciones que ofrece la ventana de escritorio. En un navegador no existen. */
export interface Puente {
  arranque(): Promise<Arranque>;
  alCambiar(f: (a: Arranque) => void): () => void;
  continuar(): void;
  pausar(): void;
  verRegistro(): void;
  alGuardar(f: (ruta: string) => void): () => void;
  /** Una descarga se cortó: no hay espacio, o el motor no pudo prepararla. */
  alNoGuardar(f: () => void): () => void;
  verArchivo(ruta: string): void;
  tema(cual: "claro" | "oscuro"): void;
  /** Abre en Windows una carpeta de «Mangas de Nijimiya»: «», «Autor» o «Autor/Historia». */
  verCarpeta(ruta: string): void;
}
