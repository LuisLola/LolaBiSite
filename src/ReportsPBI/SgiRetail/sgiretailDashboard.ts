export interface ModeloSalud {
  ok: boolean;
  origen: string;
  dataset: string;
  ultimoRefresco?: { endTime?: string } | null;
  avisos?: string[];
}

export interface ColumnaModelo {
  nombre: string;
  tipo: string;
}

export interface CampoModelo {
  tabla: string;
  columna: string;
  etiqueta: string;
}

export interface MedidaModelo {
  nombre: string;
  tabla: string;
}

export interface MetadatosDesempeno {
  salud: ModeloSalud;
  dimensiones: CampoModelo[];
  fecha: CampoModelo;
  categoria: CampoModelo | null;
  categorias: string[];
  temporadas: string[];
  medidas: MedidaModelo[];
  dimensionesB2C: [CampoModelo[], CampoModelo[], CampoModelo[]];
  filtrosModelo: {
    canal: CampoModelo | null;
    nombreTienda: CampoModelo | null;
    grupoArticulo: CampoModelo | null;
    familia: CampoModelo | null;
    subfamilia: CampoModelo | null;
    modeloColor: CampoModelo | null;
  };
  opcionesFiltros: {
    canales: string[];
    gruposArticulo: string[];
    familias: string[];
    subfamilias: string[];
  };
}

export type NivelesB2C = [CampoModelo, CampoModelo, CampoModelo];

export function claveDimension(campo: CampoModelo): string {
  return `${campo.tabla}.${campo.columna}`;
}

export function nivelesB2CIniciales(metadatos: MetadatosDesempeno): NivelesB2C {
  const preferidos = ['TipoTienda', 'NombreTienda', 'Categoria'];
  const elegidos: CampoModelo[] = [];
  for (let indice = 0; indice < 3; indice += 1) {
    const opciones = metadatos.dimensionesB2C[indice] ?? [];
    const preferido = opciones.find((opcion) => opcion.columna === preferidos[indice] &&
      !elegidos.some((elegido) => claveDimension(elegido) === claveDimension(opcion)));
    const siguiente = preferido ?? opciones.find((opcion) =>
      !elegidos.some((elegido) => claveDimension(elegido) === claveDimension(opcion)));
    if (!siguiente) throw new Error(`No hay una dimensión disponible para el nivel ${indice + 1}.`);
    elegidos.push(siguiente);
  }
  return elegidos as NivelesB2C;
}

export function opcionesNivelB2C(
  metadatos: MetadatosDesempeno | null,
  niveles: Array<CampoModelo | null>,
  indice: number,
): CampoModelo[] {
  const opciones = metadatos?.dimensionesB2C[indice] ?? [];
  return opciones.filter((opcion) => !niveles.some((seleccionado, otroIndice) =>
    otroIndice !== indice && seleccionado !== null && claveDimension(seleccionado) === claveDimension(opcion)));
}

export type FilaResultado = Record<string, string | number | boolean | null>;

const PERIODOS_EVOLUCION = ['Anio', 'Mes', 'Sem', 'Dia'] as const;
const MEDIDAS_EVOLUCION = {
  Ventas: ['VN_Evol_Anio', 'VN_Evol_Mes', 'VN_Evol_Sem', 'VN_Evol_Dia'],
  TicketMedio: ['TM_Evol_Anio', 'TM_Evol_Mes', 'TM_Evol_Sem', 'TM_Evol_Dia'],
  UPT: ['UPT_Evol_Anio', 'UPT_Evol_Mes', 'UPT_Evol_Sem', 'UPT_Evol_Dia'],
  Conversion: ['Conv_Evol_Anio', 'Conv_Evol_Mes', 'Conv_Evol_Sem', 'Conv_Evol_Dia'],
} as const;

// En desarrollo de escritorio, la Function local vive en localhost:7071. En
// producción usamos el mismo origen por defecto; si la API se publica aparte,
// VITE_API_SGIRETAIL debe apuntar a una URL accesible desde el dispositivo.
const API_BASE = (
  import.meta.env.VITE_API_SGIRETAIL?.trim() ||
  (import.meta.env.DEV ? 'http://localhost:7071' : '')
).replace(/\/$/u, '');

async function pedir<T>(ruta: string, opciones?: RequestInit): Promise<T> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`${API_BASE}${ruta}`, {
      ...opciones,
      headers: { Accept: 'application/json', ...opciones?.headers },
    });
  } catch {
    throw new Error(
      'No responde la API de SgiRetail. Comprueba VITE_API_SGIRETAIL; en local, inicia api/ con «func start».',
    );
  }

  const cuerpo = (await respuesta.json().catch(() => ({}))) as { error?: string; revisar?: string[] };
  if (!respuesta.ok) {
    const detalle = [cuerpo.error, ...(cuerpo.revisar ?? [])].filter(Boolean).join(' · ');
    throw new Error(detalle || `La API de SgiRetail respondió con HTTP ${respuesta.status}.`);
  }
  return cuerpo as T;
}

export async function consultarModelo(dax: string): Promise<FilaResultado[]> {
  const respuesta = await pedir<{ valor?: FilaResultado[]; error?: string }>('/api/sgiretail/consulta', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dax }),
  });
  return respuesta.valor ?? [];
}

async function obtenerEsquema(tabla: string): Promise<ColumnaModelo[]> {
  const respuesta = await pedir<{ valor?: ColumnaModelo[] }>(`/api/sgiretail/${encodeURIComponent(tabla)}/esquema`);
  return respuesta.valor ?? [];
}

function sinAcentos(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

function campo(tabla: string, columna: string, etiqueta: string): CampoModelo {
  return { tabla, columna, etiqueta };
}

function campoDeEsquema(
  columnas: ColumnaModelo[],
  tabla: string,
  nombre: string,
  etiqueta: string,
): CampoModelo | null {
  return columnas.some((c) => c.nombre.toLowerCase() === nombre.toLowerCase())
    ? campo(tabla, nombre, etiqueta)
    : null;
}

async function valoresCampo(campoModelo: CampoModelo | null, limite = 500): Promise<string[]> {
  if (!campoModelo) return [];
  const referencia = referenciaCampo(campoModelo);
  try {
    const filas = await consultarModelo(
      `EVALUATE TOPN( ${limite}, FILTER( VALUES( ${referencia} ), NOT ISBLANK( ${referencia} ) && ${referencia} <> "" ), ${referencia}, ASC )`,
    );
    return [...new Set(filas
      .map((fila) => fila[campoModelo.columna])
      .filter((valor) => valor !== null && valor !== undefined && String(valor).trim() !== '')
      .map(String))];
  } catch {
    return [];
  }
}

function descomponerReferenciaDax(referencia: string): { tabla: string; columna: string } | null {
  const coincidencia = referencia.match(/^'(.+?)'\[(.+)\]$/u);
  return coincidencia
    ? { tabla: coincidencia[1]!.replace(/''/gu, "'"), columna: coincidencia[2]!.replace(/\]\]/gu, ']') }
    : null;
}

async function obtenerMetadatos(): Promise<MetadatosDesempeno> {
  const salud = await pedir<ModeloSalud>('/api/salud');
  if (!salud.ok) throw new Error('Power BI no confirma que la identidad pueda leer SgiRetail. Revisa /api/salud.');
  if (salud.origen === 'sintetico') {
    throw new Error('La API está en modo sintético. Cambia SGIRETAIL_SINTETICO a false para consultar el modelo real.');
  }

  const [tiendas, ventas, productos, calendario] = await Promise.all([
    obtenerEsquema('LOL_PBITIENDAS'),
    obtenerEsquema('LOL_PBISGIRETAIL'),
    obtenerEsquema('LOL_PBIMODELITEM'),
    obtenerEsquema('Calendario'),
  ]);

  let medidas: MedidaModelo[] = [];
  try {
    const filas = await consultarModelo(
      'EVALUATE SELECTCOLUMNS( INFO.VIEW.MEASURES(), "Nombre", [Name], "Tabla", [Table] )',
    );
    medidas = filas
      .map((fila) => ({ nombre: String(fila.Nombre ?? ''), tabla: String(fila.Tabla ?? '') }))
      .filter((medida) => medida.nombre.length > 0);
  } catch {
    // Ventas y Cantidad son las medidas base documentadas del modelo SgiRetail.
    medidas = [];
  }

  const categoriaColumna =
    productos.find((col) => sinAcentos(col.nombre) === 'categoria') ??
    productos.find((col) => sinAcentos(col.nombre).includes('categoria'));
  const categoria = categoriaColumna
    ? campo('LOL_PBIMODELITEM', categoriaColumna.nombre, 'Categoría')
    : null;

  const filtrosModelo = {
    canal: campoDeEsquema(tiendas, 'LOL_PBITIENDAS', 'TipoTienda', 'Canal'),
    nombreTienda: campoDeEsquema(tiendas, 'LOL_PBITIENDAS', 'NombreTienda', 'Tienda'),
    grupoArticulo: campoDeEsquema(productos, 'LOL_PBIMODELITEM', 'GrupodeArt', 'Grupo de artÃ­culo'),
    familia: campoDeEsquema(productos, 'LOL_PBIMODELITEM', 'Descripcion_familia_agregada', 'Familia'),
    subfamilia: campoDeEsquema(productos, 'LOL_PBIMODELITEM', 'Subfamilia', 'Subfamilia'),
    modeloColor: campoDeEsquema(productos, 'LOL_PBIMODELITEM', 'Modelo-Color', 'Modelo / color'),
  };
  const [canales, gruposArticulo, familias, subfamilias] = await Promise.all([
    valoresCampo(filtrosModelo.canal, 200),
    valoresCampo(filtrosModelo.grupoArticulo),
    valoresCampo(filtrosModelo.familia),
    valoresCampo(filtrosModelo.subfamilia),
  ]);

  let categorias: string[] = [];
  if (categoria) {
    const ref = referenciaCampo(categoria);
    try {
      const filas = await consultarModelo(`EVALUATE TOPN( 100, VALUES(${ref}), ${ref}, ASC )`);
      categorias = [...new Set(filas.map((fila) => fila[categoria.columna]).filter((v): v is string => typeof v === 'string'))];
    } catch {
      // Si no se puede cargar el selector, se conservan las demás consultas.
      categorias = [];
    }
  }

  let temporadas: string[] = [];
  try {
    const filas = await consultarModelo(
      'EVALUATE TOPN( 100, VALUES( \'LOL_PBISGIRETAIL\'[Temporada] ), \'LOL_PBISGIRETAIL\'[Temporada], DESC )',
    );
    temporadas = [...new Set(filas.map((fila) => fila.Temporada).filter((v): v is string => typeof v === 'string'))]
      .sort((a, b) => numeroTemporada(b) - numeroTemporada(a) || b.localeCompare(a, 'es'));
  } catch {
    temporadas = [];
  }

  const fechaColumna =
    calendario.find((col) => /date|fecha/iu.test(col.nombre) && /date/iu.test(col.tipo)) ??
    calendario.find((col) => /date|fecha/iu.test(col.nombre)) ??
    ventas.find((col) => /ticketdata/iu.test(col.nombre));
  if (!fechaColumna) throw new Error('No se encontró una columna de fecha en Calendario ni en SgiRetail.');
  const tablaFecha = calendario.includes(fechaColumna) ? 'Calendario' : 'LOL_PBISGIRETAIL';

  const dimensiones = [
    campoDeEsquema(tiendas, 'LOL_PBITIENDAS', 'TipoTienda', 'Tipo de tienda'),
    campoDeEsquema(tiendas, 'LOL_PBITIENDAS', 'NombreTienda', 'Nombre de tienda'),
    campoDeEsquema(ventas, 'LOL_PBISGIRETAIL', 'Temporada', 'Temporada'),
    campoDeEsquema(ventas, 'LOL_PBISGIRETAIL', 'WhsCode', 'Código de tienda'),
  ].filter((valor): valor is CampoModelo => valor !== null);

  const esquemas = new Map([
    ['LOL_PBITIENDAS', tiendas],
    ['LOL_PBISGIRETAIL', ventas],
    ['LOL_PBIMODELITEM', productos],
    ['Calendario', calendario],
  ]);
  const dimensionesB2C = await Promise.all(([1, 2, 3] as const).map(async (nivel) => {
    const nombreTabla = `DimensionesB2C${nivel}`;
    const respuesta = await pedir<{ valor?: FilaResultado[] }>(`/api/sgiretail/${nombreTabla}?top=200`);
    const claveNombre = nombreTabla;
    const claveCampo = `${nombreTabla} Campos`;
    const claveOrden = `${nombreTabla} Orden`;
    const opciones = (respuesta.valor ?? [])
      .map((fila) => {
        const etiqueta = String(fila[claveNombre] ?? '');
        const referencia = String(fila[claveCampo] ?? '');
        const partes = descomponerReferenciaDax(referencia);
        if (!etiqueta || !partes || !esquemas.get(partes.tabla)?.some((columna) => columna.nombre === partes.columna)) {
          return null;
        }
        return {
          campo: campo(partes.tabla, partes.columna, etiqueta),
          orden: typeof fila[claveOrden] === 'number' ? fila[claveOrden] as number : Number.MAX_SAFE_INTEGER,
        };
      })
      .filter((opcion): opcion is { campo: CampoModelo; orden: number } => opcion !== null)
      .sort((a, b) => a.orden - b.orden)
      .map((opcion) => opcion.campo);
    if (!opciones.length) throw new Error(`El modelo no devolvió opciones válidas para ${nombreTabla}.`);
    return opciones;
  }));

  return {
    salud,
    dimensiones,
    fecha: campo(tablaFecha, fechaColumna.nombre, fechaColumna.nombre),
    categoria,
    categorias,
    temporadas,
    medidas,
    dimensionesB2C: dimensionesB2C as [CampoModelo[], CampoModelo[], CampoModelo[]],
    filtrosModelo,
    opcionesFiltros: { canales, gruposArticulo, familias, subfamilias },
  };
}

function numeroTemporada(temporada: string): number {
  return Number(temporada.match(/\d+/u)?.[0] ?? 0);
}

let metadatosEnVuelo: Promise<MetadatosDesempeno> | null = null;

export function cargarMetadatosDesempeno(): Promise<MetadatosDesempeno> {
  if (!metadatosEnVuelo) {
    metadatosEnVuelo = obtenerMetadatos().catch((error: unknown) => {
      metadatosEnVuelo = null;
      throw error;
    });
  }
  return metadatosEnVuelo;
}

function referenciaCampo(campoModelo: CampoModelo): string {
  const tabla = campoModelo.tabla.replace(/'/gu, "''");
  const columna = campoModelo.columna.replace(/\]/gu, ']]');
  return `'${tabla}'[${columna}]`;
}

function medida(medidas: MedidaModelo[], criterio: (nombre: string) => boolean): string | null {
  const resultado = medidas.find((candidata) => criterio(sinAcentos(candidata.nombre)));
  if (!resultado) return null;
  if (!resultado.tabla) return `[${resultado.nombre.replace(/\]/gu, ']]')}]`;
  return `'${resultado.tabla.replace(/'/gu, "''")}'[${resultado.nombre.replace(/\]/gu, ']]')}]`;
}

function buscarMedida(medidas: MedidaModelo[], exactos: string[], patron: RegExp): string | null {
  const normalizados = exactos.map(sinAcentos);
  for (const nombre of normalizados) {
    const referencia = medida(medidas, (candidata) => candidata === nombre);
    if (referencia) return referencia;
  }
  return medida(medidas, (nombre) => patron.test(nombre));
}

interface ExpresionesMedida {
  ventas: string;
  ventasPeriodoAnterior: string | null;
  ventasEvolucion: string | null;
  cantidad: string;
  objetivo: string | null;
  tickets: string;
  ticketMedio: string | null;
  upt: string | null;
  conversion: string | null;
  atraccion: string | null;
  ticketsEvolucion: string | null;
  ticketMedioEvolucion: string | null;
  uptEvolucion: string | null;
  conversionEvolucion: string | null;
}

function expresionesMedida(medidas: MedidaModelo[], usarPeriodoSeleccionado = false): ExpresionesMedida {
  const ventas = buscarMedida(
    medidas,
    usarPeriodoSeleccionado ? ['Ventas_YTD', 'Ventas'] : ['Ventas', 'Venta neta con IVA', 'Venta neta'],
    /\bventas?\b(?!.*\b(?:objetivo|aa|anterior|evol|%)\b)/u,
  ) ?? '[Ventas]';
  const ventasPeriodoAnterior = usarPeriodoSeleccionado
    ? buscarMedida(medidas, ['Ventas_YTD_LY'], /\bventas?\b.*\b(?:ytd|periodo)\b.*\b(?:ly|anterior)\b/u)
    : null;
  const ventasEvolucion = usarPeriodoSeleccionado
    ? buscarMedida(medidas, ['Ventas_YTD_Var_%'], /\bventas?\b.*\b(?:ytd|periodo)\b.*\b(?:var|evol)/u)
    : null;
  const cantidad = buscarMedida(
    medidas,
    usarPeriodoSeleccionado ? ['Cantidad_YTD', 'Cantidad'] : ['Cantidad'],
    /\bcantidad\b(?!.*\b(?:ly|anterior|var|evol)\b)/u,
  ) ?? '[Cantidad]';
  const objetivo = buscarMedida(
    medidas,
    usarPeriodoSeleccionado ? ['Objetivos_YTD', 'Objetivos'] : ['Objetivos', 'Objetivos_YTD'],
    /\bobjetivos?\b(?!.*\b(?:ly|anterior|var|evol|%)\b)/u,
  );
  const tickets = buscarMedida(
    medidas,
    usarPeriodoSeleccionado ? ['NumeroTransacciones_YTD', 'NumeroTransacciones'] : ['NumeroTransacciones', 'Tickets'],
    /\b(?:tickets?|numerotransacciones)\b(?!.*\b(?:medio|evol|var|%)\b)/u,
  ) ??
    `DISTINCTCOUNT('LOL_PBISGIRETAIL'[Ticket])`;
  const ticketMedio = buscarMedida(
    medidas,
    usarPeriodoSeleccionado ? ['PromedioVentaTransaccion_YTD', 'PromedioVentaTransaccion'] : ['PromedioVentaTransaccion'],
    /\bpromedioventatransaccion\b|\bticket\b.*\bmedio\b/u,
  );
  const upt = buscarMedida(medidas, usarPeriodoSeleccionado ? ['UPT_YTD', 'UPT'] : ['UPT'], /\bupt\b(?!.*\b(?:ly|anterior|var|evol)\b)/u);
  const conversion = buscarMedida(medidas, ['% conversión', '% conversion', 'ratio conversion', 'Tasa_Conversion_YTD'], /\bconversion\b/u);
  const atraccion = buscarMedida(medidas, ['Tasa_Atraccion_YTD'], /\batraccion\b/u);
  const ticketsEvolucion = buscarMedida(medidas, ['NumeroTransacciones_Var_%', 'Tickets Evol %'], /\b(?:tickets?|numerotransacciones)\b.*\b(?:evol|var|variacion)\b/u);
  const ticketMedioEvolucion = buscarMedida(medidas, ['PromedioVentaTransaccion_Var_%', 'TM Evol %', 'Ticket medio Evol %'], /\b(?:promedioventatransaccion|ticket)\b.*\b(?:medio|tm|var|evol)\b/u);
  const uptEvolucion = buscarMedida(medidas, ['UPT_Var_%', 'UPT Evol %'], /\bupt\b.*\b(?:evol|var|variacion)\b/u);
  const conversionEvolucion = buscarMedida(medidas, ['Tasa_Conversion_YTD_Var', 'Conv_Evol_Anio'], /\b(?:conversion|conv)\b.*\b(?:evol|var|variacion)\b/u);

  return {
    ventas,
    ventasPeriodoAnterior,
    ventasEvolucion,
    cantidad,
    objetivo,
    tickets,
    ticketMedio,
    upt,
    conversion,
    atraccion,
    ticketsEvolucion,
    ticketMedioEvolucion,
    uptEvolucion,
    conversionEvolucion,
  };
}

function fechaDax(valor: string): string {
  const [ano, mes, dia] = valor.split('-').map(Number);
  if (!ano || !mes || !dia) throw new Error('El rango de fechas no es válido.');
  return `DATE(${ano}, ${mes}, ${dia})`;
}

function filtrosDax(
  metadatos: MetadatosDesempeno,
  desde: string,
  hasta: string,
  categoria: string,
  dimensionesFiltradas: Array<{ campo: CampoModelo; valor: string | string[] }> = [],
  periodo?: string,
  dimensionesTexto: Array<{ campo: CampoModelo; valor: string }> = [],
): string[] {
  const fecha = referenciaCampo(metadatos.fecha);
  const filtros = periodo
    ? [
        `TREATAS( { "${periodoDax(periodo)}" }, 'PeriodoSelector'[Periodo] )`,
        `TREATAS( { ${fechaDax(hasta)} }, 'FechaHastaSelector'[Date] )`,
      ]
    : [`DATESBETWEEN( ${fecha}, ${fechaDax(desde)}, ${fechaDax(hasta)} )`];
  const tipoTienda = "'LOL_PBITIENDAS'[TipoTienda]";
  // El informe PBIR excluye los canales sin valor y las cadenas vacías.
  filtros.push(`FILTER( VALUES( ${tipoTienda} ), NOT ISBLANK( ${tipoTienda} ) && ${tipoTienda} <> "" )`);
  if (metadatos.categoria && categoria && categoria !== 'Todas') {
    const valor = categoria.replace(/"/gu, '""');
    filtros.push(`TREATAS( { "${valor}" }, ${referenciaCampo(metadatos.categoria)} )`);
  }
  for (const filtro of dimensionesFiltradas) {
    const valores = (Array.isArray(filtro.valor) ? filtro.valor : [filtro.valor])
      .map((valor) => `"${valor.replace(/"/gu, '""')}"`);
    if (valores.length) filtros.push(`TREATAS( { ${valores.join(', ')} }, ${referenciaCampo(filtro.campo)} )`);
  }
  for (const filtro of dimensionesTexto) {
    const valor = filtro.valor.trim().replace(/"/gu, '""');
    if (!valor) continue;
    const referencia = referenciaCampo(filtro.campo);
    filtros.push(`FILTER( ALL( ${referencia} ), NOT ISBLANK( ${referencia} ) && CONTAINSSTRING( ${referencia}, "${valor}" ) )`);
  }
  return filtros;
}

function expresionVentasPeriodoAnterior(metadatos: MetadatosDesempeno, ventas: string): string {
  return `CALCULATE( ${ventas}, DATESBETWEEN( ${referenciaCampo(metadatos.fecha)}, [FechaInicioPeriodoSeleccionado] - 364, [FechaHastaSeleccionada] - 364 ) )`;
}

function periodoDax(periodo: string): string {
  const periodos: Record<string, string> = {
    'Año': 'Año',
    Trimestre: 'Trimestre',
    Mes: 'Mes',
    Semana: 'Semana',
    'Día': 'Dia',
    Dia: 'Dia',
  };
  return (periodos[periodo] ?? periodo).replace(/"/gu, '""');
}

export interface FiltrosPanel {
  desde: string;
  hasta: string;
  periodo?: string;
  categoria: string;
  principal: CampoModelo;
  secundario: CampoModelo | null;
  terciario?: CampoModelo | null;
  dimensionesFiltradas?: Array<{ campo: CampoModelo; valor: string | string[] }>;
  dimensionesTexto?: Array<{ campo: CampoModelo; valor: string }>;
}

export interface FiltrosCatalogo {
  desde: string;
  hasta: string;
  temporada: string;
  categoria: string;
  nivel1: CampoModelo;
  nivel2: CampoModelo | null;
  nivel3: CampoModelo | null;
  limite?: number;
}

/** Ranking de artículos por temporada y tienda, con un tope para no descargar el hecho completo. */
export function crearConsultaProductos(metadatos: MetadatosDesempeno, filtros: FiltrosCatalogo): string {
  const expresiones = expresionesMedida(metadatos.medidas);
  const camposGrupo = [filtros.nivel1, filtros.nivel2, filtros.nivel3]
    .filter((campo): campo is CampoModelo => Boolean(campo))
    .filter((campo, indice, lista) => lista.findIndex((otro) => otro.tabla === campo.tabla && otro.columna === campo.columna) === indice);
  const grupos = camposGrupo.map(referenciaCampo);
  const columnasProducto = [
    'ItemCode', 'Descripcion_modelo', 'Nombre_familia', 'Categoria', 'Nombre_de_Proveedor', 'PVP_ESPANA_Y_PORTUGAL',
  ]
    .filter((columna) => !camposGrupo.some((campo) => campo.tabla === 'LOL_PBIMODELITEM' && campo.columna === columna))
    .map((columna) => `'LOL_PBIMODELITEM'[${columna}]`);
  const limite = Math.max(1, Math.min(500, Math.floor(filtros.limite ?? 300)));
  const filtrosDaxCatalogo = filtrosDax(metadatos, filtros.desde, filtros.hasta, filtros.categoria);
  if (filtros.temporada) {
    filtrosDaxCatalogo.push(`TREATAS( { "${filtros.temporada.replace(/"/gu, '""')}" }, 'LOL_PBISGIRETAIL'[Temporada] )`);
  }
  return `EVALUATE
TOPN(
  ${limite},
  CALCULATETABLE(
    SUMMARIZECOLUMNS(
      ${[...grupos, ...columnasProducto].join(',\n      ')},
      "VentaNeta", ${expresiones.ventas},
      "Cantidad", ${expresiones.cantidad}
    ),
    ${filtrosDaxCatalogo.join(',\n    ')}
  ),
  [VentaNeta], DESC,
  'LOL_PBIMODELITEM'[ItemCode], ASC
)`;
}

/** Las URL de imagen se consultan solo para los artículos visibles, sin agrupar el hecho por una columna larga. */
export function crearConsultaImagenes(codigos: string[]): string {
  const valores = [...new Set(codigos)]
    .slice(0, 500)
    .map((codigo) => `"${codigo.replace(/"/gu, '""')}"`)
    .join(', ');
  if (!valores) return 'EVALUATE FILTER( ROW( "ItemCode", BLANK() ), FALSE() )';
  return `EVALUATE
CALCULATETABLE(
  SUMMARIZECOLUMNS(
    'LOL_PBIMODELITEM'[ItemCode],
    "Imagen", SELECTEDVALUE( 'LOL_PBIMODELITEM'[URL_imagen_producto] )
  ),
  TREATAS( { ${valores} }, 'LOL_PBIMODELITEM'[ItemCode] )
)`;
}

export function crearConsultaResumen(metadatos: MetadatosDesempeno, filtros: FiltrosPanel): string {
  const expresiones = expresionesMedida(metadatos.medidas, true);
  const ventasAA = expresiones.ventasPeriodoAnterior ?? expresionVentasPeriodoAnterior(metadatos, '[Ventas]');
  const dimensiones = [filtros.principal, filtros.secundario, filtros.terciario]
    .filter((dim): dim is CampoModelo => Boolean(dim))
    .filter((dim, indice, lista) => lista.findIndex((otro) => otro.tabla === dim.tabla && otro.columna === dim.columna) === indice);
  const grupos = dimensiones.map(referenciaCampo).join(',\n    ');
  const ticketMedio = expresiones.ticketMedio ?? `DIVIDE( ${expresiones.ventas}, ${expresiones.tickets} )`;
  const upt = expresiones.upt ?? `DIVIDE( ${expresiones.cantidad}, ${expresiones.tickets} )`;
  const evolucionVentas = expresiones.ventasEvolucion ?? `DIVIDE( ${expresiones.ventas} - ${ventasAA}, ${ventasAA} )`;
  const items = [
    `"VentaNeta", ${expresiones.ventas}`,
    `"Objetivo", ${expresiones.objetivo ?? 'BLANK()'}`,
    `"VentaAA", ${ventasAA}`,
    `"VentasEvolucion", ${evolucionVentas}`,
    `"Tickets", ${expresiones.tickets}`,
    `"TicketsEvolucion", ${expresiones.ticketsEvolucion ?? 'BLANK()'}`,
    `"Cantidad", ${expresiones.cantidad}`,
    `"TicketMedio", ${ticketMedio}`,
    `"TicketMedioEvolucion", ${expresiones.ticketMedioEvolucion ?? 'BLANK()'}`,
    `"UPT", ${upt}`,
    `"UPTEvolucion", ${expresiones.uptEvolucion ?? 'BLANK()'}`,
    `"Conversion", ${expresiones.conversion ?? 'BLANK()'}`,
    `"ConversionEvolucion", ${expresiones.conversionEvolucion ?? 'BLANK()'}`,
  ];

  return `EVALUATE
CALCULATETABLE(
  SUMMARIZECOLUMNS(
    ${grupos},
    ${items.join(',\n    ')}
  ),
    ${filtrosDax(metadatos, filtros.desde, filtros.hasta, filtros.categoria, filtros.dimensionesFiltradas, filtros.periodo, filtros.dimensionesTexto).join(',\n  ')}
)`;
}

export function crearConsultaTendencia(metadatos: MetadatosDesempeno, filtros: FiltrosPanel): string {
  const expresiones = expresionesMedida(metadatos.medidas);
  return `EVALUATE
CALCULATETABLE(
  SUMMARIZECOLUMNS(
    ${referenciaCampo(metadatos.fecha)},
    "VentaNeta", ${expresiones.ventas}
  ),
  ${filtrosDax(metadatos, filtros.desde, filtros.hasta, filtros.categoria, filtros.dimensionesFiltradas, undefined, filtros.dimensionesTexto).join(',\n  ')}
)`;
}

/** Medidas del periodo completo: los KPI no se reconstruyen a partir de filas visibles. */
export function crearConsultaKpis(metadatos: MetadatosDesempeno, filtros: FiltrosPanel): string {
  const expresiones = expresionesMedida(metadatos.medidas, true);
  const ventasAA = expresiones.ventasPeriodoAnterior ?? expresionVentasPeriodoAnterior(metadatos, '[Ventas]');
  const ticketMedio = expresiones.ticketMedio ?? `DIVIDE( ${expresiones.ventas}, ${expresiones.tickets} )`;
  const upt = expresiones.upt ?? `DIVIDE( ${expresiones.cantidad}, ${expresiones.tickets} )`;
  const evoluciones = Object.entries(MEDIDAS_EVOLUCION).flatMap(([indicador, nombres]) =>
    nombres.map((nombre, indice) => {
      const referencia = medida(metadatos.medidas, (candidata) => candidata === sinAcentos(nombre));
      const alias = `${indicador}Evolucion${PERIODOS_EVOLUCION[indice]}`;
      return `"${alias}", ${referencia ?? 'BLANK()'}`;
    }),
  );
  return `EVALUATE
CALCULATETABLE(
  ROW(
    "VentaNeta", ${expresiones.ventas},
    "Objetivo", ${expresiones.objetivo ?? 'BLANK()'},
    "VentaAA", ${ventasAA},
    "VentasEvolucion", ${expresiones.ventasEvolucion ?? `DIVIDE( ${expresiones.ventas} - ${ventasAA}, ${ventasAA} )`},
    "Tickets", ${expresiones.tickets},
    "TicketsEvolucion", ${expresiones.ticketsEvolucion ?? 'BLANK()'},
    "Cantidad", ${expresiones.cantidad},
    "TicketMedio", ${ticketMedio},
    "TicketMedioEvolucion", ${expresiones.ticketMedioEvolucion ?? 'BLANK()'},
    "UPT", ${upt},
    "Atraccion", ${expresiones.atraccion ?? 'BLANK()'},
    "UPTEvolucion", ${expresiones.uptEvolucion ?? 'BLANK()'},
    "Conversion", ${expresiones.conversion ?? 'BLANK()'},
    "ConversionEvolucion", ${expresiones.conversionEvolucion ?? 'BLANK()'},
    ${evoluciones.join(',\n    ')}
  ),
    ${filtrosDax(metadatos, filtros.desde, filtros.hasta, filtros.categoria, filtros.dimensionesFiltradas, filtros.periodo, filtros.dimensionesTexto).join(',\n  ')}
)`;
}
