
import type { Draft } from "./domain";
import type { Issue } from "./raktguard";

export type Locale = "en-IN" | "hi-IN" | "ml-IN";
export const locales = { "en-IN": "English", "hi-IN": "हिन्दी", "ml-IN": "മലയാളം" };
export const copy = {
  "en-IN": {
    title: "Need blood", emphasis: "for someone?",
    intro: "Tell us what your hospital needs. We’ll help you turn it into a request your hospital can verify and coordinate.",
    voiceTitle: "Start a blood request", voiceIntro: "Speak in the language you’re comfortable with.",
    start: "Tap to speak", listening: "Listening…", stop: "Stop listening", cancelListening: "Cancel recording",
    typed: "Type instead", sample: "Try a demo voice request", consent: "I agree to microphone access and speech processing by my browser.",
    noVoice: "Speech recognition is unavailable in this browser. Type or paste the request.",
    voiceError: "We couldn’t capture speech. Check microphone permission, retry, or type the details.",
    noSpeech: "We didn’t hear any speech. Try again or type the details.",
    check: "Review request details", checkIntro: "Compare these details with the hospital requisition before confirming.",
    clarify: "Check the requisition", read: "Read details aloud", submit: "Confirm and submit request",
    confirm: "I checked the blood group, component, units, hospital and deadline against the requisition.",
    date: "Deadline (IST)", bloodGroup: "Blood group", component: "Blood component", units: "Units", hospitalId: "Hospital",
    clarifyButton: "Check details", typeLabel: "Type or paste the hospital request", optional: "Text to check",
    inputHint: "Include the blood group, component, number of units, hospital and exact deadline.",
    invalidDate: "Enter a future date and time in Indian Standard Time, within 30 days.",
    invalid: "Check the highlighted detail on the hospital requisition.",
    missing: "Please confirm this detail from the hospital requisition.",
    conflict: "I heard conflicting or unclear details. Please confirm the exact value from the hospital requisition.",
    expired: "This deadline has passed. Ask the hospital whether the request is still current.",
    status: "Your request was saved. It is awaiting clinical verification.",
    remoteConsent: "I am authorized to share this voice note for processing by Sarvam.",
    forwardedConsent: "I have permission to submit this appeal and confirmed it is current.",
  },
  "hi-IN": {
    title: "किसी अपने के लिए", emphasis: "खून चाहिए?",
    intro: "बताएँ कि अस्पताल को क्या चाहिए। हम ऐसा अनुरोध बनाने में मदद करेंगे जिसे अस्पताल जाँच सके।",
    voiceTitle: "रक्त अनुरोध शुरू करें", voiceIntro: "अपनी पसंद की भाषा में बोलें।",
    start: "बोलने के लिए दबाएँ", listening: "सुन रहे हैं…", stop: "सुनना बंद करें", cancelListening: "रिकॉर्डिंग रद्द करें",
    typed: "लिखकर बताएँ", sample: "डेमो आवाज़ अनुरोध आज़माएँ", consent: "मैं माइक्रोफ़ोन और ब्राउज़र द्वारा आवाज़ की प्रोसेसिंग की अनुमति देता/देती हूँ।",
    noVoice: "इस ब्राउज़र में आवाज़ पहचान उपलब्ध नहीं है। अनुरोध लिखें या पेस्ट करें।",
    voiceError: "आवाज़ रिकॉर्ड नहीं हुई। माइक्रोफ़ोन की अनुमति जाँचें या विवरण लिखें।",
    noSpeech: "कोई आवाज़ सुनाई नहीं दी। फिर कोशिश करें या विवरण लिखें।",
    check: "अनुरोध का विवरण जाँचें", checkIntro: "पुष्टि से पहले अस्पताल की पर्ची से विवरण मिलाएँ।",
    clarify: "अस्पताल की पर्ची जाँचें", read: "विवरण सुनें", submit: "पुष्टि करके भेजें",
    confirm: "मैंने रक्त समूह, घटक, यूनिट, अस्पताल और समय सीमा को पर्ची से मिलाया है।",
    date: "समय सीमा (IST)", bloodGroup: "रक्त समूह", component: "रक्त घटक", units: "यूनिट", hospitalId: "अस्पताल",
    clarifyButton: "विवरण जाँचें", typeLabel: "अस्पताल का अनुरोध लिखें या पेस्ट करें", optional: "जाँचने के लिए संदेश",
    inputHint: "रक्त समूह, घटक, यूनिट, अस्पताल और समय सीमा बताएँ।",
    invalidDate: "अगले 30 दिनों के भीतर की तारीख और समय भारतीय मानक समय में दर्ज करें।",
    invalid: "अस्पताल की पर्ची में यह विवरण जाँचें।", missing: "अस्पताल की पर्ची से इसकी पुष्टि करें।",
    conflict: "यह विवरण स्पष्ट नहीं था। अस्पताल की पर्ची से सही जानकारी की पुष्टि करें।",
    expired: "समय सीमा बीत गई है। अस्पताल से अनुरोध की स्थिति पूछें।",
    status: "अनुरोध सहेज लिया गया है। अस्पताल की पुष्टि बाकी है।",
    remoteConsent: "मुझे यह वॉइस नोट Sarvam से प्रोसेस करवाने की अनुमति है।",
    forwardedConsent: "मुझे यह अपील भेजने की अनुमति है और मैंने जाँचा है कि यह अभी भी मान्य है।",
  },
  "ml-IN": {
    title: "പ്രിയപ്പെട്ട ഒരാൾക്ക്", emphasis: "രക്തം വേണോ?",
    intro: "ആശുപത്രിക്ക് എന്താണ് വേണ്ടതെന്ന് പറയൂ. ആശുപത്രിക്ക് പരിശോധിക്കാൻ കഴിയുന്ന ഒരു അപേക്ഷ തയ്യാറാക്കാൻ ഞങ്ങൾ സഹായിക്കും.",
    voiceTitle: "രക്തത്തിനായി അപേക്ഷിക്കുക", voiceIntro: "നിങ്ങൾക്ക് സൗകര്യമുള്ള ഭാഷയിൽ സംസാരിക്കൂ.",
    start: "സംസാരിക്കാൻ അമർത്തുക", listening: "കേൾക്കുന്നു…", stop: "നിർത്തുക", cancelListening: "റെക്കോർഡിങ് റദ്ദാക്കുക",
    typed: "ടൈപ്പ് ചെയ്യുക", sample: "ശബ്ദ ഡെമോ പരീക്ഷിക്കുക", consent: "മൈക്രോഫോൺ ഉപയോഗിക്കാനും ബ്രൗസർ ശബ്ദം പ്രോസസ്സ് ചെയ്യാനും ഞാൻ സമ്മതിക്കുന്നു.",
    noVoice: "ഈ ബ്രൗസറിൽ ശബ്ദം തിരിച്ചറിയൽ ലഭ്യമല്ല. അപേക്ഷ ടൈപ്പ് ചെയ്യുകയോ പേസ്റ്റ് ചെയ്യുകയോ ചെയ്യുക.",
    voiceError: "ശബ്ദം റെക്കോർഡ് ചെയ്യാനായില്ല. അനുമതി പരിശോധിക്കുകയോ വിവരങ്ങൾ ടൈപ്പ് ചെയ്യുകയോ ചെയ്യുക.",
    noSpeech: "ശബ്ദം കേട്ടില്ല. വീണ്ടും ശ്രമിക്കുകയോ വിവരങ്ങൾ ടൈപ്പ് ചെയ്യുകയോ ചെയ്യുക.",
    check: "അപേക്ഷയുടെ വിവരങ്ങൾ പരിശോധിക്കുക", checkIntro: "സ്ഥിരീകരിക്കുന്നതിനു മുമ്പ് ആശുപത്രി രേഖയുമായി വിവരങ്ങൾ ഒത്തുനോക്കുക.",
    clarify: "ആശുപത്രി രേഖ പരിശോധിക്കുക", read: "വിവരങ്ങൾ കേൾക്കുക", submit: "സ്ഥിരീകരിച്ച് സമർപ്പിക്കുക",
    confirm: "രക്തഗ്രൂപ്പ്, ഘടകം, യൂണിറ്റുകൾ, ആശുപത്രി, സമയപരിധി എന്നിവ രേഖയുമായി ഒത്തുനോക്കി.",
    date: "സമയപരിധി (IST)", bloodGroup: "രക്തഗ്രൂപ്പ്", component: "രക്തഘടകം", units: "യൂണിറ്റുകൾ", hospitalId: "ആശുപത്രി",
    clarifyButton: "വിവരങ്ങൾ പരിശോധിക്കുക", typeLabel: "ആശുപത്രി അപേക്ഷ ടൈപ്പ് ചെയ്യുക അല്ലെങ്കിൽ പേസ്റ്റ് ചെയ്യുക", optional: "പരിശോധിക്കാനുള്ള സന്ദേശം",
    inputHint: "രക്തഗ്രൂപ്പ്, ഘടകം, യൂണിറ്റുകൾ, ആശുപത്രി, സമയപരിധി എന്നിവ ഉൾപ്പെടുത്തുക.",
    invalidDate: "30 ദിവസത്തിനുള്ളിലെ തീയതിയും സമയവും ഇന്ത്യൻ സ്റ്റാൻഡേർഡ് സമയത്തിൽ നൽകുക.",
    invalid: "ആശുപത്രി രേഖയിലെ വിവരം പരിശോധിക്കുക.", missing: "ആശുപത്രി രേഖയിൽ നിന്ന് ഈ വിവരം സ്ഥിരീകരിക്കുക.",
    conflict: "വിവരം വ്യക്തമായില്ല. ആശുപത്രി രേഖ നോക്കി ശരിയായ വിവരം സ്ഥിരീകരിക്കുക.",
    expired: "സമയപരിധി കഴിഞ്ഞു. അപേക്ഷ ഇപ്പോഴും ആവശ്യമാണോ എന്ന് ആശുപത്രിയോട് ചോദിക്കുക.",
    status: "അപേക്ഷ സൂക്ഷിച്ചു. ആശുപത്രിയുടെ സ്ഥിരീകരണം കാത്തിരിക്കുന്നു.",
    remoteConsent: "Sarvam വഴി ഈ ശബ്ദസന്ദേശം പ്രോസസ്സ് ചെയ്യാൻ എനിക്ക് അനുമതിയുണ്ട്.",
    forwardedConsent: "ഈ അപേക്ഷ അയയ്ക്കാൻ അനുമതിയുണ്ട്. ഇത് ഇപ്പോഴും പ്രസക്തമാണെന്ന് പരിശോധിച്ചിട്ടുണ്ട്.",
  },
};

const translatedComponents = {
  "en-IN": ["Packed red cells", "Platelets", "Plasma", "Whole blood", "Cryoprecipitate"],
  "hi-IN": ["पैक्ड लाल रक्त कोशिकाएँ", "प्लेटलेट", "प्लाज़्मा", "संपूर्ण रक्त", "क्रायोप्रेसिपिटेट"],
  "ml-IN": ["പാക്ക്ഡ് ചുവന്ന രക്താണുക്കൾ", "പ്ലേറ്റ്‌ലെറ്റ്", "പ്ലാസ്മ", "മുഴുവൻ രക്തം", "ക്രയോപ്രെസിപിറ്റേറ്റ്"],
};
const keys = ["red_cells", "platelets", "plasma", "whole_blood", "cryoprecipitate"];
export function componentLabel(component: string, locale: Locale) {
  return translatedComponents[locale][keys.indexOf(component)] ?? component;
}
export function issueLabel(issue: Issue, locale: Locale) {
  const words = copy[locale];
  const title = issue.field === "deadline" ? words.date : words[issue.field];
  return title + " · " + words[issue.kind];
}
export function voiceGroup(value: Draft["bloodGroup"], locale: Locale) {
  if (!value) return "";
  const local = { "en-IN": ["positive", "negative"], "hi-IN": ["पॉज़िटिव", "नेगेटिव"], "ml-IN": ["പോസിറ്റീവ്", "നെഗറ്റീവ്"] };
  return value.slice(0, -1) + " " + local[locale][value.endsWith("+") ? 0 : 1];
}
