import { LanguageCode } from './translations';

export type GuideModuleId = 'today' | 'prescriptions' | 'refills' | 'care' | 'history';

export interface GuideScene {
  id: string;
  title: string;
  caption: string;
  speech: string;
}

export interface ModuleGuide {
  shortTab: string;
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

export const GUIDE_MODULE_ORDER: GuideModuleId[] = [
  'today',
  'prescriptions',
  'refills',
  'care',
  'history',
];

export const GUIDE_PLAYER_UI: Record<string, GuidePlayerStrings> = {
  en: {
    watchGuide: 'How it works',
    play: 'Play',
    pause: 'Pause',
    replay: 'Replay',
    stepOf: 'Step {n} of {total}',
    soundOn: 'Voice ON',
    soundOff: 'Muted',
    tapHint: 'Self-guided tutorial · Tap screen to pause/resume',
  },
  hi: {
    watchGuide: 'वीडियो गाइड',
    play: 'चलाएँ',
    pause: 'रोकें',
    replay: 'फिर देखें',
    stepOf: 'कदम {n} / {total}',
    soundOn: 'आवाज़ चालू',
    soundOff: 'म्यूट',
    tapHint: 'सरल वीडियो गाइड · रोकने के लिए टैप करें',
  },
  gu: {
    watchGuide: 'વીડિયો ગાઇડ',
    play: 'ચલાવો',
    pause: 'રોકો',
    replay: 'ફરી જુઓ',
    stepOf: 'પગલું {n} / {total}',
    soundOn: 'અવાજ ચાલુ',
    soundOff: 'મ્યૂટ',
    tapHint: 'સરળ વીડિયો ગાઇડ · રોકવા માટે ટેપ કરો',
  },
  mr: {
    watchGuide: 'व्हिडिओ मार्गदर्शक',
    play: 'चालवा',
    pause: 'थांबवा',
    replay: 'पुन्हा पहा',
    stepOf: 'पायरी {n} / {total}',
    soundOn: 'आवाज सुरू',
    soundOff: 'म्यूट',
    tapHint: 'सुलभ मार्गदर्शक · थांबवण्यासाठी टॅप करा',
  },
  ta: {
    watchGuide: 'வீடியோ வழிகாட்டி',
    play: 'இயக்கு',
    pause: 'நிறுத்து',
    replay: 'மீண்டும் பார்',
    stepOf: 'படி {n} / {total}',
    soundOn: 'குரல் இயக்கம்',
    soundOff: 'ஒலி இல்லை',
    tapHint: 'எளிய வழிகாட்டி · நிறுத்த தட்டவும்',
  },
  bn: {
    watchGuide: 'ভিডিও গাইড',
    play: 'চালান',
    pause: 'থামান',
    replay: 'আবার দেখুন',
    stepOf: 'ধাপ {n} / {total}',
    soundOn: 'ভয়েস চালু',
    soundOff: 'মিউট',
    tapHint: 'সহজ গাইড · থামাতে ট্যাপ করুন',
  },
  es: {
    watchGuide: 'Cómo funciona',
    play: 'Reproducir',
    pause: 'Pausar',
    replay: 'Repetir',
    stepOf: 'Paso {n} de {total}',
    soundOn: 'Voz ON',
    soundOff: 'Silencio',
    tapHint: 'Guía paso a paso · Toque para pausar',
  },
  fr: {
    watchGuide: 'Comment ça marche',
    play: 'Lire',
    pause: 'Pause',
    replay: 'Revoir',
    stepOf: 'Étape {n} sur {total}',
    soundOn: 'Voix ON',
    soundOff: 'Muet',
    tapHint: 'Guide étape par étape · Touchez pour mettre en pause',
  },
};

export const MODULE_GUIDES: Record<string, Record<GuideModuleId, ModuleGuide>> = {
  en: {
    prescriptions: {
      shortTab: 'Add & Scan Rx',
      title: 'How to Add & Scan Prescriptions',
      subtitle: 'Complete step-by-step guide so you can add any medicine on your own',
      scenes: [
        {
          id: 'rx-add',
          title: '1. Add by Form, Scan, or Voice / Chat',
          caption: 'Open the Rx tab at the bottom. Pick "Add medicine" to type, "Scan prescription" for photos, or "Add by Voice / Chat" to speak in English/Hindi/Gujarati and confirm before filling stock.',
          speech: 'Step one. Open the Rx tab at the bottom. Tap Add medicine to type details, Scan prescription for a photo or PDF, or Add by Voice and Chat to speak your medicine, confirm what PillPal heard, and fill stock.',
        },
        {
          id: 'rx-manual-form',
          title: '2. Typing a Medicine Manually',
          caption: 'Type the medicine name (e.g. Metformin), strength (500 mg), pick Tablet/Syrup, choose Morning / Afternoon / Night, and set food timing.',
          speech: 'Step two. When adding manually, type the tablet name and strength like five hundred milligram. Then tap Morning, Afternoon, or Night, pick Before or After food, and tap Save and start reminders.',
        },
        {
          id: 'rx-upload-step',
          title: '3. Scanning Photo, PDF or Text',
          caption: 'Place the printed prescription flat in bright light and upload it—or tap "Or paste prescription text" to paste WhatsApp/doctor text, then tap Extract Draft.',
          speech: 'Step three. To scan, take a flat well-lit photo or pick a PDF file. You can also expand paste prescription text to paste a message, then tap Extract Draft Schedule.',
        },
        {
          id: 'rx-verify',
          title: '4. Compare Original vs Extracted Draft',
          caption: 'Your original photo/text stays on the left, and the extracted medicine cards appear on the right so you can double-check every medicine.',
          speech: 'Step four. PillPal places your original prescription on the left side and the extracted medicines on the right so you can compare names, strengths, and quantities safely.',
        },
        {
          id: 'rx-slots',
          title: '5. Fix Missing Fields or Food Timing',
          caption: 'If a box highlights in amber ("Please check"), tap Strength, Morning/Afternoon/Night chips, or the Food dropdown to edit—changes save automatically.',
          speech: 'Step five. If any box shows Please check or a blank strength, tap directly into Strength, Morning, Afternoon, Night, or the Food dropdown to fix it. Every edit saves right away.',
        },
        {
          id: 'rx-confirm',
          title: '6. Confirm to Start Voice Alarms',
          caption: 'Drafts do not ring yet! Tap the green "Confirm & Activate Schedule" button to start offline voice alarms. Later, tap "Stop this medicine" if discontinued.',
          speech: 'Step six. Draft medicines do not ring alarms yet. Once everything matches your prescription, tap the green Confirm and Activate Schedule button to arm your phone reminders.',
        },
      ],
    },
    today: {
      shortTab: 'Today',
      title: 'How Today’s Dashboard Works',
      subtitle: 'Understand your daily ring, meal anchors, voice alarms, and safety check',
      scenes: [
        {
          id: 'today-ring',
          title: '1. Read Your Daily Ring & Slots',
          caption: 'The circular ring shows your completion percentage. Below it, see Taken, Due, Missed counts and Morning, Afternoon, Night slot progress.',
          speech: 'Step one. On the Today tab, your circular progress ring shows how much of today is complete, along with Taken, Due, Missed counts and Morning, Afternoon, and Night slot cards.',
        },
        {
          id: 'today-act',
          title: '2. Mark a Dose Taken or Snooze',
          caption: 'When a medicine is due, tap "Taken" right after swallowing it, or tap "Snooze 15m" if you want PillPal to remind you again in 15 minutes.',
          speech: 'Step two. Look at the Next Dose card when it is time. Tap Taken right after taking your tablet, or tap Snooze fifteen minutes if you are busy and want another reminder shortly.',
        },
        {
          id: 'today-voice',
          title: '3. Meal Times & Spoken Voice Readout',
          caption: 'Tap "Meal Times" to set your family Breakfast, Lunch & Dinner hours plus Before/After Food minutes. Tap any speaker icon to hear the tablet name.',
          speech: 'Step three. Tap Meal Times at the top to set your own breakfast, lunch, and dinner hours so before-food and after-food reminders adjust automatically. Tap any speaker button to hear the medicine spoken aloud.',
        },
        {
          id: 'today-alarms-perm',
          title: '4. Keep Offline Alarms Reliable',
          caption: 'Alarms work without internet! If you see a yellow battery or permission banner on Android, tap Allow / Turn on so alarms always speak on time.',
          speech: 'Step four. PillPal alarms work offline even without Wi-Fi or mobile data. On Android, if you see a yellow notification or battery banner, tap Allow so your phone never blocks a reminder.',
        },
        {
          id: 'today-safe',
          title: '5. Senior Mode & Safety Check',
          caption: 'Switch on Senior Mode in Settings (gear icon) for huge buttons. Use Question Safety Check anytime—it redirects dosing questions safely to your doctor.',
          speech: 'Step five. Open Settings at the top right to turn on Senior Mode for extra large text and one-tap voice playback. Use Question Safety Check for emergencies or doctor guidance.',
        },
      ],
    },
    refills: {
      shortTab: 'Refills & Visits',
      title: 'How Refills & Doctor Visits Work',
      subtitle: 'Never run out of tablets or miss lab tests and follow-ups',
      scenes: [
        {
          id: 'ref-stock',
          title: '1. Watch Days Remaining Bars',
          caption: 'Each active medicine calculates remaining days from your quantity and daily doses. When 5 days or fewer remain, the badge turns red.',
          speech: 'Step one. In the Refills tab, every active medicine shows how many tablets are left and a countdown bar. When five days or fewer remain, PillPal alerts you in red.',
        },
        {
          id: 'ref-log',
          title: '2. Top Up Stock in One Tap',
          caption: 'After buying a new medicine strip or bottle, tap "+ Log Refill", enter the quantity (for example 30), and the refill bar updates immediately.',
          speech: 'Step two. When you buy a new strip from the pharmacy, tap Log Refill on that medicine, type how many tablets you added, and confirm. Your days-left counter updates at once.',
        },
        {
          id: 'ref-visit',
          title: '3. Schedule Doctor Visits & Lab Tests',
          caption: 'On the right side, pick "Doctor Visit" or "Lab Test" from the dropdown, pick a date & time, type the test name (e.g. HbA1c), and tap Add.',
          speech: 'Step three. Under Follow-up Visits and Lab Tests, choose Doctor Visit or Lab Test from the dropdown, set the appointment date and time, write the title, and tap Add.',
        },
        {
          id: 'ref-track',
          title: '4. View Your Upcoming Schedule',
          caption: 'All upcoming clinic visits and blood tests appear together in clean timeline cards so nothing is forgotten before your next check-up.',
          speech: 'Step four. All your upcoming doctor follow-ups and lab tests stay cleanly listed together so the whole family knows what is coming next.',
        },
      ],
    },
    care: {
      shortTab: 'Family Circle',
      title: 'How Family Care Circle & Consent Work',
      subtitle: 'Manage parents’ profiles and share alerts strictly with consent',
      scenes: [
        {
          id: 'care-add-profile',
          title: '1. Add & Switch Family Profiles',
          caption: 'Tap the person-plus icon at the top to add a parent or family member profile, and use the top profile pill to switch between people anytime.',
          speech: 'Step one. Tap the person-plus button in the top bar to add a parent or family member, then use the top profile pill anytime to switch whose medicines you are viewing.',
        },
        {
          id: 'care-invite',
          title: '2. Invite a Caregiver or Viewer',
          caption: 'Open the Family tab, tap "Invite Family Member", enter their email, select Caregiver (missed-dose alerts + edits) or Viewer (read-only), and Send Invite.',
          speech: 'Step two. In the Family tab, tap Invite Family Member, enter their email address, choose Caregiver for alerts and edits or Viewer for read-only, and tap Send Invite.',
        },
        {
          id: 'care-consent',
          title: '3. Grant or Revoke Explicit Consent',
          caption: 'Invited relatives cannot see anything until the profile owner flips Consent Active ON. You can toggle Consent OFF anytime to revoke access instantly.',
          speech: 'Step three. Your privacy stays protected. Invited members cannot view your medicines until the owner switches Consent Active ON, and you can switch it OFF anytime.',
        },
        {
          id: 'care-audit',
          title: '4. Check the Transparent Audit Trail',
          caption: 'Scroll the Recent Audit Trail card to see clear icons showing who took a dose, edited a medicine, or changed consent and when.',
          speech: 'Step four. Check the Recent Audit Trail card on the right to see a clear timeline of every dose taken, prescription update, and consent change.',
        },
      ],
    },
    history: {
      shortTab: 'Doctor Report',
      title: 'How Doctor Visit Report Works',
      subtitle: 'Prepare a clean 30-day medicine history for your doctor in 1 tap',
      scenes: [
        {
          id: 'doc-kpi',
          title: '1. View Your 30-Day Adherence Score',
          caption: 'Open the Doctor tab at the bottom to see your overall 30-day adherence percentage alongside Taken/Skipped and Missed totals.',
          speech: 'Step one. Open the Doctor tab before your clinic visit to see your thirty-day adherence percentage along with how many doses were taken, skipped, or missed.',
        },
        {
          id: 'doc-log',
          title: '2. Review Dose-by-Dose Outcomes',
          caption: 'Below the summary cards, review the last 25 scheduled doses with date, time, medicine strength, and green/red status badges.',
          speech: 'Step two. Scroll down to show your doctor the exact chronological list of recent doses with date, time, tablet name, and Taken or Missed badges.',
        },
        {
          id: 'doc-export',
          title: '3. Export CSV or Print for Your Doctor',
          caption: 'Tap "Print" to print or save a PDF summary for your clinic visit, or tap "Export CSV" to download spreadsheet data.',
          speech: 'Step three. Tap Print at the top right to save a PDF or print paper copies for your doctor, or tap Export CSV to download your full history.',
        },
        {
          id: 'doc-privacy',
          title: '4. Prescription Safety & Full Data Control',
          caption: 'Your original prescription remains the source of truth, and you can export or permanently delete your account data anytime.',
          speech: 'Step four. Your original prescription always stays the source of truth, and your family remains in complete control of all health records.',
        },
      ],
    },
  },
  hi: {
    prescriptions: {
      shortTab: 'दवा व पर्चा',
      title: 'दवा और पर्चा कैसे जोड़ें (पूरा तरीका)',
      subtitle: 'बिना किसी की मदद के खुद दवा जोड़ना, स्कैन करना और अलार्म शुरू करना सीखें',
      scenes: [
        {
          id: 'rx-add',
          title: '1. दवा जोड़ें, स्कैन करें या बोलकर जोड़ें',
          caption: 'नीचे "पर्चा / Rx" खोलें। खुद लिखने के लिए "दवा जोड़ें", फोटो के लिए "पर्चा स्कैन करें", या हिन्दी/गुजराती/अंग्रेज़ी में बोलकर पुष्टि के बाद स्टॉक भरने के लिए "बोलकर / चैट से जोड़ें" चुनें।',
          speech: 'पहला कदम। नीचे Rx या पर्चा टैब खोलें। खुद लिखने के लिए दवा जोड़ें, फोटो के लिए पर्चा स्कैन करें, या बोलकर दवा जोड़ने के लिए वॉइस चैट चुनें और बोली गई बात की पुष्टि करके स्टॉक भरें।',
        },
        {
          id: 'rx-manual-form',
          title: '2. खुद दवा कैसे भरें (मैनुअल)',
          caption: 'दवा का नाम (जैसे Metformin), मात्रा (500 mg) लिखें, प्रकार (गोली/सिरप) चुनें, सुबह-दोपहर-रात और खाने से पहले/बाद चुनकर "सेव करें" दबाएँ।',
          speech: 'दूसरा कदम। मैनुअल फॉर्म में दवा का नाम और मात्रा जैसे पाँच सौ मिलीग्राम लिखें। फिर सुबह, दोपहर या रात चुनें, खाने के पहले या बाद चुनें और सेव करके रिमाइंडर शुरू करें।',
        },
        {
          id: 'rx-upload-step',
          title: '3. फोटो, PDF या टेक्स्ट स्कैन करें',
          caption: 'छपा हुआ पर्चा सीधी रोशनी में रखकर फोटो चुनें—या "पर्चे का टेक्स्ट चिपकाएँ" खोलकर मैसेज पेस्ट करें, फिर "ड्राफ्ट तैयार करें" दबाएँ।',
          speech: 'तीसरा कदम। स्कैन करने के लिए साफ रोशनी में पर्चे की फोटो या पीडीएफ चुनें। आप टेक्स्ट भी पेस्ट कर सकते हैं, फिर ड्राफ्ट तैयार करें बटन दबाएँ।',
        },
        {
          id: 'rx-verify',
          title: '4. मूल पर्चे से मिलान करें',
          caption: 'बाईं तरफ आपका मूल पर्चा दिखता है और दाईं तरफ पढ़ी गई दवाएँ—ताकि आप बिना गलती के हर दवा मिला सकें।',
          speech: 'चौथा कदम। स्क्रीन के बाईं तरफ आपका असली पर्चा दिखता है और दाईं तरफ ऐप द्वारा पढ़ी गई दवाएँ। दोनों को आमने-सामने मिलाकर ध्यान से जाँच लें।',
        },
        {
          id: 'rx-slots',
          title: '5. कोई कमी दिखे तो तुरंत सुधारें',
          caption: 'अगर "कृपया जाँचें" या खाली मात्रा दिखे, तो मात्रा, सुबह-दोपहर-रात या भोजन ड्रॉपडाउन पर टैप करके सही करें—हर बदलाव अपने आप सेव होता है।',
          speech: 'पाँचवाँ कदम। अगर कहीं कृपया जाँचें लिखा हो या मात्रा खाली हो, तो सीधे उस बॉक्स, सुबह-दोपहर-रात बटन या भोजन विकल्प को दबाकर सुधार लें। बदलाव तुरंत सेव हो जाते हैं।',
        },
        {
          id: 'rx-confirm',
          title: '6. पुष्टि करके अलार्म चालू करें',
          caption: 'ड्राफ्ट अवस्था में अलार्म नहीं बजते! सब सही लगने पर हरे "पुष्टि करें और चालू करें" बटन को दबाएँ। दवा बंद होने पर "यह दवा बंद करें" दबाएँ।',
          speech: 'छठा कदम। ड्राफ्ट दवाओं के अलार्म तब तक नहीं बजते जब तक आप पुष्टि नहीं करते। सब जाँचने के बाद हरा पुष्टि करें और चालू करें बटन दबाएँ ताकि फोन के अलार्म शुरू हो जाएँ।',
        },
      ],
    },
    today: {
      shortTab: 'आज',
      title: 'आज का डैशबोर्ड कैसे उपयोग करें',
      subtitle: 'दैनिक रिंग, भोजन समय, बोलने वाले अलार्म और सीनियर मोड की पूरी जानकारी',
      scenes: [
        {
          id: 'today-ring',
          title: '1. दैनिक रिंग और समय भाग समझें',
          caption: 'गोल रिंग आज की पूरी प्रगति (%) दिखाती है। नीचे ली गई, बाकी, छूटी खुराक और सुबह-दोपहर-रात का अलग हिसाब दिखता है।',
          speech: 'पहला कदम। आज टैब में गोल रिंग बताती है कि दिन की कितनी दवाएँ हो चुकी हैं। नीचे ली गई, बाकी और छूटी खुराक के साथ सुबह, दोपहर और रात का विवरण दिखता है।',
        },
        {
          id: 'today-act',
          title: '2. दवा लेने पर "ली गई" या स्नूज़ दबाएँ',
          caption: 'समय होने पर मुख्य कार्ड में दवा दिखती है। गोली लेने के बाद "ली गई" दबाएँ, या 15 मिनट बाद याद दिलाने के लिए "15m बाद" दबाएँ।',
          speech: 'दूसरा कदम। अगली खुराक वाले कार्ड में दवा का समय दिखता है। दवा लेने के तुरंत बाद ली गई बटन दबाएँ, या पंद्रह मिनट बाद याद दिलाने के लिए स्नूज़ दबाएँ।',
        },
        {
          id: 'today-voice',
          title: '3. भोजन समय और बोलकर रिमाइंडर',
          caption: 'ऊपर "भोजन समय" दबाकर अपने नाश्ते, दोपहर और रात के खाने का समय सेट करें। किसी भी स्पीकर आइकन से दवा का नाम आवाज़ में सुनें।',
          speech: 'तीसरा कदम। ऊपर भोजन समय बटन दबाकर अपना नाश्ता, दोपहर और रात के भोजन का समय सेट करें ताकि खाने से पहले और बाद की दवा सही समय पर बजे। स्पीकर बटन से दवा बोलकर सुन सकते हैं।',
        },
        {
          id: 'today-alarms-perm',
          title: '4. ऑफ़लाइन अलार्म हमेशा समय पर बजें',
          caption: 'अलार्म बिना इंटरनेट काम करते हैं। एंड्रॉइड फोन पर अगर बैटरी या नोटिफिकेशन की पीली पट्टी दिखे, तो "अनुमति दें / चालू करें" जरूर दबाएँ।',
          speech: 'चौथा कदम। पिलपाल के अलार्म बिना इंटरनेट के भी काम करते हैं। अगर फोन पर बैटरी या नोटिफिकेशन अनुमति का पीला संदेश दिखे, तो अनुमति दें बटन दबाएँ ताकि अलार्म समय पर जरूर बजे।',
        },
        {
          id: 'today-safe',
          title: '5. सीनियर मोड और सुरक्षा जाँच',
          caption: 'ऊपर सेटिंग्स (गियर आइकन) से बड़े बटन वाला सीनियर मोड चालू करें। सुरक्षा जाँच हमेशा गलत खुराक से बचाकर डॉक्टर की सलाह की ओर मोड़ती है।',
          speech: 'पाँचवाँ कदम। बड़े अक्षरों और आसान बटन के लिए सेटिंग्स में जाकर सीनियर मोड चालू करें। दवा की मात्रा बदलने जैसे सवालों के लिए हमेशा डॉक्टर से सलाह लें।',
        },
      ],
    },
    refills: {
      shortTab: 'रिफिल व विज़िट',
      title: 'रिफिल और डॉक्टर विज़िट कैसे उपयोग करें',
      subtitle: 'दवा खत्म होने से पहले जानें और जांच व विज़िट याद रखें',
      scenes: [
        {
          id: 'ref-stock',
          title: '1. बचे हुए दिन देखें',
          caption: 'हर चालू दवा का स्टॉक बार बताता है कि कितनी गोलियाँ बची हैं; 5 दिन या कम बचने पर लाल चेतावनी दिखती है।',
          speech: 'पहला कदम। रिफिल टैब में हर चालू दवा के साथ बची हुई गोलियाँ और दिनों की गिनती दिखती है। पाँच दिन से कम बचने पर ऐप लाल चेतावनी दिखाता है।',
        },
        {
          id: 'ref-log',
          title: '2. नया पत्ता लाने पर रिफिल दर्ज करें',
          caption: 'दवा खरीदने के बाद "+ रिफिल दर्ज करें" दबाएँ, खरीदी गई गोलियों की संख्या (जैसे 30) लिखें और स्टॉक तुरंत अपडेट करें।',
          speech: 'दूसरा कदम। जब भी आप दुकान से नई दवा लाएँ, रिफिल दर्ज करें बटन दबाएँ और नई गोलियों की संख्या लिखकर सेव करें।',
        },
        {
          id: 'ref-visit',
          title: '3. डॉक्टर विज़िट और लैब जांच जोड़ें',
          caption: 'दाईं ओर "डॉक्टर मुलाकात" या "लैब जांच" चुनें, तारीख व समय डालें, नाम लिखें (जैसे HbA1c) और "जोड़ें" दबाएँ।',
          speech: 'तीसरा कदम। डॉक्टर विज़िट और लैब जांच वाले हिस्से में ड्रॉपडाउन से प्रकार चुनें, तारीख और समय भरें, जांच का नाम लिखें और जोड़ें दबाएँ।',
        },
        {
          id: 'ref-track',
          title: '4. आने वाली विज़िट एक साथ देखें',
          caption: 'आपके सभी डॉक्टर फॉलो-अप और ब्लड टेस्ट एक साफ सूची में सुरक्षित रहते हैं ताकि कोई जांच न छूटे।',
          speech: 'चौथा कदम। आपकी सारी आने वाली डॉक्टर विज़िट और लैब जांच एक साथ नीचे सूची में दिखती हैं।',
        },
      ],
    },
    care: {
      shortTab: 'परिवार',
      title: 'परिवार केयर सर्कल और सहमति कैसे काम करती है',
      subtitle: 'माता-पिता की प्रोफ़ाइल जोड़ें और केवल सहमति से जानकारी साझा करें',
      scenes: [
        {
          id: 'care-add-profile',
          title: '1. परिवार प्रोफ़ाइल जोड़ें और बदलें',
          caption: 'ऊपर (+) व्यक्ति आइकन दबाकर माता-पिता या परिजन की प्रोफ़ाइल बनाएँ, और ऊपर प्रोफ़ाइल पिल से किसी भी व्यक्ति का शेड्यूल खोलें।',
          speech: 'पहला कदम। ऊपर दिए गए व्यक्ति प्लस बटन से माता-पिता या किसी अन्य सदस्य की प्रोफ़ाइल बनाएँ, और ऊपर प्रोफ़ाइल मेनू से आसानी से किसी की भी दवा देख सकते हैं।',
        },
        {
          id: 'care-invite',
          title: '2. परिवार के सदस्य को आमंत्रित करें',
          caption: 'परिवार टैब में "परिवार के सदस्य को आमंत्रित करें" दबाएँ, ईमेल लिखें, देखभालकर्ता (सूचना+बदलाव) या दर्शक चुनें और भेजें।',
          speech: 'दूसरा कदम। परिवार टैब में आमंत्रित करें बटन दबाएँ, सदस्य का ईमेल लिखें, देखभालकर्ता या दर्शक चुनें और आमंत्रण भेजें।',
        },
        {
          id: 'care-consent',
          title: '3. सहमति स्विच से पूरा नियंत्रण रखें',
          caption: 'जब तक प्रोफ़ाइल स्वामी "सहमति" स्विच चालू नहीं करता, कोई सदस्य डेटा नहीं देख सकता—आप इसे कभी भी बंद कर सकते हैं।',
          speech: 'तीसरा कदम। आपकी गोपनीयता सुरक्षित है। जब तक स्वामी सहमति स्विच चालू नहीं करता, कोई जानकारी नहीं दिखती और आप इसे कभी भी बंद कर सकते हैं।',
        },
        {
          id: 'care-audit',
          title: '4. हालिया गतिविधि लॉग देखें',
          caption: 'दाईं ओर गतिविधि लॉग में हर ली गई दवा, पर्चा बदलाव और सहमति अपडेट समय सहित साफ दिखता है।',
          speech: 'चौथा कदम। दाईं तरफ गतिविधि लॉग में हर दवा लेने, पर्चा बदलने और सहमति अपडेट का पूरा विवरण तारीख के साथ दिखता है।',
        },
      ],
    },
    history: {
      shortTab: 'डॉक्टर रिपोर्ट',
      title: 'डॉक्टर विज़िट रिपोर्ट कैसे उपयोग करें',
      subtitle: 'डॉक्टर को 30 दिन की दवा रिपोर्ट एक क्लिक में दिखाएँ या प्रिंट करें',
      scenes: [
        {
          id: 'doc-kpi',
          title: '1. 30 दिन का नियमितता स्कोर देखें',
          caption: 'नीचे "डॉक्टर" टैब खोलकर पिछले 30 दिनों का प्रतिशत, ली गई / छोड़ी गई और छूटी हुई दवाओं की संख्या देखें।',
          speech: 'पहला कदम। डॉक्टर से मिलने से पहले डॉक्टर टैब खोलें। यहाँ पिछले तीस दिनों का प्रतिशत और ली गई व छूटी दवाओं की संख्या तुरंत दिखती है।',
        },
        {
          id: 'doc-log',
          title: '2. हर खुराक का इतिहास दिखाएँ',
          caption: 'नीचे हर तारीख व समय के साथ दवा का नाम और ली गई / छूट गई स्थिति दिखती है जिसे डॉक्टर आसानी से देख सकते हैं।',
          speech: 'दूसरा कदम। नीचे हर तारीख और समय के सामने दवा का नाम और स्थिति दिखती है ताकि डॉक्टर सही इलाज तय कर सकें।',
        },
        {
          id: 'doc-export',
          title: '3. प्रिंट करें या CSV डाउनलोड करें',
          caption: 'कागज़ पर निकालने या PDF बनाने के लिए "प्रिंट" दबाएँ, या एक्सेल/डेटा फाइल के लिए "CSV डाउनलोड" दबाएँ।',
          speech: 'तीसरा कदम। डॉक्टर के लिए रिपोर्ट प्रिंट करने या पीडीएफ बनाने के लिए प्रिंट बटन दबाएँ, या फाइल डाउनलोड करने के लिए सीएसवी बटन चुनें।',
        },
        {
          id: 'doc-privacy',
          title: '4. मूल पर्चा और डेटा सुरक्षा',
          caption: 'आपका मूल पर्चा हमेशा मुख्य आधार रहता है और आप नीचे से अपना डेटा व खाता कभी भी हटा सकते हैं।',
          speech: 'चौथा कदम। आपका मूल पर्चा हमेशा मुख्य आधार रहता है और आपका डेटा पूरी तरह आपके नियंत्रण में है।',
        },
      ],
    },
  },
  gu: {
    prescriptions: {
      shortTab: 'દવા અને સ્કેન',
      title: 'દવા અને પ્રિસ્ક્રિપ્શન કેવી રીતે ઉમેરવું (સંપૂર્ણ રીત)',
      subtitle: 'કોઈની પણ મદદ વગર જાતે દવા લખતાં, ફોટો સ્કેન કરતાં અને અલાર્મ ચાલુ કરતાં શીખો',
      scenes: [
        {
          id: 'rx-add',
          title: '1. ફોર્મ, સ્કેન અથવા વૉઇસ / ચૅટથી ઉમેરો',
          caption: 'નીચે "દવા / Rx" ખોલો. જાતે લખવા "દવા ઉમેરો", ફોટો માટે "પ્રિસ્ક્રિપ્શન સ્કેન કરો", અથવા ગુજરાતી/હિન્દી/અંગ્રેજીમાં બોલી ખાતરી કર્યા પછી સ્ટોક ભરવા "બોલીને / ચૅટથી ઉમેરો" પસંદ કરો.',
          speech: 'પગલું એક. નીચે દવા અથવા Rx ટેબ ખોલો. જાતે લખવા દવા ઉમેરો, ફોટો માટે પ્રિસ્ક્રિપ્શન સ્કેન કરો, અથવા બોલીને ઉમેરવા વૉઇસ ચૅટ પસંદ કરી અવાજની ખાતરી પછી સ્ટોક ભરો.',
        },
        {
          id: 'rx-manual-form',
          title: '2. જાતે દવા કેવી રીતે લખવી (મેન્યુઅલ)',
          caption: 'દવાનું નામ (જેમ કે Metformin), માત્રા (500 mg), પ્રકાર (ગોળી/સીરપ) લખો, સવાર-બપોર-રાત અને જમ્યા પહેલાં/પછી પસંદ કરી "સેવ કરો" દબાવો.',
          speech: 'પગલું બે. મેન્યુઅલ ફોર્મમાં દવાનું નામ અને માત્રા જેમ કે પાંચસો મિલીગ્રામ લખો. પછી સવાર, બપોર કે રાત પસંદ કરો, જમ્યા પહેલાં કે પછી પસંદ કરો અને સેવ કરીને રિમાઇન્ડર શરૂ કરો.',
        },
        {
          id: 'rx-upload-step',
          title: '3. ફોટો, PDF કે લખાણ સ્કેન કરો',
          caption: 'છાપેલું પ્રિસ્ક્રિપ્શન સપાટ અને સારા પ્રકાશમાં મૂકી ફોટો અપલોડ કરો — અથવા "લખાણ પેસ્ટ કરો" ખોલી મેસેજ પેસ્ટ કરી "ડ્રાફ્ટ તૈયાર કરો" દબાવો.',
          speech: 'પગલું ત્રણ. સ્કેન કરવા માટે સારા પ્રકાશમાં પ્રિસ્ક્રિપ્શનનો ફોટો કે પીડીએફ પસંદ કરો. તમે લખાણ પણ પેસ્ટ કરી શકો છો, પછી ડ્રાફ્ટ તૈયાર કરો દબાવો.',
        },
        {
          id: 'rx-verify',
          title: '4. મૂળ પ્રિસ્ક્રિપ્શન સાથે સરખાવો',
          caption: 'ડાબી બાજુ તમારું મૂળ પ્રિસ્ક્રિપ્શન રહે છે અને જમણી બાજુ વાંચેલી દવાઓ આવે છે — જેથી નામ અને માત્રાની ચોકસાઈ કરી શકાય.',
          speech: 'પગલું ચાર. સ્ક્રીનની ડાબી બાજુ તમારું મૂળ પ્રિસ્ક્રિપ્શન દેખાય છે અને જમણી બાજુ વાંચેલી દવાઓ. બંને બાજુ સરખાવીને દવાનું નામ અને માત્રા ચકાસી લો.',
        },
        {
          id: 'rx-slots',
          title: '5. કંઈ અધૂરું હોય તો તરત સુધારો',
          caption: 'જો પીળા રંગમાં "કૃપા કરી તપાસો" દેખાય અથવા માત્રા ખાલી હોય, તો માત્રા, સવાર-બપોર-રાત કે જમવાના વિકલ્પ પર ટેપ કરીને સુધારો — ફેરફાર તરત સેવ થાય છે.',
          speech: 'પગલું પાંચ. જો ક્યાંય કૃપા કરી તપાસો દેખાય કે માત્રા ખાલી હોય, તો તે બોક્સ, સવાર-બપોર-રાત બટન અથવા જમવાના ડ્રોપડાઉન પર ટેપ કરીને સુધારો. દરેક ફેરફાર તરત સેવ થઈ જાય છે.',
        },
        {
          id: 'rx-confirm',
          title: '6. પુષ્ટિ કરીને અલાર્મ ચાલુ કરો',
          caption: 'ડ્રાફ્ટ સ્થિતિમાં અલાર્મ વાગતા નથી! બધું બરાબર હોય ત્યારે લીલું "પુષ્ટિ કરો અને ચાલુ કરો" બટન દબાવો. દવા બંધ થાય ત્યારે "આ દવા બંધ કરો" દબાવો.',
          speech: 'પગલું છ. ડ્રાફ્ટ દવાના અલાર્મ જ્યાં સુધી પુષ્ટિ ન કરો ત્યાં સુધી વાગતા નથી. બધું ચકાસ્યા પછી લીલું પુષ્ટિ કરો અને ચાલુ કરો બટન દબાવો એટલે ફોનના અલાર્મ શરૂ થઈ જશે.',
        },
      ],
    },
    today: {
      shortTab: 'આજ',
      title: 'આજનું ડેશબોર્ડ કેવી રીતે વાપરવું',
      subtitle: 'દૈનિક રિંગ, જમવાનો સમય, બોલતા અલાર્મ અને સીનિયર મોડની સરળ સમજ',
      scenes: [
        {
          id: 'today-ring',
          title: '1. દૈનિક રિંગ અને સમય ભાગ સમજો',
          caption: 'ગોળ રિંગ આજની ટકાવારી બતાવે છે. તેની સાથે લીધેલ / બાકી / ચૂકી ગયેલ દવાઓ અને સવાર, બપોર, રાતની પ્રગતિ દેખાય છે.',
          speech: 'પગલું એક. આજ ટેબમાં ગોળ રિંગ આજની પૂરી પ્રગતિ બતાવે છે. સાથે લીધેલ, બાકી અને ચૂકી ગયેલ ગણતરી તેમજ સવાર, બપોર અને રાતના ભાગ દેખાય છે.',
        },
        {
          id: 'today-act',
          title: '2. દવા લીધા પછી "દવા લીધી" કે સ્નૂઝ દબાવો',
          caption: 'સમય થાય ત્યારે મુખ્ય કાર્ડમાં દવા દેખાય છે. દવા લીધા પછી "દવા લીધી" દબાવો, અથવા ૧૫ મિનિટ પછી યાદ માટે "૧૫ મિનિટ" પસંદ કરો.',
          speech: 'પગલું બે. આગળની દવા કાર્ડમાં સમય થાય ત્યારે દવા દેખાય છે. દવા લઈ લીધા પછી તરત દવા લીધી દબાવો, અથવા પંદર મિનિટ પછી યાદ અપાવવા સ્નૂઝ દબાવો.',
        },
        {
          id: 'today-voice',
          title: '3. ભોજન સમય અને બોલીને રિમાઇન્ડર',
          caption: 'ઉપર "ભોજન સમય" દબાવી તમારા નાસ્તા, બપોર અને રાત્રિભોજનનો સમય સેટ કરો. કોઈપણ સ્પીકર આઇકનથી દવાનું નામ અવાજમાં સાંભળો.',
          speech: 'પગલું ત્રણ. ઉપર ભોજન સમય દબાવી તમારો નાસ્તો, બપોર અને રાતના જમવાનો સમય ગોઠવો જેથી જમ્યા પહેલાં અને પછીના અલાર્મ સાચા સમયે વાગે. સ્પીકર બટનથી દવાનું નામ સાંભળી શકાય છે.',
        },
        {
          id: 'today-alarms-perm',
          title: '4. ઓફલાઇન અલાર્મ સમયસર વાગે તે ખાતરી કરો',
          caption: 'અલાર્મ ઇન્ટરનેટ વગર પણ વાગે છે. એન્ડ્રોઇડ ફોનમાં પીળી બેટરી કે નોટિફિકેશન પટ્ટી દેખાય તો "મંજૂરી આપો / ચાલુ કરો" જરૂર દબાવો.',
          speech: 'પગલું ચાર. પિલપાલના અલાર્મ ઇન્ટરનેટ વગર પણ કામ કરે છે. જો ફોનમાં પીળી ચેતવણી દેખાય તો મંજૂરી આપો દબાવો જેથી અલાર્મ સમયસર જરૂર વાગે.',
        },
        {
          id: 'today-safe',
          title: '5. સીનિયર મોડ અને સુરક્ષા તપાસ',
          caption: 'ઉપર સેટિંગ્સ (ગિયર આઇકન) માંથી મોટા બટનવાળો સીનિયર મોડ ચાલુ કરો. સુરક્ષા તપાસ હંમેશા ડૉક્ટરની સલાહ મુજબ સુરક્ષિત માર્ગદર્શન આપે છે.',
          speech: 'પગલું પાંચ. મોટા અક્ષરો અને સરળ બટન માટે સેટિંગ્સમાં જઈને સીનિયર મોડ ચાલુ કરો. ડોઝ બદલવા જેવા પ્રશ્નો માટે હંમેશા તમારા ડૉક્ટરની સલાહ લો.',
        },
      ],
    },
    refills: {
      shortTab: 'રિફિલ અને મુલાકાત',
      title: 'રિફિલ અને ડૉક્ટર મુલાકાત કેવી રીતે વાપરવું',
      subtitle: 'દવા પૂરી થાય તે પહેલાં ચેતવણી અને લેબ ટેસ્ટ યાદ રાખો',
      scenes: [
        {
          id: 'ref-stock',
          title: '1. દવા કેટલા દિવસ ચાલશે તે જુઓ',
          caption: 'દરેક ચાલુ દવાનો સ્ટોક બાર બાકી ગોળીઓ અને દિવસ બતાવે છે; 5 દિવસ કે ઓછા બાકી હોય ત્યારે લાલ ચેતવણી આવે છે.',
          speech: 'પગલું એક. રિફિલ ટેબમાં દરેક ચાલુ દવાની બાકી ગોળીઓ અને દિવસની ગણતરી દેખાય છે. પાંચ દિવસ કે ઓછા બાકી હોય ત્યારે લાલ ચેતવણી દેખાય છે.',
        },
        {
          id: 'ref-log',
          title: '2. નવું પત્તું લાવો ત્યારે રિફિલ નોંધો',
          caption: 'નવી દવા ખરીદો ત્યારે "+ રિફિલ નોંધો" દબાવી નવી ગોળીઓની સંખ્યા (જેમ કે 30) લખો — સ્ટોક તરત વધી જશે.',
          speech: 'પગલું બે. મેડિકલ સ્ટોરથી નવી દવા લાવો ત્યારે રિફિલ નોંધો દબાવો, નવી સંખ્યા લખો અને સેવ કરો. સ્ટોક તરત અપડેટ થઈ જશે.',
        },
        {
          id: 'ref-visit',
          title: '3. ડૉક્ટર મુલાકાત અને લેબ ટેસ્ટ ઉમેરો',
          caption: 'જમણી બાજુ "ડૉક્ટર મુલાકાત" કે "લેબ ટેસ્ટ" પસંદ કરો, તારીખ અને સમય નાખો, નામ લખો (જેમ કે HbA1c) અને "ઉમેરો" દબાવો.',
          speech: 'પગલું ત્રણ. ડૉક્ટર મુલાકાત અને લેબ ટેસ્ટ વિભાગમાં પ્રકાર પસંદ કરો, તારીખ અને સમય સેટ કરો, વિગત લખો અને ઉમેરો દબાવો.',
        },
        {
          id: 'ref-track',
          title: '4. આગામી બધી મુલાકાત એક જગ્યાએ જુઓ',
          caption: 'બધા ક્લિનિક ફોલો-અપ અને લોહીના રિપોર્ટ એક સ્વચ્છ યાદીમાં સાચવેલા રહે છે જેથી કંઈ ભૂલાય નહીં.',
          speech: 'પગલું ચાર. તમારી બધી આવનારી મુલાકાત અને ટેસ્ટ નીચે એક સ્વચ્છ યાદીમાં સચવાયેલી રહે છે.',
        },
      ],
    },
    care: {
      shortTab: 'પરિવાર',
      title: 'પરિવાર કેર સર્કલ અને સંમતિ કેવી રીતે વાપરવું',
      subtitle: 'માતા-પિતાની પ્રોફાઇલ ઉમેરો અને પૂરી સંમતિથી માહિતી શેર કરો',
      scenes: [
        {
          id: 'care-add-profile',
          title: '1. પરિવાર પ્રોફાઇલ ઉમેરો અને બદલો',
          caption: 'ઉપર (+) વ્યક્તિ બટનથી માતા-પિતા કે સભ્યની પ્રોફાઇલ ઉમેરો, અને ઉપર પ્રોફાઇલ પિલથી કોઈની પણ દવા સરળતાથી જુઓ.',
          speech: 'પગલું એક. ઉપર વ્યક્તિ પ્લસ બટન દબાવી માતા-પિતા કે પરિવારના સભ્યની પ્રોફાઇલ ઉમેરો, અને ઉપરના પ્રોફાઇલ વિકલ્પથી ગમે ત્યારે બદલી શકો છો.',
        },
        {
          id: 'care-invite',
          title: '2. પરિવારના સભ્યને આમંત્રણ આપો',
          caption: 'પરિવાર ટેબમાં "પરિવારના સભ્યને આમંત્રણ આપો" દબાવી ઇમેઇલ લખો, સંભાળ રાખનાર કે દર્શક પસંદ કરો અને આમંત્રણ મોકલો.',
          speech: 'પગલું બે. પરિવાર ટેબમાં આમંત્રણ આપો બટન દબાવી સભ્યનો ઇમેઇલ લખો, સંભાળ રાખનાર કે દર્શક પસંદ કરો અને આમંત્રણ મોકલો.',
        },
        {
          id: 'care-consent',
          title: '3. સંમતિ સ્વિચથી સંપૂર્ણ નિયંત્રણ રાખો',
          caption: 'જ્યાં સુધી માલિક સંમતિ સ્વિચ ચાલુ ન કરે ત્યાં સુધી કોઈ માહિતી દેખાતી નથી — તમે ગમે ત્યારે બંધ પણ કરી શકો છો.',
          speech: 'પગલું ત્રણ. તમારી ગોપનીયતા સુરક્ષિત રહે છે. જ્યાં સુધી માલિક સંમતિ ચાલુ ન કરે ત્યાં સુધી કોઈ ડેટા જોઈ શકતું નથી, અને ગમે ત્યારે બંધ કરી શકાય છે.',
        },
        {
          id: 'care-audit',
          title: '4. તાજેતરની પ્રવૃત્તિ નોંધ જુઓ',
          caption: 'જમણી બાજુની પ્રવૃત્તિ નોંધમાં દરેક દવા લીધી, પ્રિસ્ક્રિપ્શન ફેરફાર અને સંમતિની વિગત સમય સાથે દેખાય છે.',
          speech: 'પગલું ચાર. જમણી બાજુ પ્રવૃત્તિ નોંધમાં દરેક દવા અને સંમતિના ફેરફારની નોંધ સમય સાથે સ્પષ્ટ દેખાય છે.',
        },
      ],
    },
    history: {
      shortTab: 'ડૉક્ટર રિપોર્ટ',
      title: 'ડૉક્ટર મુલાકાત રિપોર્ટ કેવી રીતે વાપરવો',
      subtitle: '૩૦ દિવસની દવાની નિયમિતતા ડૉક્ટરને એક જ ક્લિકમાં બતાવો',
      scenes: [
        {
          id: 'doc-kpi',
          title: '1. ૩૦ દિવસની નિયમિતતાની ટકાવારી જુઓ',
          caption: 'નીચે "ડૉક્ટર" ટેબ ખોલી છેલ્લા ૩૦ દિવસમાં કેટલી દવા લીધી અને કેટલી ચૂકી ગયા તે તરત જુઓ.',
          speech: 'પગલું એક. ડૉક્ટર પાસે જાઓ ત્યારે નીચે ડૉક્ટર ટેબ ખોલો. અહીં છેલ્લા ત્રીસ દિવસની ટકાવારી અને લીધેલ કે ચૂકી ગયેલ દવાઓની ગણતરી દેખાય છે.',
        },
        {
          id: 'doc-log',
          title: '2. દરેક દવાનો સમયસર ઇતિહાસ બતાવો',
          caption: 'નીચે દરેક તારીખ અને સમય મુજબ દવાનું નામ અને લીધી / ચૂકી ગયા સ્ટેટસ ડૉક્ટરને સ્પષ્ટ બતાવી શકાય છે.',
          speech: 'પગલું બે. નીચે તારીખ અને સમય સાથે દરેક દવાની સ્થિતિ દેખાય છે જેથી ડૉક્ટર યોગ્ય સારવાર નક્કી કરી શકે.',
        },
        {
          id: 'doc-export',
          title: '3. પ્રિન્ટ કરો અથવા CSV ડાઉનલોડ કરો',
          caption: 'કાગળ પર પ્રિન્ટ કાઢવા કે PDF બનાવવા "પ્રિન્ટ" દબાવો, અથવા ફાઇલ સાચવવા "CSV ડાઉનલોડ" દબાવો.',
          speech: 'પગલું ત્રણ. રિપોર્ટ પ્રિન્ટ કરવા કે પીડીએફ સેવ કરવા પ્રિન્ટ બટન દબાવો, અથવા ફાઇલ માટે સીએસવી ડાઉનલોડ કરો.',
        },
        {
          id: 'doc-privacy',
          title: '4. મૂળ પ્રિસ્ક્રિપ્શન અને ડેટા સુરક્ષા',
          caption: 'મૂળ પ્રિસ્ક્રિપ્શન જ મુખ્ય આધાર રહે છે અને તમે નીચેથી તમારો ડેટા ગમે ત્યારે સંભાળી કે કાઢી શકો છો.',
          speech: 'પગલું ચાર. તમારું મૂળ પ્રિસ્ક્રિપ્શન હંમેશા મુખ્ય આધાર રહે છે અને તમારો ડેટા સંપૂર્ણપણે તમારા નિયંત્રણમાં રહે છે.',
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
