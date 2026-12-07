// Auto-generated. Per-entity form-enhancements config for "Reparaturaufträge".
// Written by the backend form polish (app/services/form_polish.py) from the
// generator's manifest; scripts/parse-formulas.mjs expands the formula strings.
// Schema: see ./types.ts.

import type { FormEnhancements } from './types';

export const formEnhancements: FormEnhancements = {
  fieldOrder: ["fahrrad", {"row": ["annahmedatum", "status"], "cols": "1fr 1fr"}, {"row": ["kostenvoranschlag", "endpreis"], "cols": "1fr 1fr"}, "problembeschreibung"],
  defaults: {
    'annahmedatum': { kind: 'today' },
    'status': { kind: 'lookup', key: 'angenommen', label: 'Angenommen' },
  },
  computed: {},
};

export const computedDeps: Record<string, string[]> = {};
export const computedApplookupRefs: Record<string, {lookupKey: string}[]> = {};
