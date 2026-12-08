import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { signImagePaths } from "@/services/reports.service";
import {
  computePickupCodeDigest,
  generateSixDigitCode,
  logRecoveryAgentAction,
  MAX_PICKUP_CODE_ATTEMPTS,
  PICKUP_CODE_TTL_MS,
  runRecoveryResolution,
  verifyPickupCodeDigest,
} from "@/agents/recovery.agent";
import { toolCreateNotification } from "@/agents/orchestrator/tools";

if (typeof window !== "undefined") {
  throw new Error(
    "Recovery service must only be imported and executed on the server."
  );
}

export interface RecoveryCaseSummary {
  claimId: string;
  matchId: string;
  lostCode: string;
  lostTitle: string;
  foundCode: string;
  foundTitle: string;
  itemPhotoUrl: string | null;
  handoffLocation: string;
  pickupLocation: string | null;
  pickupTime: string | null;
  handoverNotes: string | null;
  role: "claimant" | "finder";
  handoffCodeReady: boolean;
  codeAttempts: number;
  maxCodeAttempts: number;
  codeUsed: boolean;
  claimantConfirmed: boolean;
  finderConfirmed: boolean;
  confirmationStatus: "pending" | "confirmed" | "expired" | "cancelled";
  expiresAt: string;
  confirmedAt: string | null;
}

interface RecoveryContext {
  claim: {
    id: string;
    match_id: string;
    claimant_id: string;
    approval_status: string;
  };
  match: {
    id: string;
    lost_report_id: string;
    found_report_id: string;
  };
  lostReport: {
    id: string;
    owner_id: string;
    case_code: string;
    title: string;
  };
  foundReport: {
    id: string;
    owner_id: string;
    case_code: string;
    title: string;
    location_name: string;
  };
}

async function loadApprovedRecoveryContext(
  claimId: string
): Promise<{ ctx?: RecoveryContext; error?: string; status: number }> {
  const admin = createAdminClient();
  const { data: claim } = await admin
    .from("ownership_claims")
    .select("id, match_id, claimant_id, approval_status")
    .eq("id", claimId)
    .maybeSingle();

  if (!claim || claim.approval_status !== "approved") {
    return {
      error: "Approved ownership claim not found. Finder approval is required before recovery.",
      status: 404,
    };
  }

  const { data: match } = await admin
    .from("matches")
    .select("id, lost_report_id, found_report_id")
    .eq("id", claim.match_id)
    .maybeSingle();

  if (!match) {
    return { error: "Linked match not found.", status: 404 };
  }

  const { data: reports } = await admin
    .from("item_reports")
    .select("id, owner_id, case_code, title, location_name")
    .in("id", [match.lost_report_id, match.found_report_id]);

  const lostReport = reports?.find((r) => r.id === match.lost_report_id);
  const foundReport = reports?.find((r) => r.id === match.found_report_id);

  if (!lostReport || !foundReport) {
    return { error: "Linked lost/found reports not found.", status: 404 };
  }

  return {
    ctx: { claim, match, lostReport, foundReport },
    status: 200,
  };
}

/**
 * Prevents creating multiple active recovery sessions for the same lost or found item.
 */
export async function ensureNoConflictingActiveRecovery(params: {
  claimId: string;
  lostReportId: string;
  foundReportId: string;
}): Promise<boolean> {
  const admin = createAdminClient();
  const { data: siblingMatches } = await admin
    .from("matches")
    .select("id")
    .or(
      `lost_report_id.eq.${params.lostReportId},found_report_id.eq.${params.foundReportId}`
    );

  const matchIds = (siblingMatches ?? []).map((m) => m.id);
  if (matchIds.length === 0) return true;

  const { data: otherClaims } = await admin
    .from("ownership_claims")
    .select("id")
    .in("match_id", matchIds)
    .neq("id", params.claimId);

  const otherClaimIds = (otherClaims ?? []).map((c) => c.id);
  if (otherClaimIds.length === 0) return true;

  const { data: activeSessions } = await admin
    .from("recovery_sessions")
    .select("id")
    .in("claim_id", otherClaimIds)
    .in("confirmation_status", ["pending", "confirmed"]);

  return (activeSessions ?? []).length === 0;
}

export async function listRecoveryCasesForUser(
  userId: string
): Promise<RecoveryCaseSummary[]> {
  const supabase = await createClient();

  const { data: claims } = await supabase
    .from("ownership_claims")
    .select("id, match_id, claimant_id, approval_status")
    .eq("approval_status", "approved")
    .order("updated_at", { ascending: false });

  if (!claims || claims.length === 0) return [];

  const admin = createAdminClient();
  const claimIds = claims.map((c) => c.id);
  const matchIds = claims.map((c) => c.match_id);

  // NEVER return recovery_code_hash to clients!
  const [{ data: sessions }, { data: matches }] = await Promise.all([
    admin
      .from("recovery_sessions")
      .select("*")
      .in("claim_id", claimIds),
    admin
      .from("matches")
      .select("id, lost_report_id, found_report_id")
      .in("id", matchIds),
  ]);

  const reportIds = Array.from(
    new Set(
      (matches ?? []).flatMap((m) => [m.lost_report_id, m.found_report_id])
    )
  );

  const { data: reports } =
    reportIds.length > 0
      ? await admin
          .from("item_reports")
          .select("id, owner_id, case_code, title, location_name, image_paths, case_status")
          .in("id", reportIds)
      : { data: [] };

  const photoMap = new Map<string, string | null>();
  await Promise.all(
    (reports ?? []).map(async (r) => {
      const urls = await signImagePaths(r.image_paths ?? []);
      photoMap.set(r.id, urls[0] ?? null);
    })
  );

  const sessionMap = new Map((sessions ?? []).map((s) => [s.claim_id, s]));
  const matchMap = new Map((matches ?? []).map((m) => [m.id, m]));
  const reportMap = new Map((reports ?? []).map((r) => [r.id, r]));

  const results: RecoveryCaseSummary[] = [];

  for (const claim of claims) {
    const match = matchMap.get(claim.match_id);
    if (!match) continue;
    const lost = reportMap.get(match.lost_report_id);
    const found = reportMap.get(match.found_report_id);
    const session = sessionMap.get(claim.id);
    if (!lost || !found || !session) continue;

    if (
      session.confirmation_status === "confirmed" ||
      lost.case_status === "recovered" ||
      found.case_status === "recovered"
    ) {
      continue;
    }

    const isClaimant = claim.claimant_id === userId;
    const isFinder = found.owner_id === userId;
    if (!isClaimant && !isFinder) continue;

    const handoffCodeReady =
      Boolean(session.recovery_code_hash) &&
      session.recovery_code_hash !== "PENDING_OWNER_CODE";

    results.push({
      claimId: claim.id,
      matchId: match.id,
      lostCode: lost.case_code,
      lostTitle: lost.title,
      foundCode: found.case_code,
      foundTitle: found.title,
      itemPhotoUrl: photoMap.get(found.id) ?? photoMap.get(lost.id) ?? null,
      handoffLocation: found.location_name,
      pickupLocation: (session.pickup_location as string | null) ?? null,
      pickupTime: (session.pickup_time as string | null) ?? null,
      handoverNotes: (session.handover_notes as string | null) ?? null,
      role: isClaimant ? "claimant" : "finder",
      handoffCodeReady,
      codeAttempts: Number(session.code_attempts ?? 0),
      maxCodeAttempts: MAX_PICKUP_CODE_ATTEMPTS,
      codeUsed: Boolean(session.code_used_at),
      claimantConfirmed: Boolean(session.claimant_confirmed_at),
      finderConfirmed: Boolean(session.finder_confirmed_at),
      confirmationStatus: session.confirmation_status,
      expiresAt: session.expires_at,
      confirmedAt: session.confirmed_at,
    });
  }

  return results;
}

export async function updatePickupArrangement(params: {
  claimId: string;
  userId: string;
  pickupLocation: string;
  pickupTime?: string | null;
  handoverNotes?: string | null;
}): Promise<{ success?: boolean; error?: string; status: number }> {
  const { ctx, error, status } = await loadApprovedRecoveryContext(
    params.claimId
  );
  if (!ctx) return { error, status };

  const isClaimant = ctx.claim.claimant_id === params.userId;
  const isFinder = ctx.foundReport.owner_id === params.userId;
  if (!isClaimant && !isFinder) {
    return { error: "Not authorized for this recovery session.", status: 403 };
  }

  const admin = createAdminClient();
  const { error: updErr } = await admin
    .from("recovery_sessions")
    .update({
      pickup_location: params.pickupLocation.trim(),
      pickup_time: params.pickupTime
        ? new Date(params.pickupTime).toISOString()
        : null,
      handover_notes: params.handoverNotes?.trim() || null,
    })
    .eq("claim_id", params.claimId);

  if (updErr) {
    return {
      error:
        "Pickup schedule fields require migration 0005. Please run 0005_phase8_9_orchestration_recovery.sql.",
      status: 500,
    };
  }

  const otherPartyId = isClaimant
    ? ctx.foundReport.owner_id
    : ctx.claim.claimant_id;
  if (otherPartyId !== params.userId) {
    await toolCreateNotification({
      recipientId: otherPartyId,
      title: `Pickup Details Updated (${ctx.foundReport.case_code})`,
      message: `Suggested safe pickup updated to "${params.pickupLocation.trim()}" in Recovery Centre.`,
      entityType: "recovery",
      entityId: ctx.claim.id,
      dedupeKey: `pickup_update:${ctx.claim.id}:${Date.now()}`,
    });
  }

  await logRecoveryAgentAction({
    reportId: ctx.lostReport.id,
    toolsUsed: ["update_pickup_arrangement"],
    summary: `Safe public pickup arranged at "${params.pickupLocation.trim()}".`,
  });

  return { success: true, status: 200 };
}

export async function generateHandoffCode(params: {
  claimId: string;
  userId: string;
}): Promise<{
  code?: string;
  expiresAt?: string;
  error?: string;
  status: number;
}> {
  const { ctx, error, status } = await loadApprovedRecoveryContext(
    params.claimId
  );
  if (!ctx) return { error, status };

  if (ctx.claim.claimant_id !== params.userId) {
    return {
      error: "Only the verified claimant may generate a 6-digit pickup code.",
      status: 403,
    };
  }

  const noConflict = await ensureNoConflictingActiveRecovery({
    claimId: ctx.claim.id,
    lostReportId: ctx.lostReport.id,
    foundReportId: ctx.foundReport.id,
  });
  if (!noConflict) {
    return {
      error: "Another active recovery session already exists for this item.",
      status: 409,
    };
  }

  const admin = createAdminClient();
  const { data: existingSession } = await admin
    .from("recovery_sessions")
    .select("confirmation_status, code_used_at")
    .eq("claim_id", ctx.claim.id)
    .maybeSingle();

  if (existingSession?.confirmation_status === "confirmed") {
    return {
      error: "Recovery has already been confirmed for this item.",
      status: 400,
    };
  }

  const code = generateSixDigitCode();
  const digest = computePickupCodeDigest(code, ctx.claim.id);
  const expiresAt = new Date(Date.now() + PICKUP_CODE_TTL_MS).toISOString();

  const { error: upsertErr } = await admin.from("recovery_sessions").upsert(
    {
      claim_id: ctx.claim.id,
      recovery_code_hash: digest,
      expires_at: expiresAt,
      confirmation_status: "pending",
      handoff_code_generated: true,
      code_attempts: 0,
      code_used_at: null,
    },
    { onConflict: "claim_id" }
  );

  if (upsertErr) {
    await admin.from("recovery_sessions").upsert(
      {
        claim_id: ctx.claim.id,
        recovery_code_hash: digest,
        expires_at: expiresAt,
        confirmation_status: "pending",
      },
      { onConflict: "claim_id" }
    );
  }

  if (ctx.foundReport.owner_id !== params.userId) {
    await toolCreateNotification({
      recipientId: ctx.foundReport.owner_id,
      title: `Owner Ready for Pickup (${ctx.foundReport.case_code})`,
      message:
        "The verified owner generated a 6-digit pickup code. Open Recovery Centre to enter the code at handoff.",
      entityType: "recovery",
      entityId: ctx.claim.id,
      dedupeKey: `handoff_ready:${ctx.claim.id}:${ctx.foundReport.owner_id}`,
    });
  }

  await logRecoveryAgentAction({
    reportId: ctx.lostReport.id,
    toolsUsed: ["generate_six_digit_code", "hmac_sha256_digest"],
    summary: `Generated fresh 6-digit pickup code for ${ctx.lostReport.case_code} (protected digest stored; plaintext never logged).`,
  });

  return { code, expiresAt, status: 200 };
}

export async function confirmOwnerReceipt(params: {
  claimId: string;
  userId: string;
}): Promise<{ resolved?: boolean; error?: string; status: number }> {
  const { ctx, error, status } = await loadApprovedRecoveryContext(
    params.claimId
  );
  if (!ctx) return { error, status };

  if (ctx.claim.claimant_id !== params.userId) {
    return {
      error: "Only the verified claimant may confirm item receipt.",
      status: 403,
    };
  }

  const admin = createAdminClient();
  const { data: session } = await admin
    .from("recovery_sessions")
    .select("*")
    .eq("claim_id", ctx.claim.id)
    .maybeSingle();

  if (!session) {
    return { error: "Recovery session not initialized.", status: 404 };
  }

  if (session.confirmation_status === "confirmed") {
    return { resolved: true, status: 200 };
  }

  const now = new Date().toISOString();
  await admin
    .from("recovery_sessions")
    .update({ claimant_confirmed_at: now })
    .eq("id", session.id);

  await logRecoveryAgentAction({
    reportId: ctx.lostReport.id,
    toolsUsed: ["confirm_owner_receipt"],
    summary: `Verified owner confirmed handover receipt for ${ctx.lostReport.case_code}.`,
  });

  if (session.finder_confirmed_at) {
    await runRecoveryResolution({
      claimId: ctx.claim.id,
      matchId: ctx.match.id,
      lostReportId: ctx.lostReport.id,
      foundReportId: ctx.foundReport.id,
      lostOwnerId: ctx.lostReport.owner_id,
      foundOwnerId: ctx.foundReport.owner_id,
      lostCode: ctx.lostReport.case_code,
      foundCode: ctx.foundReport.case_code,
    });
    return { resolved: true, status: 200 };
  }

  if (ctx.foundReport.owner_id !== params.userId) {
    await toolCreateNotification({
      recipientId: ctx.foundReport.owner_id,
      title: `Owner Confirmed Receipt (${ctx.foundReport.case_code})`,
      message:
        "The owner confirmed receipt. Verify the 6-digit pickup code in Recovery Centre to resolve this case.",
      entityType: "recovery",
      entityId: ctx.claim.id,
      dedupeKey: `owner_confirmed:${ctx.claim.id}:${ctx.foundReport.owner_id}`,
    });
  }

  return { resolved: false, status: 200 };
}

export async function confirmSafeReturn(params: {
  claimId: string;
  userId: string;
  code: string;
}): Promise<{
  success?: boolean;
  resolved?: boolean;
  error?: string;
  status: number;
}> {
  const cleanCode = params.code.trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return {
      error: "Please enter the 6-digit numeric pickup code.",
      status: 400,
    };
  }

  const { ctx, error, status } = await loadApprovedRecoveryContext(
    params.claimId
  );
  if (!ctx) return { error, status };

  // Strictly only the authorized finder may validate the pickup code
  if (ctx.foundReport.owner_id !== params.userId) {
    return {
      error: "Only the authorized finder may validate the pickup code.",
      status: 403,
    };
  }

  const admin = createAdminClient();
  const { data: session } = await admin
    .from("recovery_sessions")
    .select("*")
    .eq("claim_id", ctx.claim.id)
    .maybeSingle();

  if (!session) {
    return { error: "Recovery session not initialized.", status: 404 };
  }

  if (session.code_used_at) {
    return {
      error: "This pickup code has already been used.",
      status: 400,
    };
  }

  if (session.confirmation_status === "confirmed") {
    return {
      error: "Recovery has already been confirmed for this item.",
      status: 400,
    };
  }

  if (
    !session.recovery_code_hash ||
    session.recovery_code_hash === "PENDING_OWNER_CODE"
  ) {
    return {
      error: "The verified owner has not generated a pickup code yet.",
      status: 400,
    };
  }

  if (Date.parse(session.expires_at) < Date.now()) {
    await admin
      .from("recovery_sessions")
      .update({ confirmation_status: "expired" })
      .eq("id", session.id);
    return {
      error: "Pickup code has expired. Ask the owner to generate a new 6-digit code.",
      status: 400,
    };
  }

  const attempts = Number(session.code_attempts ?? 0);
  if (attempts >= MAX_PICKUP_CODE_ATTEMPTS) {
    return {
      error:
        "Maximum pickup code attempts reached. Ask the owner to regenerate a fresh code.",
      status: 429,
    };
  }

  const isMatch = verifyPickupCodeDigest(
    cleanCode,
    ctx.claim.id,
    session.recovery_code_hash
  );

  if (!isMatch) {
    const nextAttempts = attempts + 1;
    await admin
      .from("recovery_sessions")
      .update({ code_attempts: nextAttempts })
      .eq("id", session.id);

    await logRecoveryAgentAction({
      reportId: ctx.lostReport.id,
      status: "flagged",
      toolsUsed: ["verify_pickup_code_digest"],
      summary: `Invalid 6-digit pickup code attempt (${nextAttempts}/${MAX_PICKUP_CODE_ATTEMPTS}) by finder.`,
    });

    const remaining = Math.max(0, MAX_PICKUP_CODE_ATTEMPTS - nextAttempts);
    return {
      error:
        remaining > 0
          ? `Invalid 6-digit pickup code. ${remaining} attempt(s) remaining.`
          : "Invalid pickup code and maximum attempts reached. Ask the owner to generate a new code.",
      status: 400,
    };
  }

  const now = new Date().toISOString();
  await admin
    .from("recovery_sessions")
    .update({
      finder_confirmed_at: now,
      code_used_at: now,
    })
    .eq("id", session.id);

  await logRecoveryAgentAction({
    reportId: ctx.lostReport.id,
    toolsUsed: ["verify_pickup_code_digest"],
    summary: `Finder validated 6-digit pickup code for ${ctx.foundReport.case_code}.`,
  });

  // Require confirmation from BOTH parties before marking item recovered
  if (session.claimant_confirmed_at) {
    await runRecoveryResolution({
      claimId: ctx.claim.id,
      matchId: ctx.match.id,
      lostReportId: ctx.lostReport.id,
      foundReportId: ctx.foundReport.id,
      lostOwnerId: ctx.lostReport.owner_id,
      foundOwnerId: ctx.foundReport.owner_id,
      lostCode: ctx.lostReport.case_code,
      foundCode: ctx.foundReport.case_code,
    });
    return { success: true, resolved: true, status: 200 };
  }

  if (ctx.claim.claimant_id !== params.userId) {
    await toolCreateNotification({
      recipientId: ctx.claim.claimant_id,
      title: `Pickup Code Verified — Confirm Item Received (${ctx.lostReport.case_code})`,
      message:
        "The finder verified your 6-digit pickup code. Click 'Confirm Item Received' in Recovery Centre to finalize case resolution.",
      entityType: "recovery",
      entityId: ctx.claim.id,
      dedupeKey: `finder_verified:${ctx.claim.id}:${ctx.claim.claimant_id}`,
    });
  }

  return { success: true, resolved: false, status: 200 };
}
