import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { randomBytes, randomInt } from "crypto";
import e from "express";
import { QueryDto } from "../dto/query.dto";
import { StatList } from "../dto/stat.list.dto";
import { ProgrammeStage } from "../enum/programme-status.enum";
import { Stat } from "../dto/stat.dto";
import { chartStatsRequestDto } from "../dto/chartStats.request.dto";
import { ConfigService } from "@nestjs/config";
import { I18nService } from "nestjs-i18n";
import { programmeStatusRequestDto } from "../dto/programmeStatus.request.dto";
import { Integer } from "ion-js/dist/commonjs/es6/dom";
import { EntityMetadata, ObjectLiteral } from "typeorm";
import { ColumnMetadata } from "typeorm/metadata/ColumnMetadata";
import { COLUMN_KEY_PATTERN, SORT_COL_PATTERN } from "./sql-identifier";

/**
 * The entity (or entities, for a query that joins without a table prefix)
 * whose columns a client filter may reference. Pass the query's repository
 * metadata, e.g. `this.userRepo.metadata`.
 */
export type FilterColumns = EntityMetadata | EntityMetadata[];

/**
 * A WHERE clause with every client-supplied value bound as a named parameter
 * (`:flt_0`, `:flt_1`, ...) instead of being written into the SQL text.
 * Spread it into a query builder: `qb.where(...clause)`.
 */
export type WhereClause = [sql: string, params: ObjectLiteral];

interface BindContext {
  params: ObjectLiteral;
}

@Injectable()
export class HelperService {
  constructor(
    private configService: ConfigService,
    private i18n: I18nService
  ) {}

  public isBase64(text: string): boolean {
    return Buffer.from(text, "base64").toString("base64") === text;
  }

  public enumToString(enumObj, value) {
    const keys = Object.keys(enumObj);
    for (const key of keys) {
      if (enumObj[key] === value) {
        return key;
      }
    }
    return null; // Or throw an error if the value is not found
  }

  public generateRandomNumber(length = 6) {
    var text = "";
    var possible = "123456789";
    for (var i = 0; i < length; i++) {
      var sup = Math.floor(Math.random() * possible.length);
      text += i > 0 && sup == i ? "0" : possible.charAt(sup);
    }
    return Number(text);
  }

  public halfUpToPrecision(value: number, precision: number = 2) {
    if (precision > 0) {
      return parseFloat((value * 10 ** precision).toFixed(0)) / 10 ** precision;
    } else if (precision == 0) {
      return parseFloat(value.toFixed(0));
    }
    return value;
  }

  // Everything a client can influence in a filter (key, operation,
  // keyOperation, value) is either checked against an allowlist or escaped
  // here; none of it may reach the SQL text as-is.
  private static readonly ALLOWED_OPERATORS = [
    "=",
    "!=",
    "<>",
    ">",
    "<",
    ">=",
    "<=",
    "like",
    "not like",
    "ilike",
    "not ilike",
    "in",
    "not in",
    "any",
    "@>",
  ];
  // Never filterable or sortable: password LIKE 'a%' would leak a value one
  // character at a time. select: false columns are excluded as well.
  private static readonly SENSITIVE_COLUMNS = new Set([
    "password",
    "apiKey",
    "token",
  ]);
  private static readonly JSON_TYPES = new Set(["json", "jsonb", "simple-json"]);
  private readonly allowedColumnCache = new WeakMap<
    EntityMetadata,
    Map<string, ColumnMetadata>
  >();
  private static readonly ALLOWED_KEY_OPERATIONS = [
    "LOWER",
    "UPPER",
    "CARDINALITY",
  ];

  private invalidFilter(what: string): never {
    throw new HttpException(`Invalid filter ${what}`, HttpStatus.BAD_REQUEST);
  }

  private escapeLiteral(value: any): string {
    return String(value).replace(/'/g, "''");
  }

  // Columns of one entity that a client may filter on, keyed by both the
  // database name (what ends up in the SQL) and the property name.
  private allowedColumnsOf(metadata: EntityMetadata): Map<string, ColumnMetadata> {
    let allowed = this.allowedColumnCache.get(metadata);
    if (!allowed) {
      allowed = new Map();
      for (const c of metadata.columns) {
        if (c.isSelect === false) continue;
        if (
          HelperService.SENSITIVE_COLUMNS.has(c.propertyName) ||
          HelperService.SENSITIVE_COLUMNS.has(c.databaseName)
        ) {
          continue;
        }
        allowed.set(c.databaseName, c);
        allowed.set(c.propertyName, c);
      }
      this.allowedColumnCache.set(metadata, allowed);
    }
    return allowed;
  }

  /**
   * Throws 400 unless `col` is a client-usable column of the given entity
   * (not hidden with select: false, not on the sensitive list). For sort keys
   * that are built into ORDER BY by hand, e.g. `"user"."${key}"`.
   */
  public assertColumnAllowed(col: string, columns: FilterColumns, what = "sort key") {
    this.validateKey(col, columns, what);
  }

  /**
   * Throws 400 unless the sort key is a client-usable column of the entity or
   * one of `extraKeys` (aliases the endpoint maps itself, e.g. totals).
   */
  public assertSortKey(
    sort: { key?: string } | undefined | null,
    columns: FilterColumns,
    extraKeys: readonly string[] = []
  ) {
    const key = sort?.key;
    if (key === undefined || key === null || key === "") {
      return;
    }
    if (extraKeys.includes(key)) {
      return;
    }
    this.validateKey(key, columns, "sort key");
  }

  private validateKey(col: any, columns: FilterColumns, what = "filter key"): string {
    if (typeof col !== "string" || !COLUMN_KEY_PATTERN.test(col)) {
      throw new HttpException(`Invalid ${what}`, HttpStatus.BAD_REQUEST);
    }
    if (!columns || (Array.isArray(columns) && columns.length === 0)) {
      // Programming error: every caller must say which entity it queries.
      throw new Error("generateWhereClause called without column metadata");
    }
    const [base, jsonPath] = col.split("->>");
    let column: ColumnMetadata | undefined;
    for (const m of Array.isArray(columns) ? columns : [columns]) {
      column = this.allowedColumnsOf(m).get(base);
      if (column) break;
    }
    if (
      !column ||
      (jsonPath !== undefined && !HelperService.JSON_TYPES.has(String(column.type)))
    ) {
      throw new HttpException(
        `Invalid ${what} "${col.slice(0, 64)}"`,
        HttpStatus.BAD_REQUEST
      );
    }
    return col;
  }

  private validateOperation(operation: any): string {
    const op =
      typeof operation === "string"
        ? operation.trim().replace(/\s+/g, " ").toLowerCase()
        : undefined;
    if (!op || !HelperService.ALLOWED_OPERATORS.includes(op)) {
      this.invalidFilter("operation");
    }
    return op;
  }

  private validateKeyOperation(keyOperation: any): string {
    const fn = typeof keyOperation === "string" ? keyOperation.toUpperCase() : "";
    if (!HelperService.ALLOWED_KEY_OPERATIONS.includes(fn)) {
      this.invalidFilter("keyOperation");
    }
    return fn;
  }

  private prepareValue(value: any, table?: string, toLower?: boolean) {
    if (value instanceof Array) {
      return "(" + value.map((e) => `'${this.escapeLiteral(e)}'`).join(",") + ")";
    } else if (typeof value === "string") {
      if (value === "NULL") {
        return value;
      }
      if (toLower != true) {
        return "'" + this.escapeLiteral(value) + "'";
      } else {
        return "LOWER('" + this.escapeLiteral(value) + "')";
      }
    } else if (value instanceof Date) {
      return "'" + value.toISOString() + "'";
    } else if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        this.invalidFilter("value");
      }
      return value;
    } else if (typeof value === "object" && value !== null) {
      this.invalidFilter("value");
    }
    return value;
  }

  private prepareKey(col: string, columns: FilterColumns, table?: string) {
    this.validateKey(col, columns);
    let key;
    if (col.includes("->>")) {
      const parts = col.split("->>");
      key = `"${parts[0]}"->>'${parts[1]}'`;
    } else {
      key = `"${col}"`;
    }
    return `${table ? table + "." : ""}${key}`;
  }

  private isLower(key: string) {
    if (
      [
        "email",
        "name",
        "companyName",
        "taxId",
        "country",
        "title",
        "externalId",
        "serialNo",
        "programmeTitle",
        "programmeName",
        "id",
        "projectName",
        "receiverName",
      ].includes(key)
    )
      return true;
  }

  // Second check after SortEntry: sort keys become ORDER BY identifiers and
  // cannot be bound (accepted shapes: SORT_COL_PATTERN).

  public generateSortCol(col: string) {
    if (typeof col !== "string" || !SORT_COL_PATTERN.test(col)) {
      throw new HttpException("Invalid sort key", HttpStatus.BAD_REQUEST);
    }
    if (col.includes("->>")) {
      const parts = col.split("->>");
      return `"${parts[0]}"->>'${parts[1]}'`;
    } else if (col.includes("[")) {
      const parts = col.split("[");
      return `"${parts[0]}"[${parts[1]}`;
    } else {
      return `"${col}"`;
    }
  }

  public generateRandomPassword() {
    var pass = "";
    var str =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ" + "abcdefghijklmnopqrstuvwxyz0123456789@$";

    for (let i = 1; i <= 8; i++) {
      pass += str.charAt(randomInt(str.length));
    }

    return pass;
  }

  // Unguessable token for password-reset links (256 bits, URL safe).
  public generateSecureToken() {
    return randomBytes(32).toString("hex");
  }

  public formatReqMessagesString(langTag: string, vargs: any[]) {
    const str: any = this.i18n.t(langTag);
    const parts: any = str.split("{}");
    let insertAt = 1;
    for (const arg of vargs) {
      parts.splice(insertAt, 0, arg);
      insertAt += 2;
    }
    return parts.join("");
  }

  public generateWhereSQLChartStastics(
    data: chartStatsRequestDto,
    extraSQL: string,
    table?: string
  ) {
    let sql = "";
    let col = "";
    let colFilter = "createdTime";

    if (data?.type === "TOTAL_PROGRAMS") {
      col = "currentStage";
      sql = `${table ? table + "." : ""}"${colFilter}" > ${this.prepareValue(
        data?.startDate
      )} and ${table ? table + "." : ""}"${colFilter}" < ${this.prepareValue(
        data?.endDate
      )}`;
    } else if (data?.type === "TOTAL_CREDITS_CERTIFIED") {
      col = "certifierId";
      sql = `${table ? table + "." : ""}"${colFilter}" > ${this.prepareValue(
        data?.startDate
      )} and ${table ? table + "." : ""}"${colFilter}" < ${this.prepareValue(
        data?.endDate
      )}`;
    }

    if (sql != "") {
      if (data?.companyId !== "") {
        let colCheck = "companyId";
        let companyId = data?.companyId;
        sql = `(${sql}) and ${
          table ? table + "." : ""
        }"${colCheck}" @> '{${companyId}}'`;
      }
    } else {
      if (data?.companyId !== "") {
        let colCheck = "companyId";
        let companyId = data?.companyId;
        sql = `${table ? table + "." : ""}"${colCheck}" @> '{${companyId}}'`;
      }
    }

    if (sql != "") {
      if (extraSQL) {
        sql = `(${sql}) and (${extraSQL})`;
      }
    } else if (extraSQL) {
      sql = extraSQL;
    }
    return sql;
  }

  private isQueryDto(obj) {
    if (
      obj &&
      typeof obj === "object" &&
      (obj["filterAnd"] || obj["filterOr"])
    ) {
      return true;
    }
    return false;
  }

  public generateWhereSQLChartStasticsWithoutTimeRange(
    data: programmeStatusRequestDto,
    extraSQL: string,
    table?: string
  ) {
    let sql = "";
    let col = "";

    if (data?.type === "TRANSFER_REQUEST_SENT") {
      col = "fromCompanyId";
      sql = `${table ? table + "." : ""}"${col}" is not null`;
    } else if (data?.type === "TRANSFER_REQUEST_RECEIVED") {
      col = "toCompanyId";
      sql = `${table ? table + "." : ""}"${col}" is not null`;
    } else if (data?.type === "PROGRAMS_CERTIFIED") {
      col = "certifierId";
      sql = `${table ? table + "." : ""}"${col}" is not null`;
    } else if (data?.type === "PROGRAMS_UNCERTIFIED") {
      col = "certifierId";
      sql = `${table ? table + "." : ""}"${col}" is null`;
    }

    if (sql != "") {
      if (extraSQL) {
        sql = `(${sql}) and (${extraSQL})`;
      }
    } else if (extraSQL) {
      sql = extraSQL;
    }
    return sql;
  }

  public generateWhereSQLStastics(
    data: programmeStatusRequestDto,
    extraSQL: string,
    table?: string
  ) {
    let sql = "";
    let col = "";
    let colFilter = "createdTime";

    if (data?.type === "PROGRAMS_BY_STATUS") {
      col = "currentStage";
      sql = `${table ? table + "." : ""}"${col}" = ${this.prepareValue(
        ProgrammeStage[data?.value]
      )}`;
    } else if (data?.type.includes("CREDIT_CERTIFIED")) {
      col = "certifierId";
      sql = `${
        table ? table + "." : ""
      }"${col}" is not null and "${col}" != '{}'`;
    } else if (data?.type === "CREDIT_UNCERTIFIED") {
      col = "certifierId";
      sql = `${table ? table + "." : ""}"${col}" is null`;
    } else if (data?.type === "CREDIT_REVOKED") {
      col = "certifierId";
      sql = `${table ? table + "." : ""}"${col}" = '{}'`;
    } else if (data?.type === "CREDIT_STATS_FROZEN") {
    }

    if (
      data?.startTime &&
      data?.endTime &&
      data?.type.includes("CREDIT_STATS")
    ) {
      sql = `${table ? table + "." : ""}"${colFilter}" > ${this.prepareValue(
        data?.startTime
      )} and ${table ? table + "." : ""}"${colFilter}" < ${this.prepareValue(
        data?.endTime
      )}`;
    } else if (data?.startTime && data?.endTime) {
      if (sql != "") {
        sql = `(${sql}) and ${
          table ? table + "." : ""
        }"${colFilter}" > ${this.prepareValue(data?.startTime)} and ${
          table ? table + "." : ""
        }"${colFilter}" < ${this.prepareValue(data?.endTime)}`;
      } else {
        sql = `${table ? table + "." : ""}"${colFilter}" > ${this.prepareValue(
          data?.startTime
        )} and ${table ? table + "." : ""}"${colFilter}" < ${this.prepareValue(
          data?.endTime
        )}`;
      }
    }

    if (sql != "") {
      if (data?.companyId !== "") {
        let colCheck = "companyId";
        let companyId = data?.companyId;
        sql = `(${sql}) and ${
          table ? table + "." : ""
        }"${colCheck}" @> '{${companyId}}'`;
      }
    } else {
      if (data?.companyId !== "") {
        let colCheck = "companyId";
        let companyId = data?.companyId;
        sql = `${table ? table + "." : ""}"${colCheck}" @> '{${companyId}}'`;
      }
    }

    if (sql != "") {
      if (extraSQL) {
        sql = `(${sql}) and (${extraSQL})`;
      }
    } else if (extraSQL) {
      sql = extraSQL;
    }

    return sql;
  }

  // Binds one value as a named parameter and returns its placeholder. The
  // literal string "NULL" and null keep their old meaning (SQL NULL).
  private bindValue(ctx: BindContext, value: any, toLower = false): string {
    if (value === null || value === "NULL") {
      return "NULL";
    }
    const name = `flt_${Object.keys(ctx.params).length}`;
    if (value instanceof Array) {
      if (value.length === 0) {
        this.invalidFilter("value");
      }
      for (const v of value) {
        this.assertScalar(v);
      }
      ctx.params[name] = value;
      return `(:...${name})`;
    }
    this.assertScalar(value);
    ctx.params[name] = value;
    return toLower && typeof value === "string" ? `LOWER(:${name})` : `:${name}`;
  }

  private assertScalar(value: any) {
    if (
      value === undefined ||
      (typeof value === "number" && !Number.isFinite(value)) ||
      (typeof value === "object" && value !== null && !(value instanceof Date))
    ) {
      this.invalidFilter("value");
    }
  }

  private buildFilterSQL(
    ctx: BindContext,
    e: any,
    columns: FilterColumns,
    table?: string
  ): string {
    if (this.isQueryDto(e.value)) {
      return `(${this.buildWhere(ctx, e.value, undefined, columns, table)})`;
    }
    const operation = this.validateOperation(e.operation);
    if (operation === "any") {
      return `${this.bindValue(ctx, e.value)} = ANY(${this.prepareKey(
        e.key,
        columns,
        table
      )})`;
    }
    if (
      (operation === "in" || operation === "not in") &&
      !(e.value instanceof Array)
    ) {
      this.invalidFilter("value");
    }
    if (e.keyOperation) {
      return `${this.validateKeyOperation(e.keyOperation)}(${this.prepareKey(
        e.key,
        columns,
        table
      )}) ${operation} ${this.bindValue(ctx, e.value, true)}`;
    } else if (this.isLower(e.key) && typeof e.value === "string") {
      return `LOWER(${this.prepareKey(e.key, columns, table)}) ${operation} ${this.bindValue(
        ctx,
        e.value,
        true
      )}`;
    }
    return `${this.prepareKey(e.key, columns, table)} ${operation} ${this.bindValue(
      ctx,
      e.value
    )}`;
  }

  private buildWhere(
    ctx: BindContext,
    query: QueryDto,
    extraSQL: string,
    columns: FilterColumns,
    table?: string,
    ignoreCol?: string[]
  ): string {
    let sql = "";
    if (query.filterAnd) {
      if (ignoreCol) {
        query.filterAnd = query.filterAnd.filter(
          (e) => ignoreCol.indexOf(e.key) >= 0
        );
      }
      sql += query.filterAnd
        .map((e) => this.buildFilterSQL(ctx, e, columns, table))
        .join(" and ");
    }
    if (query.filterOr) {
      if (ignoreCol) {
        query.filterOr = query.filterOr.filter(
          (e) => ignoreCol.indexOf(e.key) >= 0
        );
      }
      const orSQl = query.filterOr
        .map((e) => this.buildFilterSQL(ctx, e, columns, table))
        .join(" or ");
      if (sql != "") {
        sql = `(${sql}) and (${orSQl})`;
      } else {
        sql = orSQl;
      }
    }

    if (sql != "") {
      if (extraSQL) {
        sql = `(${sql}) and (${extraSQL})`;
      }
    } else if (extraSQL) {
      sql = extraSQL;
    }

    return sql;
  }

  /**
   * WHERE clause for a client filter: columns, operators and functions are
   * allowlisted, values are bound. Parameter names are deterministic, which
   * the analytics stats cache relies on.
   */
  public generateWhereClause(
    query: QueryDto,
    extraSQL: string,
    columns: FilterColumns,
    table?: string,
    ignoreCol?: string[]
  ): WhereClause {
    const ctx: BindContext = { params: {} };
    const sql = this.buildWhere(ctx, query, extraSQL, columns, table, ignoreCol);
    return [sql, ctx.params];
  }

  public parseMongoQueryToSQL(mongoQuery, isNot = false, key = undefined) {
    return this.parseMongoQueryToSQLWithTable(
      undefined,
      mongoQuery,
      isNot,
      key
    );
  }

  public parseMongoQueryToSQLWithTable(
    table,
    mongoQuery,
    isNot = false,
    key = undefined
  ) {
    let final = undefined;
    for (let operator in mongoQuery) {
      if (operator.startsWith("$")) {
        if (operator == "$and" || operator == "$or") {
          const val = mongoQuery[operator]
            .map((st) => this.parseMongoQueryToSQLWithTable(table, st))
            .join(` ${operator.replace("$", "")} `);
          final = final == undefined ? val : `${final} and ${val}`;
        } else if (operator == "$not") {
          return this.parseMongoQueryToSQLWithTable(
            table,
            mongoQuery["$not"],
            !isNot
          );
        } else if (operator == "$eq") {
          const value =
            typeof mongoQuery["$eq"] === "number"
              ? String(mongoQuery["$eq"])
              : `'${mongoQuery["$eq"]}'`;
          return `${table ? table + "." : ""}"${key}" ${
            isNot ? "!=" : "="
          } ${value}`;
        } else if (operator == "$ne") {
          const value =
            typeof mongoQuery["$ne"] === "number"
              ? String(mongoQuery["$ne"])
              : `'${mongoQuery["$ne"]}'`;
          return `${table ? table + "." : ""}"${key}" ${
            isNot ? "=" : "!="
          } ${value}`;
        } else if (operator == "$in") {
          const value = `('${mongoQuery["$in"].join("', '")}')`;
          return `${table ? table + "." : ""}"${key}" ${
            isNot ? " NOT IN " : " IN "
          } ${value}`;
        } else if (operator == "$elemMatch") {
          return `'${mongoQuery["$elemMatch"]["$eq"]}' ${
            isNot ? " <> ANY " : " =ANY "
          }(${table ? table + "." : ""}"${key}")`;
        }
      } else {
        return this.parseMongoQueryToSQLWithTable(
          table,
          mongoQuery[operator],
          isNot,
          operator
        );
      }
    }
    return final;
  }

  public getEmailTemplateMessage(
    template: string,
    data,
    isSubject: boolean
  ): string {
    if (template == undefined) {
      return template;
    }
    for (const key in data) {
      if (data.hasOwnProperty(key)) {
        var find = `{{${key}}}`;
        var re = new RegExp(find, "g");
        template = template.replace(re, data[key]);
      }
    }

    if (isSubject)
      return `${
        this.configService.get("systemCountryName") || "CountryX"
      } Carbon Registry: ${template}`;
    else return template;
  }

  public formatTimestamp(timestamp: any) {
    if (timestamp) {
      const parsedTimestamp = Number(timestamp);

      if (!isNaN(parsedTimestamp)) {
        const date = new Date(parsedTimestamp);

        const year = date.getFullYear();
        const month = (date.getMonth() + 1).toString().padStart(2, "0");
        const day = date.getDate().toString().padStart(2, "0");
        const hours = date.getHours().toString().padStart(2, "0");
        const minutes = date.getMinutes().toString().padStart(2, "0");
        const seconds = date.getSeconds().toString().padStart(2, "0");
        return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
      }
    }
  }
 public isValidDataUri(data: string): boolean {

    const dataUriRegex = /^data:([a-zA-Z0-9+/.-]+\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/
    
    const match = data.match(dataUriRegex);
    if (!match) {
      return false;
    }  
    const payload = match[2];
    // Validate base64 payload
    try {
      const isBase64=this.isBase64(payload);
      console.log("isBase64", isBase64);
      return this.isBase64(payload);
    } catch {
      console.log("Invalid base64 payload");
      return false;
    }
  }

}
