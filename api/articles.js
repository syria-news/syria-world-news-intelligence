const Parser = require('rss-parser');
const crypto = require('crypto');
const parser = new Parser({ timeout: 6000, headers: { 'User-Agent': 'SyriaNewsIntelligence/1.0 (+editorial monitoring)' } });

// Bound concurrent upstream requests to avoid RSS-provider throttling.
let activeFeedRequests = 0;
const feedRequestQueue = [];
async function parseFeed(url) {
  if (activeFeedRequests >= 16) await new Promise(resolve => feedRequestQueue.push(resolve));
  activeFeedRequests++;
  try { return await parser.parseURL(url); }
  finally { activeFeedRequests--; const next = feedRequestQueue.shift(); if (next) next(); }
}

const SEARCHES = [
  { id:'world-opinion', query:'(تحليل OR مقال رأي OR opinion OR analysis OR editorial) (أوكرانيا OR روسيا OR الصين OR الولايات المتحدة OR أوروبا OR الأمم المتحدة OR العالم)', country:'international', countryName:'دولي' },
  { id:'middle-east-opinion', query:'(تحليل OR رأي OR مقال OR analysis OR opinion) (لبنان OR فلسطين OR العراق OR تركيا OR إيران OR الخليج OR مصر OR السودان OR اليمن)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'syria-opinion-wide', query:'(سوريا OR دمشق OR حلب OR إدلب) (تحليل OR رأي OR مقال OR قراءة OR تحقيق OR commentary OR opinion)', country:'syria', countryName:'سوريا' },
  { id:'europe-america-opinion', query:'(أوروبا OR الاتحاد الأوروبي OR أميركا OR الولايات المتحدة OR بريطانيا OR فرنسا OR ألمانيا) (تحليل OR رأي OR مقال OR opinion OR analysis)', country:'international', countryName:'دولي' },
  { id:'publisher-opinion-arab', query:'(site:aljazeera.net OR site:alarabiya.net OR site:skynewsarabia.com OR site:asharq.com OR site:aawsat.com OR site:almodon.com) (رأي OR تحليل OR مقال)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'publisher-opinion-global', query:'(site:reuters.com OR site:apnews.com OR site:bbc.com OR site:theguardian.com OR site:france24.com) (opinion OR analysis OR commentary)', country:'international', countryName:'دولي' },

  { id: 'syria-editorial', query: '(سوريا OR دمشق OR حلب OR إدلب OR الحسكة) (مقال OR تحليل OR رأي OR قراءة OR وجهة نظر OR commentary OR analysis)', country: 'syria', countryName: 'سوريا' },
  { id: 'regional-editorial', query: '(الشرق الأوسط OR لبنان OR فلسطين OR العراق OR تركيا OR إيران) (مقال OR تحليل OR رأي OR قراءة OR وجهة نظر OR analysis OR opinion)', country: 'arab', countryName: 'عربي وإقليمي' },
  { id: 'publisher-editorial', query: '(سوريا OR الشرق الأوسط) (تحليل OR رأي OR مقال OR analysis OR opinion) (site:alaraby.co.uk OR site:ultrasyria.ultrasawt.com OR site:enabbaladi.net OR site:syria.tv OR site:afp.com OR site:theguardian.com OR site:aljazeera.net OR site:almodon.com)', country: 'syria', countryName: 'سوريا' },
  { id: 'syria-analysis', query: 'سوريا تحليل سياسي OR قراءة سياسية OR مقال رأي OR وجهة نظر', country: 'syria', countryName: 'سوريا' },
  { id: 'syria-publishers', query: '(سوريا OR دمشق OR حلب) (تحليل OR رأي OR مقال OR تحقيق) (site:almodon.com OR site:syria.tv OR site:alaraby.co.uk OR site:aljazeera.net OR site:ultrasyria.ultrasawt.com OR site:enabbaladi.net)', country: 'syria', countryName: 'سوريا' },
  { id: 'regional-analysis', query: '(لبنان OR فلسطين OR العراق OR تركيا OR إيران OR الشرق الأوسط) (تحليل OR رأي OR مقال OR وجهة نظر)', country: 'arab', countryName: 'عربي وإقليمي' },
  // Syrian affairs: specialist research, local reporting and regional policy analysis.
  { id:'syria-carnegie', query:'site:carnegie-mec.org Syria (analysis OR commentary OR policy OR سوريا)', country:'syria', countryName:'سوريا' },
  { id:'syria-ecfr', query:'site:ecfr.eu Syria (analysis OR policy OR commentary)', country:'syria', countryName:'سوريا' },
  { id:'syria-crisisgroup', query:'site:crisisgroup.org Syria (analysis OR report OR commentary)', country:'syria', countryName:'سوريا' },
  { id:'syria-mei', query:'site:mei.edu Syria (analysis OR policy OR commentary)', country:'syria', countryName:'سوريا' },
  { id:'syria-washingtoninstitute', query:'site:washingtoninstitute.org Syria (analysis OR policy OR commentary)', country:'syria', countryName:'سوريا' },
  { id:'syria-atlanticcouncil', query:'site:atlanticcouncil.org Syria (analysis OR commentary OR policy)', country:'syria', countryName:'سوريا' },
  { id:'syria-syriadirect', query:'site:syriadirect.org Syria (analysis OR report OR investigation OR explainer)', country:'syria', countryName:'سوريا' },
  { id:'syria-enabbaladi-analysis', query:'site:enabbaladi.net (تحليل OR رأي OR تحقيق OR قراءة) سوريا', country:'syria', countryName:'سوريا' },
  { id:'syria-almodon-analysis', query:'site:almodon.com (تحليل OR رأي OR مقال OR قراءة) سوريا', country:'syria', countryName:'سوريا' },
  { id:'syria-ultra-analysis', query:'site:ultrasyria.ultrasawt.com (تحليل OR رأي OR مقال OR قراءة)', country:'syria', countryName:'سوريا' },
  // Middle East and regional perspectives.
  { id:'regional-almonitor', query:'site:al-monitor.com (analysis OR opinion OR commentary) Middle East', country:'arab', countryName:'عربي وإقليمي' },
  { id:'regional-middleeasteye', query:'site:middleeasteye.net (analysis OR opinion OR commentary) Middle East', country:'arab', countryName:'عربي وإقليمي' },
  { id:'regional-jadaliyya', query:'site:jadaliyya.com (analysis OR commentary OR opinion) Arab OR Middle East', country:'arab', countryName:'عربي وإقليمي' },
  { id:'regional-arabcenter', query:'site:arabcenterdc.org (analysis OR policy OR commentary) Middle East', country:'arab', countryName:'عربي وإقليمي' },
  { id:'regional-aljazeera-center', query:'site:studies.aljazeera.net (تحليل OR دراسة OR ورقة OR سوريا OR الشرق الأوسط)', country:'arab', countryName:'عربي وإقليمي' },
  { id:'regional-national', query:'site:thenationalnews.com (analysis OR opinion OR commentary) Middle East OR Gulf', country:'arab', countryName:'عربي وإقليمي' },
  { id:'regional-arabnews', query:'site:arabnews.com (opinion OR analysis OR commentary) Middle East', country:'arab', countryName:'عربي وإقليمي' },
  { id:'regional-chatham', query:'site:chathamhouse.org Middle East (analysis OR research OR commentary)', country:'arab', countryName:'عربي وإقليمي' },
  // Europe and America: research institutes and established editorial desks.
  { id:'world-foreignaffairs', query:'site:foreignaffairs.com (analysis OR essay OR opinion) world OR foreign policy', country:'international', countryName:'دولي' },
  { id:'world-cfr', query:'site:cfr.org (analysis OR expert brief OR backgrounder) world OR foreign policy', country:'international', countryName:'دولي' },
  { id:'world-brookings', query:'site:brookings.edu (analysis OR commentary OR policy) international OR world', country:'international', countryName:'دولي' },
  { id:'world-csis', query:'site:csis.org (analysis OR commentary OR report) world OR international', country:'international', countryName:'دولي' },
  { id:'world-ecfr', query:'site:ecfr.eu (analysis OR commentary OR policy) Europe OR world', country:'international', countryName:'دولي' },
  { id:'world-ft-analysis', query:'site:ft.com (analysis OR opinion OR big read) world OR Europe OR United States', country:'international', countryName:'دولي' },
  { id:'world-guardian-opinion', query:'site:theguardian.com/commentisfree (world OR Europe OR America) opinion', country:'international', countryName:'دولي' },
  { id:'world-bbc-analysis', query:'site:bbc.com/news (analysis OR explainer OR in-depth) world OR Europe', country:'international', countryName:'دولي' },
  { id:'world-economist', query:'site:economist.com (analysis OR briefing OR leaders) world OR Europe OR America', country:'international', countryName:'دولي' },
  { id:'world-iiss', query:'site:iiss.org (analysis OR strategic commentary) world OR security OR international', country:'international', countryName:'دولي' },
  // Additional global editorial desks and research institutes.
  { id:'world-reuters-analysis', query:'site:reuters.com (analysis OR explainer OR special report OR insight) world OR Europe OR United States', country:'international', countryName:'دولي' },
  { id:'world-ap-analysis', query:'site:apnews.com (analysis OR explainer OR news analysis) world OR Europe OR United States', country:'international', countryName:'دولي' },
  { id:'world-bbc-explainers', query:'site:bbc.com/news (analysis OR explainer OR in-depth) Europe OR United States OR global', country:'international', countryName:'دولي' },
  { id:'world-guardian-analysis', query:'site:theguardian.com/world (analysis OR opinion OR long read) Europe OR America OR global', country:'international', countryName:'دولي' },
  { id:'world-ft-analysis-extra', query:'site:ft.com (analysis OR opinion OR big read) Europe OR United States OR global', country:'international', countryName:'دولي' },
  { id:'world-nyt-analysis', query:'site:nytimes.com (analysis OR opinion OR news analysis) world OR Europe OR United States', country:'international', countryName:'دولي' },
  { id:'world-conversation', query:'site:theconversation.com (analysis OR explainer OR expert) international OR Europe OR world', country:'international', countryName:'دولي' },
  { id:'world-foreignpolicy', query:'site:foreignpolicy.com (analysis OR opinion OR dispatch) global OR Europe OR United States', country:'international', countryName:'دولي' },
  { id:'world-foreignaffairs-extra', query:'site:foreignaffairs.com (essay OR analysis OR review) foreign policy OR world', country:'international', countryName:'دولي' },
  { id:'world-politico-europe', query:'site:politico.eu (analysis OR briefing OR policy) Europe OR Brussels', country:'international', countryName:'دولي' },
  { id:'world-euronews-analysis', query:'site:euronews.com (analysis OR explainer OR in-depth) Europe OR world', country:'international', countryName:'دولي' },
  { id:'world-dw-analysis', query:'site:dw.com/en (analysis OR background OR explainer) world OR Europe', country:'international', countryName:'دولي' },
  { id:'world-france24-analysis', query:'site:france24.com/en (analysis OR explainer OR perspective) world OR Europe', country:'international', countryName:'دولي' },
  { id:'world-csis-extra', query:'site:csis.org (analysis OR commentary OR report) international OR Europe OR global', country:'international', countryName:'دولي' },
  { id:'world-brookings-extra', query:'site:brookings.edu (analysis OR policy brief OR commentary) international OR Europe OR global', country:'international', countryName:'دولي' },
  { id:'world-chatham-extra', query:'site:chathamhouse.org (analysis OR research OR commentary) global OR Europe OR international', country:'international', countryName:'دولي' },
  { id:'world-ecfr-extra', query:'site:ecfr.eu (analysis OR commentary OR policy) Europe OR global', country:'international', countryName:'دولي' },
  { id:'world-lowy', query:'site:lowyinstitute.org (analysis OR commentary OR research) Asia Pacific OR global', country:'international', countryName:'دولي' },
  { id:'world-africa-center', query:'site:africacenter.org (analysis OR research OR commentary) Africa OR security', country:'international', countryName:'دولي' },
  { id:'world-rand', query:'site:rand.org (research OR analysis OR commentary) international OR global security', country:'international', countryName:'دولي' },
  { id:'world-atlanticcouncil', query:'site:atlanticcouncil.org (analysis OR commentary OR report) global OR Europe OR United States', country:'international', countryName:'دولي' },
  { id:'world-wilsoncenter', query:'site:wilsoncenter.org (analysis OR commentary OR research) world OR international', country:'international', countryName:'دولي' },
  { id:'world-voa-analysis', query:'site:voanews.com (analysis OR explainer OR special report) world OR Africa OR Asia', country:'international', countryName:'دولي' },
  { id:'world-foreignpolicy-europe', query:'site:politico.com (analysis OR briefing OR policy) Europe OR United States', country:'international', countryName:'دولي' },
  { id:'world-arabic-global-analysis', query:'(تحليل OR رأي OR مقال OR قراءة OR تقرير OR تحقيق) (أميركا OR أوروبا OR الصين OR روسيا OR أوكرانيا OR أفريقيا OR آسيا OR الأمم المتحدة)', country:'international', countryName:'دولي' },
  { id:'world-english-global-analysis', query:'(analysis OR opinion OR commentary OR explainer OR briefing OR report) (United States OR Europe OR China OR Russia OR Ukraine OR Africa OR Asia)', country:'international', countryName:'دولي' },
  { id:'world-europe-opinion', query:'(تحليل OR رأي OR مقال OR analysis OR opinion) (الاتحاد الأوروبي OR بريطانيا OR فرنسا OR ألمانيا OR إيطاليا OR إسبانيا)', country:'international', countryName:'دولي' },
  { id:'world-us-opinion', query:'(تحليل OR رأي OR مقال OR analysis OR opinion) (الولايات المتحدة OR واشنطن OR البيت الأبيض OR الكونغرس)', country:'international', countryName:'دولي' },
  { id:'world-asia-africa-analysis', query:'(analysis OR opinion OR commentary OR تحليل OR رأي) (Asia OR Africa OR China OR India OR Japan OR Nigeria OR South Africa)', country:'international', countryName:'دولي' },
  { id:'world-global-institutes', query:'(analysis OR research OR policy brief OR report) (site:brookings.edu OR site:csis.org OR site:chathamhouse.org OR site:rand.org OR site:lowyinstitute.org)', country:'international', countryName:'دولي' }
];
const GUARDIAN_OPINION = 'https://www.theguardian.com/commentisfree/rss';
const ALMODON_RSS = 'https://www.almodon.com/rss';
const MAX_AGE_DAYS = 30;
const MAX_ITEMS_PER_SEARCH = 45;
function clean(value='') { return String(value).replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim(); }
function recent(item) {
  const date = new Date(item.isoDate || item.pubDate || 0).getTime();
  return !date || (Number.isFinite(date) && Date.now()-date <= MAX_AGE_DAYS*86400000);
}
function isSyria(text) {
  return /سوريا|السوري|السورية|دمشق|حلب|حمص|حماة|إدلب|درعا|السويداء|دير الزور|الرقة|الحسكة|القامشلي|اللاذقية|طرطوس|syria|syrian|damascus|aleppo/i.test(text || '');
}
function isRegional(text) {
  return /الشرق الأوسط|لبنان|بيروت|فلسطين|غزة|الضفة|العراق|بغداد|تركيا|أنقرة|إيران|طهران|الأردن|عمّان|الخليج|اليمن|السودان|مصر|ليبيا|middle east|lebanon|palestine|iraq|turkey|iran|jordan|gulf|yemen|sudan|egypt/i.test(text || '');
}
function countryOf(text, fallback) {
  return isSyria(text) ? 'syria' : fallback;
}
function important(text) {
  return /تحليل معمق|قراءة سياسية|مقال رأي|وجهة نظر|تحقيق|long read|analysis|opinion|editorial/i.test(text) ? 'مهم' : 'عادي';
}
function authorOf(item) {
  const creator = item.creator || item.author || item['dc:creator'];
  if (creator) return clean(creator);
  const title = String(item.title || '');
  const match = title.match(/\s[|–—-]\s([^|–—-]+)$/);
  return match ? clean(match[1]) : 'غير محدد';
}
async function mapWithConcurrency(items, limit, mapper) {
  const output = new Array(items.length);
  let next = 0;
  const workers = Array.from({length:Math.min(limit,items.length)}, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      output[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return output;
}
async function translateToArabic(value) {
  const text=String(value||'').trim();
  // Translate English or mixed-language text; Arabic-only content passes through unchanged.
  if(!text || !/[A-Za-z]/.test(text)) return text;
  try {
    const url='https://translate.googleapis.com/translate_a/single?'+new URLSearchParams({client:'gtx',sl:'auto',tl:'ar',dt:'t',q:text.slice(0,1300)}).toString();
    const response=await fetch(url,{signal:AbortSignal.timeout(8000)});
    if(!response.ok) return '';
    const payload=await response.json();
    return (payload[0]||[]).map(part=>part[0]||'').join('').trim();
  } catch { return ''; }
}
module.exports = async (req,res) => {
  res.setHeader('Cache-Control','s-maxage=600, stale-while-revalidate=1200');
  if (req.method !== 'GET') return res.status(405).json({error:'Method not allowed'});
  try {
    const jobs = SEARCHES.map(async feed => {
      const url = 'https://news.google.com/rss/search?' + new URLSearchParams({q:feed.query,hl:'ar',gl:'TR',ceid:'TR:ar'}).toString();
      const parsed = await parseFeed(url);
      return (parsed.items || []).filter(recent).filter(item => {
        const text = (item.title || '')+' '+(item.contentSnippet || '');
        if (feed.country === 'syria') return isSyria(text);
        if (feed.country === 'arab') return isRegional(text) && !isSyria(text);
        // International desks may cover the Middle East too; keep them in the global analysis lane unless the item is specifically Syria-focused.
        return !isSyria(text);
      }).slice(0,MAX_ITEMS_PER_SEARCH).map(item => {
        const rawTitle = clean(item.title || '');
        const suffix = rawTitle.match(/\s(?:-|–|—|\|)\s*([^|–—-]+)$/);
        const sourceName = item.source?.name || (suffix ? clean(suffix[1]) : 'مصدر صحفي');
        const title = !item.source?.name && suffix ? rawTitle.slice(0, suffix.index).trim() : rawTitle;
        const description = clean(item.contentSnippet || item.content || item.summary || '').slice(0,520);
        const combined = title + ' ' + description;
        return {
          id: crypto.createHash('sha1').update(item.link || title).digest('hex').slice(0,18),
          title, description, url:item.link || '', source:sourceName,
          author:(item.creator || item.author || item['dc:creator']) ? clean(item.creator || item.author || item['dc:creator']) : 'غير محدد', publishedAt:item.isoDate || item.pubDate || null,
          country:countryOf(combined,feed.country), countryName:countryOf(combined,feed.country)==='syria'?'سوريا':feed.countryName,
          kind:/رأي|opinion|commentary/i.test(combined)?'رأي':/تحليل|analysis|قراءة/i.test(combined)?'تحليل':'مقال',
          importance:important(combined)
        };
      });
    });
    const almodonJob = parseFeed(ALMODON_RSS).then(feed => (feed.items || [])
      .filter(recent)
      .filter(item => isSyria((item.title || '')+' '+(item.contentSnippet || '')) || isRegional((item.title || '')+' '+(item.contentSnippet || '')))
      .slice(0,45).map(item => {
        const title=clean(item.title || ''), description=clean(item.contentSnippet || item.content || '').slice(0,520);
        const combined=title+' '+description;
        return {
          id:crypto.createHash('sha1').update(item.link || title).digest('hex').slice(0,18),
          title, description, url:item.link || '', source:'جريدة المدن', author:authorOf(item),
          publishedAt:item.isoDate || item.pubDate || null,
          country:countryOf(combined,'arab'),
          countryName:countryOf(combined,'arab')==='syria'?'سوريا':'عربي وإقليمي',
          kind:/تحليل|رأي|مقال|قراءة/i.test(combined)?'تحليل/رأي':'مادة صحفية',
          importance:important(combined)
        };
      }));
    const guardianJob = parseFeed(GUARDIAN_OPINION).then(feed => (feed.items || []).filter(recent).slice(0,30).map(item => {
      const title=clean(item.title || ''), description=clean(item.contentSnippet || item.content || '').slice(0,520);
      return { id:crypto.createHash('sha1').update(item.link || title).digest('hex').slice(0,18), title, description, url:item.link || '', source:'The Guardian', author:authorOf(item), publishedAt:item.isoDate || item.pubDate || null, country:'international', countryName:'دولي', kind:'رأي', importance:'مهم' };
    }));
    const editorialDirectFeed = (url, source, kind='تحليل/رأي') => parseFeed(url).then(feed => (feed.items || []).filter(recent).slice(0,35).map(item => {
      const title = clean(item.title || '');
      const description = clean(item.contentSnippet || item.content || item.summary || '').slice(0,520);
      const combined = title + ' ' + description;
      return {
        id: crypto.createHash('sha1').update(item.link || title).digest('hex').slice(0,18),
        title, description, url:item.link || '', source, author:authorOf(item),
        publishedAt:item.isoDate || item.pubDate || null,
        country:'international', countryName:'دولي', kind,
        importance:important(combined)
      };
    }));
    const conversationJob = editorialDirectFeed('https://theconversation.com/global/articles.atom','The Conversation','تحليل');
    const foreignPolicyJob = editorialDirectFeed('https://foreignpolicy.com/feed/','Foreign Policy','تحليل/رأي');
    const projectSyndicateJob = editorialDirectFeed('https://www.project-syndicate.org/rss','Project Syndicate','رأي');
    const results = await Promise.allSettled([...jobs,guardianJob,almodonJob,conversationJob,foreignPolicyJob,projectSyndicateJob]);
    const rawArticles = results.flatMap(result => result.status==='fulfilled'?result.value:[]);
    // Deduplicate on stable source identity BEFORE translation. Never dedupe on translated titles:
    // translation failures can otherwise give unrelated articles the same fallback title.
    const rawUnique = [...new Map(rawArticles.filter(a=>a.title).map(a=>[a.url || a.id || (a.title+'|'+a.source+'|'+a.publishedAt),a])).values()];
    const articles = await mapWithConcurrency(rawUnique, 8, async item => {
      const [translatedTitle, translatedDescription] = await Promise.all([
        translateToArabic(item.title || ''),
        translateToArabic(item.description || '')
      ]);
      const titleIsArabic = !/[A-Za-z]/.test(item.title || '');
      const descriptionIsArabic = !/[A-Za-z]/.test(item.description || '');
      return {
        ...item,
        originalTitle: item.title,
        originalDescription: item.description,
        title: translatedTitle || (titleIsArabic ? item.title : 'تعذرت ترجمة عنوان المقال حالياً'),
        description: translatedDescription || (descriptionIsArabic ? item.description : 'تعذرت ترجمة ملخص المقال حالياً؛ يمكنك فتح المصدر الأصلي للاطلاع على النص.')
      };
    });
    const uniqueItems = articles;
    // Do not let the Syria and Arab lanes consume the global-analysis quota.
    // Keep a separate editorial quota for each lane, then let the UI sort within it.
    const editorialBuckets = { syria: [], arab: [], international: [] };
    for (const item of uniqueItems) {
      const lane = item.country === 'syria' ? 'syria' : item.country === 'arab' ? 'arab' : 'international';
      editorialBuckets[lane].push(item);
    }
    const editorialSort = (a,b) =>
      ({'مهم':0,'عادي':1}[a.importance] ?? 2) - ({'مهم':0,'عادي':1}[b.importance] ?? 2) ||
      new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0);
    for (const lane of Object.values(editorialBuckets)) lane.sort(editorialSort);
    const unique = [
      ...editorialBuckets.syria.slice(0,100),
      ...editorialBuckets.arab.slice(0,100),
      ...editorialBuckets.international.slice(0,100)
    ];
    return res.status(200).json({articles:unique,total:unique.length,updatedAt:new Date().toISOString(),failedFeeds:results.filter(r=>r.status==='rejected').length,note:'تجميع آلي أولي للمقالات والتحليلات؛ يلزم تقييم تحريري للأهمية قبل الاعتماد.'});
  } catch(error) {
    return res.status(502).json({error:'تعذر جلب المقالات حالياً',details:error.message});
  }
};
