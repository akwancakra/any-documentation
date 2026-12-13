CREATE TABLE "AiSettings" (
  provider TEXT PRIMARY KEY, version INTEGER NOT NULL, credential TEXT, settings JSONB NOT NULL
);
CREATE TABLE "AiRevision" (
  provider TEXT NOT NULL, version INTEGER NOT NULL, settings JSONB NOT NULL,
  actor TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(provider, version)
);
