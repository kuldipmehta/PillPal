import { LanguageCode } from './translations';

export type GuideModuleId = 'today' | 'prescriptions' | 'refills' | 'care' | 'history';

export interface GuideScene {
  id: string;
  title: string;
  caption: string;
  speech: string;
}

export interface ModuleGuide {
  title: string;
  subtitle: string;
  scenes: GuideScene[];
}

export interface GuidePlayerStrings {
  watchGuide: string;
  play: string;
  pause: string;
  replay: string;
  stepOf: string;
  soundOn: string;
  soundOff: string;
  tapHint: string;
}

export const GUIDE_PLAYER_UI: Record<string, GuidePlayerStrings> = {
  en: {
    watchGuide: 'How it works',
    play: 'Play',
    pause: 'Pause',
    replay: 'Replay',
    stepOf: 'Scene {n} of {total}',
    soundOn: 'Voice ON',
    soundOff: 'Muted',
    tapHint: 'Animated walkthrough · Tap player to pause',
  },
  hi: {
    watchGuide: 'वीडियो गाइड',
    play: 'चलाएँ',
    pause: 'रोकें',
    replay: 'फिर देखें',
    stepOf: 'दृश्य {n} / {total}',
    soundOn: 'आवाज़ चालू',
    soundOff: 'म्यूट',
    tapHint: 'एनिमेटेड गाइड · रोकने के लिए टैप करें',
  },
  gu: {
    watchGuide: 'વીડિયો ગાઇડ',
    play: 'ચલાવો',
    pause: 'રોકો',
    replay: 'ફરી જુઓ',
    stepOf: 'ભાગ {n} / {total}',
    soundOn: 'અવાજ ચાલુ',
    soundOff: 'મ્યૂટ',
    tapHint: 'એનિમેટેડ ગાઇડ · રોકવા માટે ટેપ કરો',
  },
  mr: {
    watchGuide: 'व्हिडिओ मार्गदर्शक',
    play: 'चालवा',
    pause: 'थांबवा',
    replay: 'पुन्हा पहा',
    stepOf: 'भाग {n} / {total}',
    soundOn: 'आवाज सुरू',
    soundOff: 'म्यूट',
    tapHint: 'अॅनिमेटेड मार्गदर्शक · थांबवण्यासाठी टॅप करा',
  },
  ta: {
    watchGuide: 'வீடியோ வழிகாட்டி',
    play: 'இயக்கு',
    pause: 'நிறுத்து',
    replay: 'மீண்டும் பார்',
    stepOf: 'பகுதி {n} / {total}',
    soundOn: 'குரல் இயக்கம்',
    soundOff: 'ஒலி இல்லை',
    tapHint: 'அனிமேஷன் வழிகாட்டி · நிறுத்த தட்டவும்',
  },
  bn: {
    watchGuide: 'ভিডিও গাইড',
    play: 'চালান',
    pause: 'থামান',
    replay: 'আবার দেখুন',
    stepOf: 'ধাপ {n} / {total}',
    soundOn: 'ভয়েস চালু',
    soundOff: 'মিউট',
    tapHint: 'অ্যানিমেটেড গাইড · থামাতে ট্যাপ করুন',
  },
  es: {
    watchGuide: 'Cómo funciona',
    play: 'Reproducir',
    pause: 'Pausar',
    replay: 'Repetir',
    stepOf: 'Escena {n} de {total}',
    soundOn: 'Voz ON',
    soundOff: 'Silencio',
    tapHint: 'Guía animada · Toque para pausar',
  },
  fr: {
    watchGuide: 'Comment ça marche',
    play: 'Lire',
    pause: 'Pause',
    replay: 'Revoir',
    stepOf: 'Étape {n} sur {total}',
    soundOn: 'Voix ON',
    soundOff: 'Muet',
    tapHint: 'Guide animé · Touchez pour mettre en pause',
  },
};

export const MODULE_GUIDES: Record<string, Record<GuideModuleId, ModuleGuide>> = {
  en: {
    today: {
      title: "How Today's Dashboard Works",
      subtitle: 'Track doses, meal reminders, and voice alarms in seconds',
      scenes: [
        {
          id: 'today-ring',
          title: 'Daily Ring & Slots',
          caption: 'The circular ring shows your completion rate, Taken/Due/Missed counts, and Morning, Afternoon & Night breakdown.',
          speech: 'Check your daily ring and Morning, Afternoon, and Night cards to see today’s progress at a glance.',
        },
        {
          id: 'today-act',
          title: '1-Tap Taken or Snooze',
          caption: 'When a dose is due, tap Taken to log it immediately, or tap Snooze 15m to get reminded shortly.',
          speech: 'Tap Taken right after taking your medicine, or Snooze for fifteen minutes if you need a short delay.',
        },
        {
          id: 'today-voice',
          title: 'Spoken Voice & Meal Times',
          caption: 'Tap the speaker icon to hear the tablet name spoken aloud, or adjust Breakfast, Lunch & Dinner offsets in Meal Times.',
          speech: 'Use Meal Times to set before-food or after-food offsets, and tap the speaker icon anytime to hear your medicine name aloud.',
        },
        {
          id: 'today-safe',
          title: 'Senior Mode & Safety Check',
          caption: 'Turn on Senior Mode for large high-contrast controls, and use Safety Check to catch emergencies or doctor-only dose questions.',
          speech: 'Turn on Senior Mode in Settings for large buttons, and remember PillPal always protects medical safety.',
        },
      ],
    },
    prescriptions: {
      title: 'How Adding & Scanning Works',
      subtitle: 'Turn doctor prescriptions or manual tablets into verified alarms',
      scenes: [
        {
          id: 'rx-add',
          title: 'Type or Scan Prescription',
          caption: 'Pick Add Medicine to enter tablets yourself, or choose Scan Prescription to upload a photo, PDF, or text.',
          speech: 'Choose Add Medicine to type quickly, or Scan Prescription to upload a clear photo or PDF.',
        },
        {
          id: 'rx-verify',
          title: 'Verify Side-by-Side',
          caption: 'PillPal keeps your original prescription beside extracted medicines so you can verify drug name and strength safely.',
          speech: 'Compare every extracted medicine side-by-side against the original prescription before activating.',
        },
        {
          id: 'rx-slots',
          title: 'Set Morning / Noon / Night & Food',
          caption: 'Tap Morning, Afternoon, or Night chips and select Before Food or After Food timing in one tap.',
          speech: 'Choose morning, afternoon, or night times and whether to take it before or after meals.',
        },
        {
          id: 'rx-confirm',
          title: 'Confirm to Start Alarms',
          caption: 'Tap Confirm & Activate Schedule to arm offline exact reminders on your device.',
          speech: 'Tap Confirm and Activate Schedule to start all voice reminders automatically.',
        },
      ],
    },
    refills: {
      title: 'How Refills & Doctor Visits Work',
      subtitle: 'Stay ahead of running out and keep upcoming lab tests organized',
      scenes: [
        {
          id: 'ref-stock',
          title: 'Monitor Days Left',
          caption: 'Each active medicine tracks remaining tablets and highlights red alerts when 5 days or fewer remain.',
          speech: 'Watch your medicine stock bars; PillPal warns you when five days or fewer are left.',
        },
        {
          id: 'ref-log',
          title: '1-Tap Log Refill',
          caption: 'Tap + Log Refill after purchasing a new strip or bottle to top up remaining units immediately.',
          speech: 'When you buy a new strip, tap Log Refill to add the units and reset the low-stock alert.',
        },
        {
          id: 'ref-visit',
          title: 'Add Doctor or Lab Visits',
          caption: 'Pick Doctor Visit or Lab Test from the dropdown, pick a date & time, and save tests like HbA1c.',
          speech: 'Choose Doctor Visit or Lab Test, set your date and time, and tap Add.',
        },
        {
          id: 'ref-track',
          title: 'Upcoming Timeline',
          caption: 'All upcoming clinic follow-ups and lab appointments stay neatly listed alongside refill bars.',
          speech: 'Keep every follow-up visit and lab test visible in one clean schedule.',
        },
      ],
    },
    care: {
      title: 'How Family Care Circle Works',
      subtitle: 'Share missed-dose alerts safely with explicit patient consent',
      scenes: [
        {
          id: 'care-profile',
          title: 'Switch Family Profiles',
          caption: 'Use the top pill selector to manage routines for yourself, parents, or multiple family members from one account.',
          speech: 'Use the profile switcher at the top to care for yourself or elderly parents from one login.',
        },
        {
          id: 'care-invite',
          title: 'Invite Caregiver or Viewer',
          caption: 'Tap Invite Family Member, enter their email, and choose Caregiver (alerts + edits) or Viewer (read-only).',
          speech: 'Invite a family member as a Caregiver to help manage doses, or as a Viewer for read-only updates.',
        },
        {
          id: 'care-consent',
          title: 'Toggle Explicit Consent',
          caption: 'Records stay private until the profile owner switches Consent On—and consent can be turned off anytime.',
          speech: 'Only the profile owner controls consent and can switch sharing on or off anytime.',
        },
        {
          id: 'care-audit',
          title: 'Review Audit Trail',
          caption: 'Every dose, prescription edit, and consent change appears clearly in the Recent Audit Trail.',
          speech: 'Every dose logged, medicine change, and consent update is recorded transparently in the Audit Trail.',
        },
      ],
    },
    history: {
      title: 'How Doctor Visit Report Works',
      subtitle: 'Show 30-day adherence to your doctor in one clean view',
      scenes: [
        {
          id: 'doc-kpi',
          title: '30-Day Adherence Score',
          caption: 'View overall adherence percentage, Taken/Skipped totals, and Missed dose counts immediately.',
          speech: 'Open Doctor Report before any appointment to view your thirty-day adherence score.',
        },
        {
          id: 'doc-log',
          title: 'Dose-by-Dose History',
          caption: 'Scroll the chronological table showing planned times, medicine names, and color-coded dose outcomes.',
          speech: 'Review every taken, missed, or snoozed dose clearly organized by date and time.',
        },
        {
          id: 'doc-export',
          title: 'Export CSV or Print',
          caption: 'Tap Print for a clean paper summary, or Export CSV to share or archive spreadsheets.',
          speech: 'Tap Print or Export CSV to bring a clean medicine report directly to your doctor.',
        },
        {
          id: 'doc-privacy',
          title: 'Verified Disclaimer & Control',
          caption: 'Your original prescription always remains the source of truth, and you control your account data anytime.',
          speech: 'Your prescription always stays the source of truth, and your family data stays completely under your control.',
        },
      ],
    },
  },
  hi: {
    today: {
      title: 'आज का डैशबोर्ड कैसे उपयोग करें',
      subtitle: 'दवा प्रगति, भोजन समय और आवाज़ रिमाइंडर सेकंडों में समझें',
      scenes: [
        {
          id: 'today-ring',
          title: 'दैनिक रिंग और समय भाग',
          caption: 'ऊपरी रिंग आज का प्रतिशत दिखाती है, और नीचे ली गई / बाकी / छूटी खुराक तथा सुबह-दोपहर-रात की प्रगति दिखती है।',
          speech: 'ऊपर दी गई गोल रिंग और सुबह, दोपहर, रात के कार्ड से आज की पूरी दवा प्रगति तुरंत देखें।',
        },
        {
          id: 'today-act',
          title: 'एक टैप में "ली गई" या स्नूज़',
          caption: 'समय होने पर दवा लेने के बाद "ली गई" दबाएँ, या थोड़ा रुकने के लिए "15m बाद" चुनें।',
          speech: 'दवा लेने के तुरंत बाद ली गई बटन दबाएँ, या पंद्रह मिनट बाद याद दिलाने के लिए स्नूज़ दबाएँ।',
        },
        {
          id: 'today-voice',
          title: 'बोलकर रिमाइंडर और भोजन समय',
          caption: 'दवा का नाम बोलकर सुनने के लिए स्पीकर आइकन दबाएँ, और भोजन समय में नाश्ता-दोपहर-रात का समय सेट करें।',
          speech: 'स्पीकर बटन दबाकर दवा का नाम आवाज़ में सुनें, और भोजन समय से खाने के पहले या बाद का समय सेट करें।',
        },
        {
          id: 'today-safe',
          title: 'सीनियर मोड और सुरक्षा जाँच',
          caption: 'बड़े बटन के लिए सीनियर मोड चालू करें; सुरक्षा जाँच हमेशा सुरक्षित सलाह और डॉक्टर मार्गदर्शन सुनिश्चित करती है।',
          speech: 'बुजुर्गों के लिए सीनियर मोड चालू करें, और दवा की खुराक बदलने से पहले हमेशा डॉक्टर से पूछें।',
        },
      ],
    },
    prescriptions: {
      title: 'दवा और पर्चा कैसे जोड़ें',
      subtitle: 'डॉक्टर का पर्चा स्कैन करें या मैनुअल दवा जोड़कर अलार्म शुरू करें',
      scenes: [
        {
          id: 'rx-add',
          title: 'दवा लिखें या पर्चा स्कैन करें',
          caption: 'जल्दी लिखने के लिए "दवा जोड़ें" चुनें, या फोटो / PDF से पढ़ने के लिए "पर्चा स्कैन करें" पर टैप करें।',
          speech: 'दवा खुद लिखने के लिए दवा जोड़ें चुनें, या फोटो व पीडीएफ पढ़ने के लिए पर्चा स्कैन करें चुनें।',
        },
        {
          id: 'rx-verify',
          title: 'मूल पर्चे से मिलान करें',
          caption: 'PillPal बाईं ओर मूल पर्चा और दाईं ओर निकाली गई दवाएँ दिखाता है ताकि आप नाम व मात्रा जाँच सकें।',
          speech: 'अलार्म चालू करने से पहले बाईं तरफ मूल पर्चे से हर दवा का नाम और मात्रा जरूर जाँचें।',
        },
        {
          id: 'rx-slots',
          title: 'सुबह / दोपहर / रात और भोजन चुनें',
          caption: 'सुबह, दोपहर या रात बटन चुनें और ड्रॉपडाउन से खाने से पहले या बाद सेट करें।',
          speech: 'दवा के लिए सुबह, दोपहर या रात चुनें और खाने के पहले या बाद का समय सेट करें।',
        },
        {
          id: 'rx-confirm',
          title: 'पुष्टि करके अलार्म चालू करें',
          caption: '"पुष्टि करें और शुरू करें" बटन दबाते ही फोन पर ऑफ़लाइन बोलने वाले अलार्म सेट हो जाते हैं।',
          speech: 'अंत में पुष्टि बटन दबाएँ ताकि सभी ऑफ़लाइन आवाज़ रिमाइंडर अपने आप चालू हो जाएँ।',
        },
      ],
    },
    refills: {
      title: 'रिफिल और डॉक्टर विज़िट गाइड',
      subtitle: 'दवा खत्म होने से पहले जानें और जांच व विज़िट याद रखें',
      scenes: [
        {
          id: 'ref-stock',
          title: 'बचे हुए दिन देखें',
          caption: 'हर चालू दवा का स्टॉक बार बताता है कि कितनी गोलियाँ बची हैं; 5 दिन से कम होने पर लाल चेतावनी दिखती है।',
          speech: 'हर दवा का स्टॉक बार देखें; पांच दिन से कम दवा बचने पर ऐप लाल चेतावनी दिखाता है।',
        },
        {
          id: 'ref-log',
          title: 'नया पत्ता खरीदने पर रिफिल दर्ज करें',
          caption: 'नई दवा खरीदने पर "+ रिफिल दर्ज करें" दबाकर कुल संख्या जोड़ें और अलर्ट तुरंत हरा करें।',
          speech: 'नई दवा लाने पर रिफिल दर्ज करें दबाएँ और गोलियों की संख्या तुरंत अपडेट करें।',
        },
        {
          id: 'ref-visit',
          title: 'डॉक्टर विज़िट या लैब जांच जोड़ें',
          caption: 'डॉक्टर मुलाकात या लैब जांच चुनें, तारीख व समय भरें और फॉलो-अप सेव करें।',
          speech: 'डॉक्टर मुलाकात या लैब जांच चुनकर अगली तारीख और समय सेव करें।',
        },
        {
          id: 'ref-track',
          title: 'सारी विज़िट एक साथ देखें',
          caption: 'आगामी सभी डॉक्टर अपॉइंटमेंट और ब्लड टेस्ट एक साफ सूची में दिखते हैं।',
          speech: 'आपकी सभी आने वाली जांच और डॉक्टर मुलाकात एक ही जगह दिखती हैं।',
        },
      ],
    },
    care: {
      title: 'परिवार केयर सर्कल और सहमति गाइड',
      subtitle: 'माता-पिता या परिवार के सदस्यों को सुरक्षित रूप से जोड़ें',
      scenes: [
        {
          id: 'care-profile',
          title: 'प्रोफ़ाइल बदलें',
          caption: 'ऊपर प्रोफ़ाइल पिल दबाकर एक ही खाते से अपने या माता-पिता के दवा समय-सारिणी पर जाएँ।',
          speech: 'ऊपर दिए गए प्रोफ़ाइल चयन से आप एक ही लॉगिन में माता-पिता या परिवार के अन्य लोगों को संभाल सकते हैं।',
        },
        {
          id: 'care-invite',
          title: 'परिवार सदस्य को आमंत्रित करें',
          caption: 'देखभालकर्ता (सूचनाएँ + बदलाव) या दर्शक (केवल देखने के लिए) चुनकर ईमेल से आमंत्रण भेजें।',
          speech: 'परिवार के सदस्य को देखभालकर्ता या दर्शक के रूप में ईमेल से आमंत्रित करें।',
        },
        {
          id: 'care-consent',
          title: 'सहमति स्विच से पूरा नियंत्रण',
          caption: 'जब तक स्वामी सहमति चालू नहीं करता, कोई रिकॉर्ड नहीं देख सकता; आप इसे कभी भी बंद कर सकते हैं।',
          speech: 'प्रोफ़ाइल स्वामी सहमति स्विच से डेटा साझा करना कभी भी चालू या बंद कर सकता है।',
        },
        {
          id: 'care-audit',
          title: 'हालिया गतिविधि लॉग देखें',
          caption: 'हर दवा, बदलाव और सहमति का पूरा रिकॉर्ड आइकन के साथ गतिविधि लॉग में सुरक्षित रहता है।',
          speech: 'हर दवा और सहमति बदलाव का पारदर्शी रिकॉर्ड नीचे गतिविधि लॉग में देखा जा सकता है।',
        },
      ],
    },
    history: {
      title: 'डॉक्टर विज़िट रिपोर्ट गाइड',
      subtitle: 'डॉक्टर को 30 दिन का दवा रिकॉर्ड एक क्लिक में दिखाएँ',
      scenes: [
        {
          id: 'doc-kpi',
          title: '30 दिन का नियमितता स्कोर',
          caption: 'डॉक्टर से मिलने पर पिछले 30 दिनों का प्रतिशत, ली गई व छूटी खुराक तुरंत दिखाएँ।',
          speech: 'डॉक्टर विज़िट पर पिछले तीस दिनों की दवा नियमितता का प्रतिशत एक नज़र में दिखाएँ।',
        },
        {
          id: 'doc-log',
          title: 'हर खुराक का विस्तृत लॉग',
          caption: 'हर तारीख और समय के सामने दवा का नाम और स्थिति (ली गई / छूट गई) साफ दिखती है।',
          speech: 'तारीख और समय के अनुसार हर ली गई और छूटी हुई दवा की सूची नीचे देखें।',
        },
        {
          id: 'doc-export',
          title: 'प्रिंट या CSV डाउनलोड करें',
          caption: 'डॉक्टर को देने के लिए रिपोर्ट प्रिंट करें या फोन में CSV फाइल डाउनलोड करें।',
          speech: 'रिपोर्ट को कागज़ पर प्रिंट करने या साझा करने के लिए प्रिंट या सीएसवी एक्सपोर्ट बटन दबाएँ।',
        },
        {
          id: 'doc-privacy',
          title: 'पूर्ण डेटा स्वामित्व',
          caption: 'आपका मूल पर्चा हमेशा मुख्य आधार रहता है और आपका डेटा पूरी तरह सुरक्षित है।',
          speech: 'आपका मूल पर्चा हमेशा मुख्य आधार रहता है और डेटा पूरी तरह आपके नियंत्रण में रहता है।',
        },
      ],
    },
  },
  gu: {
    today: {
      title: 'આજનું ડેશબોર્ડ કેવી રીતે વાપરવું',
      subtitle: 'દવાની પ્રગતિ, જમવાનો સમય અને અવાજવાળા અલાર્મ સરળતાથી સમજો',
      scenes: [
        {
          id: 'today-ring',
          title: 'દૈનિક રિંગ અને સમય ભાગો',
          caption: 'ગોળ રિંગ આજની ટકાવારી બતાવે છે, અને નીચે લીધેલ / બાકી / ચૂકી ગયેલ દવા તથા સવાર-બપોર-રાતની સ્થિતિ દેખાય છે.',
          speech: 'ઉપરની ગોળ રિંગ અને સવાર, બપોર, રાતના કાર્ડથી આજની દવાની પૂરી પ્રગતિ એક નજરે જુઓ.',
        },
        {
          id: 'today-act',
          title: 'એક ટેપમાં "દવા લીધી" કે સ્નૂઝ',
          caption: 'દવાનો સમય થાય ત્યારે લઈ લીધા પછી "દવા લીધી" દબાવો, અથવા થોડી વાર પછી યાદ અપાવવા "૧૫ મિનિટ" દબાવો.',
          speech: 'દવા લીધા પછી તરત દવા લીધી બટન દબાવો, અથવા પંદર મિનિટ પછી યાદ માટે સ્નૂઝ પસંદ કરો.',
        },
        {
          id: 'today-voice',
          title: 'બોલીને રિમાઇન્ડર અને ભોજન સમય',
          caption: 'દવાનું નામ અવાજમાં સાંભળવા સ્પીકર આઇકન દબાવો, અને ભોજન સમયમાંથી નાસ્તો-બપોર-રાતનો સમય ગોઠવો.',
          speech: 'સ્પીકર આઇકન દબાવી દવાનું નામ સાંભળો, અને ભોજન સમયમાં જમ્યા પહેલાં કે પછીનો સમય સેટ કરો.',
        },
        {
          id: 'today-safe',
          title: 'સીનિયર મોડ અને સુરક્ષા તપાસ',
          caption: 'મોટા અક્ષરો માટે સીનિયર મોડ ચાલુ કરો; સુરક્ષા તપાસ હંમેશા ડૉક્ટરની સલાહ મુજબ સુરક્ષિત માર્ગદર્શન આપે છે.',
          speech: 'વડીલો માટે સીનિયર મોડ ચાલુ કરો અને ડોઝ બદલતા પહેલાં હંમેશા તમારા ડૉક્ટરની સલાહ લો.',
        },
      ],
    },
    prescriptions: {
      title: 'દવા અને પ્રિસ્ક્રિપ્શન કેવી રીતે ઉમેરવું',
      subtitle: 'ફોટો સ્કેન કરો અથવા જાતે દવા લખીને અલાર્મ શરૂ કરો',
      scenes: [
        {
          id: 'rx-add',
          title: 'દવા લખો અથવા સ્કેન કરો',
          caption: 'જાતે નામ લખવા "દવા ઉમેરો" પસંદ કરો, અથવા ફોટો / PDF વાંચવા "પ્રિસ્ક્રિપ્શન સ્કેન કરો" પર ટેપ કરો.',
          speech: 'દવા જાતે લખવા દવા ઉમેરો દબાવો, અથવા ફોટો કે પીડીએફ વાંચવા પ્રિસ્ક્રિપ્શન સ્કેન કરો પસંદ કરો.',
        },
        {
          id: 'rx-verify',
          title: 'મૂળ પ્રિસ્ક્રિપ્શન સાથે સરખાવો',
          caption: 'ડાબી બાજુ મૂળ પ્રિસ્ક્રિપ્શન અને જમણી બાજુ વાંચેલી દવાઓ દેખાય છે જેથી તમે નામ અને માત્રા ચકાસી શકો.',
          speech: 'અલાર્મ ચાલુ કરતાં પહેલાં મૂળ પ્રિસ્ક્રિપ્શન સાથે દવાનું નામ અને માત્રા અચૂક તપાસો.',
        },
        {
          id: 'rx-slots',
          title: 'સવાર / બપોર / રાત અને જમવાનો સમય',
          caption: 'સવાર, બપોર કે રાત પસંદ કરો અને ડ્રોપડાઉનમાંથી જમ્યા પહેલાં કે પછીનો સમય ગોઠવો.',
          speech: 'દવા માટે સવાર, બપોર કે રાત પસંદ કરો અને જમ્યા પહેલાં કે પછીનો વિકલ્પ સેટ કરો.',
        },
        {
          id: 'rx-confirm',
          title: 'પુષ્ટિ કરીને અલાર્મ ચાલુ કરો',
          caption: '"પુષ્ટિ કરો અને ચાલુ કરો" દબાવતાં જ તમારા ફોન પર ઓફલાઇન બોલતા અલાર્મ સેટ થઈ જશે.',
          speech: 'છેલ્લે પુષ્ટિ કરો બટન દબાવો જેથી બધા ઓફલાઇન વૉઇસ રિમાઇન્ડર શરૂ થઈ જાય.',
        },
      ],
    },
    refills: {
      title: 'રિફિલ અને ડૉક્ટર મુલાકાત ગાઇડ',
      subtitle: 'દવા પૂરી થાય તે પહેલાં ચેતવણી અને લેબ ટેસ્ટ યાદ રાખો',
      scenes: [
        {
          id: 'ref-stock',
          title: 'દવા કેટલા દિવસ ચાલશે તે જુઓ',
          caption: 'દરેક ચાલુ દવાની બાકી ગોળીઓ અને દિવસની ગણતરી દેખાય છે; 5 દિવસ કે ઓછા બાકી હોય ત્યારે લાલ ચેતવણી આવે છે.',
          speech: 'દરેક દવાનો સ્ટોક બાર જુઓ; પાંચ દિવસથી ઓછી દવા બાકી હોય ત્યારે લાલ ચેતવણી દેખાશે.',
        },
        {
          id: 'ref-log',
          title: 'નવું પત્તું લાવ્યા પછી રિફિલ નોંધો',
          caption: 'નવી દવા લાવો ત્યારે "+ રિફિલ નોંધો" દબાવી જથ્થો ઉમેરો — સ્ટોક તરત અપડેટ થઈ જશે.',
          speech: 'નવી દવા ખરીદો ત્યારે રિફિલ નોંધો દબાવી નવો જથ્થો ઉમેરો.',
        },
        {
          id: 'ref-visit',
          title: 'ડૉક્ટર મુલાકાત અને લેબ ટેસ્ટ ઉમેરો',
          caption: 'ડૉક્ટર મુલાકાત અથવા લેબ ટેસ્ટ પસંદ કરી તારીખ અને સમય સેટ કરો.',
          speech: 'ડૉક્ટર મુલાકાત અથવા લેબ ટેસ્ટ પસંદ કરીને આગલી તારીખ અને સમય ઉમેરો.',
        },
        {
          id: 'ref-track',
          title: 'આગામી બધી મુલાકાત એક જગ્યાએ',
          caption: 'આવનારા બધા રિપોર્ટ અને ક્લિનિક ફોલો-અપ એક સ્વચ્છ યાદીમાં સાચવેલા રહે છે.',
          speech: 'તમારી બધી આવનારી મુલાકાત અને ટેસ્ટ એક જ જગ્યાએ સરળતાથી જોઈ શકાય છે.',
        },
      ],
    },
    care: {
      title: 'પરિવાર કેર સર્કલ અને સંમતિ ગાઇડ',
      subtitle: 'સંપૂર્ણ સંમતિ અને ગોપનીયતા સાથે પરિવારને જોડો',
      scenes: [
        {
          id: 'care-profile',
          title: 'પરિવારના સભ્યની પ્રોફાઇલ બદલો',
          caption: 'ઉપર પ્રોફાઇલ બટનથી એક જ ખાતામાંથી પોતાની અથવા માતા-પિતાની દવાની દિનચર્યા સંભાળો.',
          speech: 'ઉપરના પ્રોફાઇલ વિકલ્પથી એક જ ખાતામાંથી તમારી કે માતા-પિતાની દવાઓ સંભાળો.',
        },
        {
          id: 'care-invite',
          title: 'સંભાળ રાખનાર કે દર્શકને આમંત્રણ આપો',
          caption: 'ઇમેઇલ લખી સંભાળ રાખનાર (ફેરફાર + સૂચના) અથવા દર્શક (માત્ર જોવા માટે) તરીકે આમંત્રણ મોકલો.',
          speech: 'પરિવારના સભ્યને સંભાળ રાખનાર અથવા દર્શક તરીકે ઇમેઇલ દ્વારા આમંત્રણ મોકલો.',
        },
        {
          id: 'care-consent',
          title: 'સંમતિ સ્વિચથી સંપૂર્ણ નિયંત્રણ',
          caption: 'જ્યાં સુધી માલિક સંમતિ ચાલુ ન કરે ત્યાં સુધી કોઈ ડેટા જોઈ શકતું નથી; ગમે ત્યારે બંધ કરી શકાય છે.',
          speech: 'માત્ર પ્રોફાઇલ માલિક સંમતિ સ્વિચથી માહિતી શેર કરવાનું ચાલુ કે બંધ કરી શકે છે.',
        },
        {
          id: 'care-audit',
          title: 'પ્રવૃત્તિ નોંધ (ઓડિટ ટ્રેઇલ) જુઓ',
          caption: 'દરેક દવા લીધી, ફેરફાર અને સંમતિની વિગત આઇકન સાથે ઓડિટ નોંધમાં સચવાય છે.',
          speech: 'દરેક દવા અને સંમતિની નોંધ નીચે પ્રવૃત્તિ નોંધમાં આઇકન સાથે સાચવેલી રહે છે.',
        },
      ],
    },
    history: {
      title: 'ડૉક્ટર મુલાકાત રિપોર્ટ ગાઇડ',
      subtitle: '૩૦ દિવસની દવાની નિયમિતતા ડૉક્ટરને એક જ ક્લિકમાં બતાવો',
      scenes: [
        {
          id: 'doc-kpi',
          title: '૩૦ દિવસની નિયમિતતાની ટકાવારી',
          caption: 'ડૉક્ટર પાસે જાઓ ત્યારે છેલ્લા ૩૦ દિવસમાં કેટલી દવા લીધી અને કેટલી ચૂકી ગયા તે તરત બતાવો.',
          speech: 'ડૉક્ટર મુલાકાત વખતે છેલ્લા ત્રીસ દિવસની દવાની ટકાવારી તરત બતાવો.',
        },
        {
          id: 'doc-log',
          title: 'દરેક દવાનો સમયસર ઇતિહાસ',
          caption: 'દરેક તારીખ અને સમય મુજબ કઈ દવા લીધી કે ચૂકી ગયા તે રંગીન સ્ટેટસ સાથે દેખાય છે.',
          speech: 'તારીખ અને સમય મુજબ દરેક દવાની સ્થિતિ નીચે યાદીમાં સ્પષ્ટ દેખાય છે.',
        },
        {
          id: 'doc-export',
          title: 'પ્રિન્ટ અથવા CSV ડાઉનલોડ',
          caption: 'પ્રિન્ટ બટનથી રિપોર્ટ કાઢો અથવા CSV ફાઇલ તરીકે ડાઉનલોડ કરીને સાચવો.',
          speech: 'રિપોર્ટ પ્રિન્ટ કરવા અથવા ફાઇલ તરીકે સાચવવા પ્રિન્ટ અને એક્સપોર્ટ બટનનો ઉપયોગ કરો.',
        },
        {
          id: 'doc-privacy',
          title: 'મૂળ પ્રિસ્ક્રિપ્શન અને ડેટા સુરક્ષા',
          caption: 'મૂળ પ્રિસ્ક્રિપ્શન હંમેશા આધાર રહે છે અને તમારો ડેટા સંપૂર્ણપણે તમારા નિયંત્રણમાં રહે છે.',
          speech: 'તમારું મૂળ પ્રિસ્ક્રિપ્શન જ મુખ્ય આધાર રહે છે અને તમારો ડેટા સુરક્ષિત રહે છે.',
        },
      ],
    },
  },
};

export function getGuideUi(lang: LanguageCode): GuidePlayerStrings {
  return GUIDE_PLAYER_UI[lang] ?? GUIDE_PLAYER_UI['en'];
}

export function getModuleGuide(lang: LanguageCode, moduleId: GuideModuleId): ModuleGuide {
  return MODULE_GUIDES[lang]?.[moduleId] ?? MODULE_GUIDES['en'][moduleId];
}
