# Manual QA — Safeguards: Risk Profile Template (SES step 1)

**Audience**: a manual tester walking through the registry-admin side of the UNDP Social &
Environmental Safeguards feature against a running dev stack.

**Scope**: step 1 only — the per-sector template library a DNA admin authors, versions and
publishes. The project-side **Risk Register** that consumes a published template, and that
produces the Review Queue entries triaged below, is **step 2 and does not exist yet**.

---

## 0. Pre-flight

1. Bring the stack up:
   ```
   podman-compose up -d db national web
   ```
2. Open `http://localhost:3030` and sign in as a **DNA Root or Admin** user. The root
   user's generated password is printed in the `national` container logs — grep for
   `Password (temporary)`.
3. **Check the two partial unique indexes exist.** In a dev database built by TypeORM
   `synchronize` rather than by the migration, they will be **missing**: neither entity
   decorators nor `synchronize` can express a partial index, so the "one draft per
   template" and "one active per template" guarantees degrade silently to
   application-level only.
   ```
   podman exec db psql -U root -d carbondev -c \
     "select indexname from pg_indexes where tablename='risk_profile_template_version';"
   ```
   Expect `UQ_risk_profile_one_draft_per_template` and
   `UQ_risk_profile_one_active_per_template`. If they are absent:
   ```
   podman exec db psql -U root -d carbondev -c \
     "CREATE UNIQUE INDEX IF NOT EXISTS \"UQ_risk_profile_one_draft_per_template\" ON \"risk_profile_template_version\" (\"templateId\") WHERE \"status\" = 'Draft';"
   podman exec db psql -U root -d carbondev -c \
     "CREATE UNIQUE INDEX IF NOT EXISTS \"UQ_risk_profile_one_active_per_template\" ON \"risk_profile_template_version\" (\"templateId\") WHERE \"status\" = 'Active';"
   ```
   A deployment that runs `yarn migration:run` gets both from
   `src/migrations/1788100000000-RiskProfileTemplates.ts` and needs none of this.
4. **If this dev database was `synchronize`d before the SES-data-model reconciliation**
   (global indicator codes; the indicator rubric columns `type`/`criteria`/
   `sexDisaggregated`/`dataSourceHint`; SES standards stored as codes, not labels), its
   nine tables are the **old** shape and `synchronize` will not alter an existing enum or
   add the new columns on its own. Drop and let it resync, then redo step 3 above:
   ```
   podman exec db psql -U root -d carbondev -c "
     DROP TABLE IF EXISTS risk_profile_review_queue_entry, risk_profile_risk_indicator_link,
       risk_profile_risk_measure_link, risk_profile_indicator, risk_profile_measure,
       risk_profile_risk, risk_profile_activity, risk_profile_template_version,
       risk_profile_template CASCADE;
     DROP TYPE IF EXISTS risk_profile_risk_sesstandards_enum, risk_profile_indicator_type_enum;"
   ```
   A fresh install that has never synced this feature needs none of this.

There is **no seed data** for this feature: templates are authored by hand, so step 1
below starts from an empty table.

## Accounts

| Role | What they should see |
|---|---|
| DNA Root / Admin | Safeguards (SES) menu; can create, edit, archive, publish |
| DNA Manager / ViewOnly | Safeguards (SES) menu; read only — no Create/Publish buttons |
| Project Developer / Independent Certifier | **No** Safeguards (SES) menu; API reads allowed, writes 403 |
| Ministry / ClimateFund / ExecutiveCommittee | Nothing — no menu, no API access |

---

## 1. Create a template

1. **Safeguards (SES) → Risk Profile Templates**. The table is empty and the footer lists
   every sector without a template ("Projects in those sectors cannot load a risk
   profile").
2. **Create Template → Agriculture**. You land directly in the **V1 draft** editor.
3. Back on the list, Agriculture now shows `ACTIVE VERSION —` and `DRAFT V1`: nothing is
   visible to projects until a version is published.
4. **Create Template** again — Agriculture is no longer offered. One template per sector.

## 2. Author the V1 draft

Add, in this order (each must appear in its tab **immediately** — this is the
read-your-writes check that justified keeping drafts out of the ledger):

1. **Project Activities** → add one. It gets code `A1`. The dialog asks for a **Name**
   (short, required, max 200) as well as a Description — activities are the only kind with
   both. Give them visibly different text, e.g. name `Project preparation`, description
   `Tenure mapping, consultation, GRM set-up and screening`.
2. **Management Measures** → add one. Code `M01`.
3. **Indicators** → add one: unit `%`, target `100%`, two means of verification, scoring
   type **Pass / fail** with a Fail and a Pass band filled in, and a data source note.
   All three bands are offered for **either** scoring type; what changes is whether the
   middle one is required. Switch the type to **Progressive** and confirm **Needs-work**
   becomes required (submitting without it is refused); switch back to **Pass / fail** and
   confirm it is still offered but optional — a pass_fail indicator saves both with and
   without it.
4. **Risks** → add one. Pick activity `A1` — the picker reads `A1 · Project preparation`,
   the **name**, not the description. Add at least one SES standard, measure `M01` and the
   indicator just created. Code `R01`.

Checks:
- No dialog ever offers a **Code** field. Codes are allocated server-side.
- The **Activities** tab lists the name, with the description on hover. Searching the tab
  matches text in either field.
- The Add/Edit dialogs for **risk, measure and indicator** have **no** Name field — only
  activities do.
- Try adding a risk with no SES standard — the form refuses.
- **Codes are per template, all four kinds.** A fresh template's first indicator is
  `SES1`, just as its first activity is `A1`. Confirm it by creating a second template in
  a different sector and adding an indicator there — it is `SES1` too, not a continuation
  of the first template's numbering. Two templates holding an `SES1` is correct: a code
  identifies an item only together with the version it belongs to.
  *(On a DB that predates this change, existing indicators keep whatever numbers the old
  registry-wide sequence gave them, so an older template may still start at `SES7`. Only
  newly allocated codes follow the per-template rule.)*
- The SES standards picker shows **labels** ("Human rights", "S5 Displacement") but the
  API stores **codes** (`P-HR`, `S5`) — check the network payload if verifying this.

## 3. Publish V1

1. **Publish**. The dialog shows `+1` for each kind added and no warnings.
2. Confirm. The list shows `ACTIVE VERSION V1`, `DRAFT —`.
3. The editor header's **ledger reference** now shows a value. Confirm one ledger record
   per publish:
   ```
   podman exec db psql -U root -d carbondevEvents -c \
     "select data->>'txId', data->>'sector', data->>'versionNumber' from risk_profile_template;"
   ```
   The `txId` field is load-bearing: `PgSqlLedgerService.getUniqueIndex` falls back to
   `data->>'txId'` for tables it does not know by name, so a record without it would be
   invisible to `fetchRecords`.
4. Try **Publish** again — there is no draft, so there is nothing to publish.

## 4. Open V2 and change things

1. **Create draft**. V2 appears, deep-copied from V1; every item from V1 is present with
   the same codes.
2. Edit the measure's wording.
3. Add a second risk — it gets `R02`, not a reused `R01`. Codes are a high-water mark.
4. Archive `R01` with a reason.
5. Reorder the risk's indicators with the ◀ ▶ buttons on the ordered tags.
6. Turn on **Show archived** — `R01` appears greyed with an `Archived` tag; its tooltip
   carries the reason. **Restore** puts it back, links intact.

Archive rules worth exercising:
- Archiving **activity `A1` while a risk on it is active is refused**, and the message
  names the risk codes. Archive the risks first.
- Archiving the **last** risk on an activity **is allowed** — refusing it would deadlock,
  since the activity cannot be archived while a risk on it is active. It shows up as an
  `activityWithoutRisks` warning on the publish preview instead.
- Archiving a measure does **not** remove it from the risk that referenced it. The link
  survives so Restore is clean; the publish snapshot drops it.

## 5. Publish V2 and read V1 back

1. **Publish** → the preview reports exactly `+1 risk added`, `~1 measure edited`,
   `−1 risk archived`, plus any coverage warnings. Coverage warnings are **advisory**:
   publishing proceeds.
2. Switch the version selector to **V1**. The archived risk is still there and the measure
   still has its **old** wording. This is the point of copy-on-draft-create: a published
   version keeps reading exactly as it was published, forever.
3. V1's status is now `Superseded`, V2 is `Active`.

### Renaming an activity counts as a change

Worth its own pass, because `name` sits outside the shared description comparison the
publish diff is built on — if its branch is missing, a rename looks like no change at all
and the publish is refused as empty.

1. **Create draft** (V3). Change **only** the activity's Name, leaving its description
   alone.
2. **Publish** → the preview lists the activity under *Edited* with `(name)`, identifies it
   by its **new** name, and the Publish button is enabled.
3. After publishing, the ledger record for V3 carries the name. The ledger lives in a
   separate `<database>Events` database — `carbondevEvents` locally — and stores each
   record in a `data` jsonb column:
   ```
   docker exec db psql -U root -d carbondevEvents -c      "SELECT jsonb_pretty(data->'snapshot'->'activities') FROM risk_profile_template       ORDER BY hash DESC LIMIT 1;"
   ```
   Each activity object must have `name` beside `code` and `description`. Anything missing
   from this snapshot is lost for good — it is the immutable published record.

## 6. Discard a draft

1. **Create draft** (V3), add something, then **Discard draft**. V3 and everything in it
   is gone; V2 is untouched and still Active.
2. A **V1** draft cannot be discarded — the sector would be left with no template at all.
3. **The discarded draft's codes come back.** Create draft V4 and add one activity, one
   risk, one measure and one indicator — note the four codes. Discard V4, create V5, and
   add one of each again: they take **the same four codes**, not the next ones up. The
   codes a discarded draft took belong to nothing, so they are free again.
4. **Archiving does not free a code.** In a draft, archive an existing item and discard
   the draft. The next item of that kind still gets a *new* code — the archived item is
   still there in the Active version and still owns its code.
5. **A review entry folded into a discarded draft returns to the queue.** With a Pending
   entry in the Review Queue tab, approve it into a draft, then discard that draft: the
   entry is Pending again, with the developer's original text intact, ready for the next
   draft. (Needs a seeded entry — the producer is SES step 2 and does not exist yet.)

## 7. Permissions

1. Sign in as **DNA ViewOnly**: the menu and pages are there; Create Template, Create
   draft, Publish, the row menus and all dialogs are absent.
2. Sign in as a **Project Developer**: the Safeguards (SES) menu is absent. Then:
   ```
   curl -X POST http://localhost:3000/national/riskProfileTemplate/create \
     -H "Authorization: Bearer <PD token>" -H "Content-Type: application/json" \
     --form-string 'sector=Energy'
   ```
   expect **403**, while `POST riskProfileTemplate/query` succeeds.
3. `POST riskProfileReviewQueue/query` as a PD must be **403**: the queue is a separate
   CASL subject precisely so that reading templates never implies seeing other companies'
   submissions.

## 8. Review Queue — no producer in step 1

The queue has **no producer** until step 2, so it stays empty and its empty state says so.
To exercise the tab now, insert an entry directly:

```
podman exec db psql -U root -d carbondev -c "
INSERT INTO risk_profile_review_queue_entry
  (sector, \"templateId\", \"itemType\", \"submittedText\", \"projectRefId\", \"projectName\",
   \"reportType\", \"linkedToType\", \"linkedToCodes\", \"submittedBy\", \"submittedTime\",
   status, \"sourceKey\")
SELECT 'Agriculture', t.\"templateId\", 'MEASURE',
       'Fence the water point before the dry season',
       'CA0004-VU', 'Vanuatu water access', 'PDD', 'RISK', ARRAY['R02'],
       'developer@example.test', (extract(epoch from now())*1000)::bigint,
       'Pending', 'manual-qa-1'
FROM risk_profile_template t WHERE t.sector = 'Agriculture';"
```

Then check:
1. The **Review Queue** tab lists it, with a pending badge on the tab label.
2. With **no open draft**, Review → Add to template says *"Create a draft before adding
   entries to the template"* rather than letting you fill in a form that cannot be
   submitted.
3. Create a draft, then **Add to template**. The measure is created in the draft with the
   next code and is **added to** risk `R02`'s existing measures, not substituted for them.
   The entry becomes `Added` and records the resulting code. The description is editable
   on the way in — the registry rewords for the library, while the developer's own report
   keeps what they typed.
4. **Reject** another entry: the reason is required and is stored (it is shared with the
   submitter).
5. A second decision on the same entry is refused — one conditional `UPDATE` decides it,
   so a double click cannot overwrite the first reviewer's decision.
6. Re-run the `INSERT` above verbatim. The unique `sourceKey` rejects it. Step 2's
   `enqueue()` relies on this and treats the conflict as success, so re-saving a PDD does
   not queue the same sentence twice.
7. Repeat the `INSERT` with `'itemType' = 'INDICATOR'` and try **Add to template**
   *without* filling in the scoring type and criteria fields that only an indicator entry
   shows. Expect a 400 naming the entry: the queue never carries a rubric — a developer's
   "Other" submission is just a sentence — so the reviewer must always supply one for an
   indicator, unlike a measure or risk entry, which needs nothing extra.

Clean up:
```
podman exec db psql -U root -d carbondev -c \
  "DELETE FROM risk_profile_review_queue_entry WHERE \"sourceKey\" LIKE 'manual-qa-%';"
```

---

## Known gaps

- **No Playwright coverage.** Worth adding once step 2 makes the feature reachable
  end-to-end; see `docs/testing/e2e-coverage.md`.
- **Review Queue has no producer**, so everything in §8 is driven by hand-inserted rows.
  Step 2 should inherit §8 as a real test once the project risk register raises entries.
- **French and Spanish strings** for the `riskProfileTemplate` namespace are not
  translated; only `en.json` ships. The nav labels in `nav/{es,fr}.json` are English
  placeholders.
- `SesStandard` is a **per-country customization point**. Adding a value needs the
  enum rename/recreate migration dance — see
  `src/migrations/1787600000000-CaSubmittedStatusAndEntitySubmission.ts`.
