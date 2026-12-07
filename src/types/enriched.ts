import type { Fahrraeder, Reparaturauftraege } from './app';

export type EnrichedFahrraeder = Fahrraeder & {
  kundeName: string;
};

export type EnrichedReparaturauftraege = Reparaturauftraege & {
  fahrradName: string;
};
