import { LanguageCode } from './translations';

export type CartoonStoryId = 'rx-confusion' | 'missed-alarm' | 'empty-stock';
export type CartoonLang = 'en' | 'gu' | 'hi';

export interface CartoonActContent {
  badge: string;
  headline: string;
  bubble: string;
  spoken: string;
  caption: string;
}

export interface CartoonStoryContent {
  id: CartoonStoryId;
  shortLabel: string;
  title: string;
  withoutApp: CartoonActContent;
  withApp: CartoonActContent;
}

export interface CartoonPlayerUi {
  kicker: string;
  withoutPill: string;
  withPill: string;
  watchListen: string;
  pause: string;
  voiceOn: string;
  voiceOff: string;
  replay: string;
  collapseBtn: string;
  expandBtn: string;
  tapVoiceHint: string;
  prevAria: string;
  nextAria: string;
  stories: CartoonStoryContent[];
}

const CARTOON_CONTENT: Record<CartoonLang, CartoonPlayerUi> = {
  en: {
    kicker: 'Why PillPal · Cartoon Story',
    withoutPill: 'Without PillPal',
    withPill: 'Solved with PillPal',
    watchListen: 'Watch & Listen',
    pause: 'Pause',
    voiceOn: 'Voice On',
    voiceOff: 'Muted',
    replay: 'Replay',
    collapseBtn: 'Hide Stories',
    expandBtn: 'Why PillPal Stories',
    tapVoiceHint: 'Tap Watch & Listen to hear cartoon narration in EN / ગુજ / हिन्दी',
    prevAria: 'Previous story',
    nextAria: 'Next story',
    stories: [
      {
        id: 'rx-confusion',
        shortLabel: '1. Prescription',
        title: 'Confusing Handwritten Prescription',
        withoutApp: {
          badge: 'Problem Without PillPal',
          headline: 'Messy "1-0-1 A/F" notes cause wrong doses',
          bubble: '"BD? Before food or after food? Which tablet at night?"',
          spoken:
            'Without PillPal, elders struggle to read messy prescriptions like one-zero-one or B D. One small guess can cause a double dose or skipped medicine.',
          caption: 'Unclear handwriting & English codes risk wrong timing or double dosing.',
        },
        withApp: {
          badge: 'Resolved With PillPal',
          headline: 'Snap Photo or Speak — Confirm in Your Language',
          bubble: '"1 tablet after breakfast & dinner. Tap Check to save!"',
          spoken:
            'With PillPal, just snap the prescription photo or speak in English, Gujarati, or Hindi. Check the clear card once, tap confirm, and your safe schedule is ready.',
          caption: 'AI Chat translates prescriptions cleanly and waits for your Check confirmation.',
        },
      },
      {
        id: 'missed-alarm',
        shortLabel: '2. Night Alarm',
        title: 'Silent Phone & Missed Night Dose',
        withoutApp: {
          badge: 'Problem Without PillPal',
          headline: 'Tiny notifications vanish while phone is on silent',
          bubble: '"Zzz... Oh no! My night BP pill was due 2 hours ago!"',
          spoken:
            'Without PillPal, phones on silent mode drop small notifications. Parents fall asleep and miss crucial night blood pressure or sugar tablets.',
          caption: 'Silent mode hides normal alerts — vital night doses get missed.',
        },
        withApp: {
          badge: 'Resolved With PillPal',
          headline: 'Full-Volume Lock-Screen Alarm + Strong Vibration',
          bubble: '"Time for Metformin! Tap Taken or Snooze."',
          spoken:
            'With PillPal, a full-screen lock-screen alarm rings at full volume with vibration—even on silent—speaking the medicine name until you tap Taken or Snooze.',
          caption: 'Bypassed silent mode wakes you cleanly with big Taken & Snooze buttons.',
        },
      },
      {
        id: 'empty-stock',
        shortLabel: '3. Refill Stock',
        title: 'Empty Strip on Sunday Night',
        withoutApp: {
          badge: 'Problem Without PillPal',
          headline: 'Last tablet gone when the pharmacy is already closed',
          bubble: '"Zero tablets left! How did the strip finish tonight?"',
          spoken:
            'Without PillPal, nobody notices the strip running low until the last pill is gone late at night and every nearby chemist is closed.',
          caption: 'Running out unexpectedly breaks daily treatment & panics the family.',
        },
        withApp: {
          badge: 'Resolved With PillPal',
          headline: 'Auto-Count Stock & Early Refill Alerts',
          bubble: '"4 days left — Refill Metformin on tomorrow\'s visit!"',
          spoken:
            'With PillPal, every Taken tap updates your tablet count and alerts the family days before running out, with a ready Doctor Visit refill list.',
          caption: '5-day advance low-stock alert keeps every medicine strip topped up.',
        },
      },
    ],
  },

  gu: {
    kicker: 'PillPal કેમ જરૂરી · કાર્ટૂન વાર્તા',
    withoutPill: 'PillPal વગર',
    withPill: 'PillPal થી ઉકેલ',
    watchListen: 'જુઓ અને સાંભળો',
    pause: 'થોભો',
    voiceOn: 'અવાજ ચાલુ',
    voiceOff: 'મ્યૂટ',
    replay: 'ફરી ચલાવો',
    collapseBtn: 'વાર્તા છુપાવો',
    expandBtn: 'PillPal કાર્ટૂન વાર્તાઓ',
    tapVoiceHint: 'EN / ગુજ / हिन्दी અવાજ સાથે સાંભળવા "જુઓ અને સાંભળો" દબાવો',
    prevAria: 'પાછલી વાર્તા',
    nextAria: 'આગલી વાર્તા',
    stories: [
      {
        id: 'rx-confusion',
        shortLabel: '૧. પ્રિસ્ક્રિપ્શન',
        title: 'ગૂંચવણભર્યું પ્રિસ્ક્રિપ્શન અને 1-0-1 કોડ',
        withoutApp: {
          badge: 'PillPal વગરની મુશ્કેલી',
          headline: 'અસ્પષ્ટ લખાણ અને 1-0-1 કોડથી ખોટી ગોળી લેવાઈ શકે',
          bubble: '"BD એટલે શું? જમ્યા પહેલાં કે પછી? રાત્રે કઈ ગોળી?"',
          spoken:
            'PillPal વગર દાદા-દાદીને ડૉક્ટરનું અસ્પષ્ટ લખાણ કે ૧-૦-૧ અને બીડી જેવા કોડ સમજાતા નથી. નાની ભૂલથી ખોટો ડોઝ લેવાઈ શકે છે.',
          caption: 'અસ્પષ્ટ લખાણ અને અંગ્રેજી કોડથી ખોટો સમય કે ડબલ ડોઝનું જોખમ રહે છે.',
        },
        withApp: {
          badge: 'PillPal થી સરળ ઉકેલ',
          headline: 'ફોટો પાડો અથવા બોલો — ગુજરાતીમાં સ્પષ્ટ સમજો',
          bubble: '"નાસ્તા પછી ૧ ગોળી, જમ્યા પછી ૧. ચેક દબાવી સેવ કરો!"',
          spoken:
            'PillPal માં પ્રિસ્ક્રિપ્શનનો ફોટો મૂકો અથવા ગુજરાતીમાં બોલો. એપ સાદી ભાષામાં બતાવશે — તમે ચેક બટનથી ખાતરી કરો એટલે સમયપત્રક તૈયાર!',
          caption: 'AI ચેટ પ્રિસ્ક્રિપ્શનનો અનુવાદ કરે છે અને તમારી ખાતરી પછી જ સ્ટોક ભરે છે.',
        },
      },
      {
        id: 'missed-alarm',
        shortLabel: '૨. રાત્રિ એલાર્મ',
        title: 'ફોન સાયલન્ટ હોવાથી રાતની દવા ચૂકી જવી',
        withoutApp: {
          badge: 'PillPal વગરની મુશ્કેલી',
          headline: 'ફોન સાયલન્ટ હોય તો નાનું નોટિફિકેશન દેખાતું નથી',
          bubble: '"અરે! રાતની બીપીની ગોળી ૨ કલાક પહેલાં લેવાની હતી!"',
          spoken:
            'PillPal વગર ફોન સાયલન્ટ પર હોય ત્યારે નાનું નોટિફિકેશન સંભળાતું નથી અને વડીલો રાતની બીપી કે સુગરની જરૂરી દવા ચૂકી જાય છે.',
          caption: 'સાયલન્ટ મોડમાં સામાન્ય એલર્ટ સંભળાતો નથી — રાતનો ડોઝ રહી જાય છે.',
        },
        withApp: {
          badge: 'PillPal થી સરળ ઉકેલ',
          headline: 'લોક-સ્ક્રીન પર ફુલ વોલ્યુમ એલાર્મ + વાઇબ્રેશન',
          bubble: '"મેટફોર્મિનનો સમય થયો છે! Taken અથવા Snooze દબાવો."',
          spoken:
            'PillPal સાયલન્ટ મોડમાં પણ ફુલ અવાજ અને વાઇબ્રેશન સાથે લોક-સ્ક્રીન પર વાગતું રહે છે અને ગુજરાતીમાં બોલે છે, જ્યાં સુધી તમે દવા લીધી તે દબાવો નહીં.',
          caption: 'સાયલન્ટ ફોનમાં પણ મોટા Taken અને Snooze બટન સાથે જગાડે છે.',
        },
      },
      {
        id: 'empty-stock',
        shortLabel: '૩. દવાનો સ્ટોક',
        title: 'રાત્રે કે રવિવારે દવાનું પત્તું ખાલી થઈ જવું',
        withoutApp: {
          badge: 'PillPal વગરની મુશ્કેલી',
          headline: 'દુકાન બંધ હોય ત્યારે ખબર પડે કે છેલ્લી ગોળી પણ પૂરી!',
          bubble: '"અરે, એકેય ગોળી નથી બચી! હવે અત્યારે ક્યાંથી લાવીએ?"',
          spoken:
            'PillPal વગર દવા ક્યારે પૂરી થવાની છે તે ખબર નથી પડતી. અચાનક રાત્રે છેલ્લી ગોળી પૂરી થઈ જાય ત્યારે પરિવાર મુશ્કેલીમાં મુકાય છે.',
          caption: 'અચાનક દવા ખૂટી જવાથી નિયમિત કોર્સ તૂટે છે અને ભાગદોડ થાય છે.',
        },
        withApp: {
          badge: 'PillPal થી સરળ ઉકેલ',
          headline: 'ઓટો સ્ટોક ગણતરી અને સમયસર રિફિલ એલર્ટ',
          bubble: '"૪ દિવસની દવા બાકી — કાલે મેડિકલથી નવું પત્તું લાવવું!"',
          spoken:
            'PillPal માં દરેક ગોળી લેતા જ સ્ટોક ઓટોમેટિક ગણાય છે અને દવા ખૂટવાના ૫ દિવસ પહેલાં જ રિફિલ એલર્ટ તથા ડૉક્ટર વિઝિટ લિસ્ટ મળી જાય છે.',
          caption: '૫ દિવસ પહેલાં સ્ટોક એલર્ટ મળવાથી દવા ક્યારેય ખાલી થતી નથી.',
        },
      },
    ],
  },

  hi: {
    kicker: 'PillPal क्यों ज़रूरी · कार्टून कहानी',
    withoutPill: 'PillPal के बिना',
    withPill: 'PillPal से समाधान',
    watchListen: 'देखें और सुनें',
    pause: 'रोकें',
    voiceOn: 'आवाज़ चालू',
    voiceOff: 'म्यूट',
    replay: 'फिर चलाएं',
    collapseBtn: 'कहानियाँ छुपाएं',
    expandBtn: 'PillPal कार्टून कहानियाँ',
    tapVoiceHint: 'EN / ગુજ / हिन्दी आवाज़ में सुनने के लिए "देखें और सुनें" दबाएं',
    prevAria: 'पिछली कहानी',
    nextAria: 'अगली कहानी',
    stories: [
      {
        id: 'rx-confusion',
        shortLabel: '1. पर्चा समझना',
        title: 'अस्पष्ट डॉक्टर का पर्चा और 1-0-1 कोड',
        withoutApp: {
          badge: 'PillPal के बिना परेशानी',
          headline: 'उलझे 1-0-1 व A/F कोड से गलत दवा खाने का डर',
          bubble: '"BD क्या है? खाने से पहले या बाद? रात को कौन-सी गोली?"',
          spoken:
            'PillPal के बिना बुज़ुर्गों को डॉक्टर की लिखावट या वन-ज़ीरो-वन और बीडी जैसे कोड समझ नहीं आते। एक छोटी चूक से गलत या डबल खुराक हो सकती है।',
          caption: 'अस्पष्ट लिखावट और अंग्रेज़ी कोड से गलत समय या डबल डोज़ का खतरा।',
        },
        withApp: {
          badge: 'PillPal से आसान हल',
          headline: 'फोटो खींचें या बोलें — अपनी भाषा में पक्का करें',
          bubble: '"नाश्ते और रात के खाने के बाद 1 गोली। चेक दबाकर सेव करें!"',
          spoken:
            'PillPal में पर्चे की फोटो डालें या हिन्दी में बोलकर बताएं। साफ अनुवाद देखकर चेक बटन से पक्का करें और सुरक्षित रूटीन तुरंत तैयार हो जाएगा।',
          caption: 'AI चैट पर्चे को सरल भाषा में बदलता है और आपकी पुष्टि के बाद स्टॉक भरता है।',
        },
      },
      {
        id: 'missed-alarm',
        shortLabel: '2. रात का अलार्म',
        title: 'फोन साइलेंट होने से रात की दवा छूट जाना',
        withoutApp: {
          badge: 'PillPal के बिना परेशानी',
          headline: 'साइलेंट फोन में छोटा नोटिफिकेशन सुनाई नहीं देता',
          bubble: '"अरे! रात की बीपी की गोली 2 घंटे पहले लेनी थी!"',
          spoken:
            'PillPal के बिना फोन साइलेंट मोड पर हो तो छोटा नोटिफिकेशन छूट जाता है और माता-पिता रात की ज़रूरी शुगर या बीपी की दवा भूल जाते हैं।',
          caption: 'साइलेंट मोड में सामान्य अलर्ट छुप जाते हैं — रात की दवा छूट जाती है।',
        },
        withApp: {
          badge: 'PillPal से आसान हल',
          headline: 'लॉक-स्क्रीन पर फुल वॉल्यूम अलार्म + तेज़ वाइब्रेशन',
          bubble: '"मेटफॉर्मिन का समय हो गया है! Taken या Snooze दबाएं।"',
          spoken:
            'PillPal साइलेंट फोन में भी फुल आवाज़ और वाइब्रेशन के साथ लॉक-स्क्रीन पर बजता व बोलता रहता है, जब तक आप ली गई या स्नूज़ न दबाएं।',
          caption: 'साइलेंट मोड पार करके बड़े Taken और Snooze बटन से समय पर जगाता है।',
        },
      },
      {
        id: 'empty-stock',
        shortLabel: '3. दवा का स्टॉक',
        title: 'रविवार रात को दवा का पत्ता खाली मिलना',
        withoutApp: {
          badge: 'PillPal के बिना परेशानी',
          headline: 'दुकान बंद होने पर पता चलता है कि आखिरी गोली खत्म',
          bubble: '"ज़रा देखो, एक भी गोली नहीं बची! अभी कहाँ से लाएं?"',
          spoken:
            'PillPal के बिना पता ही नहीं चलता कि पत्ता कब खाली हो गया। रात में आखिरी गोली खत्म होने पर पूरा परिवार परेशान हो जाता है।',
          caption: 'अचानक दवा खत्म होने से रोज़ का इलाज टूटता है और घबराहट होती है।',
        },
        withApp: {
          badge: 'PillPal से आसान हल',
          headline: 'ऑटो स्टॉक गिनती और समय से पहले रिफिल अलर्ट',
          bubble: '"4 दिन की दवा बाकी — कल की विज़िट में नया पत्ता ले आएं!"',
          spoken:
            'PillPal हर खुराक के साथ गोलियों की गिनती रखता है और खत्म होने से 5 दिन पहले ही परिवार को रिफिल अलर्ट और डॉक्टर विज़िट लिस्ट देता है।',
          caption: '5 दिन पहले लो-स्टॉक अलर्ट से दवा का पत्ता कभी खाली नहीं होता।',
        },
      },
    ],
  },
};

export function getCartoonUi(lang: LanguageCode | string): CartoonPlayerUi {
  if (lang === 'gu') return CARTOON_CONTENT.gu;
  if (lang === 'hi') return CARTOON_CONTENT.hi;
  return CARTOON_CONTENT.en;
}
