// Guía rápida: qué hay en cada sección y cómo moverse. Se abre la primera vez y con «?».
const SECCIONES = [
  ['Explorar', [
    ['Mapa institucional', 'El universo 3D de las administraciones. Busca un organismo para ver su mapa de dependencias y su ficha (licitaciones, ayudas, contactos).'],
    ['Territorio', 'España hasta el municipio. Busca un ayuntamiento («Colmenar de Oreja») y verás sus entes y los organismos con competencias allí.'],
    ['Tres formas de ver', 'Lo que estés viendo (un organismo, una búsqueda como «industria» o los entes de un territorio) se ve siempre de tres formas con la barra de arriba: Dependencias, Universo 3D y Territorio. ← vuelve atrás y ✕ (o Esc) a la vista general.'],
  ]],
  ['Buscar oportunidades', [
    ['Licitaciones', 'La Plataforma de Contratación con campos semánticos (términos alternativos; varios campos se combinan con «Y además»), estados múltiples e indicadores de las adjudicadas con esos filtros. Los CPV no filtran: «Prueba con los CPV», al final, amplía la búsqueda. «Analizar este mercado» lleva la búsqueda a Mercado.'],
    ['Subvenciones', 'La BDNS en directo: convocatorias abiertas, por servicio o familia, y ayudas concedidas por NIF. Cada convocatoria genera una ficha de oportunidad (PDF o Word) para el cliente.'],
    ['Antes de licitar', 'En Licitaciones: consultas preliminares de mercado y anuncios previos. Toda búsqueda muestra la baja media de adjudicación de las adjudicaciones que cumplen sus filtros.'],
    ['Fondos europeos', 'Guía de toda la financiación europea, convocatorias de la UE abiertas y la animación del recorrido del dinero.'],
  ]],
  ['Analizar', [
    ['Mercado', 'Panorama con lecturas automáticas, tu cuadro de mando configurable y el análisis de cualquier mercado (competencia, bajas, ganadores).'],
    ['Competencia', 'Fichas de empresas: lo que ganan, su baja media, clientes, competidores, contratos europeos y ayudas recibidas.'],
    ['Mi mercado en el mapa', 'En Mercado: por provincia, lo que se licita en tus servicios, lo que ganas tú y los huecos donde no estás.'],
    ['Ejecución de fondos', 'En Mercado: ayudas del Plan de Recuperación recibidas por cada ayuntamiento frente a sus licitaciones con esos fondos; señala candidatos a asistencia técnica.'],
  ]],
  ['Tu trabajo', [
    ['Mi espacio', 'Seguimiento (búsquedas y organismos con avisos de novedades), Clientes, Mis servicios, Familias de keywords y Mi CRM con contactos públicos.'],
    ['Clientes', 'Perfil de cada cliente (tipo de entidad, territorio, sector, tipo de ayuda, minimis) e intereses: lista al momento las subvenciones que le aplican y avisa de las nuevas. Desde Subvenciones o Licitaciones, «+ A un cliente».'],
    ['↻ Novedades', 'Al abrir ATLAS se comprueba en segundo plano lo nuevo en tus búsquedas, organismos y clientes; cuando termina, ↻ muestra cuántas novedades hay y al pulsarlo las ves. Sin aviso pendiente, ↻ recarga todo desde cero.'],
  ]],
];
const ATAJOS = [['/', 'Buscador general'], ['?', 'Esta guía'], ['Esc', 'Cierra lo último que abriste'], ['⌫', 'Vuelve a la ficha anterior del panel'], ['Atrás del navegador', 'Vuelve a la pantalla anterior']];

export function abreGuia() {
  if (document.querySelector('.guia-bg')) return;
  const bg = document.createElement('div');
  bg.className = 'guia-bg';
  bg.innerHTML = `<div class="guia" role="dialog" aria-label="Guía rápida">
    <button class="pclose" data-cerrar title="Cerrar (Esc)">×</button>
    <div class="kicker">Guía rápida</div><h2>Cómo se usa ATLAS·SP</h2>
    <p class="sub">Todo parte de una idea: <b>define lo que te interesa una vez</b> (tus servicios y tus familias de keywords) y úsalo en todas partes como filtro: licitaciones, subvenciones, mercado y avisos.</p>
    <div class="guia-g">${SECCIONES.map(([t, items]) => `<section><h3>${t}</h3>${items.map(([n, d]) => `<div class="guia-i"><b>${n}</b><p>${d}</p></div>`).join('')}</section>`).join('')}</div>
    <div class="guia-k">${ATAJOS.map(([k, d]) => `<span><kbd>${k}</kbd>${d}</span>`).join('')}</div>
    <div class="guia-pie"><span>Datos públicos y oficiales: lo que pone «en directo» se consulta al momento; lo sincronizado indica su fecha.</span><button class="btn primary" data-cerrar>Empezar</button></div>
  </div>`;
  document.body.appendChild(bg);
  bg.addEventListener('click', (e) => {
    if (e.target === bg || e.target.closest('[data-cerrar]')) { bg.remove(); localStorage.setItem('atlas.guia.vista', '1'); }
  });
}
