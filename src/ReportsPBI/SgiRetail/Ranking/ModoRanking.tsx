/*
 * El conmutador de los rankings de producto (Retail y B2B): un ranking único
 * de una temporada, o dos temporadas lado a lado en el mismo tramo del año.
 * El modo va en la URL (?modo=comparar) para poder enlazarlo.
 */
import { ArrowLeftRight, ListOrdered } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import estilos from './ModoRanking.module.css';

export type ModoRanking = 'unico' | 'comparar';

export function useModoRanking(): [ModoRanking, (modo: ModoRanking) => void] {
  const [params, setParams] = useSearchParams();
  const modo: ModoRanking = params.get('modo') === 'comparar' ? 'comparar' : 'unico';
  const cambiar = (nuevo: ModoRanking) => {
    const p = new URLSearchParams(params);
    if (nuevo === 'comparar') p.set('modo', 'comparar');
    else p.delete('modo');
    setParams(p, { replace: true });
  };
  return [modo, cambiar];
}

export function SelectorModoRanking() {
  const [modo, cambiar] = useModoRanking();
  return (
    <div className={estilos.selector} role="group" aria-label="Tipo de ranking">
      <button type="button" aria-pressed={modo === 'unico'} className={modo === 'unico' ? estilos.activo : ''} onClick={() => cambiar('unico')}>
        <ListOrdered size={15} aria-hidden="true" /> Ranking único
      </button>
      <button type="button" aria-pressed={modo === 'comparar'} className={modo === 'comparar' ? estilos.activo : ''} onClick={() => cambiar('comparar')}>
        <ArrowLeftRight size={15} aria-hidden="true" /> Comparar temporadas
      </button>
    </div>
  );
}
