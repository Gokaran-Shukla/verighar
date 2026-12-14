// English is written in the HTML; Hindi is swapped in for elements marked data-i18n="key".
// Missing keys simply keep the English text, so a gap in the dictionary can never blank the page.

import { readJSON, writeJSON } from './storage.js';

export const HI = {
  'a11y.skip': 'सीधे मुख्य भाग पर जाएँ',
  'nav.buy': 'ख़रीदें',
  'nav.rent': 'किराया',
  'nav.sell': 'बेचें',
  'nav.verify': 'हम कैसे जाँचते हैं',
  'nav.saved': 'सेव किए',
  'cta.post': 'प्रॉपर्टी डालें — मुफ़्त',
  'cta.postShort': 'प्रॉपर्टी डालें',
  'tab.home': 'होम',
  'tab.search': 'खोजें',
  'tab.post': 'डालें',
  'tab.saved': 'सेव',
  'tab.verify': 'भरोसा',
  'hero.eyebrow': 'लखनऊ का वेरिफ़ाइड प्रॉपर्टी प्लेटफ़ॉर्म',
  'hero.title1': 'हर घर वेरिफ़ाइड',
  'hero.title2': 'हर इंसान असली',
  'hero.sub': 'लखनऊ में घर ख़रीदें, बेचें या किराये पर लें — उन मालिकों से जिनकी आईडी और प्रॉपर्टी के काग़ज़ हमने जाँचे हैं। न फ़र्ज़ी लिस्टिंग, न फ़र्ज़ी ब्रोकर, न एडवांस के नाम पर ठगी।',
  'search.rent': 'किराया',
  'search.buy': 'ख़रीदें',
  'search.locality': 'इलाक़ा',
  'search.type': 'प्रॉपर्टी का प्रकार',
  'search.budget': 'बजट',
  'search.button': 'वेरिफ़ाइड घर खोजें',
  'search.popular': 'लोकप्रिय:',
  'home.verifyTitle': 'VeriGhar हर लिस्टिंग कैसे जाँचता है',
  'home.verifyLead': 'धोखेबाज़ और आपके बीच चार जाँचें खड़ी हैं। पहली तीन पास होने के बाद ही लिस्टिंग लाइव होती है।',
  'home.listingsTitle': 'लखनऊ के वेरिफ़ाइड घर',
  'home.listingsLead': 'नीचे की हर लिस्टिंग ने कम से कम Verified Owner जाँच पास की है।',
  'home.seeAll': 'सभी लिस्टिंग देखें →',
  'home.ownersTitle': 'लखनऊ में प्रॉपर्टी है?',
  'home.ownersLead': 'लगभग 10 मिनट में मुफ़्त लिस्ट करें। वेरिफ़ाइड लिस्टिंग पर सिर्फ़ गंभीर ग्राहक आते हैं।',
  'safety.title': 'VeriGhar के बाहर कभी टोकन मनी न दें।',
  'safety.text': 'अगर कोई विज़िट से पहले UPI या कैश माँगे, तो एक टैप में रिपोर्ट करें। एस्क्रो आपका एडवांस सुरक्षित रखता है।',
  'footer.tagline': 'हर घर वेरिफ़ाइड। असली मालिकों, ख़रीदारों और किरायेदारों के लिए लखनऊ का प्रॉपर्टी प्लेटफ़ॉर्म।',
  'footer.explore': 'देखें',
  'footer.trust': 'भरोसा और सुरक्षा',
  'footer.safety': 'सुरक्षा और एस्क्रो',
  'footer.report': 'धोखाधड़ी रिपोर्ट करें',
  'footer.legal': 'क़ानूनी',
  'footer.privacy': 'प्राइवेसी पॉलिसी',
  'footer.terms': 'उपयोग की शर्तें',
  'footer.grievance': 'शिकायत अधिकारी',
  'footer.disclaimer': 'बैज बताते हैं कि हमने क्या जाँचा; ये क़ानूनी मालिकाना हक़ की गारंटी नहीं हैं।'
};

const KEY = 'vg.lang.v1';

export function getLang() {
  const v = readJSON(KEY, 'en');
  return v === 'hi' ? 'hi' : 'en';
}

const original = new WeakMap();

export function applyLang(lang, root = document) {
  const els = root.querySelectorAll('[data-i18n]');
  els.forEach((el) => {
    if (!original.has(el)) original.set(el, el.textContent);
    const key = el.getAttribute('data-i18n');
    const text = lang === 'hi' && HI[key] ? HI[key] : original.get(el);
    if (el.textContent !== text) el.textContent = text;
  });
  document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
  document.querySelectorAll('[data-lang-toggle]').forEach((btn) => {
    btn.textContent = lang === 'hi' ? 'English' : 'हिंदी';
    btn.setAttribute('aria-label', lang === 'hi' ? 'Switch language to English' : 'Switch language to Hindi');
    btn.setAttribute('lang', lang === 'hi' ? 'en' : 'hi');
  });
}

export function setLang(lang) {
  writeJSON(KEY, lang === 'hi' ? 'hi' : 'en');
  applyLang(lang);
}
