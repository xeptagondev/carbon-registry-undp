import { ViewColumn, ViewEntity } from "typeorm";
import { DocumentStatus } from "../enum/document.status";
import { DocumentTypeEnum } from "../enum/document.type.enum";

@ViewEntity({
  expression: `
      SELECT 
        d."id" AS "refId",
        d."version",
        d."content" AS "data",
        d."type" AS "documentType",
        d."status" AS "state",
        d."createdTime" AS "createdDate",
        d."updatedTime" AS "updatedDate",
        d."activityId",
        d."programmeId"
      FROM "document_entity" d
    `,
})
export class DocumentsViewEntity {
  @ViewColumn()
  refId: number;

  @ViewColumn()
  version: number;

  @ViewColumn()
  data: object;

  @ViewColumn()
  documentType: DocumentTypeEnum;

  @ViewColumn()
  state: DocumentStatus;

  @ViewColumn()
  createdDate: number;

  @ViewColumn()
  updatedDate: number;

  // Added so a client reopening a report can resolve what else belongs to its activity - the
  // safeguards step needs this to find the monitoring report it reviews without depending on
  // navigation state, which a page refresh or a direct link loses.
  @ViewColumn()
  activityId: number;

  @ViewColumn()
  programmeId: string;
}
