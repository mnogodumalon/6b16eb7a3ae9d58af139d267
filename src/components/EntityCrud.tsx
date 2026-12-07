/**
 * EntityCrud — pre-generated CRUD + overlay plumbing for the dashboard.
 * Compose it; NEVER re-roll dialog state, submit handlers, an overlay stack
 * or a RecordOverlayHost in the page — this file owns all of it.
 *
 * API at a glance:
 *   const data = useDashboardData();
 *   const crud = useEntityCrud(data, {
 *     // optional — the ONE semantic slot on the overlay: the record's next
 *     // workflow step. Return undefined for types without one.
 *     footer: (top) => top.type === 'kunden'
 *       ? { label: …, onClick: () => … }
 *       : undefined,
 *   });
 *
 *   `top.type` is the SAME camelCase key as `crud.<entity>` — one spelling
 *   per entity, everywhere in this API.
 *   …
 *   crud.kunden.openCreate({ …defaults })   // create dialog, prefilled — defaults are
 *                                       // shape-tolerant: bare lookup keys / record ids are fine
 *   crud.kunden.openEdit(record)            // edit dialog (recordId + defaults wired)
 *   crud.kunden.openDetail(record)          // record overlay — pass the RAW record,
 *                                       // enrichment is resolved inside
 *   crud.overlay                         // RecordOverlayStack<OverlayItem> for drills:
 *                                       // push / pop / replace / close
 *   crud.enriched.kunden              // the display-ready array for EVERY entity —
 *                                       // Enriched* where relations exist, the raw array
 *                                       // otherwise. Reuse these; never call enrich*()
 *                                       // in the page, and never guess which entity has
 *                                       // one: they all do.
 *   {crud.surfaces}                      // render ONCE at the end of the page JSX:
 *                                       // all entity dialogs + the overlay host
 *
 * Built in (do NOT re-implement): optimistic update + Rückgängig counter-write
 * on edit, fetchAll-on-error, edit-from-overlay, and per-entity overlay bodies
 * (RecordHeader + <{Entity}Details> with every relation reachable and the
 * contextual "+" prefilled; list-field back-references additionally get a
 * "choose existing" picker that links an EXISTING record — built in, do not
 * re-roll). Drag writes (onEventDrop/onCardMove) stay YOURS:
 * optimistic setter first, PATCH in background, undoToast with counter-write.
 *
 * Overlay content per entity (the host renders these — you never compose
 * Details blocks yourself):
 *   kunden: kunde_vorname, kunde_nachname, telefon, email  ·  ← fahrraeder (list + contextual +)
 *   fahrraeder: kunde, marke, typ, rahmennummer  ·  → kunden · ← reparaturauftraege (list + contextual +)
 *   reparaturauftraege: fahrrad, problembeschreibung, annahmedatum, status, kostenvoranschlag, endpreis  ·  → fahrraeder
 */
import { useState, useMemo, type ReactNode } from 'react';
import type { Kunden, Fahrraeder, Reparaturauftraege } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { LivingAppsService, createRecordUrl } from '@/services/livingAppsService';
import { enrichFahrraeder, enrichReparaturauftraege } from '@/lib/enrich';
import type { EnrichedFahrraeder, EnrichedReparaturauftraege } from '@/types/enriched';
import { useDashboardData } from '@/hooks/useDashboardData';
import {
  useRecordOverlayStack, RecordOverlayHost, RecordHeader,
  type RecordOverlayStack,
} from '@/components/widgets/RecordView';
import { KundenDialog, type KundenDialogDefaults } from '@/components/dialogs/KundenDialog';
import { KundenDetails } from '@/components/details/KundenDetails';
import { FahrraederDialog, type FahrraederDialogDefaults } from '@/components/dialogs/FahrraederDialog';
import { FahrraederDetails } from '@/components/details/FahrraederDetails';
import { ReparaturauftraegeDialog, type ReparaturauftraegeDialogDefaults } from '@/components/dialogs/ReparaturauftraegeDialog';
import { ReparaturauftraegeDetails } from '@/components/details/ReparaturauftraegeDetails';
import { AI_PHOTO_SCAN, AI_PHOTO_LOCATION } from '@/config/ai-features';
import { t, appLabel } from '@/i18n';
import { undoToast } from '@/lib/polish';
import { usePermissions } from '@/lib/permissions';
import { toast } from 'sonner';
import { syncDoorsAfterWrite } from '@/lib/publicDoors';
import { displayNameOf, displayPart } from '@/lib/journey/rules';
import { formatDate } from '@/lib/formatters';

// The overlay union — one branch per entity, `record` typed the way the data
// flows: Enriched* where enrichment exists, the raw record type otherwise.
// The host resolves enrichment itself; pages pass raw records everywhere.
export type OverlayItem =
  | { type: 'kunden'; record: Kunden }
  | { type: 'fahrraeder'; record: EnrichedFahrraeder }
  | { type: 'reparaturauftraege'; record: EnrichedReparaturauftraege };

/** The useDashboardData() return — pass it in, never re-fetch inside. */
export type EntityCrudData = ReturnType<typeof useDashboardData>;

export interface EntityCrudOptions {
  /** Per-type overlay footer — the record's next workflow step. */
  /** The action may return a sentence — the reason the step was NOT taken; the overlay shows it under the button. */
  footer?: (top: OverlayItem) => ReactNode | { label: ReactNode; onClick: () => void | string | Promise<void | string> } | undefined;
  placement?: 'side' | 'center';
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export interface EntityCrudApi<TRecord, TDefaults> {
  /** Open the create dialog, optionally prefilled (shape-tolerant defaults). */
  openCreate: (defaults?: TDefaults) => void;
  /** Open the edit dialog for a record (recordId + defaults are wired). */
  openEdit: (record: TRecord) => void;
  /** Open the record overlay (raw record is fine — enrichment resolved inside). */
  openDetail: (record: TRecord) => void;
  /** May the signed-in user create/change records of this list? (the
   *  platform's rights — show a „+ Neu“ only when true; openCreate/openEdit
   *  refuse with a notice otherwise). */
  canWrite: boolean;
}

export interface EntityCrud {
  /** The overlay stack for drills: push / pop / replace / close. */
  overlay: RecordOverlayStack<OverlayItem>;
  /** Render ONCE at the end of the page JSX — all dialogs + the overlay host. */
  surfaces: ReactNode;
  kunden: EntityCrudApi<Kunden, KundenDialogDefaults>;
  fahrraeder: EntityCrudApi<Fahrraeder, FahrraederDialogDefaults>;
  reparaturauftraege: EntityCrudApi<Reparaturauftraege, ReparaturauftraegeDialogDefaults>;
  /** The display-ready array per entity: Enriched* where an enrich function
   *  exists, the raw array otherwise. One key per entity so no page has to
   *  know which is which. Reuse these; never re-enrich in the page. */
  enriched: { kunden: Kunden[]; fahrraeder: EnrichedFahrraeder[]; reparaturauftraege: EnrichedReparaturauftraege[] };
}

export function useEntityCrud(data: EntityCrudData, options?: EntityCrudOptions): EntityCrud {
  const overlay = useRecordOverlayStack<OverlayItem>();
  // the platform's rights of the signed-in user (lib/permissions.ts) — unknown = allowed
  const perms = usePermissions();
  const refuse = () => { toast.error(t('perm_denied_title'), { description: t('perm_denied_desc') }); };
  const [kundenDialog, setKundenDialog] = useState<{ defaults?: KundenDialogDefaults; editing?: Kunden } | null>(null);
  const [fahrraederDialog, setFahrraederDialog] = useState<{ defaults?: FahrraederDialogDefaults; editing?: Fahrraeder } | null>(null);
  const [reparaturauftraegeDialog, setReparaturauftraegeDialog] = useState<{ defaults?: ReparaturauftraegeDialogDefaults; editing?: Reparaturauftraege } | null>(null);
  const enrichedFahrraeder = useMemo(() => enrichFahrraeder(data.fahrraeder, { kundenMap: data.kundenMap }), [data.fahrraeder, data.kundenMap]);
  const enrichedReparaturauftraege = useMemo(() => enrichReparaturauftraege(data.reparaturauftraege, { fahrraederMap: data.fahrraederMap }), [data.reparaturauftraege, data.fahrraederMap]);

  function detailKunden(record: Kunden, push = false) {
    const item: OverlayItem = { type: 'kunden', record };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitKunden(fields: Kunden['fields']) {
    const editing = kundenDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setKunden(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateKundenEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('kunden')} — ${t('crud_updated')}`, async () => {
        data.setKunden(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateKundenEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('kunden', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createKundenEntry(fields);
      undoToast(`${appLabel('kunden')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('kunden', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  function detailFahrraeder(record: Fahrraeder, push = false) {
    const rec = enrichedFahrraeder.find(r => r.record_id === record.record_id);
    if (!rec) return;
    const item: OverlayItem = { type: 'fahrraeder', record: rec };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitFahrraeder(fields: Fahrraeder['fields']) {
    const editing = fahrraederDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setFahrraeder(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateFahrraederEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('fahrraeder')} — ${t('crud_updated')}`, async () => {
        data.setFahrraeder(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateFahrraederEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('fahrraeder', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createFahrraederEntry(fields);
      undoToast(`${appLabel('fahrraeder')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('fahrraeder', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  function detailReparaturauftraege(record: Reparaturauftraege, push = false) {
    const rec = enrichedReparaturauftraege.find(r => r.record_id === record.record_id);
    if (!rec) return;
    const item: OverlayItem = { type: 'reparaturauftraege', record: rec };
    if (push) overlay.push(item); else overlay.replace(item);
  }

  async function submitReparaturauftraege(fields: Reparaturauftraege['fields']) {
    const editing = reparaturauftraegeDialog?.editing;
    if (editing) {
      const prev = editing;
      data.setReparaturauftraege(list => list.map(r => (r.record_id === editing.record_id ? { ...r, fields } : r)));
      try {
        await LivingAppsService.updateReparaturauftraegeEntry(editing.record_id, fields);
      } catch (err) {
        data.fetchAll();
        throw err;
      }
      undoToast(`${appLabel('reparaturauftraege')} — ${t('crud_updated')}`, async () => {
        data.setReparaturauftraege(list => list.map(r => (r.record_id === prev.record_id ? prev : r)));
        try { await LivingAppsService.updateReparaturauftraegeEntry(prev.record_id, prev.fields); } catch { data.fetchAll(); }
      });
      void syncDoorsAfterWrite('reparaturauftraege', editing.record_id, fields as Record<string, unknown>);
    } else {
      const made = await LivingAppsService.createReparaturauftraegeEntry(fields);
      undoToast(`${appLabel('reparaturauftraege')} — ${t('crud_created')}`);
      // EF-51: a new parent record gets its pair of doors right away (the record's own link)
      const madeId = (made as { id?: string; record_id?: string } | undefined)?.id ?? (made as { record_id?: string } | undefined)?.record_id;
      if (madeId) void syncDoorsAfterWrite('reparaturauftraege', madeId, fields as Record<string, unknown>).then(r => { if (!r.ok) toast.error(r.message ? `${t('door_failed')}: ${r.message}` : t('door_failed_later')); });
      data.fetchAll();
    }
  }

  const surfaces = (
    <>
      <KundenDialog
        open={kundenDialog !== null}
        onClose={() => setKundenDialog(null)}
        onSubmit={submitKunden}
        defaultValues={kundenDialog?.defaults}
        recordId={kundenDialog?.editing?.record_id}
        enablePhotoScan={AI_PHOTO_SCAN['Kunden']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Kunden']}
      />
      <FahrraederDialog
        open={fahrraederDialog !== null}
        onClose={() => setFahrraederDialog(null)}
        onSubmit={submitFahrraeder}
        defaultValues={fahrraederDialog?.defaults}
        recordId={fahrraederDialog?.editing?.record_id}
        kundenList={data.kunden}
        enablePhotoScan={AI_PHOTO_SCAN['Fahrraeder']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Fahrraeder']}
      />
      <ReparaturauftraegeDialog
        open={reparaturauftraegeDialog !== null}
        onClose={() => setReparaturauftraegeDialog(null)}
        onSubmit={submitReparaturauftraege}
        defaultValues={reparaturauftraegeDialog?.defaults}
        recordId={reparaturauftraegeDialog?.editing?.record_id}
        fahrraederList={data.fahrraeder}
        enablePhotoScan={AI_PHOTO_SCAN['Reparaturauftraege']}
        enablePhotoLocation={AI_PHOTO_LOCATION['Reparaturauftraege']}
      />
      <RecordOverlayHost
        overlay={overlay}
        placement={options?.placement}
        size={options?.size}
        footer={options?.footer}
        render={(top) => {
          if (top.type === 'kunden') {
            return (
              <>
                <RecordHeader title={displayNameOf('kunden', top.record.fields as Record<string, unknown>) || appLabel('kunden')} subtitle={undefined} />
                <KundenDetails
                  record={top.record}
                  fahrraederList={data.fahrraeder}
                  onOpenFahrraeder={(r) => detailFahrraeder(r, true)}
                  onAddFahrraeder={perms.canWrite('fahrraeder') ? () => setFahrraederDialog({ defaults: { kunde: createRecordUrl(APP_IDS.KUNDEN, top.record.record_id) } }) : undefined}
                />
              </>
            );
          }
          if (top.type === 'fahrraeder') {
            return (
              <>
                <RecordHeader title={displayNameOf('fahrraeder', top.record.fields as Record<string, unknown>) || appLabel('fahrraeder')} subtitle={undefined} />
                <FahrraederDetails
                  record={top.record}
                  kundenList={data.kunden}
                  onOpenKunden={(r) => detailKunden(r, true)}
                  reparaturauftraegeList={data.reparaturauftraege}
                  onOpenReparaturauftraege={(r) => detailReparaturauftraege(r, true)}
                  onAddReparaturauftraege={perms.canWrite('reparaturauftraege') ? () => setReparaturauftraegeDialog({ defaults: { fahrrad: createRecordUrl(APP_IDS.FAHRRAEDER, top.record.record_id) } }) : undefined}
                />
              </>
            );
          }
          if (top.type === 'reparaturauftraege') {
            return (
              <>
                <RecordHeader title={displayNameOf('reparaturauftraege', top.record.fields as Record<string, unknown>) || appLabel('reparaturauftraege')} subtitle={top.record.fields.annahmedatum ? formatDate(top.record.fields.annahmedatum) : undefined} />
                <ReparaturauftraegeDetails
                  record={top.record}
                  fahrraederList={data.fahrraeder}
                  onOpenFahrraeder={(r) => detailFahrraeder(r, true)}
                />
              </>
            );
          }
          return null;
        }}
        canEdit={(top) => {
          if (top.type === 'kunden') return perms.canWrite('kunden');
          if (top.type === 'fahrraeder') return perms.canWrite('fahrraeder');
          if (top.type === 'reparaturauftraege') return perms.canWrite('reparaturauftraege');
          return true;
        }}
        onEdit={(top) => {
          overlay.close();
          if (top.type === 'kunden') setKundenDialog({ editing: top.record, defaults: top.record.fields });
          if (top.type === 'fahrraeder') setFahrraederDialog({ editing: top.record, defaults: top.record.fields });
          if (top.type === 'reparaturauftraege') setReparaturauftraegeDialog({ editing: top.record, defaults: top.record.fields });
        }}
      />
    </>
  );

  return {
    overlay,
    surfaces,
    kunden: {
      openCreate: (defaults?: KundenDialogDefaults) => (perms.canWrite('kunden') ? setKundenDialog({ defaults }) : refuse()),
      openEdit: (record: Kunden) => (perms.canWrite('kunden') ? setKundenDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Kunden) => detailKunden(record, false),
      canWrite: perms.canWrite('kunden'),
    },
    fahrraeder: {
      openCreate: (defaults?: FahrraederDialogDefaults) => (perms.canWrite('fahrraeder') ? setFahrraederDialog({ defaults }) : refuse()),
      openEdit: (record: Fahrraeder) => (perms.canWrite('fahrraeder') ? setFahrraederDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Fahrraeder) => detailFahrraeder(record, false),
      canWrite: perms.canWrite('fahrraeder'),
    },
    reparaturauftraege: {
      openCreate: (defaults?: ReparaturauftraegeDialogDefaults) => (perms.canWrite('reparaturauftraege') ? setReparaturauftraegeDialog({ defaults }) : refuse()),
      openEdit: (record: Reparaturauftraege) => (perms.canWrite('reparaturauftraege') ? setReparaturauftraegeDialog({ editing: record, defaults: record.fields }) : refuse()),
      openDetail: (record: Reparaturauftraege) => detailReparaturauftraege(record, false),
      canWrite: perms.canWrite('reparaturauftraege'),
    },
    enriched: { kunden: data.kunden, fahrraeder: enrichedFahrraeder, reparaturauftraege: enrichedReparaturauftraege },
  };
}
