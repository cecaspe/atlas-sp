# Decisiones

## Rediseño (24 nov 2026), a petición del usuario
- **Estilo institucional claro**: fondo claro, azul y dorado, títulos con serifa y animaciones sobrias. El universo 3D usa mezcla normal, sin brillos.
- **Veracidad antes que volumen.** Lo que tiene API en directo se consulta en directo: BDNS (convocatorias, detalle, ayudas por NIF, catálogos), TED (anuncios por texto o comprador) y BOE. Cada bloque lleva una etiqueta «En directo» o «Sincronizado el día X». PLACSP no tiene API de consulta: se sincroniza a diario y la ficha enlaza al perfil de contratante para comprobar en directo.
- **Ningún cero engañoso.** Si una fuente no cubre a un organismo (por ejemplo, plataformas autonómicas aún no cargadas), la ficha lo explica. «En plazo» exige que la fecha límite no haya vencido. Una convocatoria solo se marca «Cerrada» si su fecha de fin ha pasado; si el plazo depende de la publicación, se indica «Plazo según bases».
- **El NIF manda sobre el DIR3 genérico.** Los entes instrumentales publican en PLACSP con el DIR3 de su administración y su propio NIF (caso ICECYL); el cruce usa el NIF.
- **Siglas**: las curadas, las que van entre paréntesis en el nombre oficial y las iniciales generadas con y sin conjunciones (ICECYL). Búsqueda por NIF exacto.
- **Mapa de dependencias (D3)** como vista principal al elegir un organismo: cadena jerárquica a la izquierda y dependientes a la derecha, agrupados en entes con personalidad propia, órganos de contratación, unidades internas y adscritas. Las ramas pequeñas se despliegan solas y los grupos secundarios empiezan plegados.
- **Convocatorias antiguas que siguen abiertas.** El buscador ya no filtra por fecha de registro por defecto: una convocatoria de 2023 de concurrencia no competitiva puede seguir abierta (caso ICECYL, BDNS 703907). «Abiertas ahora» revisa en directo el detalle de cada resultado, porque BDNS no filtra por plazo.
- **Estados honestos de una convocatoria**: «Concesión directa» (nominativa, sin plazo) no cuenta como oportunidad. «Abierta según BDNS · revisar» aparece cuando BDNS la marca abierta sin fecha de fin y tiene más de 2 años.
- **Flujo de una convocatoria**: fondo europeo declarado → autoridad nacional del fondo → cadena administrativa → órgano convocante → beneficiarios (concesiones reales de BDNS). Si lo concedido supera el presupuesto registrado, se explica que la convocatoria se amplió.
- **Mapa semántico sin IA de pago.** Tesauro curado de 12 familias de servicios (`data/seed/servicios.json`) más asociaciones aprendidas por coaparición (PMI) en los títulos reales de licitaciones y convocatorias. Los términos aprendidos solo se proponen si los respaldan varios términos del núcleo de forma recíproca, y se descartan fragmentos, topónimos y vocabulario procedimental o institucional. El usuario decide qué se activa.
- **Contactos de cargos: solo directorios oficiales en abierto.** El directorio estatal de organigramas (administracion.gob.es) ya no publica titulares ni correos. Hay conectores para el directorio de la Junta de Castilla y León (Opendatasoft, con teléfono y correo) y para Transparència Catalunya (Socrata, nombre y cargo); `src/crm/conectores.js` permite añadir más comunidades. Nada de rastrear webs ni redes sociales. Aviso de RGPD en el CRM.
- **«Mi espacio»** agrupa seguimiento, servicios y CRM; los servicios son además un filtro de los buscadores, en lugar de una herramienta aparte.
- **BDNS limita las peticiones (HTTP 429)**: cola de 3 peticiones simultáneas con reintentos y detalle cargado solo para las filas visibles.

- **Coste cero ahora, escalable después.** Web estática (GitHub Pages) + proxy gratuito (Cloudflare Worker) + ingesta diaria (GitHub Actions). La capa `src/data/provider.js` aísla las fuentes para migrar a un servidor sin rehacer la interfaz.
- **DIR3 como columna vertebral.** Es el único directorio oficial con jerarquía completa y NIF de todas las administraciones. PLACSP publica el código DIR3 del órgano de contratación, así que licitaciones y árbol casan directamente (≈65 % de expedientes). El resto casa por la cadena de órganos superiores de PLACSP o por NIF; lo que no casa queda en «Órganos de contratación sin DIR3».
- **INVENTE e Inventario de Entes CCAA/EELL** solo ofrecen consulta interactiva, sin descarga masiva. El tipo de ente (sociedad, fundación, consorcio, EPE, OA…) y la adscripción vienen de DIR3. Queda pendiente un rastreo respetuoso de esos inventarios para añadir porcentajes de participación.
- **Entidades locales agrupadas por CCAA y provincia** (nodos sintéticos «Entidades locales · X») para que el universo tenga forma territorial; no es una dependencia jurídica.
- **Disposición 3D precalculada** en Python: cada rama se abre en un cono cuya sección crece con la raíz cuadrada de sus hojas. Es determinista, de modo que la misma URL muestra el mismo universo.
- **Licitaciones consultadas en el navegador con DuckDB-WASM** sobre Parquet, leyendo solo las columnas necesarias por HTTP. No hace falta servidor.
- **Flujos de fondos** construidos con datos reales: marca `FundingProgramCode` de PLACSP (PRTR, FEDER, FSE+, FEADER, FEMP), texto del programa para detectar el componente PRTR (C01–C31) y convocatorias MRR de BDNS con presupuesto. La ruta UE → autoridad → ministerio → entidad es un modelo; los importes no son transferencias contables.
- **Capa comercial dentro del RGPD.** Solo cargos y nombres publicados oficialmente (BOE) y contactos institucionales (DIR3, PLACSP). Nada de datos personales de otras fuentes.
- **Uso respetuoso de las APIs.** BDNS con pausas y caché en disco (su aviso legal permite restringir abusos). PLACSP con 2 conexiones como máximo, porque su cortafuegos rechaza más.

## Competencias, territorio y fondos UE (24 nov 2026)
- **Competencias por denominación.** No existe un registro abierto de competencias por órgano; se usan los nombres oficiales DIR3 (normalizados en las cuatro lenguas). Por eso la búsqueda por competencias encuentra «Consejería de Industria…» pero no un órgano con esa competencia si no la lleva en el nombre.
- **Geolocalización de entes locales** por el código DIR3 (L01 + código INE del municipio) del ayuntamiento del que dependen; diputaciones y otras entidades supramunicipales, por provincia. Los entes autonómicos y estatales se muestran por «competencia territorial» (su comunidad), no por su sede.
- **Convocatorias europeas** leídas en directo de la API pública del Portal de Financiación y Licitaciones (clave pública `SEDIA`, sin registro). El estado que publica la Comisión a veces está desfasado, así que se recalcula con las fechas de apertura y cierre y se descartan las cerradas.
- **Contactos.** No existe una base estatal abierta de cargos con correo y teléfono. Hay conectores para Castilla y León y Cataluña. Madrid y Aragón publican altos cargos en páginas web sin API. Euskadi tiene API de directorio, pero su filtro de búsqueda no funciona todavía. Quedan como siguientes conectores.

## Inteligencia de negocio (24 nov 2026)
- **Un lote adjudicado = una fila** (`adjudicaciones.parquet`). Baja = 1 − importe adjudicado / presupuesto base sin IVA *del lote* (si el expediente no tiene lotes, el del expediente). Se descartan bajas fuera de [−2 %, 90 %] (precios unitarios, acuerdos marco mal informados). La PLACSP no publica todas las ofertas, solo la más baja y la más alta: por eso hay «baja de la oferta más baja» y no «baja media de todas las ofertas».
- **Cálculo en el navegador** con DuckDB-WASM sobre copias en memoria (`bl`, `ba`): sin servidor y con actualización automática al publicarse los datos diarios.
- **Ejecución de fondos de cohesión**: dataset `pbbz-hmfu` de cohesiondata.ec.europa.eu (pagos netos frente a plan vigente, por programa; CORS abierto, actualización diaria).
- **Plan de Recuperación**: el marcador de la Comisión es una aplicación Qlik sin API abierta; se muestra la cifra oficial de desembolsos con fuente y fecha (`MRR_OFICIAL` en `src/bi/inteligencia.js`), junto con lo licitado y adjudicado con marca PRTR (PLACSP) y las convocatorias MRR (BDNS, en directo).
- **Empresas**: TED permite `winner-identifier` (NIF) y `winner-name` desde 2023; la BDNS, concesiones por `nifCif`.
- **Territorio de los contratos** por lugar de ejecución (NUTS), no por la comunidad del órgano: así los contratos de la AGE también se reparten.

## Contactos, familias de keywords y panorama (24 nov 2026)
- **No hay directorio estatal abierto de cargos con correo.** El registro estatal de alcaldes y concejales (concejales.redsara.es) es solo consulta web y estaba en mantenimiento. Se integran los directorios municipales abiertos verificados: Aragón Open Data (731 municipios: alcalde, teléfono, correo, NIF), Transparència Catalunya (947 ayuntamientos con alcalde, teléfono y correo; 9.146 cargos de pleno con su área) y Open Data Euskadi (252 municipios: alcalde, web). Castilla-La Mancha publica un directorio con alcalde, teléfono y correo, pero su portal se ha rediseñado y el fichero no está accesible hoy: queda pendiente.
- El «contacto» de la Plataforma de Contratación es el nombre de la unidad, no de una persona: no aporta nombres.
- **Familias de keywords** reutilizan el motor de «Mis servicios» (misma estructura + `excl`); `servicios.get()` busca en ambos almacenes para que cualquier filtro acepte una u otra.
- **Panorama**: TED se consulta con `limit=1` y `totalNoticeCount` (comparativa por país); BDNS con `pageSize=1` y `totalElements` por mes. Ningún dato estimado: cuando una cifra es oficial pero no tiene API (desembolsos MRR) se indica fuente y fecha.
- **Relicitaciones** (`vencimientos.parquet`): fin declarado del contrato o inicio/adjudicación + duración; solo contratos con adjudicación.
- **Navegación**: «Mercado» y «Competencia» como entradas propias de la barra superior; accesos rápidos en la pantalla inicial; «Analizar este mercado» en Licitaciones; adjudicatarios enlazados a su ficha de empresa.

## Ronda de usabilidad (25 nov 2026)
- **Historial real** (`history.pushState` + `popstate`) en lugar de `replaceState`: el botón Atrás vuelve a la pantalla anterior. Al restaurar no se apilan entradas nuevas.
- **Historial propio del panel**: los métodos `show*` se registran al llamarse; la misma ficha con otra pestaña sustituye a la entrada anterior en vez de duplicarla. Los módulos que pintan en el panel (guía de fondos) se registran con `panel.externo()`.
- **Escape por capas** y cierre de la ficha al cambiar de sección desde la barra; con la ficha abierta, Licitaciones, Subvenciones y Mercado se estrechan para no quedar tapados.
- Abrir Licitaciones con un CPV o un texto desde otra pantalla ya no suma esos filtros a los anteriores.
- Ficha de licitación con acciones (órgano, similares, analizar su mercado) y resultado por lote (adjudicatario, baja, ofertas).

## CRM: más contactos y seguimiento (25 nov 2026)
- **Wikidata como fuente complementaria** de contactos municipales (alcalde vigente sin fecha de fin, web, teléfono, correo) y presidencias autonómicas. Es comunitaria: nunca sustituye a un directorio oficial, solo rellena huecos, y se marca con la etiqueta «Wikidata» y la fecha de inicio del cargo para comprobar la vigencia. Consulta SPARQL por provincias (la consulta única agota el tiempo del servicio). Cobertura: de 1.930 a 8.061 municipios (7.548 con alcalde).
- **Órganos de contratación dependientes**: se recorren los descendientes que licitan (hasta 20, los de más actividad) y se añade el contacto que cada uno publica en la Plataforma.
- Descartados por no tener datos de contacto en abierto: oficinas DIR3 (sin teléfono ni correo), Directorio Oficial de la Xunta (solo estructura), Junta de Andalucía y Generalitat Valenciana (directorios solo en HTML).
- **Seguimiento por contacto** guardado en `seg` del organismo con una clave estable (nombre, cargo, unidad y correo normalizados), para que sobreviva a cada «Actualizar contactos». El estado del organismo solo avanza (nunca retrocede) a partir del de sus contactos.
- **Actividad de la entidad** calculada sobre el organismo y todos sus dependientes (`org IN (…)` en DuckDB). «Empresas con las que más trabaja» ordena por número de lotes adjudicados y admite cualquier servicio o familia de keywords como temática.

## Contexto, edición de contactos y búsqueda por competencias (25 nov 2026)
- `src/contexto.js` centraliza «de quién depende y dónde está» (ascendientes sin agrupadores, provincia y comunidad). Si un organismo autonómico no trae código de comunidad, se toma el de un ascendiente o el que nombra su gobierno («Junta de Extremadura»).
- Contactos: los públicos no se borran (volverían al actualizar), se **ocultan** por clave; al **editar** uno público se crea una copia propia y el original pasa a `sustituidos`, separado de `ocultos` para que la copia no quede oculta si conserva nombre, cargo y correo. El seguimiento se traslada a la copia.
- Búsqueda por competencias: lista a la izquierda (el panel de ficha se abre a la derecha sin taparla), filtros que actualizan lista y mapa a la vez, grupos de 1-2 organismos agrupados en «Otros grupos» y entidades locales por comunidad solo si hay más de 80; etiquetas repartidas con separación angular mínima.

## Visualizaciones unificadas (25 nov 2026)
- Un único estado en `main.js`: **contexto** (organismo o conjunto de organismos) y **forma** (`dep`, `u3d`, `terr`). Toda visualización pasa por `ver(forma, contexto)`, que cierra cualquier otra capa abierta (árbol, búsqueda por competencias, círculos del mapa). Así no queda «enganchada» una búsqueda al cambiar de cosa.
- `src/visor.js`: barra común y botones «Ver en» reutilizados en la ficha y en las tarjetas del territorio. Para un conjunto, «Esquema» es el mapa radial por administración; en el territorio se muestran círculos por comunidad (autonómicos) y por provincia (locales), sin relieve para que se lean.
- Territorio desactivado para organismos estatales sin sede territorial; Dependencias desactivado sin contexto.
- La forma viaja en la URL (`m=u3d|terr`), así Atrás/Adelante y los enlaces conservan cómo se estaba viendo.

## Más contactos: BDGEL y fuentes colaborativas (25 nov 2026)
- **BDGEL (Ministerio de Hacienda)**: la aplicación pública de consulta expone el informe «Direcciones postales de Entidades Locales» (`POST Reports/GetDirecciones`, ámbito nacional) con teléfono, fax, web y correo que comunican las propias entidades, y el inventario (`GetInventario`, tipo V) con su NIF. Se cruzan por código BDGEL; los ayuntamientos se casan por código INE (provincia + corporación) y el resto por NIF con el grafo (≈11.400 entes con contacto). Es oficial.
- **OpenStreetMap** (casas consistoriales con `ref:ine`, vía Overpass) y **Wikidata**: colaborativas. Solo rellenan campos vacíos y quedan registradas en `fs` ({campo: 'wd'|'osm'}) para mostrarlas aparte, marcadas «no oficial» y con aviso RGPD/LOPDGDD. El usuario puede excluirlas (`atlas.crm.nooficiales`). Overpass a veces no responde: la sincronización sigue sin ella.
- Descartados: registro de alcaldes y concejales (en mantenimiento), directorio de Castilla-La Mancha (el fichero redirige al portal), bases comerciales de pago.


## Clientes y novedades desde la última visita (25 nov 2026)

- **Perfil de cliente = condiciones que excluyen + intereses que ordenan.** Las condiciones van a la consulta de la BDNS
  cuando la API lo permite (tipos de beneficiario, regiones —nacional, su NUTS1, su comunidad y sus provincias— e
  instrumentos, todos como listas OR) y el resto se comprueba con el detalle oficial de cada convocatoria: beneficiarios,
  región, instrumento, sector CNAE (división dentro de la sección elegida), presupuesto mínimo, régimen de minimis y plazo.
  «Sin información específica» se admite siempre. Se descartan las concesiones directas a un beneficiario concreto (instrumentales, convenios, «subvención al Ayuntamiento de…»): en una asociación de Galicia eran 121 de 200. Se muestran las descartadas con su motivo para que se pueda auditar.
- **Listado inicial**: las 200 convocatorias más recientes (12 meses) que cumplen los filtros del perfil más todas las de
  cada interés; los intereses suman puntos y van primero. Coste: unas 200-250 consultas de detalle a la BDNS, en la cola
  común (3 simultáneas, reintento ante 429). El resultado se conserva mientras la pestaña está abierta.
- **Intereses «sobre la marcha»**: los términos relacionados se calculan al escribir, con los 200 títulos más recientes de
  la BDNS que contienen el interés (bigramas y palabras contados por **órgano convocante distinto**, para que una serie de
  un mismo órgano no domine, quitando vocabulario administrativo y topónimos) y reforzados si el mapa semántico también los
  asocia. El mapa semántico solo (aprendido sobre todo de licitaciones) daba ruido para subvenciones («digitalización» →
  «archivo», «custodia»). Solo se guardan los términos aceptados, dentro del cliente: no se crean familias.
- **Búsquedas de clientes** se guardan en el mismo almacén del seguimiento con el campo `cliente`: comparten tarjetas,
  recuento de novedades y CSV; Seguimiento muestra solo las tuyas.
- **Última visita por días** (`atlas.visitas`: `ultima`, `anterior`): BDNS y la Plataforma se fechan por día, así que
  «desde tu última visita» es desde el último día distinto de hoy (o los últimos 7 días la primera vez). ↻ guarda una marca
  en `sessionStorage`, limpia el enlace y recarga.
- **Novedades en segundo plano** (cambio posterior): comprobar todo puede tardar más de un minuto (la BDNS limita las
  consultas), así que no se abre ninguna ventana al arrancar. El botón ↻ gira mientras comprueba y luego muestra el número
  de novedades; con aviso pendiente, pulsarlo abre la ventana (ya calculada, sin nuevas consultas); sin aviso, recarga.
  La ventana incluye «Recargar desde cero».

## Antes de licitar, baja, fichas, otras fuentes, mi mercado y ejecución de fondos (25 nov 2026)

- **Consultas preliminares de mercado**: sindicación 1403 de la Plataforma (`CPM_SectorPublico.atom`), leída por
  `ingest/cpm.py` hasta consultas de hace 2 años; órgano enlazado por NIF (o nombre). Se guarda en `cpm.parquet` con las
  mismas columnas que `lic` para reutilizar todos los filtros del explorador; los anuncios previos son `lic.estado = 'PRE'`.
- **Ficha de oportunidad**: HTML imprimible en ventana nueva (PDF con el diálogo de impresión) y Word como HTML con
  espacio de nombres de Office (`.doc`), sin librerías. La documentación es una lista orientativa general (art. 13 LGS,
  certificados AEAT/TGSS, DACI/DNSH si es MRR…), siempre con el aviso de confirmarla en las bases.
- **Otras fuentes**: los boletines autonómicos no se integran aparte porque toda convocatoria pasa por la BDNS (art. 20.8
  LGS). Convocatorias UE: API pública del portal (clave SEDIA); se descartan las de última fecha límite pasada (el portal
  deja algunas como «próximas»). Instrumentos permanentes sin importes: varían y las fuentes no oficiales no coinciden.
- **Ejecución de fondos**: la base de licitaciones solo es completa desde mayo de 2026, así que no se calcula un porcentaje
  ejecutado; se muestran las ayudas MRR recibidas (BDNS por NIF, completas desde 2021, MRR = convocatoria en
  `mrr_conv.json`) y las licitaciones PRTR que constan, y se señalan las ayudas ≥ 100.000 € sin licitaciones. Por defecto
  se analizan las 60 entidades con más actividad de la provincia; caché de 7 días en el navegador.

## Buscador por grupos y baja de la búsqueda (25 nov 2026)

- La calculadora de baja por licitación se retira: comparar una licitación con «parecidas» es poco fiable. La baja se da
  ahora para la **búsqueda**: las adjudicaciones (`adj`) que cumplen los mismos filtros (`#where(..., { adj: true })`:
  sin estado ni plazo, importe → presupuesto base, fecha → fecha de adjudicación, adjudicatario → empresa o NIF).
- Grupos: cada grupo es un OR (términos y CPV del servicio o familia + keywords escritas); los grupos se combinan con AND,
  así cada resultado tiene al menos un término de cada grupo. Obligatorias: AND de palabras (o de frases si hay comas).
- Tipo de administración: tabla `orgadm` (órgano → AGE/CCAA/EELL/UNIV…) creada en DuckDB a partir del grafo la primera vez
  que se usa el filtro. Provincia: códigos NUTS3 de `mapa.json` (`nuts2ine`).

## Campos semánticos, búsqueda ampliada por CPV e indicadores de las adjudicadas (26 nov 2026)

- **Un solo sistema** (`src/servicios/campos.js`) en Licitaciones, Subvenciones, Análisis de mercados y Mi mercado:
  `campos = [{ sv, kw }]`. Dentro de un campo, O (términos sustituibles); entre campos, Y. Las búsquedas guardadas
  antiguas (`servicio`, `kw1`, `servicio2`, `kw2`, `terminos`) se convierten al abrirlas (`normalizaCampos`).
- **CPV fuera del filtro**: `sqlServicio().cond` ya no incluye los CPV (queda `condConCpv`). La búsqueda ampliada filtra
  por la unión de CPV (campos + recomendador) y ordena por nº de keywords presentes. Motivo: el CPV que pone cada órgano es
  muy irregular; filtrar por él mete ruido y excluye lo bien titulado con otro código.
- **BDNS** no admite OR ni combinaciones: se consulta un término por petición (los más específicos del primer campo) y los
  demás campos se exigen en el título en el navegador. TED, igual.
- **Indicadores** sobre `adj` con los mismos filtros (sin estado ni plazo): se materializa una tabla temporal `xadj` para
  recorrer las adjudicaciones una sola vez. **Organismo pagador** (`orgadm.pag`): el ancestro más alto de DIR3 que no es
  una agrupación (GRP/RAIZ). **Origen del dinero**: «fondos europeos» si la licitación declara financiación UE; si no, el
  nivel de la administración (no se puede saber de la Plataforma si el dinero viene transferido de otra administración).

## Términos sustituibles sin IA (26 nov 2026)

- **Semántica distribucional** (`ingest/sustitutos.py`, ~100 s): n-gramas de 1-5 palabras de contenido de 146.000 títulos
  distintos; vector de contexto PPMI en tres bloques (huecos: palabra anterior/siguiente 45 %; tema: resto del título 35 %;
  CPV de 4 cifras 20 %); similitud coseno. Se penaliza la coaparición en el mismo título (complementarias, no alternativas)
  y se descartan las anidadas y las variantes que ya cubre la búsqueda por texto. Siglas ↔ desarrollo por iniciales.
- **Limpieza**: se quitan del título los nombres de organismos desde la palabra que los anuncia (ministerio, consejería,
  subdirección…) hasta el siguiente signo; títulos en MAYÚSCULAS no generan siglas; fragmentos que casi siempre van dentro
  de una expresión más larga no entran en el vocabulario.
- **Expresiones poco frecuentes**: su vector se completa con el de sus palabras ponderadas por idf² (peso propio df/(df+25)).
- **En el navegador** se suman las alternativas de todos los términos del campo y se mide el aporte con DuckDB: licitaciones
  nuevas y encaje = media de (CPV en las 3 divisiones habituales del campo) y (contiene alguna de las 25 palabras con más lift
  en los títulos que ya encuentra el campo, sin contar las del propio campo). Se descartaron como filtro la entropía de CPV y
  la especificidad de las palabras: no separaban bien lo genérico de lo temático.
- Límite conocido: los campos con términos que también forman parte de nombres de organismos («movilidad sostenible»,
  «agenda urbana») encuentran títulos que solo citan al ministerio, y sus sugerencias son más flojas.
- **Prioridad (27 nov 2026)**: tras probarlo, el sistema anterior funciona mejor cuando hay plantilla o varios términos
  (mapa semántico por coaparición recíproca con ≥ 2 términos del núcleo). Ahora es el principal; el modelo de
  sustituibles solo completa cuando el mapa da menos de 6 sugerencias (p. ej. un único término como «asesoramiento»).
- **Tesauro curado** (`src/servicios/tesauro.js`, ~80 grupos de sinónimos y términos cercanos): prioridad máxima en el
  creador. Orden: tesauro → mapa semántico (solo con ≥ 3 términos de núcleo; con uno o dos mete ruido) → modelo de
  sustituibles (solo si los anteriores dan < 6). El modelo usa ahora también 307.662 títulos de convocatorias BDNS desde
  2022 (`bdns.titulos()`), porque los beneficiarios (pymes, autónomos…) se nombran en las ayudas, no en los contratos.

## Limpieza de los datos de competencia (27 nov 2026)

En un único punto (vista `adj` de `src/data/provider.js`), así se aplica en todos los análisis:
- **Baja**: solo cuenta si es > 0,1 %. Una baja 0 (adjudicado = presupuesto; 25.000 lotes de abiertos) es un contrato por
  precios unitarios o importe máximo, o sin baja posible: no mide la competencia en precio y desvirtúa las medias.
- **Ofertas**: solo en procedimientos con concurrencia (fuera negociado sin publicidad, derivados de acuerdo marco o de
  sistema dinámico, normas internas, otros), nunca en lotes con baja 0, **una vez por lote** (los acuerdos marco con varios
  adjudicatarios repetían el mismo número de ofertas en cada empresa: un sistema dinámico de Navarra contaba 114 veces) y
  sin valores > 100 (bolsas, homologaciones).
- Resultado global: 88.840 lotes con dato válido, 3,5 ofertas de media y 29 % de oferta única (antes 4,8 y 40 %).

## Conectores «Y además» / «O bien» entre campos semánticos (27 nov 2026)

- Cada campo (salvo el primero) lleva `op: 'y' | 'o'`. Regla de lectura: los «O» agrupan con el campo anterior y los «Y»
  abren un grupo nuevo → A · O B · Y C = (A o B) y C. Es la forma más natural de leerlo en voz alta y evita paréntesis
  explícitos. `grupos()` en `campos.js` es la única implementación (SQL, comprobación en JS, nombres y resumen).
- Resumen con etiquetas encima de los campos: pulsar un conector lo cambia; ✕ quita el campo.
- BDNS y TED solo admiten una lista de términos: se envían los del primer grupo (repartidos entre sus campos) y el resto
  de la búsqueda se comprueba en el título.
- Rendimiento: el explorador usa tablas con el título normalizado una vez por sesión (`lict`, `ba`) y abandona las
  consultas de búsquedas ya superadas (de 7–12 s a < 1 s con todos los estados).
- **Series mensuales (27 nov 2026)**: empiezan en mayo de 2026 (`consulta()` con `dim: 'mes'`, ficha de empresa,
  «Cuándo se licita»). Antes solo constan los expedientes que tuvieron alguna actualización en el periodo sincronizado:
  la curva subía de forma artificial. Para ver años anteriores habría que descargar los históricos mensuales.
- **Etiquetas LICITA / AYUDAS (27 nov 2026)** (`src/roles.js`): qué hace un organismo, aunque no lo esté haciendo ahora.
  LICITA = licitaciones en la base u órgano de contratación de la Plataforma; AYUDAS = convocatorias registradas u órgano
  convocante en la BDNS (antes «AYUDAS» solo salía con convocatorias en los últimos 12 meses). Árbol, ficha, buscador,
  vista por temas, mapa, CRM, organismos seguidos y ventana emergente del universo.

## Reorganización de la navegación (nov 2026)
- «Campos semánticos» pasa a la barra superior (Mis servicios · Familias de keywords).
- «Mi espacio» se divide en: Seguimiento de licitaciones · de subvenciones · de mercados · Clientes · Mi CRM. Los organismos seguidos salen en licitaciones si LICITA y en subvenciones si gestiona AYUDAS; los servicios seguidos, en mercados.
- «Territorio» sale del menú superior: se llega desde Mapa institucional (selector de vista).

## Variantes de la misma palabra en los campos semánticos (nov 2026)
- Al añadir un término (o crear el campo) se añaden solas y activadas sus variantes de género, número y derivadas próximas (turismo → turístico/a/os/as, turista/s, turismos). Raíz morfológica sencilla (src/servicios/derivadas.js) y solo palabras que existen en los títulos reales, con su grafía con tildes más usada.
- Sufijos -ismo/-ista/-ístico solo emparejan entre sí (social no trae socialista); -ización, -ible/-ibilidad, -amiento emparejan con la palabra base si la raíz es larga (digital ↔ digitalización, asesor ↔ asesoramiento). No se usan -al, -idad ni -ción por ambiguos.
- Frases: plural/singular de toda la expresión si aparece en los títulos (agenda urbana ↔ agendas urbanas).
- Lo escrito al crear un campo entra siempre como término propio, también si se detecta una plantilla.

## Sugerencias «sustituibles o del mismo universo» (nov 2026)
- Modelo (ingest/sustitutos.py): vector temático por expresión (bloque «tema» de la PPMI, SVD 64 d, public/data/sustitutos_tema.bin). Una alternativa solo se propone si coseno temático >= 0,30 (UNIVERSO). Elimina p. ej. transfronterizo para pymes o limpieza viaria para movilidad.
- Navegador (src/servicios/universo.js): antes de pintar, cada sugerencia aprendida se compara con el núcleo del campo en los títulos reales: tipo de contrato (grupos CPV de 3 dígitos, 40 %) y palabras de contexto TF-IDF (60 %). Umbral relativo al campo: max(0,18; 0,45 × la mejor). Fuera también las palabras sueltas muy genéricas (>800 títulos: destino, España). El tesauro curado no se filtra. Se ven como mucho 16 y en la cabecera «N sugerencias descartadas» con la lista.
- Grafo: algo más de aire (distancias +15 %, colisión según el largo de la etiqueta), etiquetas largas recortadas y encuadre automático al abrir.

## Recomendador de campos semánticos v3 (nov 2026)
Objetivo: que no se escape nada porque el título usa otra palabra para lo mismo o una pieza concreta de lo buscado.
- **src/servicios/recomendador.js** (síncrono, ~0,1 s): cada término activo propone, por orden de fiabilidad:
  1. plantilla del campo (núcleo/relacionados; recupera el comportamiento original: «plan de actuación integrado» → EDIL, PAI, DUSI…);
     otra plantilla solo si comparte ≥2 términos activos, como «mismo universo» y máx. 3 términos;
  2. **tesauro curado v2** (src/servicios/tesauro.js, ~130 conceptos) con tres relaciones: `sin` (sustituibles: se activan solos),
     `inc` (lo que incluye: sostenibilidad ⊃ ambiental, social, gobernanza; pymes ⊃ competitividad, crecimiento, acelera, impulsa…) y `cerca`;
  3. mapa de co-apariciones solo con ≥3 términos de núcleo y asociación con ≥2 (como antes);
  4. modelo aprendido solo si lo curado aporta <4, y solo vecinos **recíprocos** (A propone B y B propone A) y del mismo tema
     (vectores temáticos ≥0,40). Sin esto, «drones» traía «altos cargos» (seguros); ahora, si no hay nada fiable, no se inventa: aviso «pocas sugerencias fiables».
- Se ocultan los candidatos que la búsqueda ya encuentra (contienen un término activo, igual que condTermino).
- Un candidato propuesto por varios términos sube. Se ven las N mejores (14; «+ más / − menos» de 8 en 8) + las 5 primeras del último término activado.
- **Clic en sugerencia** = se activa con sus sinónimos y variantes y despliega las suyas colgando de ella; clic en activo = se quita. Posiciones estables entre clics.
- Modelo (ingest/sustitutos.py): limpieza de nombres de entidades dentro del título (Parador de Turismo, Aena, ayuntamiento…), umbral temático 0,40.
- Detección de plantilla por nombre más estricta: un término de núcleo entero o dos palabras distintivas («arbolado urbano» ya no activa la plantilla EDIL).
- Eliminado el filtro de coherencia con DuckDB (universo.js): era lento e impredecible.

## Contactos publicados por las administraciones (nov 2026)
- **Webs oficiales** (ingest/contactos_web.py): para cada web oficial conocida (Hacienda · BDGEL y Plataforma de Contratación, ~10.000 dominios)
  se visita la portada y hasta 6 páginas de contacto / transparencia / organigrama / corporación / equipo de gobierno. Respeta robots.txt,
  1 petición/s por web, UA propio, caché por dominio en data/work/web (reanudable, refresco a 30 días).
  Extrae correos (mailto, texto, ofuscados), teléfonos y personas con cargo (nombre de pila reconocible + cargo en el mismo bloque o vecino).
  Fuera: banners de cookies, avisos de protección de datos, siglas de partido, correos/teléfonos repetidos en ≥6 webs (pies de la empresa
  que hace la web, centralitas), listados masivos. Webs con certificado SSL inválido: no se visitan (no se desactiva la verificación).
  Salida public/data/contactos_web.json por dominio; el CRM la cruza con las webs conocidas del organismo y sus órganos dependientes.
  Cada contacto lleva la página donde está publicado y la fecha (RGPD art. 14).
- **BOE**: ventana de 2 años (antes 120 días), descontando ceses: 1.287 nombramientos/ceses.
- Descartado: Ministerio del Interior (concejales electos) rechaza descargas automáticas (403); directorios autonómicos de datos.gob.es:
  la mayoría son unidades sin contacto o enlaces rotos; Euskadi (cargos públicos) y Cataluña (electos de entes locales) se mantienen, sin más trabajo en esas comunidades.
- No se usan bases de datos filtradas ni intermediarios de pago o con cuota.
- Resultado de la primera pasada (27/11/2026): 6.750 webs con contacto, 17.651 correos, 15.430 personas con cargo. 1.209 municipios
  no tenían correo; 442 lo tienen ahora. 2.359 municipios ganan alcalde/concejales con nombre. Sin acceso: 1.043 webs con certificado SSL
  inválido, unas 2.200 caídas o lentas y 110 que lo prohíben en robots.txt.
- Correo de persona solo si coincide con su nombre o su cargo; si no, queda como correo general. Un solo alcalde por web (el más repetido).
  Fuera de los ayuntamientos no se muestran alcaldes/concejales de su web. El directorio de la Junta de CyL solo para organismos autonómicos.
