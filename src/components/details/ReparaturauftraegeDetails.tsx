import type { Reparaturauftraege, Fahrraeder } from '@/types/app';
import { APP_IDS } from '@/types/app';
import { extractRecordId } from '@/services/livingAppsService';
import {
  RecordSection, RecordField, RecordRelation, RecordAttachments,
} from '@/components/widgets/RecordView';
import { t, appLabel, fieldLabel } from '@/i18n';
import { usePermissions } from '@/lib/permissions';
import { displayNameOf } from '@/lib/journey/rules';

export interface ReparaturauftraegeDetailsProps {
  /** Der Record — enriched oder roh; alle Felder werden hier gerendert. */
  record: Reparaturauftraege;
  /** N:1-Ziel „Fahrraeder": volle Liste (Hook-Array) — der Block löst Name + Schlüsselfelder selbst auf. */
  fahrraederList: Fahrraeder[];
  /** Klick auf die Fahrraeder-Relation → overlay.push auf dessen Detail. */
  onOpenFahrraeder?: (record: Fahrraeder) => void;
}

export function ReparaturauftraegeDetails({
  record,
  fahrraederList,
  onOpenFahrraeder,
}: ReparaturauftraegeDetailsProps) {
  // attachments are a write to this record — read-only without the platform right
  const perms = usePermissions();
  const fahrradTarget = fahrraederList.find(r => r.record_id === extractRecordId(record.fields.fahrrad));
  return (
    <>
      <RecordSection title={t('details')} cols={2}>
        <RecordField label={fieldLabel('reparaturauftraege', 'problembeschreibung')} value={record.fields.problembeschreibung} format="longtext" className="md:col-span-2" />
        <RecordField label={fieldLabel('reparaturauftraege', 'annahmedatum')} value={record.fields.annahmedatum} format="date" />
        <RecordField label={fieldLabel('reparaturauftraege', 'status')} value={record.fields.status} format="pill" />
        <RecordField label={fieldLabel('reparaturauftraege', 'kostenvoranschlag')} value={record.fields.kostenvoranschlag} format="text" />
        <RecordField label={fieldLabel('reparaturauftraege', 'endpreis')} value={record.fields.endpreis} format="text" />
      </RecordSection>

      {/* N:1 — verknüpfte Records: IMMER klickbar, nie eine Text-Sackgasse. */}
      <RecordSection title={t('relations')} cols={1}>
        <RecordRelation
          label={fieldLabel('reparaturauftraege', 'fahrrad')}
          name={fahrradTarget ? (displayNameOf('fahrraeder', fahrradTarget.fields as Record<string, unknown>) || '—') : '—'}
          meta={[fahrradTarget?.fields.typ, fahrradTarget?.fields.rahmennummer].filter(Boolean).join(' · ') || undefined}
          onClick={fahrradTarget && onOpenFahrraeder ? () => onOpenFahrraeder!(fahrradTarget!) : undefined}
        />
      </RecordSection>

      <RecordAttachments appId={APP_IDS.REPARATURAUFTRAEGE} recordId={record.record_id} readOnly={!perms.canWrite('reparaturauftraege')} />
    </>
  );
}
