CREATE TABLE "AiIndexState" (
  id INTEGER PRIMARY KEY, requested INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0, mode TEXT NOT NULL DEFAULT 'empty',
  updated TIMESTAMP(3)
);
INSERT INTO "AiIndexState" (id) VALUES (1);
CREATE TABLE "AiPassage" (
  url TEXT NOT NULL, ordinal INTEGER NOT NULL, hash TEXT NOT NULL,
  title TEXT NOT NULL, anchor TEXT NOT NULL, body TEXT NOT NULL,
  embedding TEXT, model TEXT, PRIMARY KEY(url, ordinal)
);
CREATE INDEX ai_passage_search ON "AiPassage" USING GIN
  (to_tsvector('simple',title || ' ' || body));
