import CreateEditorClient from "./client-editor";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { isAdmin as checkIsAdmin } from "@/lib/auth-utils";
import { getEditorAvailability } from "@/lib/ai/provider-store";
import { AccessDenied } from "@/components/shell/access-denied";

export const metadata = {
  title: "Create | Any Documentation",
  description: "Create a new documentation page.",
};

export default async function CreateEditorPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; topic?: string }>;
}) {
  const session = await getServerSession(authOptions);
  const isAdmin = session && checkIsAdmin(session);

  if (!isAdmin) {
    return <AccessDenied />;
  }

  const { type, topic } = await searchParams;
  const initialAiAvailability = await getEditorAvailability();
  return (
    <CreateEditorClient
      type={type}
      topic={topic}
      initialAiAvailability={initialAiAvailability}
    />
  );
}
