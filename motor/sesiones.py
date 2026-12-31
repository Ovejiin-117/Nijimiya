"""Carga perezosa de los modelos ONNX, con GPU (DirectML) si se puede y CPU si no."""
import threading
import onnxruntime as ort
from .config import MODELOS
from .equipo import plan

_sesiones: dict[str, ort.InferenceSession] = {}
_candado = threading.Lock()
# DirectML no admite trabajar desde dos hilos a la vez. El procesador sí.
_uso = threading.Lock()
# Modelos que en pruebas van igual o mejor en CPU (o que DirectML no soporta bien).
SOLO_CPU: set[str] = {"manga-ocr/encoder_model.onnx", "manga-ocr/decoder_model.onnx"}


def crear(nombre: str, cpu: bool = False) -> ort.InferenceSession:
    op = ort.SessionOptions()
    op.log_severity_level = 3
    prov = ["CPUExecutionProvider"]
    if not cpu:
        op.enable_mem_pattern = False
        op.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        prov = [("DmlExecutionProvider", {"device_id": plan().vision})] + prov
    return ort.InferenceSession(str(MODELOS / nombre), op, providers=prov)


def ejecutar(nombre: str, entradas: dict, salidas=None):
    """Ejecuta un modelo; si la GPU falla (memoria, operador), repite en CPU y se queda ahí."""
    with _candado:
        if nombre not in _sesiones:
            try:
                _sesiones[nombre] = crear(nombre, cpu=nombre in SOLO_CPU)
            except Exception:
                SOLO_CPU.add(nombre)
                _sesiones[nombre] = crear(nombre, cpu=True)
    if nombre not in SOLO_CPU:
        with _uso:
            if nombre not in SOLO_CPU:
                try:
                    return _sesiones[nombre].run(salidas, entradas)
                except Exception:
                    _sesiones[nombre] = crear(nombre, cpu=True)
                    SOLO_CPU.add(nombre)
    return _sesiones[nombre].run(salidas, entradas)
