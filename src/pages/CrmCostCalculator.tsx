import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import AiTierPrices from '@/components/calculator/AiTierPrices';
import AuditPayback from '@/components/calculator/AuditPayback';
import ReportForm from '@/components/scorecard/ReportForm';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CRM_OPTIONS } from '@/lib/crm-automation';
import { CRM_CAPTURE_PATH } from '@/lib/crm-paths';
import { recordFunnelEvent } from '@/lib/funnel-events';
import {
  annualManualCost,
  dollars,
  FORMULA,
  INPUT_LIMITS,
  isValidInput,
  parseInputs,
  REPORT_CONSENT,
  WORKING_WEEKS,
  type CalculatorInputs,
  type NumericInput,
} from '@/lib/roi-calculator';

// Only the file names: the results stay out of this page's bundle.
const HAS_BENCHMARK =
  Object.keys(import.meta.glob('/content/benchmarks/crm-capture-*.json')).length > 0;

const LINK = 'text-primary underline underline-offset-2';

const FIELDS: Array<{ name: NumericInput; label: string; hint: string; error: string }> = [
  {
    name: 'seats',
    label: 'How many people work in the CRM?',
    hint: 'Count paid seats.',
    error: 'Enter a whole number from 1 to 1,000',
  },
  {
    name: 'hours',
    label: 'Hours per rep per week on CRM admin',
    hint: 'Logging calls, typing notes, updating stages. Ask the reps; half hours are fine.',
    error: 'Enter hours in steps of 0.5, from 0.5 to 60',
  },
  {
    name: 'hourlyCost',
    label: 'Loaded cost of a rep per hour, in US dollars',
    hint: 'Pay plus tax and benefits, divided by the hours worked.',
    error: 'Enter whole dollars from 1 to 1,000',
  },
];

type Values = Record<NumericInput | 'crm', string>;

const toInputs = (values: Values) =>
  parseInputs({
    seats: Number(values.seats),
    hours: Number(values.hours),
    hourlyCost: Number(values.hourlyCost),
    crm: values.crm,
  });

const CrmCostCalculator = () => {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  // Kept in the history entry, so Back and a reload bring the result back.
  const [restored] = useState(() =>
    parseInputs((state as { calculator?: unknown } | null)?.calculator)
  );
  const [values, setValues] = useState<Values>({
    seats: restored ? String(restored.seats) : '',
    hours: restored ? String(restored.hours) : '',
    hourlyCost: restored ? String(restored.hourlyCost) : '',
    crm: restored?.crm ?? '',
  });
  const [showErrors, setShowErrors] = useState(false);
  const [result, setResult] = useState<CalculatorInputs | null>(restored);
  const resultRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (result && result !== restored) resultRef.current?.focus();
  }, [result, restored]);

  const invalid = (name: keyof Values) =>
    name === 'crm' ? !values.crm : !isValidInput(name, Number(values[name]));

  const change = (name: keyof Values, value: string) =>
    setValues((current) => ({ ...current, [name]: value }));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const inputs = toInputs(values);
    setShowErrors(!inputs);
    if (!inputs) {
      const first = [...FIELDS.map(({ name }) => name), 'crm' as const].find(invalid);
      document.getElementById(`calculator-${first}`)?.focus();
      return;
    }
    setResult(inputs);
    navigate({ pathname, search }, { replace: true, state: { calculator: inputs } });
    recordFunnelEvent('roi_calculated');
  };

  const annual = result && annualManualCost(result);

  return (
    <div className="min-h-screen flex flex-col">
      <SEO
        title="CRM Automation ROI Calculator: Cost of Manual Entry | Dan Pearson"
        description="Work out what typing into the CRM costs your team a year, next to what HubSpot, Salesforce, Zoho and GoHighLevel charge for their AI tiers. No email needed."
        keywords="CRM automation ROI calculator, cost of manual data entry, CRM admin cost, HubSpot AI pricing, Agentforce pricing"
        url="https://danpearson.net/tools/crm-automation-roi-calculator"
      />
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section max-w-3xl mx-auto space-y-14">
          <div>
            <header className="mb-10 max-w-[68ch]">
              <h1 className="mobile-heading-lg text-foreground mb-4">
                What does manual CRM entry cost you?
              </h1>
              <p className="mobile-body text-muted-foreground">
                Four inputs. You get the yearly cost of CRM admin in seller time, next to what the
                vendor AI tiers would cost for the same seats.
              </p>
              <p className="mt-3 text-base text-muted-foreground">
                It runs in your browser. Nothing you type is sent anywhere unless you ask for the
                email.
              </p>
            </header>

            <form onSubmit={onSubmit} noValidate className="space-y-8">
              {FIELDS.map(({ name, label, hint, error }) => {
                const wrong = showErrors && invalid(name);
                const id = `calculator-${name}`;
                return (
                  <div key={name}>
                    <label htmlFor={id} className="mb-2 block text-base font-semibold">
                      {label}
                    </label>
                    <Input
                      id={id}
                      type="number"
                      inputMode={name === 'hours' ? 'decimal' : 'numeric'}
                      autoComplete="off"
                      {...INPUT_LIMITS[name]}
                      value={values[name]}
                      onChange={(event) => change(name, event.target.value)}
                      aria-invalid={wrong || undefined}
                      aria-describedby={`${id}-hint${wrong ? ` ${id}-error` : ''}`}
                      className="mobile-input max-w-[10rem]"
                    />
                    <p id={`${id}-hint`} className="mt-1 text-sm text-muted-foreground">
                      {hint}
                    </p>
                    {wrong && (
                      <p id={`${id}-error`} className="mt-1 text-sm font-medium text-destructive">
                        {error}
                      </p>
                    )}
                  </div>
                );
              })}

              <div>
                <label htmlFor="calculator-crm" className="mb-2 block text-base font-semibold">
                  Which CRM do you use now?
                </label>
                <select
                  id="calculator-crm"
                  value={values.crm}
                  onChange={(event) => change('crm', event.target.value)}
                  aria-invalid={(showErrors && invalid('crm')) || undefined}
                  aria-describedby={
                    showErrors && invalid('crm') ? 'calculator-crm-error' : undefined
                  }
                  className="mobile-input block w-full sm:max-w-xs rounded-md border border-input bg-background px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
                >
                  <option value="" disabled>
                    Choose one
                  </option>
                  {CRM_OPTIONS.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                {showErrors && invalid('crm') && (
                  <p
                    id="calculator-crm-error"
                    className="mt-1 text-sm font-medium text-destructive"
                  >
                    Choose a CRM
                  </p>
                )}
              </div>

              <Button type="submit" size="lg" className="w-full sm:w-auto text-base">
                Work out the cost
              </Button>
            </form>
          </div>

          {result && annual !== null && (
            <section aria-labelledby="annual-cost" className="max-w-[68ch] space-y-3">
              <h2
                ref={resultRef}
                id="annual-cost"
                tabIndex={-1}
                className="text-2xl sm:text-3xl font-bold text-foreground focus:outline-none"
              >
                {dollars(annual)} a year
              </h2>
              <p className="text-base sm:text-lg leading-relaxed text-foreground">
                That&apos;s your team&apos;s CRM admin in seller time: {result.seats} seats x{' '}
                {result.hours} hours x {WORKING_WEEKS} weeks x {dollars(result.hourlyCost)} an hour.
              </p>
              <p className="text-base leading-relaxed text-muted-foreground">
                Automation turns those hours into free hours. Whether they turn into sales is up to
                how the team uses them.
              </p>
            </section>
          )}

          <AiTierPrices inputs={result} />

          {result && annual !== null && (
            <>
              <AuditPayback annualCost={annual} seats={result.seats} />
              <ReportForm
                key={JSON.stringify(result)}
                endpoint="crm-roi-report"
                request={{ inputs: result }}
                source="calculator"
                heading="Email yourself these figures"
                intro="The yearly cost, your inputs and the vendor prices with their sources. One email, and it doesn't put you on a list."
                consent={REPORT_CONSENT}
              />
            </>
          )}

          <section aria-labelledby="formula" className="max-w-[68ch] space-y-3 text-base">
            <h2 id="formula" className="text-xl sm:text-2xl font-bold text-foreground">
              The formula
            </h2>
            <p className="leading-relaxed text-muted-foreground">{FORMULA}</p>
            <p className="leading-relaxed text-muted-foreground">
              {WORKING_WEEKS} weeks leaves six for holidays and sick days. The answer is only as
              good as the hours you enter, so get them from the reps.
            </p>
            <p>
              <Link to="/news/what-crm-automation-costs" className={LINK}>
                What a whole CRM automation project costs
              </Link>
            </p>
            {HAS_BENCHMARK && (
              <p>
                <Link to={CRM_CAPTURE_PATH} className={LINK}>
                  What the AI tiers logged correctly in a test
                </Link>
              </p>
            )}
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default CrmCostCalculator;
