import type { Puente } from "./puente";
export type { Arranque } from "./puente";

export type Estado = "espera" | "analizando" | "por_traducir" | "cargando" | "traduciendo" | "lista" | "error";
export type Caja = [number, number, number, number];

export interface Bloque {
  caja: Caja;
  burbuja: Caja | null;
  marco: Caja | null;
  tipo: "dialogo" | "suelto" | "efecto";
  idioma: string;
  texto: string;
  traduccion: string;
  dudosa: boolean;
  cabe?: boolean;
  fuente: string | null;
  escala: number;
  dx: number;
  dy: number;
  oculto: boolean;
  /** La corrigió una persona. Falta en las páginas hechas con una versión que no lo anotaba. */
  a_mano?: boolean;
}

export interface Hoja {
  n: number;
  ancho: number;
  alto: number;
  estado: Estado;
  error: string | null;
  version: number;
  bloques: Bloque[];
}

export interface Ajustes {
  idioma: string;
  variante: string;
  derecha_a_izquierda: boolean;
  efectos: boolean;
  mayusculas: boolean;
  fuente: string;
  glosario: Record<string, string>;
}

export interface Resumen {
  id: string;
  nombre: string;
  paginas: number;
  /** Página en la que va la lectura. */
  leida?: number;
  ajustes: Ajustes;
  listas: number;
  errores: number;
  activa: boolean;
  /** Vino en un ZIP de la cola. */
  en_cola: boolean;
  /** Espera porque la cola está en pausa. */
  detenida: boolean;
  /** Cuándo se subió y cuándo se leyó por última vez, en segundos. */
  creada: number;
  leida_en?: number;
  /** Claves de sus etiquetas: «3f9a01bc», «3f9a01bc:m», «3f9a01bc:f». También las de su autor y su historia. */
  etiquetas?: string[];
  /** Su ZIP dentro de «Mangas de Nijimiya», si ya se guardó: «Autor/Historia/Título.zip». */
  zip?: { ruta: string };
  /** El autor y la historia que dice su archivo y que la persona todavía no ha puesto. */
  propone?: { autor?: string[]; serie?: string[] };
  /** Espera en la cola y todavía no se abre: aún no es un manga, pero ya tiene su lugar en el librero. */
  espera?: boolean;
}

/** Los autores y las historias («serie») son etiquetas de otra clase, y son además las carpetas de cada manga. */
export type Clase = "etiqueta" | "autor" | "serie";
export interface Etiqueta {
  id: string;
  clase: Clase;
  /** También es el nombre de la variante masculina. */
  nombre: string;
  /** Nombre de la variante femenina, o null si la etiqueta no tiene variantes. */
  femenino: string | null;
  /** Su sección. Vacía si no tiene, o si no es de la clase «etiqueta». */
  grupo: string;
  /** Solo en una historia: la clave de su autor, por si todavía no tiene mangas. */
  autor?: string;
}
/** grupos: las secciones de etiquetas que creó la persona, en su orden. */
export interface Catalogo { grupos: string[]; etiquetas: Etiqueta[] }

export interface MangaCola {
  id: string;
  nombre: string;
  estado: "espera" | "abriendo" | "traduciendo" | "lista" | "mal";
  /** Ya es un manga de la biblioteca. */
  abierta: boolean;
  paginas: number;
  listas: number;
  errores: number;
  /** Imágenes del ZIP que no se pudieron usar: dañadas o demasiado grandes. */
  ignoradas: number;
  error: string | null;
  /** Las de su autor y su historia, si todavía no se abre. */
  etiquetas?: string[];
}

/** Un manga recién agregado: espera a que se pulse «Traducir». */
export interface Borrador {
  id: string;
  nombre: string;
  /** Los autores, separados por comas. Vacío si no se sabe. */
  autor: string;
  historia: string;
  /** Lo que dice su archivo y no se ha puesto. */
  propone: { autor: string; historia: string };
  paginas: number;
  /** Imágenes que se quedan fuera: pesan demasiado, o ya son más de las que caben. */
  ignoradas: number;
  /** Por qué no sirve su archivo. */
  error: string | null;
}

export interface EstadoCola {
  borradores: Borrador[];
  mangas: MangaCola[];
  pausada: boolean;
  /** Por qué se detuvo sola. */
  motivo: string | null;
  paginas: number;
  hechas: number;
  listos: number;
  problemas: number;
  /** Segundos que faltan, si ya se sabe. */
  falta: number | null;
  libre: number;
  /** Bytes que ocupará lo que falta por abrir. */
  pesara: number;
  sin_sitio: boolean;
  trabajando: boolean;
}

/** Lo leído en el mes. */
export interface Leido { paginas: number; mangas: number }

export interface Obra {
  id: string;
  nombre: string;
  paginas: number;
  /** Página en la que va la lectura. */
  leida?: number;
  ajustes: Ajustes;
  ritmo: number | null;
  ocupado_en_otra: boolean;
  /** Se están dibujando otra vez todas las páginas con la letra nueva. */
  pintando: boolean;
  zip?: { ruta: string };
  hojas: Hoja[];
}

declare global {
  interface Window { nijimiya?: Puente }
}
