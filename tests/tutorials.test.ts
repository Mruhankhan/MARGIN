import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, as } from "./helpers";
import { saveTutorialProgress, tutorialProgress } from "@/server/services/tutorials";
import { TUTORIALS, TUTORIAL_IDS, guideForPath } from "@/shared/tutorials";
import { ValidationError } from "@/server/services/context";

describe("tutorial progress", () => {
  beforeEach(async () => {
    await freshDb();
  });

  it("starts empty, so the first visit opens the tour", async () => {
    expect(await tutorialProgress(await as("usr_manager"))).toEqual({});
  });

  it("saves, resumes and completes per member", async () => {
    const m = await as("usr_manager");
    await saveTutorialProgress(m, "tour", "in_progress", 3);
    await saveTutorialProgress(m, "tour", "skipped", 4);
    await saveTutorialProgress(m, "contracts", "completed", 0);
    expect(await tutorialProgress(m)).toEqual({ tour: { status: "skipped", step: 4 }, contracts: { status: "completed", step: 0 } });
    // Another member, and another organization, see none of it.
    expect(await tutorialProgress(await as("usr_buyer"))).toEqual({});
    expect(await tutorialProgress(await as("usr_b_admin"))).toEqual({});
  });

  it("rejects unknown tutorials, statuses and steps, and caps the step at the last one", async () => {
    const m = await as("usr_manager");
    await expect(saveTutorialProgress(m, "everything", "completed", 0)).rejects.toBeInstanceOf(ValidationError);
    await expect(saveTutorialProgress(m, "tour", "deleted", 0)).rejects.toBeInstanceOf(ValidationError);
    await expect(saveTutorialProgress(m, "tour", "in_progress", -1)).rejects.toBeInstanceOf(ValidationError);
    await expect(saveTutorialProgress(m, "tour", "in_progress", 1.5)).rejects.toBeInstanceOf(ValidationError);
    const saved = await saveTutorialProgress(m, "requests", "in_progress", 999);
    expect(saved.step).toBe(TUTORIALS.requests.steps.length - 1);
  });
});

describe("tutorial definitions", () => {
  it("every step that spotlights something lives on a page, and every guide maps from its pages", () => {
    for (const id of TUTORIAL_IDS) {
      for (const s of TUTORIALS[id].steps) {
        if (s.target) expect(s.route, `${id}: ${s.title}`).toMatch(/^\/app/);
        // Only steps that lead to the next step's page may wait for a click, and never on a form submit.
        if (s.clickToAdvance) expect(s.target).toBeTruthy();
      }
    }
    expect(guideForPath("/app/requests/new")).toBe("requests");
    expect(guideForPath("/app/contracts/ct_1")).toBe("contracts");
    expect(guideForPath("/app/settings")).toBeNull();
    const parts = TUTORIALS.tour.parts;
    expect(parts).toHaveLength(6);
    expect(parts.reduce((n, p) => n + p.length, 0)).toBe(TUTORIALS.tour.steps.length);
  });
});
