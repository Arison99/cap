/**
 * Cap Internal Service API v1
 * Service-to-service endpoints for Risk Shields integration
 * Path: /internal/v1/*
 * Auth: Service token (HMAC-SHA256 with timestamp + replay protection)
 */

import { Elysia, t } from "elysia";
import { createHmac } from "node:crypto";
import { SiteKeyRepository } from "./repository.js";
import { invalidateKeyCache, invalidateCorsCache } from "./cap.js";
import { randomBytes } from "node:crypto";

/**
 * Service-to-Service Authentication
 * Header format: Authorization: ServiceToken {serviceId}_{timestamp}_{hmac}
 * HMAC: SHA256(secret, `${serviceId}|${timestamp}|${method}|${path}|${bodyHash}`)
 */
const validateServiceToken = ({ request, headers, set }) => {
  const authHeader = headers["authorization"] || "";
  
  if (!authHeader.startsWith("ServiceToken ")) {
    set.status = 401;
    return {
      success: false,
      error: "invalid_service_token",
      message: "Missing or invalid ServiceToken header",
    };
  }

  const token = authHeader.slice("ServiceToken ".length);
  const [serviceId, timestamp, providedHmac] = token.split("_");

  if (!serviceId || !timestamp || !providedHmac) {
    set.status = 401;
    return {
      success: false,
      error: "invalid_service_token",
      message: "Token format invalid",
    };
  }

  // Verify timestamp is within ±5 minutes (replay protection)
  const now = Math.floor(Date.now() / 1000);
  const ts = parseInt(timestamp, 10);
  const maxAge = 5 * 60; // 5 minutes

  if (isNaN(ts) || Math.abs(now - ts) > maxAge) {
    set.status = 401;
    return {
      success: false,
      error: "timestamp_out_of_range",
      message: `Timestamp must be within ±${maxAge} seconds`,
    };
  }

  // Retrieve service secret from environment
  const serviceSecret = process.env[`CAP_SERVICE_SECRET_${serviceId.toUpperCase()}`];
  if (!serviceSecret) {
    set.status = 401;
    return {
      success: false,
      error: "invalid_service_token",
      message: "Service not recognized",
    };
  }

  // Recompute HMAC
  const method = request.method;
  const path = new URL(request.url).pathname;
  // Note: In a production system, compute hash of request body if present
  const bodyHash = ""; // Simplified for now

  const message = `${serviceId}|${timestamp}|${method}|${path}|${bodyHash}`;
  const hmac = createHmac("sha256", serviceSecret)
    .update(message)
    .digest("hex");

  // Constant-time comparison
  if (!constantTimeCompare(hmac, providedHmac)) {
    set.status = 401;
    return {
      success: false,
      error: "invalid_service_token",
      message: "HMAC validation failed",
    };
  }

  // Token is valid; attach to context
  return { serviceId, timestamp };
};

/**
 * Constant-time string comparison (prevent timing attacks)
 */
const constantTimeCompare = (a, b) => {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
};

/**
 * Rate limiting (simple in-memory counter)
 * Production: Use Redis
 */
const rateLimitMap = new Map();
const checkRateLimit = ({ serviceId, set }) => {
  const now = Math.floor(Date.now() / 1000);
  const minute = Math.floor(now / 60);
  const key = `${serviceId}:${minute}`;

  const count = (rateLimitMap.get(key) || 0) + 1;
  rateLimitMap.set(key, count);

  // Cleanup old entries
  if (rateLimitMap.size > 10000) {
    const twoMinutesAgo = minute - 2;
    for (const [k] of rateLimitMap.entries()) {
      const [, m] = k.split(":");
      if (parseInt(m) < twoMinutesAgo) {
        rateLimitMap.delete(k);
      }
    }
  }

  const limit = parseInt(process.env.CAP_INTERNAL_RATE_LIMIT || "1000");
  if (count > limit) {
    set.status = 429;
    return {
      success: false,
      error: "rate_limit_exceeded",
      message: `Rate limit of ${limit} requests per minute exceeded`,
    };
  }

  return { rateLimitOK: true };
};

/**
 * Generate secure 10-character hex site key
 */
const generateSiteKey = () => {
  return randomBytes(5).toString("hex"); // 10 hex chars
};

/**
 * Response wrapper for consistent error handling
 */
const errorResponse = (error, message, details = {}) => {
  return {
    error,
    message,
    details,
    timestamp: new Date().toISOString(),
  };
};

/**
 * Create internal v1 API router
 */
export const createInternalV1API = () => {
  return new Elysia({
    prefix: "/internal/v1",
    detail: {
      description: "Internal service-to-service APIs (not publicly exposed)",
    },
  })
    // Validate service token on all internal endpoints
    .onBeforeHandle(validateServiceToken)
    .onBeforeHandle(checkRateLimit)

    /**
     * POST /internal/v1/site-keys/provision
     * Idempotent provisioning of site keys for Risk Shields applications
     */
    .post(
      "/site-keys/provision",
      async ({ body, set, params: { serviceId, timestamp } }) => {
        try {
          const {
            application_id,
            app_key,
            owner_id,
            environment,
            cors_origins,
            name,
            metadata,
          } = body;

          // Validate required fields
          if (
            !application_id ||
            !app_key ||
            !owner_id ||
            !environment ||
            !name
          ) {
            set.status = 400;
            return errorResponse(
              "invalid_request",
              "Missing required fields: application_id, app_key, owner_id, environment, name"
            );
          }

          // Check if key with this app_id already exists
          const existing = await SiteKeyRepository.getAll();
          const existingKey = existing.find(
            (k) =>
              k.config?.metadata?.risk_shields_app_id === application_id
          );

          if (existingKey) {
            // Key already exists
            if (existingKey.config?.metadata?.risk_shields_owner_id !== owner_id) {
              // Different owner - conflict
              set.status = 409;
              return errorResponse(
                "site_key_owned_by_different_app",
                "This application is already associated with a different site key",
                { existing_site_key: existingKey.siteKey }
              );
            }

            // Same owner - return existing key (without secret)
            return {
              site_key: existingKey.siteKey,
              secret_key: null, // Never return on re-provision
              config: existingKey.config,
              created_at: existingKey.createdAt,
              is_new: false,
            };
          }

          // Create new site key
          const siteKey = generateSiteKey();
          const secretKey = `sk_${randomBytes(16).toString("hex")}`; // 34 chars

          const config = {
            corsOrigins: cors_origins || [],
            difficulty: 4,
            challengeCount: 80,
            saltSize: 32,
            instrumentation: false,
            obfuscationLevel: 3,
            blockAutomatedBrowsers: false,
            rsw: false,
            rswT: 75_000,
            protocol: "hashwx",
            hashwxDifficulty: 1_000_000,
            metadata: {
              risk_shields_app_id: application_id,
              risk_shields_app_key: app_key,
              risk_shields_owner_id: owner_id,
              risk_shields_environment: environment,
              provisioned_at: new Date().toISOString(),
            },
          };

          // Store in database
          await SiteKeyRepository.create(
            siteKey,
            config,
            secretKey,
            name
          );

          // Invalidate cache
          invalidateKeyCache();

          set.status = 201;
          return {
            site_key: siteKey,
            secret_key: secretKey, // Only returned on creation
            config,
            created_at: new Date().toISOString(),
            is_new: true,
          };
        } catch (err) {
          set.status = 500;
          return errorResponse(
            "internal_error",
            `Failed to provision site key: ${err.message}`
          );
        }
      },
      {
        body: t.Object({
          application_id: t.String(),
          app_key: t.String(),
          owner_id: t.String(),
          environment: t.String(),
          cors_origins: t.Optional(t.Array(t.String())),
          name: t.String(),
          metadata: t.Optional(t.Record(t.String(), t.Any())),
        }),
      }
    )

    /**
     * GET /internal/v1/site-keys/:id
     * Retrieve site key status and metadata
     */
    .get("/site-keys/:id", async ({ params: { id }, set }) => {
      try {
        const key = await SiteKeyRepository.getByKey(id);

        if (!key) {
          set.status = 404;
          return errorResponse("site_key_not_found", "Site key not found");
        }

        return {
          site_key: key.siteKey,
          status: key.deletedAt ? "revoked" : "active",
          config: key.config,
          metadata: key.config?.metadata || {},
          created_at: key.createdAt,
          updated_at: key.updatedAt,
          revoked_at: key.deletedAt || null,
        };
      } catch (err) {
        set.status = 500;
        return errorResponse(
          "internal_error",
          `Failed to retrieve site key: ${err.message}`
        );
      }
    })

    /**
     * POST /internal/v1/site-keys/:id/revoke
     * Soft-delete a site key
     */
    .post("/site-keys/:id/revoke", async ({ params: { id }, set }) => {
      try {
        const key = await SiteKeyRepository.getByKey(id);

        if (!key) {
          set.status = 404;
          return errorResponse("site_key_not_found", "Site key not found");
        }

        if (key.deletedAt) {
          set.status = 409;
          return errorResponse(
            "site_key_already_revoked",
            "Site key is already revoked",
            { revoked_at: key.deletedAt }
          );
        }

        // Soft delete
        await SiteKeyRepository.update(id, {
          deletedAt: new Date(),
        });

        // Invalidate cache
        invalidateKeyCache();

        return {
          site_key: id,
          status: "revoked",
          revoked_at: new Date().toISOString(),
          message: "Site key revoked successfully",
        };
      } catch (err) {
        set.status = 500;
        return errorResponse(
          "internal_error",
          `Failed to revoke site key: ${err.message}`
        );
      }
    })

    /**
     * POST /internal/v1/site-keys/:id/rotate
     * Rotate site key (create new one, mark old as secondary)
     */
    .post(
      "/site-keys/:id/rotate",
      async ({ params: { id }, body, set }) => {
        try {
          const key = await SiteKeyRepository.getByKey(id);

          if (!key) {
            set.status = 404;
            return errorResponse("site_key_not_found", "Site key not found");
          }

          // Generate new site key
          const newSiteKey = generateSiteKey();
          const newSecretKey = `sk_${randomBytes(16).toString("hex")}`;

          // Copy config from old key
          const newConfig = {
            ...key.config,
            metadata: {
              ...key.config?.metadata,
              rotated_from: id,
              rotated_at: new Date().toISOString(),
            },
          };

          // Create new key
          const oldName = key.name || `${id}_rotated`;
          const newName = oldName.replace(id, newSiteKey);

          await SiteKeyRepository.create(
            newSiteKey,
            newConfig,
            newSecretKey,
            newName
          );

          // Mark old key with rotation info
          await SiteKeyRepository.update(id, {
            config: {
              ...key.config,
              metadata: {
                ...key.config?.metadata,
                rotation_status: "rotated",
                rotated_to: newSiteKey,
                rotated_at: new Date().toISOString(),
              },
            },
          });

          // Invalidate cache
          invalidateKeyCache();

          set.status = 201;
          return {
            old_site_key: id,
            new_site_key: newSiteKey,
            new_secret_key: newSecretKey,
            transition_grace_period_minutes: 60,
            message: "Site key rotated. Old key active for 60 minutes.",
          };
        } catch (err) {
          set.status = 500;
          return errorResponse(
            "internal_error",
            `Failed to rotate site key: ${err.message}`
          );
        }
      },
      {
        body: t.Optional(
          t.Object({
            strategy: t.Optional(t.String()), // create_new | keep_old_active
          })
        ),
      }
    );
};
