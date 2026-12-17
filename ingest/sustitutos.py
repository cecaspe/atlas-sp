"""Modelo de términos sustituibles para los campos semánticos (sin IA: semántica distribucional clásica).

Idea: dos expresiones son SUSTITUIBLES cuando aparecen en los mismos huecos de los títulos reales
(«redacción del ___», «asistencia técnica para la ___»), en el mismo tipo de contrato (CPV) y con las mismas
palabras alrededor, pero casi nunca juntas en el mismo título (si van juntas son complementarias, no alternativas).

  1. Expresiones candidatas: n-gramas de 1 a 4 palabras con contenido (sin artículos ni topónimos) frecuentes.
  2. Vector de contexto de cada expresión, en tres bloques ponderados con PPMI:
       huecos (palabra anterior y siguiente), tema (resto de palabras del título) y CPV (4 cifras).
  3. Similitud coseno entre vectores; se penaliza la coaparición en el mismo título y se descartan las anidadas
     («movilidad» / «movilidad urbana»: una contiene a la otra, no son alternativas).
  4. Siglas: una sigla y la expresión cuyas iniciales coinciden (PMUS ↔ plan de movilidad urbana sostenible) se
     refuerzan si además comparten contexto.

Salida: public/data/sustitutos.json  { v, t: [expresión], df: [nº títulos], n: [[[índice, similitud×100, tipo], …]], stop }
"""
import math
import re
import time
from collections import Counter, defaultdict

import numpy as np
import pyarrow.parquet as pq
from scipy import sparse

from common import OUT, WORK, dump, load
from semantica import STOP, LUGARES, carga_lugares, norm

PAL = re.compile(r"[A-Za-zÀ-ÿ0-9]+")
MAXN = 5
# palabras que dentro de una expresión no aportan (pero no la cortan: «plan DE movilidad»)
ENLACE = set("a al de del la las el los y e en para por con o u un una d l".split())


# nombres de organismos dentro del título («… del Ministerio de Transportes y Movilidad Sostenible»): no hablan del
# objeto del contrato y contaminan los contextos. Se quita desde la palabra que lo anuncia hasta el siguiente signo.
INSTIT = set("ministerio ministeri subdireccion secretaria agencia administrador instituto consejeria conselleria "
             "departamento delegacion presidencia organismo confederacion vicepresidencia viceconsejeria "
             "intervencion abogacia tesoreria gerencia subsecretaria concejalia conseller conselleria regidoria "
             # entidades cuyo nombre se cuela en el objeto («… para el Parador de Turismo de Cuenca», «… de Aena SME»)
             "parador paradores aena adif renfe ivace sepe ayuntamiento ajuntament concello diputacion diputacio cabildo "
             "mancomunidad universidad universitat fundacion consorcio".split())
CORTE = re.compile(r"[,.;:()\[\]\-–—/«»\"]")


def palabras(titulo):
    """[(normalizada, original, es_contenido)] de un título, sin nombres de organismos."""
    out = []
    txt = titulo or ""
    letras = [c for c in txt if c.isalpha()]
    mayus = len(letras) > 12 and sum(c.isupper() for c in letras) > 0.6 * len(letras)  # título en MAYÚSCULAS
    for seg in CORTE.split(txt):
        ws = [(norm(m.group(0)), m.group(0)) for m in PAL.finditer(seg)]
        for k, (n, _) in enumerate(ws):
            if n in INSTIT or (n == "direccion" and k + 1 < len(ws) and ws[k + 1][0] == "general"):
                ws = ws[:k]
                break
        for n, o in ws:
            sigla = not mayus and o.isupper() and 2 <= len(o) <= 6 and o.isalpha() and n not in STOP and n not in ENLACE
            cont = sigla or (len(n) > 2 and n.isalpha() and n not in STOP and n not in LUGARES)
            out.append((n, o if sigla or not mayus else o.lower(), cont))
        out.append(("|", "|", False))  # frontera: ninguna expresión cruza un signo
    return out


def ngramas(ws):
    """Expresiones de 1..MAXN palabras de contenido seguidas (admitiendo palabras de enlace entre ellas)."""
    idx = [i for i, w in enumerate(ws) if w[2]]
    res = []
    for a in range(len(idx)):
        for b in range(a, min(a + MAXN, len(idx))):
            # entre dos palabras de contenido solo puede haber palabras de enlace
            if b > a and any(ws[j][0] not in ENLACE for j in range(idx[b - 1] + 1, idx[b])):
                break
            clave = " ".join(ws[i][0] for i in idx[a:b + 1])
            res.append((clave, idx[a], idx[b], a, b))
    return res, idx


def superficie(ws, i, j):
    return " ".join(o if (o.isupper() and len(o) <= 6) else o.lower() for _, o, _ in ws[i:j + 1])


def corpus():
    vistos, docs = set(), []
    t = pq.read_table(WORK / "tenders.parquet", columns=["titulo", "cpv"])
    for tit, cpv in zip(t.column("titulo").to_pylist(), t.column("cpv").to_pylist()):
        k = norm(tit or "")[:300]
        if tit and k not in vistos:  # títulos repetidos (lotes, prórrogas) no deben pesar más
            vistos.add(k)
            docs.append((tit, [c[:4] for c in (cpv or [])[:2]]))
    for c in load(WORK / "bdns_mrr.json") if (WORK / "bdns_mrr.json").exists() else []:
        k = norm(c.get("titulo", ""))[:300]
        if k and k not in vistos:
            vistos.add(k)
            docs.append((c["titulo"], []))
    # títulos de convocatorias de la BDNS (bdns.titulos): aquí se nombran pymes, autónomos, comercio, entidades…
    for tit in load(WORK / "bdns_titulos.json") if (WORK / "bdns_titulos.json").exists() else []:
        k = norm(tit)[:300]
        if k not in vistos:
            vistos.add(k)
            docs.append((tit, []))
    p = OUT / "cpm.parquet"
    if p.exists():
        for tit in pq.read_table(p, columns=["titulo"]).column("titulo").to_pylist():
            k = norm(tit or "")[:300]
            if tit and k not in vistos:
                vistos.add(k)
                docs.append((tit, []))
    return docs


UNIVERSO = 0.40  # similitud temática mínima (coseno de los vectores de tema) para proponer una alternativa


def run(vocab_max=24000, vecinos=10):
    t0 = time.time()
    carga_lugares()
    docs = corpus()
    N = len(docs)
    # ---- 1. frecuencia de documentos de cada expresión y su forma escrita más habitual
    df, surf = Counter(), defaultdict(Counter)
    prep = []
    for tit, cpv in docs:
        ws = palabras(tit)
        gs, idx = ngramas(ws)
        prep.append((ws, gs, idx, cpv))
        vistas = set()
        for clave, i, j, _, _ in gs:
            if clave not in vistas:
                vistas.add(clave)
                df[clave] += 1
                surf[clave][superficie(ws, i, j)] += 1
    # fragmentos: expresiones que casi siempre aparecen dentro de otra más larga («pequeñas y medianas» → «… empresas»)
    ext = Counter()
    for k, n in df.items():
        if n >= 5 and " " in k:
            ts = k.split()
            for sub in (" ".join(ts[1:]), " ".join(ts[:-1])):
                ext[sub] = max(ext[sub], n)
    sigla = lambda k: " " not in k and len(k) <= 6 and surf[k].most_common(1)[0][0].isupper()
    minimo = lambda k: 5 if sigla(k) else 15 if " " not in k else 6
    vocab = [k for k, n in df.most_common() if n >= minimo(k) and n < N * 0.08 and (sigla(k) or ext[k] < 0.7 * n)][:vocab_max]
    V = {k: i for i, k in enumerate(vocab)}
    print(f"  {N} títulos distintos · {len(df)} expresiones · vocabulario {len(vocab)}  ({time.time() - t0:.0f} s)")

    # ---- 2. contextos
    fid = {}
    filas, cols, vals = [], [], []
    post = defaultdict(list)  # expresión -> títulos donde aparece (para la coaparición)

    def f(nombre):
        if nombre not in fid:
            fid[nombre] = len(fid)
        return fid[nombre]

    for d, (ws, gs, idx, cpv) in enumerate(prep):
        cont = [ws[i][0] for i in idx]
        presentes = set()
        for clave, i, j, a, b in gs:
            r = V.get(clave)
            if r is None or r in presentes:
                continue
            presentes.add(r)
            post[r].append(d)
            ctx = []
            if a > 0:
                ctx.append(("H:<" + cont[a - 1], 1.0))
            if b + 1 < len(cont):
                ctx.append(("H:>" + cont[b + 1], 1.0))
            dentro = set(range(a, b + 1))
            pt = 1 / math.sqrt(max(1, len(cont) - len(dentro)))  # los títulos larguísimos no deben dominar
            for k, w in enumerate(cont):
                if k not in dentro:
                    ctx.append(("T:" + w, pt))
            for c in cpv:
                ctx.append(("C:" + c, 1.0))
            for nombre, v in ctx:
                filas.append(r)
                cols.append(f(nombre))
                vals.append(v)
    X = sparse.csr_matrix((np.array(vals, dtype=np.float32), (np.array(filas), np.array(cols))), shape=(len(vocab), len(fid)))
    X.sum_duplicates()
    print(f"  matriz de contextos {X.shape}, {X.nnz} celdas  ({time.time() - t0:.0f} s)")

    # ---- PPMI por bloques (huecos 0.45, tema 0.35, CPV 0.20), cada bloque normalizado
    nombres = np.array(list(fid.keys()))
    bloque = np.array([n[0] for n in nombres])
    fila = np.asarray(X.sum(axis=1)).ravel()
    col = np.asarray(X.sum(axis=0)).ravel()
    X = X.tocoo()
    # PPMI con suavizado del contexto (exponente 0,75): evita que los contextos raros dominen
    pmi = np.log((X.data * (col ** 0.75).sum()) / (fila[X.row] * col[X.col] ** 0.75))
    keep = (pmi > 0) & (X.data >= 2)
    P = sparse.csr_matrix((pmi[keep].astype(np.float32), (X.row[keep], X.col[keep])), shape=X.shape)
    partes = []
    for b, w in (("H", 0.45), ("T", 0.35), ("C", 0.20)):
        m = sparse.diags((bloque == b).astype(np.float32))
        B = P @ m
        nrm = np.sqrt(np.asarray(B.multiply(B).sum(axis=1)).ravel())
        nrm[nrm == 0] = 1
        partes.append(sparse.diags((math.sqrt(w) / nrm).astype(np.float32)) @ B)
    Z = partes[0] + partes[1] + partes[2]
    nrm = np.sqrt(np.asarray(Z.multiply(Z).sum(axis=1)).ravel())
    nrm[nrm == 0] = 1
    Z = (sparse.diags((1 / nrm).astype(np.float32)) @ Z).tocsr()
    # suavizado de las expresiones poco frecuentes: su contexto se completa con el de sus palabras
    # (peso propio = df / (df + 40): con 400 títulos manda el propio; con 10, sobre todo las palabras)
    # cada palabra pesa según lo específica que es (idf): en «plan de igualdad» manda «igualdad», no «plan»
    filas_c, cols_c, vals_c = [], [], []
    own = np.ones(len(vocab), dtype=np.float32)
    for k, i in V.items():
        ps = [w for w in k.split() if w in V and w != k]
        if not ps:
            continue
        a = df[k] / (df[k] + 25)
        own[i] = a
        idf = [math.log(N / df[w]) ** 2 for w in ps]
        for w, x in zip(ps, idf):
            filas_c.append(i); cols_c.append(V[w]); vals_c.append((1 - a) * x / sum(idf))
    M = sparse.diags(own) + sparse.csr_matrix((np.array(vals_c, dtype=np.float32), (filas_c, cols_c)), shape=(len(vocab), len(vocab)))
    Z = (M @ Z).tocsr()
    nrm = np.sqrt(np.asarray(Z.multiply(Z).sum(axis=1)).ravel())
    nrm[nrm == 0] = 1
    Z = (sparse.diags((1 / nrm).astype(np.float32)) @ Z).tocsr()
    ZT = Z.T.tocsc()

    # ---- universo temático: solo el bloque «tema» (palabras que acompañan en el título), suavizado igual y
    # reducido a 64 dimensiones (SVD). Dos expresiones son «del mismo universo» si sus vectores se parecen.
    # Sirve de filtro: una alternativa que comparte hueco («suministro de …») pero no tema no se propone.
    from scipy.sparse.linalg import svds
    BT = P @ sparse.diags((bloque == "T").astype(np.float32))
    n_ = np.sqrt(np.asarray(BT.multiply(BT).sum(axis=1)).ravel()); n_[n_ == 0] = 1
    BT = (M @ (sparse.diags((1 / n_).astype(np.float32)) @ BT)).tocsr()
    U, sv, _ = svds(BT.astype(np.float64), k=64)
    E = (U * sv).astype(np.float32)
    n_ = np.linalg.norm(E, axis=1); n_[n_ == 0] = 1
    E = E / n_[:, None]
    np.clip(np.round(E * 127), -127, 127).astype(np.int8).tofile(OUT / "sustitutos_tema.bin")
    print(f"  universo temático {E.shape}  ({time.time() - t0:.0f} s)")
    # control: parejas buenas y malas
    por_texto = {norm(surf[k].most_common(1)[0][0]): i for k, i in V.items()}
    for x, y in [("turismo", "sector turístico"), ("turismo", "promoción turística"), ("turismo", "frutas y verduras frescas"), ("turismo", "moluscos frescos"),
                 ("turismo", "españa"), ("turismo", "hostelería"), ("pymes", "microempresas"), ("pymes", "emprendedores"), ("pymes", "transfronterizo"),
                 ("pymes", "sector turístico"), ("pymes", "economía social"), ("pymes", "autónomos"), ("asesoramiento", "consultoría"), ("asesoramiento", "promoción de la mujer"),
                 ("ciberseguridad", "seguridad informática"), ("ciberseguridad", "vigilancia y seguridad"), ("ciberseguridad", "evolución"), ("movilidad sostenible", "plan de movilidad"),
                 ("movilidad sostenible", "limpieza viaria"), ("movilidad sostenible", "carril bici"), ("sostenibilidad", "medio ambiente"), ("sostenibilidad", "turismo")]:
        i, j = por_texto.get(norm(x)), por_texto.get(norm(y))
        print(f"    tema {x} ~ {y}: {'-' if i is None or j is None else round(float(E[i] @ E[j]), 2)}")

    # ---- siglas: iniciales de las expresiones de 2..5 palabras
    iniciales = defaultdict(list)
    for k, i in V.items():
        ps = k.split()
        if 2 <= len(ps) <= 5:
            iniciales["".join(p[0] for p in ps)].append(i)
    es_sigla = [len(k) <= 6 and " " not in k and surf[k].most_common(1)[0][0].isupper() for k in vocab]

    # ---- 3. vecinos
    conj = [set(post[i]) for i in range(len(vocab))]
    tokens = [set(k.split()) for k in vocab]
    claves = vocab
    salida = []
    TROZO = 1500
    for a in range(0, len(vocab), TROZO):
        S = (Z[a:a + TROZO] @ ZT).toarray()
        TE = E[a:a + TROZO] @ E.T
        for r in range(S.shape[0]):
            i = a + r
            s = S[r]
            s[i] = 0
            cand = np.argpartition(-s, 60)[:60]
            sig = set(iniciales.get(vocab[i], [])) if es_sigla[i] else set()
            res = []
            for j in cand:
                sim = float(s[j])
                if sim < 0.08:
                    continue
                if TE[r, j] < UNIVERSO:
                    continue  # mismo hueco pero otro tema («moluscos frescos» no sustituye a «turismo»)
                if tokens[i] <= tokens[j] or tokens[j] <= tokens[i] or claves[i] in claves[j]:
                    continue  # anidadas o variantes que ya cubre la búsqueda por texto («fotovoltaica» ⊂ «fotovoltaicas»)
                tipo = 0
                if j in sig or (es_sigla[j] and i in set(iniciales.get(vocab[j], []))):
                    tipo = 1
                    sim = max(sim, 0.5) * 1.4
                else:
                    co = len(conj[i] & conj[j]) / max(1, min(len(conj[i]), len(conj[j])))
                    sim *= max(0.0, 1 - 2.5 * co)  # juntas a menudo = complementarias
                if sim >= 0.1:
                    res.append((j, sim, tipo))
            res.sort(key=lambda x: -x[1])
            salida.append([[int(j), int(round(min(sim, 1) * 100)), t] for j, sim, t in res[:vecinos]])
        print(f"   vecinos {min(a + TROZO, len(vocab))}/{len(vocab)}  ({time.time() - t0:.0f} s)")

    textos = [surf[k].most_common(1)[0][0] for k in vocab]
    dump({"v": 2, "tema": {"k": 64, "f": "sustitutos_tema.bin"}, "docs": N, "t": textos, "df": [df[k] for k in vocab], "n": salida,
          "stop": sorted((STOP | ENLACE) - {"plan", "planes"})}, OUT / "sustitutos.json")
    con = sum(1 for x in salida if x)
    print(f"  Sustitutos: {len(vocab)} expresiones, {con} con alternativas  ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    run()
