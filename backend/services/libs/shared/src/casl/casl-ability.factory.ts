import {
  AbilityBuilder,
  CreateAbility,
  createMongoAbility,
  ExtractSubjectType,
  InferSubjects,
  MongoAbility,
} from "@casl/ability";
import { Injectable } from "@nestjs/common";
import { User } from "../entities/user.entity";
import { Action } from "./action.enum";
import { Role } from "./role.enum";
import { EntitySubject } from "../entities/entity.subject";
import { Programme } from "../entities/programme.entity";
import { ProgrammeStage } from "../enum/programme-status.enum";
import { CompanyRole } from "../enum/company.role.enum";
import { Company } from "../entities/company.entity";
import { Stat } from "../dto/stat.dto";
import { ProgrammeTransfer } from "../entities/programme.transfer";
import { ProgrammeCertify } from "../dto/programme.certify";
import { TransferStatus } from "../enum/transform.status.enum";
import { ProgrammeTransferRequest } from "../dto/programme.transfer.request";
import { ConfigurationSettings } from "../entities/configuration.settings";
import { DocumentAction } from "../dto/document.action";
import { Investment } from "../entities/investment.entity";
import { InvestmentStatus } from "../enum/investment.status";
import { ProgrammeDocumentViewEntity } from "../view-entities/document.view.entity";
import { NDCActionViewEntity } from "../view-entities/ndc.view.entity";
import { ProgrammeDocument } from "../entities/programme.document";
import { Emission } from "../entities/emission.entity";
import { Projection } from "../entities/projection.entity";
import { CreditAuditLog } from "../entities/credit.audit.log.entity";
import { CreditAuditLogViewEntity } from "../view-entities/creditAuditLog.view.entity";
import { DocumentEntity } from "../entities/document.entity";
import { ProjectEntity } from "../entities/projects.entity";
import { CooperativeApproach } from "../entities/cooperative.approach.entity";
import { RiskProfileTemplate } from "../entities/risk.profile.template.entity";
import { ProjectSesRecord } from "../entities/project.ses.record.entity";
import { RiskProfileReviewQueueEntry } from "../entities/risk.profile.review.queue.entry.entity";
import { CorrespondingAdjustment } from "../entities/corresponding.adjustment.entity";
import { InitialReport } from "../entities/initial.report.entity";
import { ItmoAccount } from "../entities/itmo.account.entity";
import { AefReport } from "../dto/aef.report";

type Subjects = InferSubjects<typeof EntitySubject> | "all";

export type AppAbility = MongoAbility<[Action, Subjects]>;
export const createAppAbility = createMongoAbility as CreateAbility<AppAbility>;

const unAuthErrorMessage = "This action is unauthorised";

@Injectable()
export class CaslAbilityFactory {
  createForUser(user: User) {
    const { can, cannot, build } = new AbilityBuilder(createAppAbility);

    if (user) {
      if (user.role == Role.Root) {
        can(Action.Manage, "all");
        cannot([Action.Update], Company, {
          companyId: { $ne: user.companyId },
        });
        cannot([Action.Update], User, {
          companyId: { $ne: user.companyId },
        });
      } else if (
        user.role == Role.Admin &&
        (user.companyRole == CompanyRole.DESIGNATED_NATIONAL_AUTHORITY ||
          user.companyRole == CompanyRole.MINISTRY)
      ) {
        can(Action.Manage, User, { role: { $ne: Role.Root } });
        can([Action.Manage], ConfigurationSettings);
        can([Action.Manage], Company);
        cannot([Action.Update, Action.Delete], User, {
          companyId: { $ne: user.companyId },
        });
        cannot(Action.Update, Company, { companyId: { $ne: user.companyId } });

        if (user.companyRole === CompanyRole.MINISTRY) {
          cannot([Action.Update, Action.Delete], User, {
            companyId: { $ne: user.companyId },
          });
          cannot(Action.Delete, Company, {
            companyRole: { $eq: user.companyRole },
          });
          cannot(Action.Delete, Company, {
            companyId: { $eq: user.companyId },
          });
        }
      } else if (
        user.role == Role.Admin &&
        user.companyRole != CompanyRole.DESIGNATED_NATIONAL_AUTHORITY
      ) {
        can(Action.Manage, User, { role: { $ne: Role.Root } });
        can(Action.Read, Company);
        can(Action.Update, Company, { companyId: { $eq: user.companyId } });
        cannot([Action.Update, Action.Delete, Action.Read], User, {
          companyId: { $ne: user.companyId },
        });
        cannot([Action.Create], Company);
      } else {
        if (user.companyRole == CompanyRole.DESIGNATED_NATIONAL_AUTHORITY) {
          can(Action.Read, User);
          if (user.role === Role.Manager) {
            can([Action.Delete], Company);
          }
        } else {
          if (user.companyRole == CompanyRole.MINISTRY) {
            can(Action.Read, User);
            if (user.role === Role.Manager) {
              can([Action.Delete], Company);
              cannot(Action.Delete, Company, {
                companyRole: { $eq: user.companyRole },
              });
              cannot(Action.Delete, Company, {
                companyId: { $eq: user.companyId },
              });
            }
          } else {
            can(Action.Read, User, { companyId: { $eq: user.companyId } });
          }
        }

        cannot([Action.Create], Company);
        cannot(Action.Create, User);
      }

      can(Action.Read, Company);
      can(Action.Update, User, { id: { $eq: user.id } });
      can(Action.Delete, User, { id: { $eq: user.id } });
      can(Action.Read, Emission);
      can(Action.Read, Projection);
      can(Action.Read, Stat);
      cannot(Action.Read, CreditAuditLog);
      cannot(Action.Read, CreditAuditLogViewEntity);
      cannot(
        Action.Update,
        User,
        ["role", "apiKey", "password", "companyRole", "email"],
        {
          id: { $eq: user.id },
        }
      );
      cannot([Action.Delete], Company, {
        companyRole: { $eq: CompanyRole.DESIGNATED_NATIONAL_AUTHORITY },
      });
      cannot([Action.Delete], Company, {
        companyRole: { $eq: CompanyRole.MINISTRY },
      });
      cannot([Action.Delete], Company, {
        companyRole: { $eq: CompanyRole.CLIMATE_FUND },
      });
      cannot([Action.Delete], Company, {
        companyRole: { $eq: CompanyRole.EXECUTIVE_COMMITTEE },
      });

      if (user.companyState === 0) {
        cannot(Action.Create, "all");
        cannot(Action.Delete, Programme);
        cannot(Action.Delete, Company);
        cannot(Action.Update, User, { id: { $ne: user.id } });
        cannot(Action.Update, Programme);
        cannot(Action.Update, Company);
      }

      if (user.companyRole === CompanyRole.DESIGNATED_NATIONAL_AUTHORITY) {
        can(Action.Read, User);
        can(Action.Read, ProjectEntity);
        can(Action.Read, DocumentEntity);
        can([Action.Read], ProgrammeDocument);
        can(Action.Read, Investment);
        can(Action.Read, ProgrammeTransfer);
        can(Action.Read, Programme);
        can(Action.Read, CooperativeApproach);
        can(Action.Read, CorrespondingAdjustment);
        can(Action.Read, InitialReport);
        // UNDP SES risk profile templates. Read for the whole DNA block including
        // ViewOnly; authoring is Root/Admin only, below.
        can(Action.Read, RiskProfileTemplate);
        // The project-side safeguards registers written against those templates, across every
        // company: the whole point of the Risk Register is a portfolio view, and the DNA is who
        // it is for. Unconditioned, for the same reason Programme and ProjectEntity are.
        can(Action.Read, ProjectSesRecord);
        // Dec 2/CMA.3 Annex para 29: DNA has full visibility into the
        // Party's ITMO accounts (holding + retirement + cancellation
        // buckets) so AEF Holdings reports can be produced.
        can(Action.Read, ItmoAccount);
        // AEF V2 reporting (@app/aef-v2). See dto/aef.report.ts for why this
        // is a registry-side marker rather than a library entity.
        can(Action.Read, AefReport);

        if (user.role !== Role.ViewOnly) {
          can(Action.Create, Emission);
          can(Action.Create, Projection);
          can(Action.Manage, ProgrammeTransfer);
          can(Action.Manage, Programme);
          can(Action.Manage, ProgrammeTransferRequest);
          can(Action.Manage, DocumentAction);
          can(Action.Manage, Investment);
          can(Action.Manage, ProgrammeCertify);
        }

        // Cooperative Approaches, Initial Reports, Corresponding
        // Adjustments and the AEF report are add/edit/submit-restricted
        // to Root/Admin only — Manager, unlike everywhere else in this
        // DNA block, is view-only here too (mirrors each service's
        // assertCanManage / AefV2Controller's submit guard).
        if (user.role === Role.Root || user.role === Role.Admin) {
          can(Action.Manage, CooperativeApproach);
          can(Action.Manage, CorrespondingAdjustment);
          can(Action.Manage, InitialReport);
          can(Action.Manage, AefReport);
          can(Action.Manage, RiskProfileTemplate);
          // A separate subject from the template itself, so that a role which may read
          // templates does not thereby see developers' submitted "Other" entries.
          can(Action.Manage, RiskProfileReviewQueueEntry);
        }

        if (user.role === Role.Root) {
          can(Action.Read, CreditAuditLog);
          can(Action.Read, CreditAuditLogViewEntity);
          can(Action.Update, DocumentEntity);
        }

        if (user.role === Role.Admin) {
          can(Action.Read, CreditAuditLog);
          can(Action.Read, CreditAuditLogViewEntity);
          can(Action.Update, DocumentEntity);
          can(Action.Update, ProjectEntity);
        }
      }

      if (user.companyRole === CompanyRole.MINISTRY) {
        can(Action.Read, User);
        can(Action.Read, ProjectEntity);
        can(Action.Read, DocumentEntity);
        can([Action.Read], ProgrammeDocument);
        can(Action.Read, Investment);
        can(Action.Read, Programme);
        can(Action.Read, ProgrammeTransfer);
        can(Action.Read, AefReport);
        // Cooperative Approaches, Initial Reports and Corresponding
        // Adjustments are a Designated National Authority (DNA)-only
        // feature set — Ministry previously mirrored DNA's grants here
        // (both Read and Manage), which let a Ministry user view and
        // even write these through the API despite the UI never
        // surfacing them for that company role. Deliberately not
        // granted to Ministry at all now; see the DNA block above.

        if (user.role !== Role.ViewOnly) {
          can(Action.Create, Emission);
          can(Action.Create, Projection);
          can(Action.Manage, Programme);
          can(Action.Manage, DocumentAction);
          can(Action.Manage, Investment);
          can(Action.Manage, ProgrammeTransferRequest);
          can(Action.Manage, ProgrammeTransfer);
          can(Action.Manage, ProgrammeCertify);
        }
      }

      if (user.companyRole === CompanyRole.INDEPENDENT_CERTIFIER) {
        can(Action.Read, User);
        can(Action.Read, ProjectEntity);
        can(Action.Read, DocumentEntity);
        can(Action.Read, CooperativeApproach);
        // Read only: a certifier reviews the published template a report was written
        // against. CASL cannot express "but never a Draft version", because that is the
        // status of a row in another table - the version/export endpoint enforces it.
        can(Action.Read, RiskProfileTemplate);
        // A certifier reads the register it is verifying. Deliberately NOT conditioned on
        // companyId: the record carries the DEVELOPER's companyId, so matching on it would hide
        // from a certifier exactly the registers it exists to review. What scopes a certifier is
        // the project-level independentCertifiers assignment, checked in the document endpoints.
        can(Action.Read, ProjectSesRecord);
        can([Action.Read], ProgrammeDocument);
        can(Action.Read, Programme, {
          currentStage: { $in: [ProgrammeStage.AUTHORISED] },
        });
        can(Action.Read, Programme, {
          certifierId: { $elemMatch: { $eq: user.companyId } },
        });
        can(Action.Read, ProgrammeTransfer, {
          status: { $in: [TransferStatus.APPROVED, TransferStatus.RECOGNISED] },
        });
        can(Action.Read, Investment, {
          status: { $eq: InvestmentStatus.APPROVED },
        });
        can(Action.Read, Programme, {
          certifierId: { $elemMatch: { $eq: user.companyId } },
        });
        can(Action.Read, Programme);
        can(Action.Manage, DocumentAction);

        if (user.role === Role.Admin) {
          can(Action.Update, DocumentEntity);
          can(Action.Create, DocumentEntity);
        }

        if (user.role !== Role.ViewOnly) {
          can(Action.Manage, ProgrammeCertify);
        }
      }

      if (user.companyRole === CompanyRole.PROJECT_DEVELOPER) {
        can(Action.Read, ProjectEntity);
        can(Action.Read, DocumentEntity);
        can(Action.Read, CooperativeApproach);
        // Read only, and never a Draft version - see the certifier block above. Step 2
        // adds the project-side risk register that consumes what is read here.
        can(Action.Read, RiskProfileTemplate);
        // A developer reads its own company's registers and no one else's. Conditioned here
        // because the register feed is a portfolio-wide query by design - an unconditioned
        // grant would hand one developer every other developer's safeguards findings. The
        // condition is what PoliciesGuardEx turns into the request's abilityCondition.
        //
        // Because of that condition the safeguards endpoints must pass onlyInject to the guard:
        // its check builds a bare ProjectSesRecord from the request body, which a GET does not
        // have, so the condition tests companyId against undefined and fails closed. The
        // single-record reads enforce the same scope in the query service instead - see
        // assertCompanyScope. Dropping the condition here would silently widen the feed.
        can(Action.Read, ProjectSesRecord, {
          companyId: { $eq: user.companyId },
        });
        // can(Action.Read, Programme, {
        //   currentStage: { $eq: ProgrammeStage.AUTHORISED },
        // });
        can(Action.Read, ProgrammeTransfer, {
          status: { $in: [TransferStatus.APPROVED, TransferStatus.RECOGNISED] },
        });
        can([Action.Create, Action.Read], DocumentAction);
        can(Action.Read, ProgrammeDocumentViewEntity, {
          companyId: { $elemMatch: { $eq: user.companyId } },
        });

        can(Action.Read, NDCActionViewEntity, {
          companyId: { $elemMatch: { $eq: user.companyId } },
        });

        can(Action.Read, Programme, {
          currentStage: {
            $in: [ProgrammeStage.AUTHORISED, ProgrammeStage.APPROVED],
          },
        });
        can(Action.Read, Investment, {
          status: { $eq: InvestmentStatus.APPROVED },
        });

        if (user.role === Role.Admin) {
          can(Action.Create, DocumentEntity);
          can(Action.Update, DocumentEntity);
        }

        if (user.role === Role.Admin || user.role === Role.Manager) {
          can(Action.Create, ProjectEntity);
          can(Action.Update, ProjectEntity);
        }

        if (user.role != Role.ViewOnly) {
          can(Action.Manage, Programme, {
            companyId: { $elemMatch: { $eq: user.companyId } },
          });
          can(Action.Manage, ProgrammeTransfer, {
            toCompanyId: { $eq: user.companyId },
          });
          can(Action.Manage, ProgrammeTransfer, {
            fromCompanyId: { $eq: user.companyId },
          });
          can(Action.Manage, ProgrammeTransfer, {
            initiatorCompanyId: { $eq: user.companyId },
          });
          can(Action.Manage, ProgrammeTransferRequest);
          can(Action.Manage, Investment, {
            toCompanyId: { $eq: user.companyId },
          });
          can(Action.Manage, Investment, {
            fromCompanyId: { $eq: user.companyId },
          });
          can(Action.Manage, Investment, {
            initiatorCompanyId: { $eq: user.companyId },
          });
          can(Action.Manage, Investment);
        } else {
          can(Action.Read, Programme, {
            companyId: { $elemMatch: { $eq: user.companyId } },
          });
          can(Action.Read, ProgrammeTransfer, {
            toCompanyId: { $eq: user.companyId },
          });
          can(Action.Read, ProgrammeTransfer, {
            fromCompanyId: { $eq: user.companyId },
          });
          can(Action.Read, ProgrammeTransfer, {
            initiatorCompanyId: { $eq: user.companyId },
          });
          can(Action.Read, Investment, {
            toCompanyId: { $eq: user.companyId },
          });
          can(Action.Read, Investment, {
            fromCompanyId: { $eq: user.companyId },
          });
          can(Action.Read, Investment, {
            initiatorCompanyId: { $eq: user.companyId },
          });
        }
      }

      if (user.companyRole === CompanyRole.EXECUTIVE_COMMITTEE) {
        can(Action.Read, ProjectEntity);
        can(Action.Read, DocumentEntity);

        if (user.role == Role.Admin) {
          can(Action.Update, ProjectEntity);
        }

        if (user.role == Role.Manager) {
          can(Action.Update, ProjectEntity);
        }

        if (user.role !== Role.ViewOnly) {
          can(Action.Manage, ProgrammeCertify);
        }
      }

      if (user.companyRole === CompanyRole.CLIMATE_FUND) {
        can(Action.Read, User);
        can(Action.Read, ProjectEntity);
        can(Action.Read, DocumentEntity);

        if (user.role == Role.Admin) {
          can(Action.Create, Company);
          can(Action.Approve, Company);
          can(Action.Reject, Company);
          can(Action.Update, ProjectEntity);
          can(Action.Create, DocumentEntity);
          can(Action.Update, DocumentEntity);
        }

        if (user.role == Role.Manager) {
          can(Action.Create, Company);
          can(Action.Update, ProjectEntity);
        }

        if (user.role !== Role.ViewOnly) {
          can(Action.Manage, ProgrammeCertify);
        }
      }

      if (user.companyRole === CompanyRole.API) {
        can([Action.Create, Action.Read, Action.Update], Programme);
        can([Action.Create, Action.Read], User);
        can([Action.Create, Action.Read, Action.Update], Company);

        if (user.role !== Role.ViewOnly) {
          can(Action.Manage, ProgrammeCertify);
        }
      }
    }

    return build({
      detectSubjectType: (item) =>
        item.constructor as ExtractSubjectType<Subjects>,
    });
  }
}
