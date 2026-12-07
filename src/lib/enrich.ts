import type { EnrichedFahrraeder, EnrichedReparaturauftraege } from '@/types/enriched';
import type { Fahrraeder, Kunden, Reparaturauftraege } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import { displayPart } from '@/lib/journey/rules';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolveDisplay(url: unknown, map: Map<string, any>, ...fields: string[]): string {
  if (!url) return '';
  const id = extractRecordId(url);
  if (!id) return '';
  const r = map.get(id);
  if (!r) return '';
  return fields.map(f => displayPart(r.fields[f])).filter(Boolean).join(' ').trim();
}

interface FahrraederMaps {
  kundenMap: Map<string, Kunden>;
}

export function enrichFahrraeder(
  fahrraeder: Fahrraeder[],
  maps: FahrraederMaps
): EnrichedFahrraeder[] {
  return fahrraeder.map(r => ({
    ...r,
    kundeName: resolveDisplay(r.fields.kunde, maps.kundenMap, 'kunde_vorname'),
  }));
}

interface ReparaturauftraegeMaps {
  fahrraederMap: Map<string, Fahrraeder>;
}

export function enrichReparaturauftraege(
  reparaturauftraege: Reparaturauftraege[],
  maps: ReparaturauftraegeMaps
): EnrichedReparaturauftraege[] {
  return reparaturauftraege.map(r => ({
    ...r,
    fahrradName: resolveDisplay(r.fields.fahrrad, maps.fahrraederMap, 'marke'),
  }));
}
