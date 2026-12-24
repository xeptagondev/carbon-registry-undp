import { Result } from "antd";
import { Navigate } from "react-router-dom";
import { useSettingsContext } from "../../../Context/SettingsContext/settingsContext";
import { Loading } from "../../Loading/loading";
import { useArticle6Permissions } from "../hooks/useArticle6Permissions";
import { useUserContext } from "../../../Context/UserInformationContext/userInformationContext";
import { CompanyRole } from "../../../Definitions/Enums/company.role.enum";

// Blocks a non-DNA company from ever rendering a Cooperative Approach /
// Initial Report / Corresponding Adjustment page. The sidebar already
// hides these for other companies (see layout.sider.tsx) and the
// backend rejects their API calls (see each service's assertCanManage /
// assertCanView) — this is the third layer, for someone who navigates
// straight to the URL: a clear message instead of a page stuck loading
// against calls that will only ever 403.
const RequireDnaAccess: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { canView } = useArticle6Permissions();
  if (!canView) {
    return (
      <Result
        status="403"
        title="403"
        subTitle="Only a Designated National Authority (DNA) user can access this page."
      />
    );
  }
  return <>{children}</>;
};

export default RequireDnaAccess;

// Stricter variant for pages that only ever add/edit (no read-only mode
// to fall back to) — a generate/create form, say. DNA-ViewOnly/Manager
// can look at a filled-in record on a detail page, but there is nothing
// for either to "view" on a blank create form, so this blocks both, not
// just non-DNA companies.
export const RequireDnaManage: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { canManage } = useArticle6Permissions();
  if (!canManage) {
    return (
      <Result
        status="403"
        title="403"
        subTitle="Only a Designated National Authority (DNA) Root or Admin user can access this page."
      />
    );
  }
  return <>{children}</>;
};

// The safeguards Risk Register has a wider audience than the Article 6 pages above: the DNA
// reads every project's register, a project developer its own company's, an independent
// certifier those of the projects it is assigned to. All three grants are already in
// casl-ability.factory.ts and all three are enforced by the feed — this is the same third
// layer RequireDnaAccess is, for someone typing the URL.
export const RequireSafeguardsAccess: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { userInfoState } = useUserContext();
  const allowed =
    userInfoState?.companyRole === CompanyRole.DESIGNATED_NATIONAL_AUTHORITY ||
    userInfoState?.companyRole === CompanyRole.PROJECT_DEVELOPER ||
    userInfoState?.companyRole === CompanyRole.INDEPENDENT_CERTIFIER;

  if (!allowed) {
    return (
      <Result
        status="403"
        title="403"
        subTitle="Only a government (DNA), project developer or independent certifier user can access this page."
      />
    );
  }
  return <>{children}</>;
};

// The Safeguards module can be switched off per deployment (SAFEGUARDS_ENABLED=false). The
// sider hides its menu then; this catches someone typing a /safeguards URL directly, sending
// them to the dashboard instead of a page whose every call would 404. Waits for the flag so a
// deep link is not bounced while it loads.
export const RequireSafeguardsEnabled: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { safeguardsEnabled, featuresLoaded } = useSettingsContext();
  if (!featuresLoaded) return <Loading />;
  if (!safeguardsEnabled) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
};
