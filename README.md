# ATLAS SP · Inteligencia del sector público

Universo 3D de la administración pública española conectado a datos abiertos: organismos y su jerarquía (DIR3), licitaciones (Plataforma de Contratación), subvenciones (BDNS), fondos europeos (PRTR, FEDER, FSE+, FEADER, FEMPA), nombramientos (BOE) y las instituciones de la UE que financian a España.

## Arrancar en local

```bash
npm install
npm run dev          # http://localhost:5200
```

Necesita los datos generados en `public/data/` (ver abajo). En desarrollo, Vite hace de proxy hacia las APIs públicas (BDNS, BOE, TED), que no permiten llamadas directas desde el navegador.

## Vistas

- **Mapa institucional**: universo 3D del sector público, columna «En directo» (TED, BDNS, BOE) y, al elegir un organismo, su **mapa de dependencias** con la ficha (Resumen · Licitaciones · Subvenciones · Contacto y cargos).
- **Licitaciones**: explorador de PLACSP (sincronizado) con recomendador de CPV, más TED en directo.
- **Subvenciones**: buscador en directo sobre la API de la BDNS (convocatorias con filtros oficiales y ayudas concedidas por NIF).
- **Fondos europeos**: tres pestañas. **Guía** de todo el dinero público ligado a la UE por tipo de gestión (compartida: FEDER, FSE+, FEADER, FEMPA, FTJ, Interreg, fondos de interior; Plan de Recuperación; gestión directa: Horizonte Europa, LIFE, CEF, Europa Digital, Erasmus+, Europa Creativa, EU4Health, Mercado Único, Fondo de Innovación, CERV, TSI; instrumentos financieros BEI/FEI/InvestEU), con quién lo gestiona en España, quién puede optar y cómo se accede. **Convocatorias UE**: convocatorias abiertas y próximas leídas en directo del Portal de Financiación y Licitaciones de la UE, con filtros y CSV. **Flujos**: animación del recorrido del dinero.
- **Mercado** (barra superior): **Panorama** de entrada con cifras animadas y su evolución, ocho lecturas automáticas del mercado (tendencia, competencia, bajas por sector, pymes, concentración de la demanda, fondos UE, relicitaciones y grandes contratos en plazo), mapa de calor provincial, sectores (treemap), pulso diario, contratos que vencen en 12 meses, España frente a Europa (TED en directo) y convocatorias de la BDNS por mes (en directo); debajo, «Tu mercado» con tus familias de keywords. Además, *Mi cuadro de mando* y *Análisis de mercados*.
- **Competencia** (barra superior): fichas de empresas adjudicatarias (ver más abajo). Se llega también desde el buscador, desde los adjudicatarios de cualquier ficha y desde los rankings.
- **Familias de keywords** (Mi espacio): grupos de palabras clave con mapa semántico, términos aprendidos de licitaciones reales, CPV y **exclusiones**; 13 plantillas (EDIL/PAI/DUSI, Agenda Urbana, PSTD, movilidad, energía, residuos, clima, agua, digital, AT de fondos, igualdad, empleo, patrimonio). Se usan como filtro en Licitaciones, Subvenciones, Mercado (análisis y cuadro de mando, también como dimensión) y se pueden seguir con avisos.
- **CRM ampliado**: alcalde, teléfono y correo de los ayuntamientos de Aragón, Cataluña y Euskadi, y concejales con su área de gobierno en Cataluña (directorios municipales abiertos, `ingest/contactos.py`); botón «Buscar contactos de todos» e importación de contactos propios desde CSV.
- **Más contactos** (nov 2026): alcalde vigente, web, teléfono y correo de **todos los municipios** de España y presidencias autonómicas desde Wikidata (CC0; marcado como fuente comunitaria, solo completa a las oficiales), y correo/teléfono de **todos los órganos de contratación dependientes** de cada entidad (Plataforma de Contratación). Al importar un CSV, los organismos nuevos se completan solos con sus contactos públicos.
- **Contexto y edición en el CRM**: el título indica la administración, la comunidad o provincia y la cadena de dependencia («Junta de Castilla y León › Consejería de…»). Cada contacto se puede **editar** (los públicos editados pasan a propios) o **quitar** (los públicos quedan ocultos y no vuelven al actualizar; «Ocultos» permite restaurarlos), siempre con «Deshacer».
- **Contactos de todas las entidades locales** (Hacienda · Base de Datos General de Entidades Locales): teléfono, correo, web y dirección de los ~8.100 ayuntamientos y de diputaciones, mancomunidades, consorcios, organismos y sociedades locales (enlazados por NIF). Fuentes **no oficiales** opcionales (Wikidata, OpenStreetMap) para rellenar huecos: van marcadas «no oficial», con un aviso de protección de datos, y se pueden excluir con la casilla «Incluir fuentes no oficiales» del CRM.
- **Seguimiento en el CRM**: cada contacto tiene estado (Sin contactar, Contactado, Respondió, Reunión agendada, Reunión realizada, Propuesta enviada, Sin interés, No contactar), fecha del último contacto y próxima acción; el estado del organismo avanza solo y hay una **agenda** de los próximos 7 días. Debajo, la **actividad de la entidad**: etiquetas (licitadora, licitaciones abiertas, gestiona subvenciones, fondos UE, contratos que vencen), sus licitaciones, contratos que vencen, convocatorias y las **empresas con las que más trabaja**, filtrables por un servicio o familia de keywords.
- **Inteligencia** (antes): tres pestañas.
  - **Cuadro de mando** configurable (añadir, editar, reordenar y quitar gráficas; se guarda en el navegador) con filtros generales de periodo, comunidad y servicio. Incluye importe licitado (total, fondos UE, PRTR), licitaciones en plazo, importe adjudicado, baja media, licitadores medios, evolución mensual, reparto por comunidad y por fondo, mis servicios, principales empresas y órganos, y la **ejecución de los fondos de cohesión 2021-2027** (pagado frente a planificado por fondo y programa, en directo desde la plataforma de datos abiertos de la Comisión) y del **Plan de Recuperación**.
  - **Gráfica a medida**: cualquier medida (número, importes, baja, baja de la oferta más baja, licitadores, % de oferta única, % de pymes, empresas) agrupada por mes, comunidad, provincia, tipo, procedimiento, fondo, sector CPV, tipo de administración, órgano, empresa, número de ofertas, tramo de baja o «Mis servicios», con sus propios filtros.
  - **Seguimiento de mercados** (por ejemplo EDIL/DUSI): indicadores de competencia y bajas, distribución de ofertas y bajas, ganadores, compradores, licitaciones en plazo y últimas adjudicaciones; se guarda en Mi espacio con aviso de novedades.
  - **Empresas** por nombre o NIF (también desde el buscador general): lotes ganados, último año, importe, baja media y frente a su sector, competencia en sus lotes, clientes, sectores, provincias, competidores habituales, contratos en TED (en directo) y ayudas de la BDNS (en directo).
- **Territorio**: mapa de España hasta el municipio (más de 8.000), con buscador (comunidad, provincia o municipio, p. ej. «Colmenar de Oreja»). Cada territorio abre una tarjeta con su ayuntamiento y sus entes, y enlaza con la ficha, el mapa de dependencias, el universo 3D, las licitaciones, las ayudas y el CRM. Desde cualquier ficha, «Ver en el mapa» lleva al territorio.
- **Búsqueda por competencias**: escribe una materia («industria», «turismo», «agua»…; admite territorio: «industria Galicia») y elige «Ver los N organismos con competencias…». A la izquierda, la lista con el **contexto** de cada organismo (comunidad, de quién depende), etiquetas de licitaciones, convocatorias y CRM, y **filtros**: administración, comunidad, «licitan», «dan subvenciones», «fuera de mi CRM», texto para afinar y orden. A la derecha, el mapa radial: pulsa un grupo para **entrar** en él (Esc o el centro para volver), pasa el ratón por la lista para localizar el punto, clic para seleccionar y doble clic para la ficha. Selección múltiple al CRM, CSV y universo 3D.
- **Mi espacio** (un único lugar para tu trabajo):
  - **Seguimiento**: búsquedas guardadas (licitaciones o subvenciones con todos sus filtros), servicios y organismos. Todo se puede renombrar y avisa de las novedades desde tu última visita; el contador aparece en la barra superior.
  - **Clientes**: perfil de cada cliente con un cuestionario de las condiciones que limitan a qué ayudas puede optar (tipo de entidad, comunidad y provincia, sector de actividad, tipo de ayuda que acepta, presupuesto mínimo de la convocatoria, margen de minimis, si está al corriente con Hacienda y la Seguridad Social) y sus **intereses**, ampliables con términos relacionados calculados al momento (títulos reales de la BDNS + mapa semántico, sin crear familias de keywords). Al crearlo, lista en directo las convocatorias abiertas o próximas que le aplican, con el motivo de encaje (✓) y los avisos (⚠), y muestra las descartadas con su motivo. Con NIF, las ayudas que ya ha recibido. Debajo, sus **búsquedas en seguimiento**: desde Subvenciones o Licitaciones, «+ A un cliente» (y «☆ Seguir» para ti).
  - **Mis servicios**: catálogo de servicios de la consultora con su **mapa semántico** (tesauro curado + asociaciones aprendidas de 169.000 títulos reales + CPV). Cada servicio se usa como filtro en Licitaciones y Subvenciones («Mi servicio») y se puede seguir en la cartera.
  - **Mi CRM**: organismos objetivo con su estado comercial, notas y **contactos públicos** de sus cargos: directorio oficial de Castilla y León (nombre, cargo, teléfono y correo), cargos de Transparència Catalunya, nombramientos del BOE, contacto del órgano de contratación (PLACSP) y correo institucional (DIR3). Desde la ficha: «Enviar a mi CRM».
- **Buscador multilingüe y con contexto**: equivalencias entre castellano, catalán/valenciano, gallego y euskera (consejería = conselleria = departament; ayuntamiento = concello = ajuntament = udala…) y contexto territorial. «Consejería de industria de Valencia» encuentra la Conselleria de Industria, Turismo, Innovación y Comercio.
- **Estado de las fuentes** (pie de página): comprobación en directo de BDNS, TED, BOE y PLACSP.

Novedades de la última versión: tarjetas de subvención con etiquetas (beneficiarios, territorio, finalidad, fondo, instrumento, procedimiento, de minimis), modo «Abiertas ahora», botón **Ver flujo** (cascada del dinero de cada convocatoria hasta sus beneficiarios, con las concesiones reales de BDNS), bloque «Ayudas que gestiona» en la ficha de cada organismo y exportación a CSV en licitaciones, subvenciones y cartera.

## Moverse por la aplicación

- **Tres formas de ver, siempre juntas**: en Mapa institucional y Territorio, una barra arriba permite ver lo que tengas abierto (un organismo, una búsqueda por competencias, los entes de un territorio o los órganos de una búsqueda de licitaciones) como **esquema de dependencias**, **universo 3D** o **mapa territorial**. Se recuerda la última forma elegida; «←» vuelve atrás y «✕»/Esc a la vista general. Las fichas de organismo y las tarjetas del mapa tienen los mismos tres botones («Ver en»). Al entrar en Mapa institucional o Territorio desde la barra superior se empieza siempre limpio (no queda abierta la búsqueda anterior).

- **Barra superior por grupos**: Explorar (Mapa institucional, Territorio) · Buscar oportunidades (Licitaciones, Subvenciones, Fondos europeos) · Analizar (Mercado, Competencia) · Mi espacio. Botón **?** con la guía rápida (también se abre la primera vez).
- **Antes de licitar** (Licitaciones › «Antes de licitar»): consultas preliminares de mercado de la Plataforma (sindicación 1403, últimos 2 años, con plazo de aportaciones, correo y teléfono del órgano y condiciones de participación) y anuncios previos, con los mismos filtros que las licitaciones.
- **Campos semánticos** (Licitaciones, Subvenciones, Análisis de mercados y Mi mercado en el mapa): cada campo es un servicio, una familia o keywords sueltas cuyos términos son **alternativos** (basta uno); con «+ Añadir campo semántico» se suman tantos como haga falta y el resultado tiene que cumplir **todos** («Y además»). Además, **palabras obligatorias** (todas; con comas, frases exactas) y **excluir palabras**.
- **Los CPV no filtran**: al final de los resultados, «¿No encuentras lo que buscas? Prueba con los CPV» lanza la **búsqueda ampliada**: los CPV de los campos y los elegidos en el recomendador, con todas las keywords como opcionales y ordenadas por coincidencias. «Ver licitaciones de este CPV» (fichas, buscador) usa directamente esa búsqueda.
- **Estados múltiples**: en plazo, anuncio previo, pendiente, adjudicada, resuelta, anulada; se combinan.
- **Indicadores de la búsqueda** (plegables, en € o nº): calculados siempre sobre las **adjudicadas** que cumplen los mismos filtros: adjudicado, baja media (mediana y rango central), ofertas por lote, si gana la más barata y empresas ganadoras; por comunidad autónoma, **empresas que más ganan** (pulsa para filtrar) y **origen del dinero** (fondos europeos frente a Estado, autonómico o local) con **quién paga**: el organismo raíz (ministerio, comunidad, ayuntamiento…), no el órgano que tramita. Cada indicador explica su cálculo en su «?».
- **Creador de campos semánticos** (Mis servicios, Familias de keywords): nombre oficial de cada CPV al pasar el ratón y en la lista para activarlos, y aviso de que los términos deben ser sustituibles.
- **Términos sustituibles sugeridos** (creador de campos): modelo sin IA calculado sobre los títulos reales (`ingest/sustitutos.py` → `sustitutos.json`): expresiones que aparecen en los mismos huecos, con los mismos CPV y casi nunca juntas, más siglas y su desarrollo. Cada sugerencia muestra cuántas licitaciones **nuevas** añadiría al campo y su **encaje** (mismo tipo de contrato y vocabulario que lo que ya encuentra); «Añadir las 5 con más encaje» amplía el campo de una vez.
- **Ficha de oportunidad** (convocatoria en el panel o tarjeta de un cliente): documento de una página con tu marca (Clientes › «Tu marca en las fichas»), datos clave de la BDNS, quién puede pedirla, encaje con el cliente, documentación habitual y notas editables; «Imprimir / Guardar PDF» o «Descargar Word».
- **Otras fuentes para cada cliente**: convocatorias abiertas de la UE que encajan con sus intereses (Portal de Financiación y Licitaciones, traducción de temas al inglés) e instrumentos permanentes según su tipo (ENISA, CDTI PID y LIC, ICO), con enlace a las condiciones vigentes.
- **Mi mercado en el mapa** (Mercado): por provincia, licitado en tu servicio o palabras, adjudicado, lo que ganas tú (NIF o razón social), tu cuota, el principal adjudicatario y los **huecos**.
- **Ejecución de fondos** (Mercado): por provincia, ayudas MRR concedidas desde 2021 a cada ayuntamiento o ente local (BDNS por NIF) frente a sus licitaciones con PRTR; señala las ayudas importantes sin licitaciones asociadas.
- **Lo nuevo desde tu última visita**: al abrir ATLAS (o tras pulsar **↻**, junto a «?», que recarga todo desde cero) se comprueban **en segundo plano** tus búsquedas y organismos seguidos y, por cada cliente, su perfil y sus búsquedas, sin interrumpir. Mientras, el icono ↻ gira; al terminar muestra en rojo el **número de novedades** (y un aviso breve). Pulsándolo se abre la ventana con todo ya cargado; si no hay novedades pendientes, ↻ recarga.
- **Atrás / Adelante del navegador** recorren las pantallas visitadas (secciones, pestañas de Mercado, fichas de empresa, organismos…). Cada pantalla tiene su enlace compartible.
- **Panel lateral con historial**: «← Volver a …» reabre la ficha anterior tal como estaba (incluida su pestaña); también con la tecla ⌫.
- **Esc** cierra solo lo último que se abrió (ventana, panel, mapa temático, árbol), sin perder el resto.
- **Filtros activos** en Licitaciones como etiquetas con ✕ y «Limpiar todo»; abrir Licitaciones desde otra pantalla parte de filtros limpios.
- **Avisos de confirmación** al seguir un organismo, guardar una búsqueda o añadir al CRM, con acceso directo a Mi espacio.

## Qué hace

| Función | Dónde |
|---|---|
| **Universo 3D** de unos 77.000 organismos y unidades: AGE, CCAA, EELL, universidades, órganos constitucionales, empresas, fundaciones y consorcios públicos, órganos de contratación sin DIR3 y la UE | pantalla principal |
| **Buscador único** (tecla `/`): entidades (con siglas: ADIF, SEPE, CDTI…), licitaciones, subvenciones en vivo, fondos y CPV | barra superior |
| **Ficha** del organismo: lectura estratégica automática, identidad (DIR3, NIF, adscripción), licitaciones recientes, fondos UE, qué contrata (CPV), adjudicatarios, subvenciones (BDNS en vivo), estructura dependiente y capa comercial | panel derecho |
| **Flujos de dinero**: busca «PRTR», «FEDER», «FSE», «FEADER»… y verás partículas bajando de la UE a la autoridad nacional, a ministerios, CCAA y EELL, hasta las etiquetas **Licitador** (salida al sector privado). Al pulsar una etiqueta se abren las licitaciones de ese organismo con ese fondo | buscador → Fondos |
| **Explorador de licitaciones** (la Plataforma de Contratación, mejorada): filtros de estado, tipo, procedimiento, fondo UE, CCAA e importe; **recomendador de CPV** por temas de negocio, jerarquía oficial y co-ocurrencia real en licitaciones; «Dibujar en el universo» | botón superior derecho |
| **Mapa de España**: provincias extruidas por importe licitado, en plazo, PRTR, FEDER, convocatorias u órganos; al pulsar una provincia se abren sus licitaciones | conmutador Universo / Mapa |
| **Radar comercial**: últimos nombramientos y ceses de altos cargos del BOE, asignados a su unidad | buscador vacío y ficha |
| **Enlaces compartibles**: `#n=EA0003338` (organismo), `#f=MRR` (flujo), `#q=texto` | URL |

## Datos

```bash
cd ingest
python all.py --rapido              # DIR3, CODICE, BDNS (sin detalle MRR), PLACSP ya descargado, grafo
python all.py --meses=2             # además descarga los 2 últimos meses de PLACSP y el feed vivo
bash descargar_placsp.sh 202601 …   # históricos mensuales (100–250 MB/mes; lento y con cortafuegos)
python boe.py 120                   # nombramientos y ceses de los últimos 120 días
python build_graph.py               # solo regenerar el grafo y los ficheros de la web
python semantica.py                 # mapa semántico (tras build_graph); tesauro en data/seed/servicios.json
```

| Fuente | Acceso | Uso |
|---|---|---|
| DIR3 (administracionelectronica.gob.es) | listados xlsx | árbol completo, NIF, tipo de entidad, adscripciones, oficinas, contactos de EELL |
| Plataforma de Contratación, sindicación 643 | zip mensuales + feed ATOM vivo (CODICE) | licitaciones, adjudicaciones, CPV, NUTS, financiación UE y componente PRTR |
| BDNS / infosubvenciones | API REST sin clave | órganos convocantes, actividad 12 meses, convocatorias MRR con presupuesto; en vivo: búsqueda, convocatorias por órgano, ayudas recibidas por NIF |
| BOE datos abiertos | API REST | nombramientos y ceses (sección II.A) |
| TED API v3 | REST sin clave | preparada en `provider.js` (licitaciones UE) |
| es-atlas (INE) | npm | límites provinciales |
| Semillas curadas | `data/seed/` | instituciones UE, autoridades de cada fondo, siglas, componentes PRTR y su ministerio |

Avisos: los importes de los flujos suman licitaciones y presupuestos de convocatorias marcados con cada fondo; no son transferencias contables. BDNS advierte de que sus datos son dinámicos y pueden corregirse. Los estados de licitación de los históricos envejecen: «en plazo» exige además que la fecha límite no haya vencido. Madrid concentra el importe del mapa porque muchos contratos estatales declaran Madrid como lugar de ejecución.

## Publicar gratis (GitHub Pages + Cloudflare Worker)

1. **Proxy**: `cd worker && npx wrangler login && npx wrangler deploy` (cuenta gratuita de Cloudflare, sin tarjeta). Ajusta `ORIGENES` en `worker/proxy.js` a tu dominio `*.github.io`.
2. **Repositorio** en GitHub. En *Settings → Pages* elige «GitHub Actions». En *Settings → Variables*, crea `ATLAS_API_BASE = https://atlas-sp-proxy.<tu-cuenta>.workers.dev/api`.
3. El flujo `.github/workflows/datos-y-despliegue.yml` regenera los datos cada mañana y publica la web. El mes en curso de PLACSP se acumula a diario desde el feed vivo.

Para pasar a un servidor de pago más adelante, sustituye las funciones de `src/data/provider.js` por llamadas a tu API (FastAPI + PostgreSQL, por ejemplo) sin tocar la interfaz.

## Estructura

```
ingest/        dir3.py · codice.py · placsp.py · bdns.py · boe.py · build_graph.py · all.py · descargar_placsp.sh
data/seed/     ue.json (UE, fondos, siglas) · prtr.json (componentes → ministerio)
public/data/   generado: graph.json, pos.bin, org/*.json, licitaciones.parquet, flujos.json, cpv.json, mapa.json, cargos.json
src/           universe/ (Three.js) · flows/ · search/ · panel/ · tenders/ (explorador) · map/ · data/provider.js
worker/        proxy CORS para Cloudflare Workers
```
