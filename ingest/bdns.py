"""BDNS — Base de Datos Nacional de Subvenciones (infosubvenciones.es, API pública sin clave).

Uso respetuoso: pausas entre peticiones y caché en disco (el aviso legal de BDNS permite
restringir accesos abusivos). Salidas:
  data/work/bdns_organos.json     árbol de órganos convocantes (Estado, CCAA, EELL, otros)
  data/work/bdns_mrr.json         convocatorias del Mecanismo de Recuperación (PRTR) con presupuesto
  data/work/bdns_actividad.json   nº de convocatorias por órgano en los últimos 12 meses
"""
import json
import sys
import time
from datetime import date, timedelta

import requests

from common import OUT, RAW, WORK, UA, dump, load

API = "https://www.infosubvenciones.es/bdnstrans/api"
CACHE = RAW / "bdns"
CACHE.mkdir(parents=True, exist_ok=True)
S = requests.Session()
S.headers.update(UA)
PAUSA = 0.35


def get(path, **params):
    params.setdefault("vpd", "GE")
    for intento in range(5):
        try:
            r = S.get(f"{API}/{path}", params=params, timeout=120)
            if r.status_code == 200:
                time.sleep(PAUSA)
                return r.json()
            print("   HTTP", r.status_code, path)
        except (requests.RequestException, json.JSONDecodeError) as e:
            print("   error", e)
        time.sleep(3 * (intento + 1))
    raise RuntimeError(f"BDNS no responde: {path}")


def organos():
    out = []

    def walk(nodes, admin, path):
        for n in nodes:
            p = path + [n["descripcion"]]
            out.append({"id": n["id"], "name": n["descripcion"], "admin": admin, "path": p})
            walk(n.get("children") or [], admin, p)

    for admin in ("C", "A", "L", "O"):
        walk(get("organos", idAdmon=admin), admin, [])
    print(f"  BDNS órganos: {len(out)}")
    dump(out, WORK / "bdns_organos.json")


def busqueda(path, **params):
    """Recorre todas las páginas de una búsqueda."""
    page, res = 0, []
    while True:
        d = get(path, page=page, pageSize=10000, **params)
        res += d.get("content", [])
        if d.get("last", True):
            return res
        page += 1


def titulos(desde="01/01/2022"):
    """Títulos de todas las convocatorias desde una fecha: corpus para el modelo de términos sustituibles
    (los beneficiarios —pymes, autónomos, entidades— se nombran en las subvenciones, no en los contratos)."""
    res = busqueda("convocatorias/busqueda", fechaDesde=desde)
    t = sorted({(x.get("descripcion") or "").strip() for x in res} - {""})
    dump(t, WORK / "bdns_titulos.json")
    print(f"  BDNS: {len(t)} títulos de convocatorias desde {desde}")


def mrr(detalles=True):
    lista = busqueda("convocatorias/busqueda", mrr="true")
    print(f"  BDNS convocatorias MRR: {len(lista)}")
    det_dir = CACHE / "conv"
    det_dir.mkdir(exist_ok=True)
    out = []
    for i, c in enumerate(lista):
        num = c["numeroConvocatoria"]
        f = det_dir / f"{num}.json"
        d = None
        if f.exists():
            d = load(f)
        elif detalles:
            try:
                d = get("convocatorias", numConv=num)
                dump(d, f)
            except RuntimeError:
                d = None
            if i % 200 == 0:
                print(f"   detalle {i}/{len(lista)}")
        row = {
            "num": num, "id": c["id"], "titulo": c["descripcion"], "fecha": c["fechaRecepcion"],
            "n1": c["nivel1"], "n2": c["nivel2"], "n3": c["nivel3"], "invente": c.get("codigoInvente"),
        }
        if d:
            row.update({
                "presupuesto": d.get("presupuestoTotal"),
                "tipo": d.get("tipoConvocatoria"),
                "finalidad": d.get("descripcionFinalidad"),
                "beneficiarios": [b["descripcion"] for b in d.get("tiposBeneficiarios") or []],
                "regiones": [b["descripcion"] for b in d.get("regiones") or []],
                "abierto": d.get("abierto"),
                "fin": d.get("fechaFinSolicitud"),
                "fondos": [b["descripcion"] for b in d.get("fondos") or []],
            })
        out.append(row)
    dump(out, WORK / "bdns_mrr.json")
    # lista ligera para la web: números de convocatoria financiadas con el MRR (ejecución de fondos por organismo)
    (OUT / "mrr_conv.json").write_text(json.dumps(sorted({str(r["num"]) for r in out})), encoding="utf-8")


def actividad(meses=12):
    desde = (date.today() - timedelta(days=30 * meses)).strftime("%d/%m/%Y")
    lista = busqueda("convocatorias/busqueda", fechaDesde=desde)
    agg = {}
    for c in lista:
        k = "|".join([c["nivel1"] or "", c["nivel2"] or "", c["nivel3"] or ""])
        a = agg.setdefault(k, {"n": 0, "mrr": 0, "ultimas": []})
        a["n"] += 1
        a["mrr"] += 1 if c.get("mrr") else 0
        if len(a["ultimas"]) < 8:
            a["ultimas"].append({"num": c["numeroConvocatoria"], "titulo": c["descripcion"][:220],
                                 "fecha": c["fechaRecepcion"], "mrr": c.get("mrr")})
    print(f"  BDNS actividad: {len(lista)} convocatorias desde {desde} en {len(agg)} órganos")
    dump({"desde": desde, "total": len(lista), "organos": agg}, WORK / "bdns_actividad.json")


def run(detalles=True):
    organos()
    actividad()
    mrr(detalles)
    titulos()


if __name__ == "__main__":
    if "--solo-mrr" in sys.argv:
        mrr(True)
    else:
        run("--sin-detalles" not in sys.argv)
