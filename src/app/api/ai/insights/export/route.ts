import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { isAdmin } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";

function csvCell(value: string | boolean | null | undefined) {
  const str = String(value ?? "");
  return `"${str.replaceAll('"', '""').replace(/\r?\n/g, " ")}"`;
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user.id || !isAdmin(session)) {
    return new Response(null, { status: session ? 403 : 401 });
  }

  const format = new URL(request.url).searchParams.get("format") ?? "json";
  const [feedback, gaps] = await Promise.all([
    prisma.aiFeedback.findMany({ orderBy: { createdAt: "desc" }, take: 500 }),
    prisma.aiKnowledgeGap.findMany({ orderBy: { createdAt: "desc" }, take: 500 }),
  ]);

  const dateTag = new Date().toISOString().slice(0, 10);

  if (format === "csv") {
    const header = ["timestamp", "source", "status_or_rating", "query", "page_slug", "answer_preview", "resolved"].join(",");
    const rows = [
      ...feedback.map(f =>
        [
          csvCell(f.createdAt.toISOString()),
          csvCell("feedback"),
          csvCell(f.rating),
          csvCell(f.query),
          csvCell(f.pageSlug),
          csvCell(f.answerPreview),
          csvCell(""),
        ].join(","),
      ),
      ...gaps.map(g =>
        [
          csvCell(g.createdAt.toISOString()),
          csvCell("knowledge_gap"),
          csvCell(g.reason),
          csvCell(g.query),
          csvCell(g.pageSlug),
          csvCell(""),
          csvCell(g.resolved),
        ].join(","),
      ),
    ];
    return new Response([header, ...rows].join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="ai-feedback-gaps-${dateTag}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  if (format === "golden") {
    const seen = new Set<string>();
    const cases: {
      query: string;
      expectedDocSlugs: string[];
      source: "feedback" | "knowledge_gap";
      signal: string;
      pageSlug: string | null;
    }[] = [];

    for (const item of feedback) {
      const key = item.query.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const slug = item.pageSlug?.replace(/^\/docs\/?/, "") || "";
      cases.push({
        query: item.query.trim(),
        expectedDocSlugs: slug ? [slug] : [],
        source: "feedback",
        signal: item.rating,
        pageSlug: item.pageSlug,
      });
    }
    for (const gap of gaps) {
      const key = gap.query.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const slug = gap.pageSlug?.replace(/^\/docs\/?/, "") || "";
      cases.push({
        query: gap.query.trim(),
        expectedDocSlugs: slug ? [slug] : [],
        source: "knowledge_gap",
        signal: gap.reason,
        pageSlug: gap.pageSlug,
      });
    }

    const payload = {
      generatedAt: new Date().toISOString(),
      description:
        "Candidate golden retrieval dataset exported from Ask AI feedback & knowledge gaps. Review and fill expectedDocSlugs before adding to scripts/retrieval-eval.ts.",
      totalCases: cases.length,
      cases,
    };
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="retrieval-golden-candidates-${dateTag}.json"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  const payload = {
    exportedAt: new Date().toISOString(),
    summary: {
      totalFeedback: feedback.length,
      positiveFeedback: feedback.filter(f => f.rating === "up").length,
      negativeFeedback: feedback.filter(f => f.rating === "down").length,
      totalKnowledgeGaps: gaps.length,
      openKnowledgeGaps: gaps.filter(g => !g.resolved).length,
    },
    feedback,
    knowledgeGaps: gaps,
  };
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="ai-insights-${dateTag}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
