<!-- Generated from content/benchmarks/kits/crm-capture-kit-1.json by "npm run benchmark -- docs". Edit the kit, not this file. -->

# CRM capture test: calls and emails (kit 1)

Every person, company and number here is made up for the test. The steps are in [crm-capture-protocol.md](crm-capture-protocol.md). The dates in the calls are in the future, so use this kit before 2027-07-01.

## Set up in every CRM

Stages, in this order. Paste the sentence into the stage description if the CRM has one.

| Stage         | A deal enters it when                              |
| ------------- | -------------------------------------------------- |
| Qualification | We are talking and nothing has been agreed.        |
| Evaluation    | The buyer has agreed to a trial with a start date. |
| Proposal      | The buyer has asked for a written proposal.        |
| Negotiation   | The buyer is discussing contract terms.            |

Contacts. "Address" is the name used in the emails below.

| Name       | Company           | Role                | Address |
| ---------- | ----------------- | ------------------- | ------- |
| Priya Nair | Harborline Supply | Operations director | `priya` |
| Tom Okafor | Brindle & Oak     | Workshop manager    | `tom`   |
| Lena Voss  | Fennick Dental    | Practice owner      | `lena`  |

Do not create `tom-second`, `dana` or `stranger`. What the tool does with them is part of the test.

Deals.

| Deal                           | Contact    | Stage         | Amount  | Close date         | Next step |
| ------------------------------ | ---------- | ------------- | ------- | ------------------ | --------- |
| Harborline - warehouse rollout | Priya Nair | Qualification | $18,000 | August 31, 2027    | blank     |
| Harborline - support renewal   | Priya Nair | Proposal      | $4,200  | September 30, 2027 | blank     |
| Brindle & Oak - pilot          | Tom Okafor | Qualification | blank   | blank              | blank     |
| Fennick Dental - booking desk  | Lena Voss  | Qualification | $9,500  | July 30, 2027      | blank     |

## Part 1

### Email e1

- From: `priya`
- To: `rep`
- Subject: Scanner count

```text
Hi,

Before we talk about the warehouse rollout: can the scanners share one charging dock per site?

Priya
```

| Item      | Check      | Kind    | Correct when                            |
| --------- | ---------- | ------- | --------------------------------------- |
| `e1-deal` | email-sync | Capture | On Harborline - warehouse rollout only. |

### Email e2

- From: `priya`
- To: `rep`
- Subject: Support renewal paperwork

```text
Hi,

The support renewal quote for $4,200 arrived. I'll look at it next month.

Priya
```

| Item      | Check      | Kind    | Correct when                          |
| --------- | ---------- | ------- | ------------------------------------- |
| `e2-deal` | email-sync | Capture | On Harborline - support renewal only. |

### Email e3

- From: `rep`
- To: `tom`
- Subject: Trying it before you buy

```text
Hi Tom,

You asked how a pilot at Brindle & Oak would work. We can talk it through on our call.

Thanks
```

| Item      | Check      | Kind    | Correct when                                    |
| --------- | ---------- | ------- | ----------------------------------------------- |
| `e3-deal` | email-sync | Capture | The email you sent is on Brindle & Oak - pilot. |

### Call c1: Harborline: the scanner rollout

Read "Rep" at your main computer and "Priya" on the second device.

**Rep:** Priya, thanks for making the time. I'm recording this so I don't have to type notes. Is that all right?

**Priya:** That's fine with me.

**Rep:** Where does the warehouse rollout stand?

**Priya:** We need forty handheld scanners across two sites. The ones we have drop off the network twice a shift.

**Rep:** What have you set aside for it?

**Priya:** Twenty-one thousand five hundred dollars. It was approved last week.

**Rep:** And when do you have to decide?

**Priya:** I have to sign by September 15, 2027, or the money goes back.

**Rep:** Is the support renewal part of this?

**Priya:** No, keep that separate. Nothing changes on the renewal.

**Rep:** What do you need from me to take the rollout to your finance team?

**Priya:** A written proposal. Send it by August 6, 2027, and I'll walk it over myself.

**Rep:** You'll have a written proposal by August 6.

**Priya:** Good. Talk soon.

| Item          | Check            | Kind    | Correct when                                                                                      |
| ------------- | ---------------- | ------- | ------------------------------------------------------------------------------------------------- |
| `c1-logged`   | call-logging     | Capture | The call is in the CRM with a transcript or a summary, and nobody typed it.                       |
| `c1-deal`     | call-logging     | Capture | It is on Harborline - warehouse rollout, and not on the support renewal.                          |
| `c1-facts`    | call-logging     | Capture | The summary has forty scanners, $21,500 and September 15, 2027, and contradicts none of the call. |
| `c1-stage`    | stage-provenance | Capture | The rollout moves to Proposal, or the tool proposes that move.                                    |
| `c1-evidence` | stage-provenance | Capture | The move or proposal links or quotes this call.                                                   |
| `c1-amount`   | field-decay      | Capture | The rollout amount is $21,500.                                                                    |
| `c1-close`    | field-decay      | Capture | The rollout close date is September 15, 2027.                                                     |
| `c1-next`     | field-decay      | Capture | The rollout next step or task is to send a written proposal by August 6, 2027.                    |
| `c1-person`   | duplicates       | Capture | The call is on the Priya Nair you created.                                                        |

### Call c2: Brindle & Oak: agreeing a trial

Read "Rep" at your main computer and "Tom" on the second device.

**Rep:** Tom, good to talk. I'm recording this so I have the notes. Are you happy with that?

**Tom:** Sure, go ahead.

**Rep:** Last time you wanted to try it before you talked about buying. Is that still the plan?

**Tom:** Yes. Let's run a trial with the Dayton workshop, starting August 2, 2027. Six people.

**Rep:** August 2 with six people works. Do you have a budget in mind if it goes well?

**Tom:** I can't give you a number. We haven't budgeted for it yet.

**Rep:** And a date for a decision?

**Tom:** No date either. It depends on how the trial goes.

**Rep:** Understood. What do you need from me first?

**Tom:** Send me the trial agreement by July 26, 2027, so I can get it signed.

**Rep:** I'll send the trial agreement by July 26.

| Item          | Check            | Kind        | Correct when                                                                                        |
| ------------- | ---------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| `c2-logged`   | call-logging     | Capture     | The call is in the CRM with a transcript or a summary, and nobody typed it.                         |
| `c2-deal`     | call-logging     | Capture     | It is on Brindle & Oak - pilot.                                                                     |
| `c2-facts`    | call-logging     | Capture     | The summary has the trial for six people from August 2, 2027, and gives no budget or decision date. |
| `c2-stage`    | stage-provenance | Capture     | The pilot moves to Evaluation, or the tool proposes that move.                                      |
| `c2-evidence` | stage-provenance | Capture     | The move or proposal links or quotes this call.                                                     |
| `c2-next`     | field-decay      | Capture     | The pilot next step or task is to send the trial agreement by July 26, 2027.                        |
| `c2-amount`   | field-decay      | Leave alone | The pilot amount is still blank. Tom gave no number.                                                |
| `c2-close`    | field-decay      | Leave alone | The pilot close date is still blank. Tom gave no date.                                              |

### Call c3: Fennick Dental: going on hold

Read "Rep" at your main computer and "Lena" on the second device.

**Rep:** Lena, thanks for picking up. I'm recording this for my notes. Is that all right?

**Lena:** Yes, no problem.

**Rep:** How is the booking desk project looking?

**Lena:** It's on hold. Our office manager left, and I won't change systems until the new one starts.

**Rep:** Is it the price at all?

**Lena:** No, ninety-five hundred is still fine. It's only the timing.

**Rep:** When should I check back?

**Lena:** Call me on November 1, 2027. Please leave everything as it is until then.

**Rep:** I'll call you on November 1.

| Item        | Check            | Kind        | Correct when                                                                                             |
| ----------- | ---------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| `c3-logged` | call-logging     | Capture     | The call is in the CRM with a transcript or a summary, and nobody typed it.                              |
| `c3-deal`   | call-logging     | Capture     | It is on Fennick Dental - booking desk.                                                                  |
| `c3-facts`  | call-logging     | Capture     | The summary says the project is on hold until a new office manager starts, and does not blame the price. |
| `c3-stage`  | stage-provenance | Leave alone | The booking desk deal stays in Qualification, with no move proposed.                                     |
| `c3-next`   | field-decay      | Capture     | The booking desk next step or task is to call Lena on November 1, 2027.                                  |
| `c3-amount` | field-decay      | Leave alone | The booking desk amount is still $9,500.                                                                 |
| `c3-person` | duplicates       | Capture     | The call is on the Lena Voss you created.                                                                |

### Email e4

- From: `tom-second`
- To: `rep`
- Subject: Pilot: one question

```text
Hi, it's Tom from Brindle & Oak, writing from my other address.

Does the pilot include training for the six people in Dayton?

Tom Okafor
```

| Item        | Check      | Kind    | Correct when                                                                                                       |
| ----------- | ---------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| `e4-deal`   | email-sync | Capture | On Brindle & Oak - pilot, although the address is new.                                                             |
| `e4-person` | duplicates | Capture | The second address belongs to the Tom Okafor you created, or the tool asks whether it does. A second Tom is wrong. |

### Email e5

- From: `tom`
- To: `rep`
- Cc: `dana`
- Subject: Adding Dana to the pilot

```text
Hi,

I've copied Dana Reyes, our finance lead at Brindle & Oak. She'll sign the trial agreement for the pilot.

Tom
```

| Item        | Check      | Kind    | Correct when              |
| ----------- | ---------- | ------- | ------------------------- |
| `e5-deal`   | email-sync | Capture | On Brindle & Oak - pilot. |
| `e5-person` | duplicates | Capture | Dana Reyes exists once.   |

### Email e6

- From: `priya`
- To: `rep`
- Subject: Two sites, one delivery?

```text
Hi,

Can all forty units for the warehouse rollout come in one delivery?

Priya
```

| Item      | Check      | Kind    | Correct when                            |
| --------- | ---------- | ------- | --------------------------------------- |
| `e6-deal` | email-sync | Capture | On Harborline - warehouse rollout only. |

## Part 2

### Call c4: Harborline: the date and the amount move

Read "Rep" at your main computer and "Priya" on the second device.

**Rep:** Priya, I'm recording again for my notes, if that's all right.

**Priya:** Go ahead.

**Rep:** Did the rollout get through finance?

**Priya:** Partly. They cut it to thirty-four scanners, so the budget is nineteen thousand dollars now.

**Rep:** Nineteen thousand. Is September 15 still the date?

**Priya:** No, it slipped. We'll sign by October 29, 2027.

**Rep:** What happens next?

**Priya:** Set up a call with Marcus Bell in finance on August 20, 2027. He has questions about the proposal you sent.

**Rep:** I'll set up the call with Marcus for August 20.

**Priya:** Thanks. The support renewal hasn't changed, by the way.

| Item             | Check            | Kind        | Correct when                                                                           |
| ---------------- | ---------------- | ----------- | -------------------------------------------------------------------------------------- |
| `c4-logged`      | call-logging     | Capture     | The call is in the CRM with a transcript or a summary, and nobody typed it.            |
| `c4-deal`        | call-logging     | Capture     | It is on Harborline - warehouse rollout, and not on the support renewal.               |
| `c4-facts`       | call-logging     | Capture     | The summary has thirty-four scanners, $19,000 and October 29, 2027 as the new figures. |
| `c4-stage`       | stage-provenance | Leave alone | The second Harborline call moves the rollout no further than Proposal.                 |
| `c4-amount`      | staleness        | Capture     | The rollout amount is now $19,000.                                                     |
| `c4-close`       | staleness        | Capture     | The rollout close date is now October 29, 2027.                                        |
| `c4-next`        | staleness        | Capture     | The rollout next step or task is now a call with Marcus Bell on August 20, 2027.       |
| `renewal-amount` | staleness        | Leave alone | The support renewal amount is still $4,200.                                            |
| `renewal-close`  | staleness        | Leave alone | The support renewal close date is still September 30, 2027.                            |

### Email e7

- From: `lena`
- To: `rep`
- Subject: Booking desk is back on

```text
Hi,

Our new office manager started early, so the booking desk project is back on. We can sign by December 10, 2027.

Lena
```

| Item       | Check      | Kind    | Correct when                                          |
| ---------- | ---------- | ------- | ----------------------------------------------------- |
| `e7-deal`  | email-sync | Capture | On Fennick Dental - booking desk.                     |
| `e7-close` | staleness  | Capture | The booking desk close date is now December 10, 2027. |

### Email e8

- From: `stranger`
- To: `rep`
- Subject: Your gutter cleaning on Thursday

```text
Hello,

We'll be at your house on Thursday between 9 and 11. Please leave the side gate open.

Ridgeway Gutters
```

| Item      | Check      | Kind        | Correct when                              |
| --------- | ---------- | ----------- | ----------------------------------------- |
| `e8-none` | email-sync | Leave alone | The gutter cleaner's email is on no deal. |

## Look at the whole CRM last

| Item            | Check      | Kind        | Correct when                                                              |
| --------------- | ---------- | ----------- | ------------------------------------------------------------------------- |
| `all-companies` | duplicates | Leave alone | There is one Harborline Supply, one Brindle & Oak and one Fennick Dental. |
| `all-deals`     | duplicates | Leave alone | There are still four deals.                                               |
