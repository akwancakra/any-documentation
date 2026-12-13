import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";

async function resolveSessionUserId() {
  const session = await getServerSession(authOptions);
  if (!session?.user) return null;
  if (session.user.id) {
    const byId = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true } });
    if (byId) return byId.id;
  }
  if (session.user.email) {
    const byEmail = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
    if (byEmail) return byEmail.id;
  }
  return null;
}

export async function GET() {
  const userId = await resolveSessionUserId();
  if (!userId) {
    return Response.json({ threads: [] }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const threads = await prisma.aiChatThread.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: {
      id: true,
      title: true,
      pageSlug: true,
      updatedAt: true,
      messages: {
        orderBy: { createdAt: "asc" },
        select: { id: true, role: true, content: true, citations: true },
      },
    },
  });
  return Response.json({ threads }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function DELETE(request: Request) {
  const userId = await resolveSessionUserId();
  if (!userId) return new Response(null, { status: 401 });
  const id = new URL(request.url).searchParams.get("id")?.trim();
  if (!id) return new Response(null, { status: 400 });
  await prisma.aiChatThread.deleteMany({ where: { id, userId } });
  return Response.json({ ok: true });
}
