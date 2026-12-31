"""Puente con nucleo.dll, el módulo en C++ que hace lo pesado con los píxeles (código en nucleo/nucleo.cpp)."""
import ctypes as c
from pathlib import Path
import numpy as np

_dll = c.CDLL(str(Path(__file__).with_name("nucleo.dll")))
_dll.medir.restype = _dll.solape.restype = c.c_int64
_dll.color_medio.restype = c.c_double


def _p(a, tipo=c.c_uint8):
    return a.ctypes.data_as(c.POINTER(tipo))


def _fijo(a, tipo=np.uint8):
    a = np.ascontiguousarray(a)
    return a.view(np.uint8) if a.dtype == bool else a if a.dtype == tipo else a.astype(tipo)


def medir(m, valor=-1):
    """(área, [x0, y0, x1, y1]) de los píxeles iguales a valor, o encendidos si no se indica."""
    m, r = _fijo(m), (c.c_int * 4)()
    return _dll.medir(_p(m), *m.shape, valor, r), list(r)


def solape(a, caja_a, b, caja_b):
    """Píxeles que comparten dos máscaras de página."""
    k = [max(caja_a[0], caja_b[0]), max(caja_a[1], caja_b[1]), min(caja_a[2], caja_b[2]), min(caja_a[3], caja_b[3])]
    if k[2] <= k[0] or k[3] <= k[1]:
        return 0
    a, b = _fijo(a), _fijo(b)
    return _dll.solape(_p(a), _p(b), a.shape[1], (c.c_int * 4)(*k))


def color_medio(img):
    img = _fijo(img)
    return _dll.color_medio(_p(img), *img.shape[:2])


def diferencia(a, b):
    """Caja de lo que cambió entre dos páginas, o None."""
    a, b, r = _fijo(a), _fijo(b), (c.c_int * 4)()
    return list(r) if _dll.diferencia(_p(a), _p(b), *a.shape[:2], r) else None


def interior(formas, etiqueta):
    """Espacio útil de la burbuja `etiqueta`: (x0, y0, cx, cy, medio ancho de cada fila), o None."""
    formas = _fijo(formas)
    medio, sale = np.zeros(formas.shape[0] + 8), (c.c_double * 4)()
    n = _dll.interior(_p(formas), *formas.shape, etiqueta, _p(medio, c.c_double), len(medio), sale)
    return (int(sale[2]), int(sale[3]), sale[0], sale[1], medio[:n]) if n else None


def ajustar(medio, cy, enteras, silabas, total, esp, mayus, interlinea, tope, piso, partir):
    """Mayor tamaño que cabe. enteras y silabas: (ancho, junta, guion, letras, pegada). -> (tam, arriba, usó sílabas, cortes)"""
    medio = np.ascontiguousarray(medio, np.float64)
    args, vivos = [], []        # vivos: los arreglos deben existir mientras dura la llamada
    for g in (enteras, silabas):
        v = [np.array(x, t) for x, t in zip(g, (np.float64, np.float64, np.float64, np.int32, np.uint8))]
        args += [len(v[0]), *(_p(a, t) for a, t in zip(v, (c.c_double, c.c_double, c.c_double, c.c_int, c.c_uint8)))]
        vivos += v
    sale, fin = (c.c_double * 3)(), (c.c_int * (args[0] + args[6] + 1))()
    d = c.c_double
    n = _dll.ajustar(_p(medio, d), len(medio), d(cy), *args, d(total), d(esp), d(mayus), d(interlinea), d(tope), d(piso), int(partir), sale, fin)
    return (int(sale[0]), sale[1], bool(sale[2]), list(fin[:n])) if n else None


def pegar(img, capa, ss, x, y):
    """Reduce una capa RGBA ss veces y la mezcla con la página (RGB, se modifica)."""
    capa = _fijo(np.asarray(capa))
    _dll.pegar(_p(img), *img.shape[:2], _p(capa), *capa.shape[:2], ss, int(round(x)), int(round(y)))
