import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAnalytics } from '@/components/Analytics';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AUDIT_SEAT_BAND, isAuditSeatCount, SERVICE_TIERS } from '@/lib/crm-automation';
import { auditPaybackWeeks, RECOVERY_LIMITS, weeksText } from '@/lib/roi-calculator';

const AUDIT = SERVICE_TIERS[0];

/** How long the time won back takes to cover the audit's fee. */
const AuditPayback = ({ annualCost, seats }: { annualCost: number; seats: number }) => {
  const { trackCTA } = useAnalytics();
  const { pathname } = useLocation();
  const [share, setShare] = useState('25');
  const percent = Number(share);
  const valid =
    Number.isInteger(percent) && percent >= RECOVERY_LIMITS.min && percent <= RECOVERY_LIMITS.max;

  return (
    <section aria-labelledby="audit-payback" className="max-w-[68ch] space-y-4 text-base">
      <h2 id="audit-payback" className="text-xl sm:text-2xl font-bold text-foreground">
        Against the price of an audit
      </h2>
      {isAuditSeatCount(seats) ? (
        <>
          <div>
            <label htmlFor="recovery-share" className="mb-2 block font-semibold">
              Share of that time you expect to win back, in percent
            </label>
            <Input
              id="recovery-share"
              type="number"
              inputMode="numeric"
              {...RECOVERY_LIMITS}
              value={share}
              onChange={(event) => setShare(event.target.value)}
              aria-describedby="recovery-note"
              aria-invalid={!valid || undefined}
              className="mobile-input max-w-[10rem]"
            />
            <p id="recovery-note" className="mt-1 text-sm text-muted-foreground">
              25 is a placeholder and I have no measured figure to put there. Use your own guess.
            </p>
          </div>
          <p role="status" className="leading-relaxed text-foreground">
            {valid
              ? `At ${percent}%, the time won back covers the audit fee (${AUDIT.priceLabel}) in ${weeksText(auditPaybackWeeks(annualCost, percent))}.`
              : 'Enter a whole number from 1 to 100.'}
          </p>
          <p className="leading-relaxed text-muted-foreground">
            The audit gives you findings and a roadmap. The hours come back once something on that
            roadmap is built, and the build is priced separately.
          </p>
          <Button size="lg" asChild className="w-full sm:w-auto text-base">
            <Link
              to="/book-audit?cta=calculator-result"
              state={{ from: pathname }}
              onClick={() => trackCTA('Book an audit', 'Calculator result', '/book-audit')}
            >
              Book an audit
            </Link>
          </Button>
        </>
      ) : (
        <p className="leading-relaxed text-muted-foreground">
          The audit is built for teams of {AUDIT_SEAT_BAND.min} to {AUDIT_SEAT_BAND.max} seats, so I
          haven&apos;t set its price against yours. The{' '}
          <Link
            to="/topics/ai-crm-automation"
            className="text-primary underline underline-offset-2"
          >
            free guides
          </Link>{' '}
          are a better start.
        </p>
      )}
    </section>
  );
};

export default AuditPayback;
