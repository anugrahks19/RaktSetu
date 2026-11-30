
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowRight, AudioLines, Check, ChevronRight, CircleHelp, ClipboardList, FileAudio, HeartHandshake, Keyboard, Mic, Phone, Radio, ShieldCheck, Square, Volume2 } from "lucide-react";
import { api, ApiError, draftCacheKey, message, timeoutSignal } from "@/lib/client";
import { androidSpeechConsent, isAndroidApp, recognizeOnAndroid, speakOnAndroid } from "@/lib/android";
import { componentLabel, copy, issueLabel, voiceGroup } from "@/lib/copy";
import { blankDraft, components, dateLabel, deadlineFromIst, draftSchema, groups, istInput, submission, unitCount, validateDeadline, verificationFields, type Draft, type HospitalAliases, type Submission } from "@/lib/domain";
import { raktGuard, reportedHospital, type Issue } from "@/lib/raktguard";
import type { HospitalCandidate } from "@/server/hospital-search";
import { voicePrompts } from "@/lib/voice-prompts";
import { Notice, PageHeading, useConnectedWorkspace, useLocale } from "./shell";
import { useRemote } from "./session";
import { WisprInput } from "./wispr-input";

type Source = Submission["source"];
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
type RecognitionHost = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
type Extracted = {
  draft: Draft;
  issues: Issue[];
  relativeDeadline: boolean;
  bloodGroupSuggestion?: Draft["bloodGroup"];
  urgency?: Submission["urgency"] | null;
  hospitalHint?: string | null;
  hospitalCandidates?: HospitalCandidate[];
  matchedHospital?: HospitalAliases;
};
function draftForTranscript(previous: Draft, hospitalMention: string | null): Draft {
  return hospitalMention === null ? previous : { ...previous, hospitalId: null };
}
const shortcuts = [
  { icon: FileAudio, href: "/request/new?mode=upload", label: "Forward a voice note", detail: "Upload a recording or paste an appeal." },
  { icon: ClipboardList, href: "/requests", label: "Track a request", detail: "Check verification and fulfillment status." },
  { icon: HeartHandshake, href: "/donor", label: "Become a donor", detail: "Opt in to receive blood donation requests." },
];
const publicShortcuts = [
  { icon: ClipboardList, href: "/request/new", label: "Review a forwarded request", detail: "Paste the wording of a request and check its details." },
  { icon: Phone, href: "/help", label: "Find emergency help", detail: "Find your next steps and the official blood centre directory." },
  { icon: HeartHandshake, href: "/donor", label: "Become a donor", detail: "Contact a licensed blood centre about donating." },
];
const bars = [10, 18, 26, 13, 27, 35, 18, 28, 39, 24, 45, 32, 52, 34, 22, 37, 27, 17, 29, 16, 25, 12, 19, 10];

export function Intake({ mode, publicWorkspace = false, demoHospital, initialText = "" }: { mode: "home" | "typed" | "upload"; publicWorkspace?: boolean; demoHospital?: HospitalAliases; initialText?: string }) {
  const router = useRouter();
  const connected = useConnectedWorkspace();
  const locale = useLocale();
  const hospitalInputId = useId();
  const words = copy[locale];
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [source, setSource] = useState<Source>(mode === "upload" ? "forwarded" : "typed");
  const [intakeLanguage, setIntakeLanguage] = useState<typeof locale | null>(null);
  const [hospitals, setHospitals] = useState<HospitalAliases[]>([]);
  const [directoryError, setDirectoryError] = useState("");
  const [hospitalQuery, setHospitalQuery] = useState("");
  const [hospitalFocused, setHospitalFocused] = useState(false);
  const [hospitalCandidates, setHospitalCandidates] = useState<HospitalCandidate[]>([]);
  const [searchingHospitals, setSearchingHospitals] = useState(false);
  const [hospitalSearchError, setHospitalSearchError] = useState("");
  const [hospitalSearchTried, setHospitalSearchTried] = useState(false);
  const [selectingHospital, setSelectingHospital] = useState(false);
  const [text, setText] = useState(initialText);
  const [showReview, setShowReview] = useState(mode !== "home");
  const [confirmed, setConfirmed] = useState(false);
  const [reviewedLocally, setReviewedLocally] = useState(false);
  const [hospitalName, setHospitalName] = useState("");
  const [bloodGroupSuggestion, setBloodGroupSuggestion] = useState<Draft["bloodGroup"]>(null);
  const [transcriptForReview, setTranscriptForReview] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [forwardedAuthorized, setForwardedAuthorized] = useState(false);
  const [acknowledgeDuplicate, setAcknowledgeDuplicate] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [urgency, setUrgency] = useState<Submission["urgency"]>("unspecified");
  const [consent, setConsent] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [remoteConsent, setRemoteConsent] = useState(false);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState<"upload" | "review" | null>(null);
  const [speechNote, setSpeechNote] = useState("");
  const review = useRef<HTMLElement>(null);
  const recognition = useRef<Recognition | null>(null);
  const androidRecognition = useRef<AbortController | null>(null);
  const speechTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submitKey = useRef<{ key: string; fingerprint: string } | null>(null);
  const network = useRef<AbortController | null>(null);
  const consentControl = useRef<HTMLInputElement>(null);
  const capabilities = useRemote<{ voiceNoteTranscription: boolean; aiExtraction?: boolean }>((mode === "upload" || mode === "typed") && !publicWorkspace ? "capabilities" : null);
  const issue = issues[0];
  const guided = mode === "home" && (connected || Boolean(demoHospital));
  const questionField = guided ? issue?.field ?? verificationFields.find(field =>
    draft[field] === null && !(field === "hospitalId" && demoHospital && hospitalName.trim())) : undefined;
  const question = questionField ? voicePrompts[locale][questionField] : undefined;
  const spokenHospital = guided && liveTranscript.trim() ? reportedHospital(liveTranscript, questionField === "hospitalId") : null;
  const preview = useMemo(() => guided && liveTranscript.trim()
    ? raktGuard(liveTranscript, demoHospital ? [demoHospital] : hospitals, draftForTranscript(draft, spokenHospital), issues, questionField)
    : null, [guided, liveTranscript, demoHospital, hospitals, draft, issues, questionField, spokenHospital]);
  const shown = preview?.draft ?? draft;
  const shownUrgency: Submission["urgency"] = preview?.urgency ?? urgency;
  const pendingPreview = Boolean(preview);
  const matchedHospital = (demoHospital ? [demoHospital] : hospitals).find(({ id }) => id === shown.hospitalId);
  const shownHospital = spokenHospital ?? (publicWorkspace ? hospitalName || matchedHospital?.name : matchedHospital?.name || hospitalName) ?? "";
  const unmatchedHospital = guided && shownHospital && !shown.hospitalId;
  const hospitalInputValue = matchedHospital ? `${matchedHospital.name} · ${matchedHospital.city}` : hospitalQuery;
  const isForwarded = source === "forwarded" || source === "upload";

  useEffect(() => {
    const controller = new AbortController();
    if (!publicWorkspace) {
      api<HospitalAliases[]>("hospitals", undefined, { signal: timeoutSignal(18_000, controller.signal) }).then(directory => {
        setHospitals(directory.map(item => ({ ...item, aliases: item.aliases ?? [] })));
      }).catch(reason => {
        if (!controller.signal.aborted) setDirectoryError(message(reason));
      });
    }
    return () => {
      controller.abort();
      network.current?.abort();
      const android = androidRecognition.current;
      androidRecognition.current = null;
      android?.abort();
      const active = recognition.current;
      recognition.current = null;
      active?.abort();
      if (speechTimer.current) clearTimeout(speechTimer.current);
      window.speechSynthesis?.cancel();
    };
  }, [publicWorkspace]);

  useEffect(() => {
    // The sign-in return path is explicit. Only checked form fields are restored.
    if (publicWorkspace || window.location.hash !== "#resume") return;
    try {
      const raw = sessionStorage.getItem(draftCacheKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      const parsed = draftSchema.safeParse(saved.draft);
      if (!parsed.success || typeof saved.expiresAt !== "number" || saved.expiresAt <= Date.now()) {
        sessionStorage.removeItem(draftCacheKey);
        return;
      }
      const restoring = setTimeout(() => {
        setDraft(parsed.data);
        setShowReview(true);
        if (["voice", "typed", "forwarded", "upload", "demo"].includes(saved.source)) setSource(saved.source);
        if (["en-IN", "hi-IN", "ml-IN"].includes(saved.intakeLanguage)) setIntakeLanguage(saved.intakeLanguage);
        if (["unspecified", "urgent", "scheduled"].includes(saved.urgency)) setUrgency(saved.urgency);
        review.current?.focus();
      }, 0);
      return () => clearTimeout(restoring);
    } catch {
      // Storage may be disabled. The user can enter the details again.
    }
  }, [publicWorkspace]);

  function reveal() {
    setShowReview(true);
    requestAnimationFrame(() => {
      review.current?.scrollIntoView({ block: "start" });
      review.current?.focus({ preventScroll: true });
    });
  }

  function announce(content: string) {
    if (speakOnAndroid(content, locale)) return;
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
      setSpeechNote("Spoken playback is unavailable. The details are shown on screen.");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(content);
    utterance.lang = locale;
    utterance.onerror = () => setSpeechNote("Spoken playback is unavailable. The details are shown on screen.");
    setSpeechNote("");
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  function mergeHospitalOption(entry: HospitalAliases) {
    setHospitals(previous => {
      const normalized = { ...entry, aliases: entry.aliases ?? [] };
      const exists = previous.some(item => item.id === entry.id);
      return exists ? previous.map(item => item.id === entry.id ? { ...item, ...normalized } : item) : [...previous, normalized];
    });
  }

  async function findHospitals(rawQuery: string, signal?: AbortSignal) {
    const q = rawQuery.trim();
    if (q.length < 2) {
      setHospitalCandidates([]);
      setHospitalSearchTried(false);
      setHospitalSearchError("");
      return;
    }
    setSearchingHospitals(true);
    setHospitalSearchError("");
    try {
      const results = await api<HospitalCandidate[]>("hospitals/search?q=" + encodeURIComponent(q), undefined, { signal: timeoutSignal(12_000, signal) });
      setHospitalCandidates(results);
      setHospitalSearchTried(true);
    } catch (reason) {
      if (!signal?.aborted) setHospitalSearchError(message(reason));
    } finally {
      if (!signal?.aborted) setSearchingHospitals(false);
    }
  }

  async function selectResolvedCandidate(candidate: HospitalCandidate) {
    if (candidate.id && hospitals.some(item => item.id === candidate.id)) {
      update("hospitalId", candidate.id);
      setHospitalCandidates([]);
      setHospitalQuery("");
      setHospitalFocused(false);
      setHospitalSearchTried(false);
      return candidate.id;
    }
    const result = await api<{ hospital: HospitalAliases }>("hospitals/select", candidate);
    mergeHospitalOption(result.hospital);
    update("hospitalId", result.hospital.id);
    setHospitalCandidates([]);
    setHospitalQuery("");
    setHospitalFocused(false);
    setHospitalSearchTried(false);
    return result.hospital.id;
  }

  function customCandidateFromText(raw: string): HospitalCandidate {
    const parts = raw.split(",").map(part => part.trim()).filter(Boolean);
    const name = (parts[0] ?? raw.trim()).slice(0, 120);
    const city = (parts.slice(1).join(", ") || "India").slice(0, 80);
    const slug = (name + " " + city).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "entry";
    return {
      externalId: `custom:${slug}`,
      name,
      city,
      address: null,
      latitude: 0,
      longitude: 0,
      contact: null,
      source: "custom",
      verified: false,
    };
  }

  async function chooseHospitalCandidate(candidate: HospitalCandidate) {
    if (selectingHospital) return;
    setSelectingHospital(true);
    setHospitalSearchError("");
    try {
      await selectResolvedCandidate(candidate);
    } catch (reason) {
      setHospitalSearchError(message(reason));
    } finally {
      setSelectingHospital(false);
    }
  }

  useEffect(() => {
    if (publicWorkspace || demoHospital || draft.hospitalId) return;
    const q = hospitalQuery.trim();
    if (q.length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void findHospitals(q, controller.signal);
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [hospitalQuery, publicWorkspace, demoHospital, draft.hospitalId]);

  function resetConfirmation() {
    setConfirmed(false);
    setReviewedLocally(false);
    setDuplicate(false);
    setAcknowledgeDuplicate(false);
    setNeedsSignIn(null);
    setError("");
  }

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setLiveTranscript("");
    setDraft(previous => ({ ...previous, [key]: value }));
    if (key === "bloodGroup") setBloodGroupSuggestion(null);
    if (value !== null) setIssues(previous => previous.filter(item => item.field !== key));
    else if (publicWorkspace) setIssues(previous => [...previous.filter(item => item.field !== key), { field: key, kind: "missing" }]);
    resetConfirmation();
  }

  async function extract(transcript: string, via: Source, fresh = false, signal?: AbortSignal) {
    if (publicWorkspace || connected) setTranscriptForReview(previous => guided && !fresh ? [previous, transcript].filter(Boolean).join(" ").slice(-3000) : transcript);
    const suggestion = publicWorkspace || guided ? reportedHospital(transcript, questionField === "hospitalId") : null;
    const context = {
      text: transcript, previous: fresh ? blankDraft : guided ? draftForTranscript(draft, suggestion) : draft, issues: fresh ? [] : issues,
      focus: guided ? questionField : fresh ? undefined : issue?.field,
    };
    const result: Extracted = publicWorkspace
      ? raktGuard(context.text, demoHospital ? [demoHospital] : [], context.previous, context.issues, context.focus)
      : await api<Extracted>("extract", context, { signal });
    if (result.matchedHospital) mergeHospitalOption(result.matchedHospital);
    if (result.draft.hospitalId) setHospitalQuery("");
    setHospitalCandidates(result.draft.hospitalId ? [] : (result.hospitalCandidates ?? []));
    setHospitalSearchTried(false);
    setHospitalSearchError("");
    let nextIssues = result.issues;
    if (publicWorkspace || guided) {
      const matched = demoHospital?.id === result.draft.hospitalId;
      const fallbackName = suggestion ?? result.hospitalHint ?? null;
      if (fallbackName !== null || fresh) setHospitalName(fallbackName ?? "");
      if (demoHospital) {
        if (matched) setHospitalName(demoHospital.name);
        if (matched || suggestion || suggestion === null && hospitalName && !fresh) {
          nextIssues = nextIssues.filter(item => item.field !== "hospitalId");
        }
      }
    }
    setBloodGroupSuggestion(result.bloodGroupSuggestion ?? null);
    setDraft(result.draft);
    setIssues(nextIssues);
    if (result.urgency && result.urgency !== "unspecified") setUrgency(result.urgency);
    else if (fresh) setUrgency("unspecified");
    setText("");
    setLiveTranscript("");
    setSource(old => (old === "upload" || old === "forwarded") && !fresh ? old : via);
    setIntakeLanguage(via === "demo" ? "ml-IN" : locale);
    setForwardedAuthorized(false);
    resetConfirmation();
    if (!guided) reveal();
    if (guided) {
      announce(voicePrompts[locale][nextIssues[0]?.field ?? "ready"]);
    } else if (via === "voice" || via === "demo" || via === "upload") {
      const first = result.issues[0];
      if (first) announce(issueLabel(first, locale));
    }
  }

  async function processText(transcript: string, via: Source, fresh = false) {
    if (!transcript.trim() || busy || listening && via !== "voice") return false;
    setBusy(true);
    resetConfirmation();
    try {
      await extract(transcript, via, fresh);
      return true;
    } catch (reason) {
      setError(message(reason));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function sample() {
    setBusy(true);
    setError("");
    try {
      const { transcript } = await api<{ transcript: string }>("sample/voice", {});
      await extract(transcript, "demo", true);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  function begin() {
    if (busy) return;
    if (listening) {
      if (androidRecognition.current) cancelListening();
      else recognition.current?.stop();
      return;
    }
    setError("");
    if (!consent) {
      setShowConsent(true);
      requestAnimationFrame(() => consentControl.current?.focus());
      return;
    }
    setLiveTranscript("");
    if (isAndroidApp()) {
      window.speechSynthesis?.cancel();
      const controller = new AbortController();
      androidRecognition.current = controller;
      setListening(true);
      void recognizeOnAndroid(locale, controller.signal).then(result => {
        if (androidRecognition.current !== controller) return;
        androidRecognition.current = null;
        setListening(false);
        if (result.status === "ok") void processText(result.transcript, "voice");
        else if (result.status === "empty") setError(words.noSpeech);
        else if (result.status === "unavailable") setError(words.noVoice);
      }).catch(() => {
        if (androidRecognition.current !== controller) return;
        androidRecognition.current = null;
        setListening(false);
        setError(words.noVoice);
      });
      return;
    }
    const host = window as RecognitionHost;
    const BrowserSpeech = host.SpeechRecognition ?? host.webkitSpeechRecognition;
    if (!BrowserSpeech) {
      setError(words.noVoice);
      return;
    }
    window.speechSynthesis?.cancel();
    let active: Recognition;
    try { active = new BrowserSpeech(); } catch {
      setError(words.voiceError);
      return;
    }
    recognition.current = active;
    active.lang = locale;
    active.continuous = true;
    active.interimResults = guided;
    const phrases = new Map<number, { text: string; final: boolean }>();
    active.onresult = event => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        phrases.set(i, { text: event.results[i][0].transcript, final: event.results[i].isFinal });
      }
      for (const i of phrases.keys()) if (i >= event.results.length) phrases.delete(i);
      if (guided) setLiveTranscript([...phrases.values()].map(part => part.text).join(" "));
    };
    active.onerror = () => {
      if (recognition.current !== active) return;
      recognition.current = null;
      if (speechTimer.current) clearTimeout(speechTimer.current);
      setListening(false);
      setLiveTranscript("");
      setError(words.voiceError);
    };
    active.onend = () => {
      if (recognition.current !== active) return;
      recognition.current = null;
      if (speechTimer.current) clearTimeout(speechTimer.current);
      setListening(false);
      const transcript = [...phrases.values()].filter(part => part.final).map(part => part.text).join(" ").trim();
      if (transcript) void processText(transcript, "voice");
      else { setLiveTranscript(""); setError(words.noSpeech); }
    };
    try {
      active.start();
      setListening(true);
      speechTimer.current = setTimeout(() => {
        try { active.stop(); } catch { cancelListening(); setError(words.voiceError); }
      }, 25_000);
    } catch {
      recognition.current = null;
      setError(words.voiceError);
    }
  }

  function cancelListening() {
    setLiveTranscript("");
    const android = androidRecognition.current;
    androidRecognition.current = null;
    android?.abort();
    const active = recognition.current;
    recognition.current = null;
    active?.abort();
    if (speechTimer.current) clearTimeout(speechTimer.current);
    setListening(false);
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const file = new FormData(event.currentTarget).get("recording");
    if (!remoteConsent || !capabilities.data?.voiceNoteTranscription || busy) return;
    if (!(file instanceof File) || !file.size) {
      setError("Choose a nonempty WAV voice note or paste the appeal below.");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError("Choose an audio file no larger than 3 MB.");
      return;
    }
    const controller = new AbortController();
    network.current = controller;
    const signal = timeoutSignal(20_000, controller.signal);
    setBusy(true);
    setError("");
    setNeedsSignIn(null);
    try {
      const response = await fetch("/api/voice", { method: "POST", body: file, signal, headers: { "x-audio-consent": "accepted", "x-speech-language": locale } });
      const result = await response.json();
      if (!response.ok) throw new ApiError(result.code, result.error);
      await extract(result.transcript, "upload", true, signal);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(message(reason));
        if (reason instanceof ApiError && reason.code === "SIGN_IN") setNeedsSignIn("upload");
      }
    } finally {
      network.current = null;
      setBusy(false);
    }
  }

  function readback() {
    const hospital = hospitals.find(({ id }) => id === draft.hospitalId);
    const fields = [
      words.bloodGroup + " " + voiceGroup(draft.bloodGroup, locale),
      words.component + " " + (draft.component ? componentLabel(draft.component, locale) : ""),
      words.units + " " + (draft.units ?? ""),
      words.hospitalId + " " + (publicWorkspace ? hospitalName : hospital?.name ?? hospitalQuery.trim()),
      words.date + " " + (draft.deadline ? dateLabel(draft.deadline, locale) : ""),
    ];
    announce(fields.join(". "));
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (busy || listening || pendingPreview) return;
    if (!draft.deadline || !validateDeadline(draft.deadline)) {
      setError(words.invalidDate);
      return;
    }
    if (publicWorkspace) {
      if (!complete || !confirmed) {
        setError(words.invalid);
        return;
      }
      setReviewedLocally(true);
      return;
    }
    let resolvedDraft = draft;
    if (!resolvedDraft.hospitalId && hospitalQuery.trim().length >= 3) {
      const typed = hospitalQuery.trim().toLowerCase();
      const localMatch = hospitals.find(item =>
        item.name.toLowerCase() === typed || `${item.name} · ${item.city}`.toLowerCase() === typed,
      );
      if (localMatch) {
        resolvedDraft = { ...resolvedDraft, hospitalId: localMatch.id };
      } else {
        setBusy(true);
        try {
          const candidate = hospitalCandidates[0] ?? customCandidateFromText(hospitalQuery);
          const id = await selectResolvedCandidate(candidate);
          resolvedDraft = { ...resolvedDraft, hospitalId: id };
        } catch (reason) {
          setError(message(reason));
          setBusy(false);
          return;
        }
      }
    }
    const parsed = submission.safeParse({ ...resolvedDraft, language: intakeLanguage ?? locale, source, urgency: shownUrgency, confirmed, forwardedAuthorized, acknowledgeDuplicate });
    if (!parsed.success || issues.some(item => item.kind !== "missing" && item.field !== "hospitalId")) {
      setError(words.invalid);
      setBusy(false);
      return;
    }
    const fingerprint = JSON.stringify(parsed.data);
    if (submitKey.current?.fingerprint !== fingerprint) submitKey.current = { key: crypto.randomUUID(), fingerprint };
    setBusy(true);
    try {
      const result = await api<{ id: string }>("requests", parsed.data, { key: submitKey.current.key });
      try { sessionStorage.removeItem(draftCacheKey); } catch {}
      if (["voice", "demo", "upload"].includes(source)) announce(words.status);
      router.push("/requests/" + result.id);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "SIGN_IN") {
        try { sessionStorage.setItem(draftCacheKey, JSON.stringify({ draft: resolvedDraft, source, urgency: shownUrgency, intakeLanguage: intakeLanguage ?? locale, expiresAt: Date.now() + 30 * 60_000 })); } catch {}
        setNeedsSignIn("review");
      }
      if (reason instanceof ApiError && reason.code === "POSSIBLE_DUPLICATE") setDuplicate(true);
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  const complete = publicWorkspace
    ? Boolean(draft.bloodGroup && draft.component && unitCount.safeParse(draft.units).success && hospitalName.trim() && draft.deadline && validateDeadline(draft.deadline))
    : Boolean(draft.bloodGroup && draft.component && unitCount.safeParse(draft.units).success && (draft.hospitalId || hospitalQuery.trim().length >= 3) && draft.deadline);
  const eventError = error && <Notice bad>{error}{needsSignIn && <> <Link href={"/signin?next=" + needsSignIn}>Sign in</Link></>}</Notice>;
  const microphone = <>
    <div className={listening ? "wave-area active" : "wave-area"}>
      <div aria-hidden="true" className="wave">{bars.slice(0, 12).map((height, index) => <i key={index} style={{ height, animationDelay: index * 45 + "ms" }}/>)}</div>
      <div className="mic-shell"><button className="mic" type="button" onClick={begin} disabled={busy} aria-label={listening ? words.stop : words.start}>{listening ? <Square size={34} fill="currentColor"/> : <Mic size={49} strokeWidth={1.7}/>}</button></div>
      <div aria-hidden="true" className="wave">{bars.slice(12).map((height, index) => <i key={index} style={{ height, animationDelay: index * 60 + "ms" }}/>)}</div>
    </div>
    <span className="mic-label" aria-live="polite">{listening ? words.listening : words.start}</span>
    {showConsent && <label className="checkbox consent"><input ref={consentControl} type="checkbox" checked={consent} onChange={e => {
      setConsent(e.target.checked);
      if (!e.target.checked) cancelListening();
      else if (question) announce(question);
    }}/>{isAndroidApp() ? androidSpeechConsent[locale] : words.consent}</label>}
    {listening && <button className="text-link" onClick={cancelListening}>{words.cancelListening}</button>}
  </>;

  return <div className={demoHospital ? "guided-intake" : guided ? "container page guided-intake" : mode === "home" ? "container home" : "container page intake-page"}>
    {mode === "home" ? <>
      {guided && !demoHospital && <Link className="text-link intake-tracking" href="/requests"><ClipboardList size={16}/>Your requests</Link>}
      <section className="hero" aria-label="Emergency blood request">
        {!guided && <div className="hero-copy" lang={locale}>
          <div className="eyebrow"><span/> BLOOD REQUEST COORDINATION</div>
          <h1>{words.title}<br/><em>{words.emphasis}</em></h1>
          <p>{publicWorkspace ? "Say what the hospital needs. Review the details before sharing them with the treating team." : words.intro}</p>
          <div className="trust"><ShieldCheck size={19}/> {publicWorkspace ? "Check the details against the hospital requisition" : "Hospital verification before donor outreach"}</div>
          <Link href="/help" className="text-link emergency-link"><Phone size={16}/> Need immediate help? <ArrowRight size={16}/></Link>
        </div>}
        <section className="voice-card" lang={locale} aria-labelledby="voice-title">
          <div className="voice-top"><span><AudioLines size={17}/> VOICE INTAKE</span><span className="ready"><i/>{listening ? words.listening : "Ready"}</span></div>
          <h2 id="voice-title">{words.voiceTitle}</h2><p>{words.voiceIntro}</p>
          {question && <div className="voice-question">
            <p aria-live="polite">{question}</p>
            {issue && issue.kind !== "missing" && <p className="muted">{words[issue.kind]}</p>}
            <button type="button" className="text-link" disabled={listening || busy} onClick={() => announce(question)}><Volume2 size={16}/> Hear question</button>
            {demoHospital && questionField === "hospitalId" && <p className="muted">For example, {demoHospital.name} in {demoHospital.city}.</p>}
          </div>}
          {microphone}
          {guided && <details className="wispr-option wispr-in-card">
            <summary>Dictate with Wispr Flow</summary>
            <WisprInput onTextChange={setLiveTranscript} disabled={busy || listening}
              onCheck={transcript => processText(transcript, "voice")}/>
          </details>}
          <div className="voice-actions">{guided
            ? <button type="button" className="button outline" disabled={busy || listening} onClick={reveal}><Keyboard size={17}/>Review or edit details</button>
            : <Link href="/request/new" className="button outline"><Keyboard size={17}/>{words.typed}</Link>}
            {!publicWorkspace && !connected && <button className="text-link" disabled={busy || listening} onClick={sample}>{words.sample} <ChevronRight size={16}/></button>}
          </div>
          {guided && question && <details className="wispr-option wispr-in-card">
            <summary>Type an answer</summary>
            <form className="stack guided-text-answer" onSubmit={e => { e.preventDefault(); void processText(text, "typed"); }}>
            <label>Type or paste your answer<input maxLength={3000} value={text} onChange={e => {
              setText(e.target.value);
              setLiveTranscript(e.target.value);
            }} disabled={busy || listening}/></label>
            <button className="button outline fit" disabled={busy || listening || !text.trim()}>Check answer</button>
            </form>
          </details>}
          {!guided && (publicWorkspace || connected) && <details className="wispr-option wispr-in-card">
            <summary>Dictate with Wispr Flow</summary>
            <WisprInput onCheck={transcript => void processText(transcript, "voice", !guided && !showReview)}/>
          </details>}
          {guided && eventError}
          {!guided && !showReview && eventError}
          {guided && speechNote && <Notice>{speechNote}</Notice>}
        </section>
      </section>
      {!publicWorkspace && !connected && <details className="wispr-option">
        <summary>Dictate with Wispr Flow</summary>
        <WisprInput onCheck={transcript => void processText(transcript, "voice", !showReview)}/>
      </details>}
      {!guided && !showReview && <section className="shortcut-section" aria-label="Other ways to get started">
        <div className="section-title toolbar"><h2>Other ways to get started</h2>{!publicWorkspace && !connected && <Link className="text-link" href="/volunteer">Volunteer <ArrowRight size={16}/></Link>}</div>
        <div className="shortcuts">{(publicWorkspace ? publicShortcuts : connected ? shortcuts.slice(0, 2) : shortcuts).map(({ icon: Icon, href, label, detail }) => <Link className="shortcut" key={href} href={href}><span className="shortcut-icon"><Icon size={22}/></span><span><strong>{label}</strong><small>{detail}</small></span><ArrowRight size={18} className="shortcut-arrow"/></Link>)}</div>
      </section>}
    </> : <PageHeading label={mode === "upload" ? "Forward to Rescue" : "Manual intake"} title={mode === "upload" ? "Review a forwarded request" : words.typeLabel} description={mode === "upload" ? "Use a voice note or paste an appeal you have permission to submit." : words.inputHint}/>}
    {mode === "typed" && !capabilities.loading && capabilities.data?.aiExtraction === false && <p className="muted">Optional AI keys (GEMINI_API_KEY / GROQ_API_KEY) are not set — local deterministic RaktGuard extraction is active.</p>}
    {mode === "upload" && <form className="panel stack upload-panel" onSubmit={upload}>
      <div className="panel-title"><FileAudio size={22}/><h2>Upload a voice note</h2></div>
      <p className="muted">Up to 3 MB and 30 seconds. Use synthetic audio in this workspace.</p>
      {!capabilities.loading && !capabilities.data?.voiceNoteTranscription && <>
        <Notice>Voice-note transcription is unavailable. Paste the appeal below or enter the details manually.</Notice>
        <p className="muted">SARVAM_API_KEY is not set; audio upload is disabled while local extraction stays available below.</p>
      </>}
      {!capabilities.loading && capabilities.data?.aiExtraction === false && <p className="muted">Optional AI keys (GEMINI_API_KEY / GROQ_API_KEY) are not set — local deterministic RaktGuard extraction is active.</p>}
      <label>PCM WAV file <input name="recording" type="file" accept=".wav,audio/wav,audio/x-wav" disabled={busy || !capabilities.data?.voiceNoteTranscription} required/></label>
      <label className="checkbox"><input type="checkbox" checked={remoteConsent} disabled={busy || !capabilities.data?.voiceNoteTranscription} onChange={e => setRemoteConsent(e.target.checked)}/>{words.remoteConsent}</label>
      <div className="button-row"><button className="button outline" disabled={busy || !remoteConsent || !capabilities.data?.voiceNoteTranscription}>Transcribe voice note</button>{network.current && busy && <button type="button" className="button outline" onClick={() => network.current?.abort()}>Cancel upload</button>}</div>
    </form>}
    {(showReview || guided) && <section className="review-layout" ref={review} tabIndex={-1} aria-labelledby="review-title" lang={locale}>
      <div className="review-intro"><span className="eyebrow"><span/> RAKTGUARD REVIEW</span><h2 id="review-title">{words.check}</h2><p>{words.checkIntro}</p></div>
      {issue && <Notice><ShieldCheck size={19}/><span><strong>{words.clarify}</strong><br/>{(publicWorkspace || connected ? issues : [issue]).map(item => <span className="clarification-line" key={item.field}>{issueLabel(item, locale)}</span>)}</span></Notice>}
      {(publicWorkspace || connected) && transcriptForReview && <details className="panel transcript-review">
        <summary>{source === "voice" ? "What we heard" : "Text we checked"}</summary><p>{transcriptForReview}</p>
      </details>}
      {mode !== "home" && <form className="panel stack" onSubmit={e => { e.preventDefault(); void processText(text, mode === "upload" ? "forwarded" : "typed"); }}>
        <label>{words.optional}<textarea maxLength={3000} rows={3} disabled={busy} value={text} onChange={e => setText(e.target.value)} placeholder={words.inputHint}/></label>
        <button className="button outline fit" disabled={busy || !text.trim()}>{words.clarifyButton} <ArrowDown size={16}/></button>
      </form>}
      <form className="panel stack" onSubmit={publish}>
        {pendingPreview && <p className="muted">Apply the transcript before editing or confirming these fields.</p>}
        <fieldset className="fields review-fields" aria-label={words.check} disabled={busy || listening || pendingPreview}>
          <div className="stack">
            <label>{words.bloodGroup}<select required value={shown.bloodGroup ?? ""} onChange={e => update("bloodGroup", (e.target.value || null) as Draft["bloodGroup"])}><option value="">—</option>{groups.map(value => <option key={value}>{value}</option>)}</select></label>
            {bloodGroupSuggestion && <div className="button-row">
              <small>Check the suggested group against the requisition.</small>
              <button type="button" className="button compact outline fit" onClick={() => update("bloodGroup", bloodGroupSuggestion)}>Use {bloodGroupSuggestion}</button>
            </div>}
          </div>
          <label>{words.component}<select required value={shown.component ?? ""} onChange={e => update("component", (e.target.value || null) as Draft["component"])}><option value="">—</option>{Object.keys(components).map(value => <option key={value} value={value}>{componentLabel(value, locale)}</option>)}</select></label>
          <label>{words.units}<input required type="number" min="1" max="20" value={shown.units ?? ""} onChange={e => update("units", e.target.value ? e.target.valueAsNumber : null)}/></label>
          {publicWorkspace ? <label>{words.hospitalId}<input required maxLength={100} placeholder="Name on the requisition" value={guided ? shownHospital : hospitalName} onChange={event => {
            const name = event.target.value;
            setHospitalName(name);
            if (demoHospital) setDraft(previous => ({ ...previous, hospitalId: null }));
            setIssues(previous => name.trim() ? previous.filter(item => item.field !== "hospitalId") : [...previous.filter(item => item.field !== "hospitalId"), { field: "hospitalId", kind: "missing" }]);
            resetConfirmation();
          }}/></label> : <div className="stack hospital-picker">
            <label htmlFor={hospitalInputId}>{words.hospitalId}</label>
            <div className="hospital-search-row">
              <input
                id={hospitalInputId}
                type="text"
                role="combobox"
                aria-expanded={Boolean(!demoHospital && !shown.hospitalId && (hospitalCandidates.length > 0 || (hospitalFocused && hospitals.length > 0) || hospitalQuery.trim().length >= 3))}
                aria-controls="hospital-listbox"
                aria-autocomplete="list"
                aria-describedby={unmatchedHospital ? "hospital-transcript-hint" : undefined}
                required
                maxLength={120}
                placeholder="Type hospital name (e.g. Aster Medcity, Kochi)"
                value={hospitalInputValue}
                onFocus={() => setHospitalFocused(true)}
                onBlur={() => setTimeout(() => setHospitalFocused(false), 180)}
                onChange={e => {
                  const nextValue = e.target.value;
                  setHospitalQuery(nextValue);
                  setHospitalSearchTried(false);
                  setHospitalSearchError("");
                  if (draft.hospitalId) {
                    setDraft(previous => ({ ...previous, hospitalId: null }));
                    resetConfirmation();
                  } else if (nextValue.trim().length >= 3) {
                    setIssues(previous => previous.filter(item => item.field !== "hospitalId"));
                  }
                }}
                onKeyDown={e => {
                  if (e.key === "Enter" && !demoHospital && !shown.hospitalId && hospitalQuery.trim().length >= 2) {
                    e.preventDefault();
                    void findHospitals(hospitalQuery);
                  }
                }}
              />
              {!demoHospital && hospitalQuery.trim().length >= 2 && !shown.hospitalId && <button type="button" className="button outline compact" disabled={searchingHospitals} onClick={() => void findHospitals(hospitalQuery)}>{searchingHospitals ? "Searching…" : "Find"}</button>}
            </div>
            {unmatchedHospital && <small id="hospital-transcript-hint">Heard “{shownHospital}”. Choose or type a hospital above.</small>}
            {matchedHospital && matchedHospital.verified === false && <small className="muted">Matched via search{matchedHospital.address ? ` (${matchedHospital.address})` : ""}. Verify against the requisition.</small>}
            {hospitalSearchError && <small className="error-text">{hospitalSearchError}</small>}
            {!demoHospital && !shown.hospitalId && (() => {
              const q = hospitalQuery.trim().toLowerCase();
              const directoryOptions: HospitalCandidate[] = hospitals
                .filter(item => !q || (item.name + " " + item.city + " " + item.aliases.join(" ")).toLowerCase().includes(q))
                .map(item => ({
                  id: item.id,
                  externalId: "dir:" + item.id,
                  name: item.name,
                  city: item.city,
                  address: item.address ?? null,
                  latitude: 0,
                  longitude: 0,
                  contact: item.contact,
                  source: "directory",
                  verified: item.verified ?? true,
                }));
              const seenIds = new Set(directoryOptions.map(item => item.id));
              const combined = [...directoryOptions, ...hospitalCandidates.filter(item => !item.id || !seenIds.has(item.id))];
              const showMenu = hospitalCandidates.length > 0 || (hospitalFocused && (directoryOptions.length > 0 || q.length >= 3)) || (q.length >= 3 && hospitalSearchTried);
              if (!showMenu) return null;
              const customOption = hospitalQuery.trim().length >= 3 && !combined.some(item => item.name.toLowerCase() === q)
                ? customCandidateFromText(hospitalQuery)
                : null;
              return <ul id="hospital-listbox" className="hospital-results" aria-label="Matching hospitals">
                {combined.map(candidate => <li key={candidate.externalId}>
                  <button type="button" className="hospital-option" disabled={selectingHospital} onMouseDown={e => e.preventDefault()} onClick={() => void chooseHospitalCandidate(candidate)}>
                    <span><strong>{candidate.name}</strong> · {candidate.city}</span>
                    {candidate.address && <small>{candidate.address}</small>}
                    <small className="hospital-source">{candidate.source === "directory" ? "Directory" : candidate.source === "google" ? "Google match" : "OpenStreetMap match"}</small>
                  </button>
                </li>)}
                {customOption && <li key={customOption.externalId}>
                  <button type="button" className="hospital-option" disabled={selectingHospital} onMouseDown={e => e.preventDefault()} onClick={() => void chooseHospitalCandidate(customOption)}>
                    <span>Use “<strong>{customOption.name}</strong>”{customOption.city !== "India" ? ` · ${customOption.city}` : ""}</span>
                    <small className="hospital-source">Typed hospital name</small>
                  </button>
                </li>}
              </ul>;
            })()}
          </div>}
          <label>{words.date}<input required type="datetime-local" value={istInput(shown.deadline)} onChange={e => update("deadline", deadlineFromIst(e.target.value))}/></label>
          <label>Reported urgency<select value={shownUrgency} onChange={e => { setUrgency(e.target.value as Submission["urgency"]); resetConfirmation(); }}><option value="unspecified">Unspecified</option><option value="urgent">Urgent</option><option value="scheduled">Scheduled</option></select></label>
        </fieldset>
        {directoryError && <Notice bad>{directoryError}</Notice>}
        {connected && !demoHospital && !directoryError && hospitals.length === 0 && !shown.hospitalId && <p className="muted">Type any hospital name above to search or enter it directly.</p>}
        {!guided && eventError}
        {!guided && speechNote && <Notice>{speechNote}</Notice>}
        <button type="button" className="button outline fit" onClick={readback} disabled={!complete || pendingPreview || listening}><Volume2 size={17}/>{words.read}</button>
        {isForwarded && <label className="checkbox"><input type="checkbox" checked={forwardedAuthorized} onChange={e => setForwardedAuthorized(e.target.checked)} required/>{words.forwardedConsent}</label>}
        {duplicate && <label className="checkbox"><input type="checkbox" checked={acknowledgeDuplicate} onChange={e => setAcknowledgeDuplicate(e.target.checked)} required/>I checked with the hospital and confirmed this is a separate request.</label>}
        <label className="checkbox"><input type="checkbox" checked={confirmed} onChange={e => {
          setConfirmed(e.target.checked);
          if (e.target.checked && ["voice", "upload", "demo"].includes(source)) readback();
        }} disabled={!complete || pendingPreview || listening} required/>{words.confirm}</label>
        <button className="button primary fit" disabled={busy || listening || pendingPreview || !complete || !confirmed || isForwarded && !forwardedAuthorized || duplicate && !acknowledgeDuplicate}><Check size={18}/>{busy ? "Working…" : publicWorkspace ? "Confirm details" : words.submit}</button>
        {publicWorkspace && <Notice>{demoHospital
          ? reviewedLocally ? "Training request confirmed." : "Practice confirming these details with the training requisition."
          : reviewedLocally ? "Details confirmed on this device. Share them directly with the treating hospital or blood centre." : "Confirm the details for your own review. Live dispatch and tracking open after verified institutions join."}</Notice>}
      </form>
    </section>}
    {mode === "home" && !guided && <aside className="aid"><span className="aid-icon"><Radio size={21}/></span><div><strong>Care starts with your hospital</strong><p>For urgent help, contact your treating hospital or a licensed blood centre directly.</p></div><Link href="/help" className="text-link"><CircleHelp size={16}/> Emergency guidance <ArrowRight size={16}/></Link></aside>}
  </div>;
}
