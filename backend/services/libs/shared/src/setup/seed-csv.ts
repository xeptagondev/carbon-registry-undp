/**
 * Seeds default organisations and users from the CSVs at national-api
 * start-up, only when SEED_USERS_CSV=true. Insert-only, so a restart never
 * resets an existing account. File contents are never logged.
 */
export const SEED_CSV_FLAG = "SEED_USERS_CSV";

/** In import order: users reference their organisation's tax id. */
const SEED_FILES: { file: string; type: string; label: string }[] = [
  { file: "organisations.csv", type: "IMPORT_ORG", label: "organisations" },
  { file: "users.csv", type: "IMPORT_USERS", label: "users" },
];

export interface SeedCsvDeps {
  exists: (path: string) => boolean;
  read: (path: string) => string;
  run: (event: { type: string; body: string }) => Promise<unknown>;
  log: (message: string) => void;
}

export async function seedFromCsvIfEnabled(
  env: Record<string, string | undefined>,
  deps: SeedCsvDeps
): Promise<void> {
  const present = SEED_FILES.filter((f) => deps.exists(f.file));
  if (present.length === 0) {
    return;
  }
  if (env[SEED_CSV_FLAG] !== "true") {
    deps.log(
      `Found ${present.map((f) => f.file).join(", ")} but ${SEED_CSV_FLAG} is not "true": ` +
        "skipping CSV seed"
    );
    return;
  }
  for (const { file, type, label } of present) {
    const body = deps.read(file);
    const rows = body.split("\n").filter((l) => l.trim() !== "").length - 1;
    // Count only: the file holds passwords.
    deps.log(`Seeding up to ${Math.max(rows, 0)} ${label} from ${file} (insert-only)`);
    await deps.run({ type, body });
  }
}
