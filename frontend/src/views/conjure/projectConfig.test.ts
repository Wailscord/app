import { expect, test } from "vitest";
import { projectDraft, projectPatch, type ProjectDetails } from "./projectConfig";
import type { Project } from "./projects";

const project: Project = { id: "1", name: "Trivia", owner_user_id: "2", install_scope: "user", flags: 4, has_full_access: true, supported_surfaces: [],
  preview_supported_surfaces: [], running: false, unread: false, owned: true, participating: false };
const details: ProjectDetails = { application: { id: "3", name: "Trivia", description: "Quiz" }, shareLinks: true, requested: 3n, approved: 1n };

test("saving sends only what changed", () => {
  const draft = projectDraft(project, details);
  expect(draft.sharing).toBe("link");
  expect(projectPatch(project, details, draft)).toBeUndefined();
  expect(projectPatch(project, details, { ...draft, name: " Quiz night ", description: "Quiz ", approved: 3n })).toEqual({ name: "Quiz night", approved_bot_permissions: "3" });
});

test("sharing keeps unrelated flags and turns links on or off", () => {
  const draft = projectDraft(project, details), shared = { ...project, flags: 6 };
  expect(projectPatch(project, details, { ...draft, sharing: "public" })).toEqual({ flags: 6 });
  expect(projectPatch(project, details, { ...draft, sharing: "collaborators" })).toEqual({ share_links_enabled: false });
  expect(projectPatch(shared, details, { ...draft, sharing: "collaborators" })).toEqual({ flags: 4, share_links_enabled: false });
  expect(projectPatch(shared, details, { ...draft, sharing: "link" })).toEqual({ flags: 4 });
});
