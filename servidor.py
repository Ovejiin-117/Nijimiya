"""Servidor local de Nijimiya. Solo escucha en esta computadora."""
import contextlib
import ctypes
import hashlib
import io
import itertools
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import traceback
import urllib.request
import uuid
import webbrowser
import zipfile
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.concurrency import run_in_threadpool
from fastapi.staticfiles import StaticFiles
from PIL import Image
from starlette.exceptions import HTTPException as StarletteHTTPException

from motor import cola as fila_zip
from motor import rotulado, traduccion, vision
from motor.archivos import Aviso, COMPRIMIDOS, IMAGENES, abrir, copia, guardar, guardar_seguro, imagenes_de, leer, leer_seguro, mini, nombre_hoja, orden_natural, reemplazar
from motor.deteccion import ordenar
from motor.config import DATOS, ESTANTE, FUENTES, PROYECTO, PUERTO_WEB
from motor.equipo import graficas, plan
from motor.estante import Estante
from motor.etiquetas import Etiquetas, igual
from motor.ficha import del_nombre, del_zip, historia_de, partir

AJUSTES = {"idioma": "auto", "variante": "latino", "derecha_a_izquierda": True, "efectos": True, "mayusculas": True, "fuente": "comicneue", "glosario": {}}
EDITABLE = {"traduccion", "fuente", "escala", "dx", "dy", "oculto", "color_manual"}

candado = threading.RLock()
dibujando = threading.Lock()      # se dibuja de una en una, sin frenar al resto del programa


class Fila:
    """Páginas por hacer. Primero las del manga que se está viendo; después, por orden de llegada."""
    cambio = threading.Condition()
    llegada = itertools.count()
    foco = None

    def __init__(self):
        self.faltan: dict[tuple[str, int], int] = {}

    def put(self, tarea):
        with Fila.cambio:
            self.faltan.setdefault(tarea, next(Fila.llegada))
            Fila.cambio.notify_all()

    def get(self, quien, puede):
        """La siguiente página que le toca a ese trabajador, ya anotada en en_curso."""
        with Fila.cambio:
            while True:
                t = min((t for t in self.activas() if puede(t)), key=lambda t: (t[0] != Fila.foco, self.faltan[t]), default=None)
                if t:
                    del self.faltan[t]
                    en_curso[quien] = t
                    return t
                Fila.cambio.wait(1)

    def activas(self):
        """Las que se pueden hacer ahora: sin las de la cola, si está en pausa."""
        with Fila.cambio:
            return [t for t in self.faltan if not cola.detenida(t[0])]

    def de(self, oid):
        return sum(t[0] == oid for t in self.faltan)

    def quitar(self, oid):
        with Fila.cambio:
            self.faltan = {t: k for t, k in self.faltan.items() if t[0] != oid}


cola = fila_zip.Cola(DATOS / "cola", candado)
etiquetas = Etiquetas(DATOS / "etiquetas.json", candado)
estante = Estante(ESTANTE)
cola_vision, cola_texto = Fila(), Fila()
ADELANTO = 4                       # páginas ya borradas en espera de traducción: más solo gasta memoria y batería
en_curso: dict[str | int, tuple | None] = {}      # qué página hace cada trabajador: con letras los que leen y limpian, con números los que traducen
ritmo: deque = deque(maxlen=20)    # segundos entre una página terminada y la siguiente
previa: float | None = None        # cuándo terminó la última página, si no ha habido descanso desde entonces
racha: list[str] = []              # mangas de las páginas que han fallado una tras otra


def haciendo(texto=False):
    """Mangas en los que se está trabajando, o solo los que se están traduciendo."""
    return {t[0] for k, t in list(en_curso.items()) if t and not (texto and isinstance(k, str))}


def mirar(oid):
    """El manga abierto en pantalla pasa al frente de la fila."""
    with Fila.cambio:
        if Fila.foco != oid:
            Fila.foco = oid
            Fila.cambio.notify_all()


# ---------- almacenamiento ----------
def _carpeta(oid):
    if not re.fullmatch(r"[0-9a-f]{10}", oid):
        raise HTTPException(404, "No existe esa obra")
    d = DATOS / oid
    if not (d / "obra.json").exists():
        raise HTTPException(404, "No existe esa obra")
    return d


def _vale_obra(o):
    return re.fullmatch(r"[0-9a-f]{10}", o["id"]) and o["paginas"] > 0 and isinstance(o["nombre"], str) and isinstance(o["ajustes"], dict)


def leer_obra(oid):
    with candado:
        d = _carpeta(oid)
        return leer_seguro(d / "obra.json", _vale_obra) or _rehacer_ficha(d)


def _rehacer_ficha(d):
    """Se dañaron los datos del manga y su copia, pero no sus páginas: vuelve a la biblioteca, sin su nombre."""
    n = 0
    while _img(d.name, n + 1, "original").exists():
        n += 1
    if not n:
        raise HTTPException(404, "No existe esa obra")
    o = {"id": d.name, "nombre": "Manga recuperado", "paginas": n, "creada": _img(d.name, 1, "original").stat().st_mtime, "ajustes": dict(AJUSTES), "huella": ""}
    guardar_obra(o)
    return o


def guardar_obra(o):
    with candado:
        antes = (_obras or {}).get(o["id"])
        guardar_seguro(DATOS / o["id"] / "obra.json", o)
        if _obras is not None:
            _obras[o["id"]] = dict(o)
        if antes and (antes["nombre"], antes.get("etiquetas")) != (o["nombre"], o.get("etiquetas")):
            acomodar(o["id"], 0)      # cambió de autor, de historia o de nombre: también en la carpeta


# Con cien mangas, leer miles de archivos cada pocos segundos frenaría todo: lo que se consulta seguido se recuerda.
_obras: dict[str, dict] | None = None
_estados: dict[str, list[str]] = {}


def todas():
    """Los mangas de la biblioteca, del más viejo al más nuevo."""
    global _obras
    with candado:
        if _obras is None:
            _obras = {}
            for f in list(DATOS.glob("*/obra.json")):
                try:
                    o = leer_obra(f.parent.name)
                    _obras[o["id"]] = {"creada": 0, **o}
                    if not copia(f).exists():      # venía de una versión que no la guardaba
                        guardar(copia(f), o)
                except (HTTPException, OSError):
                    traceback.print_exc()        # no tiene remedio: no impide abrir los demás
        return sorted(_obras.values(), key=lambda o: o["creada"])


def estados(oid, paginas):
    """Estado de cada página."""
    with candado:
        if oid not in _estados:
            if leer_obra(oid).get("completa"):
                _estados[oid] = ["lista"] * paginas
            else:
                _estados[oid] = [leer_pagina(oid, i)["estado"] for i in range(1, paginas + 1)]
                _revisar_completa(oid)
        return _estados[oid]


def _revisar_completa(oid):
    """Anota si todo el manga está listo: así, al abrir Nijimiya no hay que leer página por página."""
    si = all(e == "lista" for e in _estados.get(oid) or [None])
    o = leer_obra(oid)
    if o.get("completa", False) != si:
        guardar_obra({**o, "completa": si})


def _al_dia(bloques):
    """En las páginas hechas antes de la 1.8, la burbuja se guardaba con otro nombre. Dice si cambió algo."""
    cambio = False
    for b in bloques:
        if "en_burbuja" not in b and (k := next((k for k in b if k.startswith("en_")), None)):
            b["en_burbuja"], b["burbuja"], cambio = b.pop(k), b.pop(k[3:], None), True
    return cambio


def _poner_paginas_al_dia():
    """Una sola vez: actualiza todas las páginas guardadas, sin esperar a que se abra cada manga."""
    marca = DATOS / "paginas-al-dia"
    if marca.exists():
        return
    for p in sorted(DATOS.glob("*/[0-9][0-9][0-9][0-9].json")):
        try:
            with candado:
                if _al_dia((h := leer(p))["bloques"]):
                    guardar(p, h)
        except (FileNotFoundError, ValueError, KeyError, TypeError):      # se eliminó, o está dañada: se repone cuando se abra
            continue
        except OSError:      # con el disco lleno se intenta la próxima vez
            return
        time.sleep(0.005)      # la pantalla va primero
    with contextlib.suppress(OSError):
        marca.touch()


def leer_pagina(oid, n):
    with candado:
        p = _carpeta(oid) / f"{n:04d}.json"
        try:
            if (h := leer(p))["n"] == n and h["estado"] and isinstance(h["bloques"], list):
                if _al_dia(h["bloques"]):
                    with contextlib.suppress(OSError):
                        guardar(p, h)
                return h
        except (FileNotFoundError, ValueError, KeyError, TypeError):
            pass
        return _reponer_pagina(oid, n, p)


DANADA = "Su imagen se dañó. Sube este manga otra vez."


def _reponer_pagina(oid, n, p):
    """Los datos de esta página se perdieron o se dañaron. Si su imagen está bien, se traduce otra vez; si no, queda marcada."""
    if not 1 <= n <= leer_obra(oid)["paginas"]:
        raise HTTPException(404, "No existe esa página")
    try:
        with Image.open(_img(oid, n, "original")) as im:
            im.load()
            (ancho, alto), estado, error = im.size, "espera", None
    except (OSError, ValueError, SyntaxError):
        ancho, alto, estado, error = 1000, 1400, "error", DANADA
    h = {"n": n, "archivo": "", "ancho": ancho, "alto": alto, "estado": estado, "error": error, "version": int(time.time()), "bloques": []}      # versión alta: la pantalla no muestra la imagen anterior
    guardar(p, h)
    if oid in _estados:
        _estados[oid][n - 1] = estado
        _revisar_completa(oid)
    elif leer_obra(oid).get("completa"):
        guardar_obra({**leer_obra(oid), "completa": False})
    if estado == "espera":
        cola_vision.put((oid, n))
    return h


def cambiar_pagina(oid, n, **campos):
    with candado:
        p = leer_pagina(oid, n)
        antes = p["estado"]
        p.update(campos)
        if p["estado"] == antes:
            guardar(DATOS / oid / f"{n:04d}.json", p)
            if antes == "lista":
                acomodar(oid)
            return p
        e = estados(oid, leer_obra(oid)["paginas"])
        e[n - 1] = p["estado"]
        if antes == "lista":           # primero se anota que ya no está completo, por si se corta justo aquí
            _revisar_completa(oid)
        guardar(DATOS / oid / f"{n:04d}.json", p)
        if p["estado"] == "lista":
            _revisar_completa(oid)
        if p["estado"] in ("lista", "error"):
            acomodar(oid)
        return p


def _img(oid, n, cual):
    return DATOS / oid / f"{n:04d}-{cual}.png"


def _abrir(p):
    with Image.open(p) as im:
        return np.array(im)


def _escribir(p: Path, a):
    t = p.with_suffix(".tmp")
    if a.ndim == 3 and (a[..., 0] == a[..., 1]).all() and (a[..., 1] == a[..., 2]).all():
        a = a[..., 0]
    Image.fromarray(a).save(t, "PNG", compress_level=3)
    reemplazar(t, p)


# ---------- trabajo ----------
def rotular(oid, n):
    """Vuelve a dibujar los textos de una página con su estado actual."""
    with dibujando:
        o, p = leer_obra(oid), leer_pagina(oid, n)
        if not p["bloques"]:
            shutil.copyfile(_img(oid, n, "original"), _img(oid, n, "final"))
        else:
            rgb = lambda c: np.array(Image.open(_img(oid, n, c)).convert("RGB"))
            _escribir(_img(oid, n, "final"), rotulado.componer(rgb("original"), rgb("limpia"), p["bloques"], _abrir(_img(oid, n, "formas")), o["ajustes"]))
        with candado:       # si alguien corrigió un texto mientras tanto, su cambio se respeta
            q = leer_pagina(oid, n)
            for a, b in zip(q["bloques"], p["bloques"]):
                a.update({k: b[k] for k in ("tam", "cabe", "marco") if k in b})
            return cambiar_pagina(oid, n, bloques=q["bloques"], version=q["version"] + 1)


def _puede_ver(t):
    """No se adelanta demasiado al traductor. El manga que se está viendo no espera por los demás."""
    return cola_texto.de(t[0]) < ADELANTO and (t[0] == Fila.foco or len(cola_texto.activas()) < plan().textos * ADELANTO) and _hay_sitio()


def _puede_traducir(t):
    """Un manga se traduce de una página en una y en orden: cada una necesita los diálogos de la anterior."""
    antes = (t[0], t[1] - 1)
    return t[0] not in haciendo(texto=True) and antes not in cola_texto.faltan and antes not in list(en_curso.values())


def _suelta(yo):
    with Fila.cambio:
        en_curso[yo] = None
        Fila.cambio.notify_all()       # quizá otro esperaba a que acabara esta página


def _tarea_vision(yo):
    while True:
        _suelta(yo)
        oid, n = cola_vision.get(yo, _puede_ver)
        try:
            o, p = leer_obra(oid), leer_pagina(oid, n)
            if p["estado"] != "espera":
                continue
            cambiar_pagina(oid, n, estado="analizando", error=None)
            a = o["ajustes"]
            try:
                img = np.array(Image.open(_img(oid, n, "original")).convert("RGB"))
            except (OSError, ValueError, SyntaxError) as e:
                raise Aviso(DANADA) from e
            bl, limpia, formas = vision.analizar(img, a["idioma"], a["derecha_a_izquierda"])
            _escribir(_img(oid, n, "limpia"), limpia)
            _escribir(_img(oid, n, "formas"), formas)
            cambiar_pagina(oid, n, bloques=bl, sentido=a["derecha_a_izquierda"], estado="por_traducir")
            cola_texto.put((oid, n))
        except HTTPException:
            pass     # la obra se borró mientras esperaba
        except Exception as e:
            _fallo(oid, n, e)


def _precalentar():
    """Carga el traductor mientras se analizan las imágenes: así no hay espera después."""
    try:
        traduccion.iniciar()
    except Exception:
        pass      # si de verdad falla, el error saldrá en la página al traducir


def _descansar():
    """Sin trabajo, Nijimiya no se queda con la memoria ocupada."""
    while True:
        time.sleep(20)
        sin_ver = not cola_vision.activas() and not any(t for k, t in list(en_curso.items()) if isinstance(k, str))
        if sin_ver:
            vision.descansar(120)
        if sin_ver and not cola_texto.activas() and not haciendo():
            traduccion.descansar(300)


def _libre():
    try:
        return shutil.disk_usage(DATOS).free
    except OSError:      # el disco no contesta: es como si no hubiera sitio, y se espera a que vuelva
        return 0


def _hay_sitio():
    return _libre() > 500_000_000


def _trabajando():
    return bool(haciendo() or cola_texto.activas() or (_hay_sitio() and (cola_vision.activas() or (not cola.pausada and cola.por_abrir()))))


def _despierta():
    """Mientras haya trabajo, Windows no suspende la computadora. La pantalla sí se puede apagar."""
    antes = None
    while True:
        if (ahora := _trabajando()) != antes:
            ctypes.windll.kernel32.SetThreadExecutionState(0x80000001 if ahora else 0x80000000)      # vale mientras viva este hilo
            antes = ahora
        time.sleep(3)


def _tarea_cola():
    """Abre el siguiente ZIP de la cola cuando al manga anterior le queda poco: así solo ocupa disco lo que ya toca."""
    while True:
        time.sleep(0.5)
        try:
            abiertos = haciendo() | {t[0] for t in cola_vision.activas() + cola_texto.activas()}
            if (len(cola_vision.activas()) < 6 or len(abiertos) < plan().textos) and (f := cola.tomar(_libre())):
                _abrir_zip(f)
        except Exception:
            traceback.print_exc()


def _abrir_zip(f):
    oid = f["id"]
    try:
        with open(cola.zip(oid), "rb") as z:
            o = _crear([(f["nombre"] + ".zip", z)], f["huella"], f["nombre"], f["ajustes"], oid, f["creada"], f.get("manda"))
        cola.cambiar(oid, estado="abierta", nombre=o["nombre"], paginas=o["paginas"], ignoradas=len(o["ignorados"]))
    except Exception as e:
        shutil.rmtree(DATOS / oid, ignore_errors=True)
        if getattr(e, "errno", None) == 28:      # se llenó el disco: espera su turno otra vez
            cola.cambiar(oid, estado="espera", intentos=0)
            return
        traceback.print_exc()
        cola.cambiar(oid, estado="mal", error=_por_que(e))
    cola.soltar(oid)


def _contexto(oid, n):
    """Últimos diálogos de la página anterior, para mantener el hilo y los nombres."""
    if n <= 1:
        return []
    try:
        return [f'{b["texto"]} => {b["traduccion"]}' for b in leer_pagina(oid, n - 1)["bloques"] if b["traduccion"] and b["tipo"] != "efecto"][-5:]
    except HTTPException:
        return []


def _tarea_texto(yo):
    global previa
    while True:
        _suelta(yo)
        if not _trabajando():
            previa = None       # el tiempo sin trabajo no cuenta para calcular cuánto falta
        oid, n = cola_texto.get(yo, _puede_traducir)
        try:
            o, p = leer_obra(oid), leer_pagina(oid, n)
            if p["estado"] != "por_traducir":
                continue
            a = o["ajustes"]
            bl = _en_orden(p, a["derecha_a_izquierda"])
            faltan = [b for b in bl if not b.get("a_mano")]      # lo que se corrigió a mano se queda como está
            if faltan:
                cambiar_pagina(oid, n, estado="cargando" if not traduccion.vivo() else "traduciendo")
                if not traduccion.vivo():
                    traduccion.iniciar()
                    previa = None          # cargar el modelo tampoco
                cambiar_pagina(oid, n, estado="traduciendo")
                r = traduccion.traducir([b["texto"] for b in faltan], [b["idioma"] for b in faltan], a["variante"], a["glosario"], _contexto(oid, n))
                for b, (t, d) in zip(faltan, r):
                    b["traduccion"], b["dudosa"], b["a_mano"] = t, d, False
            cambiar_pagina(oid, n, bloques=bl, sentido=a["derecha_a_izquierda"])
            rotular(oid, n)
            cambiar_pagina(oid, n, estado="lista", fallos=0)
            racha.clear()
            ahora = time.time()
            if previa:
                ritmo.append(ahora - previa)
            previa = ahora
        except HTTPException:
            pass
        except Exception as e:
            _fallo(oid, n, e)


def _en_orden(p, derecha_a_izquierda):
    """Los textos en orden de lectura. Si cambió el sentido desde que se analizó la página, se acomodan otra vez."""
    bl = p["bloques"]
    if p.get("sentido") == derecha_a_izquierda or len(bl) < 2:
        return bl
    cajas = [SimpleNamespace(burbuja=b["burbuja"], caja=b["caja"], b=b) for b in bl]
    return [c.b for c in ordenar(cajas, derecha_a_izquierda, p["alto"], p["ancho"])]


def _por_que(e):
    """Lo que se le dice a la persona. Un error de programación, en inglés, no le sirve: ese queda en el registro."""
    if isinstance(e, HTTPException) and isinstance(e.detail, str):
        return e.detail
    if isinstance(e, Aviso):
        return str(e)
    if getattr(e, "errno", None) == 28:
        return "Se llenó el disco. Libera espacio y reinténtalo."
    if isinstance(e, MemoryError) or "alloc" in str(e).lower():
        return "Faltó memoria. Cierra otros programas pesados y reinténtalo."
    return "Algo falló. Reinténtalo; si se repite, cierra Nijimiya y ábrelo otra vez."


def _fallo(oid, n, e):
    """La primera vez, la página vuelve a la fila y se intenta de nuevo al final. La segunda, queda marcada."""
    if not (DATOS / oid / "obra.json").exists():
        return      # se eliminó mientras se hacía: no es un fallo
    traceback.print_exc()
    motivo = _por_que(e)
    racha.append(oid)
    if len(racha) % 4 == 0:       # algo va mal con los modelos, no con una página: se cargan de nuevo
        vision.detener()
        traduccion.detener()
    if len(racha) >= 12 and len(set(racha)) > 2 and not cola.pausada:      # si es un solo manga, que siga con los demás
        cola.pausar(True, f"Fallaron páginas de varios mangas seguidos. {motivo}")
        racha.clear()
    try:
        p = leer_pagina(oid, n)
        _devolver(oid, p, motivo, 2)
    except HTTPException:
        pass
    except Exception:
        traceback.print_exc()      # pase lo que pase, sigue con la página siguiente


def _devolver(oid, p, motivo, tope):
    """Regresa una página a su fila, o la da por fallida si ya se intentó varias veces."""
    n, fallos = p["n"], p.get("fallos", 0) + 1
    if fallos >= tope:
        cambiar_pagina(oid, n, estado="error", error=motivo, fallos=0)
    elif p["estado"] in ("espera", "analizando"):
        cambiar_pagina(oid, n, estado="espera", fallos=fallos)
        cola_vision.put((oid, n))
    else:
        cambiar_pagina(oid, n, estado="por_traducir", fallos=fallos)
        cola_texto.put((oid, n))


# ---------- la carpeta «Mangas de Nijimiya» ----------
por_acomodar: dict[str, float] = {}      # mangas cuyo ZIP hay que revisar, y a partir de cuándo
algo_que_acomodar = threading.Condition()


def acomodar(oid, en=4):
    """Pide que el ZIP de ese manga se ponga al día. en: segundos de espera, para no rehacerlo con cada cambio de una corrección."""
    if estante.raiz:
        with algo_que_acomodar:
            por_acomodar[oid] = time.monotonic() + en
            algo_que_acomodar.notify_all()


def _tarea_estante():
    while True:
        with algo_que_acomodar:
            while not (toca := [i for i, t in por_acomodar.items() if t <= time.monotonic()]):
                algo_que_acomodar.wait(0.5 if por_acomodar else None)
            del por_acomodar[toca[0]]
        try:
            if not _al_estante(toca[0]):
                acomodar(toca[0], 60)      # no hay sitio en el disco
        except HTTPException:
            pass      # se eliminó
        except OSError as e:      # lo más común: el ZIP está abierto en otro programa
            print("El ZIP de", toca[0], "tendrá que esperar:", e, flush=True)
            acomodar(toca[0], 60)
        time.sleep(0.002)      # al abrir se revisan todos: que nadie espere por esto


def _primera(o, clase):
    return next((k for k in o.get("etiquetas", []) if etiquetas.clase(k) == clase), None)


def _lugar(o):
    nombre = lambda clase: (k := _primera(o, clase)) and etiquetas.buscar(k)["nombre"]
    return estante.lugar(nombre("autor"), nombre("serie") or historia_de(o["nombre"]), o["nombre"])


def _firma(oid):
    """Cambia cuando cambia el dibujo de alguna página."""
    with os.scandir(DATOS / oid) as d:
        return hashlib.sha256(repr(sorted((x.name, x.stat().st_mtime_ns, x.stat().st_size) for x in d if x.name.endswith("-final.png"))).encode()).hexdigest()[:16]


def _al_estante(oid):
    """Lleva el ZIP de un manga a su carpeta y, si ya terminó y algo cambió, lo hace de nuevo. False: ahora no se puede."""
    ocupadas = lambda: {o["zip"]["ruta"].casefold() for o in todas() if o["id"] != oid and o.get("zip")}
    with candado:
        o = leer_obra(oid)
        z = o.get("zip")
        if z and not estante.esta(z["ruta"]):
            z = None
        if z and (r := estante.mover(z["ruta"], _lugar(o), ocupadas())) != z["ruta"]:
            z = {**z, "ruta": r}
            guardar_obra({**o, "zip": z})
        e = set(estados(oid, o["paginas"]))
    if "lista" not in e or e - {"lista", "error"} or oid in pintando or o.get("por_pintar"):
        return True      # le falta algo; al terminar se vuelve a pedir
    firma = _firma(oid)
    if z and z["firma"] == firma:
        return True
    hojas = _hojas_para_llevar(o)
    if _libre() < 1_000_000_000 + sum(p.stat().st_size for p in hojas if p):
        return False
    t = estante.escribir(oid, hojas)
    try:
        with candado:
            o = leer_obra(oid)      # si se eliminó mientras tanto, aquí termina
            ruta = z["ruta"] if z and estante.esta(z["ruta"]) else estante.hueco(_lugar(o), ocupadas())
            estante.poner(t, ruta)
            guardar_obra({**o, "zip": {"ruta": ruta, "firma": firma}})
    finally:
        t.unlink(missing_ok=True)
    return True


def _hojas_para_llevar(o):
    """Las páginas traducidas. La que no se ha podido traducir va como en el original, para que no falte ninguna."""
    return [next((p for p in (_img(o["id"], n, "final"), _img(o["id"], n, "original")) if p.exists()), None) for n in range(1, o["paginas"] + 1)]


def _reanudar():
    """Si la app se cerró a medias, sigue donde iba."""
    lugar = {f["id"]: i for i, f in enumerate(cola.fichas)}
    for o in sorted(todas(), key=lambda o: lugar.get(o["id"], -1)):      # primero los sueltos; después la cola, en su orden
        try:
            if o.get("por_pintar"):
                _pintar(o["id"])
            for n, e in enumerate(estados(o["id"], o["paginas"]), 1):
                if e == "espera":
                    cola_vision.put((o["id"], n))
                elif e == "por_traducir":
                    cola_texto.put((o["id"], n))
                elif e not in ("lista", "error"):       # se estaba haciendo: si siempre se cierra en la misma, se deja y se sigue
                    _devolver(o["id"], leer_pagina(o["id"], n), "Nijimiya se cerró varias veces al hacer esta página.", 3)
        except (HTTPException, OSError, ValueError, KeyError, TypeError):
            traceback.print_exc()      # un manga dañado no impide abrir los demás


def _siempre(f, *a):
    """Un trabajador que no se muere: si algo que nadie esperaba lo tumba, se anota y empieza otra vez."""
    while True:
        try:
            f(*a)
        except Exception:
            traceback.print_exc()
            time.sleep(2)


@asynccontextmanager
async def vida(app):
    DATOS.mkdir(parents=True, exist_ok=True)
    print(" ", *graficas(), plan(), sep="\n  ", flush=True)      # queda en nijimiya.log
    for d in DATOS.iterdir():       # restos de mangas eliminados o de una subida cortada
        if re.fullmatch(r"[0-9a-f]{10}", d.name) and not (d / "obra.json").exists():
            if copia(d / "obra.json").exists():      # al eliminar un manga la copia se quita primero: aquí se perdió el original
                with contextlib.suppress(OSError):      # con el disco lleno no se puede ahora: se intenta la próxima vez
                    shutil.copyfile(copia(d / "obra.json"), d / "obra.json")
            else:
                shutil.rmtree(d, ignore_errors=True)
    abiertas = {o["id"]: o["paginas"] for o in todas()}
    cola.cargar(lambda oid: abiertas.get(oid, 0), AJUSTES)
    etiquetas.cargar({k.partition(":")[0] for o in todas() for k in o.get("etiquetas", [])})
    estante.abrir()
    for o in todas():
        acomodar(o["id"], 5)
    _reanudar()
    for f, *a in [(_tarea_estante,), (_tarea_cola,), (_despierta,), (_descansar,)] + [(_tarea_vision, f"vision{i}") for i in range(plan().paginas)] + [(_tarea_texto, i) for i in range(plan().textos)]:
        threading.Thread(target=_siempre, args=(f, *a), daemon=True).start()
    threading.Thread(target=_poner_paginas_al_dia, daemon=True).start()
    yield
    vision.detener()
    traduccion.detener()


app = FastAPI(lifespan=vida, docs_url=None, redoc_url=None, openapi_url=None)
LOCALES = {"localhost", "127.0.0.1"}
DESDE = time.time()      # cambia cada vez que Nijimiya se enciende: así la pantalla sabe que debe cargarse otra vez


@app.middleware("http")
async def solo_local(req: Request, sigue):
    """Ninguna página web ajena puede usar este servidor desde el navegador."""
    casa = (req.headers.get("host") or "").split(":")[0]
    origen = req.headers.get("origin")
    if casa not in LOCALES or (origen and re.sub(r"^https?://|:\d+$", "", origen) not in LOCALES):
        return JSONResponse({"detail": "Solo se puede usar desde esta computadora"}, 403)
    r = await sigue(req)
    if "cache-control" not in r.headers:      # la pantalla se revisa siempre: tras actualizar no queda una versión vieja
        r.headers["Cache-Control"] = "no-store" if req.url.path.startswith("/api/") else "no-cache"
    return r


# ---------- API ----------
def _preparar(datos, destino: Path):
    """Deja la página en PNG con su miniatura. Devuelve su tamaño, o None si es muy chica."""
    im = abrir(io.BytesIO(datos))
    if min(im.size) < 64:
        return None
    im.save(destino, "PNG", compress_level=1)
    mini(im).save(destino.with_suffix(".jpg"), "JPEG", quality=85)
    return im.size


def _ajustes(texto):
    return {**AJUSTES, **{k: v for k, v in json.loads(texto).items() if k in AJUSTES}}


MUCHAS = 5000
LLENO = "Se llenó el disco. Libera espacio y agrega este manga otra vez."


@app.post("/api/obras")
async def crear_obra(req: Request):
    return await _sueltas(req, _subir)


async def _sueltas(req, hacer):
    """Recibe un formulario con archivos y se los pasa a hacer(archivos, nombre, ajustes)."""
    pesa = int(req.headers.get("content-length") or 0)
    if _libre() < 2 * pesa + 700_000_000:
        raise HTTPException(507, "No hay espacio en el disco para este manga. Libera espacio y agrégalo otra vez.")
    try:
        async with req.form(max_files=MUCHAS, max_fields=20) as f:
            archivos = [x for x in f.getlist("archivos") if not isinstance(x, str)]
            if not archivos:
                raise HTTPException(400, "No recibí ningún archivo.")
            return await run_in_threadpool(hacer, archivos, str(f.get("nombre") or ""), str(f.get("ajustes") or "{}"))
    except StarletteHTTPException as e:
        if "Too many files" in str(e.detail):
            raise HTTPException(413, f"Son demasiadas imágenes de una vez. Agrégalas en grupos de hasta {MUCHAS:,}, o ponlas en un ZIP.") from None
        raise
    except OSError as e:
        if e.errno == 28:      # se llenó mientras llegaban
            raise SinEspacio(507, LLENO) from None
        raise


def _subir(archivos, nombre, ajustes):
    archivos = sorted(archivos, key=lambda f: orden_natural(f.filename or ""))
    h = hashlib.sha256()
    for f in archivos:
        h.update(hashlib.file_digest(f.file, "sha256").digest())
        f.file.seek(0)
    huella = h.hexdigest()
    with subiendo:       # soltar dos veces el mismo capítulo abre el que ya está
        while True:
            with candado:
                igual = [f for f in cola.fichas if f["huella"] == huella]
                cola.quitar(*[f["id"] for f in igual if f["estado"] in ("espera", "mal")])      # lo quiere ya: no espera su turno
            if not any(f["estado"] == "abriendo" for f in igual):
                break
            time.sleep(0.1)      # la cola lo está abriendo ahora mismo
        for o in todas():
            if o.get("huella") == huella:
                mirar(o["id"])
                return {**o, "ignorados": [], "repetida": True}
        o = _crear([(f.filename or "", f.file) for f in archivos], huella, nombre, _ajustes(ajustes))
    mirar(o["id"])
    return o


subiendo = threading.Lock()


def _crear(archivos, huella, nombre, aj, oid=None, creada=None, manda=None):
    """archivos: (nombre, archivo abierto) en orden. manda: el nombre, el autor y la historia que escribió la persona."""
    oid = oid or uuid.uuid4().hex[:10]
    try:
        return _copiar(archivos, huella, nombre, aj, oid, creada, manda or {})
    except Exception as e:
        shutil.rmtree(DATOS / oid, ignore_errors=True)      # lo que quedó a medias no ocupa disco
        if getattr(e, "errno", None) == 28:
            raise SinEspacio(507, LLENO) from None
        raise


class SinEspacio(HTTPException):
    errno = 28


def _copiar(archivos, huella, nombre, aj, oid, creada, manda):
    d = DATOS / oid
    d.mkdir(parents=True, exist_ok=True)
    n, malos = 0, []

    def hacer(x):
        k, (nom, datos) = x
        try:
            return nom, _preparar(datos, d / f"sube-{k}.png")
        except Exception as e:
            if getattr(e, "errno", None) == 28:      # disco lleno: no es culpa de la imagen
                raise
            malos.append(nom)
            return nom, None

    def hojas():
        for nom, f in archivos:
            try:
                yield from imagenes_de(nom, f, malos)
            except Exception:
                malos.append(nom)

    with ThreadPoolExecutor(6) as grupo:
        todas = enumerate(hojas())
        while tanda := list(itertools.islice(todas, 24)):      # por tandas, para no llenar la memoria
            for (k, _), (nom, tam) in zip(tanda, grupo.map(hacer, tanda)):
                if not tam:
                    continue
                n += 1
                (d / f"sube-{k}.png").replace(_img(oid, n, "original"))
                (d / f"sube-{k}.jpg").replace(d / f"{n:04d}-mini-0.jpg")
                guardar(d / f"{n:04d}.json", {"n": n, "archivo": nom, "ancho": tam[0], "alto": tam[1], "estado": "espera", "error": None, "version": 0, "bloques": []})
    if not n:
        raise HTTPException(400, "No encontré imágenes que pueda abrir. Usa PNG, JPG, WEBP, o un ZIP o CBZ con imágenes.")
    primero = Path(archivos[0][0]).stem
    o = {"id": oid, "nombre": nombre.strip()[:250] or (primero if len(archivos) == 1 else f"{primero} y {n - 1} más"), "paginas": n, "creada": creada or time.time(), "ajustes": aj, "huella": huella}
    if len(archivos) == 1 and Path(archivos[0][0]).suffix.lower() in COMPRIMIDOS:      # el nombre y la ficha de un ZIP suelen decir de quién es
        _fichar(o, del_zip(archivos[0][1]), manda)
    o["nombre"] = o["nombre"][:120]
    guardar_obra(o)
    for i in range(1, n + 1):
        cola_vision.put((oid, i))
    threading.Thread(target=_precalentar, daemon=True).start()
    return {**o, "ignorados": malos}


def _estados_o_nada(o):
    try:
        return list(estados(o["id"], o["paginas"]))
    except (HTTPException, OSError, ValueError, KeyError, TypeError):
        return None


@app.get("/api/obras")
def obras():
    r = []
    activas = haciendo()
    with candado:
        listas = [(o, _estados_o_nada(o)) for o in todas()]
    for o, est in listas:
        if est is None:
            continue
        r.append({**o, "listas": est.count("lista"), "errores": est.count("error"), "activa": o["id"] in activas, "en_cola": cola.ficha(o["id"]) is not None, "detenida": cola.detenida(o["id"])})
    return sorted(r, key=lambda o: -max(o["creada"], o.get("leida_en", 0)))      # lo último que se subió o se leyó, primero


# ---------- cola de ZIP ----------
@app.post("/api/cola")
async def encolar(req: Request, nombre: str, lote: float, i: int, ajustes: str = "{}", borrador: bool = False, autor: str | None = None, historia: str | None = None):
    """Recibe un ZIP. lote e i: cuándo se soltó el grupo y qué lugar ocupa, para que la biblioteca respete el orden.
    borrador: todavía no entra a la fila. autor e historia: la carpeta donde se soltó."""
    aj, oid, h = _ajustes(ajustes), uuid.uuid4().hex[:10], hashlib.sha256()
    lote = lote if 0 < lote < 1e11 else time.time()
    if i == 0 and not borrador:
        _cola_nueva()
    llega = cola.carpeta / f"{oid}.sube"
    try:
        if _libre() < int(req.headers.get("content-length") or 0) + 2_000_000_000:
            raise HTTPException(507, "Ya no hay espacio en el disco para más archivos.")
        with open(llega, "wb") as f:
            async for trozo in req.stream():
                f.write(trozo)
                h.update(trozo)
        return await run_in_threadpool(_encolar, llega, oid, Path(nombre).stem.strip()[:250] or "Manga", hashlib.sha256(h.digest()).hexdigest(), aj, lote - i / 1000, borrador, _manda(None, autor, historia))
    finally:
        llega.unlink(missing_ok=True)


def _cola_nueva():
    """Si ya había terminado todo, lo de antes deja la lista."""
    if (v := ver_cola())["hechas"] == v["paginas"]:
        limpiar()
        cola.pausar(False)


@app.post("/api/cola/imagenes")
async def encolar_imagenes(req: Request, lote: float, i: int, autor: str | None = None, historia: str | None = None):
    """Las imágenes sueltas son un solo manga: se guardan en un ZIP y siguen el mismo camino que los demás."""
    def en_zip(archivos, nombre, ajustes):
        oid, vistos = uuid.uuid4().hex[:10], set()
        llega = cola.carpeta / f"{oid}.sube"
        archivos = sorted((a for a in archivos if Path(a.filename or "").suffix.lower() in IMAGENES), key=lambda a: orden_natural(a.filename))
        if not archivos:
            raise HTTPException(400, "No encontré imágenes que pueda abrir. Usa PNG, JPG, WEBP, o un ZIP o CBZ con imágenes.")
        try:
            with zipfile.ZipFile(llega, "w", zipfile.ZIP_STORED) as z:
                for k, a in enumerate(archivos):
                    n = Path(a.filename).name
                    with z.open(zipfile.ZipInfo(n if n not in vistos else f"{Path(n).stem} {k}{Path(n).suffix}"), "w", force_zip64=True) as f:      # sin fecha: las mismas imágenes dan el mismo ZIP
                        shutil.copyfileobj(a.file, f, 1 << 20)
                    vistos.add(n)
            uno = Path(archivos[0].filename).stem
            nombre = nombre.strip()[:250] or (uno if len(archivos) == 1 else f"{uno} y {len(archivos) - 1} más")
            return _encolar(llega, oid, nombre, fila_zip.huella(llega), _ajustes(ajustes), lote - i / 1000, True, _manda(None, autor, historia))
        finally:
            llega.unlink(missing_ok=True)
    return await _sueltas(req, en_zip)


def _manda(nombre, autor, historia):
    """Lo que la persona dice de un manga antes de traducirlo. autor: varios, separados por comas. Vacío es que no lleva; None, que no dijo nada."""
    m = {}
    if nombre is not None and (n := re.sub(r"\s+", " ", nombre).strip()[:120]):
        m["nombre"] = n
    if autor is not None:
        m["autor"] = partir(autor[:500])
    if historia is not None:
        m["serie"] = [h] if (h := re.sub(r"\s+", " ", historia).strip()[:100]) else []
    return m


CARPETAS = {"autor": "autor", "serie": "historia"}


def _datos(nombre, ficha, manda):
    """(título, {clase: [nombres]}, {clase: [nombres]}): cómo se llama un manga, el autor y la historia que lleva, y los que su archivo propone.
    Lo que dice el archivo solo se pone si la persona ya había creado ese autor o esa historia; si no, se le propone."""
    titulo, d = del_nombre(nombre)
    d, lleva, propone = {**d, **ficha}, {}, {}
    for clase in CARPETAS:
        dice = d.get(clase, [])
        hay = etiquetas.buscadas({clase: dice})
        lleva[clase] = manda[clase] if clase in manda else [etiquetas.buscar(i)["nombre"] for i in hay] if len(hay) == len(dice) else []
        if dice and not lleva[clase]:
            propone[clase] = dice
    return manda.get("nombre") or titulo[:120], lleva, propone


def _dice(f):
    """Un ZIP que todavía no se traduce: cómo se va a llamar, qué autor e historia lleva, y los que propone su archivo."""
    titulo, lleva, propone = _datos(f["nombre"], f.get("dice", {}), f.get("manda") or {})
    escrito = lambda d: {campo: ", ".join(d.get(clase, [])) for clase, campo in CARPETAS.items()}
    return {"nombre": titulo, **escrito(lleva), "propone": escrito(propone)}


def _encolar(zip_nuevo, oid, nombre, huella, aj, creada, borrador=False, manda=None):
    igual = next((x for x in cola.fichas if x["huella"] == huella), None)
    if igual and igual["estado"] == "mal":
        cola.quitar(igual["id"])
    elif otro := igual or next((o for o in todas() if o.get("huella") == huella), None):
        return {"repetido": True, "id": otro["id"], "borrador": bool(otro.get("borrador"))}
    f, portada = fila_zip.nueva(oid, nombre, huella, aj, creada, borrador=borrador, manda=manda or {}), None
    try:
        f["paginas"], f["pesara"], portada, f["ignoradas"] = fila_zip.revisar(zip_nuevo)
        f["dice"] = {k: v for k, v in del_zip(zip_nuevo).items() if k in ("autor", "serie")}
        zip_nuevo.replace(cola.zip(oid))
    except ValueError as e:
        f.update(estado="mal", error=str(e))
    cola.agregar(f, portada)
    return {"repetido": False, "error": f["error"]}


@app.patch("/api/cola")
def cambiar_borradores(c: dict):
    """Corrige el nombre, el autor o la historia de uno o varios antes de traducirlos."""
    datos = [c.get(k) for k in ("nombre", "autor", "historia")]
    ids = c.get("ids") or []
    if not isinstance(ids, list) or not all(isinstance(x, str) for x in ids + [d for d in datos if d is not None]):
        raise HTTPException(400, "Esos datos no se pueden usar.")
    cola.dictar(set(ids), _manda(*datos))
    return ver_cola()


@app.post("/api/cola/empezar")
def empezar_cola(c: dict):
    """La persona pulsó «Traducir»: los borradores entran a la fila. sigue: es otro del mismo grupo, que se terminó de copiar después."""
    if not c.get("sigue") and any(f["estado"] == "espera" for f in cola.borradores()):
        _cola_nueva()
    with candado:
        for f in cola.borradores():      # los autores y las historias que escribió la persona nacen aquí, no mientras los escribe
            if not f["error"]:
                titulo, lleva, _ = _datos(f["nombre"], f.get("dice", {}), f.get("manda") or {})
                f["manda"] = {"nombre": titulo, **lleva}
                etiquetas.asegurar(lleva)
        cola.empezar(_ajustes(json.dumps(c.get("ajustes") or {})))
    return ver_cola()


def _ver(f, activas):
    v = {k: f[k] for k in ("id", "nombre", "paginas", "ignoradas", "error", "estado")} | {"abierta": False, "listas": 0, "errores": 0}
    if f["estado"] != "abierta":
        v["nombre"], lleva, _ = _datos(f["nombre"], f.get("dice", {}), f.get("manda") or {})
        v["etiquetas"] = etiquetas.buscadas(lleva)      # así ya se ve en su lugar del librero
    else:
        est = estados(f["id"], f["paginas"])
        v.update(abierta=True, listas=est.count("lista"), errores=est.count("error"))
        lista = v["listas"] + v["errores"] == f["paginas"]
        v["estado"] = "lista" if lista else "traduciendo" if f["id"] in activas or v["listas"] else "espera"
    return v


@app.get("/api/cola")
def ver_cola():
    activas = haciendo()
    with candado:
        v = []
        for f in cola.fichas:
            if f.get("borrador"):
                continue
            try:
                v.append(_ver(f, activas))
            except (HTTPException, OSError, ValueError, KeyError, TypeError):
                traceback.print_exc()      # un manga dañado no deja la pantalla vacía
        por_abrir, siguiente = sum(f["pesara"] for f in cola.por_abrir()), next(iter(cola.por_abrir()), None)
    buenas = [x for x in v if x["estado"] != "mal"]
    total, hechas = sum(x["paginas"] for x in buenas), sum(x["listas"] + x["errores"] for x in buenas)
    libre = _libre()
    return {
        "borradores": [{k: f.get(k) for k in ("id", "paginas", "error")} | {"ignoradas": f.get("ignoradas", 0)} | _dice(f) for f in cola.borradores()],
        "mangas": v, "pausada": cola.pausada, "motivo": cola.motivo, "paginas": total, "hechas": hechas,
        "listos": sum(x["estado"] == "lista" and x["listas"] > 0 for x in v), "problemas": sum(x["estado"] == "mal" or x["errores"] > 0 for x in v),
        "falta": round((total - hechas) * sum(ritmo) / len(ritmo)) if len(ritmo) > 3 else None,
        "libre": libre, "pesara": por_abrir, "sin_sitio": bool(siguiente and not cola.cabe(siguiente, libre)) or (hechas < total and not _hay_sitio()),
        "trabajando": hechas < total and not cola.pausada, "lleno": not _hay_sitio(),
    }


@app.post("/api/cola/pausa")
def pausar_cola(cambio: dict):
    global previa
    fallo, si = cola.motivo, bool(cambio.get("pausada"))
    cola.pausar(si)
    previa = None
    racha.clear()
    return reintentar_cola() if fallo and not si else ver_cola()


@app.post("/api/cola/limpiar")
def limpiar():
    """Quita de la lista lo que ya terminó bien. Los mangas siguen en la biblioteca."""
    cola.quitar(*[x["id"] for x in ver_cola()["mangas"] if x["estado"] == "lista" and not x["errores"]])
    return ver_cola()


@app.post("/api/cola/reintentar")
def reintentar_cola():
    for x in ver_cola()["mangas"]:
        if x["errores"]:
            _rehacer(x["id"], [n for n, e in enumerate(estados(x["id"], x["paginas"]), 1) if e == "error"])
    return ver_cola()


@app.post("/api/cola/{oid}/primero")
def primero_cola(oid: str):
    cola.primero(oid)
    return ver_cola()


@app.post("/api/cola/orden")
def ordenar_cola(c: dict):
    """La persona los acomodó: así se traducen los que esperan."""
    cola.ordenar([str(i) for i in c.get("ids") or []])
    return ver_cola()


@app.delete("/api/cola/borradores")
def vaciar_borradores():
    cola.quitar(*[f["id"] for f in cola.borradores()])
    return ver_cola()


@app.delete("/api/cola/{oid}")
def quitar_cola(oid: str):
    """Solo lo que aún no se abre: lo demás ya es un manga y se quita desde la biblioteca."""
    f = cola.ficha(oid)
    if f and f["estado"] in ("espera", "mal"):
        cola.quitar(oid)
    return ver_cola()


@app.get("/api/cola/{oid}/mini.jpg")
def portada_cola(oid: str):
    p = cola.portada(oid) if re.fullmatch(r"[0-9a-f]{10}", oid) else None
    if not p or not p.exists():
        raise HTTPException(404)
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"})


# ---------- etiquetas ----------
def _con_pausas(ids):
    """Para cambiar cientos de mangas de una vez sin que la pantalla ni el traductor se queden esperando."""
    for k, i in enumerate(ids or []):
        if k % 10 == 9:
            time.sleep(0.002)
        yield i


def _etiquetar(o, claves):
    """Deja en un manga esas etiquetas, sin repetir y solo las que existen."""
    claves = list(dict.fromkeys(k for k in claves if etiquetas.vale(k)))
    if claves != o.get("etiquetas", []):
        guardar_obra({**leer_obra(o["id"]), "etiquetas": claves})


def _fichar(o, ficha, manda):
    """Pone a un manga nuevo el nombre, el autor y la historia que escribió la persona, y las etiquetas de su ficha que ya existan. Lo que propone su archivo se guarda, por si luego lo quiere usar."""
    titulo, lleva, propone = _datos(o["nombre"], {k: v for k, v in ficha.items() if k in CARPETAS}, manda)
    o["nombre"] = titulo
    o["etiquetas"] = [*etiquetas.asegurar(lleva), *etiquetas.buscadas({"etiqueta": ficha.get("etiqueta", [])})]
    if propone:
        o["propone"] = propone


def _o_dice(f, *a):
    try:
        return f(*a)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.get("/api/etiquetas")
def ver_etiquetas():
    return etiquetas.ver()


@app.post("/api/etiquetas")
def crear_etiqueta(e: dict):
    with candado:
        nueva = _o_dice(etiquetas.crear, e.get("nombre"), e.get("femenino"), e.get("grupo"), e.get("clase", "etiqueta"))
        if e.get("autor"):
            _o_dice(etiquetas.cambiar, nueva["id"], nueva["nombre"], None, "", _autor(e["autor"]))
    return {**etiquetas.ver(), "nueva": nueva["id"]}


def _en_cola(e, nombre):
    """Los mangas que esperan en la cola guardan los nombres de su autor y de su historia, no sus claves."""
    if e["clase"] in CARPETAS:
        cola.renombrar(e["clase"], lambda n: igual(e["clase"], n) == igual(e["clase"], e["nombre"]), nombre)


def _autor(nombre):
    """El autor que se escribió al crear una historia. Si no existía, se crea."""
    return next(iter(etiquetas.asegurar({"autor": [str(nombre)]})), None)


@app.post("/api/secciones")
def crear_seccion(c: dict):
    _o_dice(etiquetas.seccion, c.get("nombre"), None, c.get("etiquetas") or [])
    return etiquetas.ver()


@app.patch("/api/secciones")
def cambiar_seccion(c: dict):
    _o_dice(etiquetas.seccion, c.get("nombre"), str(c.get("antes")), c.get("etiquetas"))
    return etiquetas.ver()


@app.delete("/api/secciones")
def borrar_seccion(nombre: str):
    etiquetas.borrar_seccion(nombre)
    return etiquetas.ver()


@app.post("/api/etiquetas/propuestas")
def usar_propuestas(c: dict):
    """La persona aceptó el autor y la historia que dicen los archivos de esos mangas."""
    n = 0
    for oid in _con_pausas(c.get("obras")):
        with candado:
            try:
                o = leer_obra(str(oid))
            except HTTPException:
                continue
            usa = {k: v for k, v in (o.pop("propone", None) or {}).items() if not _primera(o, k)}
            if usa:
                n += 1
                guardar_obra({**o, "etiquetas": [*o.get("etiquetas", []), *etiquetas.asegurar(usa)]})
    return {**etiquetas.ver(), "cuantos": n}


@app.post("/api/etiquetas/{i}/juntar")
def juntar_etiquetas(i: str, c: dict):
    """Dos nombres para lo mismo: los mangas de i pasan a la otra, e i desaparece."""
    con = str(c.get("con"))
    with candado:
        a, b = etiquetas.buscar(i), etiquetas.buscar(con)
        if not a or not b or a is b or a["clase"] != b["clase"] or a["clase"] == "etiqueta":
            raise HTTPException(409, "Esas dos no se pueden juntar.")
        for o in todas():
            if i in (k := o.get("etiquetas", [])):
                _etiquetar(o, [con if x == i else x for x in k])
        etiquetas.borrar(i, con)
        _en_cola(a, b["nombre"])
    return etiquetas.ver()


@app.post("/api/etiquetas/asignar")
def asignar_etiquetas(c: dict):
    """Pone y quita etiquetas en uno o en muchos mangas a la vez."""
    poner, quitar = [str(k) for k in c.get("poner") or []], {str(k) for k in c.get("quitar") or []}
    mueve = any(etiquetas.clase(k) == "serie" for k in poner)      # un manga está en una sola historia: la nueva reemplaza a la anterior
    for oid in _con_pausas(c.get("obras")):
        with candado:
            try:
                o = leer_obra(str(oid))
            except HTTPException:
                continue      # se eliminó mientras tanto
            tenia = o.get("etiquetas", [])
            _etiquetar(o, [k for k in tenia if k not in quitar and not (mueve and k not in poner and etiquetas.clase(k) == "serie")] + poner)
    return etiquetas.ver()


@app.patch("/api/etiquetas/{i}")
def cambiar_etiqueta(i: str, c: dict):
    with candado:
        antes = etiquetas.buscar(i)
        if not antes:
            raise HTTPException(404, "Esa etiqueta ya no existe.")
        e = _o_dice(etiquetas.cambiar, i, c.get("nombre", antes["nombre"]), c.get("femenino", antes["femenino"]), c.get("grupo", antes["grupo"]),
                    antes.get("autor") if "autor" not in c else _autor(c["autor"]) if c["autor"] else None)
        if antes["femenino"] is not None and e["femenino"] is None:      # se quedó sin variantes
            for o in todas():
                _etiquetar(o, [i if k in (f"{i}:m", f"{i}:f") else k for k in o.get("etiquetas", [])])
        if e["clase"] in CARPETAS:      # su carpeta también cambia de nombre
            _en_cola(antes, e["nombre"])
            for o in todas():
                if i in o.get("etiquetas", []):
                    acomodar(o["id"], 0)
    return etiquetas.ver()


@app.delete("/api/etiquetas/{i}")
def borrar_etiqueta(i: str):
    with candado:
        if e := etiquetas.buscar(i):
            _en_cola(e, None)
        etiquetas.borrar(i)
        for o in todas():
            _etiquetar(o, o.get("etiquetas", []))
    return etiquetas.ver()


@app.get("/api/obras/{oid}")
def obra(oid: str):
    o = leer_obra(oid)
    mirar(oid)
    t = haciendo(texto=True)
    return {**o, "ritmo": round(sum(ritmo) / len(ritmo), 1) if len(ritmo) > 1 else None, "pintando": oid in pintando, "ocupado_en_otra": len(t - {oid}) == traduccion.A_LA_VEZ, "hojas": [leer_pagina(oid, i) for i in range(1, o["paginas"] + 1)]}


@app.patch("/api/obras/{oid}")
def cambiar_obra(oid: str, cambio: dict):
    with candado:
        o = leer_obra(oid)
        if str(cambio.get("nombre", "")).strip():
            o["nombre"] = str(cambio["nombre"]).strip()[:120]
            cola.cambiar(oid, nombre=o["nombre"])
        nuevos = {k: v for k, v in (cambio.get("ajustes") or {}).items() if k in AJUSTES}
        visual = any(o["ajustes"].get(k) != nuevos[k] for k in ("fuente", "mayusculas", "efectos") if k in nuevos)
        o["ajustes"].update(nuevos)
        if visual:
            o["por_pintar"] = True      # si Nijimiya se cierra a medias, sigue al abrirlo
        guardar_obra(o)
    if visual:
        a_la_vista = min(max(1, int(cambio.get("pagina") or 1)), o["paginas"])
        if leer_pagina(oid, a_la_vista)["estado"] == "lista":
            rotular(oid, a_la_vista)
        _pintar(oid, a_la_vista)
    return obra(oid)


pintando: dict[str, object] = {}


def _pintar(oid, ya=0):
    """Dibuja otra vez todas las páginas con la letra nueva, sin que nadie espere. ya: la que se acaba de dibujar."""
    yo = pintando[oid] = object()
    threading.Thread(target=_tarea_pintar, args=(oid, ya, yo), daemon=True).start()


def _tarea_pintar(oid, ya, yo):
    try:
        for n in sorted(range(1, leer_obra(oid)["paginas"] + 1), key=lambda n: (n < ya, n)):      # primero las que siguen a la que se ve
            if pintando.get(oid) is not yo:
                return      # hubo otro cambio, que empezó de nuevo
            try:
                if n != ya and leer_pagina(oid, n)["estado"] == "lista":
                    rotular(oid, n)
            except (OSError, ValueError, KeyError, TypeError, RuntimeError):
                traceback.print_exc()      # esa se queda como estaba
        with candado:
            if pintando.get(oid) is yo:
                guardar_obra({k: v for k, v in leer_obra(oid).items() if k != "por_pintar"})
    except HTTPException:
        pass      # se eliminó mientras tanto
    finally:
        with candado:
            if pintando.get(oid) is yo:
                del pintando[oid]
                acomodar(oid)


@app.post("/api/obras/{oid}/lectura")
def lectura(oid: str, cambio: dict):
    """Recuerda en qué página va la lectura."""
    with candado:
        o = leer_obra(oid)
        n = cambio.get("pagina")
        if not isinstance(n, int) or not 1 <= n <= o["paginas"]:
            raise HTTPException(400, "No existe esa página")
        antes, o["leida"], o["leida_en"] = o.get("leida") or 0, n, time.time()
        guardar_obra(o)
        if n > antes:
            with contextlib.suppress(OSError):      # con el disco lleno solo se pierde la cuenta
                _contar(n - antes if n - antes <= DE_UN_SALTO else 0, n == o["paginas"])
    return {"ok": True}


LEIDO = DATOS / "leido.json"      # {"2026-12": [páginas, mangas]}
DE_UN_SALTO = 10      # quien avanza más que esto de una vez no las leyó


def _leido():
    return leer_seguro(LEIDO, lambda d: all(len(v) == 2 for v in d.values())) or {}


def _contar(paginas, termino):
    d, mes = _leido(), time.strftime("%Y-%m")
    p, m = d.get(mes, [0, 0])
    guardar_seguro(LEIDO, {**d, mes: [p + paginas, m + termino]})


@app.delete("/api/obras/{oid}")
def borrar_obra(oid: str):
    with candado:
        d, o = _carpeta(oid), leer_obra(oid)
        if estante.raiz and (z := o.get("zip")):
            try:
                estante.quitar(z["ruta"])
            except PermissionError:
                raise HTTPException(409, f"«{Path(z['ruta']).name}» está abierto en otro programa. Ciérralo e inténtalo otra vez.") from None
        copia(d / "obra.json").unlink(missing_ok=True)
        (d / "obra.json").unlink()        # desde aquí ya no existe para el resto del programa
        _estados.pop(oid, None)
        todas()
        _obras.pop(oid, None)
        if cola.ficha(oid):
            cola.quitar(oid)
    cola_vision.quitar(oid)
    cola_texto.quitar(oid)
    threading.Thread(target=_borrar_carpeta, args=(d,), daemon=True).start()
    return {"ok": True}


def _borrar_carpeta(d):
    for _ in range(40):                   # Windows no deja borrar una imagen que se está leyendo
        shutil.rmtree(d, ignore_errors=True)
        if not d.exists():
            return
        time.sleep(1.5)


@app.get("/api/obras/{oid}/paginas/{n}/{cual}.png")
def imagen(oid: str, n: int, cual: str):
    if cual not in ("original", "limpia", "final"):
        raise HTTPException(404)
    p = _img(_carpeta(oid).name, n, cual)
    if not p.exists():
        raise HTTPException(404, "Todavía no está lista")
    return FileResponse(p, media_type="image/png", headers={"Cache-Control": "private, max-age=86400"})


HACIENDO_MINI = [threading.Lock() for _ in range(16)]


@app.get("/api/obras/{oid}/paginas/{n}/mini.jpg")
def miniatura(oid: str, n: int, v: int | None = None):
    """v: la versión que se pide. Sin ella se revisa siempre, porque puede haber cambiado."""
    m = DATOS / oid / f"{n:04d}-mini-{leer_pagina(oid, n)['version']}.jpg"
    with HACIENDO_MINI[hash((oid, n)) % len(HACIENDO_MINI)]:      # si la piden dos a la vez, la hace el primero
        if not m.exists():
            p = _img(oid, n, "final")
            t = m.with_name(uuid.uuid4().hex + ".tmp")
            with Image.open(p if p.exists() else _img(oid, n, "original")) as im:
                mini(im).save(t, "JPEG", quality=85)
            for viejo in m.parent.glob(f"{n:04d}-mini-*.jpg"):
                with contextlib.suppress(OSError):      # alguien la está viendo: se quita en la próxima
                    if viejo != m:
                        viejo.unlink()
            reemplazar(t, m)
    return FileResponse(m, media_type="image/jpeg", headers={"Cache-Control": "no-cache" if v is None else "private, max-age=86400"})


@app.get("/api/obras/{oid}/paginas/{n}/vista.jpg")
def vista(req: Request, oid: str, n: int, ancho: int = 1100):
    """La página a buen tamaño para el inicio. Se revisa siempre, porque puede haber cambiado un texto; si es la misma, no se vuelve a hacer."""
    p = _img(_carpeta(oid).name, n, "final")
    p = p if p.exists() else _img(oid, n, "original")
    if not p.exists():
        raise HTTPException(404)
    cual = {"ETag": f'"{p.stat().st_mtime_ns:x}-{ancho}"', "Cache-Control": "no-cache"}
    if req.headers.get("if-none-match") == cual["ETag"]:
        return Response(status_code=304, headers=cual)
    b = io.BytesIO()
    with Image.open(p) as im:
        im = im.convert("RGB")
        im.thumbnail((max(100, min(ancho, 1600)), 6000), Image.LANCZOS, reducing_gap=2)
        im.save(b, "JPEG", quality=86)
    return Response(b.getvalue(), media_type="image/jpeg", headers=cual)


def _pagina_lista(oid, n):
    p = leer_pagina(oid, n)
    if p["estado"] != "lista":
        raise HTTPException(409, "La página todavía se está procesando")
    return p


@app.patch("/api/obras/{oid}/paginas/{n}/bloques/{i}")
def editar(oid: str, n: int, i: int, cambio: dict):
    with candado:
        p = _pagina_lista(oid, n)
        if not 0 <= i < len(p["bloques"]):
            raise HTTPException(404)
        b = p["bloques"][i]
        for k in EDITABLE & cambio.keys():
            b[k] = cambio[k]
        b["escala"] = min(3.0, max(0.4, float(b["escala"] or 1)))
        b["dx"], b["dy"] = int(b["dx"] or 0), int(b["dy"] or 0)
        if b.get("fuente") not in rotulado.TIPOS:
            b["fuente"] = None
        if not re.fullmatch(r"#[0-9a-f]{6}", str(b.get("color_manual") or "")):
            b["color_manual"] = None
        b["traduccion"] = str(b["traduccion"])[:1000]
        if "traduccion" in cambio:
            b["dudosa"], b["a_mano"] = False, True
        cambiar_pagina(oid, n, bloques=p["bloques"])
    return rotular(oid, n)


@app.post("/api/obras/{oid}/paginas/{n}/bloques/{i}/retraducir")
def retraducir(oid: str, n: int, i: int):
    o, p = leer_obra(oid), _pagina_lista(oid, n)
    if not 0 <= i < len(p["bloques"]):
        raise HTTPException(404)
    b, a = p["bloques"][i], o["ajustes"]
    previos = [f'{x["texto"]} => {x["traduccion"]}' for x in p["bloques"][max(0, i - 4):i] if x["traduccion"]]
    try:
        (t, d), = traduccion.traducir([b["texto"]], [b["idioma"]], a["variante"], a["glosario"], previos, b["traduccion"])
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(503, f"No se pudo traducir. {_por_que(e)}")
    with candado:
        p = _pagina_lista(oid, n)
        p["bloques"][i].update(traduccion=t, dudosa=d, a_mano=False)
        cambiar_pagina(oid, n, bloques=p["bloques"])
    return rotular(oid, n)


@app.post("/api/obras/{oid}/rehacer")
def rehacer(oid: str, cambio: dict):
    """Repite páginas: solo la traducción, o todo desde el análisis."""
    o = leer_obra(oid)
    _rehacer(oid, [int(x) for x in cambio.get("paginas") or range(1, o["paginas"] + 1)], bool(cambio.get("todo")))
    return obra(oid)


def _sin_medir(bloques):
    """Una página que conviene analizar otra vez, y sin nada cambiado a mano que se perdería: es de antes de la 1.7.1, que no medía
    las letras de los efectos, o tiene una letra casi del color de su fondo (hasta la 1.7.1, un negro podía salir gris), o tiene letreros
    sueltos de antes de la 1.7.3, que no miraba su orilla y podía manchar los recuadros chicos."""
    tocado = lambda b: any(b.get(k) for k in ("a_mano", "oculto", "fuente", "color_manual", "dx", "dy")) or b.get("escala", 1) != 1
    rgb = lambda c: bytes.fromhex(c[1:])
    palida = lambda b: b.get("color", "#000000") not in ("#000000", "#ffffff") and max(abs(x - y) for x, y in zip(rgb(b["color"]), rgb(b["fondo"]))) < 140
    suelto = lambda b: "orilla" not in b and not (b.get("en_burbuja") and b.get("liso"))
    return not any(tocado(b) for b in bloques) and (any(palida(b) or suelto(b) for b in bloques) or not any("alto" in b for b in bloques))


def _rehacer(oid, pags, todo=False):
    for n in pags:
        with candado:
            p = leer_pagina(oid, n)
            if p["estado"] not in ("lista", "error"):
                continue
            solo_texto = not todo and p["bloques"] and not _sin_medir(p["bloques"]) and _img(oid, n, "limpia").exists()
            cambiar_pagina(oid, n, estado="por_traducir" if solo_texto else "espera", error=None, fallos=0)
        (cola_texto if solo_texto else cola_vision).put((oid, n))


def _por_exportar(oid):
    """El manga y sus páginas, si ahora se puede descargar."""
    o = leer_obra(oid)
    pags = _hojas_para_llevar(o)
    if not any(p and p.name.endswith("final.png") for p in pags):
        raise HTTPException(409, "Todavía no hay páginas listas")
    if _libre() < 300_000_000 + sum(p.stat().st_size for p in pags if p):
        raise HTTPException(507, "No hay espacio en el disco para prepararlo. Libera espacio e inténtalo de nuevo.")
    return o, pags


@app.get("/api/obras/{oid}/exportar/puede")
def puede_exportar(oid: str):
    """La pantalla pregunta antes de descargar: así dice por qué no se puede, en vez de pedir dónde guardar algo que va a fallar."""
    _por_exportar(oid)
    return {"puede": True}


@app.get("/api/obras/{oid}/exportar")
def exportar(oid: str, formato: str = "cbz"):
    """El manga completo: las páginas que no se han podido traducir van como en el original, para que no falte ninguna."""
    o, pags = _por_exportar(oid)
    b = tempfile.TemporaryFile(dir=DATOS)      # en disco: un tomo grande no cabe en la memoria. Se borra solo al terminar
    with zipfile.ZipFile(b, "w", zipfile.ZIP_STORED) as z:
        for n, p in enumerate(pags, 1):
            if p:
                z.write(p, nombre_hoja(n, len(pags)) + ".png")
    pesa = b.tell()
    b.seek(0)

    def trozos():
        with b:
            while x := b.read(1 << 20):
                yield x
    nombre = re.sub(r"[^\w\- ]", "", o["nombre"]).strip()[:80] or "manga"
    from urllib.parse import quote
    return StreamingResponse(trozos(), media_type="application/octet-stream", headers={"Content-Length": str(pesa), "Content-Disposition": f"attachment; filename*=UTF-8''{quote(nombre)}%20ES.{'zip' if formato == 'zip' else 'cbz'}"})


def _con_bateria():
    class S(ctypes.Structure):
        _fields_ = [("ac", ctypes.c_byte), ("bf", ctypes.c_byte), ("p", ctypes.c_byte), ("r", ctypes.c_byte), ("a", ctypes.c_ulong), ("b", ctypes.c_ulong)]
    try:
        s = S()
        return bool(ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(s))) and s.ac == 0
    except Exception:
        return False


@app.get("/api/estado")
def estado():
    leido = _leido().get(time.strftime("%Y-%m"), [0, 0])
    return {"desde": DESDE, "leido": {"paginas": leido[0], "mangas": leido[1]}, "bateria": _con_bateria(), "lleno": not _hay_sitio(), "traductor": traduccion.vivo(), "fuentes": {k: v[1] for k, v in rotulado.TIPOS.items()}, "variantes": {"latino": "Español latino", "mexico": "Español de México", "espana": "Español de España"}}


app.mount("/fuentes", StaticFiles(directory=FUENTES), name="fuentes")
app.mount("/", StaticFiles(directory=PROYECTO / "web", html=True), name="web")


def _ya_abierto():
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f"http://127.0.0.1:{PUERTO_WEB}/api/estado", timeout=3) as r:      # sin pasar por el VPN
            return b"variantes" in r.read()
    except Exception:
        return False


def _seguir_a(pid):
    """Si la ventana de Nijimiya se cierra, aunque sea de golpe, el motor también."""
    k = ctypes.WinDLL("kernel32")
    k.OpenProcess.restype = ctypes.c_void_p
    ventana = k.OpenProcess(0x00100000, False, pid)      # SYNCHRONIZE
    if ventana:
        k.WaitForSingleObject(ctypes.c_void_p(ventana), 0xFFFFFFFF)
    os._exit(0)


if __name__ == "__main__":
    if os.environ.get("NIJIMIYA_VENTANA"):
        threading.Thread(target=_seguir_a, args=(int(os.environ["NIJIMIYA_VENTANA"]),), daemon=True).start()
    if _ya_abierto():       # doble clic por segunda vez: solo muestra la ventana que ya funciona
        webbrowser.open(f"http://localhost:{PUERTO_WEB}")
        sys.exit()
    if "--sin-navegador" not in sys.argv:
        threading.Timer(1.5, lambda: webbrowser.open(f"http://localhost:{PUERTO_WEB}")).start()
    print(f"\n  Nijimiya está listo en http://localhost:{PUERTO_WEB}\n  Deja esta ventana abierta mientras lo uses.\n")
    uvicorn.run(app, host="127.0.0.1", port=PUERTO_WEB, log_level="warning")
