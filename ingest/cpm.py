"""Antes de la licitación: consultas preliminares de mercado (CPM) de la Plataforma de Contratación.

Sindicación 1403 (ATOM + CODICE, 500 entradas por página con enlace «next»), actualizada a diario.
Las CPM son el aviso más temprano de un contrato: el órgano pide al mercado información para preparar los pliegos.
Se leen las páginas hasta llegar a consultas de hace más de 2 años y se enlaza cada órgano con el grafo por NIF.

Salida: public/data/cpm.parquet con las mismas columnas que las licitaciones (titulo, org, cpv, ca, plazo…) más
contacto (mail, tel) y condiciones de participación (cond), para filtrarlas igual en el explorador.
"""
import json
from datetime import date, timedelta

import pyarrow as pa
import pyarrow.parquet as pq
import requests
from lxml import etree

from common import OUT, UA, norm

FEED = "https://contrataciondelestado.es/sindicacion/sindicacion_1403/CPM_SectorPublico.atom"
ATOM = "{http://www.w3.org/2005/Atom}"


def T(el, path):
    x = el.find(path)
    return x.text.strip() if x is not None and x.text else ""


def parse(e):
    st = e.find("{*}PreliminaryMarketConsultationStatus")
    if st is None:
        return None
    lcp = st.find("{*}LocatedContractingParty")
    party = lcp.find("{*}Party") if lcp is not None else None
    nif = ""
    if party is not None:
        for pid in party.findall("{*}PartyIdentification/{*}ID"):
            if pid.get("schemeName") == "NIF":
                nif = (pid.text or "").strip().upper().replace("-", "")
    pp = st.find("{*}ProcurementProject")
    link = e.find(ATOM + "link")
    return {
        "id": T(e, ATOM + "id").rsplit("/", 1)[-1],
        "t": T(st, "{*}ConsultationName") or T(e, ATOM + "title"),
        "on": T(party, "{*}PartyName/{*}Name") if party is not None else "",
        "nif": nif,
        "est": T(st, "{*}PreliminaryMarketConsultationStatusCode"),
        "tipo": T(pp, "{*}TypeCode") if pp is not None else "",
        "cpv": sorted({c.text.strip() for c in st.iter("{*}ItemClassificationCode") if c.text}),
        "ini": T(st, "{*}PlannedDate"),
        "lim": T(st, "{*}LimitDate"),
        "cond": T(st, "{*}ConditionsText")[:600],
        "mail": T(party, "{*}Contact/{*}ElectronicMail") if party is not None else "",
        "tel": T(party, "{*}Contact/{*}Telephone") if party is not None else "",
        "url": link.get("href") if link is not None else "",
        "act": T(e, ATOM + "updated")[:10],
    }


def run(max_paginas=40, anos=2):
    g = json.loads((OUT / "graph.json").read_text(encoding="utf-8"))
    por_nif, por_nombre = {}, {}
    for i, n in enumerate(g["nif"]):
        if n and (n not in por_nif or g["lic_n"][i] > g["lic_n"][por_nif[n]]):
            por_nif[n] = i
    for i, nm in enumerate(g["names"]):
        por_nombre.setdefault(norm(nm), i)
    corte = (date.today() - timedelta(days=365 * anos)).isoformat()
    out, url, pag = {}, FEED, 0
    ses = requests.Session()
    ses.headers.update(UA)
    while url and pag < max_paginas:
        r = ses.get(url, timeout=120)
        r.raise_for_status()
        root = etree.fromstring(r.content)
        viejas = 0
        for e in root.findall(ATOM + "entry"):
            x = parse(e)
            if not x:
                continue
            if x["act"] < corte:
                viejas += 1
                continue
            prev = out.get(x["id"])
            if prev is None or x["act"] >= prev["act"]:
                out[x["id"]] = x
        nxt = [l.get("href") for l in root.findall(ATOM + "link") if l.get("rel") == "next"]
        url = nxt[0] if nxt else None
        pag += 1
        if viejas > 400:  # el resto de páginas es más antiguo
            break
    enl = 0
    for x in out.values():
        i = por_nif.get(x["nif"])
        if i is None:
            i = por_nombre.get(norm(x["on"]))
        x["org"] = -1 if i is None else i
        enl += i is not None
    lista = sorted(out.values(), key=lambda x: (x["lim"] or x["act"]), reverse=True)
    cols = {
        "id": [x["id"] for x in lista], "titulo": [x["t"] for x in lista], "org": [x["org"] for x in lista],
        "org_nombre": [x["on"] for x in lista], "estado": ["CPM" if x["est"] == "PUB" else "CPM_REA" for x in lista],
        "tipo": [x["tipo"] for x in lista], "importe": [None for x in lista], "publicado": [x["ini"] or x["act"] for x in lista],
        "plazo": [x["lim"] or None for x in lista], "cpv": [x["cpv"] for x in lista],
        "ca": [(g["ca"][x["org"]] or "") if x["org"] >= 0 else "" for x in lista],
        "url": [x["url"] for x in lista], "mail": [x["mail"] for x in lista], "tel": [x["tel"] for x in lista], "cond": [x["cond"] for x in lista],
    }
    schema = pa.schema([("id", pa.string()), ("titulo", pa.string()), ("org", pa.int32()), ("org_nombre", pa.string()), ("estado", pa.string()),
                        ("tipo", pa.string()), ("importe", pa.float64()), ("publicado", pa.string()), ("plazo", pa.string()),
                        ("cpv", pa.list_(pa.string())), ("ca", pa.string()), ("url", pa.string()), ("mail", pa.string()), ("tel", pa.string()), ("cond", pa.string())])
    pq.write_table(pa.table(cols, schema=schema), OUT / "cpm.parquet", compression="zstd")
    print(f"  cpm.parquet: {len(lista)} consultas preliminares ({pag} páginas), {enl} enlazadas con su órgano")


if __name__ == "__main__":
    run()
