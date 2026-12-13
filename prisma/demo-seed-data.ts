export const DEMO_SEED_MARKER = "demo-seed-v1";

const demoNames = [
  "Alya Pratama",
  "Bima Santoso",
  "Citra Maharani",
  "Dimas Wijaya",
  "Intan Permata",
  "Raka Saputra",
  "Sari Anggraini",
  "Yoga Firmansyah",
] as const;

const syntheticIps = ["192.0.2.14", "198.51.100.27", "203.0.113.42"] as const;
const fileNames = [
  "getting-started.mdx",
  "editor-workflow.mdx",
  "markdown-basics.mdx",
  "mdx-components.mdx",
  "ai-enhancement.mdx",
  "troubleshooting.mdx",
] as const;

export interface DemoSeedUser {
  email: string;
  passwordHash: string;
  name: string;
  role: "user";
}

export interface DemoSeedUserReference {
  id: string;
  email: string;
  name: string | null;
  role?: string;
}

export interface DemoLoginLog {
  createdAt: Date;
  event: string;
  success: boolean;
  provider: string;
  sessionId: string;
  userId: string;
  userEmail: string;
  userName: string;
  userRole: string;
  requestInfo: {
    ip: string;
    userAgent: string;
    browser: string;
    os: string;
    device: string;
    isMobile: boolean;
    isTablet: boolean;
    isDesktop: boolean;
    timestamp: string;
    headers: {
      forwarded: string;
      realIp: string;
      host: string;
      referer: string;
    };
  };
}

export interface DemoFileActivityLog {
  createdAt: Date;
  actionType: "create" | "update" | "delete" | "folder_create" | "move" | "rename";
  actorLabel: string;
  targetFile: string | null;
  targetPath: string | null;
  fromPath: string | null;
  toPath: string | null;
  isDirectory: boolean | null;
}

export function getDemoSeedPassword(
  env: Record<string, string | undefined>,
): string | null {
  if (env.SEED_DEMO_DATA !== "1") return null;

  const password = env.SEED_DEMO_PASSWORD?.trim();
  if (!password) {
    throw new Error("SEED_DEMO_PASSWORD is required when SEED_DEMO_DATA=1.");
  }
  return password;
}

export function buildDemoUsers(passwordHash: string): DemoSeedUser[] {
  if (!passwordHash.trim()) throw new Error("A password hash is required for demo users.");

  return demoNames.map((name, index) => ({
    email: `demo-seed-${String(index + 1).padStart(2, "0")}@example.test`,
    passwordHash,
    name,
    role: "user",
  }));
}

function validateDemoUsers(users: readonly DemoSeedUserReference[]): void {
  const expectedEmails = demoNames.map(
    (_, index) => `demo-seed-${String(index + 1).padStart(2, "0")}@example.test`,
  );
  if (
    users.length !== 8 ||
    new Set(users.map((user) => user.email)).size !== 8 ||
    expectedEmails.some((email) => !users.some((user) => user.email === email)) ||
    users.some((user) => !user.id || !user.name || user.role === "admin")
  ) {
    throw new Error("Expected exactly eight demo users with valid fixture identities.");
  }
}

function dateHoursBefore(now: Date, hours: number): Date {
  return new Date(now.getTime() - hours * 60 * 60 * 1000);
}

export function buildDemoLoginLogs(
  users: readonly DemoSeedUserReference[],
  now: Date,
): DemoLoginLog[] {
  validateDemoUsers(users);

  return Array.from({ length: 40 }, (_, index) => {
    const user = users[index % users.length];
    const ip = syntheticIps[index % syntheticIps.length];
    const browser = ["Chrome", "Firefox", "Edge", "Safari"][index % 4];
    const os = ["Windows", "macOS", "Linux", "Android", "iOS"][index % 5];
    const device = ["Desktop", "Mobile", "Tablet"][index % 3];
    const createdAt = dateHoursBefore(now, index * 22);

    return {
      createdAt,
      event: "user_login",
      success: index % 5 !== 4,
      provider: "credentials",
      sessionId: `${DEMO_SEED_MARKER}:login:${String(index + 1).padStart(3, "0")}`,
      userId: user.id,
      userEmail: user.email,
      userName: user.name ?? "",
      userRole: user.role ?? "user",
      requestInfo: {
        ip,
        userAgent: `${browser}/demo (${os}; ${device})`,
        browser,
        os,
        device,
        isMobile: device === "Mobile",
        isTablet: device === "Tablet",
        isDesktop: device === "Desktop",
        timestamp: createdAt.toISOString(),
        headers: {
          forwarded: `${ip}, 198.51.100.1`,
          realIp: ip,
          host: "localhost:3000",
          referer: "/login",
        },
      },
    };
  });
}

export function buildDemoFileActivityLogs(
  users: readonly DemoSeedUserReference[],
  now: Date,
): DemoFileActivityLog[] {
  validateDemoUsers(users);

  const actions: DemoFileActivityLog["actionType"][] = [
    "create",
    "update",
    "delete",
    "folder_create",
    "move",
    "rename",
  ];

  return Array.from({ length: 30 }, (_, index) => {
    const actionType = actions[index % actions.length];
    const user = users[index % users.length];
    const fileName = fileNames[Math.floor(index / actions.length) % fileNames.length];
    const docPath = `content/docs/${fileName}`;
    const targetFile = actionType === "create" || actionType === "update" || actionType === "delete"
      ? docPath
      : null;
    const targetPath = actionType === "folder_create"
      ? `content/docs/drafts/section-${Math.floor(index / actions.length) + 1}`
      : null;
    const fromPath = actionType === "move" || actionType === "rename" ? docPath : null;
    const toPath = actionType === "move" || actionType === "rename"
      ? `content/docs/${actionType === "move" ? "archive" : "revised"}/${fileName}`
      : null;

    return {
      createdAt: dateHoursBefore(now, index * 18),
      actionType,
      actorLabel: `${DEMO_SEED_MARKER}:${user.name}`,
      targetFile,
      targetPath,
      fromPath,
      toPath,
      isDirectory: actionType === "delete" ? false : actionType === "folder_create" ? true : null,
    };
  });
}
