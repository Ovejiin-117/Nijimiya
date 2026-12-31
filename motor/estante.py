"""La carpeta «Mangas de Nijimiya»: ahí queda cada manga traducido, como Autor/Historia/Título.zip.

Es un reflejo de la biblioteca: si en Nijimiya cambia el autor, la historia o el nombre, su ZIP cambia de lugar."""
import contextlib
import io
import re
import zipfile
from pathlib import Path

from PIL import Image

from .archivos import nombre_hoja

SIN_AUTOR = "Sin autor"
NO_SE_PUEDE = {":": " - ", '"': "'", "/": "-", "\\": "-", "|": "-"}      # lo demás que Windows no deja poner en un nombre se quita
RESERVADOS = re.compile(r"(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\..*)?", re.I)


def nombre_valido(s, largo):
    """Un nombre que Windows acepta para una carpeta o un archivo."""
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', lambda m: NO_SE_PUEDE.get(m[0], ""), str(s))
    s = re.sub(r"\s+", " ", s).strip()[:largo].rstrip(" .")
    return f"_{s}" if not s or RESERVADOS.fullmatch(s) else s


def _hoja(p: Path):
    """La página en JPG, sin pérdida que se note; o tal cual está, si así pesa menos."""
    b = io.BytesIO()
    with Image.open(p) as im:
        if max(im.size) < 65000:      # un JPG no puede ser más alto
            (im if im.mode in ("L", "RGB") else im.convert("RGB")).save(b, "JPEG", quality=92, subsampling=0)
    return (".jpg", b.getvalue()) if 0 < b.tell() < p.stat().st_size else (".png", p.read_bytes())


class Estante:
    def __init__(self, raiz: Path | None):
        self.raiz = raiz      # None: no se guarda nada, como al usar Nijimiya desde el navegador

    def abrir(self):
        """Al empezar: quita lo que quedó a medias."""
        if self.raiz and self.raiz.is_dir():
            for t in self.raiz.glob("*.tmp"):
                if re.fullmatch(r"[0-9a-f]{10}", t.stem):
                    with contextlib.suppress(OSError):
                        t.unlink()

    def lugar(self, autor, historia, titulo):
        """Dónde va, sin «.zip». Windows no admite más de 260 letras contando las carpetas de arriba."""
        caben = min(1, (240 - len(str(self.raiz))) / 190)
        return "/".join(nombre_valido(s, max(8, int(n * caben))) for s, n in ((autor or SIN_AUTOR, 50), (historia, 65), (titulo, 75)))

    def esta(self, ruta):
        return (self.raiz / ruta).is_file()

    def escribir(self, oid, paginas):
        """Prepara el ZIP aparte. Se pone en su lugar cuando está completo."""
        self.raiz.mkdir(parents=True, exist_ok=True)
        t = self.raiz / f"{oid}.tmp"
        try:
            with zipfile.ZipFile(t, "w", zipfile.ZIP_STORED) as z:
                for n, p in enumerate(paginas, 1):
                    if p:
                        tipo, datos = _hoja(p)
                        z.writestr(nombre_hoja(n, len(paginas)) + tipo, datos)
        except BaseException:
            t.unlink(missing_ok=True)
            raise
        return t

    def hueco(self, donde, ocupadas, propia=""):
        """Una ruta libre: «Título.zip», «Título (2).zip»… propia: la que ya tiene ese manga."""
        n = 1
        while True:
            r = f"{donde}{f' ({n})' if n > 1 else ''}.zip"
            if r.casefold() == propia.casefold() or (r.casefold() not in ocupadas and not (self.raiz / r).exists()):
                return r
            n += 1

    def poner(self, desde: Path, ruta):
        """Lleva un archivo a su lugar y crea sus carpetas."""
        p = self.raiz / ruta
        p.parent.mkdir(parents=True, exist_ok=True)
        for d in (p.parent.parent, p.parent):      # «ana» pasó a llamarse «Ana»: para Windows es la misma carpeta, y se quedaría como estaba
            with contextlib.suppress(OSError, StopIteration):
                if (real := next(x for x in d.parent.iterdir() if x.name.casefold() == d.name.casefold())).name != d.name:
                    real.rename(d)
        try:
            desde.replace(p)
        except OSError:
            self._vacias(ruta)      # la carpeta que se acaba de hacer
            raise

    def mover(self, ruta, donde, ocupadas):
        """Lo cambia de lugar si hace falta. Devuelve dónde quedó."""
        if re.fullmatch(re.escape(donde) + r"(?: \(\d+\))?\.zip", ruta):
            return ruta
        nueva = self.hueco(donde, ocupadas, ruta)
        self.poner(self.raiz / ruta, nueva)
        self._vacias(ruta)
        return nueva

    def quitar(self, ruta):
        (self.raiz / ruta).unlink(missing_ok=True)
        self._vacias(ruta)

    def _vacias(self, ruta):
        """Una carpeta que se quedó sin nada desaparece. Si guardaste algo más ahí, no se toca."""
        historia = (self.raiz / ruta).parent
        with contextlib.suppress(OSError):
            historia.rmdir()
            historia.parent.rmdir()
