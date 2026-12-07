/**
 * Auftrag fertigmelden — 3-Schritt-Wizard.
 * Steps: 1) Offenen Auftrag wählen → 2) Endpreis eintragen → 3) Prüfen & auf „Fertig“ setzen.
 * Reads: reparaturauftraege (nur angenommen / in Arbeit). Writes: reparaturauftraege (endpreis, status = fertig).
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldLookup, fieldNumber, fieldDate } from '@/lib/journey';
import { useAuftragFertigmeldenFlow } from '@/lib/journey/flows/AuftragFertigmelden';
import { formatCurrency, formatDate } from '@/lib/formatters';
import { tx } from '@/i18n';

export default function AuftragFertigmeldenPage() {
  const [step, setStep] = useState(1);
  const flow = useAuftragFertigmeldenFlow({
    steps: { reparaturauftraege: 1, endpreis: 2 },
    where: {
      reparaturauftraege: r => {
        const key = fieldLookup(r, 'status')?.key;
        return key === 'angenommen' || key === 'in_arbeit';
      },
    },
    items: {
      reparaturauftraege: (r, ctx) => {
        const datum = fieldDate(r, 'annahmedatum');
        const kva = fieldNumber(r, 'kostenvoranschlag');
        return {
          id: r.id,
          title: fieldText(r, 'problembeschreibung'),
          subtitle: [ctx.ref('fahrrad'), datum ? formatDate(datum) : null].filter(Boolean).join(' · '),
          status: fieldLookup(r, 'status') ?? undefined,
          stats: kva != null ? [{ label: tx('Kostenvoranschlag'), value: formatCurrency(kva) }] : undefined,
        };
      },
    },
  });

  const picked = flow.targets?.reparaturauftraege?.record;
  const kva = picked ? fieldNumber(picked, 'kostenvoranschlag') : null;

  return (
    <IntentWizardShell
      title={tx('Auftrag fertigmelden')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Setze einen laufenden Auftrag auf „Fertig“, damit du den Kunden anrufen kannst.'),
        needs: [tx('Den offenen Auftrag'), tx('Den Endpreis')],
      }}
    >
      <WizardStep label={tx('Auftrag')} description={tx('Welcher Auftrag ist fertig? Es sind nur angenommene und laufende Aufträge zu sehen.')}>
        <EntitySelectStep
          {...flow.picks.reparaturauftraege.select}
          {...flow.pick('reparaturauftraege')}
          searchPlaceholder={tx('Problem suchen …')}
          emptyText={tx('Es gibt keinen offenen Auftrag, den du fertigmelden könntest.')}
        />
      </WizardStep>
      <WizardStep label={tx('Endpreis')} description={tx('Was kostet die Reparatur am Ende?')} needs={['reparaturauftraege']}>
        <div className="space-y-4">
          {picked && (
            <div className="rounded-xl border border-border bg-muted p-3 text-sm">
              <p className="font-medium text-foreground">{fieldText(picked, 'problembeschreibung')}</p>
              {kva != null && (
                <p className="text-muted-foreground">{tx`Kostenvoranschlag: ${formatCurrency(kva)}`}</p>
              )}
            </div>
          )}
          <Bound form={flow.forms.reparaturauftraege} name="endpreis" hint={tx('In Euro, z. B. 89,50')} />
          <StepNav onBack={() => setStep(1)} onNext={() => flow.validateStep(2)} nextStepLabel={tx('Prüfen')} />
        </div>
      </WizardStep>
      <WizardStep label={tx('Prüfen')} description={tx('Stimmt alles? Dann setzt du den Auftrag auf „Fertig“.')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Neuer Status'), value: tx('Fertig') }]}
            whatHappensNext={tx('Der Auftrag steht auf „Fertig“ — danach kannst du den Kunden zur Abholung anrufen.')}
          />
        )}
      </WizardStep>
      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          actions={{ copy: false, print: false }}
          whatHappensNext={tx('Ruf den Kunden an. Wenn das Fahrrad abgeholt wird, halte es im nächsten Ablauf fest.')}
          next={[
            { label: tx('Abholung festhalten'), href: '#/intents/auftrag-abholen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
