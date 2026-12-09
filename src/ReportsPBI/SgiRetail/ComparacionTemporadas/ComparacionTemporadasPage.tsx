import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BarraFiltrosRetail } from '../BarraFiltrosRetail';
import { aProducto, texto, type Producto } from '../productosRetail';
import { ComparacionLadoALado } from './PanelesComparacion';
import { SgiRetailShell, useSgiRetailPageAccess } from '../ReportShell';
import { desplazarFechaAnios, diferenciaTemporadas, parsearFechaISO } from '../fechasRetail';
import { filtrosModelo, nivelesActivos, rangoFechas, textoDesglose, useFiltrosRetail } from '../filtrosRetail';
import {
  MAX_FILAS_CATALOGO,
  temporadaAnterior,
  type CampoModelo,
  type MetadatosDesempeno,
  useSgiRetail,
} from '../sgiretailDashboard';
import estilos from './ComparacionTemporadasPage.module.css';
import { CabeceraFija } from '../../../ui/CabeceraFija';

const FECHA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const FECHA_HORA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

function rango(desde: string, hasta: string): string {
  return desde && hasta ? `${FECHA.format(parsearFechaISO(desde))} – ${FECHA.format(parsearFechaISO(hasta))}` : '';
}

/** El modo «Comparar temporadas» del ranking de productos (ver CatalogoTemporadaPage). */
export function ComparacionTemporadasPage({ selector }: { selector?: ReactNode }) {
  const { cargando: cargandoPermisos, permitido } = useSgiRetailPageAccess('catalogo');
  const api = useSgiRetail();
  const { filtros } = useFiltrosRetail();
  const [metadatos, setMetadatos] = useState<MetadatosDesempeno | null>(null);
  const [errorInicial, setErrorInicial] = useState<string | null>(null);
  const [errorConsulta, setErrorConsulta] = useState<string | null>(null);
  const [temporadaBElegida, setTemporadaBElegida] = useState('');
  const [filasA, setFilasA] = useState<Producto[]>([]);
  const [filasB, setFilasB] = useState<Producto[]>([]);
  const [cargandoDatos, setCargandoDatos] = useState(false);
  const secuencia = useRef(0);

  const niveles = useMemo(() => nivelesActivos(filtros, metadatos), [filtros, metadatos]);
  const dimensiones = useMemo(() => niveles.filter((nivel): nivel is CampoModelo => nivel !== null), [niveles]);
  const modelo = useMemo(() => filtrosModelo(filtros, metadatos), [filtros, metadatos]);
  const { desde, hasta } = rangoFechas(filtros, metadatos);
  // La temporada A es la del filtro común; sin ninguna elegida, la que más vende ahora.
  const temporadaA = modelo.temporada || metadatos?.temporadaActual || metadatos?.temporadas[0] || '';
  const temporadaB = temporadaBElegida && temporadaBElegida !== temporadaA && metadatos?.temporadas.includes(temporadaBElegida)
    ? temporadaBElegida
    : metadatos ? temporadaAnterior(metadatos.temporadas, temporadaA) : '';
  // B usa el mismo tramo de calendario, desplazado los años que separan las temporadas.
  const desplazamiento = diferenciaTemporadas(temporadaA, temporadaB);
  const desdeB = desde ? desplazarFechaAnios(desde, desplazamiento) : '';
  const hastaB = hasta ? desplazarFechaAnios(hasta, desplazamiento) : '';

  useEffect(() => {
    if (cargandoPermisos || !permitido) return undefined;
    let vivo = true;
    void api.metadatos().then((resultado) => { if (vivo) setMetadatos(resultado); }).catch((error: unknown) => {
      if (vivo) setErrorInicial(error instanceof Error ? error.message : 'No se pudo leer el modelo semántico.');
    });
    return () => { vivo = false; };
  }, [api, cargandoPermisos, permitido]);

  useEffect(() => {
    if (!metadatos || !temporadaA || !temporadaB || !dimensiones.length || !hasta || desde > hasta) return undefined;
    const id = ++secuencia.current;
    setCargandoDatos(true);
    setErrorConsulta(null);
    const comun = {
      ...modelo,
      nivel1: dimensiones[0]!, nivel2: dimensiones[1] ?? null, nivel3: dimensiones[2] ?? null,
      porGrupo: filtros.topN, limite: MAX_FILAS_CATALOGO,
    };
    const espera = window.setTimeout(() => {
      void Promise.all([
        api.productos({ ...comun, desde, hasta, temporada: temporadaA }),
        api.productos({ ...comun, desde: desdeB, hasta: hastaB, temporada: temporadaB }),
      ]).then(async ([resultadoA, resultadoB]) => {
        const codigos = [...resultadoA, ...resultadoB].map((fila) => texto(fila, 'ItemCode')).filter(Boolean);
        const imagenes = await api.imagenes(codigos).catch(() => []);
        if (secuencia.current !== id) return;
        const porCodigo = new Map(imagenes.map((fila) => [texto(fila, 'ItemCode'), texto(fila, 'Imagen')]));
        setFilasA(resultadoA.map((fila, i) => aProducto(fila, dimensiones, porCodigo, i)));
        setFilasB(resultadoB.map((fila, i) => aProducto(fila, dimensiones, porCodigo, i)));
        setCargandoDatos(false);
      }).catch((error: unknown) => {
        if (secuencia.current !== id) return;
        setErrorConsulta(error instanceof Error ? error.message : 'No se pudo consultar la comparativa.');
        setCargandoDatos(false);
      });
    }, 180);
    return () => {
      window.clearTimeout(espera);
      if (secuencia.current === id) secuencia.current += 1;
    };
  }, [api, metadatos, modelo, dimensiones, filtros.topN, temporadaA, temporadaB, desde, hasta, desdeB, hastaB]);

  const refresco = metadatos?.salud.ultimoRefresco?.endTime;

  if (cargandoPermisos) return <SgiRetailShell><div className={estilos.estado}>Comprobando acceso a la comparativa…</div></SgiRetailShell>;
  if (!permitido) return <SgiRetailShell><div className={estilos.estado}><h1>No tienes acceso a esta comparativa</h1><Link to="/">Volver al portal</Link></div></SgiRetailShell>;

  const selectorB = (
    <label className={estilos.campoB}>
      <span>Comparar con</span>
      <span className={estilos.controlB}>
        <select value={temporadaB} onChange={(evento) => setTemporadaBElegida(evento.target.value)} aria-label="Temporada B">
          {metadatos?.temporadas.filter((t) => t !== temporadaA).map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </span>
    </label>
  );

  return (
    <SgiRetailShell metadatos={metadatos}>
      <div className={estilos.pagina}>
        <CabeceraFija>
          <header className={estilos.cabecera}>
            <div>
              <span className={estilos.antetitulo}>Retail</span>
              <h1>Ranking de productos</h1>
            </div>
            {selector}
            <p className={estilos.periodo}>
              <strong>{temporadaA && temporadaB ? `${temporadaA} frente a ${temporadaB}` : 'Cargando temporadas…'}</strong>
              <span>{refresco ? `Datos actualizados el ${FECHA_HORA.format(new Date(refresco))}` : 'Actualización del modelo no disponible'}</span>
            </p>
          </header>

          <BarraFiltrosRetail
            metadatos={metadatos}
            temporada={{ etiqueta: 'Temporada A', obligatoria: true, porDefecto: temporadaA }}
            extra={selectorB}
            conTopN
          />
        </CabeceraFija>

        {errorInicial ? <Aviso titulo="No se pudo conectar al modelo SgiRetail" mensaje={errorInicial} /> : null}
        {errorConsulta ? <Aviso titulo="La consulta de la comparativa ha fallado" mensaje={errorConsulta} /> : null}

        <ComparacionLadoALado
          a={{ temporada: temporadaA, periodo: rango(desde, hasta), productos: filasA }}
          b={{ temporada: temporadaB, periodo: rango(desdeB, hastaB), productos: filasB }}
          dimensiones={dimensiones}
          cargando={cargandoDatos}
        />
        <p className={estilos.nota}>
          Top {filtros.topN} de cada {textoDesglose(niveles) || 'grupo'}. La temporada B se mide en el mismo tramo del calendario, desplazado los años que la separan de A.
          Los importes suman solo los productos de cada ranking.
        </p>
      </div>
    </SgiRetailShell>
  );
}

function Aviso({ titulo, mensaje }: { titulo: string; mensaje: string }) {
  return (
    <div className={estilos.error} role="alert">
      <strong>{titulo}</strong>
      <span>{mensaje}</span>
    </div>
  );
}
