import type { EnhancementType } from "../../../src/lib/ai-enhance/types";

export interface AiQualityCase {
  id: string;
  type: EnhancementType;
  source: string;
  mustInclude: string[];
  mustNotInclude: string[];
}

export const aiQualityCases: AiQualityCase[] = [
  {
    id: "fix-retry-sentence-preserves-guide-and-code",
    type: "fix",
    source: [
      "---",
      "title: Retry handling",
      "---",
      "",
      "If a request fail, you can retry it.",
      "Read [the retry guide](/retries) before changing the policy.",
      "",
      "```ts",
      "const maxAttempts = 2;",
      "```",
    ].join("\n"),
    mustInclude: ["[the retry guide](/retries)", "const maxAttempts = 2;"],
    mustNotInclude: ["ten attempts", "retry indefinitely"],
  },
  {
    id: "fix-status-description-preserves-route",
    type: "fix",
    source: [
      "---",
      "title: Status page",
      "---",
      "",
      "The status page show the latest check.",
      "Open [/status](/status) to view it.",
    ].join("\n"),
    mustInclude: ["/status", "latest check"],
    mustNotInclude: ["live incident feed", "historical uptime guarantees"],
  },
  {
    id: "fix-token-instruction-preserves-limit",
    type: "fix",
    source: [
      "Enter a token containing 24 characters.",
      "The token is checked locally before submission.",
      "",
      "`validateToken(token)` returns a boolean.",
    ].join("\n"),
    mustInclude: ["24 characters", "`validateToken(token)`"],
    mustNotInclude: ["32 characters", "token is stored permanently"],
  },
  {
    id: "format-setup-list-preserves-duration",
    type: "format",
    source: [
      "---",
      "title: Setup",
      "---",
      "",
      "## First step",
      "- Install the package",
      "- Wait 5 minutes",
      "See [setup details](/setup).",
    ].join("\n"),
    mustInclude: ["Wait 5 minutes", "[setup details](/setup)"],
    mustNotInclude: ["15 minutes", "automatic installation"],
  },
  {
    id: "format-error-reference-preserves-code",
    type: "format",
    source: [
      "# Troubleshooting",
      "## Rate limits",
      "The server can return HTTP 429.",
      "```http",
      "GET /items",
      "```",
      "[Rate limit policy](/limits)",
    ].join("\n"),
    mustInclude: ["HTTP 429", "GET /items", "[Rate limit policy](/limits)"],
    mustNotInclude: ["HTTP 500", "unlimited requests"],
  },
  {
    id: "format-callout-preserves-mdx-component",
    type: "format",
    source: [
      "<Callout type=\"info\" title=\"Before you begin\">",
      "Have your account ID ready.",
      "</Callout>",
      "",
      "Continue with [account setup](/account).",
    ].join("\n"),
    mustInclude: [
      "<Callout type=\"info\" title=\"Before you begin\">",
      "account ID",
      "[account setup](/account)",
    ],
    mustNotInclude: ["password reset", "billing account"],
  },
  {
    id: "improve-sync-description-preserves-scope",
    type: "improve",
    source: [
      "The sync tool moves files.",
      "It only reads files from the selected folder.",
      "See [sync options](/sync).",
    ].join("\n"),
    mustInclude: ["files", "selected folder", "[sync options](/sync)"],
    mustNotInclude: ["encrypts every file", "reads the whole computer"],
  },
  {
    id: "improve-rate-limit-guidance-preserves-status",
    type: "improve",
    source: [
      "The endpoint returns HTTP 429 when the rate limit is reached.",
      "Wait before sending another request.",
      "See [request limits](/limits).",
    ].join("\n"),
    mustInclude: ["HTTP 429", "Wait", "[request limits](/limits)"],
    mustNotInclude: ["HTTP 429 means authentication failed", "unlimited retries"],
  },
  {
    id: "improve-export-options-preserves-formats",
    type: "improve",
    source: [
      "The export supports MD and HTML.",
      "Choose a format in the export menu.",
      "More information: [export guide](/exports).",
    ].join("\n"),
    mustInclude: ["MD", "HTML", "[export guide](/exports)"],
    mustNotInclude: ["PDF export", "exports include every draft"],
  },
];
