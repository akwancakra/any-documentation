import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDemoFileActivityLogs,
  buildDemoLoginLogs,
  buildDemoUsers,
  DEMO_SEED_MARKER,
  getDemoSeedPassword,
} from "../prisma/demo-seed-data";

const now = new Date("2026-12-13T12:00:00.000Z");

function fixtureUsers() {
  return buildDemoUsers("bcrypt-hash-for-tests").map((user, index) => ({
    ...user,
    id: `demo-user-${index + 1}`,
  }));
}

test("demo data requires explicit opt-in and a nonblank password", () => {
  assert.equal(getDemoSeedPassword({}), null);
  assert.equal(getDemoSeedPassword({ SEED_DEMO_DATA: "0" }), null);
  assert.throws(
    () => getDemoSeedPassword({ SEED_DEMO_DATA: "1" }),
    /SEED_DEMO_PASSWORD/,
  );
  assert.throws(
    () => getDemoSeedPassword({ SEED_DEMO_DATA: "1", SEED_DEMO_PASSWORD: "  " }),
    /SEED_DEMO_PASSWORD/,
  );
  assert.equal(
    getDemoSeedPassword({ SEED_DEMO_DATA: "1", SEED_DEMO_PASSWORD: "local-test-password" }),
    "local-test-password",
  );
});

test("demo users have stable reserved identities and ordinary roles", () => {
  const first = buildDemoUsers("bcrypt-hash-for-tests");
  const second = buildDemoUsers("different-hash");

  assert.equal(first.length, 8);
  assert.deepEqual(first.map((user) => user.email), second.map((user) => user.email));
  assert.equal(new Set(first.map((user) => user.email)).size, 8);
  assert.ok(first.every((user) => user.email.endsWith("@example.test")));
  assert.ok(first.every((user) => user.role === "user"));
  assert.ok(first.every((user) => user.passwordHash === "bcrypt-hash-for-tests"));
});

test("login fixtures have varied outcomes, dates, reserved IPs, and owned users", () => {
  const users = fixtureUsers();
  const logs = buildDemoLoginLogs(users, now);
  const userIds = new Set(users.map((user) => user.id));
  const ipRanges = [
    /^192\.0\.2\./,
    /^198\.51\.100\./,
    /^203\.0\.113\./,
  ];

  assert.equal(logs.length, 40);
  assert.equal(new Set(logs.map((log) => log.sessionId)).size, 40);
  assert.ok(logs.every((log) => log.sessionId.startsWith(`${DEMO_SEED_MARKER}:`)));
  assert.ok(logs.every((log) => log.event === "user_login"));
  assert.ok(logs.every((log) => log.provider === "credentials"));
  assert.ok(logs.every((log) => userIds.has(log.userId)));
  assert.equal(logs.filter((log) => log.success).length, 32);
  assert.equal(logs.filter((log) => !log.success).length, 8);
  assert.ok(new Set(logs.map((log) => log.createdAt.toISOString())).size > 1);
  assert.ok(logs.every((log) => ipRanges.some((range) => range.test(log.requestInfo.ip))));
});

test("file activity fixtures cover six actions and only reference demo users", () => {
  const users = fixtureUsers();
  const logs = buildDemoFileActivityLogs(users, now);
  const userNames = new Set(users.map((user) => user.name));
  const expectedActions = ["create", "update", "delete", "folder_create", "move", "rename"];

  assert.equal(logs.length, 30);
  assert.ok(logs.every((log) => log.actorLabel.startsWith(`${DEMO_SEED_MARKER}:`)));
  assert.ok(logs.every((log) => userNames.has(log.actorLabel.split(":").at(-1) ?? "")));
  assert.deepEqual(
    [...new Set(logs.map((log) => log.actionType))].sort(),
    expectedActions.sort(),
  );
  assert.ok(logs.every((log) => log.targetFile || log.targetPath || log.fromPath || log.toPath));
});

test("log builders reject user lists outside the fixture identity set", () => {
  const users = fixtureUsers();
  assert.throws(() => buildDemoLoginLogs(users.slice(0, 7), now), /eight demo users/i);
  assert.throws(() => buildDemoFileActivityLogs(users.slice(0, 7), now), /eight demo users/i);
});
