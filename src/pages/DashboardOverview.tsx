import { useMemo } from 'react';
import { format } from 'date-fns';
import { IconPhone, IconPlus, IconBike, IconTools, IconClockPlus } from '@tabler/icons-react';
import type { DashboardData } from '@/hooks/useDashboardData';
import { useEntityCrud } from '@/components/EntityCrud';
import { flowActionFor, countOf } from '@/config/plan';
import type { EnrichedReparaturauftraege } from '@/types/enriched';
import { extractRecordId } from '@/services/livingAppsService';
import { formatDate, formatCurrency, lookupKey } from '@/lib/formatters';
import { useClock, gruss, namen } from '@/lib/polish';
import { tx, appLabel, dateFnsLocale } from '@/i18n';
import { DashboardGrid } from '@/components/DashboardGrid';
import { WorkList } from '@/components/WorkList';
import { StatStrip, StatStripItem } from '@/components/StatCard';

export default function DashboardOverview({ data }: { data: DashboardData }) {
  const { kundenMap, fahrraederMap } = data;
  const clock = useClock();
  const crud = useEntityCrud(data, {
    footer: (top) => {
      if (top.type !== 'reparaturauftraege') return undefined;
      const id = top.record.record_id;
      const st = lookupKey(top.record.fields.status);
      const go = st === 'fertig'
        ? flowActionFor('reparaturauftraege', 'status', id, 'abgeholt')
        : st === 'in_arbeit' || st === 'angenommen'
          ? flowActionFor('reparaturauftraege', 'status', id, 'fertig')
          : null;
      if (!go) return undefined;
      return { label: st === 'fertig' ? tx('Abholung festhalten') : tx('Fertigmelden'), onClick: go };
    },
  });
  const auftraege: EnrichedReparaturauftraege[] = crud.enriched.reparaturauftraege;

  const kundeOf = (a: EnrichedReparaturauftraege) => {
    const fid = extractRecordId(a.fields.fahrrad);
    const fahrrad = fid ? fahrraederMap.get(fid) : undefined;
    const kid = fahrrad ? extractRecordId(fahrrad.fields.kunde) : null;
    const kunde = kid ? kundenMap.get(kid) : undefined;
    const name = kunde ? [kunde.fields.kunde_vorname, kunde.fields.kunde_nachname].filter(Boolean).join(' ') : '';
    return { name: name || '—', telefon: kunde?.fields.telefon };
  };

  const { fertig, offen, neu } = useMemo(() => {
    const by = (key: string) => auftraege.filter(a => lookupKey(a.fields.status) === key);
    const date = (a: EnrichedReparaturauftraege) => a.fields.annahmedatum ?? a.createdat ?? '';
    return {
      fertig: by('fertig').sort((a, b) => date(a).localeCompare(date(b))),
      offen: [...by('angenommen'), ...by('in_arbeit')].sort((a, b) => date(a).localeCompare(date(b))),
      neu: [...auftraege].sort((a, b) => date(b).localeCompare(date(a))).slice(0, 8),
    };
  }, [auftraege]);

  const inArbeit = offen.filter(a => lookupKey(a.fields.status) === 'in_arbeit');
  const angenommen = offen.filter(a => lookupKey(a.fields.status) === 'angenommen');
  const wartenSumme = fertig.reduce((s, a) => s + (a.fields.endpreis ?? 0), 0);

  const statusWord = (a: EnrichedReparaturauftraege) => {
    const k = lookupKey(a.fields.status);
    const cls = k === 'fertig' ? 'text-emerald-600' : k === 'in_arbeit' ? 'text-amber-600' : k === 'abgeholt' ? 'text-muted-foreground' : 'text-primary';
    return <span className={`font-medium ${cls}`}>{a.fields.status?.label ?? '—'}</span>;
  };

  const nextAction = (a: EnrichedReparaturauftraege) => {
    const st = lookupKey(a.fields.status);
    if (st === 'angenommen') return { label: tx('In Arbeit setzen'), onClick: () => crud.reparaturauftraege.openEdit(a) };
    if (st === 'in_arbeit') {
      const go = flowActionFor('reparaturauftraege', 'status', a.record_id, 'fertig');
      return go ? { label: tx('Fertigmelden'), onClick: go } : undefined;
    }
    return undefined;
  };

  const open = (id: string) => {
    const r = auftraege.find(x => x.record_id === id);
    if (r) crud.reparaturauftraege.openDetail(r);
  };

  const kundenNamen = namen(fertig.map(a => kundeOf(a).name));
  const context = fertig.length > 0
    ? tx`${kundenNamen} können ihr Rad abholen — ruf kurz an.`
    : offen.length > 0
      ? tx`Noch nichts abholbereit — ${countOf('reparaturauftraege', offen.length, appLabel('reparaturauftraege'))} in der Werkstatt.`
      : tx`Die Werkstatt ist leer — nimm den nächsten Auftrag an.`;

  const annehmen = flowActionFor('reparaturauftraege', 'status', '', 'angenommen');
  void annehmen;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{gruss(clock)}</h1>
          <p className="text-sm text-muted-foreground">
            {format(clock, 'EEEE, d. MMMM', { locale: dateFnsLocale() })} · {context}
          </p>
        </div>
        <a
          href="#/intents/auftrag-annehmen"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground max-sm:w-full max-sm:justify-center"
        >
          <IconPlus size={16} className="shrink-0" />
          {tx('Auftrag annehmen')}
        </a>
      </div>

      <DashboardGrid
        variant="wide"
        kpis={
          <StatStrip>
            <StatStripItem title={tx('Abholbereit')} value={fertig.length} icon={<IconBike size={18} className="text-muted-foreground" />} tone={fertig.length > 0 ? 'success' : 'default'} />
            <StatStripItem title={tx('In Arbeit')} value={inArbeit.length} icon={<IconTools size={18} className="text-muted-foreground" />} />
            <StatStripItem title={tx('Neu angenommen')} value={angenommen.length} icon={<IconClockPlus size={18} className="text-muted-foreground" />} />
            <StatStripItem title={tx('Offen zur Abholung')} value={formatCurrency(wartenSumme)} />
          </StatStrip>
        }
        primary={
          <section className="overflow-hidden rounded-2xl border border-emerald-200 bg-emerald-500/5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 px-4 py-3">
              <h2 className="font-semibold text-emerald-700">{tx('Fertig — wartet auf Abholung')}</h2>
              <span className="text-sm text-emerald-700">{fertig.length}</span>
            </div>
            {fertig.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {tx('Keine fertigen Räder, die auf Abholung warten.')}
              </p>
            ) : (
              <ul className="divide-y divide-emerald-100">
                {fertig.map(a => {
                  const k = kundeOf(a);
                  const abholen = flowActionFor('reparaturauftraege', 'status', a.record_id, 'abgeholt');
                  return (
                    <li key={a.record_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <button type="button" onClick={() => open(a.record_id)} className="min-w-0 flex-1 text-left">
                        <div className="truncate font-medium">{k.name}</div>
                        <div className="truncate text-sm text-muted-foreground">
                          {a.fahrradName} · {tx('angenommen')} {a.fields.annahmedatum ? formatDate(a.fields.annahmedatum) : '—'}
                        </div>
                      </button>
                      {k.telefon ? (
                        <a href={`tel:${k.telefon}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-card px-3 text-sm font-medium border border-border">
                          <IconPhone size={16} className="shrink-0" />
                          {k.telefon}
                        </a>
                      ) : (
                        <span className="text-sm text-muted-foreground">{tx('Keine Telefonnummer')}</span>
                      )}
                      <span className="min-w-16 text-right font-semibold tabular-nums">
                        {a.fields.endpreis != null ? formatCurrency(a.fields.endpreis) : tx('Preis offen')}
                      </span>
                      {abholen ? (
                        <button type="button" onClick={abholen} className="min-h-9 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white max-sm:w-full">
                          {tx('Abholung festhalten')}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        }
        aside={
          <>
            <WorkList
              title={tx('In der Werkstatt')}
              icon={<IconTools size={16} />}
              items={offen.map(a => ({
                id: a.record_id,
                title: kundeOf(a).name,
                secondLine: <>{statusWord(a)}<span className="text-muted-foreground"> · {a.fahrradName}</span></>,
                action: nextAction(a),
              }))}
              onItemClick={open}
              max={6}
              empty={{ text: tx('Keine offenen Aufträge.'), action: crud.reparaturauftraege.canWrite ? { label: tx('Auftrag erfassen'), onClick: () => crud.reparaturauftraege.openCreate({}) } : undefined }}
            />
            <WorkList
              title={tx('Zuletzt angenommen')}
              icon={<IconClockPlus size={16} />}
              items={neu.map(a => ({
                id: a.record_id,
                title: kundeOf(a).name,
                secondLine: <>{statusWord(a)}<span className="text-muted-foreground"> · {a.fields.annahmedatum ? formatDate(a.fields.annahmedatum) : '—'}</span></>,
              }))}
              onItemClick={open}
              max={5}
              empty={{ text: tx('Noch keine Aufträge angenommen.') }}
            />
          </>
        }
      />
      {crud.surfaces}
    </div>
  );
}
