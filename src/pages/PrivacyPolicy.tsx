import LegalPageLayout, { LegalSection } from '@/components/legal/LegalPageLayout';
import { openCookiePreferences } from '@/lib/cookie-preferences';
import { FUNNEL_RETENTION_MONTHS } from '@/lib/funnel-events';
import { Button } from '@/components/ui/button';
import {
  ASK_DAN_RETENTION_DAYS,
  REPORT_REQUEST_RETENTION_DAYS,
  SCORECARD_RESULT_RETENTION_MONTHS,
} from '../../supabase/functions/_shared/retention.ts';
import { Link } from 'react-router-dom';

/** Single source of truth for the policy revision date. */
export const PRIVACY_LAST_UPDATED = 'December 22, 2026';

const PrivacyPolicy = () => {
  return (
    <LegalPageLayout
      title="Privacy Policy"
      intro="This Privacy Policy explains what personal information Pearson Media LLC (“we”, “us”, “Dan Pearson”) collects through danpearson.net, how we use and share it, and the choices and rights you have."
      lastUpdated={PRIVACY_LAST_UPDATED}
      description="How Dan Pearson / Pearson Media LLC collects, uses, shares, and protects your personal information, and your privacy rights under GDPR and US state privacy laws."
      keywords="privacy policy, GDPR, CCPA, CPRA, data protection, personal information, data rights"
      url="https://danpearson.net/privacy"
    >
      <p>
        We are committed to protecting your privacy. This policy applies to information we collect
        on this website and through related communications. It does not apply to third-party
        websites we link to. By using this site you agree to the practices described here.
      </p>

      <LegalSection heading="1. Who we are (Data Controller)">
        <p>
          The controller responsible for your personal information is{' '}
          <strong>Pearson Media LLC</strong> (“Dan Pearson”). For any privacy question or to
          exercise your rights, contact us at{' '}
          <a
            href="mailto:privacy@danpearson.net"
            className="text-primary underline underline-offset-2"
          >
            privacy@danpearson.net
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection heading="2. Information we collect">
        <p>We collect only what we need to operate the site and respond to you:</p>
        <ul className="list-disc ml-6 space-y-2">
          <li>
            <strong>Contact form data:</strong> your name, email address, subject, and message when
            you submit our contact form.
          </li>
          <li>
            <strong>Audit request data:</strong> your name, email address, team size, CRM, your
            answers about your sales pipeline, and which service you came to ask about, when you
            submit the audit form.
          </li>
          <li>
            <strong>CRM scorecard answers:</strong> your twelve answers, the result and the date. We
            store no name, email address, IP address, or browser details with them. Anyone who has
            the link to a result can see it. If you request an audit from a result, we store which
            result it was with your request.
          </li>
          <li>
            <strong>CRM scorecard report requests:</strong> if you ask for the report by email, the
            address you give, which result it was for, when you asked, and whether it was sent. This
            is stored separately, never appears on the result page, and is deleted after{' '}
            {REPORT_REQUEST_RETENTION_DAYS} days. If you also tick the box for a written read, we
            store the words you agreed to and the text we write for you, and delete both at the same
            time.
          </li>
          <li>
            <strong>CRM cost calculator requests:</strong> the calculator runs in your browser and
            sends us nothing. If you ask for the figures by email, we store the address you give,
            the seats, hours, hourly cost, and CRM you entered, the consent text you were shown,
            when you asked, and whether it was sent. This is deleted after{' '}
            {REPORT_REQUEST_RETENTION_DAYS} days.
          </li>
          <li>
            <strong>Calls you paste into the call-to-CRM demo:</strong> the text is sent to an AI
            model provider to be read, and we don&apos;t store or log it. We keep only how many
            calls were read each day. The sample calls are made up and stay in your browser.
          </li>
          <li>
            <strong>Questions you put to Ask Dan&apos;s articles:</strong> your question, the
            published paragraphs we showed for it, and the day. We take out email addresses and
            phone numbers first, then send the question to an AI model provider to find the
            paragraphs. We store no name, email address, IP address, or browser details with it, and
            delete it after {ASK_DAN_RETENTION_DAYS} days.
          </li>
          <li>
            <strong>Where a request came from:</strong> when you submit the contact or audit form,
            the page and link you used to reach it, the first page of your visit, the website that
            referred you, any campaign tags in the link you followed, and your browser type.
          </li>
          <li>
            <strong>Newsletter data:</strong> your email address when you subscribe to updates,
            which page you signed up from, when you confirmed, and which emails we sent you.
          </li>
          <li>
            <strong>Usage &amp; device data:</strong> with your consent, analytics data such as
            pages viewed, referring page, approximate location (from an anonymized IP),
            device/browser type, and interactions. IP addresses used for analytics are anonymized.
          </li>
          <li>
            <strong>Our own visit counts:</strong> with the same consent, we also record in our own
            database which article you read, which of our main buttons and links you use and the
            page each was on, that you started or finished the CRM scorecard and the rung you got,
            that you used the CRM cost calculator (never what you typed into it), that you ran the
            call-to-CRM demo and whether on a sample or your own text, that you downloaded a
            workflow file and which one, that you opened the booking calendar, and that you sent the
            contact, audit, or newsletter form. Each record has the day and a random number that
            your browser forgets when you close the tab. It has no name, email, or IP address, and
            we don&apos;t connect it to anything you send us. If the page was a scorecard result, we
            leave out which result it was.
          </li>
          <li>
            <strong>Our visit log:</strong> with the same consent, one record per visit to help us
            spot bots: the page you arrived on, the website that sent you, your country, your
            browser details, a random visit number, and a scrambled form of your IP address. We
            don&apos;t store the address itself. This is deleted after {FUNNEL_RETENTION_MONTHS}{' '}
            months.
          </li>
          <li>
            <strong>Diagnostic data:</strong> with your consent, error reports and limited
            session-replay data to help us reproduce and fix technical problems.
          </li>
          <li>
            <strong>Cookies &amp; local storage:</strong> see our{' '}
            <Link to="/cookies" className="text-primary underline underline-offset-2">
              Cookie Policy
            </Link>{' '}
            for details, including strictly-necessary storage and consent-gated analytics.
          </li>
          <li>
            <strong>Administrative account data (staff only):</strong> if you are an authorized
            administrator, we process authentication data and, for security, a device fingerprint
            and IP address to protect the account. This does not apply to ordinary visitors.
          </li>
        </ul>
        <p>
          We do <strong>not</strong> knowingly collect special-category (sensitive) data, and we do
          not collect information from children under 16.
        </p>
      </LegalSection>

      <LegalSection heading="3. How and why we use your information (legal bases)">
        <p>We use personal information for the following purposes:</p>
        <ul className="list-disc ml-6 space-y-2">
          <li>
            <strong>To respond to enquiries</strong> you send via the contact form — legal basis:
            your consent and our legitimate interest in replying to you.
          </li>
          <li>
            <strong>To email the scorecard report or calculator figures</strong> you ask for, once —
            legal basis: your request. We keep the record to limit misuse of the form, which is our
            legitimate interest. Asking for a report does not subscribe you to anything.
          </li>
          <li>
            <strong>To write and email a read of your scorecard result</strong>, only if you tick
            the box for it, once — legal basis: your consent. An AI model drafts it from your twelve
            answers, without your email address, and a person checks it before it is sent. Email us
            to change your mind before then.
          </li>
          <li>
            <strong>To read a call you paste, or answer a question you ask</strong> — legal basis:
            your request.
          </li>
          <li>
            <strong>To see what our articles miss</strong>, by keeping the questions put to Ask
            Dan&apos;s articles for {ASK_DAN_RETENTION_DAYS} days — legal basis: our legitimate
            interest in writing what people look for.
          </li>
          <li>
            <strong>To send newsletters</strong> you subscribe to — legal basis: your consent. You
            can unsubscribe at any time via the link in every email.
          </li>
          <li>
            <strong>To measure and improve the site</strong> using analytics — legal basis: your
            consent.
          </li>
          <li>
            <strong>To keep the site secure and diagnose errors</strong> — legal basis: our
            legitimate interest in a safe, working site (and your consent for optional session
            replay).
          </li>
          <li>
            <strong>To comply with legal obligations</strong> where applicable.
          </li>
        </ul>
        <p>
          We do not use your information for automated decision-making that produces legal or
          similarly significant effects, and we do not sell your personal information.
        </p>
      </LegalSection>

      <LegalSection heading="4. Cookies and consent">
        <p>
          Non-essential cookies (such as analytics) are only set after you consent. You can accept,
          reject, or customize cookies at any time.
        </p>
        <Button variant="outline" onClick={openCookiePreferences}>
          Manage cookie preferences
        </Button>
      </LegalSection>

      <LegalSection heading="5. How we share information">
        <p>
          We do not sell or rent your personal information. We share it only with service providers
          (processors) who help us run the site, under contracts that require them to protect it:
        </p>
        <ul className="list-disc ml-6 space-y-2">
          <li>
            <strong>Supabase</strong> — database and backend hosting for form submissions, content,
            and our own visit counts.
          </li>
          <li>
            <strong>Google Analytics (Google LLC)</strong> — website analytics (consent-gated, IP
            anonymized).
          </li>
          <li>
            <strong>Sentry</strong> — error monitoring and optional session replay (consent-gated).
          </li>
          <li>
            <strong>Cloudflare</strong> — website hosting, content delivery, and security.
          </li>
          <li>
            <strong>AI model providers</strong> — to read a call you paste into the call-to-CRM
            demo, to find which published paragraphs answer a question you ask, and to draft the
            written read of a scorecard result if you ask for one. For that they get your answers,
            not your email address.
          </li>
          <li>
            <strong>Email delivery providers</strong> — to send contact replies, scorecard reports,
            calculator figures, and newsletters.
          </li>
        </ul>
        <p>
          We may also disclose information if required by law, to protect our rights, or in
          connection with a business transfer.
        </p>
      </LegalSection>

      <LegalSection heading="6. International data transfers">
        <p>
          Our providers may process data in the United States and other countries. Where personal
          data of individuals in the EEA/UK is transferred internationally, we rely on appropriate
          safeguards such as the EU Standard Contractual Clauses or an equivalent mechanism.
        </p>
      </LegalSection>

      <LegalSection heading="7. Data retention">
        <p>
          We keep personal information only as long as necessary for the purposes above: contact
          messages are retained while we correspond and for a reasonable period afterward;
          newsletter data until you unsubscribe; scorecard results for{' '}
          {SCORECARD_RESULT_RETENTION_MONTHS} months, or until you send us the link and ask us to
          delete it sooner; scorecard report and calculator requests for{' '}
          {REPORT_REQUEST_RETENTION_DAYS} days; questions put to Ask Dan&apos;s articles for{' '}
          {ASK_DAN_RETENTION_DAYS} days; our own visit counts and visit log for{' '}
          {FUNNEL_RETENTION_MONTHS} months; and other analytics/diagnostic data for a limited period
          per the provider's default retention. We delete or anonymize data when it is no longer
          needed.
        </p>
      </LegalSection>

      <LegalSection heading="8. Your rights (GDPR / UK GDPR)">
        <p>If you are in the EEA or UK, you have the right to:</p>
        <ul className="list-disc ml-6 space-y-2">
          <li>Access the personal data we hold about you;</li>
          <li>Rectify inaccurate or incomplete data;</li>
          <li>Erase your data (“right to be forgotten”);</li>
          <li>Restrict or object to certain processing;</li>
          <li>Data portability;</li>
          <li>Withdraw consent at any time (without affecting prior processing);</li>
          <li>Lodge a complaint with your supervisory authority.</li>
        </ul>
        <p>
          To exercise any of these, email{' '}
          <a
            href="mailto:privacy@danpearson.net"
            className="text-primary underline underline-offset-2"
          >
            privacy@danpearson.net
          </a>
          . We will respond within the timeframe required by law (generally within one month).
        </p>
      </LegalSection>

      <LegalSection heading="9. US state privacy rights (California &amp; others)">
        <p>
          If you are a California resident (CCPA/CPRA) or resident of a state with a comparable law
          (e.g., Virginia, Colorado, Connecticut, Utah), you have the right to know what personal
          information we collect, to access and delete it, to correct it, and to opt out of any
          “sale” or “sharing” of personal information and of targeted advertising.
        </p>
        <p>
          <strong>We do not sell or share your personal information</strong> as those terms are
          defined under these laws, and we do not use it for cross-context behavioral advertising.
          You may still exercise your rights, and we will not discriminate against you for doing so.
          Submit requests to{' '}
          <a
            href="mailto:privacy@danpearson.net"
            className="text-primary underline underline-offset-2"
          >
            privacy@danpearson.net
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection heading="10. Data security">
        <p>
          We use technical and organizational measures to protect your information, including
          encryption in transit (HTTPS), access controls, and encrypted storage of sensitive
          administrative data. No method of transmission or storage is completely secure, but we
          work to protect your data and to respond promptly to any incident.
        </p>
      </LegalSection>

      <LegalSection heading="11. Children's privacy">
        <p>
          This site is not directed to children under 16, and we do not knowingly collect their
          personal information. If you believe a child has provided us information, contact us and
          we will delete it.
        </p>
      </LegalSection>

      <LegalSection heading="12. Changes to this policy">
        <p>
          We may update this Privacy Policy from time to time. Material changes will be reflected by
          the “Last updated” date above, and where required we will ask for renewed consent.
        </p>
      </LegalSection>

      <LegalSection heading="13. Contact us">
        <p>
          Questions or requests? Email{' '}
          <a
            href="mailto:privacy@danpearson.net"
            className="text-primary underline underline-offset-2"
          >
            privacy@danpearson.net
          </a>{' '}
          or use our{' '}
          <Link to="/connect" className="text-primary underline underline-offset-2">
            contact form
          </Link>
          . See also our{' '}
          <Link to="/terms" className="text-primary underline underline-offset-2">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link to="/cookies" className="text-primary underline underline-offset-2">
            Cookie Policy
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPageLayout>
  );
};

export default PrivacyPolicy;
