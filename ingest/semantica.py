"""Mapa semántico aprendido de los títulos reales de licitaciones (PLACSP) y convocatorias (BDNS).

Para cada término frecuente calcula:
  - términos asociados (coaparición en el mismo título por encima de lo esperable: PMI ponderado)
  - códigos CPV con los que suele aparecer
Salida: public/data/semantica.json
"""
import math
import re
import unicodedata
from collections import Counter, defaultdict

import pyarrow.parquet as pq

from common import OUT, SEED, WORK, dump, load

STOP = set("""
a al algo algun alguna algunas alguno algunos ante antes aquel aquella aquellas aquellos aqui asi aun bajo bien cabe cada
como con contra cual cuales cuando de del desde donde dos durante e el ella ellas ellos en entre era es esa esas ese eso
esos esta estas este esto estos fue ha han hasta hay la las le les lo los mas me mediante mi mientras muy no nos o otra
otras otro otros para pero por porque que quien se ser si sin sobre su sus tal tambien tanto te tras tu un una unas uno
unos y ya i els les per amb del dels la el als d l s n
servicio servicios contrato contratos contratacion suministro suministros obra obras expediente lote lotes adquisicion
mediante procedimiento abierto simplificado menor prestacion realizacion ejecucion objeto necesario necesarios
ayuntamiento municipal municipio diputacion provincial excmo consejeria direccion general junta gobierno
ano anos ejercicio periodo meses dias plazo segundo primera primer fase convocatoria convocatorias subvencion subvenciones
ayudas ayuda resolucion orden decreto extracto bases reguladoras regulan aprueba aprobacion concesion destinadas
destinados dirigidas dirigidos financiar financiacion correspondiente correspondientes relativo relativa sede
condiciones especiales criterios adjudicacion tramitacion anticipada caracter incluidas incluido incluida armonizada
derivado derivados acuerdo acuerdos marco sujeto sujeta regulacion cualquier cargo cofinanciado cofinanciada financiado
financiada dentro provincia provincias insular cabildo comarca comarcal local locales entidad entidades publica publico
publicas publicos empresarial tragsa sepad tsa gerencia_org mancomunidad consorcio fundacion universidad hospital
centro centros complejo area areas distrito zona zonas calle avenida edificio edificios sita situado situada
numero varios varias diversos diversas distintos distintas nuevo nueva nuevos nuevas mismo misma general generales
""".split())
TOKEN = re.compile(r"[a-z][a-z0-9]+")


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return s


LUGARES = set()


def carga_lugares():
    """Topónimos (provincias, CCAA y municipios de DIR3): no aportan significado temático."""
    p = WORK / "dir3_units.json"
    if not p.exists():
        return
    d = load(p)
    nombres = [v["nombre"] for v in d["provincias"].values()] + list(d["ccaa"].values())
    for u in d["units"]:
        if u.get("tipo") == "AY" and u.get("nivel") == 1 and re.match(r"^(Ayuntamiento|Concello|Ajuntament|Udala)", u["name"]):
            nombres.append(re.sub(r"^(Ayuntamiento|Concello|Ajuntament|Udala) d?e?l? ?", "", u["name"]))
    for n in nombres:
        for t in TOKEN.findall(norm(n)):
            if len(t) > 3:
                LUGARES.add(t)
    # palabras comunes que también son topónimos y sí tienen significado temático
    LUGARES.difference_update({"medio", "ambiente", "agua", "aguas", "puerto", "rio", "monte", "montes", "campo", "playa",
                               "salud", "paz", "real", "mar", "valle", "torre", "puente", "fuente", "fuentes", "villa", "nueva"})


def terminos(titulo):
    toks = [t for t in TOKEN.findall(norm(titulo)) if t not in STOP and len(t) > 2 and t.isalpha() and t not in LUGARES]
    out = set(toks)
    for a, b in zip(toks, toks[1:]):
        out.add(f"{a} {b}")
    return out


def run(top_vocab=6000, rel_por_termino=14):
    carga_lugares()
    docs = []
    t = pq.read_table(WORK / "tenders.parquet", columns=["titulo", "cpv"])
    for tit, cpv in zip(t.column("titulo").to_pylist(), t.column("cpv").to_pylist()):
        if tit:
            docs.append((terminos(tit), (cpv or [])[:3]))
    extra = 0
    for f in ("bdns_mrr.json",):
        p = WORK / f
        if p.exists():
            for c in load(p):
                docs.append((terminos(c.get("titulo", "")), []))
                extra += 1
    act = WORK / "bdns_actividad.json"
    if act.exists():
        for org in load(act)["organos"].values():
            for c in org.get("ultimas", []):
                docs.append((terminos(c.get("titulo", "")), []))
                extra += 1
    N = len(docs)
    df = Counter()
    for ts, _ in docs:
        df.update(ts)
    # vocabulario: unigramas con df >= 12 y bigramas con df >= 10
    vocab = [w for w, n in df.most_common() if n >= (10 if " " in w else 12)][:top_vocab]
    V = set(vocab)
    co = defaultdict(Counter)
    cpvc = defaultdict(Counter)
    for ts, cpvs in docs:
        vs = [w for w in ts if w in V]
        if len(vs) > 40:
            vs = sorted(vs, key=lambda w: df[w])[:40]
        for a in vs:
            ca = co[a]
            for b in vs:
                if a != b and not (b in a or a in b):
                    ca[b] += 1
            for c in cpvs:
                cpvc[a][c] += 1
    out = {}
    for w in vocab:
        na = df[w]
        rels = []
        for b, nab in co[w].items():
            if nab < 7 or df[b] < 20:
                continue
            pmi = math.log(nab * N / (na * df[b]))
            if pmi <= 0.8:
                continue
            rels.append((b, round(pmi * min(1.0, nab / 12), 3)))
        rels.sort(key=lambda x: -x[1])
        cp = [[c, n] for c, n in cpvc[w].most_common(6) if n >= 3]
        out[w] = {"df": na, "rel": rels[:rel_por_termino], "cpv": cp}
    plantillas = load(SEED / "servicios.json")["plantillas"] if (SEED / "servicios.json").exists() else []
    dump({"docs": N, "terminos": out, "plantillas": plantillas}, OUT / "semantica.json")
    print(f"  Semántica: {len(out)} términos aprendidos de {N} títulos ({extra} de BDNS)")


if __name__ == "__main__":
    run()
