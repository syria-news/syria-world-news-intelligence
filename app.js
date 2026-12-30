const $ = (id) => document.getElementById(id);
const state = { articles: [], countries: [], selectedCountry: 'all', timeRange: '24h', economicTimeRange: '3d', editorialTimeRange: '7d', view: 'all', saved: new Set(JSON.parse(localStorage.getItem('syria-saved') || '[]')), updatedAt: null, sources: [], sourceArticles: [], sourcePosts: [], socialPlatformStatus: {}, sourceFeedPosts: [], sourceFilter: 'all', sourceGroupFilter: 'all', sourceSort: 'latest', editorialItems: [], trendingFilter: 'all', trendingRegion: 'all' };
state.economicArticles = [];
let economicLoading = false;
const REFRESH_INTERVAL = 5 * 60 * 1000;
const ALERTS_KEY='alain-alerts-v1', WATCH_KEY='alain-watchwords-v1', NOTIFY_KEY='alain-browser-notifications-v1';
let alertItems=JSON.parse(localStorage.getItem(ALERTS_KEY)||'[]');
let watchWords=JSON.parse(localStorage.getItem(WATCH_KEY)||'[]');
let notificationEnabled=localStorage.getItem(NOTIFY_KEY)==='true';
let alertBaselineReady=false;
let knownArticleIds=new Set();

let lastSuccessfulLoad = 0;
let isLoading = false;
let sourcesLoadPromise = null;
let lastSourcesLoad = 0;
let countryEnrichmentPromise = null;

function escapeHtml(value = '') { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function relativeDate(value) {
  if (!value) return 'تاريخ غير متاح';
  const date = new Date(value); if (Number.isNaN(date.getTime())) return 'تاريخ غير متاح';
  return new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Damascus' }).format(date);
}
function relativeAge(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return 'نُشر الآن';
  if (minutes < 60) return 'منذ ' + minutes + ' ' + (minutes === 1 ? 'دقيقة' : minutes === 2 ? 'دقيقتين' : 'دقائق');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return 'منذ ' + (hours === 1 ? 'ساعة' : hours === 2 ? 'ساعتين' : hours + ' ساعات');
  const days = Math.floor(hours / 24);
  if (days < 30) return 'منذ ' + (days === 1 ? 'يوم' : days === 2 ? 'يومين' : days + ' أيام');
  const months = Math.floor(days / 30);
  if (months < 12) return 'منذ ' + (months === 1 ? 'شهر' : months === 2 ? 'شهرين' : months + ' أشهر');
  const years = Math.floor(months / 12);
  return 'منذ ' + (years === 1 ? 'سنة' : years === 2 ? 'سنتين' : years + ' سنوات');
}
function publicationMeta(value) {
  if (!value) return '<span class="publication-date unavailable">تاريخ النشر غير متاح</span>';
  const date = new Date(value); if (Number.isNaN(date.getTime())) return '<span class="publication-date unavailable">تاريخ النشر غير متاح</span>';
  const dateText = new Intl.DateTimeFormat('ar', { day:'numeric', month:'long', year:'numeric', timeZone:'Asia/Damascus' }).format(date);
  const timeText = new Intl.DateTimeFormat('ar', { hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'Asia/Damascus' }).format(date);
  return '<span class="relative-age">'+relativeAge(value)+'</span><span class="publication-date"><b>تاريخ النشر</b><strong>'+dateText+'</strong></span><span class="publication-time"><b>الوقت</b><strong>'+timeText+'</strong><small>توقيت دمشق</small></span>';
}
async function loadMarkets() {
  const host = $('market-strip');
  if (!host) return;
  host.innerHTML = '<span class="market-loading">جاري تحديث الأسواق…</span>';
  try {
    const response = await fetch('/api/markets');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'تعذر جلب الأسواق');
    const items = data.items || [];
    host.innerHTML = items.map(item => `<div class="market-item"><span class="market-label">${escapeHtml(item.label)}</span><strong>${escapeHtml(item.value)}</strong><small>${escapeHtml(item.unit || '')}</small><small class="market-quote-age">${item.timestamp ? relativeAge(item.timestamp) : 'وقت التسعير غير متاح'}</small></div>`).join('') + `<span class="market-updated">بيانات إرشادية · ${data.failed ? 'بعض الأسعار غير متاحة' : 'المصادر متصلة'}</span>`;
    host.title = 'وقت آخر جلب للبيانات: ' + relativeDate(data.updatedAt);
  } catch (error) {
    host.innerHTML = '<span class="market-loading">تعذر تحديث مؤشرات الأسواق</span>';
  }
}
function updateClock() {
  const now = new Date();
  $('clock-label').textContent = new Intl.DateTimeFormat('ar', { hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23', timeZone:'Asia/Damascus' }).format(now);
  $('today-label').textContent = new Intl.DateTimeFormat('ar', { weekday:'long', day:'numeric', month:'long', year:'numeric', timeZone:'Asia/Damascus' }).format(now);
}
function renderCountries() {
  const allButton = `<button class="country-btn ${state.selectedCountry === 'all' ? 'selected' : ''}" data-country="all"><i></i>الجميع</button>`;
  $('country-list').innerHTML = allButton + state.countries.map(c => `<button class="country-btn ${state.selectedCountry === c.id ? 'selected' : ''}" data-country="${c.id}"><i></i>${escapeHtml(c.name)}</button>`).join('');
  document.querySelectorAll('[data-country]').forEach(btn => btn.addEventListener('click', () => {
    state.selectedCountry = btn.dataset.country;
    renderCountries();
    if (state.view === 'articles') renderArticles(); else if (state.view === 'trending') renderTrending(); else loadNews();
  }));
}
function newsRegionRank(country) {
  if (country === 'syria') return 0;
  if (['arab', 'turkey', 'lebanon', 'iran', 'israel'].includes(country)) return 1;
  if (['international', 'usa', 'russia', 'un', 'europe'].includes(country)) return 2;
  return 3;
}
function isRegionalNewsCountry(country) {
  return ['arab', 'turkey', 'lebanon', 'iran', 'israel'].includes(country);
}
function isInternationalNewsCountry(country) {
  return ['international', 'usa', 'russia', 'un', 'europe'].includes(country);
}
function selectedPeriodCutoff() {
  const durations = { '24h': 24 * 60 * 60 * 1000, '3d': 3 * 24 * 60 * 60 * 1000, '7d': 7 * 24 * 60 * 60 * 1000 };
  const activeRange = state.view === 'economic' ? state.economicTimeRange : state.timeRange;
  return Date.now() - (durations[activeRange] || durations['24h']);
}
function isWithinSelectedPeriod(item) {
  const published = new Date(item.publishedAt || '').getTime();
  return Number.isFinite(published) && published >= selectedPeriodCutoff() && published <= Date.now() + 5 * 60 * 1000;
}
function periodLabel() { const range = state.view === 'economic' ? state.economicTimeRange : state.timeRange; return range === '7d' ? 'آخر أسبوع' : range === '3d' ? 'آخر 3 أيام' : 'آخر 24 ساعة'; }
function getFiltered() {
  let list = [...state.articles].filter(isWithinSelectedPeriod);
  if (state.selectedCountry !== 'all') list = list.filter(a => a.country === state.selectedCountry);
  if (state.view === 'urgent') list = list.filter(a => a.importance !== 'عادي');
  if (state.view === 'saved') list = list.filter(a => state.saved.has(a.id));
  const q = $('search').value.trim().toLowerCase();
  if (q) list = list.filter(a => `${a.title} ${a.description} ${a.source} ${a.countryName}`.toLowerCase().includes(q));
  if ($('category-filter').value !== 'all') list = list.filter(a => a.category === $('category-filter').value);
  if ($('importance-filter').value !== 'all') list = list.filter(a => a.importance === $('importance-filter').value);
  if ($('sort-filter').value === 'priority') {
    list.sort((a,b) => newsRegionRank(a.country) - newsRegionRank(b.country) || ({'عاجل':0,'مهم':1,'عادي':2}[a.importance] - {'عاجل':0,'مهم':1,'عادي':2}[b.importance]) || new Date(b.publishedAt || 0)-new Date(a.publishedAt || 0));
  } else {
    // Default newsroom view: newest published items first; editorial priority remains an optional sort.
    list.sort((a,b) => new Date(b.publishedAt || 0)-new Date(a.publishedAt || 0));
  }
  return list;
}
function isEconomicNews(item) {
  return (function () {
      const text = `${item.title || ''} ${item.description || ''}`.toLowerCase();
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
    })();
}
function newsCardMarkup(a) {
  const image = (a.media || []).find(item => item.type === 'image' && item.url)?.url;
  const imageHtml = image ? `<a class="news-card-thumb" href="${escapeHtml(image)}" data-news-image data-title="${escapeHtml(a.title || '')}" data-source="${escapeHtml(a.source || 'مصدر إخباري')}" data-article-url="${escapeHtml(a.url || '')}" aria-label="تكبير صورة الخبر"><img loading="lazy" decoding="async" src="${escapeHtml(image)}" alt="صورة مرتبطة بالخبر" onerror="this.closest('.news-card-thumb').remove()"><span class="thumb-zoom-hint" aria-hidden="true">⌕</span></a>` : '';
  return `<article class="news-card ${image ? 'has-news-image' : ''}">${imageHtml}<div class="news-main"><div class="meta-row"><span class="pill">${escapeHtml(a.countryName)}</span><span class="pill relevance">${a.country==='syria'?'أولوية سورية':a.country==='international'?'دولي':'عربي/إقليمي'}</span><span class="pill category">${escapeHtml(a.category)}</span><span class="pill ${a.importance==='عاجل'?'urgent':a.importance==='مهم'?'important':''}">${escapeHtml(a.importance)}</span></div><h4>${escapeHtml(a.title)}</h4>${a.description ? `<p>${escapeHtml(a.description)}</p>` : ''}<div class="news-foot news-foot-enhanced"><div class="publication-meta">${publicationMeta(a.publishedAt)}</div><span class="source-name">المصدر: ${escapeHtml(a.source || 'غير محدد')}</span></div></div><div class="news-actions"><button class="save-btn ${state.saved.has(a.id)?'saved':''}" data-save="${escapeHtml(a.id)}" title="حفظ الخبر">${state.saved.has(a.id)?'★':'☆'}</button>${a.url?`<a class="source-link" href="${escapeHtml(a.url)}" target="_blank" rel="noopener noreferrer">المصدر الأصلي ↗</a>`:''}</div></article>`;
}
function render() {
  if (state.view === 'sources') { renderSources(); return; }
  if (state.view === 'articles') { renderArticles(); return; }
  let list = getFiltered();
  if (state.view === 'economic') { const q=$('search').value.trim().toLowerCase(); list=state.economicArticles.filter(a=>isWithinSelectedPeriod(a) && isEconomicNews(a) && (!q || `${a.title} ${a.description} ${a.source}`.toLowerCase().includes(q)) && ($('importance-filter').value==='all' || a.importance===$('importance-filter').value)); }
  $('stat-total').textContent = state.articles.length;
  $('stat-urgent').textContent = state.articles.filter(a => a.importance === 'عاجل').length;
  $('stat-important').textContent = state.articles.filter(a => a.importance === 'مهم').length;
  $('side-count').textContent = state.articles.length;
  $('results-count').textContent = `${list.length} مادة`;
  $('results-title').textContent = state.view === 'urgent' ? 'العاجل والأخبار المهمة' : state.view === 'saved' ? 'المحفوظات' : state.view === 'economic' ? 'الرصد الاقتصادي' : 'آخر التطورات';
  $('results-subtitle').textContent = `${periodLabel()} · ` + (state.selectedCountry === 'all' ? 'توزيع الأخبار على ثلاثة مسارات تحريرية متزامنة' : `الأخبار المتعلقة بـ ${state.countries.find(c=>c.id===state.selectedCountry)?.name || ''}`);
  if (state.view === 'urgent') {
    // Keep the breaking-news desk genuinely current: never surface an old urgent tag as if it were breaking now.
    const urgentCutoff = Date.now() - 24 * 60 * 60 * 1000;
    const currentUrgent = list.filter(a => {
      const published = new Date(a.publishedAt || '').getTime();
      return a.importance !== 'عادي' && Number.isFinite(published) && published >= urgentCutoff && published <= Date.now() + 5 * 60 * 1000;
    }).sort((a,b) => new Date(b.publishedAt) - new Date(a.publishedAt));
    const urgentLanes = [
      {id:'syria',title:'عواجل سوريا',hint:'آخر 24 ساعة · الأحدث أولاً',items:currentUrgent.filter(a=>a.country==='syria')},
      {id:'arab',title:'عواجل عربي وإقليمي',hint:'آخر 24 ساعة · الأحدث أولاً',items:currentUrgent.filter(a=>isRegionalNewsCountry(a.country))},
      {id:'international',title:'عواجل دولية',hint:'آخر 24 ساعة · الأحدث أولاً',items:currentUrgent.filter(a=>isInternationalNewsCountry(a.country))}
    ];
    const urgentTotal = urgentLanes.reduce((sum,lane)=>sum+lane.items.length,0);
    $('results-count').textContent = urgentTotal + ' مادة';
    $('results-subtitle').textContent = 'مواد مصنّفة عاجلة أو مهمة ومنشورة خلال آخر 24 ساعة فقط';
    $('news-list').innerHTML = '<div class="news-lanes urgent-lanes">'+urgentLanes.map(lane=>'<section class="news-lane lane-'+lane.id+'"><header class="news-lane-head"><div><span class="lane-kicker">'+lane.hint+'</span><h3>'+lane.title+'</h3></div><b>'+lane.items.length+'</b></header><div class="news-lane-scroll">'+(lane.items.length?lane.items.map(newsCardMarkup).join(''):'<div class="lane-empty">لا توجد مواد مصنّفة عاجلة أو مهمة خلال آخر 24 ساعة</div>')+'</div></section>').join('')+'</div>';
    document.querySelectorAll('[data-save]').forEach(btn => btn.addEventListener('click', () => { const id=btn.dataset.save; state.saved.has(id)?state.saved.delete(id):state.saved.add(id); localStorage.setItem('syria-saved',JSON.stringify([...state.saved])); render(); }));
    return;
  }
  const lanes = [
    {id:'syria',title:'سوريا',hint:'الأولوية التحريرية',items:list.filter(a=>a.country==='syria')},
    {id:'arab',title:'عربي وإقليمي',hint:'المنطقة والجوار',items:list.filter(a=>isRegionalNewsCountry(a.country))},
    {id:'international',title:'دولي',hint:'التطورات الدولية',items:list.filter(a=>isInternationalNewsCountry(a.country))}
  ];
  $('news-list').innerHTML = `<div class="news-lanes">${lanes.map(lane=>`<section class="news-lane lane-${lane.id}"><header class="news-lane-head"><div><span class="lane-kicker">${lane.hint}</span><h3>${lane.title}</h3></div><b>${lane.items.length}</b></header><div class="news-lane-scroll">${lane.items.length?lane.items.map(newsCardMarkup).join(''):'<div class="lane-empty">لا توجد مواد ضمن هذا المسار حالياً</div>'}</div></section>`).join('')}</div>`;
  document.querySelectorAll('[data-save]').forEach(btn => btn.addEventListener('click', () => { const id=btn.dataset.save; state.saved.has(id)?state.saved.delete(id):state.saved.add(id); localStorage.setItem('syria-saved',JSON.stringify([...state.saved])); render(); }));
}

function renderArticles() {
  // Articles have their own date range; default to 7 days without inheriting the news desk filter.
  const durations = { '24h': 24 * 60 * 60 * 1000, '3d': 3 * 24 * 60 * 60 * 1000, '7d': 7 * 24 * 60 * 60 * 1000 };
  const editorialCutoff = Date.now() - (durations[state.editorialTimeRange] || durations['7d']);
  let items = [...state.editorialItems].filter(item => { const published = new Date(item.publishedAt || '').getTime(); return Number.isFinite(published) && published >= editorialCutoff && published <= Date.now() + 5 * 60 * 1000; });
  if (state.selectedCountry !== 'all') items = items.filter(item => item.country === state.selectedCountry);
  const q = $('search').value.trim().toLowerCase();
  if (q) items = items.filter(item => `${item.title} ${item.description} ${item.source} ${item.author || ''}`.toLowerCase().includes(q));
  if ($('importance-filter').value !== 'all') items = items.filter(item => item.importance === $('importance-filter').value);
  items.sort((a,b) => ({syria:0,arab:1,international:2}[a.country] ?? 3) - ({syria:0,arab:1,international:2}[b.country] ?? 3) || ({'مهم':0,'عادي':1}[a.importance] ?? 2) - ({'مهم':0,'عادي':1}[b.importance] ?? 2) || new Date(b.publishedAt || 0)-new Date(a.publishedAt || 0));
  const europeAmerica = item => /أوروبا|أوروبي|بريطانيا|بريطاني|فرنسا|فرنسي|ألمانيا|ألماني|إيطاليا|إيطالي|إسبانيا|إسباني|الاتحاد الأوروبي|واشنطن|الولايات المتحدة|أميركا|أمريكا|كندا|البيت الأبيض|الكونغرس|الناتو|europe|european|britain|british|uk\\b|france|french|germany|german|italy|italian|spain|spanish|european union|washington|united states|u\.s\.|america|canada|white house|congress|nato/i.test((item.originalTitle||item.title||'')+' '+(item.originalDescription||item.description||'')+' '+(item.source||''));
  const lanes = [
    {id:'syria',title:'سوريا',hint:'مقالات وتحليلات سورية',items:items.filter(item=>item.country==='syria')},
    {id:'arab',title:'الشرق الأوسط',hint:'المنطقة والجوار',items:items.filter(item=>item.country==='arab')},
    {id:'europe-america',title:'أوروبا وأميركا',hint:'أخبار وقراءات غربية',items:items.filter(item=>item.country==='international' && europeAmerica(item))},
    {id:'international',title:'دولي وإقليمي',hint:'ملفات العالم والتطورات الدولية',items:items.filter(item=>item.country==='international' && !europeAmerica(item))}
  ];
  $('results-title').textContent = 'المقالات والتحليلات';
  $('results-subtitle').textContent = 'أربع نوافذ تحريرية: سوريا، الشرق الأوسط، أوروبا وأميركا، ودولي وإقليمي';
  $('results-count').textContent = items.length + ' مادة';
  $('stat-total').textContent = items.length;
  $('stat-urgent').textContent = '—';
  $('stat-important').textContent = items.filter(item => item.importance === 'مهم').length;
  $('status').className = 'status-message';
  $('status').textContent = 'مواد المقالات تُجمع آلياً من خلاصات ومصادر منشورة. التصنيف الجغرافي آلي وأولي ويحتاج مراجعة تحريرية.';
  const card = item => `<article class="news-card editorial-card"><div class="news-main"><div class="meta-row"><span class="pill">${escapeHtml(item.countryName || 'دولي')}</span><span class="pill category">${escapeHtml(item.kind || 'مقال وتحليل')}</span><span class="pill ${item.importance==='مهم'?'important':''}">${escapeHtml(item.importance || 'عادي')}</span></div><h4>${escapeHtml(item.title)}</h4>${item.description ? `<p>${escapeHtml(item.description)}</p>` : ''}<div class="news-foot news-foot-enhanced"><div class="publication-meta">${publicationMeta(item.publishedAt)}</div><span>الكاتب: ${escapeHtml(item.author || 'غير محدد')}</span><span>الناشر: ${escapeHtml(item.source || 'غير محدد')}</span></div></div><div class="news-actions">${item.url ? `<a class="source-link" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">قراءة المقال الأصلي ↗</a>` : ''}</div></article>`;
  $('news-list').innerHTML = '<div class="news-lanes editorial-lanes">'+lanes.map(lane=>'<section class="news-lane lane-'+lane.id+'"><header class="news-lane-head"><div><span class="lane-kicker">'+lane.hint+'</span><h3>'+lane.title+'</h3></div><b>'+lane.items.length+'</b></header><div class="news-lane-scroll">'+(lane.items.length?lane.items.map(card).join(''):'<div class="lane-empty">لا توجد مقالات ضمن هذا المسار حالياً</div>')+'</div></section>').join('')+'</div>';
}
async function loadArticles() {
  $('status').className = 'status-message';
  $('status').textContent = 'جارٍ جمع المقالات والتحليلات...';
  try {
    const response = await fetch('/api/articles');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'تعذر جلب المقالات');
    state.editorialItems = data.articles || [];
    $('updated-label').textContent = `آخر تحديث للمقالات: ${relativeDate(data.updatedAt)}`;
    renderArticles();
  } catch (error) {
    $('status').className = 'status-message error';
    $('status').textContent = `${error.message}. يمكن إعادة المحاولة من زر تحديث الرصد.`;
  }
}

function sourceMatchesArticle(source, article) {
  const aliases = {'aawsat':['الشرق الأوسط','asharq al-awsat'],'afp':['فرانس برس','وكالة فرانس برس','AFP'],'guardian':['الغارديان','The Guardian'],'enab-baladi':['عنب بلدي','Enab Baladi'],'alaraby-newspaper':['العربي الجديد','Alaraby Aljadeed'],'ultra-syria':['ألترا سوريا','Ultra Syria'],'syria-tv':['تلفزيون سوريا','Syria TV'],'almodon':['المدن','Almodon'],'reuters':['رويترز','Reuters'],'ap':['أسوشيتد برس','Associated Press','AP News'],'bbc':['بي بي سي','BBC'],'skynewsarabia':['سكاي نيوز عربية','Sky News Arabia'],'aljazeera-arabic':['الجزيرة','Al Jazeera'],'sana':['سانا','SANA'],'central-bank':['مصرف سورية المركزي','Central Bank of Syria'],'spc':['الشركة السورية للبترول','SPC'],'syrian-tv':['قناة السورية','Syrian TV'],'alikhbariah-syria':['الإخبارية السورية','Alikhbariah Syria']};
  const publisher = String(article.source || '').toLowerCase().normalize('NFKC').replace(/[^\\p{L}\\p{N}]+/gu,'');
  const terms = (aliases[source.id] || [source.name]).map(term => String(term).toLowerCase().normalize('NFKC').replace(/[^\\p{L}\\p{N}]+/gu,''));
  if (publisher && terms.some(term => term && (publisher === term || publisher.includes(term)))) return true;
  const website = (source.platforms || []).find(p => !['Telegram','X','Facebook','Instagram','YouTube','TikTok','WhatsApp'].includes(p.name));
  if (website?.url && article.url) {
    try { const host = new URL(website.url).hostname.replace(/^www\./,''); const articleHost = new URL(article.url).hostname.replace(/^www\./,''); if (host && (articleHost === host || articleHost.endsWith('.'+host))) return true; } catch {}
  }
  return false;
}
function sourceHasPlatform(source, type) {
  return (source.platforms || []).some(platform => type === 'website'
    ? ['الموقع','الموقع الرسمي','Website','RSS','الموقع الإلكتروني'].includes(platform.name)
    : platform.name === type);
}
function recentForSource(source) {
  const telegram = state.sourcePosts.filter(post => post.sourceId === source.id || (post.sourceName && post.sourceName === source.name)).map(post => ({...post, materialType:post.platform || 'منشور اجتماعي'}));
  const searched = (state.sourceFeedPosts||[]).filter(post => post.sourceId === source.id).map(post => ({...post,materialType:'خبر من المصدر'}));
  const articles = state.sourceArticles.filter(item => sourceMatchesArticle(source, item)).map(item => ({...item, materialType:'خبر من موجز الرصد'}));
  const isPerson = source.group === 'ناشطون وصحفيون سوريون';
  const cutoff = Date.now() - (isPerson ? 72 : 7 * 24) * 60 * 60 * 1000;
  const now = Date.now() + 5 * 60 * 1000;
  const seen = new Set();
  return [...telegram,...searched,...articles].filter(item => {
    const published = new Date(item.publishedAt || item.observedAt || '').getTime();
    if (!Number.isFinite(published) || published < cutoff || published > now) return false;
    const key=item.url || (item.title||'')+(item.publishedAt||'');
    if(seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a,b)=>new Date(b.publishedAt||b.observedAt)-new Date(a.publishedAt||a.observedAt)).slice(0,5);
}
function latestForSource(source) { return recentForSource(source)[0] || null; }
function sourceMonitoringNote(source) {
  const platforms = source.platforms || [];
  const xStat = (state.socialPlatformStatus?.X?.sources || []).find(item => item.sourceId === source.id);
  const fbStat = (state.socialPlatformStatus?.Facebook?.sources || []).find(item => item.sourceId === source.id);
  const notes = [];
  if (platforms.some(item => item.name === 'X')) {
    if (xStat?.status === 'missing-token') notes.push('X: الرصد الآلي غير مفعّل؛ يلزم إضافة X_BEARER_TOKEN إلى إعدادات Vercel للمعاينة.');
    else if (xStat?.status === 'permission-denied') notes.push('X: تعذّر الوصول؛ تحقق من صلاحية رمز API.');
    else if (xStat?.status === 'request-failed') notes.push('X: فشل الجلب؛ ' + (xStat.error || 'خطأ في الاتصال بواجهة X API.'));
    else if (xStat?.status === 'no-recent-items') notes.push('X: تم فحص الحساب ولم تظهر منشورات خلال آخر 72 ساعة.');
  }
  if (platforms.some(item => item.name === 'Facebook')) {
    if (fbStat?.status === 'personal-profile-not-supported') notes.push('Facebook: هذا حساب شخصي؛ لا تتيح Graph API رصد منشوراته آلياً دون تفويض صاحبه.');
    else if (fbStat?.status === 'needs-page-type-confirmation') notes.push('Facebook: لم نتحقق بعد إن كان الرابط صفحة عامة أم حساباً شخصياً' + (state.socialPlatformStatus?.Facebook?.status === 'missing-token' ?، '، ورمز Meta غير مهيأ.' : '؛ لذلك لم يبدأ جلب المنشورات.'));
    else if (fbStat?.status === 'missing-token') notes.push('Facebook: الصفحة العامة تحتاج رمز وصول Meta وصلاحية قراءة المحتوى.');
    else if (fbStat?.status === 'permission-denied') notes.push('Facebook: رفضت Meta الوصول؛ راجع صلاحيات التطبيق.');
    else if (fbStat?.status === 'invalid-token') notes.push('Facebook: رمز Meta غير صالح أو منتهي.');
    else if (fbStat?.status === 'request-failed') notes.push('Facebook: تعذر الجلب؛ ' + (fbStat.error || 'خطأ في الاتصال.'));
    else if (fbStat?.status === 'no-recent-items') notes.push('Facebook: تم فحص الصفحة ولم تظهر منشورات خلال آخر 72 ساعة.');
  }
  if (platforms.some(item => item.name === 'Instagram')) notes.push('Instagram: الرابط محفوظ، لكن جلب المنشورات غير مفعّل حالياً.');
  return notes.join(' ');
}
function renderSources() {
  const filtered = state.sources.filter(source => (state.sourceFilter === 'all' || sourceHasPlatform(source, state.sourceFilter)) && (state.sourceGroupFilter === 'all' || source.group === state.sourceGroupFilter));
  const activityTime = source => {
    const latest = latestForSource(source);
    const value = latest?.publishedAt || latest?.observedAt;
    const timestamp = value ? new Date(value).getTime() : 0;
    return Number.isFinite(timestamp) ? timestamp : 0;
  };
  filtered.sort((a,b) => state.sourceSort === 'oldest' ? activityTime(a)-activityTime(b) : state.sourceSort === 'name' ? a.name.localeCompare(b.name,'ar') : activityTime(b)-activityTime(a));
  const groups = [...new Set(filtered.map(source => source.group))].sort((a,b) => a === 'ناشطون وصحفيون سوريون' ? -1 : b === 'ناشطون وصحفيون سوريون' ? 1 : a.localeCompare(b,'ar'));
  $('results-title').textContent = 'دليل المصادر';
  $('results-subtitle').textContent = 'آخر المواد الفعلية المنشورة خلال الأسبوع الأخير؛ لا نعرض نتائج قديمة على أنها تحديثات حديثة';
  $('results-count').textContent = filtered.length+' جهة';
  const socialStatus = state.socialPlatformStatus || {};
  const xStatus = socialStatus.X || {};
  const facebookStatus = socialStatus.Facebook || {};
  const xLabel = xStatus.status === 'active' ? `X: ${xStatus.posts || 0} منشور مرصود` : xStatus.status === 'missing-token' ? 'X: بانتظار إضافة رمز API' : `X: ${xStatus.message || 'تعذر التحقق من حالة الرصد'}`;
  const facebookLabel = facebookStatus.status === 'active' ? `Facebook: ${facebookStatus.posts || 0} منشور من الصفحات العامة` : 'Facebook: الصفحات العامة فقط؛ الحسابات الشخصية تحتاج صلاحيات أصحابها';
  $('status').textContent = 'نعرض حتى آخر 5 مواد من كل مصدر خلال آخر 7 أيام فقط. إذا لم ينشر المصدر حديثاً، نوضح ذلك بدلاً من إظهار خبر قديم. Telegram يُجمع من القنوات العامة. ' + xLabel + '. ' + facebookLabel + '.';
  $('status').className = 'status-message';
  $('stat-total').textContent = filtered.length; $('stat-urgent').textContent = '—'; $('stat-important').textContent = '—';
  const tabs = [
    ['all','الجميع'],['Telegram','Telegram'],['X','X / تويتر'],['Facebook','Facebook'],['Instagram','Instagram'],['website','المواقع']
  ];
  const tabHtml = '<div class="source-workspace"><div class="source-filter-bar">'+
    '<button type="button" class="source-filter '+(state.sourceGroupFilter==='all'?'active':'')+'" data-source-group-filter="all">كل المجموعات</button>'+
    tabs.map(([key,label]) => '<button type="button" class="source-filter '+(state.sourceFilter===key?'active':'')+'" data-source-filter="'+key+'">'+label+'</button>').join('')+
    '<label class="source-sort-wrap">ترتيب المصادر <select id="source-sort"><option value="latest" '+(state.sourceSort==='latest'?'selected':'')+'>الأحدث نشاطاً</option><option value="oldest" '+(state.sourceSort==='oldest'?'selected':'')+'>الأقدم نشاطاً</option><option value="name" '+(state.sourceSort==='name'?'selected':'')+'>حسب الاسم</option></select></label></div><div class="source-filter-caption">قسم متابعة الصحفيين والناشطين مثبت في الأعلى ومفتوح دائماً لسهولة الوصول؛ ويمكن طيّه عند الحاجة.</div></div>';
  const groupsHtml = groups.map(group => {
    const items = filtered.filter(source => source.group === group);
    if (!items.length) return '';
    const featured = group === 'ناشطون وصحفيون سوريون';
    const expanded = featured || state.sourceGroupFilter === group;
    return '<section class="source-group '+(featured?'source-group-featured ':'')+(expanded?'':'is-collapsed')+'"><div class="source-group-heading"><button type="button" class="source-group-toggle" data-source-group-toggle aria-expanded="'+String(expanded)+'"><span>'+escapeHtml(group)+'</span>'+(featured?'<span class="source-featured-label">متابعة خاصة</span>':'')+'<span class="source-group-count">'+items.length+' جهة</span><span class="source-group-chevron">⌄</span></button></div><div class="source-grid">'+items.map(source => {
      const recent = recentForSource(source);
      const postCard = item => '<article class="source-post"><div class="source-post-meta"><span>'+escapeHtml(item.materialType||'مادة مرصودة')+'</span><time>'+escapeHtml(relativeAge(item.publishedAt)||relativeDate(item.publishedAt))+'</time></div><strong>'+escapeHtml(item.title||'منشور دون عنوان')+'</strong>'+(item.description?'<p>'+escapeHtml(item.description.slice(0,240))+'</p>':'')+(item.url?'<a href="'+escapeHtml(item.url)+'" target="_blank" rel="noopener noreferrer">فتح المادة الأصلية ↗</a>':'')+'</article>';
      const monitorNote = sourceMonitoringNote(source);
       const emptyText = monitorNote || (source.group === 'ناشطون وصحفيون سوريون' ? 'لم نعثر على منشورات منشورة خلال آخر 72 ساعة ضمن مصادر الرصد المتاحة.' : 'لا توجد مواد حديثة مرصودة لهذا المصدر خلال آخر 7 أيام. هذا لا يعني بالضرورة أن المصدر متوقف؛ قد لا تكون له خلاصة قابلة للرصد حالياً.');
       const postsHtml = recent.length ? '<div class="source-recent"><div class="source-recent-label">آخر '+recent.length+' مواد مرصودة</div><div class="source-recent-list">'+recent.slice(0,5).map(postCard).join('')+'</div></div>' : '<div class="source-latest-empty">'+escapeHtml(emptyText)+'</div>';
      const subsection = source.subsection ? '<div class="source-subsection"><strong>'+escapeHtml(source.subsection.name)+'</strong><span>'+escapeHtml(source.subsection.description)+'</span></div>' : '';
      const platforms = source.platforms.length ? source.platforms.map(platform => '<a href="'+escapeHtml(platform.url)+'" target="_blank" rel="noopener noreferrer">'+escapeHtml(platform.name)+' ↗</a>').join('') : '<span class="source-pending">روابط الحسابات قيد التحقق</span>';
      return '<article class="source-card source-card-compact"><div class="source-card-top"><span class="source-kind">'+escapeHtml(source.kind)+'</span><span class="source-status">'+escapeHtml(source.status)+'</span></div><h4>'+escapeHtml(source.name)+'</h4><div class="source-platforms">'+platforms+'</div>'+postsHtml+subsection+'</article>';
    }).join('')+'</div></section>';
  }).join('');
  $('news-list').innerHTML = tabHtml + groupsHtml;
  document.querySelectorAll('[data-source-filter]').forEach(button => button.addEventListener('click', () => {
    state.sourceFilter = button.dataset.sourceFilter;
    renderSources();
  }));
  document.querySelectorAll('[data-source-group-toggle]').forEach(button => button.addEventListener('click', () => {
    const group = button.closest('.source-group');
    const collapsed = group.classList.toggle('is-collapsed');
    button.setAttribute('aria-expanded', String(!collapsed));
  }));
  const sortSelect = $('source-sort');
  if (sortSelect) sortSelect.addEventListener('change', () => { state.sourceSort = sortSelect.value; renderSources(); });
}
async function loadSources(force = false) {
  // Keep the social and source collectors independent from the broad news aggregator.
  // The latter can take much longer and is not required to render the sources/trending views.
  if (sourcesLoadPromise) return sourcesLoadPromise;
  if (!force && lastSourcesLoad && Date.now() - lastSourcesLoad < 60 * 1000) {
    if (state.view === 'sources') renderSources();
    else if (state.view === 'trending') renderTrending();
    else if (state.view === 'photos') renderPhotos();
    return;
  }

  sourcesLoadPromise = (async () => {
    const safeFetch = async (url, timeoutMs = 12000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try { return await fetch(url, { signal: controller.signal }); }
      finally { clearTimeout(timer); }
    };
    const jobs = await Promise.allSettled([
      safeFetch('/data/sources.json'),
      safeFetch('/api/social-latest'),
      safeFetch('/api/source-latest')
    ]);
    const [directoryResponse, socialResponse, sourceFeedResponse] = jobs.map(x => x.status === 'fulfilled' ? x.value : null);
    const failures = [];

    if (directoryResponse?.ok) {
      try {
        const directory = await directoryResponse.json();
        state.sources = directory.sources || [];
        state.countries = directory.countries || state.countries;
        renderCountries();
      } catch (error) { failures.push('دليل المصادر'); }
    } else failures.push('دليل المصادر');

    if (socialResponse?.ok) {
      try {
        const social = await socialResponse.json();
        state.sourcePosts = social.posts || [];
        state.socialPlatformStatus = social.platforms || {};
      } catch (error) { failures.push('المنشورات الاجتماعية'); }
    } else failures.push('المنشورات الاجتماعية');

    if (sourceFeedResponse?.ok) {
      try {
        const sourceFeed = await sourceFeedResponse.json();
        state.sourceFeedPosts = sourceFeed.posts || [];
      } catch (error) { failures.push('خلاصات المصادر'); }
    } else failures.push('خلاصات المصادر');

    lastSourcesLoad = Date.now();
    if (state.view === 'sources') renderSources();
    else if (state.view === 'trending') renderTrending();
    else if (state.view === 'photos') renderPhotos();

    if (failures.length) {
      $('status').className = 'status-message';
      $('status').textContent = 'تم تحميل المواد المتاحة، لكن تعذر تحديث: ' + failures.join('، ') + '. يمكنك إعادة المحاولة.';
    }
  })();

  try { await sourcesLoadPromise; }
  catch (error) {
    console.error(error);
    $('status').className = 'status-message error';
    $('status').textContent = 'تعذر تحديث بعض مواد المصادر الآن؛ بقيت المواد المحمّلة متاحة.';
  } finally { sourcesLoadPromise = null; }
}
function renderPhotos() {
  const fromNews = (state.articles || []).filter(item => item.mediaType === 'image' && (item.media || []).some(media => media.type === 'image' && media.url)).map(item => ({...item, photoKind: item.importance === 'عاجل' ? 'صورة عاجلة' : 'صورة خبرية'}));
  const fromSocial = (state.sourcePosts || []).filter(item => item.mediaType === 'image' && (item.media || []).some(media => media.type === 'image' && media.url)).map(item => ({...item, photoKind: 'صورة متداولة', source: item.sourceName || item.source}));
  const unique = new Map();
  [...fromNews, ...fromSocial].forEach(item => {
    const media = (item.media || []).find(value => value.type === 'image' && value.url);
    if (!media) return;
    const key = media.url;
    if (!unique.has(key)) unique.set(key, {...item, imageUrl: media.url});
  });
  let items = [...unique.values()].sort((a,b) => new Date(b.publishedAt || b.observedAt || 0) - new Date(a.publishedAt || a.observedAt || 0));
  if (state.selectedCountry !== 'all') items = items.filter(item => item.country === state.selectedCountry || (state.selectedCountry === 'syria' && getTrendingRegion(item) === 'syria'));
  const q = $('search').value.trim().toLowerCase();
  if (q) items = items.filter(item => ((item.title||'')+' '+(item.description||'')+' '+(item.sourceName||item.source||'')).toLowerCase().includes(q));
  const lanes = [
    {key:'syria',title:'صور من سوريا',hint:'الأولوية السورية'},
    {key:'regional',title:'صور عربية وإقليمية',hint:'المنطقة والجوار'},
    {key:'international',title:'صور دولية',hint:'العالم'}
  ];
  const card = item => {
    const published = item.publishedAt || item.observedAt;
    const label = item.photoKind || (item.importance === 'عاجل' ? 'صورة عاجلة' : 'صورة خبرية');
    return '<article class="photo-card"><a class="photo-card-image" href="'+escapeHtml(item.imageUrl)+'" target="_blank" rel="noopener noreferrer"><img loading="lazy" decoding="async" src="'+escapeHtml(item.imageUrl)+'" alt="'+escapeHtml(item.title || 'صورة خبرية')+'" onerror="this.closest(\'.photo-card\').remove()"><span>'+escapeHtml(label)+'</span></a><div class="photo-card-copy"><h3>'+escapeHtml(item.title || 'صورة من مصدر إخباري')+'</h3><div class="photo-card-meta"><span>'+escapeHtml(item.sourceName || item.source || 'مصدر غير محدد')+'</span><time>'+escapeHtml(relativeAge(published) || 'وقت النشر غير متاح')+'</time></div>'+(item.url ? '<a href="'+escapeHtml(item.url)+'" target="_blank" rel="noopener noreferrer">الخبر أو المنشور الأصلي ↗</a>' : '')+'</div></article>';
  };
  $('results-title').textContent = 'الصور والمشاهد';
  $('results-subtitle').textContent = 'صور مرتبطة بالأخبار والعواجل والمنشورات المتداولة، مع إسنادها إلى مصادرها الأصلية';
  $('results-count').textContent = items.length + ' صورة';
  $('stat-total').textContent = items.length; $('stat-urgent').textContent = items.filter(item => item.importance === 'عاجل').length; $('stat-important').textContent = '—';
  $('status').className = 'status-message';
  $('status').textContent = 'نعرض الصور التي توفرها خلاصات الأخبار والمنشورات العامة. قد لا تتوفر صورة لكل خبر، وفتح الصورة أو المادة يعيدك إلى رابط المصدر الأصلي.';
  $('news-list').innerHTML = '<div class="photo-lanes">'+lanes.map(lane => {
    const group = items.filter(item => getTrendingRegion(item) === lane.key);
    return '<section class="photo-lane"><header class="photo-lane-head"><div><span>'+lane.hint+'</span><h2>'+lane.title+'</h2></div><b>'+group.length+'</b></header><div class="photo-grid">'+(group.length ? group.map(card).join('') : '<div class="lane-empty">لا تتوفر صور في هذا المسار حالياً</div>')+'</div></section>';
  }).join('')+'</div>';
}

function getTrendingRegion(p) {
  const country = String(p.country || p.countryCode || '').toLowerCase();
  const text = [p.title, p.description, p.sourceName, p.source, p.location].filter(Boolean).join(' ');
  if (['syria','sy','سوريا'].includes(country) || /سوريا|سورية|السوري|دمشق|حلب|حمص|حماة|إدلب|درعا|السويداء|الرقة|الحسكة|القامشلي|دير الزور|طرطوس|اللاذقية|ريف دمشق|سانا|عنب بلدي|ألترا سوريا|تلفزيون سوريا|قناة السورية/.test(text)) return 'syria';
  if (['arab','regional','middle-east','turkey','tr','lebanon','lb','jordan','jo','iraq','iq','iran','ir','israel','il','palestine','ps','egypt','eg','saudi arabia','sa','uae','ae','qatar','qa','kuwait','kw','bahrain','bh','yemen','ye','oman','om'].includes(country) ||
      /لبنان|بيروت|الأردن|عمان|العراق|بغداد|تركيا|أنقرة|إسطنبول|إيران|طهران|إسرائيل|فلسطين|غزة|الضفة|مصر|القاهرة|السعودية|الرياض|الإمارات|أبوظبي|قطر|الكويت|اليمن|صنعاء|الخليج|الشرق الأوسط|الجامعة العربية|مجلس التعاون|الجزيرة|العربية|الحدث|المشهد|سكاي نيوز عربية|الإخبارية السورية/.test(text)) return 'regional';
  return 'international';
}

function trendingTokens(item) {
  const stop=new Set(['سوريا','سورية','السوري','السورية','في','من','على','إلى','عن','مع','هذا','هذه','ذلك','التي','الذي','بعد','قبل','بين','عبر','خلال','قال','أكد','حول','ضمن','the','and','for','with','from','that','this','after','before','syria','syrian']);
  return new Set(String((item.title||'')+' '+(item.description||'')).toLowerCase().normalize('NFKC').replace(/[ً-ٰٟـ]/g,'').split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>2&&!stop.has(w)));
}
function trendingSimilarity(a,b) {
  const A=trendingTokens(a),B=trendingTokens(b);if(!A.size||!B.size)return 0;
  let common=0;for(const word of A)if(B.has(word))common++;
  return common/Math.min(A.size,B.size);
}
function groupTrendingEvents(items) {
  const groups=[];
  for(const item of items){
    const time=new Date(item.publishedAt||item.observedAt||0).getTime();let best=null,bestScore=0;
    for(const group of groups){if(!Number.isFinite(time)||Math.abs(time-group.latestTime)>36*60*60*1000)continue;
      const score=Math.max(...group.items.map(existing=>trendingSimilarity(item,existing)));
      if(score>=0.58&&score>bestScore){best=group;bestScore=score;}
    }
    if(best){best.items.push(item);best.latestTime=Math.max(best.latestTime,time);}
    else groups.push({items:[item],latestTime:Number.isFinite(time)?time:0});
  }
  return groups.map(group=>{group.items.sort((a,b)=>new Date(b.publishedAt||b.observedAt||0)-new Date(a.publishedAt||a.observedAt||0));
    const sources=[...new Set(group.items.map(x=>x.sourceName||x.source).filter(Boolean))];
    return {...group,lead:group.items[0],sourceCount:sources.length,sources};
  }).sort((a,b)=>b.latestTime-a.latestTime);
}
function renderTrending() {
  const recentCutoff=Date.now()-7*24*60*60*1000;
  let items=[...(state.sourcePosts||[]).map(p=>({...p,kind:'social'})),...(state.sourceFeedPosts||[]).map(p=>({...p,kind:'news'})),...(state.sourceArticles||[]).map(p=>({...p,kind:'news'})),...(state.articles||[]).map(p=>({...p,kind:'news'}))]
    .filter(p=>{const d=new Date(p.publishedAt||p.observedAt||0).getTime();return Number.isFinite(d)&&d>=recentCutoff&&d<=Date.now()+300000;});
  const seen=new Set();items=items.filter(p=>{const key=p.url||((p.title||'')+(p.publishedAt||''));if(!key||seen.has(key))return false;seen.add(key);return true;});
  if(state.selectedCountry!=='all')items=items.filter(p=>p.country===state.selectedCountry||(state.selectedCountry==='syria'&&getTrendingRegion(p)==='syria'));
  if(state.trendingFilter==='images')items=items.filter(p=>p.mediaType==='image');
  if(state.trendingFilter==='videos')items=items.filter(p=>p.mediaType==='video');
  if(state.trendingFilter==='updates')items=items.filter(p=>p.kind==='news');
  const q=$('search').value.trim().toLowerCase();if(q)items=items.filter(p=>((p.title||'')+' '+(p.description||'')+' '+(p.sourceName||p.source||'')).toLowerCase().includes(q));
  items.sort((a,b)=>new Date(b.publishedAt||b.observedAt||0)-new Date(a.publishedAt||a.observedAt||0));
  // حدّ أقصى لحماية واجهة المستخدم من المقارنات المكلفة عند تضخم عدد المواد.
  items=items.slice(0,220);
  const events=groupTrendingEvents(items),filters=[['all','الكل'],['images','الصور'],['videos','الفيديو'],['updates','التحديثات']];
  const bar='<div class="trending-toolbar"><div class="trending-filter-row">'+filters.map(([k,v])=>'<button class="trending-filter '+(state.trendingFilter===k?'active':'')+'" data-trend-filter="'+k+'">'+v+'</button>').join('')+'</div><span class="trending-count">'+events.length+' حدثاً · '+items.length+' مادة · آخر 7 أيام</span></div>';
  const lanes=[{key:'syria',title:'سوريا',subtitle:'المشهد السوري وما يرتبط به',icon:'🇸🇾'},{key:'regional',title:'عربي وإقليمي',subtitle:'المنطقة العربية والشرق الأوسط',icon:'🌐'},{key:'international',title:'دولي',subtitle:'التطورات الدولية الأوسع',icon:'🌍'}];
  const renderEvent=group=>{
    const p=group.lead,media=(p.media||[])[0];
    const mediaHtml=media&&media.type==='image'&&media.url?'<a class="trend-media" href="'+escapeHtml(media.url)+'" target="_blank" rel="noopener" aria-label="فتح الصورة الأصلية"><img loading="lazy" decoding="async" src="'+escapeHtml(media.url)+'" alt="صورة من المادة" onerror="this.closest(\'.trend-media\').classList.add(\'media-unavailable\');this.remove()"><span class="media-fallback">معاينة الصورة غير متاحة · افتح المصدر</span></a>':media&&media.type==='video'?'<a class="trend-media trend-video" href="'+escapeHtml(p.url||media.url||'')+'" target="_blank" rel="noopener">'+(media.thumbnail?'<img loading="lazy" decoding="async" src="'+escapeHtml(media.thumbnail)+'" alt="معاينة الفيديو" onerror="this.remove()">':'')+'<span>▶ مشاهدة الفيديو في المصدر الأصلي</span></a>':'';
    const status=group.sourceCount>1?'تغطية من عدة مصادر':'رُصد من مصدر واحد';
    const timeline=group.items.slice(0,4).map(item=>{const at=item.publishedAt||item.observedAt;return '<li><span class="event-timeline-dot"></span><div><b>'+escapeHtml(item.sourceName||item.source||'مصدر غير محدد')+'</b><time title="'+escapeHtml(at?relativeDate(at):'تاريخ غير متاح')+'">'+escapeHtml(relativeAge(at)||'وقت النشر غير متاح')+'</time><p>'+escapeHtml(item.title||'مادة مرتبطة بالحدث')+'</p>'+(item.url?'<a href="'+escapeHtml(item.url)+'" target="_blank" rel="noopener">المادة الأصلية ↗</a>':'')+'</div></li>';}).join('');
    const kind=p.mediaType==='image'?'صورة':p.mediaType==='video'?'فيديو':p.kind==='news'?'تحديث إخباري':'منشور اجتماعي';
    return '<article class="trending-card event-card">'+mediaHtml+'<div class="trending-card-body"><div class="trending-meta"><span class="trending-kind">حدث مرصود</span><span>'+escapeHtml(kind)+'</span><span class="event-source-status">'+status+'</span><time title="'+escapeHtml(p.publishedAt?relativeDate(p.publishedAt):'وقت الرصد')+'">آخر تحديث '+escapeHtml(relativeAge(p.publishedAt||p.observedAt)||'الآن')+'</time></div><h3>'+escapeHtml(p.title||'حدث قيد المتابعة')+'</h3>'+(p.description?'<p>'+escapeHtml(p.description.slice(0,320))+'</p>':'')+'<div class="event-evidence-note">تعدد المصادر يعني تعدد التغطيات فقط، ولا يثبت صحة المعلومة.</div><details class="event-timeline"><summary>التسلسل الزمني والمصادر ('+group.items.length+')</summary><ol>'+timeline+'</ol></details><div class="trending-card-foot">'+(p.url?'<a href="'+escapeHtml(p.url)+'" target="_blank" rel="noopener">فتح أحدث مصدر أصلي ↗</a>':'')+'</div></div></article>';
  };
  const laneHtml='<div class="trending-lanes">'+lanes.map(lane=>{const laneEvents=events.filter(group=>getTrendingRegion(group.lead)===lane.key),visible=laneEvents.slice(0,24);return '<section class="trending-lane trending-lane-'+lane.key+'"><header class="trending-lane-header"><div class="trending-lane-heading"><span class="trending-lane-icon">'+lane.icon+'</span><div><h2>'+lane.title+'</h2><p>'+lane.subtitle+'</p></div></div><span class="trending-lane-count">'+laneEvents.length+' حدث</span></header><div class="trending-lane-items">'+(visible.length?visible.map(renderEvent).join(''):'<div class="lane-empty">لا توجد أحداث مرصودة في هذه النافذة حالياً.</div>')+'</div>'+(laneEvents.length>visible.length?'<div class="trending-lane-more">يعرض أحدث 24 حدثاً من أصل '+laneEvents.length+'</div>':'')+'</section>';}).join('')+'</div>';
  $('results-title').textContent='متداول';$('results-subtitle').textContent='تجميع أولي للتغطيات المتشابهة ضمن أحداث، مع خط زمني وروابط المصادر';$('results-count').textContent=events.length+' حدث';
  $('stat-total').textContent=events.length;$('stat-urgent').textContent='—';$('stat-important').textContent='—';
  $('status').className='status-message';$('status').textContent='تجمع العين منشورات قنوات Telegram العامة ومواد المواقع عبر RSS والبحث. Facebook: '+(state.socialPlatformStatus.Facebook?.status==='active'?'تم تفعيل الجمع للصفحات المصرح بها':state.socialPlatformStatus.Facebook?.status==='missing-token'?'موصل الصفحات جاهز بانتظار إعداد رمز Meta': 'روابط فقط إلى حين تهيئة الصفحات والصلاحيات')+'. حسابات X وInstagram ما زالت روابط فقط. تعدد التغطيات لا يثبت صحة الخبر.';
  $('news-list').innerHTML=bar+laneHtml;
  document.querySelectorAll('[data-trend-filter]').forEach(b=>b.addEventListener('click',()=>{state.trendingFilter=b.dataset.trendFilter;renderTrending();}));
}


function base64UrlToBytes(value){const padding='='.repeat((4-value.length%4)%4);const base64=(value+padding).replace(/-/g,'+').replace(/_/g,'/');const raw=atob(base64);return Uint8Array.from(raw,c=>c.charCodeAt(0));}
let pushRegistrationPromise=null;
async function getPushRegistration(){if(!('serviceWorker'in navigator)||!('PushManager'in window))throw new Error('هذا المتصفح لا يدعم Web Push.');if(!pushRegistrationPromise)pushRegistrationPromise=navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready);return pushRegistrationPromise;}
async function syncPushSubscription(){try{const configResponse=await fetch('/api/push-subscribe',{cache:'no-store'});const config=await configResponse.json();if(!configResponse.ok||!config.enabled||!config.publicKey)return {ok:false,error:config.error||'لم تُضبط مفاتيح Web Push والتخزين الخلفي بعد.'};if(!('Notification'in window)||Notification.permission!=='granted')return {ok:false,error:'إذن إشعارات المتصفح غير ممنوح.'};const registration=await getPushRegistration();let subscription=await registration.pushManager.getSubscription();if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64UrlToBytes(config.publicKey)});const response=await fetch('/api/push-subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:subscription.toJSON(),watchWords})});const result=await response.json();if(!response.ok)throw new Error(result.error||'تعذر تسجيل الجهاز');return {ok:true};}catch(error){console.warn('Web Push setup failed',error);return {ok:false,error:error.message||'تعذر إعداد الإشعارات الخلفية.'};}}
async function unregisterPushSubscription(){try{const registration=await getPushRegistration();const subscription=await registration.pushManager.getSubscription();if(subscription){await fetch('/api/push-subscribe',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:subscription.endpoint})});await subscription.unsubscribe();}}catch(error){console.warn('Web Push unsubscribe failed',error);}}

function articleAlertId(item){return item.id||item.url||((item.title||'')+'|'+(item.publishedAt||''));}
function matchesWatchWords(item){
 const hay=((item.title||'')+' '+(item.description||'')+' '+(item.source||'')).toLocaleLowerCase('ar');
 return watchWords.some(word=>word&&hay.includes(word.toLocaleLowerCase('ar')));
}
function pushAlert(item,reason){
 const id=articleAlertId(item);if(alertItems.some(a=>a.id===id))return;
 const entry={id,title:item.title||'تطور جديد',source:item.source||item.sourceName||'مصدر إخباري',url:item.url||'',publishedAt:item.publishedAt||new Date().toISOString(),importance:item.importance||'مهم',reason};
 alertItems.unshift(entry);alertItems=alertItems.slice(0,100);localStorage.setItem(ALERTS_KEY,JSON.stringify(alertItems));
 if(notificationEnabled&&'Notification'in window&&Notification.permission==='granted'&&document.visibilityState==='visible'){
  try{const n=new Notification('العين الراصدة · '+reason,{body:entry.title,tag:id});n.onclick=()=>{window.focus();if(entry.url)window.open(entry.url,'_blank','noopener');n.close();};}catch(e){console.warn('Browser notification unavailable',e);}
 }
}
function inspectNewAlerts(articles){
 const current=new Set(articles.map(articleAlertId));
 if(alertBaselineReady){
  for(const item of articles){const id=articleAlertId(item);if(knownArticleIds.has(id))continue;
   const level=item.importance||'عادي';
   if(level==='عاجل')pushAlert(item,'خبر عاجل');
   else if(matchesWatchWords(item))pushAlert(item,'كلمة تتابعها');
   else if(level==='مهم'&&item.country==='syria')pushAlert(item,'تطور مهم في سوريا');
  }
 }else alertBaselineReady=true;
 knownArticleIds=current;updateAlertCount();if(state.view==='alerts')renderAlerts();
}
function updateAlertCount(){const el=$('alerts-nav-count');if(el)el.textContent=String(alertItems.length);}
function renderAlerts(){
 $('page-title').textContent='التنبيهات';$('results-title').textContent='مركز التنبيهات';$('results-subtitle').textContent='تنبيهات محلية أثناء تشغيل المنصة، مع متابعة كلمات وملفات محددة';$('results-count').textContent=alertItems.length+' تنبيه';
 $('stat-total').textContent=alertItems.length;$('stat-urgent').textContent=alertItems.filter(a=>a.importance==='عاجل').length;$('stat-important').textContent=watchWords.length;
 $('news-list').innerHTML='';$('status').textContent='التنبيهات الآلية تعتمد على المواد الجديدة التي تصل أثناء فتح المنصة. لا تُرسل إشعارات إذا كان الموقع مغلقاً حالياً.';
 const panel=$('alerts-panel');panel.hidden=false;
 panel.innerHTML='<div class="alerts-settings"><div><h3>ملفات وكلمات المتابعة</h3><p>أضف أسماء أشخاص أو مناطق أو ملفات، وافصل بينها بفاصلة</p></div><div class="alerts-watch-row"><input id="watch-words-input" type="text" value="'+escapeHtml(watchWords.join('، '))+'" placeholder="مثلاً: دمشق، السويداء، معبر نصيب، أحمد الشرع"><button id="save-watch-words" type="button">حفظ المتابعة</button></div><div class="alerts-actions"><button id="enable-browser-alerts" type="button">'+(notificationEnabled?'إعداد إشعارات المتصفح مفعّل':'تفعيل إشعارات المتصفح')+'</button><button id="send-push-test" type="button">إرسال إشعار تجريبي</button><button id="clear-alerts" type="button">مسح سجل التنبيهات</button></div><small>تصل إشعارات Web Push بعد إغلاق الصفحة إلى الأجهزة التي منحت الإذن وسجّلت اشتراكها. يتطلب الإرسال التلقائي تشغيل مهمة الفحص الدورية.</small></div><div class="alerts-list">'+(alertItems.length?alertItems.map(a=>'<article class="alert-item"><div class="alert-item-meta"><b class="'+(a.importance==='عاجل'?'alert-urgent':'')+'">'+escapeHtml(a.reason)+'</b><span>'+escapeHtml(a.source)+'</span><time>'+escapeHtml(relativeAge(a.publishedAt)||relativeDate(a.publishedAt))+'</time></div><h3>'+escapeHtml(a.title)+'</h3>'+(a.url?'<a href="'+escapeHtml(a.url)+'" target="_blank" rel="noopener">فتح المصدر الأصلي ↗</a>':'')+'</article>').join(''):'<div class="empty-state">لا توجد تنبيهات جديدة بعد. ستظهر هنا عند وصول مواد جديدة تطابق قواعد الرصد.</div>')+'</div>';
 $('save-watch-words').addEventListener('click',async()=>{watchWords=[...new Set($('watch-words-input').value.split(/[,،؛;]+/).map(x=>x.trim()).filter(Boolean))].slice(0,30);localStorage.setItem(WATCH_KEY,JSON.stringify(watchWords));$('status').textContent='تم حفظ '+watchWords.length+' من كلمات وملفات المتابعة على هذا الجهاز.';await syncPushSubscription();});
 $('enable-browser-alerts').addEventListener('click',async()=>{if(!('Notification'in window)){$('status').textContent='هذا المتصفح لا يدعم إشعارات سطح المكتب.';return;}const permission=await Notification.requestPermission();notificationEnabled=permission==='granted';localStorage.setItem(NOTIFY_KEY,String(notificationEnabled));if(notificationEnabled){const result=await syncPushSubscription();$('status').textContent=result.ok?'تم تفعيل إشعارات Web Push لهذا الجهاز. ستصل التنبيهات حتى عند إغلاق الصفحة.':('تم منح إذن الإشعارات، لكن الإرسال الخلفي غير مهيأ بعد: '+(result.error||'تحقق من إعداد الخدمة.'));}else{$('status').textContent='لم تمنح إذن الإشعارات؛ يمكنك تغييره من إعدادات المتصفح.';}renderAlerts();});
 $('send-push-test').addEventListener('click',async()=>{const button=$('send-push-test');button.disabled=true;try{if(!('Notification'in window)||Notification.permission!=='granted')throw new Error('فعّل إشعارات المتصفح وامنح الإذن أولاً.');const registration=await getPushRegistration();const subscription=await registration.pushManager.getSubscription();if(!subscription)throw new Error('لم يُسجّل هذا المتصفح بعد. اضغط تفعيل إشعارات المتصفح أولاً.');const response=await fetch('/api/push-test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:subscription.toJSON()})});const result=await response.json();if(!response.ok)throw new Error(result.error||'تعذر إرسال الاختبار');$('status').textContent='تم إرسال الإشعار التجريبي. تحقق من إشعارات جهازك.';}catch(error){$('status').textContent=error.message||'تعذر إرسال الإشعار التجريبي.';}finally{button.disabled=false;}});
 $('clear-alerts').addEventListener('click',()=>{alertItems=[];localStorage.setItem(ALERTS_KEY,'[]');updateAlertCount();renderAlerts();});
}
async function loadEconomicNews() {
  if (economicLoading) return;
  economicLoading = true;
  const refresh = $('refresh');
  refresh.disabled = true;
  refresh.innerHTML = '<span>↻</span> جارٍ تحديث الرصد الاقتصادي';
  $('status').className = 'status-message';
  $('status').textContent = 'جارٍ جمع الأخبار من مسارات اقتصادية سورية وعربية ودولية...';
  try {
    const response = await fetch('/api/news?mode=economic');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'تعذر جلب الرصد الاقتصادي');

    // Query the Arab regional desk separately so it is not crowded out by the combined Syria/global feed.
    let regionalArticles = [];
    try {
      const regionalResponse = await fetch('/api/news?mode=economic&country=arab');
      if (regionalResponse.ok) {
        const regionalData = await regionalResponse.json();
        regionalArticles = regionalData.articles || [];
      }
    } catch (_) {}

    const sourceArticles = [...(data.articles || []), ...regionalArticles];
    const seen = new Set();
    const cutoff7d = Date.now() - 7 * 24 * 60 * 60 * 1000;
    state.economicArticles = sourceArticles.filter(item => {
      const published = new Date(item.publishedAt || '').getTime();
      if (!Number.isFinite(published) || published < cutoff7d || published > Date.now() + 5 * 60 * 1000) return false;
      if (!isEconomicNews(item)) return false;
      const key = String(item.title || '').toLowerCase().normalize('NFKC').replace(/[\u064B-\u065F\u0670ـ]/g, '').replace(/[^\p{L}\p{N}]/gu, '');
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort((a,b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));
    const regionalCount = state.economicArticles.filter(item => isRegionalNewsCountry(item.country)).length;
    const syriaCount = state.economicArticles.filter(item => item.country === 'syria').length;
    const internationalCount = state.economicArticles.filter(item => isInternationalNewsCountry(item.country)).length;
    $('updated-label').textContent = `آخر تحديث: ${relativeDate(data.updatedAt)}`;
    $('status').textContent = `وصلت ${state.economicArticles.length} مادة اقتصادية ضمن ${periodLabel()} بعد إزالة التكرار · سوريا: ${syriaCount} · عربي وإقليمي: ${regionalCount} · دولي: ${internationalCount}. ${data.failedFeeds ? `تعذر الوصول إلى ${data.failedFeeds} من مسارات الرصد. ` : ''}${data.note || ''}`;
    render();
  } catch (error) {
    $('status').className = 'status-message error';
    $('status').textContent = `${error.message}. أعد المحاولة بعد قليل.`;
  } finally {
    refresh.disabled = false;
    refresh.innerHTML = '<span>↻</span> تحديث الرصد';
    economicLoading = false;
  }
}

function mergeCountryArticles(incoming) {
  const normalizeNewsTitle = value => String(value || '').toLowerCase().normalize('NFKC')
    .replace(/[\\u064B-\\u065F\\u0670ـ]/g, '')
    .replace(/[^\\p{L}\\p{N}]/gu, '');
  const merged = new Map();
  for (const article of state.articles || []) {
    const key = normalizeNewsTitle(article.title);
    if (key) merged.set(key, article);
  }
  for (const article of incoming || []) {
    const key = normalizeNewsTitle(article.title);
    if (!key) continue;
    const existing = merged.get(key);
    if (!existing) merged.set(key, article);
    else {
      const links = new Map([...(existing.sourceLinks || []), ...(article.sourceLinks || [])].filter(link => link?.url).map(link => [link.url, link]));
      existing.sourceLinks = [...links.values()];
      if (new Date(article.publishedAt || 0) > new Date(existing.publishedAt || 0)) existing.publishedAt = article.publishedAt;
    }
  }
  state.articles = [...merged.values()].sort((a,b) => new Date(b.publishedAt || 0)-new Date(a.publishedAt || 0));
}

async function loadRemainingCountryNews() {
  if (countryEnrichmentPromise) return countryEnrichmentPromise;
  const countries = ['arab','turkey','lebanon','iran','israel','international','usa','russia','un','europe'];
  countryEnrichmentPromise = (async () => {
    for (let i = 0; i < countries.length; i += 4) {
      const batch = countries.slice(i, i + 4);
      const results = await Promise.allSettled(batch.map(async country => {
        const response = await fetch('/api/news?country=' + encodeURIComponent(country));
        if (!response.ok) throw new Error('تعذر تحميل مسار ' + country);
        return response.json();
      }));
      const fresh = [];
      for (const result of results) if (result.status === 'fulfilled') {
        fresh.push(...(result.value.articles || []));
        inspectNewAlerts(result.value.articles || []);
      }
      if (fresh.length) {
        mergeCountryArticles(fresh);
        if (state.selectedCountry === 'all') {
          $('status').textContent = `${state.articles.length} مادة جُمعت حتى الآن؛ يجري استكمال بقية المسارات بالتوازي.`;
          render();
        }
      }
    }
    if (state.selectedCountry === 'all') {
      $('status').textContent = `${state.articles.length} مادة جُمعت من مسارات الرصد الجغرافية.`;
      render();
    }
  })().catch(error => {
    console.warn('Background country enrichment failed', error);
  }).finally(() => { countryEnrichmentPromise = null; });
  return countryEnrichmentPromise;
}

async function loadNews() {
  if (isLoading) return;
  isLoading = true;
  const refresh = $('refresh'); refresh.disabled = true; refresh.innerHTML = '<span>↻</span> جارٍ التحديث';
  $('status').className = 'status-message'; $('status').textContent = 'جارٍ جلب أخبار سوريا أولاً...';
  try {
    // Prioritize the Syrian desk so the newsroom sees useful headlines quickly.
    // Other country desks are enriched in small parallel batches after first paint.
    const selectedCountry = state.selectedCountry;
    const initialCountry = selectedCountry === 'all' ? 'syria' : selectedCountry;
    const response = await fetch('/api/news?country=' + encodeURIComponent(initialCountry));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'تعذر جلب الأخبار');
    if (selectedCountry === 'all') {
      state.articles = data.articles || [];
      state.countries = data.countries || [];
      renderCountries();
    } else {
      const retained = state.articles.filter(a => a.country !== selectedCountry);
      state.articles = [...retained, ...(data.articles || [])].sort((a,b)=>new Date(b.publishedAt||0)-new Date(a.publishedAt||0));
    }
    state.updatedAt = data.updatedAt;
    inspectNewAlerts(data.articles || []);
    lastSuccessfulLoad = Date.now();
    $('updated-label').textContent = `آخر تحديث: ${relativeDate(data.updatedAt)}`;
    $('status').textContent = `${state.articles.length} مادة من مسار ${initialCountry === 'syria' ? 'سوريا' : (data.countries || []).find(x=>x.id===initialCountry)?.name || initialCountry}. ${data.failedFeeds ? `تعذر الوصول إلى ${data.failedFeeds} من الخلاصات.` : ''} `;
    render();
    if (selectedCountry === 'all') loadRemainingCountryNews();
  } catch (error) {
    $('status').className = 'status-message error'; $('status').textContent = `${error.message}. تحقق من اتصال الموقع أو أعد المحاولة.`;
    if (!state.articles.length) $('news-list').innerHTML = '<div class="empty-state">لم تصل الأخبار بعد. تأكد من تشغيل الموقع على Vercel ثم أعد المحاولة.</div>';
  } finally {
    refresh.disabled = false; refresh.innerHTML = '<span>↻</span> تحديث الرصد'; isLoading = false;
  }
}

// فتح صور الأخبار في نافذة مكبرة داخل المنصة، مع إبقاء رابط المادة الأصلية متاحاً.
const newsImageViewer = document.getElementById('news-image-viewer');
if (newsImageViewer) {
  const viewerImage = newsImageViewer.querySelector('.news-image-viewer-image');
  const viewerTitle = newsImageViewer.querySelector('.news-image-viewer-title');
  const viewerSource = newsImageViewer.querySelector('.news-image-viewer-source');
  const viewerArticle = newsImageViewer.querySelector('.news-image-viewer-original');
  $('news-list').addEventListener('click', event => {
    const trigger = event.target.closest('[data-news-image]');
    if (!trigger) return;
    event.preventDefault();
    viewerImage.src = trigger.href;
    viewerImage.alt = trigger.dataset.title || 'صورة الخبر';
    viewerTitle.textContent = trigger.dataset.title || 'صورة مرتبطة بالخبر';
    viewerSource.textContent = 'المصدر: ' + (trigger.dataset.source || 'مصدر إخباري');
    const articleUrl = trigger.dataset.articleUrl || '';
    viewerArticle.hidden = !articleUrl;
    if (articleUrl) viewerArticle.href = articleUrl;
    newsImageViewer.showModal();
  });
  newsImageViewer.addEventListener('click', event => {
    if (event.target === newsImageViewer) newsImageViewer.close();
  });
  newsImageViewer.querySelector('.news-image-viewer-close').addEventListener('click', () => newsImageViewer.close());
}

document.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => {
  state.view = btn.dataset.view; $('period-filter').value = state.view === 'economic' ? state.economicTimeRange : state.view === 'articles' ? state.editorialTimeRange : state.timeRange; document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('active',x===btn));
  $('alerts-panel').hidden=state.view!=='alerts';
  $('page-title').textContent = state.view==='urgent'?'عاجل ومهم':state.view==='saved'?'المحفوظات':state.view==='sources'?'دليل المصادر':state.view==='articles'?'مقالات':state.view==='economic'?'اقتصادي':state.view==='trending'?'متداول':state.view==='alerts'?'التنبيهات':state.view==='photos'?'الصور':'موجز الأخبار';
  if (state.view === 'economic') loadEconomicNews(); else if (state.view === 'sources') renderSources(); else if (state.view === 'articles') loadArticles(); else if (state.view === 'trending') { renderTrending(); loadSources(); } else if (state.view === 'photos') { renderPhotos(); loadSources(); } else if (state.view==='alerts') renderAlerts(); else render();
}));
['search','category-filter','importance-filter','sort-filter'].forEach(id => $(id).addEventListener(id==='search'?'input':'change',() => state.view==='articles'?renderArticles():state.view==='trending'?renderTrending():state.view==='photos'?renderPhotos():state.view==='alerts'?renderAlerts():render()));
$('period-filter').addEventListener('change', () => { if (state.view === 'economic') state.economicTimeRange = $('period-filter').value; else if (state.view === 'articles') state.editorialTimeRange = $('period-filter').value; else state.timeRange = $('period-filter').value; state.view === 'articles' ? renderArticles() : render(); });
$('refresh').addEventListener('click',() => state.view==='economic'?loadEconomicNews():state.view==='articles'?loadArticles():(state.view==='sources'||state.view==='trending'||state.view==='photos'||state.view==='alerts')?loadSources(true):loadNews());
if('serviceWorker'in navigator){navigator.serviceWorker.register('/sw.js').catch(error=>console.warn('Service worker registration failed',error));}
if(notificationEnabled&&'Notification'in window&&Notification.permission==='granted')syncPushSubscription();
updateClock();
setInterval(updateClock, 1000);
loadMarkets();
setInterval(loadMarkets, 5 * 60 * 1000);
loadNews();
loadSources();

// تحديث تلقائي كل خمس دقائق، مع تجنب الطلبات المتداخلة أثناء انشغال التبويب.
setInterval(() => {
  if (document.visibilityState === 'visible') { loadNews(); if (state.view === 'sources') loadSources(); }
}, REFRESH_INTERVAL);

// عند العودة إلى التبويب، حدّث فوراً إذا مضت خمس دقائق على آخر جلب ناجح.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastSuccessfulLoad >= REFRESH_INTERVAL) { loadNews(); if (state.view === 'sources') loadSources(); }
});
