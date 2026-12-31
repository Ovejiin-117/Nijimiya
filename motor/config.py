"""Rutas y ajustes generales."""
import os
from pathlib import Path

PROYECTO = Path(__file__).resolve().parents[1]
# Modelos y Python viven fuera del proyecto: pesan 6 GB y Windows limita el largo de las rutas.
BASE = Path(os.environ.get("TRADUCTOR_MANGA_HOME", Path.home() / ".traductor-manga"))
MODELOS = BASE / "models"
LLAMA = Path(os.environ.get("TRADUCTOR_MANGA_LLAMA", BASE / "llama" / "llama-server.exe"))
MODELO_TRADUCCION = Path(os.environ.get("TRADUCTOR_MANGA_LLM", MODELOS / "Hy-MT3-7B-Q4_K_M.gguf"))
# Para tarjetas donde el modelo no cabe entero: la misma traducción, más comprimida. Se hace en esta computadora, una sola vez.
MODELO_COMPRIMIDO = MODELOS / "Hy-MT3-7B-Q3_K_S.gguf"
DATOS = Path(os.environ.get("TRADUCTOR_MANGA_DATOS", PROYECTO / "datos"))
# Donde quedan los ZIP ya traducidos, por autor y por historia. La pone la ventana de Nijimiya.
ESTANTE = Path(e) if (e := os.environ.get("TRADUCTOR_MANGA_ESTANTE")) else None
FUENTES = PROYECTO / "fuentes"
PUERTO_WEB = int(os.environ.get("TRADUCTOR_MANGA_PUERTO", 7860))
PUERTO_LLM = PUERTO_WEB + 1
