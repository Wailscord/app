import { vi } from "vitest";

vi.mock("@/stores/surveys", async (original) => ({ ...await original<typeof import("@/stores/surveys")>(), surveyAction: () => {} }));
