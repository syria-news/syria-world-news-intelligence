const Parser = require('rss-parser');
const crypto = require('crypto');
const { arabicFields, needsArabic } = require('./_lib/arabic-translation');
const parser = new Parser({
  timeout: 4500,
  headers: { 'User-Agent': 'SyriaNewsIntelligence/1.0 (+news monitoring)' }
});

// Bound concurrent upstream requests to avoid RSS-provider throttling.
let activeFeedRequests = 0;
const feedRequestQueue = [];
async function parseFeed(url) {
  if (activeFeedRequests >= 15) await new Promise(resolve => feedRequestQueue.push(resolve));
  activeFeedRequests++;
  try { return await parser.parseURL(url); }
  finally { activeFeedRequests--; const next = feedRequestQueue.shift(); if (next) next(); }
}

const WATCHLIST = [
  { id: 'syria', name: 'سوريا', query: 'سوريا OR دمشق OR حلب OR إدلب OR الحسكة' },
  { id: 'turkey', name: 'تركيا', query: '(تركيا OR أنقرة OR إسطنبول) AND (سياسة OR سوريا OR خارجية)' },
  { id: 'usa', name: 'الولايات المتحدة', query: '(الولايات المتحدة OR واشنطن OR البيت الأبيض) AND (سوريا OR الشرق الأوسط)' },
  { id: 'russia', name: 'روسيا', query: '(روسيا OR موسكو) AND (سوريا OR أوكرانيا OR الخارجية)' },
  { id: 'un', name: 'الأمم المتحدة', query: 'الأمم المتحدة OR مجلس الأمن OR الأمم المتحدة سوريا' },
  { id: 'iran', name: 'إيران', query: '(إيران OR طهران) AND (سوريا OR إسرائيل OR المنطقة)' },
  { id: 'israel', name: 'إسرائيل', query: '(إسرائيل OR تل أبيب) AND (سوريا OR لبنان OR إيران)' },
  { id: 'lebanon', name: 'لبنان', query: '(لبنان OR بيروت) AND (سياسة OR أمن OR إسرائيل)' },
  { id: 'arab', name: 'عربي وإقليمي', query: '(الشرق الأوسط OR الخليج OR السعودية OR الإمارات OR قطر OR الكويت OR البحرين OR عُمان OR الأردن OR عمّان OR العراق OR بغداد OR فلسطين OR غزة OR لبنان OR بيروت OR مصر OR القاهرة OR اليمن OR السودان OR ليبيا OR تونس OR الجزائر OR المغرب)' },
  { id: 'europe', name: 'أوروبا', query: '(أوروبا OR الاتحاد الأوروبي OR بروكسل OR فرنسا OR ألمانيا OR بريطانيا OR إيطاليا OR إسبانيا) AND (سياسة OR اقتصاد OR أمن OR دبلوماسية OR سوريا)' },
  { id: 'international', name: 'دولي', query: '(أوكرانيا OR الصين OR أوروبا OR الولايات المتحدة OR الأمم المتحدة OR العالم) AND (سياسة OR حرب OR اقتصاد OR دبلوماسية)' }
];

const ECONOMIC_WATCHLIST = [
  { id: 'syria', name: 'سوريا', query: '(اقتصاد سوريا OR الاقتصاد السوري OR الليرة السورية OR سعر صرف الليرة OR مصرف سورية المركزي OR البنك المركزي السوري OR الموازنة السورية OR الاستثمار في سوريا OR التجارة السورية OR النفط والغاز في سوريا OR الكهرباء في سوريا OR أسعار المحروقات في سوريا OR أسعار المواد الغذائية في سوريا OR أسعار العقارات في سوريا OR الصناعة السورية OR الزراعة السورية OR الصادرات السورية OR الاستيراد في سوريا OR رواتب الموظفين في سوريا OR الضرائب في سوريا)' },
  { id: 'arab', name: 'عربي وإقليمي', query: '(اقتصاد السعودية OR اقتصاد الإمارات OR اقتصاد قطر OR اقتصاد الكويت OR اقتصاد الأردن OR اقتصاد العراق OR اقتصاد لبنان OR اقتصاد مصر OR اقتصاد الخليج OR أسعار النفط OR أوبك OR التجارة والاستثمار في الشرق الأوسط OR البورصة السعودية OR سوق الأسهم الإماراتي OR أسعار الذهب في الخليج OR البنك المركزي المصري OR الدينار الأردني OR الموازنة العراقية OR الغاز في قطر OR الطاقة في الخليج)' },
  { id: 'turkey', name: 'تركيا', query: '(الاقتصاد التركي OR الليرة التركية OR البنك المركزي التركي OR التضخم في تركيا OR التجارة التركية OR الاستثمار في تركيا OR أسعار الفائدة في تركيا)' },
  { id: 'international', name: 'دولي', query: '(الاقتصاد العالمي OR الأسواق العالمية OR أسعار الفائدة OR التضخم العالمي OR التجارة العالمية OR أسعار الذهب OR أسعار النفط OR البنوك المركزية OR global economy OR world markets OR stock markets OR Federal Reserve OR European Central Bank OR inflation data OR oil market OR global trade OR bond yields OR currencies)' },
  { id: 'europe', name: 'أوروبا وأميركا', query: '(اقتصاد أوروبا OR اقتصاد أميركا OR الاحتياطي الفيدرالي OR البنك المركزي الأوروبي OR وول ستريت OR أسواق الأسهم OR التضخم في أميركا OR الاقتصاد الأوروبي OR اقتصاد بريطانيا)' }
];

const ECONOMIC_PUBLISHER_SEARCHES = [
  { id: 'syria-economy', source: 'مصادر اقتصادية سورية', query: '(اقتصاد سوريا OR الليرة السورية OR مصرف سورية المركزي OR أسعار السلع في سوريا OR الاستثمار في سوريا) (site:sana.sy OR site:syria.tv OR site:enabbaladi.net OR site:alaraby.co.uk OR site:almodon.com OR site:syrianobserver.com)', country: 'syria', countryName: 'سوريا' },
  { id: 'arab-economy', source: 'مصادر اقتصادية عربية', query: '(اقتصاد الخليج OR اقتصاد الأردن OR اقتصاد العراق OR اقتصاد لبنان OR اقتصاد مصر OR أسعار النفط OR أوبك OR الأسواق العربية) (site:alarabiya.net OR site:asharq.com OR site:aawsat.com OR site:aljazeera.net OR site:skynewsarabia.com OR site:alaraby.co.uk OR site:argaam.com OR site:cnbcarabia.com OR site:mubasher.info OR site:aleqt.com OR site:al-khaleej.com)', country: 'arab', countryName: 'عربي وإقليمي' },
  { id: 'turkey-economy', source: 'مصادر اقتصادية تركية', query: '(الاقتصاد التركي OR الليرة التركية OR البنك المركزي التركي OR التضخم OR أسعار الفائدة) (site:aa.com.tr OR site:trt.net.tr OR site:hurriyetdailynews.com OR site:dailysabah.com)', country: 'turkey', countryName: 'تركيا' },
  { id: 'world-economy', source: 'وكالات ومؤسسات اقتصادية دولية', query: '(global economy OR world markets OR inflation OR central banks OR oil prices OR gold prices OR trade) (site:reuters.com OR site:apnews.com OR site:bbc.com OR site:ft.com OR site:theguardian.com OR site:dw.com OR site:france24.com OR site:bloomberg.com OR site:cnbc.com OR site:imf.org OR site:worldbank.org OR site:opec.org OR site:ecb.europa.eu OR site:federalreserve.gov)', country: 'international', countryName: 'دولي' },
  { id: 'arab-markets-specialist', source: 'مصادر الأسواق والمال العربية', query: '(سوق الأسهم OR البورصة OR نتائج الشركات OR أرباح الشركات OR أسعار الذهب OR أسعار النفط OR العملات OR المصارف OR التمويل OR الاكتتابات OR الصكوك OR السندات) (site:argaam.com OR site:cnbcarabia.com OR site:mubasher.info OR site:aleqt.com OR site:almaal.org OR site:enterprise.news)', country: 'arab', countryName: 'عربي وإقليمي' },
  { id: 'regional-economy-broad', source: 'اقتصاد المنطقة والطاقة', query: '(الاقتصاد OR الأسواق OR الاستثمار OR التجارة OR الطاقة OR النفط OR الغاز OR التضخم OR أسعار الفائدة) (السعودية OR الإمارات OR قطر OR الكويت OR الأردن OR العراق OR لبنان OR مصر OR الخليج)', country: 'arab', countryName: 'عربي وإقليمي' },
  { id: 'syria-livelihood-economy', source: 'الاقتصاد والمعيشة في سوريا', query: '(أسعار OR معيشة OR خبز OR محروقات OR كهرباء OR زراعة OR صناعة OR تجارة OR استيراد OR تصدير OR رواتب OR أجور OR استثمار) سوريا (اقتصاد OR السوق OR الأسعار OR المعيشة)', country: 'syria', countryName: 'سوريا' },
  { id: 'global-markets-specialist', source: 'مصادر الأسواق العالمية', query: '(markets OR stocks OR bonds OR currencies OR inflation OR central bank OR oil OR gold OR trade OR earnings OR economy) (site:reuters.com OR site:bloomberg.com OR site:cnbc.com OR site:ft.com OR site:wsj.com)', country: 'international', countryName: 'دولي' },
  { id: 'europe-us-economy', source: 'اقتصاد أوروبا وأميركا', query: '(اقتصاد أوروبا OR اقتصاد أميركا OR الاحتياطي الفيدرالي OR البنك المركزي الأوروبي OR وول ستريت OR أسواق الأسهم OR التضخم) (site:reuters.com OR site:apnews.com OR site:bbc.com OR site:ft.com OR site:cnbc.com OR site:cnn.com)', country: 'europe', countryName: 'أوروبا وأميركا' }
];

const DIRECT_FEEDS = [
  { id: 'enab-baladi-direct', source: 'عنب بلدي', url: 'https://www.enabbaladi.net/feed/', country: 'syria', countryName: 'سوريا' },
  { id: 'bbc-world', source: 'BBC News', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', country: 'international', countryName: 'دولي' },
  { id: 'aljazeera-en', source: 'الجزيرة الإنجليزية', url: 'https://www.aljazeera.com/xml/rss/all.xml', country: 'arab', countryName: 'عربي وإقليمي' },
  { id: 'dw-world', source: 'دويتشه فيله (DW)', url: 'https://rss.dw.com/rdf/rss-en-world', country: 'international', countryName: 'دولي' },
  { id: 'france24-world', source: 'فرانس 24', url: 'https://www.france24.com/en/rss', country: 'international', countryName: 'دولي' },
  { id: 'guardian-world', source: 'الغارديان', url: 'https://www.theguardian.com/world/rss', country: 'international', countryName: 'دولي' }
  ,{ id: 'anadolu-latest', source: 'وكالة الأناضول التركية', url: 'https://www.aa.com.tr/tr/rss/default?cat=guncel', country: 'turkey', countryName: 'تركيا' }
  ,{ id: 'anadolu-world', source: 'وكالة الأناضول التركية – العالم', url: 'https://www.aa.com.tr/tr/rss/default?cat=dunya', country: 'turkey', countryName: 'تركيا' }
  ,{ id: 'trt-haber-breaking', source: 'TRT Haber', url: 'https://www.trthaber.com/sondakika_articles.rss', country: 'turkey', countryName: 'تركيا' }
  ,{ id: 'trt-haber-world', source: 'TRT Haber – العالم', url: 'https://www.trthaber.com/dunya_articles.rss', country: 'turkey', countryName: 'تركيا' }
  ,{ id: 'bbc-arabic', source: 'بي بي سي عربي', url: 'https://feeds.bbci.co.uk/arabic/rss.xml', country: 'arab', countryName: 'عربي وإقليمي' }
  ,{ id: 'sky-world', source: 'سكاي نيوز – العالم', url: 'https://feeds.skynews.com/feeds/rss/world.xml', country: 'international', countryName: 'دولي' }
  ,{ id: 'euronews-world', source: 'يورونيوز', url: 'https://www.euronews.com/rss?format=mrss&level=theme&name=news', country: 'international', countryName: 'دولي' }
  ,{ id: 'npr-world', source: 'NPR', url: 'https://feeds.npr.org/1001/rss.xml', country: 'international', countryName: 'دولي' }
  ,{ id: 'cbc-world', source: 'CBC News', url: 'https://www.cbc.ca/webfeed/rss/rss-world', country: 'international', countryName: 'دولي' }
  ,{ id: 'aljazeera-arabic', source: 'الجزيرة', url: 'https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9', country: 'arab', countryName: 'عربي وإقليمي' }
];

const PUBLISHER_SEARCHES = [
  { id: 'ultra-syria-publisher', source: 'ألترا سوريا', query: 'site:ultrasyria.ultrasawt.com (سوريا OR دمشق OR حلب OR إدلب OR حمص OR درعا OR السويداء OR الحسكة OR اللاذقية)', country: 'syria', countryName: 'سوريا' },
  { id: 'alaraby-syria', source: 'العربي الجديد – أخبار سورية', query: 'site:alaraby.co.uk/news/syria', country: 'syria', countryName: 'سوريا' },
  { id: 'reuters-independent', source: 'رويترز', query: 'site:reuters.com (Syria OR Syrian OR Damascus OR Middle East)', country: 'syria', countryName: 'سوريا' },
  { id: 'afp-independent', source: 'وكالة فرانس برس (AFP)', query: 'site:afp.com (Syria OR Syrian OR Damascus OR Middle East)', country: 'syria', countryName: 'سوريا' },
  { id: 'ap-independent', source: 'أسوشيتد برس (AP)', query: 'site:apnews.com (Syria OR Syrian OR Damascus OR Middle East)', country: 'syria', countryName: 'سوريا' },
  { id: 'cnn-independent', source: 'CNN', query: 'site:cnn.com (Syria OR Syrian OR Damascus OR Middle East)', country: 'syria', countryName: 'سوريا' },
  { id: 'arab-publishers', source: 'منصات عربية: الجزيرة والعربية والشرق والمشهد', query: '(site:aljazeera.net OR site:alarabiya.net OR site:skynewsarabia.com OR site:asharq.com OR site:almashhad.com)', country: 'arab', countryName: 'عربي وإقليمي' },
  { id: 'syria-publishers', source: 'مصادر دولية حول سوريا', query: '(سوريا OR دمشق OR حلب) (site:reuters.com OR site:apnews.com OR site:afp.com OR site:bbc.com OR site:aljazeera.net OR site:alarabiya.net)', country: 'syria', countryName: 'سوريا' },
  { id: 'sana-publisher', source: 'وكالة سانا', query: 'site:sana.sy (سوريا OR دمشق OR حلب OR الحكومة OR مصرف سورية)', country: 'syria', countryName: 'سوريا' },
  { id: 'central-bank-publisher', source: 'مصرف سوريا المركزي', query: 'site:cb.gov.sy (سوريا OR دمشق OR مصرف سورية OR الليرة)', country: 'syria', countryName: 'سوريا' },
  { id: 'syria-tv-publisher', source: 'تلفزيون سوريا', query: 'site:syria.tv (سوريا OR دمشق OR حلب OR إدلب OR حمص OR درعا OR السويداء OR الحسكة)', country: 'syria', countryName: 'سوريا' },
  { id: 'arab-newsrooms', source: 'مؤسسات إعلامية عربية', query: '(site:bbc.com/arabic OR site:dw.com/ar OR site:france24.com/ar OR site:asharq.com OR site:aawsat.com)', country: 'arab', countryName: 'عربي وإقليمي' }
  ,{ id: 'anadolu-syria', source: 'وكالة الأناضول – أخبار سوريا', query: 'site:aa.com.tr (سوريا OR السوريون OR دمشق OR حلب)', country: 'syria', countryName: 'سوريا' }
  ,{ id: 'trt-arabi-syria', source: 'TRT عربي', query: 'site:trt.net.tr/arabic (سوريا OR السوريون OR دمشق OR حلب)', country: 'syria', countryName: 'سوريا' }
  ,{ id: 'trt-arabi-region', source: 'TRT عربي', query: 'site:trt.net.tr/arabic (تركيا OR الشرق الأوسط OR المنطقة)', country: 'arab', countryName: 'عربي وإقليمي' }
  ,{ id: 'trt-world-syria', source: 'TRT World', query: 'site:trtworld.com (Syria OR Syrian OR Damascus OR Aleppo)', country: 'syria', countryName: 'سوريا' }
  ,{ id: 'trt-world', source: 'TRT World', query: 'site:trtworld.com', country: 'international', countryName: 'دولي' }
  ,{ id: 'kozal-news', source: 'منصة كوزال', query: 'site:guzelo.net', country: 'syria', countryName: 'سوريا' }
];

// Expanded publisher coverage: source-specific Google News queries complement broad topic searches.
const EXPANDED_PUBLISHER_SEARCHES = [
  // Syria: local reporting, official news and independent regional coverage.
  { id:'syria-enab-wide', source:'عنب بلدي', query:'site:enabbaladi.net سوريا OR دمشق OR حلب OR إدلب OR درعا OR السويداء', country:'syria', countryName:'سوريا' },
  { id:'syria-almodon', source:'المدن', query:'site:almodon.com سوريا OR دمشق OR حلب OR الحكومة السورية', country:'syria', countryName:'سوريا' },
  { id:'syria-aljazeera', source:'الجزيرة', query:'site:aljazeera.net سوريا OR دمشق OR حلب OR إدلب OR السويداء', country:'syria', countryName:'سوريا' },
  { id:'syria-alhurra', source:'الحرة', query:'site:alhurra.com سوريا OR دمشق OR حلب OR شرق سوريا', country:'syria', countryName:'سوريا' },
  { id:'syria-alaraby', source:'العربي الجديد', query:'site:alaraby.co.uk سوريا OR دمشق OR حلب OR إدلب OR درعا', country:'syria', countryName:'سوريا' },
  { id:'syria-alarabiya', source:'العربية', query:'site:alarabiya.net سوريا OR دمشق OR حلب OR السويداء', country:'syria', countryName:'سوريا' },
  { id:'syria-sky', source:'سكاي نيوز عربية', query:'site:skynewsarabia.com سوريا OR دمشق OR حلب OR إدلب', country:'syria', countryName:'سوريا' },
  { id:'syria-asharq', source:'الشرق للأخبار', query:'site:asharq.com سوريا OR دمشق OR حلب OR إدلب', country:'syria', countryName:'سوريا' },
  { id:'syria-bbc-arabic', source:'بي بي سي عربي', query:'site:bbc.com/arabic سوريا OR دمشق OR حلب OR إدلب', country:'syria', countryName:'سوريا' },
  { id:'syria-france24', source:'فرانس 24 عربي', query:'site:france24.com/ar سوريا OR دمشق OR حلب OR إدلب', country:'syria', countryName:'سوريا' },
  { id:'syria-dw-arabic', source:'دويتشه فيله عربي', query:'site:dw.com/ar سوريا OR دمشق OR حلب OR إدلب', country:'syria', countryName:'سوريا' },
  { id:'syria-northpress', source:'نورث برس', query:'site:northpressagency.com سوريا OR الحسكة OR القامشلي OR الرقة', country:'syria', countryName:'سوريا' },
  { id:'syria-rozana', source:'روزنة', query:'site:rozana.fm سوريا OR دمشق OR حلب OR السويداء', country:'syria', countryName:'سوريا' },
  { id:'syria-sana-en', source:'سانا', query:'site:sana.sy سوريا OR دمشق OR حلب OR الحكومة السورية', country:'syria', countryName:'سوريا' },
  { id:'syria-syria-direct', source:'سوريا على طول', query:'site:syriadirect.org Syria OR Syrian OR Damascus OR Aleppo', country:'syria', countryName:'سوريا' },
  // Arab region: publisher desks and country-level searches.
  { id:'arab-aljazeera', source:'الجزيرة', query:'site:aljazeera.net (الشرق الأوسط OR لبنان OR فلسطين OR العراق OR الأردن OR اليمن OR الخليج OR مصر)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-alhadath', source:'الحدث', query:'site:alarabiya.net/alhadath (لبنان OR فلسطين OR العراق OR الأردن OR اليمن OR الخليج)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-alhadath2', source:'الحدث', query:'site:alhadath.net (الشرق الأوسط OR لبنان OR فلسطين OR العراق OR اليمن)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-alsharq', source:'الشرق الأوسط', query:'site:aawsat.com (الشرق الأوسط OR لبنان OR فلسطين OR العراق OR الأردن OR اليمن OR الخليج)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-almonitor', source:'المونيتور', query:'site:al-monitor.com Middle East OR Lebanon OR Iraq OR Jordan OR Palestine OR Gulf', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-middleeasteye', source:'ميدل إيست آي', query:'site:middleeasteye.net Middle East OR Lebanon OR Palestine OR Iraq OR Jordan OR Yemen', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-national', source:'ذا ناشيونال', query:'site:thenationalnews.com Middle East OR Gulf OR Lebanon OR Iraq OR Jordan', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-alarabiyauk', source:'العربي الجديد', query:'site:alaraby.co.uk (لبنان OR فلسطين OR العراق OR الأردن OR اليمن OR الخليج OR مصر)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-sky', source:'سكاي نيوز عربية', query:'site:skynewsarabia.com (الشرق الأوسط OR لبنان OR فلسطين OR العراق OR الأردن OR اليمن)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-bbc', source:'بي بي سي عربي', query:'site:bbc.com/arabic (الشرق الأوسط OR لبنان OR فلسطين OR العراق OR الأردن OR اليمن)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-france24', source:'فرانس 24', query:'site:france24.com/ar (الشرق الأوسط OR لبنان OR فلسطين OR العراق OR الأردن OR اليمن)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-trt', source:'TRT عربي', query:'site:trt.net.tr/arabic (الشرق الأوسط OR تركيا OR لبنان OR فلسطين OR العراق)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-anadolu', source:'الأناضول', query:'site:aa.com.tr/ar (الشرق الأوسط OR سوريا OR العراق OR فلسطين OR لبنان)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-jordantimes', source:'جوردان تايمز', query:'site:jordantimes.com Middle East OR Jordan OR regional', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-iraqinews', source:'Iraqi News', query:'site:iraqinews.com Iraq OR Baghdad OR Kurdistan', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-lebanon', source:'متابعة لبنان', query:'(لبنان OR بيروت OR طرابلس OR الجنوب اللبناني) (أخبار OR حكومة OR برلمان OR أمن OR اقتصاد)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-palestine', source:'متابعة فلسطين', query:'(فلسطين OR غزة OR الضفة الغربية OR القدس) (أخبار OR سياسة OR ميدان OR اقتصاد)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-iraq', source:'متابعة العراق', query:'(العراق OR بغداد OR أربيل OR البصرة) (أخبار OR حكومة OR برلمان OR أمن OR اقتصاد)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-jordan', source:'متابعة الأردن', query:'(الأردن OR عمّان OR العقبة) (أخبار OR حكومة OR برلمان OR اقتصاد OR خارجية)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-gulf', source:'متابعة الخليج', query:'(السعودية OR الإمارات OR قطر OR الكويت OR البحرين OR عُمان) (أخبار OR سياسة OR اقتصاد OR طاقة OR أمن)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-egypt', source:'متابعة مصر', query:'(مصر OR القاهرة OR الإسكندرية) (أخبار OR حكومة OR برلمان OR اقتصاد OR خارجية)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-yemen-sudan', source:'متابعة اليمن والسودان', query:'(اليمن OR السودان OR الخرطوم OR صنعاء) (أخبار OR سياسة OR أمن OR اقتصاد OR مفاوضات)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-north-africa', source:'متابعة المغرب العربي', query:'(ليبيا OR تونس OR الجزائر OR المغرب OR موريتانيا) (أخبار OR حكومة OR سياسة OR اقتصاد)', country:'arab', countryName:'عربي وإقليمي' },
  // International and Europe/America desks.
  { id:'world-bbc', source:'BBC World', query:'site:bbc.com/news/world', country:'international', countryName:'دولي' },
  { id:'world-sky', source:'Sky News', query:'site:news.sky.com/world', country:'international', countryName:'دولي' },
  { id:'world-euronews', source:'يورونيوز', query:'site:euronews.com (world OR Europe OR politics OR economy)', country:'international', countryName:'دولي' },
  { id:'world-npr', source:'NPR', query:'site:npr.org world news OR politics OR international', country:'international', countryName:'دولي' },
  { id:'world-cnn', source:'CNN', query:'site:cnn.com/world', country:'international', countryName:'دولي' },
  { id:'world-independent', source:'The Independent', query:'site:independent.co.uk/news/world', country:'international', countryName:'دولي' },
  { id:'world-politico', source:'Politico', query:'site:politico.com Europe OR world OR US politics', country:'europe', countryName:'أوروبا وأميركا' },
  { id:'world-nytimes', source:'The New York Times', query:'site:nytimes.com/section/world', country:'international', countryName:'دولي' },
  { id:'world-washingtonpost', source:'The Washington Post', query:'site:washingtonpost.com/world', country:'europe', countryName:'أوروبا وأميركا' },
  { id:'world-cbc', source:'CBC News', query:'site:cbc.ca/news/world', country:'international', countryName:'دولي' },
  { id:'world-nhk', source:'NHK World', query:'site:nhk.or.jp/nhkworld', country:'international', countryName:'دولي' },
  { id:'world-france24', source:'France 24', query:'site:france24.com/en', country:'international', countryName:'دولي' },
  { id:'world-dw', source:'Deutsche Welle', query:'site:dw.com/en', country:'international', countryName:'دولي' },
  { id:'world-europe', source:'أخبار أوروبا', query:'(European Union OR Europe OR Brussels OR France OR Germany OR UK) (politics OR government OR security OR diplomacy)', country:'europe', countryName:'أوروبا وأميركا' },
  { id:'world-americas', source:'أخبار أميركا', query:'(United States OR Washington OR Congress OR White House OR Canada) (politics OR government OR foreign policy)', country:'europe', countryName:'أوروبا وأميركا' },
  { id:'world-africa', source:'أخبار أفريقيا', query:'(Africa OR African Union OR Nigeria OR Ethiopia OR Kenya OR South Africa) (politics OR government OR security OR economy)', country:'international', countryName:'دولي' },
  { id:'world-asia', source:'أخبار آسيا والمحيط الهادئ', query:'(Asia OR China OR Japan OR India OR South Korea OR Australia) (politics OR government OR security OR economy)', country:'international', countryName:'دولي' },
  { id:'world-latin-america', source:'أخبار أميركا اللاتينية', query:'(Latin America OR Brazil OR Mexico OR Argentina OR Venezuela) (politics OR government OR security OR economy)', country:'international', countryName:'دولي' },
  { id:'world-un', source:'الأمم المتحدة والمنظمات الدولية', query:'(United Nations OR UN Security Council OR NATO OR European Commission OR World Health Organization) (statement OR resolution OR meeting OR report)', country:'international', countryName:'دولي' },
  { id:'world-us-politics', source:'السياسة الأميركية', query:'(United States OR Washington OR White House OR Congress) (election OR government OR Congress OR foreign policy OR security)', country:'europe', countryName:'أوروبا وأميركا' },
  { id:'world-eu-politics', source:'السياسة الأوروبية', query:'(European Union OR Brussels OR France OR Germany OR Britain OR Italy OR Spain) (government OR parliament OR election OR foreign policy OR security)', country:'europe', countryName:'أوروبا وأميركا' }
];

function classify(text) {
  const t = (text || '').toLowerCase();
  const rules = [
    ['عسكري', /اشتباك|قصف|غارة|هجوم|جبهة|قوات|جيش|عسكري|صاروخ|مسيرة|مسيّرة|احتلال|انسحاب|military|strike|airstrike|troops/],
    ['أمني', /أمن|أمني|اعتقال|اغتيال|تفجير|انفجار|مخدرات|جريمة|شرطة|security|arrest|bomb|explosion/],
    ['دبلوماسي', /مباحثات|لقاء|اجتماع|زيارة|مفاوضات|اتفاق|سفير|دبلوماسي|diplomatic|talks|meeting|envoy/],
    ['اقتصادي', /اقتصاد|اقتصادي|تجارة|استثمار|عملة|ليرة|دولار|ميزانية|مصرف|بنك|economic|economy|trade|investment/],
    ['طاقة', /نفط|غاز|كهرباء|طاقة|وقود|مصفاة|energy|oil|gas|electricity/],
    ['إنساني', /إنساني|نازح|لاجئ|مساعدات|غذاء|صحة|مستشفى|ضحايا مدنيون|humanitarian|refugee|displaced|aid/]
  ];
  for (const [name, re] of rules) if (re.test(t)) return name;
  if (/تصريح|قال|أعلن|بيان|رئيس|وزير|حكومة|برلمان|انتخابات|سياسي|politic|president|minister/.test(t)) return 'سياسي';
  return 'عام';
}

function importance(text) {
  const t = (text || '').toLowerCase();
  // Breaking/urgent developments: broaden beyond headlines that literally say "عاجل".
  if (/عاجل|فوري|الآن|عاجلًا|انفجار|اغتيال|هجوم|قصف|غارة|اشتباك|معارك|تقدم ميداني|انسحاب قوات|مقتل|مصرع|استهداف|اعتراض صاروخ|إطلاق صواريخ|إغلاق معبر|إغلاق مطار|تعليق الرحلات|زلزال|هزة أرضية|فيضانات|حالة طوارئ|urgent|breaking|attack|airstrike|explosion|killed|clashes|earthquake/.test(t)) return 'عاجل';
  if (/مصدر مسؤول|الرئيس|وزير الخارجية|مجلس الأمن|اتفاق|مفاوضات|قرار|بيان رسمي|اجتماع|قالت وزارة|أعلنت وزارة|عقوبات|انتخابات|استقالة|تعيين|إقالة|تصعيد|توتر أمني|تحذير|أزمة|مباحثات|قمة|زيارة رسمية/.test(t)) return 'مهم';
  return 'عادي';
}

function stableId(prefix, value) {
  return `${prefix}-${crypto.createHash('sha1').update(String(value || '')).digest('hex').slice(0, 18)}`;
}

function publisherFromTitle(title, fallback) {
  const parts = String(title || '').split(/\s+(?:-|\|)\s+/);
  return parts.length > 1 ? parts.pop().trim() : fallback;
}

const MAX_ARTICLE_AGE_DAYS = 3;
const MAX_SOURCE_AGE_DAYS = 7;
const INCLUDE_OLDER_SOURCE_ITEMS = true;
const MAX_ITEMS_PER_FEED = 16;

function isWithinDays(item, days) {
  const value = item.isoDate || item.pubDate;
  if (!value) return false;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && timestamp <= Date.now() + 5 * 60 * 1000 &&
    Date.now() - timestamp <= days * 24 * 60 * 60 * 1000;
}
function isRecent(item) { return isWithinDays(item, MAX_ARTICLE_AGE_DAYS); }
function isRecentSourceItem(item) { return isWithinDays(item, MAX_SOURCE_AGE_DAYS); }
function stripPublisherSuffix(value, publisher = '') {
  const text = String(value || '').trim();
  let output = text;
  const expected = String(publisher || '').trim().toLowerCase();
  const aliases = {
    'syria tv': ['تلفزيون سوريا'],
    'تلفزيون سوريا': ['syria tv'],
    'ultra syria': ['ألترا سوريا'],
    'ألترا سوريا': ['ultra syria']
  };
  const accepted = new Set([expected, ...(aliases[expected] || [])]);
  while (true) {
    const match = output.match(/^(.*)\s+(?:-|\|)\s+([^|–-]+)$/);
    if (!match || (expected && !accepted.has(match[2].trim().toLowerCase()))) break;
    output = match[1].trim();
  }
  return output;
}
function effectiveImportance(text, publishedAt) {
  const level = importance(text);
  const timestamp = new Date(publishedAt || '').getTime();
  if (level === 'عاجل' && Number.isFinite(timestamp) && Date.now() - timestamp > 24 * 60 * 60 * 1000) return 'مهم';
  return level;
}

function isSyriaRelated(text) {
  return /سوريا|سوري|دمشق|حلب|حمص|حماة|إدلب|درعا|السويداء|دير الزور|الرقة|الحسكة|القامشلي|اللاذقية|طرطوس|ريف دمشق|الجولان|حطين|اليرموك|syria|syrian|damascus|aleppo/i.test(text || '');
}


function arabicPublisher(name) {
  const map = {
    'BBC News':'بي بي سي نيوز',
    'BBC':'بي بي سي',
    'Deutsche Welle':'دويتشه فيله',
    'DW':'دويتشه فيله',
    'France 24':'فرانس 24',
    'The Guardian':'الغارديان',
    'Reuters':'رويترز',
    'Anadolu Ajansı':'وكالة الأناضول',
    'Associated Press':'أسوشيتد برس',
    'AP':'أسوشيتد برس',
    'CNN':'سي إن إن',
    'CNN Arabic':'سي إن إن عربية',
    'Ultra Syria':'ألترا سوريا',
    'Al Araby':'العربي الجديد'
  };
  return map[name] || name;
}

function cleanHtml(value = '') {
  return String(value).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
}

function extractArticleMedia(item) {
  const html = String(item?.content || item?.['content:encoded'] || item?.summary || '');
  const imageTag = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  const candidates = [
    { url: item?.enclosure?.url, type: item?.enclosure?.type, medium: 'image' },
    { url: item?.['media:content']?.$?.url, type: item?.['media:content']?.$?.type, medium: item?.['media:content']?.$?.medium },
    { url: item?.['media:thumbnail']?.$?.url, type: 'image/jpeg', medium: 'image' },
    { url: typeof item?.itunes?.image === 'string' ? item.itunes.image : item?.itunes?.image?.href, type: 'image', medium: 'image' },
    { url: imageTag?.[1], type: 'image', medium: 'image' }
  ];
  const candidate = candidates.find(value => typeof value.url === 'string' && /^https?:\/\//i.test(value.url) && (/^image\//i.test(value.type || '') || value.medium === 'image' || /\.(?:jpe?g|png|webp|gif)(?:[?#]|$)/i.test(value.url)));
  return candidate ? { media: [{ type: 'image', url: candidate.url }], mediaType: 'image' } : { media: [], mediaType: 'text' };
}

async function mapWithConcurrency(items, limit, mapper) {
  const output = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      output[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return output;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const selected = typeof req.query.country === 'string' ? req.query.country : '';
  const economicMode = req.query.mode === 'economic';
  const activeWatchlist = economicMode ? ECONOMIC_WATCHLIST : WATCHLIST;
  const targets = selected ? activeWatchlist.filter(x => x.id === selected) : activeWatchlist;
  try {
    const resultsPromise = Promise.allSettled(targets.map(async country => {
      const url = 'https://news.google.com/rss/search?' + new URLSearchParams({
        q: country.query, hl: 'ar', gl: 'TR', ceid: 'TR:ar'
      }).toString();
      const feed = await parser.parseURL(url);
      return (feed.items || []).filter(item => (req.query.mode === 'sources' ? isRecentSourceItem(item) : isRecent(item)) && !/^author:/i.test(cleanHtml(item.title || ''))).slice(0, MAX_ITEMS_PER_FEED).map(item => {
        const rawTitle = cleanHtml(item.title || '');
        const sourceName = item.source?.name || item.creator || publisherFromTitle(rawTitle, 'مصدر إخباري');
        const title = stripPublisherSuffix(rawTitle, sourceName);
        const description = stripPublisherSuffix(cleanHtml(item.contentSnippet || item.content || item.summary || ''), sourceName);
        const combined = `${title} ${description}`;
        return {
          id: stableId(country.id, item.link || title),
          title,
          description: description.slice(0, 420),
          url: item.link || '',
          source: sourceName,
          sourceLinks: [{ name: sourceName, url: item.link || '' }],
          publishedAt: item.isoDate || item.pubDate || null,
          country: country.id,
          countryName: country.name,
          category: classify(combined),
          importance: effectiveImportance(combined, item.isoDate || item.pubDate),
          ...extractArticleMedia(item)
        };
      });
    }));

    const directTargets = selected ? DIRECT_FEEDS.filter(feed => feed.country === selected) : DIRECT_FEEDS;
    const activePublisherSearches = economicMode ? ECONOMIC_PUBLISHER_SEARCHES : [...PUBLISHER_SEARCHES, ...EXPANDED_PUBLISHER_SEARCHES];
    const publisherTargets = selected ? activePublisherSearches.filter(feed => feed.country === selected) : activePublisherSearches;
    const directResultsPromise = Promise.allSettled(directTargets.map(async feed => {
      const parsed = await parser.parseURL(feed.url);
      const selectedItems = (parsed.items || []).filter(item => isRecent(item) && !/^author:/i.test(cleanHtml(item.title || ''))).slice(0, feed.country === 'international' ? 12 : MAX_ITEMS_PER_FEED);
      return Promise.all(selectedItems.map(async item => {
        const originalTitle = cleanHtml(item.title || '');
        const originalDescription = cleanHtml(item.contentSnippet || item.content || item.summary || '').slice(0, 420);
        const title = originalTitle;
        const description = originalDescription;
        const source = arabicPublisher(feed.source);
        return {
          id: stableId(feed.id, item.link || originalTitle),
          title,
          description,
          url: item.link || '',
          source,
          sourceLinks: [{ name: source, url: item.link || '' }],
          publishedAt: item.isoDate || item.pubDate || null,
          country: feed.country,
          countryName: feed.countryName,
          category: classify(`${originalTitle} ${originalDescription} ${title} ${description}`),
          importance: effectiveImportance(`${originalTitle} ${originalDescription} ${title} ${description}`, item.isoDate || item.pubDate),
          ...extractArticleMedia(item)
        };
      }));
    }));
    const publisherResultsPromise = Promise.allSettled(publisherTargets.map(async feed => {
      const url = 'https://news.google.com/rss/search?' + new URLSearchParams({ q: feed.query, hl: 'ar', gl: 'TR', ceid: 'TR:ar' }).toString();
      const parsed = await parser.parseURL(url);
      const items = (parsed.items || []).filter(item => (req.query.mode === 'sources' ? isRecentSourceItem(item) : isRecent(item)) && !/^author:/i.test(cleanHtml(item.title || ''))).filter(item => feed.country !== 'syria' || isSyriaRelated(`${item.title || ''} ${item.contentSnippet || ''}`)).slice(0, economicMode ? 22 : MAX_ITEMS_PER_FEED);
      return Promise.all(items.map(async item => {
        const rawTitle = cleanHtml(item.title || '');
        const sourceName = item.source?.name || publisherFromTitle(rawTitle, feed.source);
        const originalTitle = stripPublisherSuffix(rawTitle, sourceName);
        const originalDescription = stripPublisherSuffix(cleanHtml(item.contentSnippet || item.content || item.summary || ''), sourceName).slice(0, 420);
        const title = originalTitle;
        return {
        id: stableId(feed.id, item.link || originalTitle),
        title,
        description: originalDescription.slice(0, 420),
        url: item.link || '',
        source: sourceName,
        sourceLinks: [{ name: sourceName, url: item.link || '' }],
        publishedAt: item.isoDate || item.pubDate || null,
        country: feed.country,
        countryName: feed.countryName,
        category: classify(`${item.title || ''} ${item.contentSnippet || ''}`),
        importance: effectiveImportance(`${originalTitle} ${originalDescription}`, item.isoDate || item.pubDate),
        ...extractArticleMedia(item)
        };
      }));
    }));
    const [results, directResults, publisherResults] = await Promise.all([resultsPromise, directResultsPromise, publisherResultsPromise]);
    const extraResults = [...directResults, ...publisherResults];
    const articles = [
      ...results.flatMap(r => r.status === 'fulfilled' ? r.value : []),
      ...extraResults.flatMap(r => r.status === 'fulfilled' ? r.value : [])
    ].filter(article => article.country !== 'syria' || isSyriaRelated(`${article.title || ''} ${article.description || ''}`));
    // Keep every geographic lane represented. A global Syria-first cap used to
    // discard all regional and international stories before the UI could render them.
    const regionGroup = value => value === 'syria' ? 'syria'
      : ['arab', 'turkey', 'lebanon', 'iran', 'israel'].includes(value) ? 'regional'
      : ['international', 'usa', 'russia', 'un', 'europe'].includes(value) ? 'international'
      : 'other';
    const newestFirst = (a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0);
    const buckets = { syria: [], regional: [], international: [], other: [] };
    for (const article of articles) buckets[regionGroup(article.country)].push(article);
    for (const bucket of Object.values(buckets)) bucket.sort(newestFirst);
    // Weighted caps preserve Syria priority without starving the other lanes.
    const balancedArticles = [
      ...buckets.syria.slice(0, 50),
      ...buckets.regional.slice(0, 40),
      ...buckets.international.slice(0, 40),
      ...buckets.other.slice(0, 10)
    ];
    articles.splice(0, articles.length, ...balancedArticles);
    // Enforce Arabic display for every returned item with bounded concurrency.
    await mapWithConcurrency(articles, 12, async article => {
      const arabic = await arabicFields(article.title, article.description, article.source);
      article.title = arabic.title;
      article.description = arabic.description.slice(0, 420);
      article.translationFailed = arabic.translationFailed;
      article.source = arabicPublisher(article.source);
      article.sourceLinks = (article.sourceLinks || []).map(link => ({ ...link, name: arabicPublisher(link.name) }));
    });
    // Merge exact-title duplicates instead of silently dropping secondary source links.
    const merged = new Map();
    for (const article of articles) {
      const key = (article.title || '').toLowerCase()
        .normalize('NFKC')
        .replace(/[\u064B-\u065F\u0670]/g, '')
        .replace(/ـ/g, '')
        .replace(/[^\p{L}\p{N}]/gu, '')
        .trim();
      if (!key) continue;
      const existing = merged.get(key);
      if (!existing) {
        merged.set(key, { ...article, sourceLinks: [...(article.sourceLinks || [])] });
        continue;
      }
      const known = new Set(existing.sourceLinks.map(link => link.url).filter(Boolean));
      for (const link of (article.sourceLinks || [])) {
        if (link.url && !known.has(link.url)) existing.sourceLinks.push(link);
      }
      if (new Date(article.publishedAt || 0) > new Date(existing.publishedAt || 0)) {
        existing.publishedAt = article.publishedAt;
      }
    }
    const unique = [...merged.values()]
      .sort((a, b) => {
        const rank = value => value === 'syria' ? 3 : ['arab', 'turkey', 'lebanon', 'iran', 'israel'].includes(value) ? 2 : ['international', 'usa', 'russia', 'un', 'europe'].includes(value) ? 1 : 0;
        return rank(b.country) - rank(a.country) ||
          ({ 'عاجل': 0, 'مهم': 1, 'عادي': 2 }[a.importance] - { 'عاجل': 0, 'مهم': 1, 'عادي': 2 }[b.importance]) ||
          new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0);
      });

    return res.status(200).json({
      articles: unique,
      updatedAt: new Date().toISOString(),
      countries: WATCHLIST.map(({ id, name }) => ({ id, name })),
      total: unique.length,
      failedFeeds: [...results, ...extraResults].filter(r => r.status === 'rejected').length,
      failedFeedNames: [
        ...results.map((r, i) => r.status === 'rejected' ? targets[i].name : null),
        ...directResults.map((r, i) => r.status === 'rejected' ? directTargets[i].source : null),
        ...publisherResults.map((r, i) => r.status === 'rejected' ? publisherTargets[i].source : null)
      ].filter(Boolean),
      failedFeedDetails: [
        ...results.map((r, i) => r.status === 'rejected' ? { name: targets[i].name, error: r.reason?.message || 'unknown' } : null),
        ...directResults.map((r, i) => r.status === 'rejected' ? { name: directTargets[i].source, error: r.reason?.message || 'unknown' } : null),
        ...publisherResults.map((r, i) => r.status === 'rejected' ? { name: publisherTargets[i].source, error: r.reason?.message || 'unknown' } : null)
      ].filter(Boolean),
      note: economicMode ? 'هذا الرصد الاقتصادي يشمل آخر 3 أيام؛ العدد يعكس المواد التي أمكن جمعها فعلياً بعد التصفية وإزالة التكرار.' : 'التصنيف والأهمية آليان أوليان، ولا يمثلان تحققاً تحريرياً مستقلاً.'
    });
  } catch (error) {
    return res.status(502).json({ error: 'تعذر جلب الأخبار حالياً', details: error.message });
  }
};
