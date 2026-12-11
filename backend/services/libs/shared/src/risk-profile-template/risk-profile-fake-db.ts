import { FindOperator } from "typeorm";
import { RiskProfileTemplate } from "../entities/risk.profile.template.entity";
import { RiskProfileTemplateVersion } from "../entities/risk.profile.template.version.entity";
import { RiskProfileActivity } from "../entities/risk.profile.activity.entity";
import { RiskProfileRisk } from "../entities/risk.profile.risk.entity";
import { RiskProfileMeasure } from "../entities/risk.profile.measure.entity";
import { RiskProfileIndicator } from "../entities/risk.profile.indicator.entity";
import { RiskProfileRiskMeasureLink } from "../entities/risk.profile.risk.measure.link.entity";
import { RiskProfileRiskIndicatorLink } from "../entities/risk.profile.risk.indicator.link.entity";
import { RiskProfileReviewQueueEntry } from "../entities/risk.profile.review.queue.entry.entity";
import {
  RiskProfileItemStatus,
  RiskProfileVersionStatus,
} from "../enum/risk.profile.enum";
import { ProjectSectorEnum } from "../enum/project.sector.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";
import { CompanyRole } from "../enum/company.role.enum";
import { Role } from "../casl/role.enum";

// An in-memory stand-in for TypeORM's EntityManager and Repository, shared by the risk
// profile template specs.
//
// It exists because what is worth protecting in this feature is about ROWS - which rows a
// clone produces, which rows a diff notices, which rows an archive leaves alone - and a
// mock-call assertion would pass happily while the data was wrong.
//
// Test-only: excluded from the build in tsconfig.build.json alongside the spec files it
// serves, so none of it reaches the bundle.
//
// It implements only what the services under test actually call. An unrecognized SQL
// statement throws rather than returning an empty result, so a new query in the service
// shows up here as a failing test instead of as silently absent behaviour.

// ----------------------------------------------------------------- in-memory manager

const PRIMARY_KEY = new Map<any, string>([
  [RiskProfileTemplate, "templateId"],
  [RiskProfileTemplateVersion, "versionId"],
  [RiskProfileReviewQueueEntry, "entryId"],
]);
const pkOf = (entity: any): string => PRIMARY_KEY.get(entity) ?? "id";

// Applies a TypeORM-shaped `order` option. Later keys are applied first so the first key
// wins, which is how a multi-key ORDER BY reads.
function sortBy(rows: any[], order: any): any[] {
  const keys = Object.entries(order ?? {}).reverse();
  let out = rows;
  for (const [field, dir] of keys) {
    out = [...out].sort((a, b) =>
      dir === "DESC"
        ? b[field] > a[field]
          ? 1
          : b[field] < a[field]
          ? -1
          : 0
        : a[field] > b[field]
        ? 1
        : a[field] < b[field]
        ? -1
        : 0
    );
  }
  return out;
}

const ALL_ENTITIES = [
  RiskProfileTemplate,
  RiskProfileTemplateVersion,
  RiskProfileActivity,
  RiskProfileRisk,
  RiskProfileMeasure,
  RiskProfileIndicator,
  RiskProfileRiskMeasureLink,
  RiskProfileRiskIndicatorLink,
  RiskProfileReviewQueueEntry,
];

function matches(row: any, where: any): boolean {
  return Object.entries(where).every(([k, v]) => {
    // TypeORM's In() arrives as a FindOperator rather than a plain value. Without this
    // the comparison below is object-vs-scalar, which is false for every row - a batched
    // read would come back empty here while working against Postgres.
    if (v instanceof FindOperator) {
      if (v.type !== "in") {
        throw new Error(`FakeDb: unsupported find operator "${v.type}"`);
      }
      return (v.value as unknown[]).includes(row[k]);
    }
    return row[k] === v;
  });
}

export class FakeDb {
  private tables = new Map<any, any[]>();
  private seq = 0;

  constructor() {
    for (const e of ALL_ENTITIES) this.tables.set(e, []);
  }

  uuid(prefix = "id"): string {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  rows(entity: any): any[] {
    return this.tables.get(entity)!;
  }

  // Direct store access, for arranging state and asserting on it without going through
  // the service under test. Returns the live rows, so tests can mutate a draft in place.
  find(entity: any, where: any = {}): any[] {
    return this.rows(entity).filter((r) => matches(r, where));
  }

  manager: any = {
    find: async (entity: any, opts: any = {}) => {
      let out = this.rows(entity)
        .filter((r) => matches(r, opts.where ?? {}))
        .map((r) => ({ ...r }));
      out = sortBy(out, opts.order);
      return opts.take === undefined ? out : out.slice(0, opts.take);
    },

    findOne: async (entity: any, opts: any = {}) => {
      const hit = this.rows(entity).find((r) => matches(r, opts.where ?? {}));
      return hit ? { ...hit } : null;
    },

    getRepository: (entity: any) => ({
      findOne: async (opts: any = {}) => {
        const hit = this.rows(entity).find((r) => matches(r, opts.where ?? {}));
        return hit ? { ...hit } : null;
      },
    }),

    save: async (entity: any, obj: any) => {
      const pk = pkOf(entity);
      const existing = obj[pk]
        ? this.rows(entity).find((r) => r[pk] === obj[pk])
        : undefined;
      if (existing) {
        Object.assign(existing, obj);
        return { ...existing };
      }
      const row = { ...obj, [pk]: obj[pk] ?? this.uuid(pk) };
      this.rows(entity).push(row);
      return { ...row };
    },

    insert: async (entity: any, payload: any) => {
      const pk = pkOf(entity);
      const list = Array.isArray(payload) ? payload : [payload];
      for (const obj of list) {
        this.rows(entity).push({ ...obj, [pk]: obj[pk] ?? this.uuid(pk) });
      }
      return { identifiers: [] };
    },

    update: async (entity: any, criteria: any, patch: any) => {
      const where =
        typeof criteria === "string" || typeof criteria === "number"
          ? { [pkOf(entity)]: criteria }
          : criteria;
      const hits = this.rows(entity).filter((r) => matches(r, where));
      for (const r of hits) Object.assign(r, patch);
      return { affected: hits.length };
    },

    delete: async (entity: any, criteria: any) => {
      const where =
        typeof criteria === "string" || typeof criteria === "number"
          ? { [pkOf(entity)]: criteria }
          : criteria;
      const keep = this.rows(entity).filter((r) => !matches(r, where));
      const removed = this.rows(entity).length - keep.length;
      this.tables.set(entity, keep);
      return { affected: removed };
    },

    // Only the statements the service actually issues: the counter read, the counter
    // write, and the bare row lock. Anything else is a test-maintenance signal.
    query: async (sql: string, params: any[] = []) => {
      const counterRead = sql.match(
        /SELECT "(\w+)" AS seq FROM "risk_profile_template"/
      );
      if (counterRead) {
        const row = this.rows(RiskProfileTemplate).find(
          (r) => r.templateId === params[0]
        );
        return row ? [{ seq: row[counterRead[1]] }] : [];
      }

      const counterWrite = sql.match(
        /UPDATE "risk_profile_template" SET "(\w+)" = \$1 WHERE "templateId" = \$2/
      );
      if (counterWrite) {
        const row = this.rows(RiskProfileTemplate).find(
          (r) => r.templateId === params[1]
        );
        if (row) row[counterWrite[1]] = params[0];
        return [];
      }

      if (/SELECT 1 FROM "risk_profile_template"/.test(sql)) {
        const row = this.rows(RiskProfileTemplate).find(
          (r) => r.templateId === params[0]
        );
        return row ? [{ "1": 1 }] : [];
      }

      throw new Error(`unexpected SQL in test: ${sql}`);
    },

    // No rollback: every test expecting a rejection is arranged so the throw lands before
    // any write, which is the same ordering the production transaction relies on.
    transaction: async (fn: any) => fn(this.manager),
  };

  repo(entity: any): any {
    return {
      manager: this.manager,
      findOne: async (opts: any = {}) => {
        const hit = this.rows(entity).find((r) => matches(r, opts.where ?? {}));
        return hit ? { ...hit } : null;
      },
      find: async (opts: any = {}) => {
        const out = this.rows(entity)
          .filter((r) => matches(r, opts.where ?? {}))
          .map((r) => ({ ...r }));
        return sortBy(out, opts.order);
      },
      count: async (opts: any = {}) =>
        this.rows(entity).filter((r) => matches(r, opts.where ?? {})).length,
      update: async (criteria: any, patch: any) =>
        this.manager.update(entity, criteria, patch),
    };
  }
}

// ----------------------------------------------------------------- fixtures
//
// One sector's template, shared by every risk profile spec so they all seed the same
// shape. `db` is a live binding: call resetDb() in beforeEach and every seed below
// writes into the fresh store.

export let db: FakeDb;

export function resetDb(): FakeDb {
  db = new FakeDb();
  resetLedger();
  return db;
}

export const dnaAdmin: any = {
  id: 1,
  name: "registry admin",
  companyRole: CompanyRole.DESIGNATED_NATIONAL_AUTHORITY,
  role: Role.Admin,
};
export const dnaViewOnly: any = { ...dnaAdmin, role: Role.ViewOnly };
export const developerAdmin: any = {
  ...dnaAdmin,
  companyRole: CompanyRole.PROJECT_DEVELOPER,
};

// Records what publish wrote, and can be told to fail so the "a ledger hiccup must not
// undo a publish" path is exercised rather than assumed.
export class FakeLedger {
  riskProfileTemplateTable = "risk_profile_template";
  records: any[] = [];
  createdTables: string[] = [];
  createdIndexes: string[] = [];
  failCreateTable = false;
  failInsert = false;

  async createTable(tableName?: string) {
    this.createdTables.push(tableName);
    // PgSqlLedgerService.createTable issues CREATE SEQUENCE without IF NOT EXISTS, so a
    // second call really does throw in production. Modelled here on purpose.
    if (this.failCreateTable) throw new Error("sequence already exists");
  }

  async createIndex(col: string, tableName?: string) {
    this.createdIndexes.push(`${tableName}.${col}`);
  }

  async insertRecord(doc: any, tableName?: string) {
    if (this.failInsert) throw new Error("ledger unavailable");
    this.records.push({ tableName, doc });
  }
}

export let ledger: FakeLedger;

function resetLedger(): FakeLedger {
  ledger = new FakeLedger();
  return ledger;
}

export const helperService: any = {
  formatReqMessagesString: (key: string, args: any[]) =>
    `${key}${args?.length ? `:${args.join(",")}` : ""}`,
};


// A minimal valid rubric, for specs that create or update an indicator and are not
// themselves testing the rubric - most of them. Spread it and override just the field
// under test.
export const DEFAULT_RUBRIC = {
  type: RiskIndicatorType.PASS_FAIL,
  criteria: { fail: "Not met", pass: "Met" },
};

export const TEMPLATE_ID = "tpl-agri";
export const V1 = "ver-1";
export const V2 = "ver-2";

export function seedTemplate(overrides: Partial<RiskProfileTemplate> = {}) {
  db.rows(RiskProfileTemplate).push({
    templateId: TEMPLATE_ID,
    sector: ProjectSectorEnum.AGRICULTURE,
    activeVersionId: V1,
    draftVersionId: null,
    nextActivitySeq: 0,
    nextRiskSeq: 0,
    nextMeasureSeq: 0,
    nextIndicatorSeq: 0,
    ...overrides,
  });
}

export function seedVersion(
  versionId: string,
  versionNumber: number,
  status: RiskProfileVersionStatus
) {
  db.rows(RiskProfileTemplateVersion).push({
    versionId,
    templateId: TEMPLATE_ID,
    versionNumber,
    status,
    releaseNote: null,
    clonedFromVersionId: null,
  });
}

const codeSeqOf = (code: string) => Number(code.replace(/\D/g, ""));

export function seedActivity(versionId: string, code: string, overrides: any = {}) {
  db.rows(RiskProfileActivity).push({
    id: db.uuid("act"),
    templateId: TEMPLATE_ID,
    versionId,
    code,
    codeSeq: codeSeqOf(code),
    name: `activity ${code} name`,
    description: `activity ${code}`,
    sortOrder: 0,
    status: RiskProfileItemStatus.ACTIVE,
    ...overrides,
  });
}

export function seedRisk(
  versionId: string,
  code: string,
  activityCode: string,
  overrides: any = {}
) {
  db.rows(RiskProfileRisk).push({
    id: db.uuid("risk"),
    templateId: TEMPLATE_ID,
    versionId,
    code,
    codeSeq: codeSeqOf(code),
    description: `risk ${code}`,
    activityCode,
    sesStandards: [SesStandard.S5_DISPLACEMENT],
    sortOrder: 0,
    status: RiskProfileItemStatus.ACTIVE,
    ...overrides,
  });
}

export function seedMeasure(versionId: string, code: string, overrides: any = {}) {
  db.rows(RiskProfileMeasure).push({
    id: db.uuid("meas"),
    templateId: TEMPLATE_ID,
    versionId,
    code,
    codeSeq: codeSeqOf(code),
    description: `measure ${code}`,
    sortOrder: 0,
    status: RiskProfileItemStatus.ACTIVE,
    ...overrides,
  });
}

export function seedIndicator(versionId: string, code: string, overrides: any = {}) {
  db.rows(RiskProfileIndicator).push({
    id: db.uuid("ind"),
    templateId: TEMPLATE_ID,
    versionId,
    code,
    codeSeq: codeSeqOf(code),
    description: `indicator ${code}`,
    unit: RiskIndicatorUnit.PERCENTAGE,
    target: "100%",
    meansOfVerification: ["Field visit"],
    type: RiskIndicatorType.PASS_FAIL,
    criteria: { fail: "Not met", pass: "Met" },
    sexDisaggregated: false,
    dataSourceHint: null,
    sortOrder: 0,
    status: RiskProfileItemStatus.ACTIVE,
    ...overrides,
  });
}

export function seedMeasureLink(versionId: string, riskCode: string, measureCode: string) {
  db.rows(RiskProfileRiskMeasureLink).push({
    id: db.uuid("mlink"),
    templateId: TEMPLATE_ID,
    versionId,
    riskCode,
    measureCode,
  });
}

export function seedIndicatorLink(
  versionId: string,
  riskCode: string,
  indicatorCode: string,
  sortOrder = 0
) {
  db.rows(RiskProfileRiskIndicatorLink).push({
    id: db.uuid("ilink"),
    templateId: TEMPLATE_ID,
    versionId,
    riskCode,
    indicatorCode,
    sortOrder,
  });
}

// A complete, published V1: one activity, one risk, one measure, one indicator, linked.
//
// The counters are set to match the codes seeded below. They have to be: they are a
// high-water mark, so a template holding M01 with nextMeasureSeq still at 0 is a state
// the service can never produce, and a fixture in that state would let a code be
// re-issued.
export function seedPublishableV1() {
  seedTemplate({
    nextActivitySeq: 1,
    nextRiskSeq: 1,
    nextMeasureSeq: 1,
    nextIndicatorSeq: 1,
  });
  seedVersion(V1, 1, RiskProfileVersionStatus.ACTIVE);
  seedActivity(V1, "A1");
  seedRisk(V1, "R01", "A1");
  seedMeasure(V1, "M01");
  seedIndicator(V1, "SES1");
  seedMeasureLink(V1, "R01", "M01");
  seedIndicatorLink(V1, "R01", "SES1", 0);
}

export const row = (entity: any, where: any = {}) => db.find(entity, where)[0];
