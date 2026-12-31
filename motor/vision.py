"""Analiza las páginas en un proceso aparte: la interfaz nunca se congela y un fallo de la tarjeta gráfica no tumba Nijimiya.

Ese proceso atiende varias páginas a la vez si la tarjeta es buena: mientras una usa la tarjeta, otra usa el procesador.
"""
import multiprocessing as mp
import queue
import threading
import time
from types import SimpleNamespace

from .archivos import Aviso
from .equipo import plan
from .traduccion import _atar

LIMITE = 300        # segundos por página; lo normal son menos de 10, así que pasado esto está colgado
PUNTOS = 25_000     # puntos por segundo, muy por debajo de lo normal: a una tira larguísima se le da más tiempo
RENOVAR = 250       # páginas por proceso: en una cola de miles, empezar de nuevo cada tanto evita que se acumule memoria
_grupo = None
_cambio = threading.Condition()
_dentro = _hechas = 0      # páginas que se analizan ahora y que lleva este proceso
_ultimo = time.time()


def _analizar(img, idioma, derecha_a_izquierda):
    from .proceso import analizar
    return analizar(img, idioma, derecha_a_izquierda)


def _atender(tubo, analiza):
    while True:
        try:
            pedido = tubo.recv()
        except (EOFError, OSError):
            return
        try:
            r = True, analiza(*pedido)
        except Exception as e:
            r = False, f"{type(e).__name__}: {e}"
        tubo.send(r)


def _hijo(tubos, analiza):
    hilos = [threading.Thread(target=_atender, args=(t, analiza)) for t in tubos]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join()


class _Grupo:
    """El proceso que analiza, con un tubo por cada página que atiende a la vez."""
    def __init__(self, paginas):
        c = mp.get_context("spawn")
        pares = [c.Pipe() for _ in range(paginas)]
        self.libres = queue.SimpleQueue()
        self.proceso = c.Process(target=_hijo, args=([b for _, b in pares], _analizar), daemon=True)
        self.proceso.start()
        _atar(SimpleNamespace(_handle=int(self.proceso.sentinel)))
        for a, b in pares:
            b.close()       # así, si el proceso se cae, se nota enseguida
            self.libres.put(a)

    def pedir(self, *pedido):
        tubo = self.libres.get(timeout=LIMITE)
        tubo.send(pedido)
        if not tubo.poll(max(LIMITE, pedido[0].shape[0] * pedido[0].shape[1] / PUNTOS)):
            raise TimeoutError
        bien, r = tubo.recv()
        self.libres.put(tubo)
        if not bien:
            raise RuntimeError(r)
        return r


def _obtener():
    global _grupo
    with _cambio:
        if _grupo is None:
            _grupo = _Grupo(plan().paginas)
        return _grupo


def analizar(img, idioma="auto", derecha_a_izquierda=True):
    global _ultimo, _hechas, _dentro
    with _cambio:
        _cambio.wait_for(lambda: _hechas < RENOVAR or not _dentro)      # para renovarlo, las que están dentro terminan antes
        if _hechas >= RENOVAR:
            detener()
        _hechas += 1
        _dentro += 1
    try:
        return _intentar(img, idioma, derecha_a_izquierda)
    finally:
        with _cambio:
            _dentro -= 1
            _ultimo = time.time()
            _cambio.notify_all()


def descansar(segundos):
    """Suelta los modelos (casi 3 GB) si no se han usado en ese tiempo."""
    with _cambio:
        if _grupo is not None and not _dentro and time.time() - _ultimo > segundos:
            detener()


def _intentar(*pedido):
    for intento in range(2):
        g = _obtener()
        try:
            return g.pedir(*pedido)
        except (EOFError, OSError, queue.Empty):      # se cayó o se colgó: se cierra y se vuelve a intentar con uno nuevo
            detener(g)
            if intento:
                raise Aviso("No pude analizar esta página: puede faltar memoria. Cierra otros programas y reintenta.")


def detener(cual=None):
    """Cierra el proceso. Con `cual`, solo si sigue siendo ese: otra página pudo haberlo cambiado ya."""
    global _grupo, _hechas
    with _cambio:
        if _grupo is not None and cual in (None, _grupo):
            _grupo.proceso.kill()
            _grupo, _hechas = None, 0
