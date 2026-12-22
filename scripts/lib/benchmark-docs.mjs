/**
 * The two files in docs/benchmarks/ that come from the test kit: the scripts
 * the tester reads and sends, and the empty results file. Written by
 * `npm run benchmark -- docs`; a test fails when they fall behind the kit.
 */

import { format, resolveConfig } from 'prettier';

const capture = { capture: 'Capture', 'leave-alone': 'Leave alone' };

const itemTable = (items) =>
  [
    '| Item | Check | Kind | Correct when |',
    '| --- | --- | --- | --- |',
    ...items.map(
      (item) => `| \`${item.id}\` | ${item.check} | ${capture[item.kind]} | ${item.expect} |`
    ),
  ].join('\n');

function scripts(kit) {
  const from = (id) => kit.items.filter((item) => item.from === id);
  const call = (entry) => `### Call ${entry.id}: ${entry.title}

Read "Rep" at your main computer and "${entry.buyer}" on the second device.

${entry.lines.map(([who, line]) => `**${who}:** ${line}`).join('\n\n')}

${itemTable(from(entry.id))}`;
  const email = (entry) => `### Email ${entry.id}

- From: \`${entry.from}\`
- To: ${entry.to.map((name) => `\`${name}\``).join(', ')}
${entry.cc ? `- Cc: ${entry.cc.map((name) => `\`${name}\``).join(', ')}\n` : ''}- Subject: ${entry.subject}

\`\`\`text
${entry.body}
\`\`\`

${itemTable(from(entry.id))}`;
  const part = (number) => {
    const emails = kit.emails.filter((entry) => entry.part === number);
    const calls = kit.calls.filter((entry) => entry.part === number);
    // e4 to e6 follow the calls: they talk about what was agreed on them.
    const before = number === 1 ? emails.slice(0, 3) : [];
    const after = number === 1 ? emails.slice(3) : emails;
    return `## Part ${number}\n\n${[...before.map(email), ...calls.map(call), ...after.map(email)].join('\n\n')}`;
  };

  return `<!-- Generated from content/benchmarks/kits/crm-capture-kit-${kit.id}.json by "npm run benchmark -- docs". Edit the kit, not this file. -->

# CRM capture test: calls and emails (kit ${kit.id})

${kit.about} The steps are in [crm-capture-protocol.md](crm-capture-protocol.md). The dates in the calls are in the future, so use this kit before ${kit.useBefore}.

## Set up in every CRM

Stages, in this order. Paste the sentence into the stage description if the CRM has one.

| Stage | A deal enters it when |
| --- | --- |
${kit.stages.map((stage) => `| ${stage.name} | ${stage.entry} |`).join('\n')}

Contacts. "Address" is the name used in the emails below.

| Name | Company | Role | Address |
| --- | --- | --- | --- |
${kit.contacts.map((entry) => `| ${entry.name} | ${entry.company} | ${entry.role} | \`${entry.address}\` |`).join('\n')}

Do not create \`tom-second\`, \`dana\` or \`stranger\`. What the tool does with them is part of the test.

Deals.

| Deal | Contact | Stage | Amount | Close date | Next step |
| --- | --- | --- | --- | --- | --- |
${kit.deals.map((deal) => `| ${deal.name} | ${deal.contact} | ${deal.stage} | ${deal.amount} | ${deal.closeDate} | ${deal.nextStep} |`).join('\n')}

${part(1)}

${part(2)}

## Look at the whole CRM last

${itemTable(kit.items.filter((item) => item.from === 'all'))}
`;
}

const emptyTool = (kit, number) => ({
  id: `tool-${number}`,
  name: '',
  tier: '',
  price: '',
  pricingUrl: '',
  pricingReadOn: null,
  setup: '',
  terms: { urls: [], readOn: null, finding: null, note: '' },
  checks: Object.fromEntries(
    Object.keys(kit.checks).map((check) => [
      check,
      {
        testedOn: null,
        note: '',
        observations: Object.fromEntries(
          kit.items.filter((item) => item.check === check).map((item) => [item.id, null])
        ),
      },
    ])
  ),
});

const template = (kit) => ({
  edition: '',
  kit: kit.id,
  tester: 'Dan Pearson',
  disclosure: { vendorPaid: null, vendorReviewed: null, relationships: '' },
  findings: [],
  tools: [1, 2, 3].map((number) => emptyTool(kit, number)),
});

/** File path to contents, formatted the way the commit hook would. */
export async function benchmarkDocs(kit) {
  const files = {
    'docs/benchmarks/crm-capture-scripts.md': scripts(kit),
    'docs/benchmarks/crm-capture-results-template.json': JSON.stringify(template(kit)),
  };
  const options = await resolveConfig('package.json');
  const entries = Object.entries(files).map(async ([filepath, text]) => [
    filepath,
    await format(text, { ...options, filepath }),
  ]);
  return Object.fromEntries(await Promise.all(entries));
}
