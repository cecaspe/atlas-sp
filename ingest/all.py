"""Orquesta toda la ingesta y genera public/data.

Uso:
  python all.py                 # todo (DIR3, CODICE, BDNS, BOE, PLACSP ya descargado + feed vivo, grafo)
  python all.py --rapido        # sin detalle de convocatorias MRR (BDNS) ni feed vivo
  python all.py --meses=3       # descarga antes los últimos N meses de PLACSP (643 y plataformas agregadas 1044)
Los zip mensuales de PLACSP se descargan con descargar_placsp.sh (lento: 100-300 MB/mes).
"""
import os
import subprocess
import sys
from datetime import date
from pathlib import Path

import bdns
import boe
import contactos_ccaa
import contactos_web
import build_graph
import codice
import contactos
import cpm
import dir3
import placsp
import semantica
import sustitutos

HERE = Path(__file__).parent


def meses_atras(n):
    d = date.today().replace(day=1)
    out = []
    for _ in range(n):
        m = d.month - 1 or 12
        y = d.year if d.month > 1 else d.year - 1
        d = d.replace(year=y, month=m)
        out.append(f"{d.year}{d.month:02d}")
    return out


def main():
    rapido = "--rapido" in sys.argv
    meses = next((int(a.split("=")[1]) for a in sys.argv if a.startswith("--meses=")), 0)
    print("1/6 DIR3");    dir3.run()
    print("2/6 CODICE");  codice.run()
    print("3/6 BDNS");    bdns.run(detalles=not rapido)
    print("4/6 BOE");     boe.run(730)  # dos años: cargos vigentes (se descuentan los ceses)
    if meses:
        print(f"   descargando {meses} meses de PLACSP…")
        for feed in ("643", "1044"):  # perfiles alojados en PLACSP y plataformas autonómicas agregadas
            subprocess.run(["bash", str(HERE / "descargar_placsp.sh"), *meses_atras(meses)], check=False,
                           env={**os.environ, "PLACSP_FEED": feed})
    print("5/6 PLACSP");  placsp.run(live_pages=0 if rapido else 80)
    print("6/6 Grafo");   build_graph.run()
    print("   Semántica"); semantica.run()
    print("   Términos sustituibles"); sustitutos.run()
    print("   Contactos municipales"); contactos.run()
    print("   Directorios autonómicos (Euskadi, Cataluña)"); contactos_ccaa.run()
    print("   Contactos publicados en las webs oficiales (incremental)"); contactos_web.run()
    print("   Consultas preliminares de mercado"); cpm.run()


if __name__ == "__main__":
    main()
