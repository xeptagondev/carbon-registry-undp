import { Steps, message } from "antd";
import { useEffect, useRef, useState } from "react";
import "./ValidationReport.scss";

import { useForm } from "antd/lib/form/Form";
import { useConnection } from "../../Context/ConnectionContext/connectionContext";

import moment from "moment";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import ValidationMethodology from "./ValidationMethodology";
import ValidationOpinion from "./ValidationOpinion";
import SafeguardsScreening from "./SafeguardsScreening";
import ValidationReportAppendix from "./ValidationReportAppendix";

import { FormMode } from "../../Definitions/Enums/formMode.enum";
import { API_PATHS } from "../../Config/apiConfig";
import { ROUTES } from "../../Config/uiRoutingConfig";
import BasicInformation from "./BasicInformation";
import ExecutiveSummary from "./ExecutiveSummary";
import InternalQualityControl from "./InternalQualityControl";
import GHGProjectDescription from "./GHGProjectDescription";
import MeansOfValidation from "./MeansOfValidation";
import ValidationFindings from "./ValidationFindings";
import { DocumentEnum } from "../../Definitions/Enums/document.enum";
import { Loading } from "../Loading/loading";
import {
  basicInformationMapDataToFields,
  executiveSummaryMapDataToFields,
  ghgProjectDescriptionMapDataToFields,
  internalQualityControlMapDataToFields,
  meansOfValidationMapDataToFields,
  safeguardsScreeningMapDataToFields,
  validationFindingsMapDataToFields,
  validationMethodologyMapDataToFields,
  validationOpinionMapDataToFields,
  validationReportAppendixMapDataToFields,
} from "./viewDataMap";
import { mapBase64ToFields } from "../../Utils/mapBase64ToFields";
import { hasSafeguardsScreening } from "./validationReportHelper";
import { INF_SECTORAL_SCOPE } from "../AddNewProgramme/ProgrammeCreationComponent";
import { toMoment } from "../../Utils/convertTime";
import { safeClone } from "../../Utils/deepCopy";
import { defaultTimeout } from "../../Definitions/Constants/defaultTimeout";
import { useSettingsContext } from "../../Context/SettingsContext/settingsContext";
import {
  nextVisibleStep,
  prevVisibleStep,
  stepCountLabel,
  toVisibleStep,
  visibleSteps,
  withoutSafeguardsData,
} from "../../Utils/optionalSteps";

// Logical index of the Safeguards Screening step; hidden when SAFEGUARDS_ENABLED=false.
const SAFEGUARDS_STEP = 7;

export enum ProcessSteps {
  VR_PROJECT_DETAILS = "VR_PROJECT_DETAILS",
  VR_INTRODUCTION = "VR_INTRODUCTION",
  VR_GHG_PROJECT_DESCRIPTION = "VR_GHG_PROJECT_DESCRIPTION",
  VR_VALIDATION_METHODOLOGY = "VR_VALIDATION_METHODOLOGY",
  VR_VALIDATION_PROCESS = "VR_VALIDATION_PROCESS",
  VR_VALIDATION_OPINION = "VR_VALIDATION_OPINION",
  VR_REFERENCE = "VR_REFERENCE",
  VR_APPENDIX = "VR_APPENDIX",
}

const StepperComponent = (props: any) => {
  const { t, selectedVersion, handleDocumentStatus } = props;

  const [current, setCurrent] = useState(0);
  const { safeguardsEnabled, refreshFeatures } = useSettingsContext();
  const hiddenSteps = safeguardsEnabled ? [] : [SAFEGUARDS_STEP];

  const navigate = useNavigate();
  const { id } = useParams();
  const { post } = useConnection();
  const scrollSection = useRef({} as any);
  const { state } = useLocation();
 

  const [documentId, setDocumentId] = useState<string>();
  const [loading, setLoading] = useState<boolean>(false);
  const [disableFields, setDisableFields] = useState<boolean>(false);

  const handleLoading = (val: boolean) => {
    setLoading(val);
  };

  const [existingFormValues, setExistingFormValues] = useState({
    projectRefId: id,
    documentType: DocumentEnum.VALIDATION,
    name: "Validation",
    data: {},
  });

  const navigateToDetailsPage = () => {
    navigate(ROUTES.PROGRAMME_DETAILS_BY_ID(String(id)));
  };

  const scrollToDiv = () => {
    if (scrollSection.current) {
      scrollSection.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  const submitForm = async (appendixVals: any) => {
    setLoading(true);

    const tempValues = {
      ...safeClone(existingFormValues),
      data: {
        ...safeClone(existingFormValues.data),
        appendix: appendixVals,
      },
    };

    try {
      // Re-read the module flag right before sending: a page that loaded on the "on"
      // fallback must not send safeguards data to a backend that has the module off.
      const { safeguardsEnabled: safeguardsOn } = await refreshFeatures();
      const res = await post(
        API_PATHS.ADD_DOCUMENT,
        withoutSafeguardsData(tempValues, safeguardsOn)
      );
      console.log("res", res);
      if (res?.statusText === "SUCCESS") {
        message.open({
          type: "success",
          content: "Validation report submitted successfully",
          duration: 4,
          style: { textAlign: "right", marginRight: 15, marginTop: 10 },
        });

        setTimeout(() => {
          navigateToDetailsPage();
          setLoading(false);
        }, defaultTimeout);
      }
    } catch (error: any) {
      console.log("----------error----------", error);
      message.open({
        type: "error",
        content: "Something went wrong",
        duration: 4,
        style: { textAlign: "right", marginRight: 15, marginTop: 10 },
      });
      // Back to the form (was true, which left a spinner and lost the unsaved report).
      setLoading(false);
    }
  };

  const next = () => {
    if (
      current === 9 &&
      (state?.mode === FormMode.VIEW || state?.mode === FormMode.VERIFY)
    ) {
      navigateToDetailsPage();
      return;
    }
    setCurrent(nextVisibleStep(current, hiddenSteps));
    setTimeout(() => {
      scrollToDiv();
    }, 300);
  };

  const prev = () => {
    if (current === 0) {
      navigateToDetailsPage();
      return;
    }
    setCurrent(prevVisibleStep(current, hiddenSteps));
  };

  const [countries, setCountries] = useState<[]>([]);
  const [projectCategory, setProjectCategory] = useState<string>("");
  // Whether a safeguards screening reached this report at all - from the PDD on create, from
  // the saved report afterwards. False for PDDs that predate the screening section, which makes
  // the screening step editable so the validator can record one.
  const [pddScreeningAvailable, setPddScreeningAvailable] =
    useState<boolean>(false);

  const [form1] = useForm();
  const [form2] = useForm();
  const [form3] = useForm();
  const [form4] = useForm();
  const [form5] = useForm();
  const [form6] = useForm();
  const [form7] = useForm();
  const [form8] = useForm();
  const [form9] = useForm();
  const [form10] = useForm();

  const fetchAndSetProgrammeData = async (programId: any) => {
    setLoading(true);

    let programmeData = null;
    let pddData = null;

    try {
      // Fetch Programme Data
      const programmeResponse = await post(API_PATHS.PROGRAMME_BY_ID, {
        programmeId: programId,
      });
      if (programmeResponse?.statusText === "SUCCESS") {
        programmeData = programmeResponse?.data;
        console.log(
          "-----------------Programme Data-----------------",
          programmeData
        );
      } else {
        console.log("Error: Programme API did not return SUCCESS status");
      }
    } catch (error) {
      console.log("Error fetching programme data:", error);
    }

    try {
      // Fetch PDD Data
      const pddResponse = await post(API_PATHS.QUERY_DOCUMENT, {
        refId: state?.documents?.PDD?.refId,
        documentType: DocumentEnum.PDD,
      });
      if (pddResponse?.statusText === "SUCCESS") {
        pddData = pddResponse?.data;
      } else {
        console.log("Error: PDD API did not return SUCCESS status");
      }
    } catch (error) {
      console.log("Error fetching PDD data:", error);
    }

    if (programmeData && pddData) {
      const docVersions =
        state?.documents?.[DocumentEnum.VALIDATION as any]?.version;
      const latestVersion = docVersions ? docVersions + 1 : 1;

      form1.setFieldsValue({
        titleOfTheProjectActivity: programmeData?.title,
        mandatarySectoralScopes:
          INF_SECTORAL_SCOPE[programmeData?.sectoralScope] || "NA",
        projectDeveloper: programmeData?.projectParticipant,
        versionNumberPDD: pddData?.data?.projectDetails?.versionNumber,
        hostParty: pddData?.data?.projectDetails?.hostParty,
        versionNumberValidationReport: latestVersion,
        creditingPeriod:
          pddData?.data?.startDateCreditingPeriod
            ?.projectCreditingPeriodDuration,
        creditingPeriodStart: pddData?.data?.startDateCreditingPeriod
          ?.projectCreditingPeriodStartDate
          ? moment.unix(
              pddData?.data?.startDateCreditingPeriod
                ?.projectCreditingPeriodStartDate
            )
          : null,
        creditingPeriodEnd: pddData?.data?.startDateCreditingPeriod
          ?.projectCreditingPeriodEndDate
          ? moment.unix(
              pddData?.data?.startDateCreditingPeriod
                ?.projectCreditingPeriodEndDate
            )
          : null,
        locationOfProjectActivity:
          pddData?.data?.projectActivity?.locationsOfProjectActivity?.[0]
            ?.locationOfProjectActivity,
        siteNo:
          pddData?.data?.projectActivity?.locationsOfProjectActivity?.[0]
            ?.siteNo,
        province:
          pddData?.data?.projectActivity?.locationsOfProjectActivity?.[0]
            ?.province,
        district:
          pddData?.data?.projectActivity?.locationsOfProjectActivity?.[0]
            ?.district,
        city: pddData?.data?.projectActivity?.locationsOfProjectActivity?.[0]
          ?.city,
        community:
          pddData?.data?.projectActivity?.locationsOfProjectActivity?.[0]
            ?.community,
        geographicalLocationCoordinates:
          pddData?.data?.projectActivity?.locationsOfProjectActivity?.[0]
            ?.geographicalLocationCoordinates,
        optionalImages: mapBase64ToFields(
          pddData?.data?.projectActivity?.locationsOfProjectActivity?.[0]
            ?.additionalDocuments
        ),
        extraLocations:
          pddData?.data?.projectActivity?.locationsOfProjectActivity
            ?.slice(1)
            ?.map((location: any) => ({
              ...location,
              optionalImages: mapBase64ToFields(location?.additionalDocuments),
            })),
      });

      const netGHGEmissionReductions =
        pddData?.data?.applicationOfMethodology?.netGHGEmissionReductions;

      form2.setFieldsValue({
        estimatedNetEmissionReductions:
          netGHGEmissionReductions.yearlyGHGEmissionReductions?.map(
            (emissionData: any) => ({
              vintage: toMoment(emissionData.vintage),
            })
          ),
        totalNumberOfCreditingYears:
          netGHGEmissionReductions?.totalNumberOfCredingYears,
        baselineEmissionReductions: 0,
        baselineEmissions:
          pddData?.data?.projectActivity?.locationsOfProjectActivity?.map(
            (loc: any) => ({ location: loc.locationOfProjectActivity })
          ),
      });
      form5.setFieldsValue({
        onSiteInspection:
          pddData?.data?.projectActivity?.locationsOfProjectActivity?.map(
            (loc: any) => ({
              siteLocation: loc.locationOfProjectActivity,
            })
          ),
      });

      // The screening summary and document are the PDD's and shown read-only; the validator
      // supplies only their own risk category and remarks. A PDD from before the safeguards
      // section carries none, and the step turns editable instead.
      setPddScreeningAvailable(
        hasSafeguardsScreening(pddData?.data?.safeguardsScreening)
      );
      form10.setFieldsValue({
        // Prefilled from the PDD as the validator's starting point, but editable: confirming
        // the developer's category is the common case, changing it is the whole reason the two
        // are stored separately.
        overallRiskCategory:
          pddData?.data?.safeguardsScreening?.overallRiskCategory,
        screeningSummary:
          pddData?.data?.safeguardsScreening?.screeningSummary,
        screeningDocument: mapBase64ToFields(
          pddData?.data?.safeguardsScreening?.screeningDocument
        ),
      });
    }

    setLoading(false);
  };

  const handleValuesUpdate = (val: any) => {
    console.log("---------values--------", val);
    setExistingFormValues((prevVal: any) => {
      const tempContent = {
        ...prevVal.data,
        ...val,
      };
      return { ...prevVal, data: tempContent };
    });
  };

  useEffect(() => {
    if (state?.mode === FormMode?.CREATE) {
      fetchAndSetProgrammeData(id);
    }
  }, [id]);

  useEffect(() => {
    const getViewData = async () => {
      if (
        state?.mode === FormMode?.EDIT ||
        state?.mode === FormMode?.VERIFY ||
        state?.mode === FormMode?.VIEW
      ) {
        setLoading(true);
        let res;

        if (state?.mode === FormMode.VERIFY || state?.mode === FormMode.VIEW) {
          setDisableFields(true);
        }

        try {
          res = await post(API_PATHS.QUERY_DOCUMENT, {
            refId: state?.documentRefId,
            documentType: DocumentEnum.VALIDATION,
          });

          if (res?.statusText === "SUCCESS") {
            const data = res?.data;
            setDocumentId(data?.refId);
            let basicInformation = basicInformationMapDataToFields(
              data.data?.basicInformation
            );
            const docVersions =
              state?.documents?.[DocumentEnum.VALIDATION as any]?.version;
            const latestVersion = docVersions ? docVersions + 1 : 1;
            if (state?.mode === FormMode.EDIT) {
              basicInformation = {
                ...basicInformation,
                versionNumberValidationReport: latestVersion,
              };
            }
            form1.setFieldsValue(basicInformation);

            const ghgProjectDescription = ghgProjectDescriptionMapDataToFields(
              data.data?.ghgProjectDescription
            );
            form2.setFieldsValue(ghgProjectDescription);

            const executiveSummary = executiveSummaryMapDataToFields(
              data.data?.executiveSummary
            );
            form3.setFieldsValue(executiveSummary);

            const validationMethdology = validationMethodologyMapDataToFields(
              data.data?.validationMethdology
            );
            form4.setFieldsValue(validationMethdology);

            const meansOfValidation = meansOfValidationMapDataToFields(
              data.data?.meansOfValidation
            );
            form5.setFieldsValue(meansOfValidation);

            const validationFindings = validationFindingsMapDataToFields(
              data.data?.validationFindings
            );
            form6.setFieldsValue(validationFindings);

            const internalQualityControl =
              internalQualityControlMapDataToFields(
                data.data?.internalQualityControl
              );
            form7.setFieldsValue(internalQualityControl);

            const safeguardsScreening = safeguardsScreeningMapDataToFields(
              data.data?.safeguardsScreening
            );
            setPddScreeningAvailable(
              hasSafeguardsScreening(data.data?.safeguardsScreening)
            );
            form10.setFieldsValue(safeguardsScreening);

            const validationOpinion = validationOpinionMapDataToFields(
              data.data?.validationOpinion
            );
            form8.setFieldsValue(validationOpinion);

            const appendix = validationReportAppendixMapDataToFields(
              data.data?.appendix
            );
            form9.setFieldsValue(appendix);
          }
        } catch (error) {
          console.log("error", error);
        } finally {
          setLoading(false);
        }
      }
    };

    getViewData();
  }, [selectedVersion]);

  const steps = [
    {
      title: (
        <div
          ref={scrollSection}
          className="stepper-title-container project-detail-title"
        >
          <div className="title">{t("validationReport:form01Title")}</div>
        </div>
      ),
      description: (
        <BasicInformation
          next={next}
          prev={prev}
          form={form1}
          current={current}
          t={t}
          countries={countries}
          handleValuesUpdate={handleValuesUpdate}
          formMode={state?.mode}
          disableFields={disableFields}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          {/* <div className="step-count">01</div> */}
          <div className="title">{t("validationReport:form02Title")}</div>
        </div>
      ),
      description: (
        <GHGProjectDescription
          next={next}
          prev={prev}
          form={form2}
          current={current}
          t={t}
          countries={countries}
          handleValuesUpdate={handleValuesUpdate}
          formMode={state?.mode}
          disableFields={disableFields}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">01</div>
          <div className="title">{t("validationReport:form03Title")}</div>
        </div>
      ),
      description: (
        <ExecutiveSummary
          next={next}
          prev={prev}
          form={form3}
          current={current}
          t={t}
          handleValuesUpdate={handleValuesUpdate}
          formMode={state?.mode}
          disableFields={disableFields}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">02</div>
          <div className="title">{t("validationReport:form04Title")}</div>
        </div>
      ),
      description: (
        <ValidationMethodology
          next={next}
          prev={prev}
          form={form4}
          current={current}
          t={t}
          handleValuesUpdate={handleValuesUpdate}
          formMode={state?.mode}
          disableFields={disableFields}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">03</div>
          <div className="title">{t("validationReport:form05Title")}</div>
        </div>
      ),
      description: (
        <MeansOfValidation
          next={next}
          prev={prev}
          form={form5}
          current={current}
          t={t}
          handleValuesUpdate={handleValuesUpdate}
          projectCategory={projectCategory}
          disableFields={disableFields}
          formMode={state?.mode}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">04</div>
          <div className="title">{t("validationReport:form06Title")}</div>
        </div>
      ),
      description: (
        <ValidationFindings
          next={next}
          prev={prev}
          form={form6}
          current={current}
          t={t}
          handleValuesUpdate={handleValuesUpdate}
          projectCategory={projectCategory}
          disableFields={disableFields}
          formMode={state?.mode}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">05</div>
          <div className="title">{t("validationReport:form07Title")}</div>
        </div>
      ),
      description: (
        <InternalQualityControl
          next={next}
          prev={prev}
          form={form7}
          current={current}
          t={t}
          handleValuesUpdate={handleValuesUpdate}
          disableFields={disableFields}
          formMode={state?.mode}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">06</div>
          <div className="title">
            {t("validationReport:safeguardsScreeningTitle")}
          </div>
        </div>
      ),
      description: (
        <SafeguardsScreening
          next={next}
          prev={prev}
          form={form10}
          current={current}
          t={t}
          handleValuesUpdate={handleValuesUpdate}
          disableFields={disableFields}
          pddScreeningAvailable={pddScreeningAvailable}
          formMode={state?.mode}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">{stepCountLabel(7, 8, hiddenSteps)}</div>
          <div className="title">{t("validationReport:form08Title")}</div>
        </div>
      ),
      description: (
        <ValidationOpinion
          next={next}
          prev={prev}
          form={form8}
          current={current}
          t={t}
          handleValuesUpdate={handleValuesUpdate}
          disableFields={disableFields}
          formMode={state?.mode}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">{stepCountLabel(8, 9, hiddenSteps)}</div>
          <div className="title">{t("validationReport:form09Title")}</div>
        </div>
      ),
      description: (
        <ValidationReportAppendix
          next={next}
          prev={prev}
          form={form9}
          current={current}
          documentId={documentId}
          t={t}
          handleValuesUpdate={submitForm}
          disableFields={disableFields}
          formMode={state?.mode}
          handleLoading={handleLoading}
        />
      ),
    },
  ];

  if (loading) {
    return <Loading />;
  }
  return (
    <>
      <Steps
        progressDot
        direction="vertical"
        current={toVisibleStep(current, hiddenSteps)}
        items={visibleSteps(steps, hiddenSteps).map((step) => ({
          title: step.title,
          description: step.description,
        }))}
      />
    </>
  );
};

export default StepperComponent;
