#!/usr/bin/env bash
# Descarga paciente de históricos de PLACSP cuando el cortafuegos de Hacienda bloquea temporalmente.
# Comprueba cada 15 min si se levantó el bloqueo y entonces baja un fichero cada vez (1 conexión).
# Uso: bash ingest/descargar_pendientes.sh "643:202604 643:202603 1044:202610 …"
cd "$(dirname "$0")/.."
PRUEBA="https://contrataciondelsectorpublico.gob.es/sindicacion/sindicacion_643/licitacionesPerfilesContratanteCompleto3_202604.zip"
bloqueado() { [ "$(curl -s -m 30 -A 'Mozilla/5.0' -r 0-1 "$PRUEBA" | head -c 2)" != "PK" ]; }
for item in $1; do
  feed="${item%%:*}"; mes="${item##*:}"
  while bloqueado; do echo "$(date +%H:%M) bloqueado; espero 15 min"; sleep 900; done
  echo "$(date +%H:%M) descargando $feed $mes"
  PLACSP_FEED="$feed" PLACSP_PARALELO=1 bash ingest/descargar_placsp.sh "$mes"
  sleep 60
done
echo "Pendientes terminados. Regenera con: cd ingest && python placsp.py && python build_graph.py"
