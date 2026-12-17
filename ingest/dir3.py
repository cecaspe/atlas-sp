"""DIR3 — Directorio Común de Unidades Orgánicas y Oficinas.

Fuente: https://administracionelectronica.gob.es/ctt/dir3/descargas (listados xlsx públicos).
Salida: data/work/dir3_units.json  (unidades vigentes con jerarquía, NIF, tipo y contacto)
"""
import sys
import requests
import pandas as pd
from common import RAW, WORK, UA, dump, fix_text

BASE = "https://administracionelectronica.gob.es/ctt/resources/Soluciones/238/Descargas/"
FILES = {
    "AGE": "Listado Unidades AGE",
    "CCAA": "Listado Unidades CCAA",
    "EELL": "Listado Unidades EELL",
    "UNIV": "Listado Unidades Universidades",
    "INST": "Listado Unidades Institucionales",
}
EXTRA = ["Listado Oficinas AGE", "Listado Oficinas EELL", "Catalogo-de-Comunidades-Autonomas",
         "Catalogo de Provincias", "Catalogo de Tipos de Entidad Publica"]
D = RAW / "dir3"


def download(force=False):
    D.mkdir(parents=True, exist_ok=True)
    for name in list(FILES.values()) + EXTRA:
        dest = D / (name.replace(" ", "_") + ".xlsx")
        if dest.exists() and not force:
            continue
        print("  descargando", name)
        r = requests.get(BASE + name.replace(" ", "%20") + ".xlsx", headers=UA, timeout=300)
        r.raise_for_status()
        dest.write_bytes(r.content)


def read(name):
    df = pd.read_excel(D / (name.replace(" ", "_") + ".xlsx"), header=1, dtype=str).iloc[:, 1:]
    return df


def s(v):
    if v is None or (isinstance(v, float) and v != v) or str(v).strip() in ("", "nan"):
        return None
    return fix_text(str(v).strip())


def run(force=False):
    download(force)
    tipos = read("Catalogo de Tipos de Entidad Publica").iloc[1:, :2]
    tipos = {s(a): s(b) for a, b in tipos.values if s(a)}
    provs = read("Catalogo de Provincias").iloc[1:, :3]
    provs = {s(a): {"nombre": s(b), "ca": s(c)} for a, b, c in provs.values if s(a)}
    ccaa = read("Catalogo-de-Comunidades-Autonomas").iloc[1:, :2]
    ccaa = {s(a): s(b) for a, b in ccaa.values if s(a)}

    units = []
    for admin, fname in FILES.items():
        df = read(fname)
        cols = list(df.columns)
        # Las columnas de nombre se repiten (C_DNM_UD_ORGANICA.1 ...); usamos posiciones conocidas
        for row in df.itertuples(index=False):
            r = dict(zip(cols, row))
            if s(r.get("C_ID_ESTADO")) != "V":
                continue
            u = {
                "id": s(r["C_ID_UD_ORGANICA"]),
                "name": s(r["C_DNM_UD_ORGANICA"]),
                "admin": admin,
                "tipo": s(r.get("C_ID_TIPO_ENT_PUBLICA")),
                "nivel": int(float(r["N_NIVEL_JERARQUICO"])) if s(r.get("N_NIVEL_JERARQUICO")) else None,
                "parent": s(r.get("C_ID_DEP_UD_SUPERIOR")),
                "raiz": s(r.get("C_ID_DEP_UD_PRINCIPAL")),
                "edp": s(r.get("C_ID_DEP_EDP_PRINCIPAL")),
                "nif": s(r.get("NIF_CIF")),
                "alta": s(r.get("D_VIG_ALTA_OFICIAL")),
            }
            if admin == "EELL":
                u["prov"] = s(r.get("C_ID_AMB_PROVINCIA"))
                c = s(r.get("CONTACTOS"))
                if c:
                    u["contacto"] = c
            units.append({k: v for k, v in u.items() if v is not None})

    # Oficinas: contacto institucional (registro/información) por unidad responsable
    oficinas = {}
    for f in ("Listado Oficinas AGE", "Listado Oficinas EELL"):
        try:
            df = read(f)
        except FileNotFoundError:
            continue
        for row in df.itertuples(index=False):
            r = dict(zip(df.columns, row))
            if s(r.get("C_ID_ESTADO")) != "V":
                continue
            uid = s(r.get("C_ID_UNIDAD_RESPONSABLE"))
            if uid:
                oficinas.setdefault(uid, []).append({"id": s(r["C_ID_OFICINA"]), "name": s(r["C_DNM_OFICINA"])})

    print(f"  DIR3: {len(units)} unidades vigentes, {len(oficinas)} unidades con oficina")
    dump({"units": units, "tipos": tipos, "provincias": provs, "ccaa": ccaa, "oficinas": oficinas},
         WORK / "dir3_units.json")


if __name__ == "__main__":
    run("--force" in sys.argv)
