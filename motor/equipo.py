"""Mira qué tarjetas gráficas tiene la computadora y decide cómo repartir el trabajo entre ellas."""
import ctypes
from functools import lru_cache
from typing import NamedTuple

# Lo que ocupa cada parte en la memoria de la tarjeta, en MB (medido)
VISION = 2500           # leer y limpiar páginas
TRADUCTOR = 6100        # el modelo de traducción con dos textos a la vez
COMPRIMIDO = 4500       # el mismo modelo, comprimido
MAS_TEXTOS = 700        # atender cuatro textos en vez de dos
WINDOWS = 900           # lo que usan la pantalla y los demás programas


class Grafica(NamedTuple):
    lugar: int          # el número con el que la conoce DirectML
    nombre: str
    memoria: int        # MB propios; una gráfica integrada casi no tiene


class Plan(NamedTuple):
    comprimido: bool    # usar la copia comprimida del modelo: pierde muy poco y cabe mucho más en la tarjeta
    vision: int         # tarjeta que lee y limpia las páginas
    paginas: int        # páginas que se leen y limpian al mismo tiempo
    textos: int         # mangas que se traducen al mismo tiempo


def graficas():
    """Las tarjetas de verdad (no las simuladas por Windows), en el orden de DirectML."""
    class Datos(ctypes.Structure):
        _fields_ = [("nombre", ctypes.c_wchar * 128), ("ids", ctypes.c_uint32 * 4), ("propia", ctypes.c_size_t), ("sistema", ctypes.c_size_t),
                    ("compartida", ctypes.c_size_t), ("luid", ctypes.c_uint32 * 2), ("marcas", ctypes.c_uint32)]

    def metodo(objeto, n, *tipos):
        tabla = ctypes.cast(objeto, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
        f = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, *tipos)(tabla[n])
        return lambda *a: f(objeto, *a)

    res = []
    try:
        fabrica = ctypes.c_void_p()
        iid = (ctypes.c_ubyte * 16).from_buffer_copy(bytes.fromhex("78ae0a776ff2ba4da829253c83d1b387"))      # IDXGIFactory1
        if ctypes.WinDLL("dxgi").CreateDXGIFactory1(ctypes.byref(iid), ctypes.byref(fabrica)) != 0:
            return []
        for i in range(16):
            tarjeta, d = ctypes.c_void_p(), Datos()
            if metodo(fabrica, 12, ctypes.c_uint, ctypes.c_void_p)(i, ctypes.byref(tarjeta)) != 0:      # EnumAdapters1
                break
            if metodo(tarjeta, 10, ctypes.c_void_p)(ctypes.byref(d)) == 0 and not d.marcas & 2 and d.ids[0] != 0x1414:      # GetDesc1
                res.append(Grafica(i, d.nombre, d.propia // 2**20))
            metodo(tarjeta, 2)()      # Release
        metodo(fabrica, 2)()
    except (OSError, AttributeError, ValueError):
        pass
    return res


def decidir(g):
    """El reparto más rápido que cabe. La tarjeta grande traduce; si le sobra memoria, también lee y limpia."""
    if not g:
        return Plan(True, 0, 1, 2)
    mejor = max(g, key=lambda x: x.memoria)
    otra = next((x for x in g if x.nombre != mejor.nombre), None)
    libre = mejor.memoria - WINDOWS
    if libre >= TRADUCTOR + VISION:
        return Plan(False, mejor.lugar, 3, 4 if libre >= TRADUCTOR + VISION + MAS_TEXTOS else 2)
    if otra and libre >= TRADUCTOR:
        return Plan(False, otra.lugar, 1, 2)
    if libre >= COMPRIMIDO + VISION:
        return Plan(True, mejor.lugar, 2, 2)
    return Plan(True, (otra or mejor).lugar, 1, 2)


@lru_cache
def plan():
    return decidir(graficas())
