"""Directorios autonómicos de cargos en datos abiertos (descarga en la sincronización; el navegador solo lee el JSON).

  - Open Data Euskadi · Catálogo de cargos públicos del sector público de la CAE (actual)
  - Transparència Catalunya · Càrrecs electes dels ens locals (m5nd-xjza)

Salida: public/data/contactos_ccaa.json  { "<ca>": [[unidad, nombre, cargo, área, tel, correo, url, fuente], …] }
"""
import csv
import io

import requests

from common import OUT, UA, dump

EUSKADI = "https://opendata.euskadi.eus/contenidos/ds_rrhh/catalogo_cargos_publicos/opendata/catalogo-cargos-publicos-actual.json"
CAT_ENS = "https://analisi.transparenciacatalunya.cat/api/v3/views/m5nd-xjza/export.csv?accessType=DOWNLOAD"


def nombre(s):
    """«APELLIDO APELLIDO, NOMBRE» → «Nombre Apellido Apellido»."""
    s = (s or "").strip()
    if "," in s:
        ap, no = s.split(",", 1)
        s = f"{no.strip()} {ap.strip()}"
    return " ".join(w.capitalize() if w.isupper() and len(w) > 2 else w.lower() if w.isupper() else w for w in s.split())


def euskadi():
    r = requests.get(EUSKADI, headers=UA, timeout=120)
    r.raise_for_status()
    out = []
    for x in r.json():
        if not x.get("DatosPersonales"):
            continue
        unidad = " · ".join(dict.fromkeys(v for v in (x.get("Departamento_es"), x.get("Organo_es"), x.get("CentroOrg_es")) if v))
        out.append([unidad, nombre(x["DatosPersonales"]), (x.get("TipoCargo_es") or x.get("Posicion_es") or "").strip(), x.get("CentroOrg_es") or "",
                    (x.get("Telefono") or "").strip(), "", x.get("Doc_Nombramiento") or "https://opendata.euskadi.eus", "Open Data Euskadi · cargos públicos"])
    print(f"   Euskadi: {len(out)} cargos públicos")
    return out


def cataluna_ens():
    r = requests.get(CAT_ENS, headers=UA, timeout=120)
    r.raise_for_status()
    out = []
    for x in csv.DictReader(io.StringIO(r.content.decode("utf-8-sig"))):
        if not x.get("NOM_REGIDOR"):
            continue
        cargo = (x.get("CARREC") or "Electe") + (f" ({x['PARTIT']})" if x.get("PARTIT") else "")
        out.append([x.get("NOM_COMPLERT") or "", nombre(x["NOM_REGIDOR"].replace("(Ind.)", "").strip()), cargo, x.get("AREA") or "", "",
                    (x.get("E-MAIL") or "").strip().lower(), "https://analisi.transparenciacatalunya.cat/d/m5nd-xjza", "Transparència Catalunya · càrrecs electes dels ens locals"])
    print(f"   Cataluña (entes locales no municipales): {len(out)} cargos electos")
    return out


def run():
    res = {}
    for ca, fn in (("16", euskadi), ("09", cataluna_ens)):
        try:
            res[ca] = fn()
        except requests.RequestException as e:
            print("   no disponible:", fn.__name__, e)
    dump(res, OUT / "contactos_ccaa.json")


if __name__ == "__main__":
    run()
