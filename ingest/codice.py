"""Listas de códigos CODICE (genericode .gc) de la Plataforma de Contratación."""
import re
import html
import requests
from common import RAW, UA, dump, load

LISTS = {
    "estado": "https://contrataciondelestado.es/codice/cl/2.04/SyndicationContractFolderStatusCode-2.04.gc",
    "tipo": "http://contrataciondelestado.es/codice/cl/2.08/ContractCode-2.08.gc",
    "procedimiento": "https://contrataciondelestado.es/codice/cl/2.07/SyndicationTenderingProcessCode-2.07.gc",
    "financiacion": "http://contrataciondelestado.es/codice/cl/2.08/FundingProgramCode-2.08.gc",
    "tipo_poder": "http://contrataciondelestado.es/codice/cl/2.10/ContractingAuthorityCode-2.10.gc",
    "actividad": "http://contrataciondelestado.es/codice/cl/2.10/ContractingAuthorityActivityCode-2.10.gc",
    "nuts": "http://contrataciondelestado.es/codice/cl/2.08/NUTS-2021.gc",
    "cpv": "https://contrataciondelestado.es/codice/cl/2.04/CPV2008-2.04.gc",
}


def parse_gc(text):
    out = {}
    for row in re.findall(r"<Row>(.*?)</Row>", text, re.S):
        vals = {}
        for ref, val in re.findall(r'ColumnRef="([^"]+)"\s*>\s*<SimpleValue>(.*?)</SimpleValue>', row, re.S):
            vals[ref] = html.unescape(val.strip())
        code = vals.get("code")
        if code:
            out[code] = vals.get("nombre") or vals.get("name") or next(iter(vals.values()))
    return out


def run():
    res = {}
    for k, url in LISTS.items():
        cache = RAW / "codice" / f"{k}.gc"
        cache.parent.mkdir(parents=True, exist_ok=True)
        if not cache.exists():
            r = requests.get(url, headers=UA, timeout=120)
            r.raise_for_status()
            cache.write_bytes(r.content)
        raw = cache.read_bytes()
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            text = raw.decode("latin-1")
        res[k] = parse_gc(text)
        print(f"  CODICE {k}: {len(res[k])} códigos")
    dump(res, RAW / "codice" / "codigos.json", compact=False)
    return res


def codes():
    p = RAW / "codice" / "codigos.json"
    return load(p) if p.exists() else run()


if __name__ == "__main__":
    run()
