"""Construye el grafo del sector público y los ficheros estáticos de la web.

Entradas (data/work): dir3_units.json, bdns_organos.json, bdns_actividad.json, bdns_mrr.json (opc.),
tenders.parquet (opc.); semillas data/seed/ue.json y prtr.json.
Salidas (public/data): graph.json, pos.bin, org/NNN.json, licitaciones.parquet, flujos.json,
cpv.json, meta.json
"""
import math
import re
import zlib
from collections import Counter, defaultdict
from datetime import datetime, date

import numpy as np

from common import OUT, SEED, WORK, RAW, dump, load, norm

SHARDS = 512
HOY = date.today().isoformat()
HORIZONTE = date.fromordinal(date.today().toordinal() + 548).isoformat()  # 18 meses


def fin_estimado(fin, inicio, duracion, adjudicaciones):
    """Fecha de fin del contrato: declarada o inicio (o adjudicación) + duración."""
    base = inicio or next((a.get("fecha") for a in (adjudicaciones or []) if a.get("fecha")), None)
    try:
        if fin:
            # solo contratos de duración relevante (≥ 6 meses): los recurrentes se vuelven a licitar
            if base and (date.fromisoformat(fin[:10]) - date.fromisoformat(base[:10])).days < 180:
                return None
            return fin[:10]
        if not base or not duracion:
            return None
        n, unidad = duracion.split()[:2] if " " in duracion else (duracion, "MON")
        n = float(n)
        dias = {"ANN": 365.25, "MON": 30.44, "DAY": 1, "WEE": 7}.get(unidad[:3].upper(), 30.44) * n
        if dias < 180 or dias > 365 * 12:
            return None
        return date.fromordinal(date.fromisoformat(base[:10]).toordinal() + int(dias)).isoformat()
    except (ValueError, TypeError):
        return None
RNG = np.random.default_rng(7)

ROOT_NAMES = {
    "EA9999999": "Administración General del Estado",
    "A99999999": "Comunidades y Ciudades Autónomas",
    "LA9999999": "Administración Local",
    "U99999999": "Universidades públicas",
    "I99999999": "Órganos constitucionales e institucionales",
}
ADMIN_ROOT = {"AGE": "EA9999999", "CCAA": "A99999999", "EELL": "LA9999999", "UNIV": "U99999999", "INST": "I99999999"}

SYN = [
    (r"\b(concello|ajuntament|udala|udaletxea|ayuntamiento|ayto)\b", "ayto"),
    (r"\b(diputacion provincial|diputacion prov|diputacio|diputacion foral|diputacion)\b", "diputacion"),
    (r"\b(consejeria|conselleria|conselleria|departamento|departament|consejería)\b", "consejeria"),
    (r"\b(ministerio)\b", "ministerio"),
]
EXTRA_STOP = {"o", "os", "as", "les", "els", "lo"}


def key(s):
    k = norm(s)
    for pat, rep in SYN:
        k = re.sub(pat, rep, k)
    return " ".join(w for w in k.split() if w not in EXTRA_STOP)


SIGLA_STOP = {"de", "del", "la", "las", "el", "los", "para", "por", "a", "en", "al", "d", "l", "les", "dels", "da", "do"}


def siglas(nombre):
    """Siglas de un organismo: las que figuran entre paréntesis y las iniciales (con y sin conjunciones).
    'Instituto para la Competitividad Empresarial de Castilla y León' -> ICECYL, ICECL"""
    out = set(re.findall(r"\(([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑ.\-]{1,14})\)", nombre))
    limpio = re.sub(r"\(.*?\)", " ", nombre)
    palabras = [w for w in re.split(r"[\s,.\-/']+", limpio) if w]
    if 3 <= len(palabras) <= 14:
        con = [w for w in palabras if w.lower() not in SIGLA_STOP]
        sin = [w for w in con if w.lower() not in ("y", "e", "i")]
        for ws in (con, sin):
            s = "".join(w[0] for w in ws if w[0].isalpha()).upper()
            if 3 <= len(s) <= 9:
                out.add(s)
    return " ".join(sorted(x.replace(".", "") for x in out))


def siglas_curadas(g, ue, idx):
    por_clave = defaultdict(list)
    for n in g.nodes.values():
        por_clave[key(n["name"])].append(n["id"])
    out = {}
    for sig, nombre in ue.get("siglas_por_nombre", {}).items():
        hits = por_clave.get(key(nombre))
        if hits:
            out[sig] = idx[min(hits, key=lambda c: g.nodes[c].get("nivel") or 9)]
        else:
            print("  sigla sin casar:", sig)
    return out


def nif_norm(v):
    v = re.sub(r"[^A-Z0-9]", "", (v or "").upper())
    if len(v) == 11 and v.startswith("ES"):
        v = v[2:]
    return v or None


def filas_adjudicacion(row, adjs, lotes_base, fondos):
    """Una fila por lote adjudicado, con la baja calculada sobre el presupuesto base sin IVA del lote."""
    base_lote = {str(l["id"]): l["importe"] for l in (lotes_base or []) if l.get("id") and l.get("importe")}
    out = []
    for a in adjs or []:
        if not (a.get("nif") or a.get("nombre")):
            continue
        lote = a.get("lote")
        if lote and str(lote) in base_lote:
            base = base_lote[str(lote)]
        elif len(base_lote) <= 1:
            base = row["importe"] or None
        else:
            base = None
        imp = a.get("importe")
        baja = None
        if base and imp and base > 0 and imp > 0:
            b = 1 - imp / base
            baja = b if -0.02 <= b <= 0.9 else None
        omin, omax = a.get("oferta_min"), a.get("oferta_max")
        bmin = 1 - omin / base if base and omin and 0 < omin <= base * 1.02 and 1 - omin / base <= 0.9 else None
        bmax = 1 - omax / base if base and omax and 0 < omax <= base * 1.02 and bmin is not None else None
        out.append({
            "id": row["id"], "titulo": row["titulo"], "org": row["org"], "org_nombre": row["org_nombre"],
            "nuts": row["nuts"], "tipo": row["tipo"], "proc": row["proc"], "cpv": row["cpv"],
            "fondos": [f for f in fondos or [] if f != "NO-EU"], "publicado": row["publicado"],
            "fecha": a.get("fecha") or row["updated"], "lote": lote, "nif": nif_norm(a.get("nif")),
            "empresa": (a.get("nombre") or "").strip(), "importe": imp, "base": base, "baja": baja,
            "ofertas": a.get("ofertas"), "ofertas_pyme": a.get("ofertas_pyme"), "baja_min": bmin, "baja_max": bmax,
            "pyme": {"true": True, "false": False}.get((a.get("pyme") or "").lower()), "url": row["url"]})
    return out


def escribe_adjudicaciones(rows, idx, g):
    import pyarrow as pa
    import pyarrow.parquet as pq
    rows.sort(key=lambda r: r["fecha"] or "", reverse=True)
    col = lambda k: [r[k] for r in rows]
    tb = pa.table({
        "id": col("id"), "titulo": col("titulo"),
        "org": pa.array([idx[r["org"]] for r in rows], pa.int32()), "org_nombre": col("org_nombre"),
        "ca": [g.nodes[r["org"]].get("ca") or "" for r in rows], "nuts": col("nuts"),
        "tipo": col("tipo"), "proc": col("proc"), "cpv": col("cpv"), "fondos": col("fondos"),
        "publicado": col("publicado"), "fecha": [(r["fecha"] or "")[:10] for r in rows], "lote": col("lote"),
        "nif": col("nif"), "empresa": col("empresa"),
        "importe": pa.array(col("importe"), pa.float64()), "base": pa.array(col("base"), pa.float64()),
        "baja": pa.array(col("baja"), pa.float64()), "ofertas": pa.array(col("ofertas"), pa.float64()),
        "ofertas_pyme": pa.array(col("ofertas_pyme"), pa.float64()),
        "baja_min": pa.array(col("baja_min"), pa.float64()), "baja_max": pa.array(col("baja_max"), pa.float64()),
        "pyme": pa.array(col("pyme"), pa.bool_()), "url": col("url"),
    })
    pq.write_table(tb, OUT / "adjudicaciones.parquet", compression="zstd", row_group_size=20000)
    con_baja = sum(1 for r in rows if r["baja"] is not None)
    print(f"  adjudicaciones.parquet: {tb.num_rows} lotes adjudicados ({con_baja} con baja calculable)")


def escribe_vencimientos(lic, idx, g):
    """Contratos adjudicados cuyo fin estimado cae en los próximos 18 meses: relicitaciones previsibles."""
    import pyarrow as pa
    import pyarrow.parquet as pq
    rows = [(nid, v) for nid, L in lic.items() for v in L.get("vencen", []) if nid in idx]
    rows.sort(key=lambda r: r[1]["fin"])
    tb = pa.table({
        "id": [v["id"] for _, v in rows], "titulo": [v["titulo"] for _, v in rows],
        "org": pa.array([idx[n] for n, _ in rows], pa.int32()), "ca": [g.nodes[n].get("ca") or "" for n, _ in rows],
        "fin": [v["fin"] for _, v in rows], "importe": pa.array([v["importe"] for _, v in rows], pa.float64()),
        "adjudicatario": [v["adjudicatario"] for _, v in rows], "cpv": [v["cpv"] for _, v in rows],
    })
    pq.write_table(tb, OUT / "vencimientos.parquet", compression="zstd")
    print(f"  vencimientos.parquet: {tb.num_rows} contratos")


def geo_de(g, n):
    k = n
    while k:
        m = re.match(r"L01(\d{5})\d$", k)
        if m:
            return "m" + m.group(1)
        k = g.nodes[k]["parent"]
    nd = g.nodes[n]
    if nd["admin"] == "EELL" and nd.get("prov"):
        return "p" + nd["prov"]
    return ""


def shard_of(node_id):
    return zlib.crc32(node_id.encode()) % SHARDS


class G:
    def __init__(self):
        self.nodes = {}
        self.order = []

    def add(self, nid, name, parent, tipo, admin, **kw):
        if nid in self.nodes:
            return self.nodes[nid]
        n = {"id": nid, "name": name, "parent": parent, "tipo": tipo, "admin": admin, **kw}
        self.nodes[nid] = n
        self.order.append(nid)
        return n


def build_structure(g, dir3, ue):
    g.add("ES", "Sector Público Español", None, "RAIZ", "ES", nivel=0)
    provs, ccaa = dir3["provincias"], dir3["ccaa"]
    units = dir3["units"]
    ids = {u["id"] for u in units}
    for u in units:
        nid = u["id"]
        parent = u.get("parent")
        if nid in ROOT_NAMES:
            g.add(nid, ROOT_NAMES[nid], "ES", "GRP", u["admin"], nivel=0)
            continue
        if not parent or parent not in ids or parent == nid:
            parent = ADMIN_ROOT[u["admin"]]
        if u["admin"] == "EELL" and parent == "LA9999999" and u.get("prov") in provs:
            p = u["prov"]
            ca = provs[p]["ca"]
            gca, gp = f"EL-C{ca}", f"EL-P{p}"
            g.add(gca, f"Entidades locales · {ccaa.get(ca, ca)}", "LA9999999", "GRP", "EELL", nivel=0, ca=ca)
            g.add(gp, f"Entidades locales · {provs[p]['nombre']}", gca, "GRP", "EELL", nivel=0, prov=p, ca=ca)
            parent = gp
        extra = {k: u[k] for k in ("nif", "nivel", "edp", "raiz", "prov", "contacto") if u.get(k)}
        if u["admin"] == "CCAA":
            extra["ca"] = nid[1:3]
        elif u.get("prov") in provs:
            extra["ca"] = provs[u["prov"]]["ca"]
        g.add(nid, u["name"], parent, u.get("tipo") or "ZZ", u["admin"], **extra)
    # Orden padre->hijo garantizado: re-encadenar nodos cuyo padre se añadió después no es problema
    # porque el layout usa el mapa de hijos, no el orden.
    for n in ue["nodos"]:
        g.add(n["id"], n["name"], n.get("parent"), "UE", "UE", desc=n.get("desc"), nivel=0)


# ---------------------------------------------------------------- cruce BDNS -> nodos
def bdns_index(g, dir3, bdns_org):
    """Devuelve dict 'n1|n2|n3' -> node id, creando nodos para convocantes no presentes en DIR3."""
    provs = dir3["provincias"]
    prov_by_name = {}
    for code, p in provs.items():
        for part in re.split(r"/", p["nombre"]):
            prov_by_name[key(part)] = code
    ccaa_by_name = {key(v): k for k, v in dir3["ccaa"].items()}

    by_key_admin = defaultdict(list)
    for n in g.nodes.values():
        if n["tipo"] in ("GRP", "RAIZ", "UE"):
            continue
        by_key_admin[(n["admin"], key(n["name"]))].append(n["id"])

    def best(cands, pref=None):
        if not cands:
            return None
        if pref:
            c2 = [c for c in cands if pref(g.nodes[c])]
            if c2:
                cands = c2
        return min(cands, key=lambda c: (g.nodes[c].get("nivel") or 9))

    def ca_code(name):
        k = key(name)
        if k in ccaa_by_name:
            return ccaa_by_name[k]
        for kk, v in ccaa_by_name.items():
            if kk in k or k in kk:
                return v
        return None

    gov_by_ca = {n["id"][1:3]: n["id"] for n in g.nodes.values() if n["admin"] == "CCAA" and n.get("nivel") == 1}
    mapping, created = {}, 0
    for o in bdns_org:
        path = o["path"]
        adm = o["admin"]
        nid = None
        if adm == "C":
            minis = best(by_key_admin.get(("AGE", key(path[0])), []))
            if len(path) == 1:
                nid = minis
            else:
                cands = by_key_admin.get(("AGE", key(path[-1])), [])
                raiz = g.nodes[minis].get("raiz") if minis else None
                nid = best(cands, (lambda n: n.get("raiz") == raiz) if raiz else None) or minis
            k3 = ("ESTADO", path[0], path[1] if len(path) > 1 else path[0])
        elif adm == "A":
            ca = ca_code(path[0])
            gov = gov_by_ca.get(ca)
            if len(path) == 1:
                nid = gov
            else:
                cands = by_key_admin.get(("CCAA", key(path[-1])), [])
                nid = best(cands, (lambda n: n.get("ca") == ca) if ca else None) or gov
            k3 = ("AUTONOMICA", path[0], path[1] if len(path) > 1 else path[0])
        elif adm == "L":
            pv = prov_by_name.get(key(path[0].split("/")[-1])) or prov_by_name.get(key(path[0].split("/")[0]))
            pref = (lambda n: n.get("prov") == pv) if pv else None
            if len(path) >= 2:
                cands = by_key_admin.get(("EELL", key(path[-1])), [])
                nid = best(cands, pref)
                if not nid:
                    nid = best(by_key_admin.get(("EELL", key("ayuntamiento " + path[1])), []), pref)
            k3 = ("LOCAL", path[1] if len(path) > 1 else path[0], path[-1])
        else:
            parent = "BD-OTROS"
            g.add("BD-OTROS", "Otros convocantes BDNS (Grupos de Acción Local, fundaciones…)", "ES", "GRP", "OTROS", nivel=0)
            if len(path) > 1:
                parent = mapping.get(("OTROS", path[0], path[0])) or parent
            nid = f"BD-{o['id']}"
            g.add(nid, path[-1].strip(), parent, "BDNS", "OTROS", nivel=len(path))
            created += 1
            k3 = ("OTROS", path[0], path[-1])
        if nid:
            g.nodes[nid].setdefault("bdns_ids", []).append(o["id"])
            mapping[k3] = nid
    print(f"  BDNS: {len(mapping)} órganos casados con el árbol ({created} nodos nuevos de 'otros')")
    return mapping


# ---------------------------------------------------------------- BOE: cargos -> nodos
CARGO_RX = [
    (r"^(?:director|directora) general (de|del|de la) ", r"Dirección General \1 "),
    (r"^secretari[oa] de estado (de|del|de la|para) ", r"Secretaría de Estado \1 "),
    (r"^secretari[oa] general (de|del|de la|para) ", r"Secretaría General \1 "),
    (r"^secretari[oa] general técnic[oa]", "Secretaría General Técnica"),
    (r"^subsecretari[oa] (de|del|de la) ", r"Subsecretaría \1 "),
    (r"^(?:delegad[oa]) del gobierno en ", "Delegación del Gobierno en "),
    (r"^(?:director|directora) del gabinete (de|del) ", r"Gabinete \1 "),
    (r"^(?:presidente|presidenta|director|directora|vicepresidente|vicepresidenta) (?:ejecutiv[oa] )?(?:de la |del |de )", ""),
]


def ckey(s):
    k = key(s)
    k = re.sub(r"\b(entidad publica empresarial|epe|e p e|organismo autonomo|sociedad estatal|s a|sa|sme|s m e|m p)\b", " ", k)
    return " ".join(k.split())


def cargos_a_nodos(g, cargos):
    ministerios = {key(n["name"]): n["id"] for n in g.nodes.values() if n["admin"] == "AGE" and n.get("nivel") == 1}
    por_raiz = defaultdict(list)
    todos = defaultdict(list)
    for n in g.nodes.values():
        if n["tipo"] in ("GRP", "RAIZ"):
            continue
        k = ckey(n["name"])
        todos[k].append(n["id"])
        if n.get("raiz"):
            por_raiz[n["raiz"]].append((k, n["id"]))
    age_pool = [(ckey(n["name"]), n["id"]) for n in g.nodes.values() if n["admin"] == "AGE" and (n.get("nivel") or 9) <= 4]
    out = defaultdict(list)
    casados = 0
    for c in cargos:
        dep = key(c["departamento"])
        mini = ministerios.get(dep) or next((v for k, v in ministerios.items() if k in dep or dep in k), None)
        cand = c["cargo"]
        for rx, rep in CARGO_RX:
            if re.search(rx, cand, re.I):
                cand = re.sub(rx, rep, cand, count=1, flags=re.I)
                break
        ck = ckey(cand)
        nid = None

        def mejor(pool, umbral):
            best = None
            for k, i in pool:
                if not k or not ck:
                    continue
                if k == ck:
                    sc = 0
                elif ck in k:
                    sc = 1 + (len(k) - len(ck)) / 10
                elif k in ck and len(k) > 0.6 * len(ck):
                    sc = 2 + (len(ck) - len(k)) / 10
                else:
                    continue
                sc += (g.nodes[i].get("nivel") or 9) * 0.01
                if sc <= umbral and (best is None or sc < best[0]):
                    best = (sc, i)
            return best[1] if best else None

        nid = mejor(por_raiz.get(mini, []) if mini else [], 99)
        # entes con raíz propia en DIR3 (EPE, agencias…): búsqueda en toda la AGE, solo coincidencias claras
        if not nid and len(ck) > 12:
            nid = mejor(age_pool, 3)
        if not nid and todos.get(ck):
            nid = min(todos[ck], key=lambda i: g.nodes[i].get("nivel") or 9)
        if nid:
            casados += 1
        nid = nid or mini
        if nid:
            out[nid].append({k: c[k] for k in ("fecha", "tipo", "persona", "cargo", "url")})
    print(f"  BOE: {casados}/{len(cargos)} cargos asignados a su unidad exacta")
    return out


# ---------------------------------------------------------------- PLACSP
def load_tenders():
    p = WORK / "tenders.parquet"
    if not p.exists():
        print("  (sin tenders.parquet: se construye sin licitaciones)")
        return None
    import pyarrow.parquet as pq
    t = pq.read_table(p)
    print(f"  PLACSP: {t.num_rows} expedientes")
    return t


def placsp_orgs(g, tenders):
    """Asigna cada expediente a un nodo; crea nodos para órganos sin DIR3. Devuelve lista node_id por fila."""
    nif_idx = defaultdict(list)
    name_idx = defaultdict(list)
    for n in g.nodes.values():
        if n.get("nif"):
            nif_idx[n["nif"]].append(n["id"])
        if n["tipo"] not in ("GRP", "RAIZ"):
            name_idx[key(n["name"])].append(n["id"])
    d3 = tenders.column("org_dir3").to_pylist()
    nif = tenders.column("org_nif").to_pylist()
    plat = tenders.column("org_plat").to_pylist()
    nom = tenders.column("org_nombre").to_pylist()
    padres = tenders.column("org_padres").to_pylist()
    g.add("PL-ROOT", "Órganos de contratación sin código DIR3 (PLACSP)", "ES", "GRP", "PLACSP", nivel=0)
    out, cache = [], {}
    stats = Counter()
    for i in range(tenders.num_rows):
        code = (d3[i] or "").strip()
        tn = nif[i]
        # El NIF del órgano manda sobre el código DIR3: muchos entes instrumentales (p. ej. ICECYL)
        # publican con el DIR3 genérico de su administración pero con su propio NIF.
        propio = None
        if tn and tn in nif_idx and len(nif_idx[tn]) <= 40:
            propio = min(nif_idx[tn], key=lambda c: (g.nodes[c].get("nivel") or 9))
        if code in g.nodes:
            cn = g.nodes[code].get("nif")
            if not tn or not cn or tn == cn:
                out.append(code)
                stats["dir3"] += 1
                continue
            if propio:
                out.append(propio)
                stats["nif>dir3"] += 1
                continue
        elif propio:
            out.append(propio)
            stats["nif"] += 1
            continue
        ck = plat[i] or nif[i] or nom[i]
        if ck in cache:
            out.append(cache[ck])
            continue
        nid = f"PL-{plat[i] or nif[i] or abs(hash(nom[i]))}"
        parent = code if code in g.nodes else None  # ente con NIF propio no recogido en DIR3: cuelga de su administración
        # 1) cadena de padres de PLACSP casada por nombre
        chain = padres[i] or []
        for nm in ([] if parent else chain):
            hits = name_idx.get(key(nm), [])
            if hits:
                parent = min(hits, key=lambda c: (g.nodes[c].get("nivel") or 9))
                break
        # 2) NIF
        if not parent and nif[i] and nif[i] in nif_idx:
            parent = min(nif_idx[nif[i]], key=lambda c: (g.nodes[c].get("nivel") or 9))
        # 3) grupos según la jerarquía de PLACSP
        if not parent:
            parent = "PL-ROOT"
            for nm in reversed([c for c in chain if c != "Sector Público"][1:] or []):
                gid = f"PLG-{abs(hash((parent, nm)))}"
                g.add(gid, nm, parent, "GRP", "PLACSP", nivel=0)
                parent = gid
            stats["grupo"] += 1
        else:
            stats["casado"] += 1
        g.add(nid, nom[i] or "Órgano sin nombre", parent, "PL", g.nodes[parent]["admin"] if parent in g.nodes else "PLACSP",
              nivel=(g.nodes[parent].get("nivel") or 0) + 1, nif=nif[i], dir3_placsp=code or None)
        name_idx[key(nom[i] or "")].append(nid)
        cache[ck] = nid
        out.append(nid)
    print(f"  PLACSP órganos: {dict(stats)}")
    return out


# ---------------------------------------------------------------- layout 3D
def fib_cap(k, f):
    """k direcciones casi uniformes en un casquete esférico alrededor de +Z que cubre la fracción f."""
    i = np.arange(k) + 0.5
    z = 1 - (i / k) * 2 * f
    r = np.sqrt(np.clip(1 - z * z, 0, 1))
    phi = i * math.pi * (3 - math.sqrt(5))
    return np.stack([r * np.cos(phi), r * np.sin(phi), z], 1)


def rot_to(v, d):
    """Rota vectores v (alrededor de +Z) para que +Z apunte a d."""
    z = np.array([0, 0, 1.0])
    d = d / (np.linalg.norm(d) + 1e-9)
    c = float(np.dot(z, d))
    if c > 0.9999:
        return v
    if c < -0.9999:
        return v * np.array([1, -1, -1.0])
    ax = np.cross(z, d)
    s = np.linalg.norm(ax)
    ax /= s
    K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
    R = np.eye(3) + K * s + K @ K * (1 - c)
    return v @ R.T


def layout(g):
    ids = g.order
    idx = {n: i for i, n in enumerate(ids)}
    kids = defaultdict(list)
    roots = []
    for n in ids:
        p = g.nodes[n]["parent"]
        if p and p in idx:
            kids[p].append(n)
        else:
            roots.append(n)
    # peso = nº de descendientes (orden postorden iterativo)
    w = {}
    stack = [(r, False) for r in roots]
    while stack:
        n, done = stack.pop()
        if done:
            w[n] = 1 + sum(w[c] for c in kids[n])
        else:
            stack.append((n, True))
            stack.extend((c, False) for c in kids[n])
    # Radio real de cada rama (de abajo arriba): los hijos se reparten en un casquete
    # cuya superficie acomoda la sección de cada subárbol; así las ramas no se solapan.
    LEAF = 1.1
    capf = {}
    shell = {}
    ext = {}
    stack = [(r, False) for r in roots]
    while stack:
        n, done = stack.pop()
        if not done:
            stack.append((n, True))
            stack.extend((c, False) for c in kids[n])
            continue
        ch = kids[n]
        if not ch:
            ext[n] = LEAF
            continue
        k = len(ch)
        root = g.nodes[n]["parent"] is None
        f = 1.0 if root else min(0.85, 0.14 + 0.05 * math.sqrt(k))
        area = sum(ext[c] ** 2 for c in ch)
        R = max(math.sqrt(area / (4 * f)) * 1.35, 3.0)
        capf[n], shell[n] = f, R
        ext[n] = max(LEAF, math.sqrt(area))
    pos = np.zeros((len(ids), 3), np.float32)
    es_ext = shell.get("ES", 50) * 2.2
    origin = {"ES": np.array([0, 0, 0.0]), "UE": np.array([0, es_ext * 1.1 + shell.get("UE", 10), 0.0])}
    queue = []
    for r in roots:
        p = origin.get(r, np.array([es_ext * 1.2, 0, 0.0]))
        pos[idx[r]] = p
        queue.append((r, None))
    while queue:
        n, d = queue.pop()
        ch = sorted(kids[n], key=lambda c: -ext[c])
        if not ch:
            continue
        k = len(ch)
        P = pos[idx[n]].astype(np.float64)
        dirs = fib_cap(k, capf[n])
        if d is not None:
            dirs = rot_to(dirs, d)
        R = shell[n]
        jit = 1 + 0.12 * (RNG.random(k) - 0.5)
        for j, c in enumerate(ch):
            # las hojas quedan algo más cerca, como un halo del organismo
            dist = R * jit[j] if kids[c] else R * (0.55 + 0.4 * RNG.random())
            pos[idx[c]] = P + dirs[j] * dist
            queue.append((c, dirs[j]))
    return pos, idx, kids, w


# ---------------------------------------------------------------- principal
def run():
    dir3 = load(WORK / "dir3_units.json")
    ue = load(SEED / "ue.json")
    prtr = load(SEED / "prtr.json")
    bdns_org = load(WORK / "bdns_organos.json")
    act = load(WORK / "bdns_actividad.json") if (WORK / "bdns_actividad.json").exists() else {"organos": {}}
    mrr = load(WORK / "bdns_mrr.json") if (WORK / "bdns_mrr.json").exists() else []
    codigos = load(RAW / "codice" / "codigos.json")

    g = G()
    build_structure(g, dir3, ue)
    bmap = bdns_index(g, dir3, bdns_org)

    # --- actividad de subvenciones (12 meses)
    sub = defaultdict(lambda: {"n": 0, "mrr": 0, "ultimas": []})
    for k, a in act["organos"].items():
        n1, n2, n3 = k.split("|")
        nid = bmap.get((n1, n2, n3)) or bmap.get((n1, n2, n2))
        if not nid:
            continue
        s = sub[nid]
        s["n"] += a["n"]
        s["mrr"] += a["mrr"]
        s["ultimas"] = sorted(s["ultimas"] + a["ultimas"], key=lambda x: x["fecha"], reverse=True)[:10]
    print(f"  Subvenciones casadas en {len(sub)} nodos")

    # --- licitaciones
    T = load_tenders()
    lic = defaultdict(lambda: {"n": 0, "imp": 0.0, "adj": 0.0, "abiertas": 0, "fondos": Counter(),
                               "cpv": Counter(), "adjud": {}, "recientes": [], "email": None, "tel": None,
                               "web": None, "perfil": None, "dir3_placsp": None})
    tender_rows = None
    if T is not None:
        org_of = placsp_orgs(g, T)
        cols = {c: T.column(c).to_pylist() for c in
                ("id", "url", "titulo", "estado", "tipo", "procedimiento", "importe", "publicado", "plazo",
                 "cpv", "nuts", "fondos", "programas", "adjudicaciones", "org_email", "org_tel", "org_web",
                 "perfil", "org_nombre", "updated", "expediente", "lugar", "inicio", "fin", "duracion")}
        cols["lotes_base"] = T.column("lotes_base").to_pylist() if "lotes_base" in T.column_names else [None] * T.num_rows
        award_rows = []
        tender_rows = []
        for i, nid in enumerate(org_of):
            L = lic[nid]
            imp = cols["importe"][i] or 0.0
            # serie mensual (publicación) para la tendencia
            mes = (cols["publicado"][i] or (cols["updated"][i] or ""))[:7]
            if mes:
                L.setdefault("serie", Counter())[mes] += 1
            # vencimiento estimado: fin declarado, o inicio/adjudicación + duración
            fin = fin_estimado(cols["fin"][i], cols["inicio"][i], cols["duracion"][i], cols["adjudicaciones"][i])
            if fin and HOY <= fin <= HORIZONTE and (cols["adjudicaciones"][i] or []):
                L.setdefault("vencen", []).append({
                    "id": cols["id"][i], "titulo": cols["titulo"][i], "fin": fin, "importe": imp,
                    "adjudicatario": next((a["nombre"] for a in cols["adjudicaciones"][i] if a.get("nombre")), None),
                    "cpv": (cols["cpv"][i] or [])[:2]})
            L["n"] += 1
            L["imp"] += imp
            if cols["estado"][i] == "PUB" and (cols["plazo"][i] or "9999") >= HOY:
                L["abiertas"] += 1
            for f in cols["fondos"][i] or []:
                if f != "NO-EU":
                    L["fondos"][f] += 1
            for c in (cols["cpv"][i] or [])[:3]:
                L["cpv"][c] += 1
            adj_imp, adj_name = 0.0, None
            for a in cols["adjudicaciones"][i] or []:
                if a.get("importe"):
                    adj_imp += a["importe"]
                if a.get("nombre"):
                    adj_name = adj_name or a["nombre"]
                    k = a.get("nif") or a["nombre"]
                    e = L["adjud"].setdefault(k, {"nombre": a["nombre"], "nif": a.get("nif"), "n": 0, "imp": 0.0})
                    e["n"] += 1
                    e["imp"] += a.get("importe") or 0
            L["adj"] += adj_imp
            for fld, src in (("email", "org_email"), ("tel", "org_tel"), ("web", "org_web"), ("perfil", "perfil")):
                if not L[fld] and cols[src][i]:
                    L[fld] = cols[src][i]
            row = {
                "id": cols["id"][i], "url": cols["url"][i], "titulo": cols["titulo"][i], "estado": cols["estado"][i],
                "tipo": cols["tipo"][i], "proc": cols["procedimiento"][i], "importe": imp,
                "publicado": cols["publicado"][i] or (cols["updated"][i] or "")[:10], "plazo": cols["plazo"][i],
                "cpv": cols["cpv"][i] or [], "nuts": cols["nuts"][i], "fondos": [f for f in cols["fondos"][i] or [] if f != "NO-EU"],
                "programas": " | ".join(cols["programas"][i] or [])[:400], "adjudicatario": adj_name,
                "adjudicado": adj_imp or None, "org": nid, "org_nombre": cols["org_nombre"][i],
                "expediente": cols["expediente"][i], "lugar": cols["lugar"][i], "updated": (cols["updated"][i] or "")[:10],
            }
            tender_rows.append(row)
            L["recientes"].append(row)
            award_rows.extend(filas_adjudicacion(row, cols["adjudicaciones"][i], cols["lotes_base"][i], cols["fondos"][i]))
        for L in lic.values():
            L["recientes"] = sorted(L["recientes"], key=lambda r: r["publicado"] or "", reverse=True)[:25]
        print(f"  Vencimientos próximos (18 meses): {sum(len(L.get('vencen', [])) for L in lic.values())} contratos")

    cargos_f = WORK / "boe_cargos.json"
    cargos = cargos_a_nodos(g, load(cargos_f)) if cargos_f.exists() else {}

    # --- enlaces UE -> autoridades españolas por fondo
    pos, idx, kids, w = layout(g)
    ids = g.order
    print(f"  Grafo: {len(ids)} nodos")

    def ancestors(nid):
        out = []
        while nid:
            out.append(nid)
            nid = g.nodes[nid]["parent"]
        return out

    # --- flujos de fondos (PRTR y fondos con marca en PLACSP / BDNS)
    comp_re = re.compile(r"\bC\s?(\d{1,2})[\.\s]*I\s?\d", re.I)
    comp_re2 = re.compile(r"\bC(\d{2})\b")
    flujos = []
    for F in ue["fondos"]:
        edges = defaultdict(lambda: {"imp": 0.0, "n": 0})
        ejec = defaultdict(lambda: {"lic_n": 0, "lic_imp": 0.0, "adj": 0.0, "sub_n": 0, "sub_imp": 0.0, "comp": Counter()})
        chain0 = [F["origen"]] + (F.get("via") or [])
        auth = F.get("autoridad")
        spine = chain0 + ([auth] if auth and auth in g.nodes else [])

        def route(exec_id, imp, ministry=None):
            path = list(spine)
            anc = list(reversed(ancestors(exec_id)))  # ES ... exec
            # punto de entrada: entidad raíz (ministerio / gobierno CCAA / entidad local)
            entry_i = 0
            for j, a in enumerate(anc):
                if g.nodes[a]["tipo"] not in ("GRP", "RAIZ"):
                    entry_i = j
                    break
            entry = anc[entry_i]
            if ministry and ministry in g.nodes and ministry != entry and ministry not in path:
                path.append(ministry)
            path += [a for a in anc[entry_i:] if a not in path]
            for a, b in zip(path, path[1:]):
                e = edges[(a, b)]
                e["imp"] += imp
                e["n"] += 1

        if tender_rows and F.get("codigos_placsp"):
            codes = set(F["codigos_placsp"])
            for r in tender_rows:
                if codes.intersection(r["fondos"]):
                    comp = None
                    m = comp_re.search(r["programas"] or "") or comp_re2.search(r["programas"] or "")
                    if m and F["id"] == "MRR":
                        comp = "C%02d" % int(m.group(1))
                        if comp not in prtr["componentes"]:
                            comp = None
                    mini = prtr["componentes"].get(comp, {}).get("min") if comp else None
                    route(r["org"], r["importe"] or 0, mini)
                    E = ejec[r["org"]]
                    E["lic_n"] += 1
                    E["lic_imp"] += r["importe"] or 0
                    E["adj"] += r["adjudicado"] or 0
                    if comp:
                        E["comp"][comp] += 1
        if F["id"] == "MRR":
            for c in mrr:
                nid = bmap.get((c["n1"], c["n2"], c["n3"])) or bmap.get((c["n1"], c["n2"], c["n2"]))
                if not nid:
                    continue
                imp = c.get("presupuesto") or 0
                route(nid, imp)
                E = ejec[nid]
                E["sub_n"] += 1
                E["sub_imp"] += imp
        if not edges and auth in g.nodes:
            for a, b in zip(spine, spine[1:]):
                edges[(a, b)]["n"] += 0
        flujos.append({
            "id": F["id"], "name": F["name"], "alias": F["alias"], "desc": F["desc"],
            "origen": F["origen"], "autoridad": auth,
            "edges": [[idx[a], idx[b], round(v["imp"]), v["n"]] for (a, b), v in edges.items() if a in idx and b in idx],
            "ejecutores": sorted([[idx[k], v["lic_n"], round(v["lic_imp"]), round(v["adj"]), v["sub_n"], round(v["sub_imp"]),
                                   dict(v["comp"].most_common(3))] for k, v in ejec.items() if k in idx],
                                 key=lambda x: -(x[2] + x[5]))[:4000],
        })
        print(f"  Flujo {F['id']}: {len(flujos[-1]['edges'])} aristas, {len(ejec)} ejecutores")

    # --- agregados por subárbol (importe licitado) para tamaños
    lic_imp = np.zeros(len(ids))
    for nid, L in lic.items():
        if nid in idx:
            lic_imp[idx[nid]] = L["imp"]
    sub_tot = lic_imp.copy()
    par = np.array([idx.get(g.nodes[n]["parent"], -1) if g.nodes[n]["parent"] else -1 for n in ids])
    # acumulación hijos->padres en orden de profundidad descendente
    depth = np.zeros(len(ids), int)
    for i in range(len(ids)):
        d, j = 0, par[i]
        while j >= 0 and d < 40:
            d += 1
            j = par[j]
        depth[i] = d
    for i in np.argsort(-depth):
        if par[i] >= 0:
            sub_tot[par[i]] += sub_tot[i]

    tipos = sorted({g.nodes[n]["tipo"] for n in ids})
    admins = sorted({g.nodes[n]["admin"] for n in ids})
    T_I = {t: i for i, t in enumerate(tipos)}
    A_I = {a: i for i, a in enumerate(admins)}
    flags = []
    for n in ids:
        f = 0
        if lic.get(n, {}).get("n"):
            f |= 1
        if sub.get(n, {}).get("n"):
            f |= 2
        if lic.get(n) and lic[n]["fondos"].get("PRTR"):
            f |= 4
        if lic.get(n, {}).get("abiertas"):
            f |= 8
        flags.append(f)
    extra = []
    for n in ids:
        e = g.nodes[n].get("edp")
        if e and e in idx and e != g.nodes[n]["parent"]:
            extra.append([idx[n], idx[e]])
    # enlaces UE->España (financiación) de la semilla
    ue_links = []
    for F in ue["fondos"]:
        if F.get("autoridad") in idx:
            ue_links.append([idx[F["origen"]], idx[F["autoridad"]], F["id"]])
    graph = {
        "generado": datetime.now().isoformat(timespec="minutes"),
        "ids": ids,
        "names": [g.nodes[n]["name"] for n in ids],
        "parent": par.tolist(),
        "tipo": [T_I[g.nodes[n]["tipo"]] for n in ids],
        "admin": [A_I[g.nodes[n]["admin"]] for n in ids],
        "ca": [g.nodes[n].get("ca") or "" for n in ids],
        "flags": flags,
        "lic_n": [lic[n]["n"] if n in lic else 0 for n in ids],
        "lic_imp": [round(lic[n]["imp"]) if n in lic else 0 for n in ids],
        "sub_n": [sub[n]["n"] if n in sub else 0 for n in ids],
        "tot_imp": [round(x) for x in sub_tot],
        "desc": w and [w[n] - 1 for n in ids],
        "tipos": tipos,
        "tipos_nombre": {**dir3["tipos"], "GRP": "Agrupación", "RAIZ": "Raíz", "UE": "Unión Europea",
                         "PL": "Órgano de contratación (PLACSP)", "BDNS": "Convocante BDNS", "ZZ": "Unidad / órgano"},
        "admins": admins,
        "edp": extra,
        "ue_links": ue_links,
        "acronimos": {**{k: idx[v] for k, v in ue["acronimos"].items() if v in idx}, **siglas_curadas(g, ue, idx)},
        # siglas por nodo (solo entidades con actividad o estructura, para no llenar el índice de ruido)
        "siglas": [siglas(g.nodes[n]["name"]) if (g.nodes[n]["tipo"] not in ("GRP", "RAIZ")
                   and ((lic.get(n) or {}).get("n") or n in sub or (w[n] > 1) or g.nodes[n]["tipo"] in ("EE", "EP", "OA", "AE", "SM", "FN", "FU", "CS", "PL")))
                   else "" for n in ids],
        "nif": [g.nodes[n].get("nif") or "" for n in ids],
        # localización: municipio INE (m) para ayuntamientos y sus unidades, provincia (p) para el resto de EELL
        "geo": [geo_de(g, n) for n in ids],
    }
    dump(graph, OUT / "graph.json")
    pos.astype("<f4").tofile(OUT / "pos.bin")

    # --- fichas por shards
    shards = defaultdict(dict)
    for n in ids:
        node = g.nodes[n]
        d = {}
        for k in ("nif", "contacto", "desc", "nivel", "dir3_placsp"):
            if node.get(k):
                d[k] = node[k]
        if n in dir3["oficinas"]:
            d["oficinas"] = dir3["oficinas"][n][:6]
        if node.get("bdns_ids"):
            d["bdns"] = node["bdns_ids"]
        if n in sub:
            d["sub"] = sub[n]
        if n in cargos:
            d["cargos"] = sorted(cargos[n], key=lambda x: x["fecha"], reverse=True)[:20]
        if n in lic:
            L = lic[n]
            d["lic"] = {
                "n": L["n"], "imp": round(L["imp"]), "adj": round(L["adj"]), "abiertas": L["abiertas"],
                "fondos": dict(L["fondos"]), "cpv": L["cpv"].most_common(12),
                "adjud": sorted(L["adjud"].values(), key=lambda x: -x["imp"])[:12],
                "recientes": [{k: r[k] for k in ("id", "url", "titulo", "estado", "importe", "publicado", "plazo",
                                                 "fondos", "adjudicatario", "adjudicado", "cpv", "programas")}
                              for r in L["recientes"]],
                "email": L["email"], "tel": L["tel"], "web": L["web"], "perfil": L["perfil"],
                "serie": sorted(L.get("serie", {}).items())[-18:],
                "vencen": sorted(L.get("vencen", []), key=lambda x: x["fin"])[:15],
            }
        if d:
            shards[shard_of(n)][n] = d
    (OUT / "org").mkdir(exist_ok=True)
    for s in range(SHARDS):
        dump(shards.get(s, {}), OUT / "org" / f"{s:03d}.json")

    # --- licitaciones para búsqueda (DuckDB-WASM)
    if tender_rows:
        import pyarrow as pa
        import pyarrow.parquet as pq
        tender_rows.sort(key=lambda r: r["publicado"] or "", reverse=True)
        tb = pa.table({
            "id": [r["id"] for r in tender_rows],
            "titulo": [r["titulo"] for r in tender_rows],
            "org": pa.array([idx[r["org"]] for r in tender_rows], pa.int32()),
            "org_nombre": [r["org_nombre"] for r in tender_rows],
            "estado": [r["estado"] for r in tender_rows],
            "tipo": [r["tipo"] for r in tender_rows],
            "proc": [r["proc"] for r in tender_rows],
            "importe": [r["importe"] for r in tender_rows],
            "publicado": [r["publicado"] for r in tender_rows],
            "plazo": [r["plazo"] for r in tender_rows],
            "cpv": [r["cpv"] for r in tender_rows],
            "nuts": [r["nuts"] for r in tender_rows],
            "fondos": [r["fondos"] for r in tender_rows],
            "programas": [r["programas"] for r in tender_rows],
            "adjudicatario": [r["adjudicatario"] for r in tender_rows],
            "adjudicado": [r["adjudicado"] for r in tender_rows],
            "url": [r["url"] for r in tender_rows],
            "ca": [g.nodes[r["org"]].get("ca") or "" for r in tender_rows],
        })
        pq.write_table(tb, OUT / "licitaciones.parquet", compression="zstd", row_group_size=20000)
        print(f"  licitaciones.parquet: {tb.num_rows} filas")
        escribe_adjudicaciones(award_rows, idx, g)
        escribe_vencimientos(lic, idx, g)

    # --- CPV con frecuencia real
    freq = Counter()
    pairs = Counter()
    for r in tender_rows or []:
        cs = sorted(set(r["cpv"]))[:6]
        for c in cs:
            freq[c] += 1
        for a in range(len(cs)):
            for b in range(a + 1, len(cs)):
                pairs[(cs[a], cs[b])] += 1
    co = defaultdict(list)
    for (a, b), n in pairs.most_common(60000):
        if n >= 3:
            co[a].append([b, n])
            co[b].append([a, n])
    dump({"nombres": codigos["cpv"], "freq": dict(freq), "co": {k: v[:15] for k, v in co.items()}}, OUT / "cpv.json")

    # --- capa geográfica: agregados por provincia (INE) a partir del lugar de ejecución (NUTS3)
    ine_by_name = {}
    for code, p in dir3["provincias"].items():
        for part in p["nombre"].split("/"):
            ine_by_name[key(part)] = code
    # NUTS3 que no son provincias (islas) o con otro nombre
    nuts2ine = {"ES212": "20", "ES213": "48", "ES531": "07", "ES532": "07", "ES533": "07",
                "ES703": "38", "ES704": "35", "ES705": "35", "ES706": "38", "ES707": "38", "ES708": "35", "ES709": "38"}
    for code, name in codigos["nuts"].items():
        if code.startswith("ES") and len(code) == 5 and code not in nuts2ine:
            k = key(name)
            hit = ine_by_name.get(k) or next((v for kk, v in ine_by_name.items() if kk and (kk in k or k in kk)), None)
            if hit:
                nuts2ine[code] = hit
    mapa = defaultdict(lambda: {"lic_n": 0, "lic_imp": 0.0, "abiertas": 0, "abiertas_imp": 0.0, "eu_n": 0,
                                "prtr_imp": 0.0, "feder_imp": 0.0, "sub_n": 0, "orgs": set()})
    for r in tender_rows or []:
        ine = nuts2ine.get(r["nuts"] or "")
        if not ine:
            continue
        M = mapa[ine]
        M["lic_n"] += 1
        M["lic_imp"] += r["importe"] or 0
        M["orgs"].add(r["org"])
        if r["estado"] == "PUB" and (r["plazo"] or "9999") >= HOY:
            M["abiertas"] += 1
            M["abiertas_imp"] += r["importe"] or 0
        if r["fondos"]:
            M["eu_n"] += 1
        if "PRTR" in r["fondos"] or "REU" in r["fondos"]:
            M["prtr_imp"] += r["importe"] or 0
        if "FEDER" in r["fondos"]:
            M["feder_imp"] += r["importe"] or 0
    for nid, sv in sub.items():
        pv = g.nodes[nid].get("prov")
        if pv:
            mapa[pv]["sub_n"] += sv["n"]
    dump({"nuts2ine": nuts2ine, "provincias": {k: {**{kk: (round(vv) if isinstance(vv, float) else vv) for kk, vv in v.items() if kk != "orgs"},
                                                   "orgs": len(v["orgs"]), "nombre": dir3["provincias"].get(k, {}).get("nombre")}
                                               for k, v in mapa.items()}}, OUT / "mapa.json")
    print(f"  Mapa: {len(mapa)} provincias, {len(nuts2ine)} NUTS3 casados")

    # radar comercial: últimos cambios de cargo con su nodo
    radar = sorted(({**c, "node": idx[n]} for n, cs in cargos.items() if n in idx for c in cs), key=lambda x: x["fecha"], reverse=True)
    dump(radar[:400], OUT / "cargos.json")
    dump(flujos, OUT / "flujos.json")
    dump({"|".join(k): idx[v] for k, v in bmap.items() if v in idx}, OUT / "bdns_map.json")
    dump({
        "generado": graph["generado"],
        "nodos": len(ids),
        "licitaciones": len(tender_rows or []),
        "fuentes": {
            "DIR3": "administracionelectronica.gob.es — listados de unidades y oficinas",
            "PLACSP": "contrataciondelsectorpublico.gob.es — sindicación 643 (perfiles de contratante)",
            "BDNS": "infosubvenciones.es — API pública (aviso legal: datos dinámicos, sujetos a corrección)",
            "UE": "Semilla curada de instituciones y autoridades de fondos",
        },
        "rango_licitaciones": [sorted(r["updated"] for r in tender_rows if r["updated"])[len(tender_rows) // 50],
                               max((r["updated"] for r in tender_rows if r["updated"]), default=None)] if tender_rows else None,
        "bdns_desde": act.get("desde"),
        "cobertura": {
            "placsp_meses": sorted(p.stem.replace("placsp_", "") for p in (RAW / "placsp").glob("placsp_2*.zip")),
            "agregadas_meses": sorted(p.stem.replace("placsp_agr_", "") for p in (RAW / "placsp").glob("placsp_agr_*.zip")),
            "feed_vivo": (WORK / "placsp_live.parquet").exists(),
            "sincronizado": datetime.now().strftime("%Y-%m-%d %H:%M"),
            "boe_dias": 730,
        },
        "codigos": {k: codigos[k] for k in ("estado", "tipo", "procedimiento", "financiacion", "tipo_poder")},
        "nuts": {k: v for k, v in codigos["nuts"].items() if k.startswith("ES")},
        "ccaa": dir3["ccaa"],
        "componentes": prtr["componentes"],
    }, OUT / "meta.json", compact=False)


if __name__ == "__main__":
    run()
