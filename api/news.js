const Parser = require('rss-parser');
const crypto = require('crypto');
const { arabicFields, needsArabic } = require('./_lib/arabic-translation');
const parser = new Parser({
  timeout: 6000,
  headers: { 'User-Agent': 'SyriaNewsIntelligence/1.0 (+news monitoring)' }
});

// Bound concurrent upstream requests to avoid RSS-provider throttling.
let activeFeedRequests = 0;
const feedRequestQueue = [];
async function parseFeed(url) {
  if (activeFeedRequests >= 16) await new Promise(resolve => feedRequestQueue.push(resolve));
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
  { id: 'arab-country-economies', source: 'اقتصادات الدول العربية', query: '(اقتصاد السعودية OR اقتصاد الإمارات OR اقتصاد قطر OR اقتصاد الكويت OR اقتصاد الأردن OR اقتصاد العراق OR اقتصاد لبنان OR اقتصاد مصر OR اقتصاد المغرب OR اقتصاد تونس) (أسواق OR استثمار OR تجارة OR صناعة OR زراعة OR طاقة OR تضخم OR بنوك OR تمويل)', country: 'arab', countryName: 'عربي وإقليمي' },
  { id: 'arab-business-publishers', source: 'منصات المال والأعمال العربية', query: '(site:argaam.com OR site:aleqt.com OR site:asharqbusiness.com OR site:cnbcarabia.com OR site:mubasher.info OR site:enterprise.news OR site:economyplusme.com OR site:alborsaanews.com) (اقتصاد OR أسواق OR شركات OR استثمار OR بورصة OR طاقة)', country: 'arab', countryName: 'عربي وإقليمي' },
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
  { id:'ultra-syria-publisher', source:'ألترا سوريا', query:'site:ultrasyria.ultrasawt.com (سوريا OR دمشق OR حلب OR إدلب OR درعا OR السويداء OR الحسكة)', country:'syria', countryName:'سوريا' },
  { id:'syria-wire-services', source:'وكالات دولية – سوريا', query:'(Syria OR Syrian OR Damascus OR Aleppo) (site:reuters.com OR site:apnews.com OR site:afp.com OR site:cnn.com)', country:'syria', countryName:'سوريا' },
  { id:'syria-tv-publisher', source:'تلفزيون سوريا', query:'site:syria.tv (سوريا OR دمشق OR حلب OR إدلب OR حمص OR درعا OR السويداء OR الحسكة)', country:'syria', countryName:'سوريا' },
  { id:'syria-official-publisher', source:'سانا ومصرف سوريا المركزي', query:'(site:sana.sy OR site:cb.gov.sy) (سوريا OR دمشق OR حلب OR الحكومة OR المصرف OR الليرة)', country:'syria', countryName:'سوريا' },
  { id:'syria-turkish-publishers', source:'الأناضول وTRT – سوريا', query:'(site:aa.com.tr OR site:trtworld.com OR site:trt.net.tr) (Syria OR Syrian OR سوريا OR دمشق OR حلب)', country:'syria', countryName:'سوريا' },
  { id:'kozal-news', source:'منصة كوزال', query:'site:guzelo.net سوريا OR دمشق OR حلب', country:'syria', countryName:'سوريا' }
];

// Expanded publisher coverage: source-specific Google News queries complement broad topic searches.
const EXPANDED_PUBLISHER_SEARCHES = [
  // Syria: local, regional and international desks.
  { id:'syria-enab-wide', source:'عنب بلدي', query:'site:enabbaladi.net (سوريا OR دمشق OR حلب OR إدلب OR درعا OR السويداء)', country:'syria', countryName:'سوريا' },
  { id:'syria-almodon', source:'المدن', query:'site:almodon.com (سوريا OR دمشق OR حلب OR الحكومة السورية)', country:'syria', countryName:'سوريا' },
  { id:'syria-aljazeera', source:'الجزيرة', query:'site:aljazeera.net (سوريا OR دمشق OR حلب OR إدلب OR السويداء)', country:'syria', countryName:'سوريا' },
  { id:'syria-alhurra', source:'الحرة', query:'site:alhurra.com (سوريا OR دمشق OR حلب OR شرق سوريا)', country:'syria', countryName:'سوريا' },
  { id:'syria-alaraby', source:'العربي الجديد', query:'site:alaraby.co.uk (سوريا OR دمشق OR حلب OR إدلب OR درعا)', country:'syria', countryName:'سوريا' },
  { id:'syria-alarabiya', source:'العربية', query:'site:alarabiya.net (سوريا OR دمشق OR حلب OR السويداء)', country:'syria', countryName:'سوريا' },
  { id:'syria-asharq', source:'الشرق للأخبار', query:'site:asharq.com (سوريا OR دمشق OR حلب OR إدلب)', country:'syria', countryName:'سوريا' },
  { id:'syria-bbc-arabic', source:'بي بي سي عربي', query:'site:bbc.com/arabic (سوريا OR دمشق OR حلب OR إدلب)', country:'syria', countryName:'سوريا' },
  { id:'syria-rozana', source:'روزنة', query:'site:rozana.fm (سوريا OR دمشق OR حلب OR السويداء)', country:'syria', countryName:'سوريا' },
  { id:'syria-syria-direct', source:'سوريا على طول', query:'site:syriadirect.org (Syria OR Syrian OR Damascus OR Aleppo)', country:'syria', countryName:'سوريا' },
  // Regional desks: Levant, Gulf and wider Arab region.
  { id:'arab-aljazeera', source:'الجزيرة', query:'site:aljazeera.net (الشرق الأوسط OR لبنان OR فلسطين OR العراق OR الأردن OR اليمن OR الخليج OR مصر)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-almonitor', source:'المونيتور', query:'site:al-monitor.com (Middle East OR Lebanon OR Iraq OR Jordan OR Palestine OR Gulf)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-middleeasteye', source:'ميدل إيست آي', query:'site:middleeasteye.net (Middle East OR Lebanon OR Palestine OR Iraq OR Jordan OR Yemen)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-bbc', source:'بي بي سي عربي', query:'site:bbc.com/arabic (الشرق الأوسط OR لبنان OR فلسطين OR العراق OR الأردن OR اليمن)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-anadolu', source:'الأناضول', query:'site:aa.com.tr/ar (الشرق الأوسط OR العراق OR فلسطين OR لبنان OR الأردن)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'arab-regional-wide', source:'متابعة الدول العربية', query:'(لبنان OR فلسطين OR العراق OR الأردن OR السعودية OR الإمارات OR قطر OR الكويت OR مصر OR اليمن OR السودان OR ليبيا) (أخبار OR سياسة OR أمن OR اقتصاد)', country:'arab', countryName:'عربي وإقليمي' },
  // International and Europe/America.
  { id:'world-bbc', source:'BBC World', query:'site:bbc.com/news/world', country:'international', countryName:'دولي' },
  { id:'world-sky', source:'Sky News', query:'site:news.sky.com/world', country:'international', countryName:'دولي' },
  { id:'world-euronews', source:'يورونيوز', query:'site:euronews.com (world OR Europe OR politics OR economy)', country:'international', countryName:'دولي' },
  { id:'world-npr', source:'NPR', query:'site:npr.org (world OR politics OR international)', country:'international', countryName:'دولي' },
  { id:'world-global-wire', source:'وكالات دولية', query:'(world OR Europe OR United States OR global) (site:reuters.com OR site:apnews.com OR site:afp.com OR site:france24.com OR site:dw.com)', country:'international', countryName:'دولي' },
  { id:'world-europe-america', source:'أخبار أوروبا وأميركا', query:'(European Union OR Europe OR Brussels OR France OR Germany OR Britain OR United States OR Washington OR Congress OR White House) (politics OR government OR security OR diplomacy)', country:'europe', countryName:'أوروبا وأميركا' }
];


function isEconomicStory(title = '', description = '') {
  const text = `${title} ${description}`.toLowerCase();
  if (/شهداء|شهيد|جرحى|فصائل|مقاتل|ضحايا|تعويضات\s+(?:لل|عن)/.test(text)) return false;
  if (/وفاة|توفي|توفى|رحيل|مقتل|نعى|نعت|obituary|passed away|death of/i.test(title) && !/أرباح|إيرادات|خسائر|أسهم|سهم|صفقة|اندماج|استحواذ|قيمة سوقية|profits|revenue|earnings|shares|merger|acquisition/i.test(title)) return false;
  if (/شباك التذاكر|مبيعات تذاكر|سينما|هوليوود|فيلم|مسلسل|ممثل|حفلات|box office|movie|film|hollywood|celebrity/i.test(title)) return false;
  const military = /صاروخ|صواريخ|مسيرة|مسيّرة|قصف|غارة|هجوم|اشتباك|معارك|مقتل|اغتيال|تفجير|انفجار|حرب|مسلحون|مقاتلون|missile|airstrike|military strike|attack|killed|clashes|bombing/i.test(text);
  const clearEconomic = /اقتصاد|اقتصادي|اقتصادية|الاقتصاد|تجارة|تجاري|استثمار|استثماري|ميزانية|موازنة|الليرة|سعر الصرف|صرف العملة|عملة|عملات|ذهب|بورصة|أسهم|سندات|تضخم|فائدة|أسعار الفائدة|نمو اقتصادي|إيرادات|صادرات|واردات|ضرائب|رسوم جمركية|ديون|قروض|تمويل|ائتمان|ودائع|أرباح|خسائر|غلاء|أسعار السلع|تكلفة المعيشة|أسعار المواد|أسواق المال|سوق الأسهم|الأسواق العالمية|economy|economic|finance|financial|market|markets|currency|currencies|banking|trade|investment|inflation|interest rate|stock market|exports|imports|budget|debt|credit|deposits|earnings|profits/i.test(text);
  const bankEconomic = /مصرف|بنك|البنك المركزي|central bank|bank/i.test(text) && /فائدة|سعر الصرف|عملة|تضخم|سياسة نقدية|قرض|تمويل|ائتمان|ودائع|أرباح|خسائر|سندات|احتياطي|interest|exchange rate|currency|inflation|monetary policy|loan|credit|deposit|profit|bond|reserves/i.test(text);
  const commodityWithContext = /نفط|غاز|كهرباء|طاقة|وقود|محروقات|oil|gas|energy|electricity|fuel/i.test(text) &&
    /سعر|أسعار|ارتفاع|انخفاض|إنتاج|إمدادات|إمداد|تصدير|استيراد|استثمار|عقد|اتفاق|مشروع|محطة|مصفاة|شبكة|تعرفة|استهلاك|مخزون|سوق|أسواق|price|prices|production|supply|export|import|investment|contract|project|refinery|pipeline|tariff|consumption|stocks|market/i.test(text);
  const agriculture = /زراعة|زراعي|قمح|محاصيل|ثروة حيوانية|إنتاج زراعي|agriculture|agricultural|crops|livestock/i.test(text) &&
    /إنتاج|حصاد|أسعار|تصدير|استيراد|مخزون|استثمار|دعم|تمويل|production|harvest|prices|exports|imports|investment|funding/i.test(text);
  if (military && !/اقتصاد|أسعار|سعر|أسواق|استثمار|إنتاج|صادرات|واردات|تجارة|نفط|غاز|طاقة|oil prices|market|production|trade|investment|economy|economic/i.test(text)) return false;
  return clearEconomic || bankEconomic || commodityWithContext || agriculture;
}

function inferEconomicDesk(article) {
  const text = `${article.title || ''} ${article.description || ''}`.toLowerCase();
  if (/سوريا|سوري|دمشق|حلب|الليرة السورية|syria|syrian|damascus|aleppo/.test(text)) return ['syria', 'سوريا'];
  if (/تركيا|تركي|أنقرة|إسطنبول|الليرة التركية|turkey|turkish|ankara|istanbul/.test(text)) return ['turkey', 'تركيا'];
  if (/السعودية|سعودي|الإمارات|إماراتي|قطر|قطري|الكويت|كويتي|البحرين|بحريني|عمان|عُمان|الأردن|أردني|العراق|عراقي|لبنان|لبناني|مصر|مصري|فلسطين|فلسطيني|اليمن|يمني|السودان|سوداني|ليبيا|ليبي|تونس|تونسي|الجزائر|جزائري|المغرب|مغربي|الخليج|الشرق الأوسط|دول عربية|arab world|middle east|saudi|uae|qatar|kuwait|bahrain|oman|jordan|iraq|lebanon|egypt|palestine|yemen|sudan|libya|tunisia|algeria|morocco/.test(text)) return ['arab', 'عربي وإقليمي'];
  if (/أميركا|أمريكا|الولايات المتحدة|واشنطن|الصين|بريطانيا|فرنسا|ألمانيا|أوروبا|الاتحاد الأوروبي|اليابان|الهند|روسيا|أوكرانيا|صربيا|كوريا|united states|u\.s\.|china|britain|france|germany|europe|japan|india|russia|ukraine|serbia|korea/.test(text)) return ['international', 'دولي'];
  const fallback = article.country || 'international';
  return fallback === 'europe' ? ['international', 'دولي'] :
    fallback === 'arab' ? ['arab', 'عربي وإقليمي'] :
    fallback === 'turkey' ? ['turkey', 'تركيا'] :
    fallback === 'syria' ? ['syria', 'سوريا'] : ['international', 'دولي'];
}

async function allSettledWithConcurrency(items, limit, mapper) {
  return mapWithConcurrency(items, limit, async (item, index) => {
    try { return { status: 'fulfilled', value: await mapper(item, index) }; }
    catch (reason) { return { status: 'rejected', reason }; }
  });
}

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
    const resultsPromise = allSettledWithConcurrency(targets, 2, async country => {
      const url = 'https://news.google.com/rss/search?' + new URLSearchParams({
        q: country.query, hl: 'ar', gl: 'TR', ceid: 'TR:ar'
      }).toString();
      const feed = await parseFeed(url);
      return (feed.items || []).filter(item => (economicMode ? isWithinDays(item, 7) : req.query.mode === 'sources' ? isRecentSourceItem(item) : isRecent(item)) && !/^author:/i.test(cleanHtml(item.title || ''))).slice(0, MAX_ITEMS_PER_FEED).map(item => {
        const rawTitle = cleanHtml(item.title || '');
        const sourceName = item.source?.name || item.creator || publisherFromTitle(rawTitle, 'مصدر إخباري');
        const title = stripPublisherSuffix(rawTitle, sourceName);
        const description = stripPublisherSuffix(cleanHtml(item.contentSnippet || item.content || item.summary || ''), sourceName);
        const combined = `${title} ${description}`;
        return {
          id: stableId(country.id, item.link || title),
          title,
          description: description.slice(0, 420),
          originalTitle: title,
          originalDescription: description.slice(0, 420),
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
    });

    const economicDirectFeeds = [
      { id: 'mubasher-saudi', source: 'مباشر – السوق السعودي', url: 'https://www.mubasher.info/TDWL/rssStoryList.html', country: 'arab', countryName: 'عربي وإقليمي' },
      { id: 'mubasher-egypt', source: 'مباشر – البورصة المصرية', url: 'https://www.mubasher.info/EGX/rssStoryList.html', country: 'arab', countryName: 'عربي وإقليمي' },
      { id: 'mubasher-dubai', source: 'مباشر – سوق دبي المالي', url: 'https://www.mubasher.info/DFM/rssStoryList.html', country: 'arab', countryName: 'عربي وإقليمي' },
      { id: 'mubasher-abu-dhabi', source: 'مباشر – سوق أبوظبي', url: 'https://www.mubasher.info/ADX/rssStoryList.html', country: 'arab', countryName: 'عربي وإقليمي' },
      { id: 'cnbc-business', source: 'CNBC Business', url: 'https://www.cnbc.com/id/10001147/device/rss/rss.html', country: 'international', countryName: 'دولي' },
      { id: 'cnbc-economy', source: 'CNBC Economy', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html', country: 'international', countryName: 'دولي' },
      { id: 'ft-companies', source: 'Financial Times', url: 'https://www.ft.com/companies?format=rss', country: 'international', countryName: 'دولي' },
      { id: 'economist-finance', source: 'The Economist', url: 'https://www.economist.com/finance-and-economics/rss.xml', country: 'international', countryName: 'دولي' }
    ];
    const economicFeeds = economicMode ? [...DIRECT_FEEDS, ...economicDirectFeeds] : DIRECT_FEEDS;
    const directTargets = selected ? economicFeeds.filter(feed => feed.country === selected) : economicFeeds;
    const activePublisherSearches = economicMode ? ECONOMIC_PUBLISHER_SEARCHES : [...PUBLISHER_SEARCHES, ...EXPANDED_PUBLISHER_SEARCHES];
    const publisherTargets = selected ? activePublisherSearches.filter(feed => feed.country === selected) : activePublisherSearches;
    const directResultsPromise = allSettledWithConcurrency(directTargets, 5, async feed => {
      const parsed = await parseFeed(feed.url);
      const selectedItems = (parsed.items || []).filter(item => (economicMode ? isWithinDays(item, 7) : isRecent(item)) && !/^author:/i.test(cleanHtml(item.title || ''))).slice(0, feed.country === 'international' ? 12 : MAX_ITEMS_PER_FEED);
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
          originalTitle,
          originalDescription,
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
    });
    const publisherResultsPromise = allSettledWithConcurrency(publisherTargets, 2, async feed => {
      const url = 'https://news.google.com/rss/search?' + new URLSearchParams({ q: feed.query, hl: 'ar', gl: 'TR', ceid: 'TR:ar' }).toString();
      const parsed = await parseFeed(url);
      const items = (parsed.items || []).filter(item => (economicMode ? isWithinDays(item, 7) : req.query.mode === 'sources' ? isRecentSourceItem(item) : isRecent(item)) && !/^author:/i.test(cleanHtml(item.title || ''))).filter(item => feed.country !== 'syria' || isSyriaRelated(`${item.title || ''} ${item.contentSnippet || ''}`)).slice(0, economicMode ? 22 : MAX_ITEMS_PER_FEED);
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
        originalTitle,
        originalDescription: originalDescription.slice(0, 420),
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
    });
    const [results, directResults, publisherResults] = await Promise.all([resultsPromise, directResultsPromise, publisherResultsPromise]);
    const extraResults = [...directResults, ...publisherResults];
    const articles = [
      ...results.flatMap(r => r.status === 'fulfilled' ? r.value : []),
      ...extraResults.flatMap(r => r.status === 'fulfilled' ? r.value : [])
    ].filter(article => (article.country !== 'syria' || isSyriaRelated(`${article.title || ''} ${article.description || ''}`)) && (!economicMode || isEconomicStory(article.title, article.description)));
    if (economicMode) {
      for (const article of articles) {
        const [desk, name] = inferEconomicDesk(article);
        article.country = desk;
        article.countryName = name;
      }
    }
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
    await mapWithConcurrency(articles, 5, async article => {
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
      const key = (article.translationFailed ? (article.originalTitle || article.url || article.id) : (article.title || '')).toLowerCase()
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
    const unique = [...merged.values()].map(article => {
      const { originalTitle, originalDescription, ...publicArticle } = article;
      return publicArticle;
    }).sort((a, b) => {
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
      note: economicMode ? 'يجمع الرصد الاقتصادي مواد آخر أسبوع لإتاحة تغيير الفترة؛ العرض الافتراضي في القسم هو آخر 3 أيام.' : 'التصنيف والأهمية آليان أوليان، ولا يمثلان تحققاً تحريرياً مستقلاً.'
    });
  } catch (error) {
    return res.status(502).json({ error: 'تعذر جلب الأخبار حالياً', details: error.message });
  }
};
