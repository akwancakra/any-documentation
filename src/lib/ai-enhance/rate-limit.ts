import type { PrismaClient } from "@prisma/client";

export interface RateLimitBucketClaim {
  scope: string;
  bucketStart: Date;
  limit: number;
}

export interface RateLimitBucketStore {
  consumeMany(claims: RateLimitBucketClaim[]): Promise<boolean>;
  cleanupBefore(instant: Date): Promise<void>;
}

export interface AiEnhanceRateLimiter {
  consumeAdminRequest(userId: string, now?: Date): Promise<boolean>;
  consumeProviderAttempt(provider: string, now?: Date): Promise<boolean>;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const RETENTION_MS = 8 * DAY_MS;
const CLEANUP_INTERVAL_MS = 60 * MINUTE_MS;

function minuteStart(now: Date): Date {
  return new Date(Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS);
}

function utcDayStart(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
}

export function createAiEnhanceRateLimiter(
  store: RateLimitBucketStore
): AiEnhanceRateLimiter {
  let cleanupAfter = 0;
  let cleanupInProgress: Promise<void> | null = null;

  async function cleanup(now: Date) {
    if (now.getTime() < cleanupAfter) {
      return;
    }
    if (cleanupInProgress) {
      return cleanupInProgress;
    }

    cleanupInProgress = store
      .cleanupBefore(new Date(now.getTime() - RETENTION_MS))
      .then(() => {
        cleanupAfter = now.getTime() + CLEANUP_INTERVAL_MS;
      })
      .finally(() => {
        cleanupInProgress = null;
      });
    return cleanupInProgress;
  }

  return {
    async consumeAdminRequest(userId, now = new Date()) {
      await cleanup(now);
      return store.consumeMany([
        {
          scope: `user:${userId}:minute`,
          bucketStart: minuteStart(now),
          limit: 5,
        },
        {
          scope: `user:${userId}:day`,
          bucketStart: utcDayStart(now),
          limit: 60,
        },
      ]);
    },
    async consumeProviderAttempt(provider, now = new Date()) {
      await cleanup(now);
      return store.consumeMany([
        {
          scope: `provider:${provider}:day`,
          bucketStart: utcDayStart(now),
          limit: 200,
        },
      ]);
    },
  };
}

class BucketLimitReached extends Error {}

export function createPrismaAiEnhanceRateLimiter(
  client: PrismaClient
): AiEnhanceRateLimiter {
  const store: RateLimitBucketStore = {
    async consumeMany(claims) {
      try {
        await client.$transaction(async (tx) => {
          for (const claim of claims) {
            const rows = await tx.$queryRaw<Array<{ count: number }>>`
              INSERT INTO "ai_enhancement_rate_limit_buckets"
                ("scope", "bucket_start", "count")
              VALUES
                (${claim.scope}, ${claim.bucketStart}, 1)
              ON CONFLICT ("scope", "bucket_start")
              DO UPDATE SET "count" =
                "ai_enhancement_rate_limit_buckets"."count" + 1
              WHERE "ai_enhancement_rate_limit_buckets"."count" < ${claim.limit}
              RETURNING "count"
            `;

            if (rows.length === 0) {
              throw new BucketLimitReached();
            }
          }
        });
        return true;
      } catch (error) {
        if (error instanceof BucketLimitReached) {
          return false;
        }
        throw error;
      }
    },
    async cleanupBefore(instant) {
      await client.$executeRaw`
        DELETE FROM "ai_enhancement_rate_limit_buckets"
        WHERE "bucket_start" < ${instant}
      `;
    },
  };

  return createAiEnhanceRateLimiter(store);
}
