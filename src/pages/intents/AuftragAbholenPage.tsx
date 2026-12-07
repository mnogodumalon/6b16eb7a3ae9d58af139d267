/**
 * Abholung festhalten — 3-Schritt-Wizard.
 * Steps: 1) Fertigen Auftrag wählen → 2) Endpreis prüfen → 3) Prüfen & auf „Abgeholt“ setzen.
 * Reads: reparaturauftraege (nur Status fertig). Writes: reparaturauftraege (endpreis, status = abgeholt) via useAuftragAbholenFlow.
 * Composes: IntentWizardShell, EntitySelectStep, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldLookup, fieldNumber } from '@/lib/journey';
import { useAuftragAbholenFlow } from '@/lib/journey/flows/AuftragAbholen';
import { tx } from '@/i18n';

export default function AuftragAbholenPage() {
  const [step, setStep] = useState(1);
  const flow = useAuftragAbholenFlow({
    steps: { reparaturauftraege: 1, endpreis: 2 },
    where: { reparaturauftraege: r => fieldLookup(r, 'status')?.key === 'fertig' },
    items: {
      reparaturauftraege: (r, ctx) => {
        const preis = fieldNumber(r, 'endpreis');
        return {
          id: r.id,
          title: fieldText(r, 'problembeschreibung'),
          subtitle: [ctx.ref('fahrrad'), preis != null ? `${preis} €` : null].filter(Boolean).join(' · '),
        };
      },
    },
  });

  return (
    <IntentWizardShell
      title={tx('Abholung festhalten')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Ein fertiges Rad als abgeholt markieren und den Endpreis bestätigen.'),
        needs: [tx('Ein Auftrag mit Status „Fertig“')],
      }}
    >
      <WizardStep label={tx('Auftrag')} description={tx('Welches fertige Rad holt der Kunde ab?')}>
        <EntitySelectStep
          {...flow.picks.reparaturauftraege.select}
          {...flow.pick('reparaturauftraege')}
          searchPlaceholder={tx('Problem suchen …')}
          emptyText={tx('Kein Auftrag ist fertig gemeldet. Melde ihn zuerst als fertig.')}
        />
      </WizardStep>
      <WizardStep label={tx('Endpreis')} description={tx('Prüfe den Endpreis oder korrigiere ihn.')} needs={['reparaturauftraege']}>
        <div className="space-y-4">
          <Bound form={flow.forms.reparaturauftraege} name="endpreis" />
          <StepNav
            onBack={() => setStep(1)}
            onNext={() => flow.validateStep(2)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>
      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'status', label: tx('Neuer Status'), value: tx('Abgeholt') }]}
            whatHappensNext={tx('Der Auftrag gilt danach als abgeholt und ist abgeschlossen.')}
          />
        )}
      </WizardStep>
      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          next={[
            { label: tx('Reparaturauftrag annehmen'), href: '#/intents/auftrag-annehmen' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
