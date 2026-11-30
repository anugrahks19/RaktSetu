
import type { Locale } from "./copy";

export function isAndroidApp() {
  return typeof navigator !== "undefined" && navigator.userAgent.includes(" RaktSetuAndroid/1");
}

export function isAndroidDevelopmentApp() {
  return isAndroidApp() && navigator.userAgent.includes(" RaktSetuDeveloper/1");
}

export function openAndroidAction(action: "connection" | "share" | "speech" | "speak", fields: Record<string, string> = {}) {
  window.location.assign("raktsetu-app://" + action + "?" + new URLSearchParams(fields));
}

export function speakOnAndroid(text: string, lang: Locale) {
  if (!isAndroidApp() || !navigator.userAgent.includes(" RaktSetuSpeechOutput/1")) return false;
  openAndroidAction("speak", { text, lang });
  return true;
}

type SpeechResult = { status: "ok" | "empty" | "cancelled" | "unavailable"; transcript: string };
const speechEvent = "raktsetu:android-speech";
export function recognizeOnAndroid(lang: Locale, signal: AbortSignal): Promise<SpeechResult> {
  return new Promise(resolve => {
    const id = crypto.randomUUID();
    const finish = (result: SpeechResult) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      window.removeEventListener(speechEvent, receive);
      resolve(result);
    };
    const abort = () => finish({ status: "cancelled", transcript: "" });
    const receive = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail?.id !== id) return;
      const { status, transcript } = event.detail;
      if (status === "ok" && typeof transcript === "string" && transcript.trim() && transcript.length <= 3000) {
        finish({ status: "ok", transcript: transcript.trim() });
      } else {
        finish({
          status: status === "cancelled" || status === "empty" ? status : "unavailable",
          transcript: "",
        });
      }
    };
    const timeout = setTimeout(() => finish({ status: "unavailable", transcript: "" }), 40_000);
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    window.addEventListener(speechEvent, receive);
    try {
      openAndroidAction("speech", { id, lang });
    } catch {
      finish({ status: "unavailable", transcript: "" });
    }
  });
}

export const androidSpeechConsent: Record<Locale, string> = {
  "en-IN": "Allow the device’s speech service to listen and turn your speech into text.",
  "hi-IN": "डिवाइस की वाक् पहचान सेवा को आपकी आवाज़ सुनकर उसे टेक्स्ट में बदलने दें।",
  "ml-IN": "നിങ്ങളുടെ ശബ്ദം കേട്ട് എഴുത്താക്കി മാറ്റാൻ ഫോണിലെ ശബ്ദ തിരിച്ചറിയൽ സേവനത്തെ അനുവദിക്കുക.",
};
