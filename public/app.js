var tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
if (tg) {
  tg.ready();
  tg.expand();
}

var currentUser = (tg && tg.initDataUnsafe) ? tg.initDataUnsafe.user : null;
var products = [];
var categories = [
  { id: 'all', name: 'Все' }, { id: 'jackets', name: 'Верхняя одежда' },
  { id: 'hoodies', name: 'Худи' }, { id: 'tshirts', name: 'Футболки' },
  { id: 'shirts', name: 'Рубашки' }, { id: 'shorts', name: 'Шорты' },
  { id: 'accessories', name: 'Аксессуары' }
];

var currentProduct = null, selectedSize = null;
var uploadedFiles = { qr: null }, returnFiles = { qr: null };
var activeCategory = 'all', allUserOrders = [], allUserReturns = [];
var SHEET_ID = '108ikNY2z7iMQj2PE9AC_3ege2g1_-9naUpscKnjGONs';
var SHEET_NAME = 'Лист10';
var SERVER_URL = 'https://brandx-ttereyaka.msk1.amvera.tech';
var CACHE_KEY = 'brandx_products_cache_v1';

// Встроенная быстрая заглушка без внешних запросов
var FALLBACK_IMG = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">' +
  '<rect width="400" height="400" fill="#161616"/>' +
  '<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#666666" font-family="sans-serif" font-size="24" font-weight="bold">BRAND X</text>' +
  '</svg>'
);

function normalizeImageUrl(url) {
  if (!url) return FALLBACK_IMG;
  var clean = String(url).trim();
  if (!clean) return FALLBACK_IMG;
  // Автоконвертация ссылок Google Drive в прямую ссылку
  var gdMatch = clean.match(/drive\.google\.com\/file\/d\/([^\/]+)/);
  if (gdMatch && gdMatch[1]) {
    return 'https://drive.google.com/uc?export=view&id=' + gdMatch[1];
  }
  var gdOpenMatch = clean.match(/drive\.google\.com\/open\?id=([^&]+)/);
  if (gdOpenMatch && gdOpenMatch[1]) {
    return 'https://drive.google.com/uc?export=view&id=' + gdOpenMatch[1];
  }
  if (clean.indexOf('http://') === 0) {
    clean = 'https://' + clean.slice(7);
  }
  return clean;
}

function parseSheetRows(rawData) {
  var list = [];
  for (var i = 0; i < rawData.length; i++) {
    var row = rawData[i];
    var sizes = {};
    if (row.s !== undefined && row.s !== '') sizes['S'] = Number(row.s) || 0;
    if (row.m !== undefined && row.m !== '') sizes['M'] = Number(row.m) || 0;
    if (row.l !== undefined && row.l !== '') sizes['L'] = Number(row.l) || 0;
    if (row.xl !== undefined && row.xl !== '') sizes['XL'] = Number(row.xl) || 0;
    if (row['2xl'] !== undefined && row['2xl'] !== '') sizes['2XL'] = Number(row['2xl']) || 0;
    if (row['3xl'] !== undefined && row['3xl'] !== '') sizes['3XL'] = Number(row['3xl']) || 0;

    var isLimited = false;
    if (row.limited) {
      var limitedStr = String(row.limited).toLowerCase();
      if (limitedStr === 'да' || limitedStr === 'true') isLimited = true;
    }

    list.push({
      id: Number(row.id) || (i + 1),
      category: (row.category || 'other').toLowerCase().trim(),
      name: row.name || 'Без названия',
      price: Number(row.price) || 0,
      image: normalizeImageUrl(row.image),
      sizes: sizes,
      limited: isLimited
    });
  }
  return list;
}

function fetchWithTimeout(url, options, timeoutMs) {
  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var opts = options || {};
  if (controller) opts.signal = controller.signal;

  return new Promise(function(resolve, reject) {
    var timer = setTimeout(function() {
      if (controller) controller.abort();
      reject(new Error('Таймаут загрузки'));
    }, timeoutMs || 6000);

    fetch(url, opts)
      .then(function(res) {
        clearTimeout(timer);
        resolve(res);
      })
      .catch(function(err) {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function loadData() {
  // 1. Сначала мгновенно показываем кэш, если он есть
  var hasCache = false;
  try {
    var cached = localStorage.getItem(CACHE_KEY);
    if (cached) {
      var parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        products = parsed;
        hasCache = true;
        renderCategories();
        renderProducts();
      }
    }
  } catch (e) {}

  if (!hasCache) {
    renderCategories();
    var grid = document.getElementById('product-grid');
    if (grid) grid.innerHTML = '<div class="empty-state"><p>Загрузка каталога...</p></div>';
  }

  // 2. В фоне обновляем данные из Google Таблицы (с таймаутом 6 сек)
  var url = 'https://opensheet.elk.sh/' + SHEET_ID + '/' + encodeURIComponent(SHEET_NAME);
  fetchWithTimeout(url, {}, 6000)
    .then(function(response) {
      if (!response.ok) throw new Error('Ошибка загрузки');
      return response.json();
    })
    .then(function(rawData) {
      products = parseSheetRows(rawData);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(products)); } catch (e) {}
      renderCategories();
      renderProducts();
    })
    .catch(function(error) {
      console.error('Ошибка загрузки:', error);
      if (!hasCache) {
        var grid = document.getElementById('product-grid');
        if (grid) {
          grid.innerHTML = '<div class="empty-state"><p>Не удалось загрузить каталог. Проверьте интернет.</p>' +
            '<button class="btn-primary" style="margin-top:12px;padding:10px 18px;" onclick="loadData()">Обновить</button></div>';
        }
      }
    });
}

function showScreen(name) {
  var screens = document.querySelectorAll('.screen');
  for (var i = 0; i < screens.length; i++) screens[i].classList.remove('active');
  var target = document.getElementById('screen-' + name);
  if (target) target.classList.add('active');

  var navBtns = document.querySelectorAll('.nav-btn');
  for (var i = 0; i < navBtns.length; i++) navBtns[i].classList.remove('active');
  var activeBtns = document.querySelectorAll('.nav-btn[onclick="showScreen(\'' + name + '\')"]');
  for (var i = 0; i < activeBtns.length; i++) activeBtns[i].classList.add('active');

  window.scrollTo(0, 0);
  if (name === 'profile') loadProfile();
  if (name === 'returns') loadReturnsDropdown();
}

function loadProfile() {
  if (currentUser) {
    var fullName = currentUser.first_name || 'Гость';
    if (currentUser.last_name) fullName += ' ' + currentUser.last_name;
    document.getElementById('profile-name').textContent = fullName;
    document.getElementById('profile-username').textContent = currentUser.username ? '@' + currentUser.username : 'Пользователь';
    document.getElementById('avatar-letter').textContent = (currentUser.first_name || 'X').charAt(0).toUpperCase();
  }
  loadUserData();
}

function loadUserData() {
  var headers = {};
  if (tg && tg.initData) headers['X-Init-Data'] = tg.initData;

  fetchWithTimeout(SERVER_URL + '/api/orders', { headers: headers }, 6000)
    .then(function(response) {
      if (!response.ok) throw new Error('Ошибка');
      return response.json();
    })
    .then(function(data) {
      allUserOrders = data.orders || [];
      document.getElementById('stat-ordered').textContent = allUserOrders.length;
      renderOrders(allUserOrders);
    })
    .catch(function(error) { console.error('Ошибка заказов:', error); });

  fetchWithTimeout(SERVER_URL + '/api/returns', { headers: headers }, 6000)
    .then(function(response) {
      if (!response.ok) throw new Error('Ошибка');
      return response.json();
    })
    .then(function(data) {
      allUserReturns = data.returns || [];
      document.getElementById('stat-returns').textContent = allUserReturns.length;
      renderReturns(allUserReturns);
    })
    .catch(function(error) { console.error('Ошибка возвратов:', error); });
}

function renderOrders(orders) {
  var list = document.getElementById('orders-list');
  if (!list) return;
  if (orders.length === 0) { list.innerHTML = '<div class="empty-state"><p>Заказов пока нет</p></div>'; return; }

  var html = '';
  for (var i = 0; i < orders.length; i++) {
    var o = orders[i];
    var showStatus = o.status && o.status !== 'В обработке';
    var statusClass = showStatus ? 'status-' + o.status.toLowerCase().replace(/\s+/g, '') : '';

    html += '<div class="order-card">';
    html += '<div class="order-header">';
    html += '<span class="order-id">#' + o.orderId + '</span>';
    if (showStatus) html += '<span class="order-status ' + statusClass + '">' + o.status + '</span>';
    html += '</div>';
    html += '<div class="order-body">';
    if (o.image) html += '<img src="' + normalizeImageUrl(o.image) + '" class="order-img" onerror="this.src=FALLBACK_IMG;this.onerror=null;">';
    else html += '<div class="order-img"></div>';
    html += '<div class="order-info">';
    html += '<div class="order-title">' + o.product + '</div>';
    html += '<div class="order-meta">Размер: ' + o.size + ' • ПВЗ: ' + o.pvz + '</div>';
    html += '<div class="order-meta">' + new Date(o.date).toLocaleDateString('ru-RU') + '</div>';
    html += '<div class="order-price">' + Number(o.price).toLocaleString() + ' ₽</div>';
    if (o.track) html += '<div class="order-track">🚚 Трек: ' + o.track + '</div>';
    html += '
