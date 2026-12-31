// Lo pesado de Nijimiya, en C++: formas de las burbujas, acomodo del texto y mezcla de las letras con la página.
// Se compila con compilar.bat y Python lo llama desde motor/nucleo.py.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <thread>
#include <vector>
#define API extern "C" __declspec(dllexport)
using std::max;
using std::min;
using std::vector;
using u8 = uint8_t;

template <class F> static void repartir(int n, F f) {      // reparte filas entre los núcleos del procesador
    int hilos = min(max(1, (int)std::thread::hardware_concurrency() / 2), max(1, n / 200));
    if (hilos < 2) return f(0, n, 0);
    vector<std::thread> t;
    for (int k = 0; k < hilos; k++) t.emplace_back(f, n * k / hilos, n * (k + 1) / hilos, k);
    for (auto &x : t) x.join();
}

// ---------- máscaras ----------
// Área y caja (x0, y0, x1, y1) de los píxeles iguales a `valor`, o distintos de cero si valor < 0.
API int64_t medir(const u8 *m, int h, int w, int valor, int *caja) {
    struct R { int64_t n = 0; int x0 = 1 << 30, y0 = 1 << 30, x1 = 0, y1 = 0; } r[64];
    repartir(h, [&](int a, int b, int k) {
        R q;
        for (int y = a; y < b; y++) {
            const u8 *f = m + (size_t)y * w;
            int c = 0;
            if (valor < 0) for (int x = 0; x < w; x++) c += f[x] != 0;
            else for (int x = 0; x < w; x++) c += f[x] == valor;
            if (!c) continue;
            q.n += c; q.y0 = min(q.y0, y); q.y1 = y + 1;
            auto si = [&](int x) { return valor < 0 ? f[x] != 0 : f[x] == valor; };
            int x = 0; while (!si(x)) x++;
            q.x0 = min(q.x0, x);
            x = w - 1; while (!si(x)) x--;
            q.x1 = max(q.x1, x + 1);
        }
        r[k] = q;
    });
    R t;
    for (auto &q : r) if (q.n) { t.n += q.n; t.x0 = min(t.x0, q.x0); t.y0 = min(t.y0, q.y0); t.x1 = max(t.x1, q.x1); t.y1 = max(t.y1, q.y1); }
    if (!t.n) t.x0 = t.y0 = 0;
    caja[0] = t.x0; caja[1] = t.y0; caja[2] = t.x1; caja[3] = t.y1;
    return t.n;
}

// Píxeles que comparten dos máscaras dentro de una caja.
API int64_t solape(const u8 *a, const u8 *b, int w, const int *c) {
    int64_t n = 0;
    for (int y = c[1]; y < c[3]; y++) {
        const u8 *p = a + (size_t)y * w, *q = b + (size_t)y * w;
        int s = 0;
        for (int x = c[0]; x < c[2]; x++) s += (p[x] != 0) & (q[x] != 0);
        n += s;
    }
    return n;
}

// Cuánto se aleja la página del gris: distancia media de cada canal a su promedio.
API double color_medio(const u8 *img, int h, int w) {
    double s[64] = {};
    repartir(h, [&](int a, int b, int k) {
        int64_t t = 0;
        for (int64_t i = (int64_t)a * w; i < (int64_t)b * w; i++) {
            int r = img[3 * i], g = img[3 * i + 1], z = img[3 * i + 2], m = r + g + z;
            t += abs(3 * r - m) + abs(3 * g - m) + abs(3 * z - m);
        }
        s[k] = (double)t;
    });
    double t = 0;
    for (double x : s) t += x;
    return t / 9.0 / ((double)h * w);
}

// Caja de lo que cambió entre dos páginas. Devuelve 0 si son iguales.
API int diferencia(const u8 *a, const u8 *b, int h, int w, int *caja) {
    size_t paso = (size_t)w * 3;
    int y0 = 0, y1 = h;
    while (y0 < h && !memcmp(a + y0 * paso, b + y0 * paso, paso)) y0++;
    if (y0 == h) return 0;
    while (!memcmp(a + (y1 - 1) * paso, b + (y1 - 1) * paso, paso)) y1--;
    int x0 = w, x1 = 0;
    for (int y = y0; y < y1; y++) {
        const u8 *p = a + y * paso, *q = b + y * paso;
        for (int x = 0; x < x0; x++) if (memcmp(p + 3 * x, q + 3 * x, 3)) { x0 = x; break; }
        for (int x = w - 1; x >= x1; x--) if (memcmp(p + 3 * x, q + 3 * x, 3)) { x1 = x + 1; break; }
    }
    caja[0] = x0; caja[1] = y0; caja[2] = x1; caja[3] = y1;
    return 1;
}

// ---------- interior de una burbuja ----------
struct Plano {
    int h, w; vector<u8> d;
    Plano(int h, int w) : h(h), w(w), d((size_t)h * w) {}
    u8 *fila(int y) { return d.data() + (size_t)y * w; }
    int64_t area() const { int64_t n = 0; for (u8 v : d) n += v; return n; }
};

// Medio ancho de cada fila de un disco de lado k, igual que MORPH_ELLIPSE de OpenCV.
static vector<int> disco(int k) {
    int r = k / 2; double inv = r ? 1.0 / ((double)r * r) : 0;
    vector<int> v(k);
    for (int i = 0; i < k; i++) { int dy = i - r; v[i] = (int)std::nearbyint(r * std::sqrt((r * r - dy * dy) * inv)); }
    return v;
}

// Encoge (o ensancha, si crecer) una forma con un disco. Trabaja con la distancia de cada píxel al borde de su fila.
static Plano morfo(Plano &m, int k, bool crecer) {
    auto medio = disco(k); int r = k / 2, h = m.h, w = m.w;
    const int LEJOS = 30000;
    vector<uint16_t> dist((size_t)h * w);      // al píxel más cercano que "come": el fondo al encoger, la forma al ensanchar
    repartir(h, [&](int a, int b, int) {
        for (int y = a; y < b; y++) {
            const u8 *f = m.fila(y); uint16_t *d = dist.data() + (size_t)y * w;
            int c = LEJOS;
            for (int x = 0; x < w; x++) d[x] = (uint16_t)(c = (f[x] != 0) == crecer ? 0 : min(c + 1, LEJOS));
            c = LEJOS;
            for (int x = w - 1; x >= 0; x--) d[x] = (uint16_t)min<int>(d[x], c = d[x] ? min(c + 1, LEJOS) : 0);
        }
    });
    Plano s(h, w);
    repartir(h, [&](int a, int b, int) {
        for (int y = a; y < b; y++) {
            u8 *t = s.fila(y);
            for (int i = max(0, r - y); i < k && y + i - r < h; i++) {
                const uint16_t *d = dist.data() + (size_t)(y + i - r) * w; const uint16_t lim = (uint16_t)medio[i];
                for (int x = 0; x < w; x++) t[x] |= (u8)(d[x] <= lim);
            }
            if (!crecer) for (int x = 0; x < w; x++) t[x] ^= 1;
        }
    });
    return s;
}

// Para cada fila de la burbuja, el medio ancho libre alrededor de su eje. sale: cx, cy, x0, y0. Devuelve cuántas filas hay.
API int interior(const u8 *formas, int h, int w, int etiqueta, double *medio, int tope, double *sale) {
    int c[4];
    if (!medir(formas, h, w, etiqueta, c)) return 0;
    int H = c[3] - c[1] + 4, W = c[2] - c[0] + 4;
    if (H > tope) return 0;
    Plano m(H, W);
    for (int y = c[1]; y < c[3]; y++) for (int x = c[0]; x < c[2]; x++) m.fila(y - c[1] + 2)[x - c[0] + 2] = formas[(size_t)y * w + x] == etiqueta;
    // tapa los agujeros: lo que no se alcanza desde afuera es parte de la burbuja
    {
        vector<u8> f((size_t)H * W); vector<int> pila{0}; f[0] = 1;
        while (!pila.empty()) {
            int i = pila.back(); pila.pop_back(); int y = i / W, x = i % W;
            auto ve = [&](int yy, int xx) { if (yy < 0 || xx < 0 || yy >= H || xx >= W) return; int j = yy * W + xx; if (!f[j] && !m.d[j]) { f[j] = 1; pila.push_back(j); } };
            ve(y - 1, x); ve(y + 1, x); ve(y, x - 1); ve(y, x + 1);
        }
        for (size_t i = 0; i < f.size(); i++) m.d[i] = !f[i];
    }
    int menor = min(H, W);
    // abrir quita el rabito y los picos; encoger deja aire entre letra y borde
    int k = max(3, (int)(menor * 0.2)) | 1;
    Plano g(H + 2 * k, W + 2 * k);
    for (int y = 0; y < H; y++) memcpy(g.fila(y + k) + k, m.fila(y), W);
    Plano e1 = morfo(g, k, false), ab2 = morfo(e1, k, true), ab(H, W);
    for (int y = 0; y < H; y++) memcpy(ab.fila(y), ab2.fila(y + k) + k, W);
    if (ab.area() < 0.4 * m.area()) ab = m;
    int e = max(3, (int)std::nearbyint(menor * 0.06));
    Plano er = morfo(ab, 2 * e + 1, false);
    if (er.area() < 50) er = ab;
    double sx = 0, sy = 0; int64_t n = 0; int ya = H, yb = 0;
    for (int y = 0; y < H; y++) { const u8 *f = er.fila(y); int64_t q = 0; for (int x = 0; x < W; x++) if (f[x]) { sx += x; q++; } if (q) { sy += (double)y * q; n += q; ya = min(ya, y); yb = y; } }
    if (!n) return 0;
    double cx = sx / n, cy = (ya + yb) / 2.0 * 0.5 + sy / n * 0.5;
    int cc = (int)std::nearbyint(cx);
    for (int y = 0; y < H; y++) {
        const u8 *f = er.fila(y); medio[y] = 0;
        if (!f[cc]) continue;
        int i = cc, d = cc;
        while (i >= 0 && f[i]) i--;
        while (d < W && f[d]) d++;
        medio[y] = min(cx - (i < 0 ? 0 : i), d - cx);
    }
    sale[0] = cx; sale[1] = cy; sale[2] = c[0] - 2; sale[3] = c[1] - 2;
    return H;
}

// ---------- acomodo del texto ----------
// Cada pieza es una palabra o una sílaba. Anchos relativos al tamaño de letra.
struct Piezas {
    int n; const double *ancho, *junta, *guion; const int *letras; const u8 *pegada;   // junta[k]: lo que suma unir k con k-1; guion[k]: cerrar con guion tras k
};
struct Acomodo { bool si = false; double nota = 0, arriba = 0; vector<int> fin; };

static bool partir(const Piezas &p, const vector<double> &anchos, double tam, double esp, double &nota, vector<int> &fin) {
    int n = p.n, m = (int)anchos.size();
    if (n < m) return false;
    const double INF = 1e9;
    vector<double> c((size_t)(m + 1) * (n + 1), INF); vector<int> de((size_t)(m + 1) * (n + 1), -1);
    auto en = [&](int f, int j) { return (size_t)f * (n + 1) + j; };
    c[en(0, 0)] = 0;
    for (int f = 1; f <= m; f++) for (int j = f; j <= n - (m - f); j++) {
        bool guion = j < n && p.pegada[j];
        double a = guion ? p.guion[j - 1] : 0; int letras = 0; double cabe = anchos[f - 1];
        for (int i = j - 1; i >= f - 1; i--) {
            a += p.ancho[i] + (i < j - 1 ? p.junta[i + 1] : 0); letras += p.letras[i];
            double previo = c[en(f - 1, i)];
            if (previo >= INF) continue;
            double t = a * tam;
            if (t > cabe) { if (t > cabe + 4 * esp + 200) break; continue; }
            double hueco = (cabe - t) / max(cabe, 1.0), q = previo + hueco * hueco * (f == m ? 0.5 : 1);
            if (guion) q += 0.55;
            if (f == m && m > 1 && letras <= 2) q += 0.4;      // viuda
            if (q < c[en(f, j)]) { c[en(f, j)] = q; de[en(f, j)] = i; }
        }
    }
    if (c[en(m, n)] >= INF) return false;
    nota = c[en(m, n)] / m; fin.assign(m, 0);
    for (int f = m, j = n; f > 0; f--) { fin[f - 1] = j; j = de[en(f, j)]; }
    return true;
}

struct Zona { const double *medio; int alto; double cy, maximo; };

static Acomodo acomodar(const Piezas &p, const Zona &z, double tam, double total, double esp, double mayus, double interlinea) {
    double paso = tam * interlinea;
    int maximo = max(1, (int)((z.alto - mayus * tam) / paso) + 1), minimo = max(1, (int)(total * tam / max(2 * z.maximo, 1.0)));
    Acomodo mejor; vector<double> anchos; vector<int> fin;
    for (int n = minimo; n <= min(min(maximo, p.n), minimo + 9); n++) for (double dy : {0.0, -0.35 * tam, 0.35 * tam}) {
        double arriba = z.cy - ((n - 1) * paso + mayus * tam) / 2 + dy; bool cabe = true;
        anchos.clear();
        for (int i = 0; i < n && cabe; i++) {
            int a = (int)std::floor(arriba + i * paso), b = (int)std::ceil(arriba + i * paso + mayus * tam);
            if (a < 0 || b >= z.alto) { cabe = false; break; }
            double q = 2 * *std::min_element(z.medio + a, z.medio + b + 1);
            if (q <= 0) cabe = false;
            anchos.push_back(q);
        }
        double nota;
        if (!cabe || !partir(p, anchos, tam, esp * tam, nota, fin)) continue;
        nota += 0.02 * n + (dy ? 0.03 : 0);
        if (!mejor.si || nota < mejor.nota) { mejor.si = true; mejor.nota = nota; mejor.arriba = arriba; mejor.fin = fin; }
    }
    return mejor;
}

// Mayor tamaño con el que el texto cabe bien. Dos juegos de piezas: palabras enteras y partidas en sílabas.
// sale: tamaño, y inicial, 1 si partió palabras. fin: última pieza (sin incluir) de cada renglón. Devuelve cuántos renglones, o 0.
API int ajustar(const double *medio, int alto, double cy,
                int n1, const double *a1, const double *j1, const double *g1, const int *l1, const u8 *p1,
                int n2, const double *a2, const double *j2, const double *g2, const int *l2, const u8 *p2,
                double total, double esp, double mayus, double interlinea, double tope, double piso, int con_silabas, double *sale, int *fin) {
    if (alto < 1) return 0;
    Zona z{medio, alto, cy, *std::max_element(medio, medio + alto)};
    Piezas ps[2] = {{n1, a1, j1, g1, l1, p1}, {n2, a2, j2, g2, l2, p2}};
    auto prueba = [&](int cual, int tam) { return acomodar(ps[cual], z, tam, total, esp, mayus, interlinea); };
    auto buscar = [&](int cual, int &tam) {
        int a = (int)piso, b = (int)max(piso, tope); Acomodo r;
        while (a <= b) { int m = (a + b) / 2; Acomodo q = prueba(cual, m); if (q.si) { r = q; tam = m; a = m + 1; } else b = m - 1; }
        return r;
    };
    int tam = 0, cual = 0; Acomodo r = buscar(0, tam);
    if (con_silabas && (!r.si || tam < 0.74 * tope)) {      // solo se parten palabras si de verdad ayuda
        int t2 = 0; Acomodo g = buscar(1, t2);
        if (g.si && (!r.si || t2 > 1.18 * tam)) { r = g; tam = t2; cual = 1; }
    }
    if (!r.si) return 0;
    // un pelo más chica si así los renglones quedan mejor repartidos
    double mejor = 1e18; int final = tam; Acomodo queda = r; int antes = -1;
    for (double k : {1.0, 0.96, 0.92, 0.88}) {
        int s = (int)std::nearbyint(tam * k);
        if (s == antes || s < piso) continue;
        antes = s; Acomodo q = prueba(cual, s);
        if (!q.si) continue;
        double nota = q.nota + 1.1 * (1 - (double)s / tam);
        if (nota < mejor) { mejor = nota; queda = q; final = s; }
    }
    sale[0] = final; sale[1] = queda.arriba; sale[2] = cual;
    for (size_t i = 0; i < queda.fin.size(); i++) fin[i] = queda.fin[i];
    return (int)queda.fin.size();
}

// ---------- letras sobre la página ----------
// Reduce una capa RGBA ss veces (sin halos en los bordes) y la mezcla con la página en (x, y).
API void pegar(u8 *img, int h, int w, const u8 *capa, int ch, int cw, int ss, int x, int y) {
    int H = ch / ss, W = cw / ss, y0 = max(0, -y), y1 = min(H, h - y), x0 = max(0, -x), x1 = min(W, w - x);
    const float area = (float)(ss * ss);
    repartir(max(0, y1 - y0), [&](int a, int b, int) {
        for (int i = a + y0; i < b + y0; i++) for (int j = x0; j < x1; j++) {
            int al = 0; float c[3] = {};
            for (int v = 0; v < ss; v++) {
                const u8 *p = capa + ((size_t)(i * ss + v) * cw + j * ss) * 4;
                for (int u = 0; u < ss; u++, p += 4) if (p[3]) { al += p[3]; float t = p[3] / 255.f; c[0] += p[0] * t; c[1] += p[1] * t; c[2] += p[2] * t; }
            }
            if (!al) continue;
            float alfa = std::floor(al / area + 0.5f) / 255.f, suma = al / 255.f; u8 *q = img + ((size_t)(i + y) * w + j + x) * 3;
            for (int k = 0; k < 3; k++) q[k] = (u8)min(255.f, max(0.f, q[k] * (1 - alfa) + min(255.f, c[k] / suma) * alfa + 0.5f));
        }
    });
}
