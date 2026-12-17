"""Plataforma de Contratación del Sector Público — sindicación 643 (ATOM + CODICE).

Lee los zip mensuales de data/raw/placsp (descargados con descargar_placsp.sh) y el feed vivo,
y genera data/work/tenders.parquet con una fila por expediente (la versión más reciente).
"""
import io
import sys
import zipfile
from pathlib import Path

import requests
import pyarrow as pa
import pyarrow.parquet as pq
from lxml import etree

from common import RAW, WORK, UA

ATOM = "{http://www.w3.org/2005/Atom}"
LIVE = "https://contrataciondelestado.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3.atom"
LIVE_AGR = "https://contrataciondelestado.es/sindicacion/sindicacion_1044/PlataformasAgregadasSinMenores.atom"


def L(el, path):
    """Primer texto encontrado por ruta con comodín de espacio de nombres."""
    x = el.find(path)
    return x.text.strip() if x is not None and x.text else None


def num(v):
    try:
        return float(v) if v is not None else None
    except ValueError:
        return None


def parse_entry(e):
    cfs = e.find("{*}ContractFolderStatus")
    if cfs is None:
        return None
    eid = L(e, ATOM + "id") or ""
    r = {
        "id": eid.rsplit("/", 1)[-1],
        "url": (e.find(ATOM + "link").get("href") if e.find(ATOM + "link") is not None else None),
        "updated": L(e, ATOM + "updated"),
        "titulo": L(e, ATOM + "title"),
        "expediente": L(cfs, "{*}ContractFolderID"),
        "estado": L(cfs, "{*}ContractFolderStatusCode"),
    }
    # Órgano de contratación
    lcp = cfs.find("{*}LocatedContractingParty")
    if lcp is not None:
        r["tipo_poder"] = L(lcp, "{*}ContractingPartyTypeCode")
        r["actividad"] = [a.text for a in lcp.findall("{*}ActivityCode") if a.text]
        r["perfil"] = L(lcp, "{*}BuyerProfileURIID")
        party = lcp.find("{*}Party")
        if party is not None:
            for pid in party.findall("{*}PartyIdentification/{*}ID"):
                sch = pid.get("schemeName")
                if sch == "DIR3":
                    r["org_dir3"] = (pid.text or "").strip()
                elif sch == "NIF":
                    r["org_nif"] = (pid.text or "").strip().upper()
                elif sch == "ID_PLATAFORMA":
                    r["org_plat"] = (pid.text or "").strip()
            r["org_nombre"] = L(party, "{*}PartyName/{*}Name")
            r["org_web"] = L(party, "{*}WebsiteURI")
            r["org_ciudad"] = L(party, "{*}PostalAddress/{*}CityName")
            r["org_cp"] = L(party, "{*}PostalAddress/{*}PostalZone")
            r["org_email"] = L(party, "{*}Contact/{*}ElectronicMail")
            r["org_tel"] = L(party, "{*}Contact/{*}Telephone")
        chain, p = [], lcp.find("{*}ParentLocatedParty")
        while p is not None:
            n = L(p, "{*}PartyName/{*}Name")
            if n:
                chain.append(n)
            p = p.find("{*}ParentLocatedParty")
        r["org_padres"] = chain  # del más cercano al más general
    # Objeto
    pp = cfs.find("{*}ProcurementProject")
    if pp is not None:
        r["tipo"] = L(pp, "{*}TypeCode")
        r["subtipo"] = L(pp, "{*}SubTypeCode")
        r["importe_estimado"] = num(L(pp, "{*}BudgetAmount/{*}EstimatedOverallContractAmount"))
        r["importe_total"] = num(L(pp, "{*}BudgetAmount/{*}TotalAmount"))
        r["importe"] = num(L(pp, "{*}BudgetAmount/{*}TaxExclusiveAmount"))
        cpvs = [c.text.strip() for c in pp.findall("{*}RequiredCommodityClassification/{*}ItemClassificationCode") if c.text]
        r["cpv"] = list(dict.fromkeys(cpvs))
        r["nuts"] = L(pp, "{*}RealizedLocation/{*}CountrySubentityCode")
        r["lugar"] = L(pp, "{*}RealizedLocation/{*}CountrySubentity")
        dur = pp.find("{*}PlannedPeriod/{*}DurationMeasure")
        if dur is not None and dur.text:
            r["duracion"] = f"{dur.text} {dur.get('unitCode', '')}".strip()
        r["inicio"] = L(pp, "{*}PlannedPeriod/{*}StartDate")
        r["fin"] = L(pp, "{*}PlannedPeriod/{*}EndDate")
    # Lotes: CPV adicionales
    lot_cpvs = [c.text.strip() for c in cfs.findall("{*}ProcurementProjectLot/{*}ProcurementProject/{*}RequiredCommodityClassification/{*}ItemClassificationCode") if c.text]
    if lot_cpvs:
        r["cpv"] = list(dict.fromkeys((r.get("cpv") or []) + lot_cpvs))
    r["lotes"] = len(cfs.findall("{*}ProcurementProjectLot"))
    # presupuesto base (sin IVA) de cada lote: necesario para calcular la baja por lote
    r["lotes_base"] = [{"id": L(lt, "{*}ID"), "importe": num(L(lt, "{*}ProcurementProject/{*}BudgetAmount/{*}TaxExclusiveAmount"))}
                       for lt in cfs.findall("{*}ProcurementProjectLot")]
    # Procedimiento
    tp = cfs.find("{*}TenderingProcess")
    if tp is not None:
        r["procedimiento"] = L(tp, "{*}ProcedureCode")
        r["urgencia"] = L(tp, "{*}UrgencyCode")
        r["plazo"] = L(tp, "{*}TenderSubmissionDeadlinePeriod/{*}EndDate")
        r["sara"] = L(tp, "{*}OverThresholdIndicator")
    tt = cfs.find("{*}TenderingTerms")
    fondos, programas = [], []
    for el in cfs.iter("{*}FundingProgramCode"):
        if el.text and el.text.strip() not in fondos:
            fondos.append(el.text.strip())
    for el in cfs.iter("{*}FundingProgram"):
        if el.text and el.text.strip() not in programas:
            programas.append(el.text.strip()[:300])
    r["fondos"] = fondos
    r["programas"] = programas
    # Resultado / adjudicación
    adj = []
    for tr in cfs.findall("{*}TenderResult"):
        w = tr.find("{*}WinningParty")
        a = {
            "resultado": L(tr, "{*}ResultCode"),
            "fecha": L(tr, "{*}AwardDate"),
            "ofertas": num(L(tr, "{*}ReceivedTenderQuantity")),
            "pyme": L(tr, "{*}SMEAwardedIndicator"),
            "lote": L(tr, "{*}AwardedTenderedProject/{*}ProcurementProjectLotID"),
            "importe": num(L(tr, "{*}AwardedTenderedProject/{*}LegalMonetaryTotal/{*}TaxExclusiveAmount")),
            "oferta_min": num(L(tr, "{*}LowerTenderAmount")),
            "oferta_max": num(L(tr, "{*}HigherTenderAmount")),
            "ofertas_pyme": num(L(tr, "{*}SMEsReceivedTenderQuantity")),
            "nif": None, "nombre": None,
        }
        if w is not None:
            a["nif"] = (L(w, "{*}PartyIdentification/{*}ID") or "").upper() or None
            a["nombre"] = L(w, "{*}PartyName/{*}Name")
        adj.append(a)
    r["adjudicaciones"] = adj
    # Fecha de primera publicación
    fechas = [d.text for d in cfs.findall("{*}ValidNoticeInfo/{*}AdditionalPublicationStatus/{*}AdditionalPublicationDocumentReference/{*}IssueDate") if d.text]
    r["publicado"] = min(fechas) if fechas else None
    return r


def iter_feed(fobj):
    for _, e in etree.iterparse(fobj, events=("end",), tag=ATOM + "entry", huge_tree=True, recover=True):
        try:
            r = parse_entry(e)
            if r:
                yield r
        finally:
            e.clear()
            while e.getprevious() is not None:
                del e.getparent()[0]


def iter_zip(path: Path):
    with zipfile.ZipFile(path) as z:
        for n in sorted(z.namelist()):
            if n.endswith(".atom"):
                with z.open(n) as f:
                    yield from iter_feed(f)


def iter_live(pages=20):
    """Feed vivo: perfiles alojados en PLACSP (643) y plataformas autonómicas agregadas (1044)."""
    for url in (LIVE, LIVE_AGR):
        for _ in range(pages):
            r = requests.get(url, headers=UA, timeout=120)
            r.raise_for_status()
            if not r.content.startswith(b"<?xml"):
                print("   feed rechazado por el servidor:", url[:90])
                break
            yield from iter_feed(io.BytesIO(r.content))
            nxt = etree.fromstring(r.content).find(ATOM + "link[@rel='next']")
            if nxt is None:
                break
            url = nxt.get("href")


def iter_zip_partial(path: Path):
    """Lee un zip incompleto (descarga en curso) recorriendo las cabeceras locales en secuencia."""
    import struct
    import zlib
    with open(path, "rb") as f:
        data = f.read()
    pos, n = 0, 0
    while True:
        i = data.find(b"PK\x03\x04", pos)
        if i < 0 or i + 30 > len(data):
            break
        (_, _, flag, method, _, _, _, csize, _, nlen, xlen) = struct.unpack("<IHHHHHIIIHH", data[i:i + 30])
        name = data[i + 30:i + 30 + nlen].decode("utf-8", "replace")
        start = i + 30 + nlen + xlen
        if method != 8:
            pos = start
            continue
        d = zlib.decompressobj(-15)
        try:
            if csize and not (flag & 8):
                if start + csize > len(data):
                    break
                raw = d.decompress(data[start:start + csize])
                pos = start + csize
            else:
                raw = d.decompress(data[start:])
                if not d.eof:
                    break
                pos = len(data) - len(d.unused_data)
        except zlib.error:
            pos = start
            continue
        if name.endswith(".atom"):
            n += 1
            yield from iter_feed(io.BytesIO(raw))
    print(f"   (parcial {path.name}: {n} ficheros atom completos)")


SCHEMA = pa.schema([
    ("id", pa.string()), ("url", pa.string()), ("updated", pa.string()), ("publicado", pa.string()),
    ("titulo", pa.string()), ("expediente", pa.string()), ("estado", pa.string()),
    ("tipo_poder", pa.string()), ("actividad", pa.list_(pa.string())), ("perfil", pa.string()),
    ("org_dir3", pa.string()), ("org_nif", pa.string()), ("org_plat", pa.string()), ("org_nombre", pa.string()),
    ("org_web", pa.string()), ("org_ciudad", pa.string()), ("org_cp", pa.string()), ("org_email", pa.string()),
    ("org_tel", pa.string()), ("org_padres", pa.list_(pa.string())),
    ("tipo", pa.string()), ("subtipo", pa.string()), ("importe_estimado", pa.float64()),
    ("importe_total", pa.float64()), ("importe", pa.float64()), ("cpv", pa.list_(pa.string())),
    ("nuts", pa.string()), ("lugar", pa.string()), ("duracion", pa.string()), ("inicio", pa.string()),
    ("fin", pa.string()), ("lotes", pa.int32()), ("procedimiento", pa.string()), ("urgencia", pa.string()),
    ("plazo", pa.string()), ("sara", pa.string()), ("fondos", pa.list_(pa.string())),
    ("programas", pa.list_(pa.string())),
    ("adjudicaciones", pa.list_(pa.struct([
        ("resultado", pa.string()), ("fecha", pa.string()), ("ofertas", pa.float64()), ("pyme", pa.string()),
        ("lote", pa.string()), ("importe", pa.float64()), ("nif", pa.string()), ("nombre", pa.string()),
        ("oferta_min", pa.float64()), ("oferta_max", pa.float64()), ("ofertas_pyme", pa.float64())]))),
    ("lotes_base", pa.list_(pa.struct([("id", pa.string()), ("importe", pa.float64())]))),
])


def run(live_pages=0, parciales=False):
    best = {}
    sources = sorted((RAW / "placsp").glob("placsp_*.zip"))
    if parciales:
        sources += sorted((RAW / "placsp").glob("placsp_*.zip.part"))
    for z in sources:
        n0 = len(best)
        try:
            for r in (iter_zip_partial(z) if z.suffix == ".part" else iter_zip(z)):
                old = best.get(r["id"])
                if old is None or (r["updated"] or "") >= (old["updated"] or ""):
                    best[r["id"]] = r
        except zipfile.BadZipFile:
            print("  zip dañado, se omite:", z.name)
            continue
        print(f"  {z.name}: {len(best)} expedientes (+{len(best) - n0})")
    # Feed vivo: el mes en curso no tiene zip hasta que termina. Se acumula día a día en live.parquet.
    live_file = WORK / "placsp_live.parquet"
    live = {}
    if live_file.exists():
        for r in pq.read_table(live_file).to_pylist():
            live[r["id"]] = r
    if live_pages:
        n0 = len(live)
        try:
            for r in iter_live(live_pages):
                old = live.get(r["id"])
                if old is None or (r["updated"] or "") >= (old["updated"] or ""):
                    live[r["id"]] = r
        except requests.RequestException as e:
            print("  feed vivo no disponible:", e)
        print(f"  feed vivo: {len(live)} expedientes acumulados (+{len(live) - n0})")
        if live:
            rows = list(live.values())
            pq.write_table(pa.table({f.name: [r.get(f.name) for r in rows] for f in SCHEMA}, schema=SCHEMA), live_file, compression="zstd")
    for r in live.values():
        old = best.get(r["id"])
        if old is None or (r["updated"] or "") >= (old["updated"] or ""):
            best[r["id"]] = r
    rows = list(best.values())
    cols = {f.name: [r.get(f.name) for r in rows] for f in SCHEMA}
    table = pa.table(cols, schema=SCHEMA)
    pq.write_table(table, WORK / "tenders.parquet", compression="zstd")
    print(f"  PLACSP: {len(rows)} expedientes -> data/work/tenders.parquet")


if __name__ == "__main__":
    pages = 0
    for a in sys.argv[1:]:
        if a.startswith("--live="):
            pages = int(a.split("=")[1])
    run(pages, parciales="--parciales" in sys.argv)
