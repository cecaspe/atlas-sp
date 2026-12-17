#!/usr/bin/env bash
# Descarga los históricos mensuales de la Plataforma de Contratación (sindicación 643).
# Uso: bash ingest/descargar_placsp.sh 202601 202602 ...   (reanuda descargas a medias)
# Respeta el cortafuegos de Hacienda: pocas conexiones simultáneas y espera si rechaza.
set -u
DEST="$(dirname "$0")/../data/raw/placsp"
PAR="${PLACSP_PARALELO:-2}"
mkdir -p "$DEST"
# PLACSP_FEED=643 (perfiles de contratante alojados en PLACSP, por defecto)
# PLACSP_FEED=1044 (plataformas autonómicas agregadas: Galicia, Cataluña, Madrid, Andalucía, País Vasco, Navarra…)
FEED="${PLACSP_FEED:-643}"
if [ "$FEED" = "1044" ]; then
  BASE="https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_1044/PlataformasAgregadasSinMenores_"; PRE="placsp_agr_"
else
  BASE="https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3_"; PRE="placsp_"
fi
es_zip() { [ "$(head -c 2 "$1" 2>/dev/null)" = "PK" ]; }
get() {
  m="$1"; f="$DEST/${PRE}$m.zip"
  if [ -f "$f" ] && es_zip "$f" && [ "$(stat -c %s "$f")" -gt 100000 ]; then echo "$m ya está"; return; fi
  rm -f "$f"
  for i in 1 2 3 4 5 6 7 8 9 10; do
    # una respuesta de rechazo (HTML) no es un zip: se descarta y se espera
    if [ -f "$f.part" ] && ! es_zip "$f.part"; then rm -f "$f.part"; fi
    if curl -s -f -C - -A "Mozilla/5.0" -o "$f.part" "${BASE}${m}.zip" && es_zip "$f.part" && [ "$(stat -c %s "$f.part")" -gt 100000 ]; then
      mv "$f.part" "$f"; echo "$m OK $(stat -c %s "$f")"; return
    fi
    [ -f "$f.part" ] && ! es_zip "$f.part" && rm -f "$f.part"
    echo "$m reintento $i"; sleep $((20 * i))
  done
  echo "$m FALLO"
}
export -f get es_zip; export DEST BASE PRE
printf "%s\n" "$@" | xargs -P "$PAR" -I{} bash -c 'get {}'
