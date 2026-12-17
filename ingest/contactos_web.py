"""Contactos que las propias administraciones publican en su web oficial (contacto, transparencia, organigrama,
corporación, equipo de gobierno, directorio…), para consulta ciudadana.

Para cada web oficial conocida (Hacienda · BDGEL, Plataforma de Contratación) se visita la portada y hasta 6 páginas
internas de contacto/transparencia/organigrama, respetando robots.txt, 1 petición por segundo y web, y se extrae:
  - correos (mailto y texto, también ofuscados «[at]», «(arroba)»), teléfonos (9 cifras)
  - personas con cargo publicadas en esas páginas: nombre · cargo · área · correo · teléfono
Cada dato conserva la página donde está publicado y la fecha (RGPD art. 14: citar el origen en el primer contacto).

Caché por web en data/work/web/<host>.json (se puede parar y reanudar; se refresca a los 30 días).
Salida: public/data/contactos_web.json  { "<host>": { u, f, e:[…], t:[…], p:[[nombre, cargo, área, correo, tel, url]] } }

Uso:  python -u contactos_web.py [--muestra N] [--hilos 32] [--solo-unir]
"""
import json
import re
import sys
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime
from html import unescape
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import requests

from common import OUT, WORK, UA, dump, load

CACHE = WORK / "web"
CACHE.mkdir(parents=True, exist_ok=True)
MAX_PAG = 6
MAX_BYTES = 3_000_000
PAUSA = 1.0  # segundos entre peticiones a la misma web
REFRESCO = 30  # días

# ---------------------------------------------------------------- qué páginas visitar
CLAVES_ENLACE = [
    (r"contact|contacte|kontaktu|harremana", 5), (r"directori|telefonos|tel[eè]fons|guia", 5),
    (r"organigrama|estructura|organizaci", 5), (r"corporaci|equipo.de.gobierno|equip.de.govern|gobierno.municipal|pleno|ple\b|udalbatza", 6),
    (r"concejal|regidor|zinegotzi|alcald|alcaldia|batzorde", 5), (r"cargos|c[aà]rrecs|altos.cargos|quien.es.quien|qui.es.qui", 6),
    (r"transparen|gardentasun|govern.obert|gobierno.abierto", 3), (r"areas|[aà]rees|departament|servicios.municipales|concejal[ií]as", 3),
    (r"ayuntamiento|ajuntament|concello|udala|instituci", 1),
]
NO_ENLACE = re.compile(r"\.(pdf|jpe?g|png|gif|zip|docx?|xlsx?|odt|mp4|mp3)(\?|$)|/(noticias|news|agenda|eventos|galeria|blog|tag|category)/|javascript:|mailto:|tel:|#", re.I)

# ---------------------------------------------------------------- extracción
R_MAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,10}")
R_OFUS = re.compile(r"\s*(?:\[at\]|\(at\)|\[arroba\]|\(arroba\)|\s@\s)\s*", re.I)
R_TEL = re.compile(r"(?<![\d.])(?:\+?34[\s.\-]?)?([6789]\d{2})[\s.\-]?(\d{2,3})[\s.\-]?(\d{2,3})[\s.\-]?(\d{0,3})(?![\d.])")
MAIL_MALO = re.compile(r"(\.(png|jpe?g|gif|svg|webp|css|js)$)|example\.|sentry|wixpress|no-?reply|noreply|wordpress|@domain|@dominio|@email\.|@correo\.com|u00|%20|micorreo|tucorreo|su-?correo|usuario@|nombre@|xxx|serviciodecorreo|(psoe|ppde|vox|podemos|bildu)[a-z0-9]*@", re.I)
CARGO = re.compile(
    r"\b((?:primer|primera|segund[oa]|tercer|tercera|cuart[oa]|quint[oa])\s+teniente de alcalde|(?:primer|primera|segon|segona|tercer|tercera)\s+tinent(?:a)? d['’]alcalde|"
    r"alcaldes[as]?|alcalde(?:-presidente)?|alcaldessa|teniente de alcalde|tinent(?:a)? d['’]alcalde|"
    r"concejal(?:a)?(?: delegad[oa])?|regidor(?:a)?|zinegotzi|delegad[oa]|diputad[oa](?: delegad[oa])?|presidente?a?|vicepresident[ea]|"
    r"director(?:a)?(?: general| gerente| técnic[oa])?|subdirector(?:a)?|jef[ea] de (?:servicio|secci[oó]n|[aá]rea|negociado|unidad|departamento|gabinete)|"
    r"secretari[oa](?: general| municipal| interventor(?:a)?| t[eé]cnic[oa]| de la corporaci[oó]n)?|interventor(?:a)?|tesorer[oa]|gerente|"
    r"t[eé]cnic[oa] (?:de|del) [a-záéíóúñ]+|responsable (?:de|del) (?:[aá]rea|servicio|departamento|unidad|secci[oó]n)|coordinador(?:a)?|portavoz|consejer[oa]|conseller(?:a)?|viceconsejer[oa]|"
    r"agente de desarrollo local|aedl|arquitect[oa](?: municipal)?|ingenier[oa](?: municipal)?)\b", re.I)
PART = {"de", "del", "la", "las", "los", "y", "i", "e", "da", "das", "do", "dos", "van", "von", "san", "d'"}
NO_NOMBRE = set(("ayuntamiento ajuntament concello udala diputación diputació área àrea area concejalía regidoria servicio servei "
                 "departamento departament calle carrer plaza plaça avenida avinguda teléfono telèfon telefono correo email fax horario "
                 "lunes martes miércoles jueves viernes sábado domingo enero febrero marzo abril mayo junio julio agosto septiembre "
                 "octubre noviembre diciembre hacienda cultura deportes urbanismo educación juventud turismo festejos medio ambiente "
                 "personal seguridad ciudadana servicios sociales igualdad empleo economía obras públicas policía local alcaldía "
                 "presidencia gobierno municipal partido popular socialista obrero español vox podemos sumar izquierda unida grupo "
                 "municipal sede electrónica portal transparencia política privacidad aviso legal cookies mapa web accesibilidad "
                 "inicio contacto contacte noticias agenda").split())
# nombres de pila frecuentes (castellano, catalán, gallego y euskera): un «nombre» debe empezar por uno de ellos
NOMBRES = set("""
adolfo adrian adriana agustin agustina aitor aitziber ainhoa ainara alba albert alberto alejandra alejandro alfonso alfredo alicia
almudena alvaro amaia amalia amparo ana andrea andreu andres angel angela angeles anna anabel antonia antonio antoni araceli arantxa
arantza ariadna arturo asier asuncion aurora azucena barbara beatriz belen benito benjamin bernardo blanca borja bruno carla carlos
carles carme carmen carmelo carolina catalina cayetano cecilia celia cesar clara claudia concepcion consuelo cristian cristina
cristobal dani daniel daniela david diana diego dolores dolors domingo eduardo eduard elena elisa elisabet elvira emilio emilia
encarnacion enrique enric ernesto esperanza esteban estefania ester esther eugenio eulalia eva fatima federico felipe felix fernando
fidel francisco francesc francesca gabriel gemma gerard gerardo german gloria gonzalo gorka gregorio guadalupe guillermo guillem
gustavo hector helena hilario hugo ignacio ignasi igor imanol ines inmaculada irene iratxe isaac isabel isidro ismael itziar ivan
izaskun jacinto jaime jaume javier jesus jesica joan joaquin joaquim jon jordi jorge jose josep josefa josefina juan juana julia
julian julio juli laia laura leire leonor lidia lorena lorenzo lourdes lucia luis lluis luisa macarena magdalena manuel manuela marc
marcos margarita maria mariano marina mario marisa marta martin martina mateo matias maximo mercedes merce miguel miquel milagros
miriam modesto moises monica montserrat montse nacho natalia nerea nicolas nieves noelia nuria octavio olga oriol oscar pablo paloma
pascual patricia pau paula pedro pere pilar purificacion rafael rafaela raquel ramon ramiro raul rebeca remedios ricardo roberto
rocio rodrigo rosa rosario ruben salvador samuel sandra santiago sara sebastian sergio sergi silvia sofia soledad sonia susana teresa
tomas toni ursula valentin vanesa vicente vicent victor victoria virginia xavier xabier xose xoan xurxo yolanda zuriñe begoña iñaki
iñigo koldo mikel unai aritz eneko josu kepa joseba nekane edurne garbiñe maite miren idoia amaya oihane uxue alazne anxo brais iago
uxia antia noa sabela rosalia xiana roser txema chema pepe paco lola charo juanjo juanma mari angustias ascension baldomero basilio
bonifacio casimiro ceferino celestino clemente cosme damian demetrio desiderio dionisio eladio eleuterio eloy eusebio evaristo
faustino feliciano fermin florencio fortunato genaro gervasio gil gines gumersindo herminio higinio honorio inocencio isidoro jacobo
jeronimo justo lazaro leandro leoncio luciano marcelino marcial maximino melchor nemesio norberto olegario patricio pio porfirio
primitivo prudencio quintin rafa regino romualdo rufino saturnino segundo serafin severino silverio simon teodoro timoteo tirso
ulises urbano valeriano venancio vidal wenceslao zacarias adela adelaida agueda amelia anunciacion apolonia aranzazu benita brigida
candelaria casilda celsa clotilde delfina dorotea eloisa engracia enriqueta esmeralda estrella eufemia eugenia felisa filomena flora
francisca gertrudis graciela herminia hortensia irma jacinta joaquina leocadia lucrecia luz marcelina matilde maximina natividad
obdulia otilia petra prudencia regina rufina sagrario salome serafina severina tomasa trinidad valentina vicenta noemi judith mireia
neus aina ainoa gisela arnau biel pol jan nil roc josafat apolinar moises alfons narcis marçal ramona eulalia agusti bartomeu
""".split())
_SIN_TILDE = str.maketrans("áéíóúàèòïüç", "aeiouaeoiuc")


def nombre_valido(s):
    ws = re.sub(r"[^\wáéíóúñüçàèòï' -]", " ", s).lower().split()
    return bool(ws) and ws[0].translate(_SIN_TILDE) in NOMBRES and len(set(ws)) == len(ws)


TRAT = re.compile(r"^(?:d\.ª?|dña\.?|don|doña|sr\.?|sra\.?|en|na|il·lm\.?|ilma?\.?|excm[oa]\.?|sr\.ª)\s+", re.I)
PAL_NOMBRE = r"[A-ZÁÉÍÓÚÑÜÇÀÈÒ][a-záéíóúñüçàèòï'’\-]+|[A-ZÁÉÍÓÚÑÜÇÀÈÒ]{2,}"
R_NOMBRE = re.compile(rf"((?:{PAL_NOMBRE})(?:\s+(?:(?:de|del|la|las|los|y|i|da|do|san|d')\s+)?(?:{PAL_NOMBRE})){{1,4}})")


def nombre_de(txt):
    """Primer nombre propio de persona plausible en un texto (2-5 palabras con mayúscula, sin palabras institucionales)."""
    t = TRAT.sub("", txt.strip())
    for m in R_NOMBRE.finditer(t):
        s = m.group(1).strip(" ,.;:-")
        ws = [w for w in s.split() if w.lower() not in PART]
        if len(ws) < 2 or len(ws) > 5:
            continue
        if any(w.lower().strip("'’") in NO_NOMBRE for w in ws) or CARGO.search(s):
            continue
        if sum(len(w) for w in ws) < 8:
            continue
        # siglas de partido delante del nombre («PSOE Marco Antonio…»)
        ws2 = s.split()
        while ws2 and ws2[0].isupper() and len(ws2[0]) <= 6 and ws2[0].lower().translate(_SIN_TILDE) not in NOMBRES:
            ws2 = ws2[1:]
        s = " ".join(ws2)
        if not nombre_valido(s):
            continue
        return " ".join(w.capitalize() if w.isupper() else w for w in s.split())
    return ""


def telefonos(txt):
    out = []
    for m in R_TEL.finditer(txt):
        n = "".join(m.groups()[:3])
        extra = m.group(4) or ""
        if len(n) + len(extra) == 9:
            n += extra
        if len(n) == 9 and n not in out:
            out.append(n)
    return out


def correos(txt):
    t = R_OFUS.sub("@", txt)
    t = re.sub(r"\s*(?:\[dot\]|\(dot\)|\[punto\]|\(punto\))\s*", ".", t, flags=re.I)
    out = []
    for m in R_MAIL.finditer(t):
        e = m.group(0).strip(".").lower()
        if not MAIL_MALO.search(e) and e not in out:
            out.append(e)
    return out


class Bloques(HTMLParser):
    """Texto de la página en bloques (párrafos, filas, celdas, elementos de lista…) con sus mailto y enlaces."""
    BLOQUE = {"p", "li", "tr", "td", "th", "div", "h1", "h2", "h3", "h4", "h5", "h6", "dt", "dd", "section", "article", "address", "br", "span"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.bloques, self.enlaces = [], []
        self._t, self._m, self._skip = [], [], 0
        self._a = None

    def _corta(self):
        txt = re.sub(r"\s+", " ", " ".join(self._t)).strip()
        if txt or self._m:
            self.bloques.append((txt, self._m))
        self._t, self._m = [], []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript", "svg"):
            self._skip += 1
        a = dict(attrs)
        if tag == "a":
            h = a.get("href") or ""
            if h.lower().startswith("mailto:"):
                self._m.append(unescape(h[7:].split("?")[0]))
            self._a = [h, []]
        if tag in self.BLOQUE and tag not in ("span",):
            self._corta()

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript", "svg") and self._skip:
            self._skip -= 1
        if tag == "a" and self._a:
            self.enlaces.append((self._a[0], " ".join(self._a[1]).strip()))
            self._a = None
        if tag in self.BLOQUE and tag not in ("span", "br"):
            self._corta()

    def handle_data(self, data):
        if self._skip:
            return
        self._t.append(data)
        if self._a is not None:
            self._a[1].append(data.strip())

    def close(self):
        super().close()
        self._corta()


def personas(bloques, url):
    """Personas con cargo: el cargo y el nombre en el mismo bloque o en bloques vecinos; correo/teléfono hasta 2 bloques después."""
    out = []
    n = len(bloques)
    for k, (txt, mails) in enumerate(bloques):
        if not txt or len(txt) > 400:
            continue
        mc = CARGO.search(txt)
        if not mc:
            continue
        nom = nombre_de(txt)
        if not nom and k > 0 and len(bloques[k - 1][0]) < 90 and not CARGO.search(bloques[k - 1][0]):
            nom = nombre_de(bloques[k - 1][0])
        if not nom and k + 1 < n and len(bloques[k + 1][0]) < 90 and not CARGO.search(bloques[k + 1][0]):
            nom = nombre_de(bloques[k + 1][0])
        if not nom:
            continue
        cargo = mc.group(0)
        resto = txt[mc.end():]
        ma = re.match(r"\s*(?:de|del|d['’]|en|of)\s+((?:[^,.;|()\n]{3,70}))", resto, re.I)
        area = ma.group(1).strip() if ma and not nombre_de(ma.group(1)) else ""
        em, tl = [], []
        for j in range(k, min(n, k + 3)):
            if j > k and CARGO.search(bloques[j][0]) and nombre_de(bloques[j][0]):
                break  # empieza otra persona
            em += [e for e in correos(" ".join(bloques[j][1]) + " " + bloques[j][0]) if e not in em]
            tl += [t for t in telefonos(bloques[j][0]) if t not in tl]
        out.append([nom, cargo[0].upper() + cargo[1:], area, em[0] if em else "", tl[0] if tl else "", url])
    # sin duplicados (misma persona y cargo)
    vistos, res = set(), []
    for p in out:
        k = re.sub(r"[^a-z ]", "", p[0].lower().translate(_SIN_TILDE))
        if k not in vistos:
            vistos.add(k)
            res.append(p)
    return res


# ---------------------------------------------------------------- red
S = requests.Session()
S.headers.update({**UA, "Accept": "text/html,application/xhtml+xml", "Accept-Language": "es,ca;q=0.8,gl;q=0.6,eu;q=0.5"})
S.mount("https://", requests.adapters.HTTPAdapter(pool_connections=64, pool_maxsize=64, max_retries=0))
S.mount("http://", requests.adapters.HTTPAdapter(pool_connections=64, pool_maxsize=64, max_retries=0))
AGENTE = UA.get("User-Agent", "atlas-sp/0.1")


def baja(url):
    r = S.get(url, timeout=15, stream=True, allow_redirects=True)
    ct = r.headers.get("content-type", "")
    if r.status_code != 200 or ("html" not in ct and "xml" not in ct and ct):
        r.close()
        return None, r.url
    data = r.raw.read(MAX_BYTES, decode_content=True)
    r.close()
    enc = r.encoding if r.encoding and r.encoding.lower() not in ("iso-8859-1",) else None
    if not enc:
        m = re.search(rb"charset=[\"']?([\w-]+)", data[:3000], re.I)
        enc = m.group(1).decode() if m else "utf-8"
    try:
        return data.decode(enc, errors="replace"), r.url
    except LookupError:
        return data.decode("utf-8", errors="replace"), r.url


def base_host(h):
    h = h.lower().split(":")[0]
    return h[4:] if h.startswith("www.") else h


def permitido(seed, h):
    """Misma web: el mismo host, sus subdominios (sede., transparencia.…) o el dominio padre si la semilla era sede./www."""
    h = base_host(h)
    if h == seed or h.endswith("." + seed):
        return True
    p = seed.split(".", 1)
    return len(p) == 2 and p[0] in ("sede", "transparencia", "portal", "web", "www2", "ajuntament", "concello") and (h == p[1] or h.endswith("." + p[1]))


def rastrea(seed):
    """Visita la web de un organismo. Devuelve el registro de caché."""
    reg = {"h": seed, "f": date.today().isoformat(), "pag": [], "e": [], "t": [], "p": [], "err": ""}
    robots = RobotFileParser()
    try:
        r = S.get(f"https://{seed}/robots.txt", timeout=10)
        robots.parse(r.text.splitlines() if r.status_code == 200 and "html" not in r.headers.get("content-type", "") else [])
    except requests.RequestException:
        robots.parse([])
    puede = lambda u: robots.can_fetch(AGENTE, u)
    cola, vistas = [], set()
    html, final = None, None
    for inicio in (f"https://{seed}/", f"http://{seed}/", f"https://www.{seed}/"):
        if not puede(inicio):
            reg["err"] = "robots.txt"
            return reg
        try:
            html, final = baja(inicio)
            if html:
                break
        except requests.RequestException as e:
            reg["err"] = type(e).__name__
        time.sleep(0.3)
    if not html:
        reg["err"] = reg["err"] or "sin portada"
        return reg
    reg["u"] = final
    pagina = [(final, html)]
    while pagina:
        url, html = pagina.pop()
        vistas.add(url)
        p = Bloques()
        try:
            p.feed(html)
            p.close()
        except Exception:  # HTML roto: se sigue con lo leído
            pass
        texto = " ".join(t for t, _ in p.bloques)
        es = correos(" ".join(m for _, ms in p.bloques for m in ms) + " " + texto)
        if len(es) <= 300:  # listados masivos: no
            for e in es:
                reg["e"].append([e, url])
            for t in telefonos(texto)[:20]:
                reg["t"].append([t, url])
            reg["p"] += personas(p.bloques, url)
        reg["pag"].append(url)
        if len(reg["pag"]) == 1:  # desde la portada se eligen las páginas a visitar
            cand = {}
            for href, txt in p.enlaces:
                if not href or NO_ENLACE.search(href):
                    continue
                u = urljoin(url, href).split("#")[0]
                if not permitido(seed, urlparse(u).netloc) or u in vistas:
                    continue
                s = sum(w for rx, w in CLAVES_ENLACE if re.search(rx, (txt + " " + u).lower()))
                if s >= 3:
                    cand[u] = max(cand.get(u, 0), s)
            cola = [u for u, _ in sorted(cand.items(), key=lambda x: -x[1])][:MAX_PAG]
        while cola and not pagina:
            u = cola.pop(0)
            if u in vistas or not puede(u):
                continue
            time.sleep(PAUSA)
            try:
                h2, f2 = baja(u)
            except requests.RequestException:
                continue
            if h2 and f2 not in vistas and permitido(seed, urlparse(f2).netloc):
                pagina.append((f2, h2))
    return reg


def semillas():
    def host(w):
        w = (w or "").strip()
        if not w or " " in w:
            return ""
        if not w.startswith("http"):
            w = "http://" + w
        return base_host(urlparse(w).netloc)
    hs = Counter()
    for f in ("contactos_eell.json", "contactos_nif.json"):
        p = OUT / f
        if p.exists():
            for v in load(p).values():
                h = host(v.get("w"))
                if h:
                    hs[h] += 2
    t = WORK / "tenders.parquet"
    if t.exists():
        import pyarrow.parquet as pq
        for w in pq.read_table(t, columns=["org_web"]).column("org_web").to_pylist():
            h = host(w)
            if h:
                hs[h] += 1
    return [h for h, _ in hs.most_common() if "." in h and not h.endswith((".gov", ".com.br"))]


def une():
    """Junta la caché en public/data/contactos_web.json. Fuera los correos que aparecen en muchas webs distintas
    (pies de página de la empresa que hace la web, soporte de la plataforma de sede electrónica…)."""
    regs = []
    for f in CACHE.glob("*.json"):
        try:
            regs.append(load(f))
        except Exception:
            continue
    freq = Counter()
    for r in regs:
        for e in {e for e, _ in r.get("e", [])}:
            freq[e] += 1
    comunes = {e for e, n in freq.items() if n >= 6}
    ftel = Counter(t for r in regs for t in {t for t, _ in r.get("t", [])})
    tcomunes = {t for t, n in ftel.items() if n >= 6}  # centralitas de diputación, empresas de la web…
    out = {}
    for r in regs:
        es = [e for e, _ in Counter(e for e, _ in r.get("e", [])).most_common() if e not in comunes][:15]
        ts = [t for t, _ in Counter(t for t, _ in r.get("t", [])).most_common() if t not in tcomunes][:6]
        # la misma persona en varias páginas: una sola ficha, juntando correo, teléfono y área
        pers = {}
        for p in r.get("p", []):
            p = [p[0], p[1][:1].upper() + p[1][1:].lower() if p[1].isupper() else p[1], p[2], "" if p[3] in comunes else p[3], "" if p[4] in tcomunes else p[4], p[5]]
            # el correo solo se atribuye a la persona si es suyo (lleva su nombre o apellido) o de su cargo (alcaldia@,
            # concejal…@); si no, puede ser el de otra persona del mismo bloque: queda como correo general del organismo
            if p[3]:
                loc = re.sub(r"[^a-z]", "", p[3].split("@")[0].lower())
                toks = [w for w in re.sub(r"[^a-z ]", "", p[0].lower().translate(str.maketrans("áéíóúàèòïüçñ", "aeiouaeoiucn"))).split() if len(w) >= 4]
                if not (any(w[:5] in loc for w in toks) or re.search(r"alcald|concej|regid|teniente|tinent|secret|interven|tesor|presiden|gerenc|direcc|director", loc)):
                    p[3] = ""
            if re.search(r"\b(visita|conocer|cuna|naci[oó]|hist[oó]ric)\b", p[2], re.I):
                p[2] = ""  # «área» sacada de una noticia
            ws = [w for w in re.sub(r"[^a-z ]", "", p[0].lower().translate(str.maketrans("áéíóúàèòïüç", "aeiouaeoiuc"))).split() if w not in ("de", "del", "la", "y", "i")]
            k = " ".join(ws[:2])
            q = pers.get(k)
            if not q:
                pers[k] = p
            else:
                for j in (2, 3, 4):
                    q[j] = q[j] or p[j]
                if len(p[0]) > len(q[0]):
                    q[0] = p[0]
        # solo hay un alcalde/sa: si salen varios, se queda el que más veces aparece en sus páginas; los demás,
        # «miembro de la corporación» (el cargo se coló de una frase vecina: «por delegación del Alcalde…»)
        es_alc = lambda c: re.fullmatch(r"alcalde(sa)?(-presidente| presidente)?|alcaldessa", c.strip().lower()) is not None
        alc = [p for p in pers.values() if es_alc(p[1])]
        if len(alc) > 1:
            veces = Counter(re.sub(r"[^a-z]", "", q[0].lower()) for q in r.get("p", []))
            top = max(alc, key=lambda p: veces[re.sub(r"[^a-z]", "", p[0].lower())])
            for p in alc:
                if p is not top:
                    p[1] = "Miembro de la corporación"
        ps = list(pers.values())[:80]
        if es or ts or ps:
            # url de la página de cada correo/teléfono (la primera donde aparece)
            ue = {}
            for e, u in r.get("e", []):
                ue.setdefault(e, u)
            out[r["h"]] = {"u": r.get("u", ""), "f": r["f"], "e": [[e, ue[e]] for e in es], "t": ts, "p": ps}
    dump(out, OUT / "contactos_web.json")
    n = sum(len(v["p"]) for v in out.values())
    print(f"  Webs oficiales: {len(out)} con datos de contacto · {sum(len(v['e']) for v in out.values())} correos · {n} personas con cargo "
          f"(descartados {len(comunes)} correos repetidos en muchas webs)")


def run(muestra=0, hilos=32):
    hs = semillas()
    if muestra:
        hs = hs[:: max(1, len(hs) // muestra)][:muestra]
    hoy = date.today()
    pend = []
    for h in hs:
        f = CACHE / f"{h}.json"
        if f.exists():
            try:
                if (hoy - datetime.fromisoformat(load(f)["f"]).date()).days < REFRESCO:
                    continue
            except Exception:
                pass
        pend.append(h)
    print(f"  {len(hs)} webs oficiales · {len(pend)} por visitar ({hilos} a la vez)")
    t0, hechas, lock = time.time(), 0, threading.Lock()

    def uno(h):
        try:
            reg = rastrea(h)
        except Exception as e:  # una web rara no para el resto
            reg = {"h": h, "f": hoy.isoformat(), "pag": [], "e": [], "t": [], "p": [], "err": type(e).__name__}
        dump(reg, CACHE / f"{h}.json")
        return reg

    with ThreadPoolExecutor(hilos) as ex:
        for fut in as_completed([ex.submit(uno, h) for h in pend]):
            r = fut.result()
            with lock:
                hechas += 1
                if hechas % 100 == 0 or hechas == len(pend):
                    v = hechas / max(1, time.time() - t0)
                    print(f"   {hechas}/{len(pend)} · {v * 60:.0f} webs/min · quedan ~{(len(pend) - hechas) / max(v, 0.01) / 60:.0f} min", flush=True)
    une()


if __name__ == "__main__":
    a = sys.argv[1:]
    if "--solo-unir" in a:
        une()
    else:
        run(int(a[a.index("--muestra") + 1]) if "--muestra" in a else 0, int(a[a.index("--hilos") + 1]) if "--hilos" in a else 32)
