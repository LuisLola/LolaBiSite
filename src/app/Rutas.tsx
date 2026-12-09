import { Navigate, Route, Routes } from 'react-router-dom';
import { useAcceso } from '../hooks/useAcceso';
import { Layout } from '../layout/Layout';
import { AccesosPage } from '../pages/Admin/AccesosPage';
import { AdminPage } from '../pages/Admin/AdminPage';
import { PantallaEnVivoPage } from '../pages/Admin/Pantallas/PantallaEnVivoPage';
import { PantallasPage } from '../pages/Admin/Pantallas/PantallasPage';
import { DepartamentoPage } from '../pages/Departamento/DepartamentoPage';
import { HubPage } from '../pages/Hub/HubPage';
import { DesempenoVentasPage } from '../ReportsPBI/SgiRetail/DesempenoVentas/DesempenoVentasPage';
import { CatalogoTemporadaPage } from '../ReportsPBI/SgiRetail/CatalogoTemporada/CatalogoTemporadaPage';
import { MovilRetailPage } from '../ReportsPBI/SgiRetail/MovilRetail/MovilRetailPage';
import { AnalisisB2BPage } from '../ReportsPBI/B2B/Analisis/AnalisisB2BPage';
import { RankingProductosB2BPage } from '../ReportsPBI/B2B/RankingProductos/RankingProductosB2BPage';
import { MotivosB2BPage } from '../ReportsPBI/B2B/Motivos/MotivosB2BPage';
import { FacturadoAbiertoB2BPage } from '../ReportsPBI/B2B/Documentos/FacturadoAbiertoB2BPage';
import { PlanServicioPage } from '../ReportsPBI/B2B/PlanServicio/PlanServicioPage';
import { SeguimientoTransportesPage } from '../ReportsPBI/Transport/Seguimiento/SeguimientoTransportesPage';
import { TiemposServicioPage } from '../ReportsPBI/Transport/Tiempos/TiemposServicioPage';
import { TransportistasPage } from '../ReportsPBI/Transport/Transportistas/TransportistasPage';
import { PedidosCompraPage } from '../ReportsPBI/Compras/PedidosCompraPage';
import { EntradasCompraPage } from '../ReportsPBI/Compras/EntradasCompraPage';
import { CuentaResultadosPage } from '../ReportsPBI/Finanzas/CuentaResultadosPage';
import { BalancePage } from '../ReportsPBI/Finanzas/BalancePage';
import { MargenesPage } from '../ReportsPBI/Finanzas/MargenesPage';
import { StockRedPage } from '../ReportsPBI/Stock/Red/StockRedPage';
import { StockTiendasPage } from '../ReportsPBI/Stock/Tiendas/StockTiendasPage';
import { StockCentralesPage } from '../ReportsPBI/Stock/Centrales/StockCentralesPage';
import { Retail360Page } from '../ReportsPBI/Vista360/Retail360Page';
import { B2B360Page } from '../ReportsPBI/Vista360/B2B360Page';
import { ComitePage } from '../ReportsPBI/Comite/ComitePage';
import { RegistroVisitasReact } from '../catalogo/visitasReact';
import { useConfiguracion } from './configuracion';

export function Rutas() {
  const { mostrarAdministracion } = useConfiguracion();
  const { esAdministrador, cargando } = useAcceso();
  // Administracion solo para quien la tiene concedida. Mientras se resuelve la
  // identidad no se decide nada, para no expulsar a un administrador.
  const admin = mostrarAdministracion && (cargando || esAdministrador);

  return (
    <>
    <RegistroVisitasReact />
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HubPage />} />
        <Route path="/departamento/:slug" element={<DepartamentoPage />} />
        <Route path="/admin" element={admin ? <AdminPage /> : <Navigate to="/" replace />} />
        <Route path="/admin/accesos" element={admin ? <AccesosPage /> : <Navigate to="/" replace />} />
        <Route path="/admin/pantallas" element={admin ? <PantallasPage /> : <Navigate to="/" replace />} />
      </Route>
      {/* La pantalla de la oficina en vivo (Raspberry): sin cromo, a pantalla completa. */}
      <Route path="/pantalla" element={<PantallaEnVivoPage />} />
      <Route path="/desempeno-ventas" element={<DesempenoVentasPage />} />
      <Route path="/catalogo-temporada" element={<CatalogoTemporadaPage />} />
      {/* Comparar temporadas es ahora un modo del ranking de productos. */}
      <Route path="/comparacion-temporadas" element={<Navigate to="/catalogo-temporada?modo=comparar" replace />} />
      <Route path="/retail-movil" element={<MovilRetailPage />} />
      <Route path="/b2b/ranking-productos" element={<RankingProductosB2BPage />} />
      <Route path="/b2b/analisis-temporada" element={<AnalisisB2BPage key="temporada" vista="temporada" tipo="analisis" />} />
      <Route path="/b2b/servicio" element={<AnalisisB2BPage key="servicio" vista="servicio" tipo="servicio" />} />
      <Route path="/b2b/prevision-mes" element={<AnalisisB2BPage key="prevision" vista="prevision" tipo="prevision" />} />
      {/* «Incidencias y devoluciones» la cubre ya Cancelaciones y devoluciones. */}
      <Route path="/b2b/incidencias" element={<Navigate to="/b2b/cancelaciones-devoluciones" replace />} />
      <Route path="/b2b/cancelaciones-devoluciones" element={<MotivosB2BPage />} />
      <Route path="/b2b/facturado-abierto" element={<FacturadoAbiertoB2BPage />} />
      <Route path="/b2b/plan-servicio" element={<PlanServicioPage />} />
      {/* Plan de material: ahora es la lectura «Por material» del plan de servicio. */}
      <Route path="/b2b/plan-material" element={<Navigate to="/b2b/plan-servicio?vista=material" replace />} />
      <Route path="/logistica/transportes" element={<SeguimientoTransportesPage />} />
      <Route path="/logistica/tiempos" element={<TiemposServicioPage />} />
      <Route path="/logistica/transportistas" element={<TransportistasPage />} />
      <Route path="/compras/pedidos" element={<PedidosCompraPage />} />
      <Route path="/compras/entradas" element={<EntradasCompraPage />} />
      <Route path="/compras" element={<Navigate to="/compras/pedidos" replace />} />
      <Route path="/finanzas/resultados" element={<CuentaResultadosPage />} />
      <Route path="/finanzas/balance" element={<BalancePage />} />
      <Route path="/finanzas/margenes" element={<MargenesPage />} />
      <Route path="/finanzas" element={<Navigate to="/finanzas/resultados" replace />} />
      <Route path="/stock/red" element={<StockRedPage />} />
      <Route path="/stock/tiendas" element={<StockTiendasPage />} />
      <Route path="/stock/centrales/retail" element={<StockCentralesPage perfil="retail" />} />
      <Route path="/stock/centrales/b2b" element={<StockCentralesPage perfil="b2b" />} />
      <Route path="/stock/centrales/logistica" element={<StockCentralesPage perfil="logistica" />} />
      <Route path="/stock" element={<Navigate to="/stock/red" replace />} />
      {/* Vista 360: la abre el buscador de la cabecera de Retail y de B2B. */}
      <Route path="/retail/360" element={<Retail360Page />} />
      <Route path="/b2b/360" element={<B2B360Page />} />
      <Route path="/comite" element={<ComitePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
