/**
 * useAuftragAnnehmenFlow — the plumbing of the flow « Reparaturauftrag annehmen », generated from the plan.
 *
 * Writes `kunden` (only when the person fills it): asks `kunde_vorname`, `kunde_nachname`, `telefon`, `email`.
Writes `fahrraeder` (only when the person fills it): asks `kunde`, `marke`, `typ`, `rahmennummer`; links `kunde` ← the created `kunden`.
Writes `reparaturauftraege`: asks `fahrrad`, `problembeschreibung`, `kostenvoranschlag`; sets `annahmedatum`, `status` itself; links `fahrrad` ← the created `fahrraeder`.
 * The hook OWNS: the form(s) with exactly these fields and the plan's required
 * ingredients, one record search per picked field (columns and filter from
 * the plan), and the submit plan with its fixed and derived values. A page
 * that only calls `flow.submit.run()` cannot write a field the plan does not
 * know — there is no way to spell it.
 *
 * YOU decide what a person notices, through the options:
 *   steps     which wizard step asks which field (default: one step per pick,
 *             then one for the typed fields, then "Prüfen" = step 4)
 *   items     how a search hit is displayed per pick (title, subtitle, status …)
 *   initial   prefills for typed fields
 *   messages  the sentence for an empty required field, per field
 *
 *   const flow = useAuftragAnnehmenFlow({
 *     steps: { kunde: 1, fahrrad: 2, kunde_vorname: 3, kunde_nachname: 3, telefon: 3, email: 3, marke: 3, typ: 3, rahmennummer: 3, problembeschreibung: 3, kostenvoranschlag: 3 },
 *     items: { kunde: r => ({ id: r.id, title: fieldText(r, 'kunde_vorname') }) },
 *   });
 *   <IntentWizardShell forms={flow.forms} draftKey={flow.draftKey} …>
 *     <EntitySelectStep {...flow.picks.kunde.select} {...flow.pick('kunde')} />
 *     <EntitySelectStep {...flow.picks.fahrrad.select} {...flow.pick('fahrrad')} />
 *     <Bound form={flow.forms.kunden} name="kunde_vorname" />
 *     <Bound form={flow.forms.kunden} name="kunde_nachname" />
 *     <Bound form={flow.forms.kunden} name="telefon" />
 *     <Bound form={flow.forms.kunden} name="email" />
 *     <Bound form={flow.forms.fahrraeder} name="marke" />
 *     <Bound form={flow.forms.fahrraeder} name="typ" />
 *     <Bound form={flow.forms.fahrraeder} name="rahmennummer" />
 *     <Bound form={flow.forms.reparaturauftraege} name="problembeschreibung" />
 *     <Bound form={flow.forms.reparaturauftraege} name="kostenvoranschlag" />
 *     <StepNav onNext={() => flow.validateStep(n)} />
 *     {!flow.submit.done && <SummaryStep forms={flow.formList} submit={flow.submit} />}
 *     {flow.submit.result && <SuccessStep result={flow.submit.result} forms={flow.formList} submit={flow.submit} />}
 *   </IntentWizardShell>
 */
import { useEffect, useRef, useState } from 'react';
import { readJourneyExtra, writeJourneyExtra } from '@/lib/journey/draft';
import { DOOR_PARENTS, nounOne } from '@/config/plan';
import { syncDoorsAfterWrite } from '@/lib/publicDoors';
import {
  useStepForm, useJourneySubmit, useRecordSearch,
  fieldText, fieldLookup, fieldLookups, fieldNumber, fieldDate, fieldRef,
  todayIso, nowIso, isEmptyValue, policyFixedValue, withPickPolicy, usePolicyVersion, refFilter, combineFilters,  type StepForm, type JourneyRecord, type RefContext, type SelectItemLike, type FormValues, type PlanStep, type PlanContext, type SummaryItem,} from '@/lib/journey';
import { servicePort } from '@/services/journeyPort';
import { readOnly } from '@/lib/journey/port';
import { pickHint, whereSentence, type PickWhere } from '@/lib/journey/policy';
import { labelOf, optionsOf, type EntityKey } from '@/lib/journey/rules';
import { entityLabel } from '@/lib/journey/rules';

export type AuftragAnnehmenFieldKey = 'email' | 'fahrrad' | 'kostenvoranschlag' | 'kunde' | 'kunde_nachname' | 'kunde_vorname' | 'marke' | 'problembeschreibung' | 'rahmennummer' | 'telefon' | 'typ';

export interface AuftragAnnehmenForms {
  kunden: StepForm<'kunden'>;
  fahrraeder: StepForm<'fahrraeder'>;
  reparaturauftraege: StepForm<'reparaturauftraege'>;
}

// Alias so the option generics stay readable.
type Key = AuftragAnnehmenFieldKey;

export interface AuftragAnnehmenFlowOptions {
  /** field → wizard step that asks it; drives „Ändern“ links and answer chips. */
  steps?: Partial<Record<Key, number>>;
  initial?: Partial<Record<Key, unknown>>;
  messages?: Partial<Record<Key, string>>;
  /** How a search hit reads — the card's title/subtitle/status per pick. */
  items?: {
    kunde?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
    fahrrad?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
  };
  /** A page-side narrowing per pick, on top of the plan's filter (J-3): the
   *  questions of the picked event, the open ones — `r => fieldRef(r, 'veranstaltung') === eventId`. */
  where?: {
    kunde?: (record: JourneyRecord) => boolean;
    fahrrad?: (record: JourneyRecord) => boolean;
  };
  /** The plan's checks BEFORE the write (custom-block spec, step 2: they had no way into the send — the page may
   *  not call useJourneySubmit next to its hook): fresh reads, the sentence that refuses, or null. */
  check?: (ctx: PlanContext) => Promise<string | null | undefined> | string | null | undefined;
}

const DEFAULT_STEPS: Record<string, number> = {"email": 3, "fahrrad": 2, "kostenvoranschlag": 3, "kunde": 1, "kunde_nachname": 3, "kunde_vorname": 3, "marke": 3, "problembeschreibung": 3, "rahmennummer": 3, "telefon": 3, "typ": 3};
/** The door a page of this flow reads through — one stable object, no write on it. */
const flowReadPort = readOnly(servicePort);

export const AUFTRAGANNEHMEN_REVIEW_STEP = 4;

function fromPick<T>(pick: { recordOf(id: string): JourneyRecord | undefined }, form: StepForm, field: string, read: (r: JourneyRecord) => T): T | undefined {
  const id = form.get(field);
  const rec = typeof id === 'string' && id ? pick.recordOf(id) : undefined;
  return rec ? read(rec) : undefined;
}
// local calendar day — the ISO-string of a Date is UTC and flips the date in the evening (J-7)
function isoDaysFromToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Returns T, not Partial<T>: a Record's index signature is already "maybe
// absent", and Partial<Record<string, string>> does not assign to the
// Record<string, string> useStepForm wants (tsc, live 23.09.2026 — eight
// errors, one per hook, caught only in the sandbox build).
function only<T extends Record<string, unknown>>(obj: T | undefined, keys: string[]): T | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out as T;
}

function hasValues(form: StepForm): boolean {
  return form.keys.some(k => !isEmptyValue(form.values[k]));
}

export function useAuftragAnnehmenFlow(options: AuftragAnnehmenFlowOptions = {}) {
  const steps = { ...DEFAULT_STEPS, ...(options.steps ?? {}) } as Record<string, number>;
  const kunden = useStepForm('kunden', {
    fields: ["kunde_vorname", "kunde_nachname", "telefon", "email"],
    steps: only(steps, ["kunde_vorname", "kunde_nachname", "telefon", "email"]) as Record<string, number>,
    initial: only(options.initial as FormValues | undefined, ["kunde_vorname", "kunde_nachname", "telefon", "email"]),
    messages: only(options.messages as Record<string, string> | undefined, ["kunde_vorname", "kunde_nachname", "telefon", "email"]),
  });
  const fahrraeder = useStepForm('fahrraeder', {
    fields: ["kunde", "marke", "typ", "rahmennummer"],
    steps: only(steps, ["kunde", "marke", "typ", "rahmennummer"]) as Record<string, number>,
    initial: only(options.initial as FormValues | undefined, ["kunde", "marke", "typ", "rahmennummer"]),
    messages: only(options.messages as Record<string, string> | undefined, ["kunde", "marke", "typ", "rahmennummer"]),
  });
  const reparaturauftraege = useStepForm('reparaturauftraege', {
    fields: ["fahrrad", "problembeschreibung", "kostenvoranschlag"],
    steps: only(steps, ["fahrrad", "problembeschreibung", "kostenvoranschlag"]) as Record<string, number>,
    initial: only(options.initial as FormValues | undefined, ["fahrrad", "problembeschreibung", "kostenvoranschlag"]),
    messages: only(options.messages as Record<string, string> | undefined, ["fahrrad", "problembeschreibung", "kostenvoranschlag"]),
  });
  const forms: AuftragAnnehmenForms = { kunden, fahrraeder, reparaturauftraege };
  // the editor of a list is not a record of its own: the review and the success
  // page read the entries (PlanStep.review), never the half-filled editor
  const formList: StepForm[] = [kunden, fahrraeder, reparaturauftraege];
  // The owner's rules after the build (intent-policies.json): a fixed value
  // for a field this flow sets itself, a narrower or wider pick — read at
  // render time, so a change works on the running application.
  usePolicyVersion();
  // a pick that belongs to another pick's record (A9): server filter + its client twin
  const dependsOn = (dep: unknown, field: string) => (typeof dep === 'string' && /^[a-f0-9]{24}$/i.test(dep) ? refFilter(field, dep) : undefined);
  const dependsWhere = (r: JourneyRecord, field: string, dep: unknown) => typeof dep !== 'string' || dep === '' || fieldRef(r, field) === dep;
  const searches = {
    kunde: useRecordSearch(servicePort, 'kunden', withPickPolicy('kunde', {
      searchFields: ["kunde_vorname", "kunde_nachname", "telefon"] as never,
      where: options.where?.kunde,
      toItem: options.items?.kunde as never,
      claim: 'fahrraeder.kunde',
    })),
    fahrrad: useRecordSearch(servicePort, 'fahrraeder', withPickPolicy('fahrrad', {
      searchFields: ["marke", "typ", "rahmennummer"] as never,
      // only the fahrraeder of the kunde picked before
      filter: combineFilters(undefined, dependsOn(fahrraeder.get("kunde"), 'kunde')),
      where: (r: JourneyRecord) => (true) && dependsWhere(r, 'kunde', fahrraeder.get("kunde")) && (options.where?.fahrrad?.(r) ?? true),
      toItem: options.items?.fahrrad as never,
      claim: 'reparaturauftraege.fahrrad',
    })),
  };
  // Whether a pick offers „Neu anlegen“ is the plan's call: off for the record
  // this flow changes, for multi picks, for a catalogue entity and for an
  // entity with its own flow. The page spreads `.select` and writes no `create=`.
  // what the person sees under the search field: the rule that narrows the
  // pick (the owner's, else the plan's) — and the link that changes it
  const hintFor = (key: string, entity: EntityKey, planned: PickWhere | null) => pickHint(key, planned,
    w => whereSentence(w, f => labelOf(entity, f), (f, v) => optionsOf(entity, f).find(o => o.key === String(v))?.label ?? String(v)),
    `#/verwaltung/anwendung?line=intent:auftrag-annehmen:read:${entity}`);
  // a fixed value the flow sets itself, as a review row with the link that changes it
  const setting = (entity: EntityKey, field: string, value: unknown): SummaryItem => ({
    key: `setting:${entity}.${field}`, label: labelOf(entity, field),
    value: optionsOf(entity, field).find(o => o.key === String(value))?.label ?? String(value ?? ''),
    href: `#/verwaltung/anwendung?line=intent:auftrag-annehmen:write:${entity}.${field}`,
  });
  const picks = {
    kunde: { ...searches.kunde, select: { ...searches.kunde.select, create: false as boolean, hint: hintFor('kunde', 'kunden', null as PickWhere | null) } },
    fahrrad: { ...searches.fahrrad, select: { ...searches.fahrrad.select, create: false as boolean, hint: hintFor('fahrrad', 'fahrraeder', null as PickWhere | null) } },
  };

  const kundenFilled = hasValues(kunden);
  const fahrraederFilled = hasValues(fahrraeder);
  const plan: PlanStep[] = [
    ...(kundenFilled ? [{
      key: 'kunden', entity: 'kunden', form: kunden, label: nounOne('kunden', entityLabel('kunden')),    } as PlanStep] : []),
    ...(fahrraederFilled ? [{
      key: 'fahrraeder', entity: 'fahrraeder', form: fahrraeder, label: nounOne('fahrraeder', entityLabel('fahrraeder')),      needs: [kundenFilled ? 'kunden' : null].filter((x): x is string => !!x),
      link: { ...(kundenFilled ? { kunde: 'kunden' } : {}) },
    } as PlanStep] : []),
    {
      key: 'reparaturauftraege', entity: 'reparaturauftraege', form: reparaturauftraege, label: nounOne('reparaturauftraege', entityLabel('reparaturauftraege')), primary: true,      needs: [fahrraederFilled ? 'fahrraeder' : null].filter((x): x is string => !!x),
      link: { ...(fahrraederFilled ? { fahrrad: 'fahrraeder' } : {}) },

      values: (): FormValues => ({
        annahmedatum: policyFixedValue('reparaturauftraege', 'annahmedatum') ?? todayIso(),
        status: policyFixedValue('reparaturauftraege', 'status') ?? "angenommen",
      }),

      // the review shows what this step sets itself — changeable on „Deine Anwendung“, not here
      settings: () => [setting('reparaturauftraege', 'status', policyFixedValue('reparaturauftraege', 'status') ?? "angenommen")],
    },
  ];

  const submit = useJourneySubmit(servicePort, plan, { draftKey: 'auftrag-annehmen', ...(options.check ? { check: options.check } : {}), onSuccess: (r) => {
    // EF-51: a created or changed parent record keeps its pair of doors in step (made, closed, reopened)
    for (const [k, rec] of Object.entries(r.records)) {
      const ent = plan.find(s => s.key === k)?.entity;
      if (ent && Object.values(DOOR_PARENTS).some(d => d.entity === ent)) void syncDoorsAfterWrite(ent, rec.id, rec.fields);
    }
  } });

  // A typed field the plan prefills from the picked record (`user:from_pick`),
  // still the person's to change: filled once, only while empty (PV-12)
  const prefillFrom = (pickKey: string, rec: JourneyRecord) => {
    void pickKey; void rec;
  };

  // Opened with `?<field>=<value>` for a field this flow asks — a dashboard
  // link that pre-picks the event, a form that hands the question on (J-2):
  // a typed field takes the value while it is empty (a draft wins), a pick
  // loads the record, takes it into the pick and selects it WITH its name.
  // `initial` with a bare record id gets its name the same way.
  const [linkedParams] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] ?? ''));
  useEffect(() => {
    let on = true;
    const coerce = (form: StepForm, key: string, raw: string): unknown => {
      const kind = form.rules[key]?.kind;
      if (kind === 'number') { const n = Number(raw); return Number.isFinite(n) ? n : raw; }
      if (kind === 'bool') return raw === 'true' || raw === '1' || raw === 'ja';
      return raw;
    };
    { const v = linkedParams.get('kunde_vorname'); if (v !== null && isEmptyValue(kunden.get('kunde_vorname'))) (kunden.set as (k: string, v: unknown) => void)('kunde_vorname', coerce(kunden, 'kunde_vorname', v)); }
    { const v = linkedParams.get('kunde_nachname'); if (v !== null && isEmptyValue(kunden.get('kunde_nachname'))) (kunden.set as (k: string, v: unknown) => void)('kunde_nachname', coerce(kunden, 'kunde_nachname', v)); }
    { const v = linkedParams.get('telefon'); if (v !== null && isEmptyValue(kunden.get('telefon'))) (kunden.set as (k: string, v: unknown) => void)('telefon', coerce(kunden, 'telefon', v)); }
    { const v = linkedParams.get('email'); if (v !== null && isEmptyValue(kunden.get('email'))) (kunden.set as (k: string, v: unknown) => void)('email', coerce(kunden, 'email', v)); }
    { const v = linkedParams.get('marke'); if (v !== null && isEmptyValue(fahrraeder.get('marke'))) (fahrraeder.set as (k: string, v: unknown) => void)('marke', coerce(fahrraeder, 'marke', v)); }
    { const v = linkedParams.get('typ'); if (v !== null && isEmptyValue(fahrraeder.get('typ'))) (fahrraeder.set as (k: string, v: unknown) => void)('typ', coerce(fahrraeder, 'typ', v)); }
    { const v = linkedParams.get('rahmennummer'); if (v !== null && isEmptyValue(fahrraeder.get('rahmennummer'))) (fahrraeder.set as (k: string, v: unknown) => void)('rahmennummer', coerce(fahrraeder, 'rahmennummer', v)); }
    { const v = linkedParams.get('problembeschreibung'); if (v !== null && isEmptyValue(reparaturauftraege.get('problembeschreibung'))) (reparaturauftraege.set as (k: string, v: unknown) => void)('problembeschreibung', coerce(reparaturauftraege, 'problembeschreibung', v)); }
    { const v = linkedParams.get('kostenvoranschlag'); if (v !== null && isEmptyValue(reparaturauftraege.get('kostenvoranschlag'))) (reparaturauftraege.set as (k: string, v: unknown) => void)('kostenvoranschlag', coerce(reparaturauftraege, 'kostenvoranschlag', v)); }
    {
      const cur = forms.fahrraeder.get('kunde');
      const fromLink = linkedParams.get('kunde');
      const unnamed = typeof cur === 'string' && cur !== '' && !forms.fahrraeder.labels[cur] ? cur : null;
      const id = fromLink && isEmptyValue(cur) ? fromLink : unnamed;
      if (id) void servicePort.get('kunden', id).then(rec => {
        if (!on || !rec) return;
        picks.kunde.adopt(rec);
        const name = picks.kunde.labelOf(rec.id) ?? rec.id;
        (forms.fahrraeder.set as (k: string, v: unknown, l?: string) => void)('kunde', rec.id, name);
        prefillFrom('kunde', rec);
      }).catch(() => undefined);
    }
    {
      const cur = forms.reparaturauftraege.get('fahrrad');
      const fromLink = linkedParams.get('fahrrad');
      const unnamed = typeof cur === 'string' && cur !== '' && !forms.reparaturauftraege.labels[cur] ? cur : null;
      const id = fromLink && isEmptyValue(cur) ? fromLink : unnamed;
      if (id) void servicePort.get('fahrraeder', id).then(rec => {
        if (!on || !rec) return;
        picks.fahrrad.adopt(rec);
        const name = picks.fahrrad.labelOf(rec.id) ?? rec.id;
        (forms.reparaturauftraege.set as (k: string, v: unknown, l?: string) => void)('fahrrad', rec.id, name);
        prefillFrom('fahrrad', rec);
      }).catch(() => undefined);
    }
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, []);

  /** Props for a single-record pick step: {...flow.picks.x.select} {...flow.pick('x')} */
  const pick = (field: AuftragAnnehmenFieldKey) => {
    const owner = formList.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined; recordOf?(id: string): JourneyRecord | undefined }>)[field];
    return {
      selectedId: (typeof owner.get(field) === 'string' ? (owner.get(field) as string) : null) || null,
      // `field as never` collapsed the conditional SetArgs<E, never> to never and
      // no argument was assignable any more (tsc, live 23.09.2026); widen `set`
      // itself instead — the label stays a required third argument.
      onSelect: (id: string) => {
        (owner.set as (k: string, v: unknown, l?: string) => void)(field, id, search?.labelOf(id));
        const rec = search?.recordOf?.(id);
        if (rec) prefillFrom(field, rec);
      },
    };
  };
  /** Props for a multi-record pick step: {...flow.picks.x.select} {...flow.pickMany('x')} */
  const pickMany = (field: AuftragAnnehmenFieldKey) => {
    const owner = formList.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined }>)[field];
    return owner.records(field, id => search?.labelOf(id));
  };
  /** Validate every field the wizard asks in step `n` — for StepNav.onNext. */
  const validateStep = (n: number): boolean =>
    formList.every(f => f.validate(f.keys.filter(k => steps[k] === n)));
  const reset = () => { submit.reset(); formList.forEach(f => f.reset()); };

  return {
    slug: 'auftrag-annehmen' as const,
    draftKey: 'auftrag-annehmen' as const,    entity: 'reparaturauftraege' as const,
    form: reparaturauftraege,
    forms, formList, picks, submit, steps,    reviewStep: AUFTRAGANNEHMEN_REVIEW_STEP,
    pick, pickMany, validateStep, reset,    // the door the hook reads through — for what it does not own: availability
    // (useOccupancy(flow.port, …)), a count (useRecordCount(flow.port, …)). A page
    // importing servicePort next to the hook fails gate 3 (fewo 05.10.2026: the
    // gate taught useOccupancy(servicePort, …) and forbade servicePort at once)
    // READ ONLY (list, count, get): the hook's submit plan is the one way this flow
    // writes — `flow.port.create` / `.update` do not exist, in the type or at runtime.
    port: flowReadPort,
  };
}

export type AuftragAnnehmenFlow = ReturnType<typeof useAuftragAnnehmenFlow>;
