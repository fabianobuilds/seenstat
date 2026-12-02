// The words of the homepage each question was drafted from (QuestionSuggestion.questionEvidence): kept with the result and
// shown under the question, so a visitor sees why it was asked.
import { describe, expect, it } from "vitest";
import type { QuestionSuggestion } from "@seenstat/core";
import { questionsStepFrom, questionsStepOf, type StoredResult } from "@/lib/core-extra";
import { toResultView } from "@/lib/view";
import { sampleResult } from "./helpers";

const suggestion = (evidence: unknown): QuestionSuggestion =>
  ({
    brand: "Acme",
    brandTerms: ["Acme"],
    category: "furniture maker",
    country: "CH",
    language: "en",
    questions: ["q1", "q2", "q3", "q4"],
    costUsd: 0.01,
    questionEvidence: evidence,
  }) as unknown as QuestionSuggestion;

describe("homepage words behind each question", () => {
  it("keeps one cleaned piece per question asked, or nothing when they do not fit", () => {
    expect(questionsStepFrom(suggestion(["  Furniture   made to measure ", "Tables", "Benches", "Beam beds"])).evidence).toEqual([
      "Furniture made to measure",
      "Tables",
      "Benches",
      "Beam beds",
    ]);
    // Only the questions really asked
    expect(questionsStepFrom(suggestion(["a", "b", "c", "d"]), 2).evidence).toEqual(["a", "b"]);
    // Missing, too few, empty or not text: nothing
    expect(questionsStepFrom(suggestion(undefined)).evidence).toBeNull();
    expect(questionsStepFrom(suggestion(["a", "b"])).evidence).toBeNull();
    expect(questionsStepFrom(suggestion(["a", "", "c", "d"])).evidence).toBeNull();
    expect(questionsStepFrom(suggestion(["a", 2, "c", "d"])).evidence).toBeNull();
    // Long pieces are cut
    const long = questionsStepFrom(suggestion(["x".repeat(500), "b", "c", "d"])).evidence!;
    expect(long[0]!.length).toBe(200);
    expect(long[0]!.endsWith("…")).toBe(true);
  });

  it("is read back from a stored result and shown with its question", () => {
    const result = sampleResult("example.com") as StoredResult;
    result.questionsStep = { city: null, site: null, kinds: null, evidence: ["Furniture made to measure", "Tables", "Benches", "Beam beds"] };
    expect(questionsStepOf(result).evidence).toEqual(["Furniture made to measure", "Tables", "Benches", "Beam beds"]);
    const view = toResultView("example.com", result);
    expect(view.answers.map((q) => q.evidence)).toEqual(["Furniture made to measure", "Tables", "Benches", "Beam beds"]);

    // A stored list that does not match the questions asked is ignored; older results have none
    result.questionsStep = { city: null, site: null, kinds: null, evidence: ["only one"] };
    expect(questionsStepOf(result).evidence).toBeNull();
    expect(toResultView("example.com", sampleResult("example.com")).answers.every((q) => q.evidence === null)).toBe(true);
  });
});
