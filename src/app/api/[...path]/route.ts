
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { blankDraft, draftSchema, language, submission, uuid } from "@/lib/domain";
import { conflictTranscript, sampleTranscript } from "@/lib/raktguard";
import { extractWithProviders, llmExtractorAvailable } from "@/server/llm-extract";
import { hospitalCandidateSchema, resolveHospitalToOrganization, searchHospitals } from "@/server/hospital-search";
import { cookieName, credentials, demoRoles, demoSignIn, eraseAccount, identity, lockActor, orgUpdate, register, registration, sessionSeconds, signIn, signOut, throttle, seedDemo } from "@/server/auth";
import { createRequest, expireRequests, getRequest, getRequests, getStock, hospitals, manageShare, publicRequest, requestStep, saveStock, stepRequest, stockInput } from "@/server/coordination";
import { requestOriginAllowed, sandboxRequestAllowed, settings } from "@/server/access";
import { atomic, query } from "@/server/db";
import { AppError, assert } from "@/server/errors";
import { donorInput, donorInvitations, donorProfile, exportMetrics, metrics, organization, platformOrganizations, platformToggle, respond, responseState, saveDonor, staffInput, staffResponse, updateOrg, updateStaff, updateVolunteerInterest, volunteerInput, volunteerInterest } from "@/server/operations";
import { maxAudioBytes, speechProviderAvailable, transcribe } from "@/server/voice";
import { issueRequesterCode, requesterDeviceAge, requesterDeviceCookie, verifyRequesterCode } from "@/server/requester-access";
import { claimAccount, claimInput, createInstitution, institutionInput, inviteStaff, staffInvitationInput } from "@/server/accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" } });
}

async function bytes(request: NextRequest, max: number) {
  const reported = Number(request.headers.get("content-length") || 0);
  assert(reported <= max, 413, "BODY_LIMIT", "This entry is too large.");
  const stream = request.body?.getReader();
  assert(stream, 400, "BODY_EMPTY", "The request body is empty.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
  const cancel = () => { void stream.cancel().catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    if (signal.aborted) cancel();
    while (true) {
      const item = await stream.read();
      if (item.done) break;
      total += item.value.byteLength;
      if (total > max) {
        cancel();
        throw new AppError(413, "BODY_LIMIT", "This entry is too large.");
      }
      chunks.push(item.value);
    }
    assert(!signal.aborted, 408, "BODY_TIMEOUT", "The upload timed out. Try again or type the details.");
  } finally {
    signal.removeEventListener("abort", cancel);
    stream.releaseLock();
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of chunks) {
    output.set(part, offset);
    offset += part.length;
  }
  return output.buffer;
}

async function body<T>(request: NextRequest, schema: z.ZodType<T>) {
  assert(request.headers.get("content-type")?.split(";")[0] === "application/json", 415, "JSON_REQUIRED", "Send this request as JSON.");
  const raw = await bytes(request, 16_384);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new AppError(400, "JSON_INVALID", "The request could not be read.");
  }
  return schema.parse(value);
}

function setSession(response: NextResponse, token: string, secure: boolean) {
  response.cookies.set(cookieName, token, { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: token ? sessionSeconds : 0 });
  return response;
}

const field = z.enum(["bloodGroup", "component", "units", "hospitalId", "deadline"]);
const extraction = z.object({
  text: z.string().trim().min(1).max(3000),
  previous: draftSchema.optional(),
  issues: z.array(z.object({ field, kind: z.enum(["conflict", "missing", "invalid", "expired"]) })).max(5).default([]),
  focus: field.optional(),
}).strict();
const demoBody = z.object({ role: z.enum(demoRoles) }).strict();
const empty = z.object({}).strict();

async function handler(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await context.params;
    const [resource, item, sub, extra] = path;
    assert(!extra && path.length <= 3, 404, "ROUTE", "This page is unavailable.");
    const config = settings();
    const { origin } = config;
    const method = req.method;
    const read = method === "GET";
    if (config.publicWorkspace) {
      if (read && path.length === 1 && resource === "health") return json({ status: "ok", mode: "showcase" });
      if (read && path.length === 1 && resource === "ready") return json({ status: "ready" });
      return json({ code: "COORDINATION_UNAVAILABLE", message: "Live coordination opens after institutions are verified." }, 404);
    }
    assert(read || method === "POST", 405, "METHOD", "This method is unavailable.");
    if (!read) {
      assert(requestOriginAllowed(config, req.headers),
        403, "ORIGIN", "Open the application directly before submitting.");
    }
    const secure = origin.protocol === "https:";
    const token = req.cookies.get(cookieName)?.value;
    const validId = () => uuid.parse(item);
    const key = () => uuid.parse(req.headers.get("idempotency-key"));
    const date = (name: string) => {
      const value = req.nextUrl.searchParams.get(name) ?? undefined;
      return value ? z.iso.datetime().parse(value) : undefined;
    };

    if (read && resource === "health" && !item) return json({ status: "ok", mode: config.connected ? "connected" : "sandbox" });
    if (read && resource === "ready" && !item) {
      await query("select 1 from requests limit 0");
      return json({ status: "ready" });
    }
    assert(sandboxRequestAllowed(config, req.headers), 403, "SANDBOX_ACCESS", "Use the configured sandbox address or private access gateway.");
    if (!read && resource === "auth" && !sub) {
      if (item === "logout") {
        await signOut(token);
        return setSession(json({ ok: true }), "", secure);
      }
      await throttle("auth:global", 120, 60);
      if (config.connected && item === "requester-code") {
        await body(req, empty);
        const { code, device } = await issueRequesterCode(req.cookies.get(requesterDeviceCookie)?.value);
        const response = json({ code });
        response.cookies.set(requesterDeviceCookie, device, { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: requesterDeviceAge });
        return response;
      }
      if (config.connected && item === "requester-verify") {
        const { code } = await body(req, z.object({ code: z.string().regex(/^\d{6}$/) }).strict());
        const nextToken = await verifyRequesterCode(req.cookies.get(requesterDeviceCookie)?.value, code);
        await signOut(token);
        return setSession(json({ ok: true, role: "attendant" }), nextToken, secure);
      }
      if (item === "demo") {
        assert(!config.connected, 404, "ROUTE", "Open the standalone demo to use synthetic roles.");
        const { role } = await body(req, demoBody);
        const nextToken = await demoSignIn(role);
        await signOut(token);
        return setSession(json({ ok: true }), nextToken, secure);
      }
      if (item === "login") {
        const { email, password } = await body(req, credentials);
        await throttle("login:" + email, 8, 900);
        const nextToken = await signIn(email, password);
        await signOut(token);
        return setSession(json({ ok: true, role: (await identity(nextToken))?.role }), nextToken, secure);
      }
      if (item === "register") {
        const data = await body(req, registration);
        await throttle("register:" + data.email, 4, 3600);
        const nextToken = await register(data);
        await signOut(token);
        return setSession(json({ ok: true, role: data.role }, 201), nextToken, secure);
      }
      if (item === "claim" && config.connected) {
        const data = await body(req, claimInput);
        await throttle("claim:" + data.email, 8, 900);
        const created = await claimAccount(data);
        await signOut(token);
        return setSession(json({ ok: true, role: created.role }, 201), created.token, secure);
      }
    }
    if (read && resource === "hospitals" && !item) {
      if (!config.connected) await seedDemo();
      const directory = await hospitals();
      if (config.connected && (await identity(token))?.role === "attendant") return json(directory);
      return json(directory.map(({ id, name, city, contact, verified, address }) => ({ id, name, city, contact, verified, address })));
    }
    if (read && resource === "hospitals" && item === "search" && !sub) {
      let actorId = "sandbox";
      if (config.connected) {
        const actor = await identity(token);
        assert(actor, 401, "SIGN_IN", "Sign in to search hospitals.");
        actorId = actor.id;
      } else {
        await seedDemo();
      }
      await throttle("hospitals-search:" + actorId, 60, 60);
      const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
      assert(q.length >= 2 && q.length <= 150, 422, "QUERY_INVALID", "Enter at least 2 characters to search hospitals.");
      const cityHint = (req.nextUrl.searchParams.get("city") ?? "").trim() || null;
      return json(await searchHospitals(q, await hospitals(), { cityHint, allowExternal: true, signal: req.signal }));
    }
    if (!read && resource === "hospitals" && item === "select" && !sub) {
      let actorId: string | null = null;
      if (config.connected) {
        const actor = await identity(token);
        assert(actor, 401, "SIGN_IN", "Sign in to select a hospital.");
        actorId = actor.id;
      } else {
        await seedDemo();
      }
      await throttle("hospitals-select:" + (actorId ?? "sandbox"), 30, 60);
      const candidate = hospitalCandidateSchema.parse(await body(req, hospitalCandidateSchema));
      const resolved = await resolveHospitalToOrganization(
        {
          ...candidate,
          address: candidate.address ?? null,
          contact: candidate.contact ?? null,
          verified: candidate.verified ?? false,
        },
        actorId,
      );
      return json({ hospital: resolved });
    }
    if (read && resource === "capabilities" && !item) {
      return json({
        voiceNoteTranscription: speechProviderAvailable(),
        aiExtraction: llmExtractorAvailable(),
      });
    }
    if (resource === "extract" && !read && !item) {
      await throttle("extract:global", 600, 60);
      const input = await body(req, extraction);
      let actorId: string | null = null;
      if (config.connected) {
        const actor = await identity(token);
        assert(actor?.role === "attendant", 403, "ATTENDANT_ONLY", "Sign in as a requester to review a transcript.");
        await throttle("extract:" + actor.id, 40, 60);
        actorId = actor.id;
      } else await seedDemo();
      return json(await extractWithProviders(input.text, await hospitals(), input.previous ?? blankDraft, input.issues, input.focus, { actorId, signal: req.signal }));
    }
    if (!config.connected && resource === "sample" && !read && !sub && (item === "voice" || item === "conflict")) {
      return json({ transcript: item === "conflict" ? conflictTranscript : sampleTranscript, provider: "synthetic_transcript" });
    }
    if (resource === "public" && !read && !item) {
      await throttle("public:global", 1200, 60);
      const input = await body(req, z.object({ token: z.string().max(50) }).strict());
      return json(await publicRequest(input.token));
    }
    const user = await identity(token);
    if (resource === "me" && !item && read) return json({ user });
    assert(user, 401, "SIGN_IN", "Sign in to continue.");
    if (!read) await throttle("mutate:" + user.id, 90, 60);

    if (resource === "me" && item === "delete" && !sub && !read) {
      await body(req, z.object({ confirm: z.literal("DELETE") }).strict());
      await expireRequests();
      await eraseAccount(user);
      return setSession(json({ ok: true }), "", secure);
    }
    if (resource === "voice" && !item && !read) {
      assert(user.role === "attendant", 403, "ATTENDANT_ONLY", "Sign in as an attendant to upload a voice note.");
      assert(req.headers.get("x-audio-consent") === "accepted", 422, "AUDIO_CONSENT", "Confirm permission to process the audio.");
      await throttle("audio:" + user.id, 5, 300);
      await throttle("audio:global", 25, 300);
      const selected = language.parse(req.headers.get("x-speech-language"));
      return json({ transcript: await transcribe(await bytes(req, maxAudioBytes), selected, undefined, req.signal), provider: "sarvam" });
    }
    if (resource === "requests" && !sub) {
      if (!item && read) {
        const page = z.coerce.number().int().min(0).max(1000).parse(req.nextUrl.searchParams.get("page") ?? 0);
        return json(await getRequests(user, page * 20, date("from"), date("to"), req.nextUrl.searchParams.get("urgent") === "true"));
      }
      if (!item && !read) return json(await createRequest(user, key(), await body(req, submission)), 201);
      if (item && read) return json(await getRequest(user, validId()));
      if (item && !read) return json(await stepRequest(user, validId(), key(), await body(req, requestStep)));
    }
    if (resource === "requests" && sub === "share" && !read) {
      const data = await body(req, z.object({ revoke: z.boolean() }).strict());
      return json(await manageShare(user, validId(), data.revoke));
    }
    if (resource === "stock" && !item) {
      if (read) return json(await getStock(user));
      await saveStock(user, await body(req, stockInput));
      return json({ ok: true });
    }
    if (resource === "donor" && !sub) {
      if (!item && read) return json(await donorProfile(user));
      if (!item && !read) {
        await saveDonor(user, await body(req, donorInput));
        return json({ ok: true });
      }
      if (item === "invitations" && read) return json(await donorInvitations(user));
    }
    if (resource === "volunteer" && !item) {
      if (read) return json(await volunteerInterest(user));
      await updateVolunteerInterest(user, await body(req, volunteerInput));
      return json({ ok: true });
    }
    if (resource === "invitations" && item && !sub && !read) {
      const schema = z.object({ state: user.role === "donor" ? responseState : staffResponse }).strict();
      return json(await respond(user, validId(), (await body(req, schema)).state));
    }
    if (resource === "institution" && read && !sub) {
      if (item === "metrics") return json(await metrics(user, date("from"), date("to")));
      if (item === "export") {
        return new NextResponse(await exportMetrics(user, date("from"), date("to")), {
          headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=raktsetu-metrics.csv", "Cache-Control": "private, no-store" },
        });
      }
    }
    if (resource === "organization" && !sub) {
      if (!item && read) return json(await organization(user));
      if (!item && !read) {
        await updateOrg(user, await body(req, orgUpdate.strict()));
        return json({ ok: true });
      }
      if (item === "staff" && !read) {
        await updateStaff(user, await body(req, staffInput));
        return json({ ok: true });
      }
    }
    if (resource === "platform" && !sub) {
      if (!item && read) return json(await platformOrganizations(user));
      if (config.connected && !read && (item === "institutions" || item === "invite")) {
        assert(user.role === "platform_admin", 403, "PLATFORM_ADMIN", "Platform administrator access is required.");
        if (item === "institutions") return json(await createInstitution(user, await body(req, institutionInput)), 201);
        return json(await inviteStaff(user, await body(req, staffInvitationInput)), 201);
      }
      if (item && !read) {
        const input = await body(req, z.object({ active: z.boolean() }).strict());
        await platformToggle(user, validId(), input.active);
        return json({ ok: true });
      }
    }
    if (resource === "maintenance" && !item && !read) {
      assert(user.role === "platform_admin", 403, "PLATFORM_ADMIN", "Platform administrator access is required.");
      await body(req, empty);
      const { runMaintenance } = await import("@/server/operations");
      return json({ delivered: await atomic(async () => {
        await lockActor(user);
        return runMaintenance();
      }) });
    }
    throw new AppError(404, "ROUTE", "This page is unavailable.");
  } catch (error) {
    if (error instanceof AppError) return json({ code: error.code, error: error.message }, error.status);
    if (error instanceof z.ZodError) return json({ code: "INPUT_INVALID", error: "Check the required fields and try again." }, 422);
    console.error(JSON.stringify({ event: "request_failure", method: req.method }));
    return json({ code: "SERVICE_ERROR", error: "Coordination is temporarily unavailable. Contact the treating hospital directly if help is urgent." }, 503);
  }
}
export const GET = handler;
export const POST = handler;
