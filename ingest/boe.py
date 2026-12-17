"""BOE — nombramientos y ceses de altos cargos (sección II.A), API de datos abiertos del BOE.

Solo información publicada oficialmente (nombre y cargo de autoridades). Salida:
  data/work/boe_cargos.json  lista de {fecha, tipo, persona, cargo, departamento, titulo, url}
"""
import re
import sys
import time
from datetime import date, timedelta

import requests

from common import RAW, WORK, UA, dump, load

API = "https://www.boe.es/datosabiertos/api/boe/sumario/{}"
CACHE = RAW / "boe"
CACHE.mkdir(parents=True, exist_ok=True)
EXCLUIR_DEP = ("UNIVERSIDADES", "ADMINISTRACIÓN LOCAL", "ADMINISTRACION LOCAL")

R_NOMBRA = re.compile(r"(?:se nombra|nombrando|se designa)\s+(?P<cargo>.+?)\s+a\s+(?P<trat>don|doña|D\.|D\.ª)\s+(?P<persona>[^,.;]+)", re.I)
R_NOMBRA2 = re.compile(r"(?:se nombra|se designa)\s+a\s+(?P<trat>don|doña)\s+(?P<persona>[^,.;]+?)\s+(?:como\s+)?(?P<cargo>(?:Director|Directora|Secretari|Subsecretari|President|Vicepresident|Delegad|Subdirector|Subdirectora|Consejer|Embajador|Vocal|Jefe|Jefa|Interventor|Abogad|Gerente|Comisionad).+?)(?:\.|$)", re.I)
R_CESE = re.compile(r"(?:se dispone el cese|cese)\s+(?:de|como)?\s*(?P<trat>don|doña)\s+(?P<persona>[^,.;]+?)\s+como\s+(?P<cargo>.+?)(?:,|\.|$)", re.I)
R_CESE2 = re.compile(r"cese\s+como\s+(?P<cargo>.+?)\s+de\s+(?P<trat>don|doña)\s+(?P<persona>[^,.;]+)", re.I)


def as_list(x):
    return x if isinstance(x, list) else ([x] if x else [])


def sumario(d):
    ymd = d.strftime("%Y%m%d")
    f = CACHE / f"{ymd}.json"
    if f.exists():
        return load(f)
    r = requests.get(API.format(ymd), headers={**UA, "Accept": "application/json"}, timeout=60)
    time.sleep(0.3)
    if r.status_code == 404:
        dump({}, f)
        return {}
    r.raise_for_status()
    js = r.json()
    if d < date.today():
        dump(js, f)
    return js


def parse(titulo):
    for rx, tipo in ((R_CESE2, "cese"), (R_CESE, "cese"), (R_NOMBRA, "nombramiento"), (R_NOMBRA2, "nombramiento")):
        m = rx.search(titulo)
        if m:
            cargo = re.sub(r"\s+", " ", m.group("cargo")).strip(" ,.")
            persona = re.sub(r"\s+", " ", m.group("persona")).strip(" ,.")
            if re.search(r"funcionari|cuerpo de|escala de|personal laboral", cargo, re.I):
                return None
            if 3 < len(persona) < 70 and len(cargo) < 220:
                return tipo, persona, cargo
    return None


def run(dias=730):
    out = []
    hoy = date.today()
    for k in range(dias):
        d = hoy - timedelta(days=k)
        try:
            js = sumario(d)
        except requests.RequestException as e:
            print("   BOE", d, e)
            continue
        for di in as_list(js.get("data", {}).get("sumario", {}).get("diario")):
            for s in as_list(di.get("seccion")):
                if s.get("codigo") != "2A":
                    continue
                for dep in as_list(s.get("departamento")):
                    dn = dep.get("nombre", "")
                    if dn.upper().startswith(EXCLUIR_DEP):
                        continue
                    for ep in as_list(dep.get("epigrafe")):
                        en = ep.get("nombre", "")
                        if not re.search(r"nombramiento|cese|destino", en, re.I):
                            continue
                        for it in as_list(ep.get("item")):
                            t = it.get("titulo", "")
                            p = parse(t)
                            if not p:
                                continue
                            tipo, persona, cargo = p
                            out.append({"fecha": d.isoformat(), "tipo": tipo, "persona": persona, "cargo": cargo,
                                        "departamento": dn, "titulo": t[:400], "url": it.get("url_html"),
                                        "id": it.get("identificador")})
    print(f"  BOE: {len(out)} nombramientos/ceses de altos cargos en {dias} días")
    dump(out, WORK / "boe_cargos.json")


if __name__ == "__main__":
    run(int(sys.argv[1]) if len(sys.argv) > 1 else 730)
