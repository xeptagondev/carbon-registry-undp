# Manual QA — Article 6.2 Compliance

**Audience**: a manual tester or auditor walking through every Article 6.2 compliance dimension end-to-end against the running registry. Tied to the demo dataset produced by `scripts/seed-demo.sh`.

**Decision references**: 2/CMA.3 (Article 6.2 guidance), 3/CMA.3 (cooperative approaches), 4/CMA.6 Annex II (AEF), 6/CMA.4 Annex I (ITMO serial), Draft -/CMA.5 (revocation/suspension).

---

## 0. Pre-flight

1. Bring the dev stack up:
   ```
   podman-compose up -d db national web replicator
   ```
2. Open `http://localhost:3030` in your browser.
3. If the database is empty or has stale data, re-seed:
   ```
   # Wipe demo tables (preserves users/companies/regions)
   podman exec db psql -U root -d carbondev -c "TRUNCATE cooperative_approach, initial_report, corresponding_adjustment, programme, project_entity, programme_document, programme_transfer, credit_blocks_entity, credit_transactions_entity, ndc_action, ndc_details_action, ndc_details_period, event_log, audit_entity, credit_audit_log, itmo_account, aef_actions_table_entity, async_action_entity, document_entity, emission, projection, investment, activity_entity RESTART IDENTITY CASCADE;"
   podman exec db psql -U root -d carbondev -c "UPDATE counter SET counter = 0;"
   podman exec db psql -U root -d carbondevEvents -c "TRUNCATE programmes, project, credit_blocks, overall, company RESTART IDENTITY CASCADE;"
   scripts/seed-demo.sh
   ```

## Accounts

| Role | Email | Password | Use for |
|---|---|---|---|
| **DNA Admin** | `palinda+add@xeptagon.com` | `123` | Most steps below. Authorize, issue, approve retirement, calc CA-ADJ, download AEF |
| **PD Admin (Org A)** | `palinda+dev@xeptagon.com` | `123` | Initiate transfers, request retirement |
| **PD Admin (Org B)** | `palinda+dev2@xeptagon.com` | `123` | Receive transfers, cross-org checks |
| **IC Admin** | `palinda+cet@xeptagon.com` | `123` | Negative-permission probes |
| **Ministry Admin** | `palinda+ministry@xeptagon.com` | `123` | CASL mirror-of-DNA |
| **DNA ViewOnly** | `palinda+view@xeptagon.com` | `123` | Read-only checks |

## Seeded data reference

| Sidebar | Item | Expected |
|---|---|---|
| Cooperative Approaches | `CA-001` | Active, on IR-001 (v1.0), 2 authorized entities (both Submission `Submitted`), 4 programmes under it |
| Cooperative Approaches | `CA-002` | Draft, on IR-002 (Draft, never submitted) — the "no submitted IR" authorize gate is demonstrated against this one |
| Cooperative Approaches | `CA-003` | Suspended, added to IR-001 afterwards (v2.0) |
| Initial Reports | `IR-001` | Submitted, v2.0, NDC period spanning the current year, covers both CA-001 (added at v1.0) and CA-003 (added at v2.0) |
| Initial Reports | `IR-002` | Draft, covers CA-002, never submitted |
| Project Details | `001` | PENDING, no methodology |
| Project Details | `002` | APPROVED, methodology accepted |
| Project Details | `003` | AUTHORISED, no credits issued |
| Project Details | `004` | AUTHORISED, 1000 credits issued |
| Credits ▸ Credit Balance | 3 blocks for project 004 | Holding 930, CancellationOMGE 20, CancellationSOP 50 |
| Corresponding Adjustments | `CA-ADJ-001` | Draft, for CA-001, current year |

For each section below, record **Pass / Fail / N/A**, tester initials, and a one-line note. Save AEF exports + screenshots of any failure to `test-results/manual-qa-<date>/`.

---

## 1. Cooperative Approach lifecycle (Decision 2/CMA.3 ¶¶ 1, 18)

**Login**: DNA Admin.

1. Sidebar → **Cooperative Approaches**. URL `/cooperativeApproaches/viewAll`.
   - Expected: 3 rows (`CA-001 Active`, `CA-002 Active`, `CA-003 Suspended`) with status tags coloured green / green / orange.
2. Click `CA-001` row → detail page `/cooperativeApproaches/view/CA-001`.
   - Expected: bordered Descriptions block. Status select dropdown shows current `Active`.
3. Click the status dropdown → pick `Suspended` → wait for the toast.
   - Expected: status persists on refresh. The dropdown only ever offers the transitions the server accepts, so from `Active` you should see exactly `Suspended`, `Completed`, `Revoked` — never `Draft` or `Submitted`.
4. Switch back to `Active` (so downstream tests work).
5. **Negative — terminal transitions** (use a throwaway CA driven to Completed/Revoked):
   - From a Completed or Revoked CA, the status control renders as a plain read-only tag — there is nothing left to pick. Forcing `Completed → Active` through the API returns 400: `Cooperative approach <id> cannot move from Completed to Active.` (key `cooperativeApproach.invalidTransition`)
   - Force `Active → Submitted` or `Submitted → Draft` through the API. Same 400 — once an approach leaves Draft its working version is fixed.
6. **Negative — not found.** Navigate to `/cooperativeApproaches/view/CA-DOES-NOT-EXIST`. Toast: `Cooperative approach CA-DOES-NOT-EXIST not found.` (key `cooperativeApproach.notFound`)
7. From the list page, click **Add New**. Host Party is a disabled field showing the registry's own configured country (`systemCountryCode`, e.g. `NG`) — it cannot be edited. Fill title + pick one or more Participating Parties from the country dropdown (the host country is pre-selected and cannot be removed).
8. Still on the Add New form, use the **Authorized Entities** section to add two rows. **Country of Incorporation** is restricted to the Participating Parties selected above — confirm a country outside that set isn't offered, and that the Authorization Date picker blocks future dates. Submit → returns to list with the new row.
9. Open the new CA's detail page.
   - Expected: status is a read-only `Draft` tag with a hint that submitting the initial report advances it — **no dropdown**. CA Reference Number reads `Issued on initial report submission`.
   - The **Authorized Entities** table lists both rows with Status `Active` and Submission `Draft`. **Add Authorized Entity** and per-row **Remove** are available.
   - Remove one row → it disappears entirely (hard delete: nothing has been submitted, so there is no authorization history to keep).

**Pass criteria**: 3 seeded rows visible; from Active the dropdown offers only Suspended/Completed/Revoked; a Draft CA has no dropdown at all; terminal-state and not-found errors surface; Add New creates a row with the host country locked in and its authorized entities attached in the same submit; entity Country of Incorporation ⊆ Participating Parties; removing an entity on a Draft CA deletes it.

---

## 2. Initial Report — paragraph 18 enforcement (Decision 2/CMA.3 ¶ 18)

An initial report is now filed for an **NDC implementation period**, not for a single cooperative
approach — it can cover several approaches at once, and it is a single mutable working document that
freezes a new `major.minor` version each time it is submitted, rather than the old append-only
one-row-per-edit scheme. Adding a cooperative approach is what bumps the major version; nothing else
does.

**Login**: DNA Admin.

1. Sidebar → **Initial Reports**. URL `/initialReports/viewAll`. Expected: 2 rows (`IR-001` v2.0
   Submitted, `IR-002` v0.0 Draft), with an NDC-period column instead of a cooperative-approach column.
2. Click `IR-002` row → detail page `/initialReports/view/IR-002`.
   - Expected: Status tag = `Draft`. **Edit** button visible. **Submit** is visible but disabled with a
     tooltip if the Cooperative Approaches table is empty — it isn't here, CA-002 is already attached,
     so Submit should be enabled.
   - **Do not click Submit** — §3 needs `CA-002` to stay Draft with an unsubmitted report.
3. Click **Edit** → form page `/initialReports/edit/IR-002`. General NDC fields (period years, NDC
   type — only Single-Year is selectable, Multi-Year is shown disabled — base year, NDC target, CA
   method, sectors) plus Participation / ITMO Metrics / Environmental Integrity sections. Edit any
   field → **Update** → returns to the detail page with the new value. There is no cooperative-approach
   field here — approaches are managed from the detail page's own table, not the edit form.
4. Open `IR-001`'s detail page.
   - The **Cooperative Approaches** table lists both CA-001 and CA-003. The version selector shows
     `Current (v2.0)` plus `Version 1.0` and `Version 2.0`. Switch to `Version 1.0` — the table must
     show **only CA-001** — that's the frozen snapshot from before CA-003 was added, proving a later
     filing doesn't rewrite history. Switch back to Current.
5. **Submission drives every attached CA.** Use the throwaway Draft CA you created in §1 step 8 (it has
   two authorized entities). From its detail page there's no direct "generate report" shortcut — instead
   go to **Initial Reports → Generate Report**, fill the general NDC fields, submit to create a new
   Draft report, then on that report's detail page use **Add Cooperative Approach** to attach the
   throwaway CA, then click **Submit**.
   - Expected: the report's version reads `v1.0`, status flips to `Submitted`.
   - Open the CA. Its status must have auto-flipped `Draft → Submitted`, its CA Reference Number must be
     populated (`CAxxxx`, minted at submission), and both authorized entities must show Submission
     `Submitted`. **Add Authorized Entity** must be gone, and the status dropdown must now offer
     `Active` and nothing else.
   - Pick `Active`. Removing an entity from here on soft-flips it to `Inactive` rather than deleting it.
6. Back on that report, click **Add Cooperative Approach** again and try to add a CA that is not
   Draft (e.g. CA-001, already Active). Expected: rejected — an approach must be Draft to be attached.
7. Attempt to submit a report with its last Cooperative Approach removed (or a freshly generated one
   with none attached): the **Submit** button is disabled with a tooltip; forcing the call via the API
   returns 400 (`initialReport.noCooperativeApproach`).

**Pass criteria**: list shows 2 rows with NDC-period + version columns; edit page has no
cooperative-approach field; a report can hold multiple approaches; a version's frozen snapshot is
unaffected by later additions; submitting drives every newly-Draft attached CA to Submitted and mints
its reference; Submit is blocked with zero approaches; a non-Draft CA cannot be attached.

---

## 3. Programme authorization — para 18 + revoked-CA + suspended-CA gates (Decisions 2/CMA.3 ¶ 18, Draft -/CMA.5 ¶¶ 20–21)

**Login**: DNA Admin.

1. Sidebar → **Project Details**. URL `/programmeManagement/viewAll`. Expected: 4 rows (`001 PENDING`, `002 APPROVED`, `003 AUTHORISED`, `004 AUTHORISED`) all linked to CA-001.
2. Click row `002` → detail page. Scroll to General card (right column, lightbulb icon).
   - Expected: **Cooperative Approach: CA-001** and **Authorization Purpose: UseTowardsNDC** at the bottom of the General card.
3. Click row `003` → detail page. Same Cooperative Approach row visible.
4. **CA-state authorize gates.** Drive these by flipping CA-001's status from the Cooperative Approaches detail page, then attempting to authorise a project linked to it (any non-AUTHORISED row, e.g. `001` PENDING after pushing it to APPROVED).
   - **Suspended**: set CA-001 → Suspended. Authorize attempt fires toast: `Cooperative approach CA-001 is Suspended. Suspension is temporary; reactivate the cooperative approach (Active) before authorizing programmes under it (Draft -/CMA.5 para 20).` (key `programme.caSuspendedBlocksAuth`)
   - **Revoked**: take a throwaway CA all the way to Active (submit its initial report, then activate) and only then → Revoked — Revoked is unreachable from Draft or Submitted. Link a programme to it, attempt authorize. Toast: `Cooperative approach <id> is Revoked. Revoked is terminal; new ITMO authorizations are not permitted (Draft -/CMA.5 para 21). Use a different cooperative approach for this programme.` (key `programme.caRevokedBlocksAuth`)
   - **Missing IR**: link a programme to CA-002 (whose IR is Draft). Toast: `Cannot authorize ITMOs for cooperative approach CA-002 ("<title>"): submit the Initial Report for this CA first (Initial Reports → CA-002 → Submit). Required by Dec 2/CMA.3 Annex para 18.` (key `programme.noSubmittedIrForCaAuth`)
   - **Article 6 trade flag without CA**: clear `cooperativeApproachId` on a programme (DB or admin tool) and retry. Toast: `Programme <id> is flagged as Article 6.2 (article6trade=true) but has no cooperativeApproachId. Link it to a cooperative approach before authorizing (Dec 2/CMA.3 Annex para 18).` (key `programme.article6CaRequiredForAuth`)
   Restore CA-001 to Active so downstream tests pass.
5. Attempt to authorize an already-authorised programme from the action buttons on `004`'s detail page (button label may be **Authorise** if visible).
   - Expected: 400 with "This project has already been authorised" toast.

**Pass criteria**: General card shows CA + Authorization Purpose on every Article 6.2 project; suspend/revoke/missing-IR/no-CA gates each fire with their specific message; double-authorize is rejected.

---

## 4. Credit issuance — structured ITMO serial + OMGE/SOP deductions (Decisions 2/CMA.3 ¶ 4, 3/CMA.3 ¶ 1, 6/CMA.4 Annex I ¶ 5)

**Login**: DNA Admin.

1. Sidebar → **Credits ▸ Credit Balance**. URL `/credits/balance`.
2. Filter / scroll to find blocks for project `004`. Expected: **3** rows:

   | Block ID | Account Type | Credit Amount | OMGE | SOP | Itmo Serial |
   |---|---|---|---|---|---|
   | `BLK-DEMO-D-HOLD` | Holding | 930 | ✓ | ✓ | `NG-tCO2e-1-004-2026-1-930` |
   | `BLK-DEMO-D-OMGE` | CancellationOMGE | 20 | ✓ | ✓ | `NG-tCO2e-1-004-2026-931-950` |
   | `BLK-DEMO-D-SOP` | CancellationSOP | 50 | ✓ | ✓ | `NG-tCO2e-1-004-2026-951-1000` |

3. Click on the Holding block → confirm the structured ITMO serial parses as `<party>-<unit>-<sectoralScope>-<projectId>-<vintage>-<startSerial>-<endSerial>`.
4. Verify ratio: 1000 issued × 2% = 20 OMGE, 1000 × 5% = 50 SOP, 1000 - 70 = 930 Holding. Auto-deductions reconcile.

**Pass criteria**: 3 rows visible with the exact split + flags; structured serial parses; arithmetic reconciles.

---

## 5. Credit transfer — synchronous design + Article 6.2 scope (Decision 2/CMA.3 Annex ¶ 1(a))

**Login**: PD Admin (Org A).

1. Sidebar → **Credits ▸ Credit Balance**. Should show only blocks owned by your org (companyId 1). Expected: same 3 blocks visible (the seed put the Holding block under Org A).
2. On the Holding row, click the **⋯** ellipsis action → **Transfer**. Modal opens.
3. Fill: recipient organisation = Org B (`palinda+dev2@xeptagon.com`), amount = `100`, remarks = "Manual QA transfer". Submit.
   - Expected: 200 toast. Sender's Holding block drops to 830. A new 100-credit Holding block appears owned by Org B (visible to DNA via Credits ▸ Credit Balance).
4. **Switch to DNA Admin** (logout + log in again). Sidebar → **Credits ▸ Credit Balance**. Filter to find the new 100-credit block — confirm projectRefId still `004`.
5. **Switch to PD Admin (Org A)**. Try to transfer 5000 from a block that has 830. Expected: 400 "notEnoughCreditAmount" toast.
6. Try to transfer to your own organisation (recipient = Org A). Expected toast: `You cannot transfer credits to your own organisation. Pick a different recipient.` (key `creditTransaction.selfTransferRejected`)
7. **Revoked-CA transfer block.** Drive a CA → Revoked, then attempt to transfer a block whose `cooperativeApproachId` matches it. Toast: `Credit block <blockId> was issued under cooperative approach <caId>, which has since been Revoked. ITMO transfers from a Revoked CA are not permitted (Draft -/CMA.5 para 21).` (key `creditTransaction.transferFromRevokedCa`)

**Pass criteria**: synchronous transfer flips ownership immediately; overdraw, self-transfer, and revoked-CA transfer all surface their specific rejection messages.

---

## 6. Retirement — six types + DNA approval flow (Decisions 2/CMA.3 ¶ 1, 4/CMA.6 Annex II)

**Login**: PD Admin (Org A).

1. Sidebar → **Credits ▸ Credit Balance**. On the Holding row → **⋯** → **Retire**. Modal opens.
2. Verify modal has **6** retirement type radios:
   - `USE_TOWARDS_NDC`
   - `FIRST_TRANSFER_FOR_OIMP`
   - `VOLUNTARY_CANCELLATIONS`
   - `OMGE_CANCELLATION`
   - `SOP_ADAPTATION`
   - `CROSS_BORDER_TRANSACTIONS`
3. Pick `USE_TOWARDS_NDC`, amount = `50`, remarks = "Manual QA". Submit. Expected: row appears in **Credits ▸ Retirements** with status Pending.
4. **Switch to DNA Admin**. Sidebar → **Credits ▸ Retirements**. Find the pending row → click **Approve**. Expected: toast success, status flips to Approved.
5. Sidebar → **Credits ▸ Credit Balance**. Filter `accountType=RetirementNDC`. Expected: a new 50-credit block in `RetirementNDC` (the type→AccountType map for `USE_TOWARDS_NDC`).
6. As PD Admin, attempt to retire 5000 from a block with 780. Expected: 400 toast.
7. Negative case: as PD Admin attempt to call `/performRetireAction` with `action=ACCEPT` (CASL — only DNA can approve). Skip if no UI surface; the e2e suite covers this.

**Pass criteria**: 6 types in modal; USE_TOWARDS_NDC lands in RetirementNDC; overdraw rejected.

---

## 7. Corresponding Adjustment — para 8 formula (Decision 2/CMA.3 ¶ 8)

**Login**: DNA Admin.

1. Sidebar → **Corresponding Adjustments**. Expected: 1 row (`CA-ADJ-001` Draft, CA-001, 2026).
2. Click row → detail page. Verify:
   - `firstTransferred`, `acquired`, `usedTowardsNDC` all present
   - `emissionsBalance = firstTransferred - acquired + usedTowardsNDC`
3. Click **Submit** → status flips Draft → Submitted.
4. Re-calc for the same `(CA-001, 2026)`: pick **Add New** → CA-001 → 2026 → SingleYear / Trajectory → Submit. Expected: a new `CA-ADJ-002` is created (no idempotency — by design, locks the no-idempotency invariant).
5. Edge case test (negative emissions balance): if you've recorded only acquisitions for a CA, `emissionsBalance` should be negative. Skip if seed data doesn't include it; the e2e suite covers it.

**Pass criteria**: formula correct; submit flips status; re-calc produces a distinct id.

---

## 8. AEF reporting — exports (Decision 4/CMA.6 Annex II)

**Login**: DNA Admin.

1. Sidebar → **Reports**. URL `/reports`.
2. Pick **Year** = `2026`, **Report type** = `HOLDINGS`, **File type** = `CSV` → **Download**. Expected: file downloads OR `400 nothingToExport` if year is empty.
3. Repeat for HOLDINGS × XLSX, ACTIONS × CSV, ANNUAL_INFORMATION × CSV.
4. Open ACTIONS CSV — each row should carry the structured `itmoSerial`, `actionType`, `cooperativeApproachId`, `acquiringPartyCountryCode`.
5. Open ANNUAL_INFORMATION CSV — `cumulativeAmount` column should be monotonically non-decreasing across rows sorted by `reportingYear`.

**Pass criteria**: 4 file types reachable; row content carries CA + serial; cumulativeAmount monotonic.

---

## 9. Safeguards risk register — monitoring + verification (UNDP SES)

Needs a **published Agriculture risk profile** first: as DNA, go to
`/riskProfileTemplates`, open or create the Agriculture template, add at least
one activity, two risks, two measures and one indicator to the draft, then
**Publish**. Note the version number the publish dialog reports — the register
pins to it and shows it in the step's helper text.

### 9.1 Developer fills the register

As **PD Admin**, on an **authorised** Agriculture project whose PDD carries a
safeguards screening, open the Monitoring Report and go to step **06
Safeguards**.

| # | Check | Expected |
|---|---|---|
| 1 | Sector field | Prefilled from the project and **read-only**. Not a dropdown. |
| 2 | Overall Risk Category | Prefilled from the PDD screening, with "Carried over from the PDD safeguards screening" beneath it. |
| 3 | Screening Document | Prefilled from the PDD; **not** marked required — clearing it must not block NEXT. |
| 4 | Helper text | Reports the profile's real counts, e.g. "Sector risk profile V3 loaded: 2 risks, 2 management measures, 1 monitoring indicator." Numbers must match what you published. |
| 5 | Add a risk | Project Activity → Risk are cascading: picking an activity narrows the risk list; picking a risk fills the SES standard chips **read-only**. |
| 6 | Impact + Probability | Choosing both shows "The impact and probability you chose suggest **Substantial**" (for 4 × 3) as a hint. **Significance must stay empty** — the matrix advises, it never prefills. |
| 7 | Measures | The measure dropdown offers only measures the profile links to *that* risk, plus **Other (not in the profile)**. |
| 8 | Measure → Other | A **Your Measure** text box appears with the blue notice about the library curator. |
| 9 | Indicators | Suggested indicators are labelled "… (suggested)". **Unit is disabled** and comes from the profile. The three criteria bands (Fail / Needs further work / Pass) show read-only beneath. |
| 10 | Evidence | A file upload *or* an external link, plus date, Produced By, and Who Can See It. |
| 11 | Submit | Report submits; no console error. |

Then in psql (`podman exec -it db psql -U root -d carbondev`):

```sql
SELECT "versionLabel", "cycleNumber", "revisionNumber", "isLatest", status,
       "riskCount", "measureCount", "indicatorCount", "derivedRiskCategory",
       "riskCategorySource", "profileAvailable"
  FROM project_ses_record WHERE "projectRefId" = '<refId>';
```

Expect `V1.0`, `isLatest = t`, `Submitted`, the counts you entered,
`derivedRiskCategory` equal to the highest significance you rated, and
`riskCategorySource = Pdd`.

```sql
SELECT "ownerScope", COALESCE("storageKey",''), COALESCE("externalUrl",'')
  FROM project_ses_evidence e JOIN project_ses_record r USING ("recordId")
 WHERE r."projectRefId" = '<refId>';
```

`storageKey` must be a **bare key** (`documents/…`), never an `http…` URL. A
URL here means the inbound `toStorageKey()` was skipped and every later
`getUrl()` will double-wrap it.

### 9.2 The "Other" measure reaches the curator

```sql
SELECT status, "itemType", "reportType", "submittedText"
  FROM risk_profile_review_queue_entry WHERE "projectRefId" = '<refId>';
```

Expect exactly one `Pending` / `Measure` / `MonitoringReport` row carrying your
free text. **Re-submit the same report and run it again — the count must not
go up**; the entry is keyed by a `sourceKey` hash so a resubmission of the same
document version is a no-op.

Then as DNA, open `/riskProfileTemplates` → the Agriculture template → **Review
Queue** tab. The entry should be listed and addable to a draft.

### 9.3 Certifier reviews it

As **IC Admin**, open the Verification Report for that project and go to step
**09 Safeguards**.

| # | Check | Expected |
|---|---|---|
| 1 | Every developer field | Disabled, showing exactly what the PD entered — including the risk statement, the measures and the indicator's value for the period. |
| 2 | Criteria bands | Visible beside each indicator, read-only. |
| 3 | Rating control | Pass / Needs further work / Fail per indicator, enabled. |
| 4 | Remarks (Optional) | One textarea at the foot of the step. |
| 5 | Submit | Report submits. |

```sql
SELECT a.scope, a.rating, a.comment, a."sourceDocumentVersion"
  FROM project_ses_assessment a JOIN project_ses_record r USING ("recordId")
 WHERE r."projectRefId" = '<refId>' ORDER BY a.scope;
```

Expect one `Indicator`-scope row per indicator you rated, plus one
`Record`-scope row with `rating` null carrying the Remarks text.

**Re-submit the verification report** (version 2) and re-run the query: the
version-1 rows must still be there alongside the new ones. That is the whole
reason the rating is a row keyed by the verification document's version rather
than a column on the indicator.

### 9.4 Version ladder

Walk it in order and check the label at each step:

| Step | Action | Expected register state |
|---|---|---|
| 1 | PD submits the monitoring report | `V1.0`, `isLatest = t`, `Submitted` |
| 2 | IC **rejects** it | `V1.0` → `Returned`, still `isLatest` |
| 3 | PD corrects and resubmits | `V1.1` with `supersedesRecordId` → V1.0; V1.0 now `Superseded` / `isLatest = f`; **exactly one** `isLatest` row for cycle 1 |
| 4 | IC **approves** | `V1.1` → `Accepted`; the label does **not** move |
| 5 | Verification completed, PD files the next monitoring report | `V2.0`, `supersedesRecordId` null, cycle 2 |

The step title shows the label it is working in — `Safeguards · V1.1` — so a
developer correcting a returned report can see which revision they are on.

### 9.5 Fallbacks and legacy projects

| # | Case | Expected |
|---|---|---|
| 1 | Sector with **no published profile** (e.g. a Waste project) | "No risk profile to load for this sector" banner; every picker is free text; all rows written `Custom`; submit is **not** blocked. |
| 2 | PDD **predates the safeguards section** (no screening) | Overall Risk Category is **editable**; the record stores `riskCategorySource = Developer`, not `Pdd`. |
| 3 | **Zero risks** | NEXT raises "No safeguards risks recorded for this period — continue?". Proceeding still writes a record, with `riskCount = 0`. "Collected and empty" has to stay distinguishable from "not collected". |
| 4 | **Legacy verification — do not skip this one** | Take a project whose monitoring report was submitted before this feature (or delete its `project_ses_record` row), and as IC walk the whole verification report **through to submit**. Step 09 must show "No safeguards data was recorded for this monitoring report" and must let you past. Neither stepper lets a user jump steps, so a step demanding data here would make the report unsubmittable. |
| 5 | Legacy **VIEW** mode | Open an old monitoring report read-only. Same notice, no crash. |
| 6 | Project already on **monitoring cycle 3** | Its first safeguards record is `V3.0`, not `V1.0`, and cycles 1–2 are simply absent. The register must read from the rows present, not from `1..max`. |

### 9.6 Risk Register and Risk Profile pages

`Safeguard (SES) → Risk Register`. One row per project, carrying the newest
register that project has filed. Do §9.4's version ladder first: the pages are
only interesting once a project has more than one version.

| # | Action | Expected |
|---|---|---|
| 1 | Open the list as **DNA** | One row per project with a register, never two. A project that filed V1.0 then corrected to V1.1 shows `V1.1` — the newest, not the first and not the live revision of cycle 1. A project that has never filed one is absent entirely. |
| 2 | Overall Risk Category column | The derived category (what the period's risks rolled up to). Where no risk was rated it falls back to the screened category, and where there is neither it reads **Not rated** — never Low. |
| 3 | Untick **Substantial** and **High** | Rows in those categories disappear. Untick every box: the list shows **everything** again, the same as all four ticked. |
| 4 | Type part of a project name, then pick a sector | The list narrows **as you type**, after a short pause — Enter and the magnifier only skip the wait. The project's reference matches too, which is what the Project Name column falls back to. Clearing the box with its × restores the list; so does clearing the sector. Sorting by Project Name, Latest Version or No. of Risks re-queries the server, and paging past page 1 keeps the sort. |
| 5 | Row menu → **View Risk Profile** | Opens the Risk Profile at the newest version, and does **not** also navigate to the project — the menu click must not reach the row. |
| 5a | Click anywhere else on a row | Opens that project's detail page (`/programmeManagement/view/<projectRefId>`), the same page the Project Details list opens. Project names are left-aligned, header and body, with the sort arrow still at the right edge of the header. |
| 6 | Version dropdown | Lists **every** version, newest first: `V2.0`, `V1.1 · <date>`, `V1.0`. The live one is marked `(latest)` and a rejected one is marked `Returned`. The superseded `V1.0` is there — it is the only surviving account of what was first submitted. |
| 7 | Switch to `V1.0` | The whole body repaints: the risks, measures, indicators and evidence **as that version was submitted**, not as the latest one reads. A version with fewer risks must not leave rows from the longer one on screen. |
| 8 | Read the body | It is the Verification Report's own safeguards step, read-only — same cards, same fields, same wording. Every developer field is disabled and nothing on the page can be saved. |
| 9 | A version that **was** verified | The certifier's per-risk verdict, the per-indicator ratings and the overall Remarks all show, and the header reads **Verified**. |
| 9a | Certifier **re-rates a risk** on the verification report | The Overall Risk Category in the header — and the one in the Risk Register column — move to the highest of the **final** ratings: the certifier's where they gave one, the developer's on the risks they passed over. Rating an indicator or writing a remark does **not** move it; only a risk verdict does. |
| 10 | A version that **never reached verification** | The same fields, all empty, and the header reads **Suspended before verification** — so "nobody has looked yet" never reads as "the certifier found nothing". |
| 11 | As **PD Admin** | The sidebar shows Risk Register (but not Risk Profile Template). The list holds only your own company's projects. |
| 12 | As **IC Admin** | The list holds only the projects you are assigned to as certifier — not every developer's. |
| 13 | Direct link to a project with no register | `/safeguards/riskRegister/<projectRefId>` shows "This project has not filed a safeguards register yet", not a spinner or an error. |

---

## 10. Cross-role permission spot-checks (CASL)

Log in as each role in turn and visit the URL. Pass criteria in the table.

| Role | Page | Pass criteria |
|---|---|---|
| **PD Admin** | `/cooperativeApproaches/viewAll` | List visible (read-allowed); **Add New** button absent |
| **PD Admin** | `/cooperativeApproaches/add` (force-navigate) | Form blocked or rejects on submit (403/401) |
| **PD Admin** | `/initialReports/viewAll` | sidebar item is **hidden**; force-navigation shows blank or empty list |
| **PD Admin** | `/correspondingAdjustments/viewAll` | sidebar item hidden; force-navigation 403 |
| **PD Admin** | `/reports` | sidebar item hidden; force-navigation 403 |
| **IC Admin** | `/credits/balance` | sidebar item hidden (only DNA + PD see it) |
| **PD Admin** | `/safeguards/riskProfileTemplate` (force-navigate) | 403 page — the template library is the registry's own, and only the Risk Register child is shared |
| **Any non-DNA/PD/IC role** | `/safeguards/riskRegister` (force-navigate) | 403 page; the sidebar entry is absent |
| **Ministry / API user** | `POST /national/projectSafeguards/register/query` (curl, with a logged-in token) | **403**, not a list. Ministry mirrors the DNA across most of the registry and is deliberately left out of safeguards; the route's guard only injects the CASL condition, so the refusal comes from the service. |
| **DNA ViewOnly** | `/cooperativeApproaches/viewAll` | List visible; **Add New** absent or disabled; status dropdowns disabled |
| **DNA ViewOnly** | `/programmeManagement/viewAll` | List visible; row click works; action buttons (Authorise/Issue) absent |
| **Ministry Admin** | All DNA pages | Visible (mirrors DNA Admin); action buttons present |

Spot-check 3-4 rows per session.

---

## 11. UI regression sentinels

These are the bugs we've already fixed; record any regression.

1. **`/programmeManagement/viewAll` empty state**: navigate as DNA, search for a non-existent project (e.g. `EMPTY-LIST-XXX`). Expected: Ant Design `.ant-empty` empty state, no white-screen crash.
2. **`/programmeManagement/view/<refId>` for a minimally-seeded project**: e.g. `view/004`. Expected: page renders; `projectProposalStage` null-safety holds.
3. **Project detail page with no `independentCertifiers`**: same project. Expected: "Independent Certifier: -" instead of a `.join()` crash.
4. **Sidebar role visibility** (final cross-check): PD Admin's sidebar should NOT show Reports / Corresponding Adjustments / Initial Reports.

---

## 12. Known UX gaps (don't flag as failures)

These are documented gaps in the registry today; record their state for the audit trail without raising new bugs:

- **IR /generate against a Revoked CA** — succeeds; no guard at `initial-report.service.ts`. The /authorize gate catches downstream consequences.
- **IR /update on a Submitted IR** — succeeds; only Published is locked at `initial-report.service.ts:184`.
- **Logout** — no `/auth/logout` endpoint. Tokens remain valid until natural expiry.
- **Acquisition (inbound ITMOs)** — no endpoint exists. Foreign-issued ITMOs cannot be ingested. Critical compliance gap.
- **CA optimistic locking** — no `@VersionColumn`; parallel `PUT /update` is last-write-wins.
- **Project detail page** — many fields show `undefined`/`-` because seed only fills the Article 6.2-relevant subset (geography, sectoralScope, dates).
- **Project detail page** — does NOT show project's linked IR; navigate via Initial Reports separately.
- **CA detail page** — no "Programmes / IRs under this CA" section. Cross-link manually.
- **Sidebar label** — `Project Details` is misleading; "Programmes" or "Projects" would map cleaner to the para 18 vocabulary.

---

## 13. Sign-off

Section | Pass / Fail / N/A | Notes
---|---|---
1 Cooperative Approach lifecycle | |
2 Initial Report (para 18) | |
3 Programme authorization | |
4 Credit issuance + serial + OMGE/SOP | |
5 Credit transfer | |
6 Retirement | |
7 Corresponding Adjustment | |
8 AEF reporting | |
9 Safeguards risk register | |
10 CASL spot-checks | |
11 UI regression sentinels | |

**Tester**: ____________  **Date**: ____________  **Build SHA**: `git rev-parse HEAD`

---

**Error message provenance.** The English text for every `<key>` reference in §1, §3, §5 lives in `backend/services/libs/shared/src/i18n/en/<namespace>.json` (resolved server-side via `helperService.formatReqMessagesString`). The web-side fallbacks for create/update toasts live in `web/public/locales/i18n/common/<lang>.json` under `cooperativeApproachCreateFailed` / `cooperativeApproachUpdateFailed`. Adding a new locale means translating those JSON files; the throw-sites stay unchanged.
