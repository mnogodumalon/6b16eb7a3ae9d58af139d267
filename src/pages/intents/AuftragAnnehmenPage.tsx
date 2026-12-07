/**
 * Reparaturauftrag annehmen — 4-Schritt-Wizard.
 * Steps: 1) Kunde wählen oder neu anlegen → 2) Fahrrad wählen oder neu anlegen → 3) Problem beschreiben → 4) Prüfen & anlegen.
 * Reads: kunden, fahrraeder. Writes: kunden (nur bei neuem Kunden), fahrraeder (nur bei neuem Fahrrad), reparaturauftraege (Status „Angenommen“, Annahmedatum heute).
 * Composes: IntentWizardShell, EntitySelectStep, ChoiceGroup, Bound, StepNav, SummaryStep, SuccessStep.
 */
import { useState } from 'react';
import { format } from 'date-fns';
import { IntentWizardShell, WizardStep } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { ChoiceGroup } from '@/components/blocks/ChoiceGroup';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { fieldText, fieldRef, isEmptyValue } from '@/lib/journey';
import type { StepForm } from '@/lib/journey';
import { useAuftragAnnehmenFlow } from '@/lib/journey/flows/AuftragAnnehmen';
import { tx } from '@/i18n';

// a pick is taken back by writing an empty id
const clearPick = (form: StepForm, key: string) => (form.set as (k: string, v: unknown, l?: string) => void)(key, '', '');

export default function AuftragAnnehmenPage() {
  const [step, setStep] = useState(1);
  const [kundeId, setKundeId] = useState<string | null>(null);
  const [kundeNew, setKundeNew] = useState<boolean | null>(null);
  const [fahrradNew, setFahrradNew] = useState<boolean | null>(null);

  const flow = useAuftragAnnehmenFlow({
    steps: {
      kunde: 1, kunde_vorname: 1, kunde_nachname: 1, telefon: 1, email: 1,
      fahrrad: 2, marke: 2, typ: 2, rahmennummer: 2,
      problembeschreibung: 3, kostenvoranschlag: 3,
    },
    items: {
      kunde: r => ({
        id: r.id,
        title: `${fieldText(r, 'kunde_vorname')} ${fieldText(r, 'kunde_nachname')}`.trim(),
        subtitle: fieldText(r, 'telefon'),
      }),
      fahrrad: r => ({
        id: r.id,
        title: fieldText(r, 'marke'),
        subtitle: [fieldText(r, 'typ'), fieldText(r, 'rahmennummer')].filter(Boolean).join(' · '),
      }),
    },
    where: {
      fahrrad: r => !kundeId || fieldRef(r, 'kunde') === kundeId,
    },
  });

  const kunden = flow.forms.kunden;
  const fahrraeder = flow.forms.fahrraeder;
  const auftrag = flow.forms.reparaturauftraege;

  const typedCustomer = kunden.keys.some(k => !isEmptyValue(kunden.values[k]));
  const typedBike = ['marke', 'typ', 'rahmennummer'].some(k => !isEmptyValue(fahrraeder.values[k]));
  const kundeIsNew = kundeNew ?? typedCustomer;
  const fahrradIsNew = kundeIsNew || (fahrradNew ?? typedBike);

  const kundePick = flow.pick('kunde');
  const fahrradPick = flow.pick('fahrrad');

  const chooseKundeMode = (neu: boolean) => {
    setKundeNew(neu);
    if (neu) {
      clearPick(fahrraeder, 'kunde');
      setKundeId(null);
      setFahrradNew(true);
      clearPick(auftrag, 'fahrrad');
    } else {
      kunden.reset();
    }
  };

  const chooseFahrradMode = (neu: boolean) => {
    setFahrradNew(neu);
    if (neu) {
      clearPick(auftrag, 'fahrrad');
    } else {
      ['marke', 'typ', 'rahmennummer'].forEach(k => fahrraeder.set(k, ''));
    }
  };

  const modeOptions = (a: string, b: string) => [
    { key: 'existing', label: a },
    { key: 'new', label: b },
  ];

  return (
    <IntentWizardShell
      title={tx('Reparaturauftrag annehmen')}
      currentStep={step}
      onStepChange={setStep}
      forms={flow.formList}
      draftKey={flow.draftKey}
      intro={{
        description: tx('Kunde und Fahrrad erfassen und den Auftrag als „Angenommen“ anlegen.'),
        needs: [tx('Name oder Telefonnummer des Kunden'), tx('Marke des Fahrrads'), tx('Beschreibung des Problems')],
      }}
    >
      <WizardStep label={tx('Kunde')} description={tx('Wähle einen bestehenden Kunden oder lege einen neuen an.')}>
        <div className="space-y-4">
          <ChoiceGroup
            id="kunde-modus"
            value={kundeIsNew ? 'new' : 'existing'}
            onChange={k => k && chooseKundeMode(k === 'new')}
            options={modeOptions(tx('Bestehender Kunde'), tx('Neuer Kunde'))}
          />
          {kundeIsNew ? (
            <div className="space-y-4">
              <Bound form={kunden} name="kunde_vorname" />
              <Bound form={kunden} name="kunde_nachname" />
              <Bound form={kunden} name="telefon" />
              <Bound form={kunden} name="email" />
              <StepNav
                hideBack
                onNext={() => kunden.validate(['kunde_vorname', 'kunde_nachname', 'telefon', 'email'])}
                nextStepLabel={tx('Fahrrad')}
              />
            </div>
          ) : (
            <EntitySelectStep
              {...flow.picks.kunde.select}
              {...kundePick}
              onSelect={id => { kundePick.onSelect(id); setKundeId(id); }}
              avatar="initials"
              searchPlaceholder={tx('Name oder Telefon …')}
            />
          )}
        </div>
      </WizardStep>

      <WizardStep label={tx('Fahrrad')} description={tx('Welches Fahrrad kommt in die Werkstatt?')}>
        <div className="space-y-4">
          {kundeIsNew ? (
            <p className="text-sm text-muted-foreground">
              {tx('Für einen neuen Kunden legst du das Fahrrad neu an.')}
            </p>
          ) : (
            <ChoiceGroup
              id="fahrrad-modus"
              value={fahrradIsNew ? 'new' : 'existing'}
              onChange={k => k && chooseFahrradMode(k === 'new')}
              options={modeOptions(tx('Bestehendes Fahrrad'), tx('Neues Fahrrad'))}
            />
          )}
          {!kundeIsNew && !fahrraeder.get('kunde') ? (
            <StepNav onBack={() => setStep(1)} nextDisabled>
              {tx('Dieser Schritt braucht die Auswahl aus Schritt 1.')}
            </StepNav>
          ) : fahrradIsNew ? (
            <div className="space-y-4">
              <Bound form={fahrraeder} name="marke" />
              <Bound form={fahrraeder} name="typ" />
              <Bound form={fahrraeder} name="rahmennummer" />
              <StepNav
                onBack={() => setStep(1)}
                onNext={() => fahrraeder.validate(['marke', 'typ', 'rahmennummer'])}
                nextStepLabel={tx('Problem')}
              />
            </div>
          ) : (
            <EntitySelectStep
              {...flow.picks.fahrrad.select}
              {...fahrradPick}
              avatar="none"
              searchPlaceholder={tx('Marke, Typ oder Rahmennummer …')}
              emptyText={tx('Zu diesem Kunden ist noch kein Fahrrad erfasst — wähle „Neues Fahrrad“.')}
            />
          )}
        </div>
      </WizardStep>

      <WizardStep label={tx('Problem')} description={tx('Beschreibe das Problem und trage optional einen Kostenvoranschlag ein.')}>
        <div className="space-y-4">
          <Bound form={auftrag} name="problembeschreibung" rows={4} />
          <p className="text-sm text-muted-foreground">
            {tx`Annahmedatum: heute, ${format(new Date(), 'dd.MM.yyyy')}`}
          </p>
          <Bound form={auftrag} name="kostenvoranschlag" hint={tx('In Euro, z. B. 80')} />
          <StepNav
            onBack={() => setStep(2)}
            onNext={() => flow.validateStep(3)}
            nextStepLabel={tx('Prüfen')}
          />
        </div>
      </WizardStep>

      <WizardStep label={tx('Prüfen')}>
        {!flow.submit.done && (
          <SummaryStep
            forms={flow.formList}
            submit={flow.submit}
            items={[{ key: 'annahmedatum', label: tx('Annahmedatum'), value: format(new Date(), 'dd.MM.yyyy') }]}
            whatHappensNext={tx('Der Auftrag wird mit Status „Angenommen“ angelegt. Den Endpreis trägst du beim Fertigmelden ein.')}
          />
        )}
      </WizardStep>

      {flow.submit.result && (
        <SuccessStep
          result={flow.submit.result}
          forms={flow.formList}
          submit={flow.submit}
          title={tx('Auftrag angenommen')}
          next={[
            { label: tx('Auftrag fertigmelden'), href: '#/intents/auftrag-fertigmelden' },
            { label: tx('Zum Dashboard'), href: '#/' },
          ]}
        />
      )}
    </IntentWizardShell>
  );
}
