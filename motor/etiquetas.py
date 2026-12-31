"""Etiquetas para ordenar la biblioteca. Nijimiya no trae ninguna: todo lo que hay aquí lo creó la persona.

Hay de tres clases. Las etiquetas se reparten en secciones, que también inventa la persona; los autores y las historias
(clase «serie») se guardan y se buscan igual, y son además las carpetas donde está cada manga.
Una etiqueta puede tener dos variantes, masculina y femenina: «Vampiro» y «Vampira» son la misma etiqueta.
Cada manga guarda claves: «3f9a01bc», «3f9a01bc:m» o «3f9a01bc:f»."""
import contextlib
import re
import unicodedata
import uuid
from pathlib import Path

from .archivos import copia, guardar_seguro, leer_seguro

CLASES = {"etiqueta": "la etiqueta", "autor": "el autor", "serie": "la historia"}
VERSION = 4
CAMPOS = ("id", "nombre", "femenino", "grupo")
# Hasta la versión 3 había más clases, y Nijimiya traía etiquetas y secciones hechas
ANTES = {"personaje": "Personajes", "grupo": "Grupos", "tipo": "Tipos"}
SECCIONES_DE_ANTES = {"Personajes": "Tipos de personaje", "Historia": "Género", "Mis etiquetas": ""}


def llano(s):
    """Sin acentos ni mayúsculas, para comparar."""
    return "".join(c for c in unicodedata.normalize("NFD", str(s).casefold()) if not unicodedata.combining(c))


def _limpio(s, largo=40):
    return re.sub(r"\s+", " ", str(s or "")).strip()[:largo]


def igual(clase, s):
    """Para saber si dos nombres son el mismo. «Toriyama Akira» y «Akira Toriyama» son la misma persona."""
    s = llano(s)
    return " ".join(sorted(re.findall(r"\w+", s))) or s if clase == "autor" else s


def _de_antes(lista, version, usadas):
    """Lo de una versión que traía etiquetas hechas. Se queda todo lo que algún manga usa y todo lo que creó la persona; lo que venía hecho y nadie usó, se va."""
    hecha = lambda e: e["id"].removeprefix("tipo-") == re.sub(r"[^a-z0-9]+", "-", llano(e["nombre"]))      # las de la persona llevan un número al azar
    r = []
    for e in lista:
        clase = e.get("clase", "etiqueta")
        if e["id"] not in usadas and hecha(e):
            continue
        grupo = ANTES.get(clase) or (SECCIONES_DE_ANTES.get(e["grupo"], e["grupo"]) if version < 3 or e["grupo"] == "Mis etiquetas" else e["grupo"])
        r.append({**e, "clase": clase if clase in CLASES else "etiqueta", "grupo": "" if clase in ("autor", "serie") else grupo or ""})
    return r


class Etiquetas:
    def __init__(self, archivo: Path, candado):
        self.archivo, self.candado, self.lista, self.grupos = archivo, candado, [], []

    @property
    def lista(self):
        return self._lista

    @lista.setter
    def lista(self, l):
        self._lista, self._por_id = l, {e["id"]: e for e in l}
        self._nombres = {(e["clase"], igual(e["clase"], e["nombre"])): e["id"] for e in l if e["femenino"] is None}

    def cargar(self, usadas=()):
        """usadas: las que tiene algún manga. Solo importan al venir de una versión que traía etiquetas hechas."""
        with self.candado:
            d = leer_seguro(self.archivo, lambda d: all(e[k] or k in ("femenino", "grupo") for e in d["etiquetas"] for k in CAMPOS))
            if not d:
                if self.archivo.exists():
                    self.archivo.replace(self.archivo.with_suffix(".danado"))
                self.lista, self.grupos = [], []
                return self._anotar_si_cabe()
            version, lista = d.get("version", 1), d["etiquetas"]
            if version < VERSION:
                lista = _de_antes(lista, version, set(usadas))
            lista = [{**{k: e[k] for k in CAMPOS}, "clase": e.get("clase") if e.get("clase") in CLASES else "etiqueta", **({"autor": e["autor"]} if e.get("autor") else {})} for e in lista]
            self.lista = lista
            self.grupos = list(dict.fromkeys(g for g in [*(d.get("grupos") or []), *(e["grupo"] for e in lista)] if g))
            if version < VERSION or not copia(self.archivo).exists():
                self._anotar_si_cabe()

    def _anotar_si_cabe(self):
        """Al abrir: con el disco lleno, Nijimiya abre igual y se guardan con el primer cambio."""
        with contextlib.suppress(OSError):
            self._anotar()

    def _anotar(self):
        guardar_seguro(self.archivo, {"version": VERSION, "grupos": self.grupos, "etiquetas": self.lista})

    def ver(self):
        return {"grupos": self.grupos, "etiquetas": self.lista}

    def buscar(self, i):
        return self._por_id.get(i)

    def clase(self, clave):
        e = self.buscar(clave.partition(":")[0])
        return e and e["clase"]

    def vale(self, clave):
        """¿Es una clave que se puede poner a un manga?"""
        i, _, v = str(clave).partition(":")
        e = self.buscar(i)
        return bool(e) and (not v or (v in ("m", "f") and e["femenino"] is not None))

    def _revisar(self, nombre, femenino, grupo, clase, autor, i=None):
        suelta = clase == "etiqueta"      # solo las etiquetas tienen variantes y sección
        nombre, femenino = _limpio(nombre, 40 if suelta else 100), _limpio(femenino) if suelta and femenino is not None else None
        if not nombre:
            raise ValueError("Escribe el nombre.")
        nuevos = {igual(clase, nombre), igual(clase, femenino or nombre)}
        if otra := next((e for e in self.lista if e["id"] != i and e["clase"] == clase and nuevos & {igual(clase, e["nombre"]), igual(clase, e["femenino"] or e["nombre"])}), None):
            raise ValueError(f"Ya tienes {CLASES[clase]} «{otra['nombre']}».")
        e = {"nombre": nombre, "femenino": None if femenino is None else femenino or nombre, "grupo": self._seccion(grupo) if suelta else "", "clase": clase}
        if clase == "serie" and autor and self.clase(str(autor)) == "autor":
            e["autor"] = str(autor)
        return e

    def _seccion(self, nombre):
        """Esa sección, con el nombre como ya estaba escrito. Si es nueva, se crea. Vacía: sin sección."""
        nombre = _limpio(nombre)
        ya = next((g for g in self.grupos if llano(g) == llano(nombre)), None)
        if nombre and not ya:
            self.grupos = [*self.grupos, nombre]
        return ya or nombre

    def buscadas(self, datos):
        """Las claves de lo que ya existe con esos nombres. No crea nada."""
        return list(dict.fromkeys(i for clase, nombres in datos.items() for n in nombres if (i := self._nombres.get((clase, igual(clase, _limpio(n, 100)))))))

    def asegurar(self, datos, tope=40):
        """Las claves de los autores y las historias que escribió la persona. Lo que no existe se crea, menos las etiquetas."""
        with self.candado:
            claves, nuevas, ya = {}, [], dict(self._nombres)
            for clase, nombres in datos.items():
                for n in nombres[:tope]:
                    n = _limpio(n, 100)
                    k = clase, igual(clase, n)
                    i = ya.get(k)
                    if not i and n and clase != "etiqueta":
                        i = ya[k] = uuid.uuid4().hex[:8]
                        nuevas.append({"id": i, "nombre": n, "femenino": None, "grupo": "", "clase": clase})
                    if i:
                        claves[i] = True
            if nuevas:
                self.lista = [*self.lista, *nuevas]
                self._anotar()
            return list(claves)

    def crear(self, nombre, femenino=None, grupo="", clase="etiqueta", autor=None):
        with self.candado:
            e = {"id": uuid.uuid4().hex[:8], **self._revisar(nombre, femenino, grupo, clase if clase in CLASES else "etiqueta", autor)}
            self.lista = [*self.lista, e]
            self._anotar()
            return e

    def cambiar(self, i, nombre, femenino, grupo, autor=None):
        with self.candado:
            nuevo = {"id": i, **self._revisar(nombre, femenino, grupo, self.buscar(i)["clase"], autor, i)}
            self.lista = [nuevo if e["id"] == i else e for e in self.lista]
            self._anotar()
            return nuevo

    def borrar(self, i, con=None):
        """con: la que ocupa su lugar, si se juntaron."""
        with self.candado:
            self.lista = [{k: con if k == "autor" and v == i else v for k, v in e.items() if k != "autor" or v != i or con} for e in self.lista if e["id"] != i]
            self._anotar()

    def seccion(self, nombre, antes=None, etiquetas=None):
        """Crea una sección o le cambia el nombre. etiquetas: las que van ahí; None deja las que tenía."""
        with self.candado:
            nombre = _limpio(nombre)
            if not nombre:
                raise ValueError("Escribe el nombre.")
            if antes is not None and antes not in self.grupos:
                raise ValueError("Esa sección ya no existe.")
            if any(llano(g) == llano(nombre) and g != antes for g in self.grupos):
                raise ValueError(f"Ya tienes la sección «{nombre}».")
            self.grupos = [nombre if g == antes else g for g in self.grupos] if antes is not None else [*self.grupos, nombre]
            van = None if etiquetas is None else set(map(str, etiquetas))
            def donde(e):
                suya = antes is not None and e["grupo"] == antes
                if e["clase"] != "etiqueta":
                    return ""
                return nombre if (suya if van is None else e["id"] in van) else "" if suya else e["grupo"]
            self.lista = [{**e, "grupo": donde(e)} for e in self.lista]
            self._anotar()

    def borrar_seccion(self, nombre):
        """Sus etiquetas se quedan, sin sección."""
        with self.candado:
            self.grupos = [g for g in self.grupos if g != nombre]
            self.lista = [{**e, "grupo": "" if e["grupo"] == nombre else e["grupo"]} for e in self.lista]
            self._anotar()
