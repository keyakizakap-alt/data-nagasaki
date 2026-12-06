export interface PopulationMeta {
  years: number[];
  r65Years: number[];
  stride: number;
  count: number;
  totals: Record<string, number>;
  inhabited2020: number;
  vanishBy2050: number;
  vanishBy2070: number;
  municipalities: Record<string, { pop2020: number; pop2050: number; pop2070: number; meshes: number }>;
}

export interface Route {
  route: string;
  operator: string;
  from: string;
  to: string;
  trips: number;
  kinds: string[];
  minutes: number | null;
  pts: [number, number][];
}

export interface GeoData {
  municipalities: { code: string; index: number; name: string; label: [number, number]; px: number }[];
  coastlineKm: number;
  routes: Route[];
  ports: { id: string; island: string; name: string; p: [number, number] }[];
  terrainStats: Record<string, number | string>;
}

export interface CensusMuni {
  code: string;
  name: string;
  pop2025: number;
  pop2020: number;
  change: number;
  changeRate: number;
  area: number;
  density: number;
  r65: number;
  meanAge: number;
}

export interface CensusData {
  series: { year: number; total: number; r65: number | null }[];
  peak: { year: number; total: number };
  prefecture2025: CensusMuni;
  municipalities: CensusMuni[];
}

export interface Species {
  path: string[];
  name: string;
  tons: number | null;
  national: number | null;
  share: number | null;
  rank: number | null;
}

export interface FisheriesData {
  year: number;
  totalTons: number;
  nationalTons: number;
  species: Species[];
  series: { year: number; tons: number }[];
}
