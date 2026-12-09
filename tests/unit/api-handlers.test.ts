import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { updateSession } from "../../lib/supabase/proxy";
import { POST as sendForgotOtpRoute } from "../../app/api/auth/forgot-password/send-otp/route";
import { POST as resetPasswordRoute } from "../../app/api/auth/forgot-password/reset/route";

function loadRouteWithMockedAuth(
  routeRelPath: string,
  user: { id: string; email: string } | null
) {
  const serverModPath = require.resolve("../../lib/supabase/server");
  const routeModPath = require.resolve(routeRelPath);
  const prevServer = require.cache[serverModPath];
  const prevRoute = require.cache[routeModPath];

  require.cache[serverModPath] = {
    id: serverModPath,
    filename: serverModPath,
    loaded: true,
    exports: {
      createClient: async () => ({
        auth: { getUser: async () => ({ data: { user } }) },
      }),
    },
  } as NodeJS.Module;

  delete require.cache[routeModPath];
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require(routeModPath);

  const restore = () => {
    if (prevServer) require.cache[serverModPath] = prevServer;
    else delete require.cache[serverModPath];
    if (prevRoute) require.cache[routeModPath] = prevRoute;
    else delete require.cache[routeModPath];
  };

  return { mod, restore };
}

describe("API Authentication, Authorization, Validation & CSRF Guards", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
    process.env.AUTH_OTP_SECRET = "test-auth-otp-secret-at-least-32-characters-long";
    process.env.RECOVERY_CODE_SECRET = "test-recovery-secret-at-least-32-characters-long";
  });

  it("rejects mismatched Origin headers on state-changing API requests (CSRF protection)", async () => {
    const req = new NextRequest("http://localhost:3000/api/reports", {
      method: "POST",
      headers: { origin: "https://evil-attacker.example" },
    });
    const res = await updateSession(req);
    assert.equal(res.status, 403);
  });

  it("returns 401 for unauthenticated requests on all protected endpoints", async () => {
    const dummyCtx = { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) };

    const r1 = loadRouteWithMockedAuth("../../app/api/reports/route", null);
    try {
      assert.equal((await r1.mod.GET()).status, 401);
      assert.equal((await r1.mod.POST(new Request("http://localhost/api/reports", { method: "POST" }))).status, 401);
    } finally {
      r1.restore();
    }

    const r2 = loadRouteWithMockedAuth("../../app/api/reports/[id]/route", null);
    try {
      assert.equal((await r2.mod.PATCH(new Request("http://localhost/api/reports/1", { method: "PATCH" }), dummyCtx)).status, 401);
      assert.equal((await r2.mod.DELETE(new Request("http://localhost/api/reports/1", { method: "DELETE" }), dummyCtx)).status, 401);
    } finally {
      r2.restore();
    }

    const r3 = loadRouteWithMockedAuth("../../app/api/reports/[id]/investigate/route", null);
    try {
      assert.equal((await r3.mod.POST(new Request("http://localhost/api/reports/1/investigate", { method: "POST" }), dummyCtx)).status, 401);
    } finally {
      r3.restore();
    }

    const r4 = loadRouteWithMockedAuth("../../app/api/matches/[id]/verify/route", null);
    try {
      assert.equal((await r4.mod.POST(new Request("http://localhost/api/matches/1/verify", { method: "POST" }), dummyCtx)).status, 401);
    } finally {
      r4.restore();
    }

    const r5 = loadRouteWithMockedAuth("../../app/api/claims/[id]/route", null);
    try {
      assert.equal((await r5.mod.GET(new Request("http://localhost/api/claims/1"), dummyCtx)).status, 401);
      assert.equal((await r5.mod.POST(new Request("http://localhost/api/claims/1", { method: "POST" }), dummyCtx)).status, 401);
    } finally {
      r5.restore();
    }

    const r6 = loadRouteWithMockedAuth("../../app/api/claims/[id]/approve/route", null);
    try {
      assert.equal((await r6.mod.POST(new Request("http://localhost/api/claims/1/approve", { method: "POST" }), dummyCtx)).status, 401);
    } finally {
      r6.restore();
    }

    const r7 = loadRouteWithMockedAuth("../../app/api/recovery/route", null);
    try {
      assert.equal((await r7.mod.GET()).status, 401);
      assert.equal((await r7.mod.POST(new Request("http://localhost/api/recovery", { method: "POST" }))).status, 401);
    } finally {
      r7.restore();
    }
  });

  it("rejects invalid UUID parameters with HTTP 400", async () => {
    const authUser = { id: "user-1", email: "a@b.com" };
    const badCtx = { params: Promise.resolve({ id: "not-a-uuid" }) };

    const r2 = loadRouteWithMockedAuth("../../app/api/reports/[id]/route", authUser);
    try {
      assert.equal((await r2.mod.PATCH(new Request("http://localhost/api/reports/bad", { method: "PATCH" }), badCtx)).status, 400);
      assert.equal((await r2.mod.DELETE(new Request("http://localhost/api/reports/bad", { method: "DELETE" }), badCtx)).status, 400);
    } finally {
      r2.restore();
    }

    const r3 = loadRouteWithMockedAuth("../../app/api/reports/[id]/investigate/route", authUser);
    try {
      assert.equal((await r3.mod.POST(new Request("http://localhost/api/reports/bad/investigate", { method: "POST" }), badCtx)).status, 400);
    } finally {
      r3.restore();
    }

    const r4 = loadRouteWithMockedAuth("../../app/api/matches/[id]/verify/route", authUser);
    try {
      assert.equal((await r4.mod.POST(new Request("http://localhost/api/matches/bad/verify", { method: "POST" }), badCtx)).status, 400);
    } finally {
      r4.restore();
    }

    const r5 = loadRouteWithMockedAuth("../../app/api/claims/[id]/route", authUser);
    try {
      assert.equal((await r5.mod.GET(new Request("http://localhost/api/claims/bad"), badCtx)).status, 400);
      assert.equal((await r5.mod.POST(new Request("http://localhost/api/claims/bad", { method: "POST" }), badCtx)).status, 400);
    } finally {
      r5.restore();
    }

    const r6 = loadRouteWithMockedAuth("../../app/api/claims/[id]/approve/route", authUser);
    try {
      assert.equal((await r6.mod.POST(new Request("http://localhost/api/claims/bad/approve", { method: "POST" }), badCtx)).status, 400);
    } finally {
      r6.restore();
    }
  });

  it("validates forgot-password inputs and blocks reset without verified OTP cookie", async () => {
    const badEmailRes = await sendForgotOtpRoute(
      new Request("http://localhost/api/auth/forgot-password/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "not-an-email" }),
      })
    );
    assert.equal(badEmailRes.status, 400);

    const mismatchPassRes = await resetPasswordRoute(
      new Request("http://localhost/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "Password123!", confirmPassword: "Different!" }),
      })
    );
    assert.equal(mismatchPassRes.status, 400);
  });
});
