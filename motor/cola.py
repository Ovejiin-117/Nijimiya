"""La cola: muchos ZIP que esperan su turno, uno por manga.

Cada ZIP se copia aquí y se abre cuando le toca: abrirlos todos de una vez llenaría el disco.
Todo queda en disco, así que un apagón o cerrar Nijimiya no pierde nada."""
import contextlib
import hashlib
import io
import threading
import time
import zipfile
from pathlib import Path

from .archivos import COMPRIMIDOS, CRECE, PESO_MAYOR, abrir, copia, guardar_seguro, hojas, leer_seguro, mini

GB = 1_000_000_000
espera = lambda f: f["estado"] == "espera" and not f.get("borrador")      # los borradores no están en la fila: falta que la persona diga que se traduzcan
INTENTOS = 3      # un ZIP que cierra el programa cada vez que se abre no puede detener a los demás


def revisar(p: Path):
    """(páginas, bytes que ocupará ya traducido, portada, imágenes que se quedan fuera). Si no sirve, dice por qué: mejor saberlo ahora que al volver del trabajo."""
    try:
        z = zipfile.ZipFile(p)
    except Exception:      # según cómo esté dañado, Python se queja de formas muy distintas
        raise ValueError("El ZIP está dañado o incompleto. Descárgalo otra vez.") from None
    with z:
        h, fuera = hojas(z)
        if not h:
            if fuera:
                raise ValueError(f"Sus imágenes son demasiado grandes: cada una pesa más de {PESO_MAYOR // 1_000_000} MB.")
            if any(Path(i.filename).suffix.lower() in COMPRIMIDOS | {".rar", ".cbr", ".7z"} for i in z.infolist()):
                raise ValueError("Adentro trae otros archivos comprimidos. Sácalos y agrégalos sueltos.")
            raise ValueError("No tiene imágenes adentro.")
        if any(i.flag_bits & 1 for i in h):
            raise ValueError("Tiene contraseña. Descomprímelo y vuelve a comprimirlo sin contraseña.")
        for i in h[:3]:      # la primera que abra es la portada
            try:
                b = io.BytesIO()
                mini(abrir(io.BytesIO(z.read(i)))).save(b, "JPEG", quality=85)
                break
            except NotImplementedError:
                raise ValueError("Usa un tipo de compresión que no puedo abrir. Vuelve a comprimirlo como ZIP normal.") from None
            except Exception:
                b = None
        return len(h), int(sum(i.file_size * CRECE[Path(i.filename).suffix.lower()] for i in h)), b and b.getvalue(), len(fuera)


class Cola:
    def __init__(self, carpeta: Path, candado: threading.RLock):
        self.carpeta, self.candado, self.registro = carpeta, candado, carpeta / "cola.json"
        self.fichas: list[dict] = []
        self.pausada, self.motivo = False, None

    def cargar(self, paginas, ajustes=None):
        """paginas: cuántas tiene ese manga si ya se abrió, o 0. ajustes: los de un ZIP que perdió su ficha."""
        self.carpeta.mkdir(parents=True, exist_ok=True)
        with self.candado:
            d = leer_seguro(self.registro, lambda d: isinstance(d["pausada"], bool) and all(f["id"] and f["estado"] for f in d["fichas"]))
            if d:
                self.fichas, self.pausada, self.motivo = d["fichas"], d["pausada"], d.get("motivo")
            else:
                self.fichas = self._rescatar(paginas, ajustes)
            for f in self.fichas:
                if f["estado"] in ("abriendo", "abierta"):
                    n = paginas(f["id"])
                    f.update(estado="abierta", paginas=n) if n else f.update(estado="espera" if f["estado"] == "abriendo" else "borrada")
                if f["estado"] == "espera" and not self.zip(f["id"]).exists():
                    f.update(estado="mal", error="Se perdió la copia del ZIP. Agrégalo otra vez.")
            self.fichas = [f for f in self.fichas if f["estado"] != "borrada"]
            vivas = {f["id"] for f in self.fichas if f["estado"] == "espera"}
            for p in self.carpeta.iterdir():      # restos de una copia cortada, o de lo que ya se abrió
                if p not in (self.registro, copia(self.registro)) and p.stem not in vivas and not (p.suffix == ".jpg" and self.ficha(p.stem)):
                    self.soltar(p.stem, p)
            with contextlib.suppress(OSError):      # aunque el disco esté lleno, Nijimiya debe poder abrir
                self._anotar()

    def _rescatar(self, paginas, ajustes):
        """Se perdió la lista, pero no los ZIP: vuelven a la cola, sin su nombre."""
        fichas = []
        for p in sorted(self.carpeta.glob("*.zip"), key=lambda p: p.stat().st_mtime):
            if paginas(p.stem):
                continue
            f = nueva(p.stem, f"Manga recuperado {len(fichas) + 1}", huella(p), dict(ajustes or {}), p.stat().st_mtime)
            try:
                f["paginas"], f["pesara"], _, f["ignoradas"] = revisar(p)
            except ValueError as e:
                f.update(estado="mal", error=str(e))
            fichas.append(f)
        return fichas

    def _anotar(self):
        guardar_seguro(self.registro, {"pausada": self.pausada, "motivo": self.motivo, "fichas": self.fichas})

    def zip(self, i) -> Path:
        return self.carpeta / f"{i}.zip"

    def portada(self, i) -> Path:
        return self.carpeta / f"{i}.jpg"

    def ficha(self, i):
        return next((f for f in self.fichas if f["id"] == i), None)

    def agregar(self, ficha, portada=None):
        with self.candado:
            if portada:
                self.portada(ficha["id"]).write_bytes(portada)
            self.fichas = [*self.fichas, ficha]
            self._anotar()

    def cambiar(self, i, **campos):
        with self.candado:
            if f := self.ficha(i):
                f.update(campos)
                self._anotar()

    def dictar(self, ids, manda):
        """Lo que la persona escribió sobre unos borradores: vale más que lo que diga su archivo."""
        with self.candado:
            for f in self.borradores():
                if f["id"] in ids:
                    f["manda"] = {**f.get("manda", {}), **manda}
            self._anotar()

    def renombrar(self, clase, es, nuevo):
        """Un autor o una historia cambió de nombre: también en los que esperan. es: si un nombre es el suyo. nuevo: None si se eliminó."""
        with self.candado:
            for f in self.fichas:
                if any(es(n) for n in f.get("manda", {}).get(clase, [])):
                    f["manda"] = {**f["manda"], clase: [x for x in (nuevo if es(n) else n for n in f["manda"][clase]) if x]}
            self._anotar()

    def borradores(self):
        return [f for f in self.fichas if f.get("borrador")]

    def empezar(self, ajustes):
        """Los borradores entran a la fila."""
        with self.candado:
            for f in self.borradores():
                f.update(ajustes=ajustes, borrador=False)
            self._anotar()

    def quitar(self, *ids):
        with self.candado:
            self.fichas = [f for f in self.fichas if f["id"] not in ids]
            self._anotar()
        for i in ids:
            self.soltar(i, self.portada(i))

    def soltar(self, i, *mas):
        """Borra la copia del ZIP. Si otro programa la tiene abierta, se quita la próxima vez que se abra Nijimiya."""
        for p in (self.zip(i), *mas):
            try:
                p.unlink(missing_ok=True)
            except OSError:
                pass

    def primero(self, i):
        with self.candado:
            f = self.ficha(i)
            if f and espera(f):
                otras = [x for x in self.fichas if x is not f]
                k = next((k for k, x in enumerate(otras) if espera(x)), len(otras))
                self.fichas = [*otras[:k], f, *otras[k:]]
                self._anotar()

    def ordenar(self, ids):
        """Los que esperan, en ese orden. Los que no se nombran quedan después, como estaban."""
        with self.candado:
            lugar = {i: k for k, i in enumerate(ids)}
            en_orden = iter(sorted((f for f in self.fichas if espera(f)), key=lambda f: lugar.get(f["id"], len(lugar))))
            self.fichas = [next(en_orden) if espera(f) else f for f in self.fichas]
            self._anotar()

    def pausar(self, si, motivo=None):
        with self.candado:
            self.pausada, self.motivo = si, motivo
            self._anotar()

    def detenida(self, oid):
        """Con la cola en pausa, sus mangas esperan; los que se suben sueltos siguen."""
        return self.pausada and self.ficha(oid) is not None

    def tomar(self, libre):
        """El siguiente de la fila, si cabe en el disco. Ya marcado como «abriendo»."""
        with self.candado:
            f = None if self.pausada else next(filter(espera, self.fichas), None)
            if not f or not self.cabe(f, libre):
                return None
            f["intentos"] = f.get("intentos", 0) + 1
            f["estado"] = "abriendo"
            if f["intentos"] > INTENTOS:
                f.update(estado="mal", error="Este ZIP cerró el programa varias veces.")
                self.soltar(f["id"])
            self._anotar()
            return dict(f) if f["estado"] == "abriendo" else None

    @staticmethod
    def cabe(f, libre):
        return libre > f["pesara"] + 2 * GB

    def por_abrir(self):
        return [f for f in self.fichas if f["estado"] == "abriendo" or espera(f)]


def huella(p: Path):
    """La misma que al subirlo: así se reconoce si se agrega otra vez."""
    with open(p, "rb") as f:
        return hashlib.sha256(hashlib.file_digest(f, "sha256").digest()).hexdigest()


def nueva(i, nombre, huella, ajustes, creada, **resto):
    return {"id": i, "nombre": nombre, "huella": huella, "ajustes": ajustes, "creada": creada, "agregada": time.time(),
            "estado": "espera", "paginas": 0, "pesara": 0, "ignoradas": 0, "error": None, **resto}
