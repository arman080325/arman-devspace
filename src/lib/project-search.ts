import type { Project } from "@/types/project";

/**
 * Parses an optional leading `#` followed by 1–3 digits (e.g. `#24`, `24`, `024`, `#024`)
 * into a positive integer project number, or `null` when the query is non-numeric.
 */
export function parseProjectNumberQuery(rawQuery: string): number | null {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  const match = /^#?(\d{1,3})$/.exec(trimmed);
  if (!match) return null;

  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num >= 1 ? num : null;
}

/**
 * Matches a project against a user search query using normalized `#`-prefixed
 * project number parsing and case-insensitive metadata matching.
 */
export function matchesProjectSearch(
  project: Project,
  rawQuery: string,
  options?: { includeExtendedFields?: boolean },
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const parsedNum = parseProjectNumberQuery(q);
  if (parsedNum !== null) {
    return project.number === parsedNum;
  }

  if (
    project.title.toLowerCase().includes(q) ||
    project.description.toLowerCase().includes(q) ||
    project.category.toLowerCase().includes(q) ||
    project.technologies?.some((t) => t.toLowerCase().includes(q))
  ) {
    return true;
  }

  if (options?.includeExtendedFields) {
    if (
      project.slug.toLowerCase().includes(q) ||
      (project.originalRepoUrl ?? "").toLowerCase().includes(q) ||
      project.recommendedStack?.some((s) => s.toLowerCase().includes(q))
    ) {
      return true;
    }
  }

  return false;
}
