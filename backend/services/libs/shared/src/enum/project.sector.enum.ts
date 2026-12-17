export enum ProjectSectorEnum {
    ENERGY = 'Energy',
    AGRICULTURE = 'Agriculture',
    HEALTH = 'Health',
    EDUCATION = 'Education',
    TRANSPORT = 'Transport',
    MANUFACTURING = 'Manufacturing',
    HOSPITALITY = 'Hospitality',
    FORESTRY = 'Forestry',
    WASTE = 'Waste',
    OTHER = 'Other',
}

// Projects and risk profile templates name sectors in two different vocabularies.
//
// A project is created against InfSectorEnum, whose values are the SCREAMING_CASE member
// names ("ENERGY"), and that is what project_entity.sector holds. Templates key on the enum
// above, whose values are the display labels ("Energy"). Same ten members, two string forms,
// so the two never match by equality - every lookup that crosses from a project to a template
// has to come through here first.
//
// The bridge is the member name, which both enums share. A value already in this enum's
// vocabulary passes through untouched. Returns undefined for anything else, so callers choose
// whether an unknown sector is an error or simply a project with no profile.
export const resolveProjectSector = (
  sector: string | undefined
): ProjectSectorEnum | undefined => {
  if (!sector) {
    return undefined;
  }

  if ((Object.values(ProjectSectorEnum) as string[]).includes(sector)) {
    return sector as ProjectSectorEnum;
  }

  return (ProjectSectorEnum as Record<string, ProjectSectorEnum>)[sector.toUpperCase()];
};
