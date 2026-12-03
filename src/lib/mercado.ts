/**
 * Datos estáticos del mercadillo: mesas, mitades (A/B) y turnos.
 *
 * El plano se dibuja en un SVG de 1118 × 691. Las coordenadas de aquí son las
 * del propio SVG (x → derecha, y → abajo). Leaflet las convierte con
 * `lat = ALTO - y`, porque CRS.Simple tiene el eje Y hacia arriba.
 */

export const PLAN_WIDTH = 1118;
export const PLAN_HEIGHT = 691;

/** Zona útil del plano (deja fuera los márgenes blancos del SVG). */
export const PLAN_CONTENT: [number, number, number, number] = [0, 70, 1078, 600];

export type Period = "manana" | "tarde";
export type Side = "A" | "B";

export const PERIODS: Record<
  Period,
  { label: string; short: string; boundary: string }
> = {
  manana: { label: "Mañana", short: "Mañana", boundary: "hasta las 15:00" },
  tarde: { label: "Tarde", short: "Tarde", boundary: "desde las 15:00" },
};

export const PERIOD_ORDER: Period[] = ["manana", "tarde"];

export interface SpotDef {
  id: string;
  mesa: number;
  side: Side;
  /** Rectángulo de la mitad de la mesa (x, y, ancho, alto). */
  rect?: [number, number, number, number];
  /** Polígono para la mesa diagonal (mesa 6). */
  polygon?: Array<[number, number]>;
  /** Centro del punto de color, fuera de la mesa. */
  dot: [number, number];
}

export interface TableDef {
  mesa: number;
  spots: SpotDef[];
}

function horizontal(mesa: number, x: number, y: number, w: number, h: number, dotY: number): SpotDef[] {
  return [
    {
      id: `${mesa}A`,
      mesa,
      side: "A",
      rect: [x, y, w / 2, h],
      dot: [x + 18, dotY],
    },
    {
      id: `${mesa}B`,
      mesa,
      side: "B",
      rect: [x + w / 2, y, w / 2, h],
      dot: [x + w - 18, dotY],
    },
  ];
}

function vertical(mesa: number, x: number, y: number, w: number, h: number, dotX: number): SpotDef[] {
  return [
    {
      id: `${mesa}A`,
      mesa,
      side: "A",
      rect: [x, y, w, h / 2],
      dot: [dotX, y + 16],
    },
    {
      id: `${mesa}B`,
      mesa,
      side: "B",
      rect: [x, y + h / 2, w, h / 2],
      dot: [dotX, y + h - 16],
    },
  ];
}

const mesa6: SpotDef[] = [
  {
    id: "6A",
    mesa: 6,
    side: "A",
    polygon: [
      [208.75, 294.9],
      [168.6, 324.1],
      [189.0, 352.2],
      [229.2, 323.0],
    ],
    dot: [216, 340],
  },
  {
    id: "6B",
    mesa: 6,
    side: "B",
    polygon: [
      [269.4, 293.8],
      [248.9, 265.7],
      [208.75, 294.9],
      [229.2, 323.0],
    ],
    dot: [252, 315],
  },
];

export const TABLES: TableDef[] = [
  { mesa: 1, spots: horizontal(1, 197.1, 121.2, 99.3, 34.8, 108) },
  { mesa: 2, spots: vertical(2, 17.6, 243.4, 34.8, 99.3, 8) },
  { mesa: 3, spots: vertical(3, 17.6, 439.9, 34.8, 99.3, 8) },
  { mesa: 4, spots: horizontal(4, 58.0, 543.9, 99.3, 34.8, 590) },
  { mesa: 5, spots: vertical(5, 171.9, 363.0, 34.7, 99.3, 215) },
  { mesa: 6, spots: mesa6 },
  { mesa: 7, spots: horizontal(7, 269.8, 259.7, 99.3, 34.8, 302) },
  { mesa: 8, spots: horizontal(8, 412.0, 259.7, 99.3, 34.8, 302) },
  { mesa: 9, spots: vertical(9, 599.2, 167.3, 34.7, 99.4, 590) },
  { mesa: 10, spots: vertical(10, 599.2, 266.7, 34.7, 99.3, 590) },
  { mesa: 11, spots: vertical(11, 599.2, 366.0, 34.7, 99.3, 590) },
  { mesa: 12, spots: horizontal(12, 633.9, 465.3, 99.4, 34.8, 513) },
  { mesa: 13, spots: vertical(13, 787.9, 165.8, 34.8, 99.3, 776) },
  { mesa: 14, spots: vertical(14, 787.9, 265.1, 34.8, 99.3, 776) },
  { mesa: 15, spots: vertical(15, 787.9, 364.4, 34.8, 99.3, 776) },
];

export const SPOTS: SpotDef[] = TABLES.flatMap((table) => table.spots);
export const SPOT_IDS = new Set(SPOTS.map((spot) => spot.id));
export const TABLE_BY_MESA = new Map(TABLES.map((table) => [table.mesa, table]));

export interface Booking {
  spotId: string;
  period: Period;
  userId: string;
  name: string;
  username: string;
  picture?: string;
  perchero?: boolean;
  createdAt?: string;
}

export interface Me {
  sub: string;
  name: string;
  username: string;
  nua: string;
  picture: string;
}

export type SpotStatus = "free" | "manana" | "tarde" | "ocupado";

export interface SpotView {
  status: SpotStatus;
  color: string;
  label: string;
  /** Turnos libres para cualquiera. */
  free: Set<Period>;
  /** Turnos del usuario actual. */
  mine: Set<Period>;
  /** Turnos ocupados por otra persona. */
  taken: Set<Period>;
}

export const STATUS_COLOR: Record<SpotStatus, string> = {
  free: "#36e452",
  manana: "#3cadff",
  tarde: "#bacefb",
  ocupado: "#fe3d46",
};

export const STATUS_LABEL: Record<SpotStatus, string> = {
  free: "Disponible",
  manana: "Disponible hasta las 15:00",
  tarde: "Disponible desde las 15:00",
  ocupado: "Ocupada",
};

/**
 * Estado visible de una mitad de mesa.
 *
 * - `mine` son los turnos reservados por el usuario actual.
 * - El color refleja lo que queda libre para los demás (o para él mismo).
 */
export function spotView(spotId: string, bookings: Booking[], meId: string): SpotView {
  const free = new Set<Period>(PERIOD_ORDER);
  const mine = new Set<Period>();
  const taken = new Set<Period>();

  for (const booking of bookings) {
    if (booking.spotId !== spotId) continue;
    free.delete(booking.period);
    if (booking.userId === meId) mine.add(booking.period);
    else taken.add(booking.period);
  }

  let status: SpotStatus;
  if (taken.size === 0) status = "free";
  else if (taken.has("manana") && taken.has("tarde")) status = "ocupado";
  else if (taken.has("manana")) status = "tarde";
  else status = "manana";

  return {
    status,
    color: STATUS_COLOR[status],
    label: STATUS_LABEL[status],
    free,
    mine,
    taken,
  };
}

export function tableLabel(mesa: number): string {
  return `Mesa ${mesa}`;
}

export function spotLabel(spotId: string): string {
  return `Mesa ${spotId}`;
}

export function periodLabel(period: Period): string {
  return PERIODS[period].label;
}
