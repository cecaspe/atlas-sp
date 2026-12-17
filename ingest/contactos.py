"""Directorios municipales en datos abiertos: alcalde, contacto del ayuntamiento y concejales con su área.

Fuentes (todas oficiales, licencia abierta):
  - Aragón Open Data · Información general de los municipios de Aragón (alcalde, teléfono, correo, NIF)
  - Transparència Catalunya · Dades d'ens locals - Ajuntaments (vevv-8fvw) y Composició dels plens (nm3n-3vbj)
  - Open Data Euskadi · Registro de entidades locales (alcalde, dirección, web)
  - Ministerio de Hacienda · Base de Datos General de Entidades Locales (BDGEL): dirección, teléfono, correo y web
    que las propias entidades locales comunican (ayuntamientos, diputaciones, mancomunidades, consorcios, organismos
    y sociedades locales). Oficial; cobertura nacional.
  - Wikidata (CC0) · alcalde vigente, web, teléfono y correo. Fuente comunitaria: solo rellena huecos.
  - OpenStreetMap (ODbL) · teléfono, correo y web de las casas consistoriales. Fuente colaborativa: solo rellena huecos.

En cada municipio, `fs` indica los campos que vienen de una fuente NO oficial ({campo: 'wd' | 'osm'}).

Salidas:
  public/data/contactos_eell.json  { "<INE 5 cifras>": { n, a, ca, t, e, w, nif, f, u, fs, p: [[nombre, cargo, área]] } }
  public/data/contactos_nif.json   { "<NIF>": { n, t, e, w, d, f } }   (resto de entes locales, por NIF)
"""
import json
import sys
import time

import requests

from common import OUT, UA

S = requests.Session()
S.headers.update(UA)


def get(url, **kw):
    for intento in range(3):
        try:
            r = S.get(url, timeout=120, **kw)
            r.raise_for_status()
            return r.json()
        except requests.RequestException as e:
            print("   reintento", url[:80], e)
            time.sleep(3 + intento * 5)
    raise RuntimeError("sin respuesta: " + url)


def tel(v):
    return (v or "").replace("-", " ").strip()


def aragon(out):
    d = get("https://opendata.aragon.es/GA_OD_Core/download?resource_id=11&formato=json&name=municipios")
    for m in d:
        ine = str(m.get("codigo_mun") or "").zfill(5)
        if len(ine) != 5:
            continue
        out[ine] = {"n": f"Ayuntamiento de {m.get('nombre') or ''}".strip(), "a": (m.get("alcalde") or "").title(), "ca": "Alcalde/sa",
                    "t": tel(m.get("telefono")), "e": (m.get("email") or "").strip(), "w": "", "nif": (m.get("nif") or "").replace("-", ""),
                    "f": "Aragón Open Data · municipios", "u": "https://opendata.aragon.es/datos/catalogo/dataset/informacion-general-de-los-municipios-de-aragon", "p": []}
    print(f"   Aragón: {len(d)} municipios")


def cataluna(out):
    base = "https://analisi.transparenciacatalunya.cat/resource/"
    aj = get(base + "vevv-8fvw.json", params={"$limit": 5000})
    for m in aj:
        ine = str(m.get("codi_municipi") or m.get("codi_ens") or "")[:5]
        if len(ine) != 5:
            continue
        out[ine] = {"n": m.get("nom_complert") or "", "a": " ".join(x for x in (m.get("nom"), m.get("cognom1"), m.get("cognom2")) if x) or m.get("president", ""),
                    "ca": m.get("carrec_president") or "Alcalde/essa", "t": tel(m.get("telefon")), "e": (m.get("e_mail") or "").strip(),
                    "w": m.get("web") or "", "nif": m.get("cif") or "", "f": "Transparència Catalunya · ens locals",
                    "u": "https://analisi.transparenciacatalunya.cat/d/vevv-8fvw", "p": []}
    plens = get(base + "nm3n-3vbj.json", params={"$limit": 50000, "codi_tipus_ens": "2"})
    n = 0
    for p in sorted(plens, key=lambda x: int(x.get("ordre") or 99)):
        ine = str(p.get("codi_10") or "")[:5]
        if ine in out and p.get("nom"):
            out[ine]["p"].append([p["nom"].title(), p.get("carrec") or "", p.get("area") or ""])
            n += 1
    print(f"   Cataluña: {len(aj)} ayuntamientos, {n} cargos de pleno")


def euskadi(out):
    d = get("https://opendata.euskadi.eus/contenidos/ds_registros/registro_entidades_locales/opendata/entidades.json")
    k = 0
    for m in d:
        if m.get("entType") != "Municipio":
            continue
        ine = f"{m.get('territorycode', '')}{m.get('municipalitycode', '')}"
        if len(ine) != 5:
            continue
        out[ine] = {"n": f"Ayuntamiento de {m.get('recName') or ''}", "a": m.get("entMajorName") or "", "ca": "Alcalde/sa · " + (m.get("entLegislature") or ""),
                    "t": tel(m.get("phone")), "e": (m.get("email") or "").strip(), "w": m.get("webpage") or "", "nif": m.get("recCif") or "",
                    "f": "Open Data Euskadi · entidades locales", "u": m.get("friendlyUrl") or "https://opendata.euskadi.eus", "p": []}
        k += 1
    print(f"   Euskadi: {k} municipios")


WD = "https://query.wikidata.org/sparql"
Q_MUN = """SELECT ?ine ?mLabel ?alcLabel ?desde ?web ?tel ?mail WHERE {
  ?m wdt:P772 ?ine . FILTER(STRLEN(?ine) = 5 && STRSTARTS(?ine, "%s"))
  OPTIONAL { ?m p:P6 ?st . ?st ps:P6 ?alc . FILTER NOT EXISTS { ?st pq:P582 ?fin } OPTIONAL { ?st pq:P580 ?desde } }
  OPTIONAL { ?m wdt:P856 ?web } OPTIONAL { ?m wdt:P1329 ?tel } OPTIONAL { ?m wdt:P968 ?mail }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es,ca,gl,eu". } }"""
Q_CA = """SELECT ?iso ?mLabel ?alcLabel ?desde ?web ?tel ?mail WHERE {
  ?m wdt:P300 ?iso . FILTER(STRSTARTS(?iso, "ES-")) ?m wdt:P31/wdt:P279* wd:Q10742 .
  OPTIONAL { ?m p:P6 ?st . ?st ps:P6 ?alc . FILTER NOT EXISTS { ?st pq:P582 ?fin } OPTIONAL { ?st pq:P580 ?desde } }
  OPTIONAL { ?m wdt:P856 ?web } OPTIONAL { ?m wdt:P1329 ?tel } OPTIONAL { ?m wdt:P968 ?mail }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "es". } }"""
ISO_CA = {"AN": "01", "AR": "02", "AS": "03", "IB": "04", "CN": "05", "CB": "06", "CL": "07", "CM": "08", "CT": "09", "VC": "10",
          "EX": "11", "GA": "12", "MD": "13", "MC": "14", "NC": "15", "PV": "16", "RI": "17", "CE": "18", "ML": "19"}


def sparql(q):
    r = None
    for intento in range(3):
        try:
            r = S.get(WD, params={"query": q}, headers={"Accept": "application/sparql-results+json"}, timeout=300)
            r.raise_for_status()
            return json.loads(r.text, strict=False)["results"]["bindings"]
        except (requests.RequestException, ValueError) as e:
            print("   reintento Wikidata", e)
            time.sleep(10 + intento * 20)
    raise RuntimeError("Wikidata sin respuesta")


def wikidata(out):
    v = lambda b, k: b.get(k, {}).get("value", "")
    fuente, url = "Wikidata (comunitaria; comprobar vigencia)", "https://www.wikidata.org/"
    # si hay varios alcaldes «vigentes» (sin fecha de fin), el de inicio más reciente
    mejor = {}
    filas = []
    for prov in range(1, 53):  # por provincias: consultas pequeñas que no agotan el tiempo de Wikidata
        try:
            filas += sparql(Q_MUN % f"{prov:02d}")
        except RuntimeError:
            print("   Wikidata: provincia sin respuesta", prov)
        time.sleep(0.5)
    for b in filas:
        ine = v(b, "ine")
        alc = v(b, "alcLabel")
        if alc.startswith("Q") and alc[1:].isdigit():
            alc = ""  # sin etiqueta legible
        prev = mejor.get(ine)
        if prev and (prev["desde"] >= v(b, "desde") if prev["a"] else False):
            for k, kk in (("w", "web"), ("t", "tel"), ("e", "mail")):
                prev[k] = prev[k] or v(b, kk).replace("mailto:", "")
            continue
        mejor[ine] = {"n": v(b, "mLabel"), "a": alc, "desde": v(b, "desde")[:10], "w": v(b, "web") or (prev or {}).get("w", ""),
                      "t": v(b, "tel") or (prev or {}).get("t", ""), "e": v(b, "mail").replace("mailto:", "") or (prev or {}).get("e", "")}
    nuevos = completados = 0
    for ine, m in mejor.items():
        if ine in out:  # fuente oficial primero: Wikidata solo rellena huecos
            o = out[ine]
            for k in ("w", "t", "e"):
                if not o.get(k) and m[k]:
                    o[k] = m[k]
                    o.setdefault("fs", {})[k] = "wd"
                    completados += 1
            if not o.get("a") and m["a"]:
                o["a"] = m["a"]
                o["ca"] = "Alcalde/sa" + (f" (desde {m['desde'][:4]})" if m["desde"] else "")
                o.setdefault("fs", {})["a"] = "wd"
            continue
        if not (m["a"] or m["w"] or m["t"] or m["e"]):
            continue
        out[ine] = {"n": f"Ayuntamiento de {m['n']}", "a": m["a"], "ca": "Alcalde/sa" + (f" (desde {m['desde'][:4]})" if m["desde"] else ""),
                    "t": m["t"], "e": m["e"], "w": m["w"], "nif": "", "f": fuente, "u": url, "p": [], "fs": {"a": "wd", "t": "wd", "e": "wd", "w": "wd"}}
        nuevos += 1
    print(f"   Wikidata: {nuevos} municipios nuevos, {completados} datos completados")
    for b in sparql(Q_CA):
        ca = ISO_CA.get(v(b, "iso")[3:])
        if not ca or not v(b, "alcLabel") or ("ca" + ca) in out:
            continue
        out["ca" + ca] = {"n": v(b, "mLabel"), "a": v(b, "alcLabel"), "ca": "Presidencia" + (f" (desde {v(b, 'desde')[:4]})" if v(b, "desde") else ""),
                          "t": v(b, "tel"), "e": v(b, "mail").replace("mailto:", ""), "w": v(b, "web"), "nif": "", "f": fuente, "u": url, "p": [], "wd": 1}
    print(f"   Wikidata: {sum(k.startswith('ca') for k in out)} presidencias autonómicas")


BDGEL = "https://serviciostelematicosext.hacienda.gob.es/sgcief/InventarioBDGEL"
POR_NIF = {}


def bdgel(out):
    """Direcciones de todas las entidades locales (informe «Direcciones postales» de la BDGEL) + su NIF (inventario)."""
    ses = requests.Session()
    ses.headers.update(UA)
    ses.get(BDGEL + "/Home/AccesoAnonimoBDGEL", timeout=60)  # abre la sesión anónima
    post = lambda ep, extra: json.loads(ses.post(f"{BDGEL}/Reports/{ep}", data={"ProvinciaId": 0, "ComunidadId": 0, "Ambito": 0, **extra},
                                                 headers={"X-Requested-With": "XMLHttpRequest"}, timeout=300).text, strict=False)
    dirs = post("GetDirecciones", {})["informeDirecciones"]
    inv = post("GetInventario", {"Tipo": "V"})["informeInventario"]
    k = lambda r: (r["caCodigo"], r["provinciaCodigo"], r["corporacion"], r["tipoEntePrincipalCodigo"], r["tipoEntePrincipalODependienteCodigo"], r["secuencialOrganismo"])
    cif = {k(r): (r.get("cif") or "").strip().replace("-", "") for r in inv}
    v = lambda r, c: (r.get(c) or "").strip()
    fuente, url = "Hacienda · Base de Datos General de Entidades Locales", BDGEL + "/Home/ConsultaBDGEL"
    n_ay = n_nif = 0
    for r in dirs:
        t, e, w = v(r, "telefono"), v(r, "email").lower(), v(r, "siteWeb")
        if w and not w.startswith("http"):
            w = "https://" + w
        if not (t or e or w):
            continue
        d = " ".join(x for x in (v(r, "abreviatura"), v(r, "nombreVia"), v(r, "numeroVia")) if x)
        d = f"{d}, {v(r, 'codigoPostal')} {v(r, 'localidad')}".strip(" ,")
        nombre = v(r, "nombreCorporacion")
        if r["tipoEntePrincipalCodigo"] == "A" and r["tipoEntePrincipalODependienteCodigo"] == "A":
            ine = r["provinciaCodigo"] + r["corporacion"]
            o = out.get(ine)
            if o is None:
                out[ine] = {"n": f"Ayuntamiento de {nombre}", "a": "", "ca": "Alcalde/sa", "t": tel(t), "e": e, "w": w, "nif": cif.get(k(r), ""), "f": fuente, "u": url, "p": [], "dir": d}
            else:
                for kk, val in (("t", tel(t)), ("e", e), ("w", w)):
                    if not o.get(kk) and val:
                        o[kk] = val
                o.setdefault("dir", d)
            n_ay += 1
        nif = cif.get(k(r))
        if nif and nif not in POR_NIF:
            POR_NIF[nif] = {"n": nombre, "t": tel(t), "e": e, "w": w, "d": d, "f": fuente}
            n_nif += 1
    print(f"   BDGEL: {n_ay} ayuntamientos con contacto, {n_nif} entes por NIF")


OVERPASS = ("https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter")
# Overpass rechaza agentes de navegador o genéricos (406/429) y se satura a menudo (502/504): consultas pequeñas
# (una por provincia), un agente identificable y reintentos con espera creciente.
UA_OSM = {"User-Agent": "atlas-sp/0.1 (herramienta local de datos abiertos)"}


def overpass(q, intentos=6):
    import time
    espera = 5
    for k in range(intentos):
        srv = OVERPASS[k % len(OVERPASS)]
        try:
            r = requests.post(srv, data={"data": q}, headers=UA_OSM, timeout=180)
            if r.status_code == 200:
                return r.json()["elements"]
            print(f"      {srv.split('/')[2]}: {r.status_code}, reintento en {espera} s")
        except (requests.RequestException, ValueError) as e:
            print(f"      {srv.split('/')[2]}: {type(e).__name__}, reintento en {espera} s")
        time.sleep(espera)
        espera = min(60, espera * 2)
    return None


def osm(out):
    """Casas consistoriales de OpenStreetMap con ref:ine: solo rellena teléfono, correo y web que falten."""
    import time
    provincias = sorted({k[:2] for k in out})
    els, fallos = [], []
    for pr in provincias:
        q = f'[out:json][timeout:90];area["ISO3166-1"="ES"][admin_level=2]->.es;nwr["amenity"="townhall"]["ref:ine"~"^{pr}"](area.es);out tags;'
        e = overpass(q)
        if e is None:
            fallos.append(pr)
        else:
            els += e
        time.sleep(1.5)  # uso respetuoso del servidor público
    print(f"   OSM: {len(els)} casas consistoriales en {len(provincias) - len(fallos)} provincias" + (f"; sin respuesta: {', '.join(fallos)}" if fallos else ""))
    if not els:
        raise RuntimeError("Overpass no responde")
    n = 0
    for el in els:
        tg = el.get("tags", {})
        ine = (tg.get("ref:ine") or "")[:5]
        if len(ine) != 5 or ine not in out:
            continue
        o = out[ine]
        for kk, keys in (("t", ("phone", "contact:phone")), ("e", ("email", "contact:email")), ("w", ("website", "contact:website"))):
            val = next((tg[x] for x in keys if tg.get(x)), "")
            if val and not o.get(kk):
                o[kk] = tel(val) if kk == "t" else val.split(";")[0].strip()
                o.setdefault("fs", {})[kk] = "osm"
                n += 1
    print(f"   OpenStreetMap: {n} datos completados")


def solo_osm():
    """Aplica OpenStreetMap sobre el contactos_eell.json ya generado (sin repetir las demás fuentes)."""
    f = OUT / "contactos_eell.json"
    out = json.loads(f.read_text(encoding="utf-8"))
    osm(out)
    f.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def run():
    out = {}
    # orden: oficiales primero; las comunitarias solo rellenan huecos
    for fn in (aragon, cataluna, euskadi, bdgel, wikidata, osm):
        try:
            fn(out)
        except Exception as e:  # una fuente caída no impide las demás
            print("   fuente no disponible:", fn.__name__, e)
    (OUT / "contactos_eell.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  contactos_eell.json: {len(out)} municipios")
    if POR_NIF:
        (OUT / "contactos_nif.json").write_text(json.dumps(POR_NIF, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"  contactos_nif.json: {len(POR_NIF)} entes")


if __name__ == "__main__":
    import sys
    solo_osm() if "--solo-osm" in sys.argv else run()
    sys.exit(0)
