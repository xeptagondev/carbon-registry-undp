// Re-exported so the fixtures can be typed without importing the service, which would pull the
// whole Nest provider graph into a file that only builds plain objects.
export type { SesRegisterPayload } from "../dto/project.safeguards.payload";
export type { SesSourceContext as SesSourceContextLike } from "./project-safeguards.service";
