/* Iconos del catálogo por nombre: el catálogo guarda el nombre, no el componente. */
import {
  Boxes,
  CalendarCheck,
  CalendarClock,
  CalendarRange,
  ClipboardList,
  Container,
  GitCompare,
  Landmark,
  LayoutGrid,
  Medal,
  PackageCheck,
  PackageOpen,
  Percent,
  PieChart,
  Presentation,
  ReceiptText,
  Scale,
  Shirt,
  Smartphone,
  Store,
  Timer,
  TrendingUp,
  Truck,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';

const ICONOS: Record<string, LucideIcon> = {
  Boxes,
  CalendarCheck,
  CalendarClock,
  CalendarRange,
  ClipboardList,
  Container,
  GitCompare,
  Landmark,
  Medal,
  PackageCheck,
  PackageOpen,
  Percent,
  PieChart,
  Presentation,
  ReceiptText,
  Scale,
  Shirt,
  Smartphone,
  Store,
  Timer,
  TrendingUp,
  Truck,
  Warehouse,
};

export function iconoDe(nombre: string): LucideIcon {
  return ICONOS[nombre] ?? LayoutGrid;
}

export function existeIcono(nombre: string): boolean {
  return nombre in ICONOS;
}
