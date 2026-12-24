import { useEffect, useRef, useState } from "react";
import { Steps, message } from "antd";
import { BasicInformationStep } from "./BasicInformation";
import "./MonitoringReport.scss";
import { ProjectActivityStep } from "./ProjectActivityStep";
import { ImplementationOfProjectActivityStep } from "./ImplementationOfProjectActivity";
import { DescriptionOfMSStep } from "./DescriptionOfMonitoringSystemStep";
import { DataAndParametersStep } from "./DataAndParametersStep";
import { CalcEmissionReductionStep } from "./CalcOfEmissionReductionStep";
import { AnnexureStep } from "./AppendixStep";
import SafeguardsStep from "./SafeguardsStep";
import { useForm } from "antd/lib/form/Form";
import { useConnection } from "../../Context/ConnectionContext/connectionContext";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { DocumentEnum } from "../../Definitions/Enums/document.enum";
import { FormMode } from "../../Definitions/Enums/formMode.enum";
import { PopupInfo } from "../../Definitions/Definitions/ndcDetails.definitions";
import { API_PATHS } from "../../Config/apiConfig";
import { ROUTES } from "../../Config/uiRoutingConfig";
import { CustomStepsProps } from "./StepProps";
import { Loading } from "../Loading/loading";
import {
  AnnexureMapDataToFields,
  basicInformationMapDataToFields,
  calcEmissionReductionMapDataToFields,
  dataAndParametersMapDataToFields,
  descriptionOfMMapDataToFields,
  implementationOfProjectAcitivityMapDataToFields,
  projectActivityMapDataToFields,
} from "./viewDataMap";
import { mapBase64ToFields } from "../../Utils/mapBase64ToFields";
import { INF_SECTORAL_SCOPE } from "../AddNewProgramme/ProgrammeCreationComponent";
import { safeClone } from "../../Utils/deepCopy";
import { defaultTimeout } from "../../Definitions/Constants/defaultTimeout";
import { SafeguardsProfile } from "./Safeguards/interface";
import { SesRiskCategorySource } from "../../Definitions/Enums/projectSafeguards";
import {
  hasSafeguardsScreening,
  mapRegisterToFields,
  toSectorLabel,
} from "./Safeguards/helper";
import { useSettingsContext } from "../../Context/SettingsContext/settingsContext";
import {
  nextVisibleStep,
  prevVisibleStep,
  stepCountLabel,
  toVisibleStep,
  visibleSteps,
  withoutSafeguardsData,
} from "../../Utils/optionalSteps";

// Logical index of the Safeguards step; hidden when SAFEGUARDS_ENABLED=false.
const SAFEGUARDS_STEP = 6;

const StepperComponent = (props: CustomStepsProps) => {
  const navigate = useNavigate();
  const { translator, t } = props;
  const [current, setCurrent] = useState(0);
  const { safeguardsEnabled, refreshFeatures } = useSettingsContext();
  const hiddenSteps = safeguardsEnabled ? [] : [SAFEGUARDS_STEP];
 
  const { post, get } = useConnection();
  const { id } = useParams();
  const [documentId, setDocumentId] = useState<string>();

  const [maxNetGHGReduction, setMaxNetGHGReduction] = useState<number>();

  // The sector's published risk profile, and where the overall risk category was carried over
  // from. Both decide how the safeguards step renders: no profile means free-text pickers and a
  // "create your own" banner, and no carried category means it is the developer's to choose.
  const [safeguardsProfile, setSafeguardsProfile] = useState<SafeguardsProfile | undefined>();
  const [carriedCategorySource, setCarriedCategorySource] = useState<
    SesRiskCategorySource | undefined
  >();
  // True when this report has no register at all - a monitoring report filed before this
  // feature. The step then renders a notice and leaves NEXT open, because the stepper has no
  // clickable steps and an unsatisfiable one is a report that can never be submitted.
  const [safeguardsNotApplicable, setSafeguardsNotApplicable] = useState<boolean>(false);
  // "V1.1" on a saved record, so a developer correcting a returned report can see which revision
  // they are in. Absent on a first submission, whose label is not assigned until submit.
  const [safeguardsVersionLabel, setSafeguardsVersionLabel] = useState<string | undefined>();

  const [basicInformationForm] = useForm();
  const [projectActivityForm] = useForm();
  const [implementationStatusForm] = useForm();
  const [descriptionOfMonitoringForm] = useForm();
  const [dataAndParametersForm] = useForm();
  const [qualificationForm] = useForm();
  const [safeguardsForm] = useForm();
  const [annexuresForm] = useForm();

  const { state } = useLocation();

  const [loading, setLoading] = useState<boolean>(
    state?.mode === FormMode.VIEW ||
      state?.mode === FormMode.EDIT ||
      state?.mode === FormMode?.VERIFY
  );

  const handleLoading = (val: boolean) => {
    setLoading(val);
  };

  const scrollSection = useRef({} as any);

  const [disableFields, setDisableFields] = useState<boolean>(false);

  const [values, setValues] = useState({
    projectRefId: id,
    name: "monitoringReport",
    companyId: undefined,
    documentType: DocumentEnum.MONITORING,
    data: {},
  });

  const scrollToDiv = () => {
    if (scrollSection.current) {
      scrollSection.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  const navigateToDetailsPage = () => {
    navigate(ROUTES.PROGRAMME_DETAILS_BY_ID(String(id)));
  };

  const next = () => {
    setCurrent(nextVisibleStep(current, hiddenSteps));
    scrollToDiv();
  };

  const prev = () => {
    setCurrent(prevVisibleStep(current, hiddenSteps));
    scrollToDiv();
  };

  // The sector's ACTIVE risk profile. A sector with no published library answers
  // profileAvailable: false rather than failing - that is the "no template to load, create your
  // own" case, and a developer there must still be able to fill the step in by hand.
  const fetchSafeguardsProfile = async (sector?: string) => {
    if (!sector || !safeguardsEnabled) return;
    try {
      const response = await get(API_PATHS.RPT_ACTIVE_PROFILE(sector));
      if (response?.data) {
        setSafeguardsProfile(response.data);
      }
    } catch (error) {
      // Not fatal: the step falls back to free text, which is the same thing it does for a
      // sector that genuinely has no library. Blocking the whole report because the library
      // could not be read would be worse than collecting the register without its suggestions.
      console.log("Error fetching risk profile for sector", sector, error);
      setSafeguardsProfile({
        profileAvailable: false,
        sector,
        templateId: null,
        templateVersionId: null,
        templateVersionNumber: null,
        activities: [],
        risks: [],
        measures: [],
        indicators: [],
      });
    }
  };

  // The legacy path's one job: the register is empty, but the project behind it still has a
  // sector, and the step shows it. Only reached when no record came back, so the extra fetch
  // costs nothing on the normal path.
  const fetchProjectSector = async (): Promise<string | undefined> => {
    try {
      const response = await post(API_PATHS.PROGRAMME_BY_ID, { programmeId: id });
      return toSectorLabel(response?.data?.sector);
    } catch (error) {
      console.log("Error fetching project sector for safeguards", error);
      return undefined;
    }
  };

  const markSafeguardsNotApplicable = async (savedSector?: string) => {
    setSafeguardsNotApplicable(true);
    const sector = savedSector ?? (await fetchProjectSector());
    if (sector) safeguardsForm.setFieldsValue({ sector });
  };

  // Restores a saved register into the form, for VIEW and for EDIT after a rejection.
  //
  // Reads the register's own tables rather than the document's jsonb for two reasons: the
  // snapshot text is what a reopened report must keep showing even after the template was
  // revised, and the indicator ids a certifier's ratings hang off exist only there. A record
  // that is simply absent - a report filed before this feature - renders as the project's
  // sector over an empty register.
  const loadSafeguardsRecord = async (documentRefId: any, savedSector?: string) => {
    // Module off: the step is hidden, so there is nothing to restore into it.
    if (!documentRefId || !safeguardsEnabled) return;
    try {
      const response = await get(API_PATHS.PROJECT_SES_RECORD(documentRefId));
      const record = response?.data;
      if (!record) {
        await markSafeguardsNotApplicable(savedSector);
        return;
      }
      safeguardsForm.setFieldsValue(mapRegisterToFields(record));
      setSafeguardsVersionLabel(record?.versionLabel);
      setCarriedCategorySource(
        record?.riskCategorySource === SesRiskCategorySource.VALIDATION ||
          record?.riskCategorySource === SesRiskCategorySource.PDD
          ? record.riskCategorySource
          : undefined
      );
      await fetchSafeguardsProfile(record?.sector ?? savedSector);
    } catch (error) {
      console.log("Error fetching safeguards register", error);
      await markSafeguardsNotApplicable(savedSector);
    }
  };

  const fetchAndSetData = async (programId: any) => {
    setLoading(true);

    let programmeData = null;
    //let orgData = null;
    let pddData = null;
    let validationData = null;

    console.log("-------state mon---------", state);
    try {
      //fetch programme data
      const programmeResponse = await post(API_PATHS.PROGRAMME_BY_ID, {
        programmeId: programId,
      });
      if (programmeResponse?.statusText === "SUCCESS") {
        programmeData = programmeResponse?.data;
        console.log(
          "-------programme data Monitoring-----------",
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

    try {
      //fetch validation data
      const validationResponse = await post(API_PATHS.QUERY_DOCUMENT, {
        refId: state?.documents?.VALIDATION?.refId,
        documentType: DocumentEnum.VALIDATION,
      });
      if (validationResponse?.statusText === "SUCCESS") {
        validationData = validationResponse?.data?.data;
        console.log(
          "---------validation data monitoring----------",
          validationData
        );
      }
    } catch (error) {
      console.log("Error fetching data from validation report", error);
    }

    // Deliberately OUTSIDE the three-way guard below. The safeguards step only needs the
    // programme and a screening: a project whose Validation Report has not been filed, or whose
    // fetch failed, would otherwise get an empty sector and category on a step that cannot
    // collect them itself - the sector is read-only by design.
    if (programmeData) {
      // The category is recorded in the PDD, then confirmed or changed by the certifier in the
      // Validation Report. The certifier's value is the one the project carries into
      // monitoring, so the Validation Report wins; the PDD is the fallback for a validation
      // filed without a screening (or not reachable). Neither: the developer picks.
      const validationScreening = validationData?.safeguardsScreening;
      const pddScreening = pddData?.data?.safeguardsScreening;
      const validationCategory = validationScreening?.overallRiskCategory;
      const fromValidation =
        typeof validationCategory === "string" && validationCategory.trim() !== "";
      const fromPdd = !fromValidation && hasSafeguardsScreening(pddScreening);
      const carriedScreening = fromValidation
        ? validationScreening
        : fromPdd
        ? pddScreening
        : undefined;

      setCarriedCategorySource(
        fromValidation
          ? SesRiskCategorySource.VALIDATION
          : fromPdd
          ? SesRiskCategorySource.PDD
          : undefined
      );

      safeguardsForm.setFieldsValue({
        sector: toSectorLabel(programmeData?.sector),
        // Where nothing was carried over, the field is left empty AND editable, which is what
        // an undefined carriedCategorySource switches on.
        overallRiskCategory: carriedScreening?.overallRiskCategory,
        screeningDocument: carriedScreening?.screeningDocument,
      });

      await fetchSafeguardsProfile(toSectorLabel(programmeData?.sector));
    }

    if (programmeData && pddData && validationData) {
      const tempNetGHGEmisisionReduction =
        Number(programmeData?.creditEst) -
        (Number(programmeData?.creditBalance) +
          Number(programmeData?.creditRetired) +
          Number(programmeData?.creditTransferred));

      console.log(
        "-----------tempNetGHG---------",
        tempNetGHGEmisisionReduction
      );
      setMaxNetGHGReduction(Number(tempNetGHGEmisisionReduction));

      const docVersions =
        state?.documents?.[DocumentEnum.MONITORING as any]?.version;
      const latestVersion = docVersions ? docVersions + 1 : 1;
      basicInformationForm.setFieldsValue({
        bi_sectoralScope:
          INF_SECTORAL_SCOPE[programmeData?.sectoralScope] || "NA",
        bi_projectTitle:
          validationData?.basicInformation?.titleOfTheProjectActivity,
        bi_applicablePDDVersionNo:
          validationData?.basicInformation?.versionNumberPDD,
        bi_projectDeveloper: programmeData?.projectParticipant,
        bi_hostParty: validationData?.basicInformation?.hostParty,
        bi_appliedMethodologies:
          validationData?.basicInformation?.appliedMethodologies,
        bi_unfccRefNo: validationData?.basicInformation?.unfccRefNo,
        bi_versionNoOfMR: latestVersion,
      });
      projectActivityForm.setFieldsValue({
        projectParticipants:
          pddData?.data?.projectActivity?.projectParticipants,
        pa_creditingPeriodType:
          pddData?.data?.startDateCreditingPeriod?.creditingPeriodType,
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
              uploadImages: mapBase64ToFields(location?.additionalDocuments),
            })),
      });
    }
    setLoading(false);
  };

  // const setLatestVersion = () => {
  //   if (state?.mode === FormMode.CREATE || state?.mode === FormMode.EDIT) {
  //     basicInformationForm.setFieldsValue({
  //       bi_versionNoOfMR: state?.documents?.[DocumentEnum.MONITORING as any]?.version ?? 0 + 1,
  //     });
  //   }
  // };

  useEffect(() => {
    const getViewData = async () => {
      if (
        state?.mode === FormMode.EDIT ||
        state?.mode === FormMode.VERIFY ||
        state?.mode === FormMode.VIEW
      ) {
        setLoading(true);

        let res: any;

        if (state?.mode === FormMode.VIEW || state?.mode === FormMode.VERIFY) {
          setDisableFields(true);
        }

        try {
          res = await post(API_PATHS.QUERY_DOCUMENT, {
            refId: state?.documentRefId,
            documentType: DocumentEnum.MONITORING,
          });

          if (res?.statusText === "SUCCESS") {
            const data = res?.data;
            setDocumentId(data?.refId);

            console.log(
              "--------mon res 2---------",
              data,
              data.data.basicInformation
            );

            let basicInformation = basicInformationMapDataToFields(
              data.data.projectDetails
            );
            console.log(
              "-----------state getview monitoring-----------",
              state
            );
            const docVersions =
              state?.documents?.[DocumentEnum.MONITORING as any]?.version;
            const latestVersion = docVersions ? docVersions + 1 : 1;
            console.log("------------latest version-----------", latestVersion);
            if (state?.mode === FormMode.EDIT) {
              basicInformation = {
                ...basicInformation,
                bi_versionNoOfMR: latestVersion,
              };
            }
            basicInformationForm.setFieldsValue(basicInformation);

            const projectActivity = projectActivityMapDataToFields(
              data.data.projectActivityDetails
            );
            projectActivityForm.setFieldsValue(projectActivity);

            const implementationOfProjectActivityDetails =
              implementationOfProjectAcitivityMapDataToFields(
                data.data.implementationOfProjectActivityDetails
              );
            implementationStatusForm.setFieldsValue(
              implementationOfProjectActivityDetails
            );

            const descriptionOfMonitoringReport = descriptionOfMMapDataToFields(
              data.data.descriptionOfMonitoringReport
            );
            descriptionOfMonitoringForm.setFieldsValue(
              descriptionOfMonitoringReport
            );

            const dataAndParameterDetails = dataAndParametersMapDataToFields(
              data.data.dataAndParameterDetails
            );
            dataAndParametersForm.setFieldsValue(dataAndParameterDetails);

            const calcEmissionReductions = calcEmissionReductionMapDataToFields(
              data.data.calcEmissionReductions
            );
            qualificationForm.setFieldsValue(calcEmissionReductions);

            // The saved register, read back from its own tables rather than from the
            // document's jsonb: the ids the certifier's ratings attach to only exist there, and
            // the snapshot text is what a reopened report must keep showing.
            await loadSafeguardsRecord(data?.refId, data.data?.safeguards?.sector);

            const appendix = AnnexureMapDataToFields(data.data.appendix);
            annexuresForm.setFieldsValue(appendix);
          }
        } catch (error: any) {
          console.log("-------error--------", error);
        } finally {
          setLoading(false);
        }
      }
    };

    getViewData();
  }, []);

  const submitForm = async (appendixVals: any) => {
    try {
      setLoading(true);
      const tempValues = {
        ...safeClone(values),
        data: {
          ...safeClone(values.data),
          appendix: appendixVals,
        },
      };

      // Re-read the module flag right before sending: a page that loaded on the "on"
      // fallback must not send safeguards data to a backend that has the module off.
      const { safeguardsEnabled: safeguardsOn } = await refreshFeatures();
      const res = await post(
        API_PATHS.ADD_DOCUMENT,
        withoutSafeguardsData(tempValues, safeguardsOn)
      );
      if (res?.statusText === "SUCCESS") {
        message.open({
          type: "success",
          content:
            state?.mode === FormMode.EDIT
              ? "Monitoring Report has been edited successfully"
              : "Monitoring Report has been submitted successfully",
          duration: 4,
          style: { textAlign: "right", marginRight: 15, marginTop: 10 },
        });
        setTimeout(() => {
          navigateToDetailsPage();
          setLoading(false);
        }, defaultTimeout);
      }
    } catch (error: any) {
      if (error.status === 400) {
        message.open({
          type: "error",
          content: error.message,
          duration: 4,
          style: { textAlign: "right", marginRight: 15, marginTop: 10 },
        });
      } else {
        message.open({
          content: "Something went wrong",
          duration: 4,
          style: { textAlign: "right", marginRight: 15, marginTop: 10 },
        });
      }
      setLoading(false);
    }
  };

  const handleValuesUpdate = (val: any) => {
    console.log("----------temp vals stepper-------------", val);
    setValues((prevVal: any) => {
      const tempContent = {
        ...prevVal.data,
        ...val,
      };
      return { ...prevVal, data: tempContent };
    });
  };

  useEffect(() => {
    if (state?.mode === FormMode?.CREATE) {
      fetchAndSetData(id);
      //setLatestVersion();
    }
    projectActivityForm.setFieldValue("projectParticipants", [
      { partiesInvolved: "", projectParticipants: [{ participant: "" }] },
    ]);
  }, []);

  const steps = [
    {
      title: (
        <div ref={scrollSection} className="stepper-title-container">
          <div className="title">{t("monitoringReport:title01")}</div>
        </div>
      ),
      description: (
        <BasicInformationStep
          translator={translator}
          t={t}
          current={current}
          form={basicInformationForm}
          formMode={state?.mode}
          disableFields={disableFields}
          next={next}
          prev={navigateToDetailsPage}
          handleValuesUpdate={handleValuesUpdate}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">01</div>
          <div className="title">{t("monitoringReport:title02")}</div>
        </div>
      ),
      description: (
        <ProjectActivityStep
          translator={translator}
          t={t}
          current={current}
          form={projectActivityForm}
          formMode={state?.mode}
          disableFields={disableFields}
          next={next}
          prev={prev}
          handleValuesUpdate={handleValuesUpdate}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">02</div>
          <div className="title">{t("monitoringReport:title03")}</div>
        </div>
      ),
      description: (
        <ImplementationOfProjectActivityStep
          translator={translator}
          t={t}
          current={current}
          form={implementationStatusForm}
          formMode={state?.mode}
          disableFields={disableFields}
          next={next}
          prev={prev}
          handleValuesUpdate={handleValuesUpdate}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">03</div>
          <div className="title">{t("monitoringReport:title04")}</div>
        </div>
      ),
      description: (
        <DescriptionOfMSStep
          translator={translator}
          t={t}
          current={current}
          form={descriptionOfMonitoringForm}
          formMode={state?.mode}
          disableFields={disableFields}
          next={next}
          prev={prev}
          handleValuesUpdate={handleValuesUpdate}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">04</div>
          <div className="title">{t("monitoringReport:title05")}</div>
        </div>
      ),
      description: (
        <DataAndParametersStep
          translator={translator}
          t={t}
          current={current}
          form={dataAndParametersForm}
          formMode={state?.mode}
          disableFields={disableFields}
          next={next}
          prev={prev}
          handleValuesUpdate={handleValuesUpdate}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">05</div>
          <div className="title">{t("monitoringReport:title06")}</div>
        </div>
      ),
      description: (
        <CalcEmissionReductionStep
          translator={translator}
          t={t}
          current={current}
          form={qualificationForm}
          formMode={state?.mode}
          disableFields={disableFields}
          next={next}
          prev={prev}
          // projectCategory={projectCategory}
          handleValuesUpdate={handleValuesUpdate}
          maxNetGHGReduction={maxNetGHGReduction}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">06</div>
          <div className="title">{t("monitoringReport:titleSafeguards")}</div>
        </div>
      ),
      description: (
        <SafeguardsStep
          translator={translator}
          t={t}
          current={current}
          form={safeguardsForm}
          formMode={state?.mode}
          disableFields={disableFields}
          next={next}
          prev={prev}
          handleValuesUpdate={handleValuesUpdate}
          profile={safeguardsProfile}
          carriedCategorySource={carriedCategorySource}
          notApplicable={safeguardsNotApplicable}
          versionLabel={safeguardsVersionLabel}
        />
      ),
    },
    {
      title: (
        <div className="stepper-title-container">
          <div className="step-count">{stepCountLabel(7, 7, hiddenSteps)}</div>
          <div className="title">{t("monitoringReport:title07")}</div>
        </div>
      ),
      description: (
        <AnnexureStep
          t={t}
          current={current}
          translator={translator}
          form={annexuresForm}
          formMode={state?.mode}
          disableFields={disableFields}
          prev={prev}
          next={navigateToDetailsPage}
          handleValuesUpdate={submitForm}
          documentId={documentId}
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
