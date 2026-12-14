export const projectScopeList = (t: any) => {
  return [
    {
      id: 'isProjectScopeEnergyIndustries',
      label: t('validationReport:energyIndustry'),
    },
    {
      id: 'isProjectScopeEnergyDistribution',
      label: t('validationReport:entergyDistribution'),
    },
    {
      id: 'isProjectScopeEnergyDemand',
      label: t('validationReport:energyDemand'),
    },
    {
      id: 'isProjectScopeManufacturingIndustries',
      label: t('validationReport:manufacturingIndustry'),
    },
    {
      id: 'isProjectScopeChemicalIndustries',
      label: t('validationReport:chemicalIndustries'),
    },
    {
      id: 'isProjectScopeChemicalIndustry',
      label: t('validationReport:chemicalIndustry'),
    },
    {
      id: 'isProjectScopeConstruction',
      label: t('validationReport:construction'),
    },
    {
      id: 'isProjectScopeTransport',
      label: t('validationReport:transport'),
    },
    {
      id: 'isProjectScopeMining',
      label: t('validationReport:miningMineralProduction'),
    },
    {
      id: 'isProjectScopeFugitiveEmissionsFromFuel',
      label: t('validationReport:fugitiveEmissionsFromProduction'),
    },
    {
      id: 'isProjectScopeFugitiveEmissionsFromHalocarbons',
      label: t('validationReport:fugitiveEmissionsHexafluoride'),
    },
    {
      id: 'isProjectScopeSolventsUse',
      label: t('validationReport:solventsUse'),
    },
    {
      id: 'isProjectScopeWasteHandling',
      label: t('validationReport:wasteHandlingDisposal'),
    },
    {
      id: 'isProjectScopeAfforestation',
      label: t('validationReport:afforestationandReforestation'),
    },
    {
      id: 'isProjectScopeAgriculture',
      label: t('validationReport:agriculture'),
    },
  ];
};

// Did a safeguards screening actually reach this report?
//
// The Validation Report shows the PDD's screening summary and document read-only - they are the
// developer's words, not the validator's. But PDDs submitted before the safeguards section
// existed carry no screening at all, and a read-only empty field would leave the validator no
// way to record one. So the step falls back to editable when this returns false.
//
// Takes the safeguardsScreening object, from the PDD on create and from the saved report
// afterwards.
export const hasSafeguardsScreening = (safeguardsScreening: any): boolean => {
  if (!safeguardsScreening) return false;

  const summary = safeguardsScreening?.screeningSummary;
  const document = safeguardsScreening?.screeningDocument;

  return (
    (typeof summary === 'string' && summary.trim() !== '') ||
    (Array.isArray(document) && document.length > 0)
  );
};
