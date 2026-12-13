import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildEnhancementPrompt } from "../src/lib/ai-enhance/prompt";
import {
  createProviderConfiguration,
  generateWithProvider,
} from "../src/lib/ai-enhance/providers";
import type {
  ProviderGenerationResult,
  ProviderId,
} from "../src/lib/ai-enhance/types";
import { aiQualityCases, type AiQualityCase } from "../tests/fixtures/ai-quality/cases";
import { evaluateAiQualityCase } from "../tests/helpers/ai-quality";
import { loadAiLiveConfiguration } from "./ai-live-config";

export interface AiQualityReview {
  status: "pending";
  reviewer: null;
  reviewedAt: null;
  taskAdherence: null;
  factualPreservation: null;
  usefulnessReadability: null;
  notes: null;
}

export interface AiQualityCaseResult {
  id: string;
  type: AiQualityCase["type"];
  provider: ProviderId;
  model: string;
  passed: boolean;
  failures: string[];
  output: string;
  humanReview: AiQualityReview;
}

export interface AiQualityReport {
  generatedAt: string;
  provider: ProviderId;
  model: string;
  summary: { passed: number; failed: number };
  cases: AiQualityCaseResult[];
}

type QualityEnvironment = Record<string, string | undefined>;
type Generate = (
  provider: ProviderId,
  prompt: string,
  signal: AbortSignal,
  configuration: ReturnType<typeof createProviderConfiguration>,
) => Promise<ProviderGenerationResult>;

interface RunAiQualityEvaluationOptions {
  env?: QualityEnvironment;
  cases?: AiQualityCase[];
  now?: () => Date;
  saveReport?: (report: AiQualityReport) => Promise<void> | void;
  generate?: Generate;
}

const reportPath = path.join("artifacts", "ai-quality", "latest.json");

function redactSecret(value: string, secret: string) {
  return secret ? value.split(secret).join("[REDACTED]") : value;
}

async function writeReport(report: AiQualityReport) {
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

export async function runAiQualityEvaluation({
  env = process.env,
  cases = aiQualityCases,
  now = () => new Date(),
  saveReport = writeReport,
  generate = generateWithProvider,
}: RunAiQualityEvaluationOptions = {}) {
  const { provider, model, configuration } = loadAiLiveConfiguration(env);
  const secret = env.AI_LIVE_API_KEY ?? "";
  const caseResults: AiQualityCaseResult[] = [];

  for (const testCase of cases) {
    try {
      const prompt = buildEnhancementPrompt(testCase.source, testCase.type);
      const result = await generate(
        provider,
        prompt,
        AbortSignal.timeout(60_000),
        configuration,
      );
      const evaluation = await evaluateAiQualityCase(testCase, result);
      caseResults.push({
        id: testCase.id,
        type: testCase.type,
        provider,
        model,
        passed: evaluation.passed,
        failures: evaluation.failures,
        output: redactSecret(result.text, secret),
        humanReview: {
          status: "pending",
          reviewer: null,
          reviewedAt: null,
          taskAdherence: null,
          factualPreservation: null,
          usefulnessReadability: null,
          notes: null,
        },
      });
    } catch {
      caseResults.push({
        id: testCase.id,
        type: testCase.type,
        provider,
        model,
        passed: false,
        failures: ["Provider generation failed; check provider configuration and connectivity."],
        output: "",
        humanReview: {
          status: "pending",
          reviewer: null,
          reviewedAt: null,
          taskAdherence: null,
          factualPreservation: null,
          usefulnessReadability: null,
          notes: null,
        },
      });
    }
  }

  const summary = {
    passed: caseResults.filter(({ passed }) => passed).length,
    failed: caseResults.filter(({ passed }) => !passed).length,
  };
  const report: AiQualityReport = {
    generatedAt: now().toISOString(),
    provider,
    model,
    summary,
    cases: caseResults,
  };

  await saveReport(report);
  return report;
}

async function main() {
  try {
    const report = await runAiQualityEvaluation();
    console.log(
      `AI quality evaluation: ${report.summary.passed} passed, ${report.summary.failed} failed. Report: ${reportPath}`,
    );
    if (report.summary.failed > 0) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : "AI quality evaluation failed.");
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  void main();
}
