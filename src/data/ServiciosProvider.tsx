import { createContext, useContext, type ReactNode } from 'react';
import type { DepartamentoRepository } from './DepartamentoRepository';
import type { PanelRepository } from './PanelRepository';
import type { ProveedorIdentidad } from './identidad/ProveedorIdentidad';
import type { ConexionSgiRetail } from '../ReportsPBI/SgiRetail/sgiretailDashboard';

/**
 * Las piezas que cambian entre fases. Quien las elige es el arranque:
 * src/main.tsx en local y el web part de SPFx en la intranet. Ningún
 * componente pregunta nunca dónde está corriendo.
 */
export interface ServiciosPortal {
  paneles: PanelRepository;
  departamentos: DepartamentoRepository;
  identidad: ProveedorIdentidad;
  /**
   * API de los informes de SgiRetail. Sin ella (Vite), se usa
   * VITE_API_SGIRETAIL sin token. En SPFx la inyecta el web part con
   * AadHttpClient, que pone el token de Entra que exige Easy Auth.
   */
  sgiretail?: ConexionSgiRetail;
}

const Contexto = createContext<ServiciosPortal | null>(null);

export function ServiciosProvider({
  servicios,
  children,
}: {
  servicios: ServiciosPortal;
  children: ReactNode;
}) {
  return <Contexto.Provider value={servicios}>{children}</Contexto.Provider>;
}

export function useServicios(): ServiciosPortal {
  const servicios = useContext(Contexto);
  if (!servicios) throw new Error('Falta <ServiciosProvider> por encima de este componente');
  return servicios;
}

export function useRepositorio(): PanelRepository {
  return useServicios().paneles;
}

/** Las areas del organigrama, o undefined si el origen no las tiene. */
export function useAreas(): PanelRepository['getAreas'] {
  const repositorio = useServicios().paneles;
  return repositorio.getAreas ? repositorio.getAreas.bind(repositorio) : undefined;
}

export function useRepositorioDepartamentos(): DepartamentoRepository {
  return useServicios().departamentos;
}

export function useIdentidad(): ProveedorIdentidad {
  return useServicios().identidad;
}
