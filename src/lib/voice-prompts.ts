import type { Locale } from "./copy";
import type { Draft } from "./domain";

export const voicePrompts: Record<Locale, Record<keyof Draft | "ready", string>> = {
  "en-IN": {
    bloodGroup: "What blood group is on the hospital requisition? Include positive or negative.",
    component: "Which blood component does the requisition specify?",
    units: "How many units are needed?",
    hospitalId: "Which hospital is treating the patient? Say the hospital name and city.",
    deadline: "When does the hospital need it? Say the date and exact time in Indian Standard Time.",
    ready: "I have the required details. Please check them against the requisition before confirming.",
  },
  "hi-IN": {
    bloodGroup: "अस्पताल की पर्ची पर कौन सा रक्त समूह है? पॉज़िटिव या नेगेटिव भी बताइए।",
    component: "पर्ची पर कौन सा रक्त घटक लिखा है?",
    units: "कितनी यूनिट चाहिए?",
    hospitalId: "मरीज़ का इलाज किस अस्पताल में हो रहा है? अस्पताल का नाम और शहर बताइए।",
    deadline: "अस्पताल को इसकी कब ज़रूरत है? भारतीय समय के अनुसार तारीख और सही समय बताइए।",
    ready: "सभी ज़रूरी विवरण मिल गए हैं। पुष्टि से पहले इन्हें अस्पताल की पर्ची से मिलाइए।",
  },
  "ml-IN": {
    bloodGroup: "ആശുപത്രി രേഖയിൽ ഏത് രക്തഗ്രൂപ്പാണ്? പോസിറ്റീവ് ആണോ നെഗറ്റീവ് ആണോ എന്നും പറയുക.",
    component: "ആശുപത്രി രേഖയിൽ ആവശ്യപ്പെട്ടിരിക്കുന്ന രക്തഘടകം ഏതാണ്?",
    units: "എത്ര യൂണിറ്റ് വേണം?",
    hospitalId: "രോഗി ചികിത്സ തേടുന്ന ആശുപത്രി ഏതാണ്? ആശുപത്രിയുടെ പേരും നഗരവും പറയുക.",
    deadline: "ആശുപത്രിക്ക് ഇത് എപ്പോഴാണ് വേണ്ടത്? ഇന്ത്യൻ സമയം അനുസരിച്ചുള്ള തീയതിയും കൃത്യമായ സമയവും പറയുക.",
    ready: "ആവശ്യമായ വിവരങ്ങൾ ലഭിച്ചു. സ്ഥിരീകരിക്കും മുമ്പ് ആശുപത്രി രേഖയുമായി ഒത്തുനോക്കുക.",
  },
};
