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
var CACHE_KEY = 'brandx_products_cache_v3';

var FALLBACK_IMG = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">' +
  '<rect width="400" height="400" fill="#161616"/>' +
  '<text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#666666" font-family="sans-serif" font-size="24" font-weight="bold">BRAND X</text>' +
  '</svg>'
);

function pickField(obj, keys) {
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
      return obj[k];
    }
  }
  return '';
}

function normalizeRowKeys(row) {
  var out = {};
  if (!row || typeof row !== 'object') return out;
  var keys = Object.keys(row);
  for (var i = 0; i < keys.length; i++) {
    var cleanKey = String(keys[i]).toLowerCase().trim();
    out[cleanKey] = row[keys[i]];
  }
  return out;
}

function normalizeImageUrl(url) {
  if (!url) return FALLBACK_IMG;
  var clean = String(url).trim();
  if (!clean || clean.indexOf('http') !== 0) return FALLBACK_IMG;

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

function isHeaderlessRow(rawObj) {
  var keys = Object.keys(rawObj || {});
  var known = ['name', 'title', 'название', 'price', 'цена', 'image', 'img', 'фото', 'category', 'категория', 'id', 's', 'm', 'l'];
  var hits = 0;
  for (var i = 0; i < keys.length; i++) {
    if (known.indexOf(String(keys[i]).toLowerCase().trim()) !== -1) hits++;
  }
  return hits === 0 && keys.length >= 3;
}

function parseSheetRows(rawData) {
  var list = [];
  if (!Array.isArray(rawData)) return list;

  var headerless = rawData.length > 0 && isHeaderlessRow(rawData[0]);

  for (var i = 0; i < rawData.length; i++) {
    var raw = rawData[i] || {};
    var row = normalizeRowKeys(raw);
    var keys = Object.keys(raw);

    var name, categoryRaw, priceRaw, imageRaw, limitedVal, sizes = {};

    if (headerless) {
      // Фолбэк под раскладку с Лист10: [0]=название, [1]=категория, [2]=цена, [3]=фото, [4..7]=размеры, последний=limited
      name = String(raw[keys[0]] || '').trim();
      categoryRaw = String(raw[keys[1]] || 'other').trim();
      priceRaw = raw[keys[2]];
      imageRaw = raw[keys[3]];
      var sizeNames = ['S', 'M', 'L', 'XL'];
      for (var sIdx = 0; sIdx < sizeNames.length; sIdx++) {
        var val = raw[keys[4 + sIdx]];
        if (val !== undefined && String(val).trim() !== '') {
          sizes[sizeNames[sIdx]] = Number(String(val).replace(/[^\d.-]/g, '')) || 0;
        }
      }
      limitedVal = raw[keys[keys.length - 1]];
    } else {
      name = String(pickField(row, ['name', 'title', 'название', 'товар', 'product'])).trim();
      priceRaw = pickField(row, ['price', 'цена', 'стоимость']);
      imageRaw = pickField(row, ['image', 'img', 'photo', 'pic', 'фото', 'картинка', 'ссылка']);
      categoryRaw = pickField(row, ['category', 'cat', 'категория', 'раздел']);
      limitedVal = pickField(row, ['limited', 'лимитка', 'хит']);

      var sizeMap = [
        ['s', 'S'], ['m', 'M'], ['l', 'L'],
        ['xl', 'XL'], ['2xl', '2XL'], ['xxl', '2XL'],
        ['3xl', '3XL'], ['xxxl', '3XL']
      ];
      for (var s = 0; s < sizeMap.length; s++) {
        var sVal = row[sizeMap[s][0]];
        if (sVal !== undefined && String(sVal).trim() !== '') {
          sizes[sizeMap[s][1]] = Number(String(sVal).replace(/[^\d.-]/g, '')) || 0;
        }
      }
    }

    if (!name && !priceRaw && !imageRaw) continue;

    var isLimited = false;
    if (limitedVal) {
      var limitedStr = String(limitedVal).toLowerCase().trim();
      if (limitedStr === 'да' || limitedStr === 'true' || limitedStr === '1') isLimited = true;
    }

    var idRaw = pickField(row, ['id', 'артикул', 'номер']);
    var parsedId = Number(String(idRaw).replace(/[^\d]/g, ''));
    if (!parsedId || isNaN(parsedId)) parsedId = i + 1;

    list.push({
      id: parsedId,
      category: String(categoryRaw || 'other').toLowerCase().trim(),
      name: name || 'Без названия',
      price: Number(String(priceRaw || '0').replace(/[^\d.]/g, '')) || 0,
      image: normalizeImageUrl(imageRaw),
      sizes: sizes,
      limited: isLimited
    });
  }
  return list;
}

function loadData() {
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

  var url = 'https://opensheet.elk.sh/' + SHEET_ID + '/' + encodeURIComponent(SHEET_NAME);
  fetch(url)
    .then(function(response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    })
    .then(function(rawData) {
      var parsedProducts = parseSheetRows(rawData);
      if (parsedProducts.length > 0) {
        products = parsedProducts;
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(products)); } catch (e) {}
      }
      renderCategories();
      renderProducts();
    })
    .catch(function(error) {
      console.error('Ошибка загрузки таблицы:', error);
      if (!hasCache) {
        var grid = document.getElementById('product-grid');
        if (grid) {
          grid.innerHTML = '<div class="empty-state"><p>Ошибка загрузки каталога (' + (error.message || 'сеть') + ')</p>' +
            '<button class="btn-primary" style="margin-top:12px;padding:10px 18px;" onclick="loadData()">Повторить</button></div>';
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
    var elName = document.getElementById('profile-name');
    var elUser = document.getElementById('profile-username');
    var elAvatar = document.getElementById('avatar-letter');
    if (elName) elName.textContent = fullName;
    if (elUser) elUser.textContent = currentUser.username ? '@' + currentUser.username : 'Пользователь';
    if (elAvatar) elAvatar.textContent = (currentUser.first_name || 'X').charAt(0).toUpperCase();
  }
  loadUserData();
}

function loadUserData() {
  var headers = {};
  if (tg && tg.initData) headers['X-Init-Data'] = tg.initData;

  fetch(SERVER_URL + '/api/orders', { headers: headers })
    .then(function(response) {
      if (!response.ok) throw new Error('Ошибка');
      return response.json();
    })
    .then(function(data) {
      allUserOrders = data.orders || [];
      var el = document.getElementById('stat-ordered');
      if (el) el.textContent = allUserOrders.length;
      renderOrders(allUserOrders);
    })
    .catch(function(error) { console.error('Ошибка заказов:', error); });

  fetch(SERVER_URL + '/api/returns', { headers: headers })
    .then(function(response) {
      if (!response.ok) throw new Error('Ошибка');
      return response.json();
    })
    .then(function(data) {
      allUserReturns = data.returns || [];
      var el = document.getElementById('stat-returns');
      if (el) el.textContent = allUserReturns.length;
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
    var statusClass = showStatus ? 'status-' + String(o.status).toLowerCase().replace(/\s+/g, '') : '';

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
    html += '<div class="order-price">' + Number(o.price || 0).toLocaleString() + ' ₽</div>';
    if (o.track) html += '<div class="order-track">🚚 Трек: ' + o.track + '</div>';
    html += '</div></div></div>';
  }
  list.innerHTML = html;
}

function renderReturns(returns) {
  var list = document.getElementById('returns-list');
  if (!list) return;
  if (returns.length === 0) { list.innerHTML = '<div class="empty-state"><p>Возвратов пока нет</p></div>'; return; }

  var html = '';
  for (var i = 0; i < returns.length; i++) {
    var r = returns[i];
    var statusClass = 'status-' + String(r.status).toLowerCase().replace(/\s+/g, '');
    html += '<div class="order-card">';
    html += '<div class="order-header">';
    html += '<span class="order-id">#' + r.returnId + '</span>';
    html += '<span class="order-status ' + statusClass + '">' + r.status + '</span>';
    html += '</div>';
    html += '<div class="order-info" style="padding-left: 4px;">';
    html += '<div class="order-title">↩️ ' + r.product + '</div>';
    html += '<div class="order-meta">Заказ: #' + r.orderId + '</div>';
    html += '<div class="order-meta">' + r.reason + '</div>';
    html += '<div class="order-meta">' + new Date(r.date).toLocaleDateString('ru-RU') + '</div>';
    html += '</div></div>';
  }
  list.innerHTML = html;
}

function renderCategories() {
  var tabs = document.getElementById('category-tabs');
  if (!tabs) return;
  var html = '';
  for (var i = 0; i < categories.length; i++) {
    var cat = categories[i];
    var isActive = activeCategory === cat.id ? 'active' : '';
    html += '<div class="cat-tab ' + isActive + '" onclick="filterCategory(\'' + cat.id + '\')">' + cat.name + '</div>';
  }
  tabs.innerHTML = html;
}

function filterCategory(catId) { activeCategory = catId; renderCategories(); renderProducts(); }

function getFilteredProducts() {
  var searchInput = document.getElementById('search-input');
  var search = searchInput ? searchInput.value.toLowerCase() : '';
  var filtered = [];
  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    var matchCat = activeCategory === 'all' || p.category === activeCategory;
    var matchSearch = String(p.name || '').toLowerCase().indexOf(search) !== -1;
    if (matchCat && matchSearch) filtered.push(p);
  }
  return filtered;
}

function renderProducts() {
  var filtered = getFilteredProducts();
  var grid = document.getElementById('product-grid');
  var count = document.getElementById('catalog-count');
  if (count) count.textContent = filtered.length + ' items';
  if (!grid) return;

  if (filtered.length === 0) { grid.innerHTML = '<div class="empty-state"><p>Товары не найдены</p></div>'; return; }

  var html = '';
  for (var i = 0; i < filtered.length; i++) {
    var p = filtered[i];
    var totalStock = 0;
    var sizesObj = p.sizes || {};
    var sizeKeys = Object.keys(sizesObj);
    for (var j = 0; j < sizeKeys.length; j++) totalStock += Number(sizesObj[sizeKeys[j]]) || 0;

    var sizesCount = sizeKeys.length;
    var sizesText = sizesCount + ' ' + (sizesCount === 1 ? 'размер' : sizesCount < 5 ? 'размера' : 'размеров');

    html += '<div class="prod-card" onclick="openProduct(' + p.id + ')">';
    html += '<div class="prod-img-wrap">';
    html += '<img src="' + (p.image || FALLBACK_IMG) + '" alt="' + String(p.name || '').replace(/"/g, '&quot;') + '" loading="lazy" onerror="this.src=FALLBACK_IMG; this.onerror=null;">';
    html += '<div class="prod-badges">';
    if (totalStock > 0) html += '<span class="badge badge-sizes">' + sizesText + '</span>';
    html += '</div></div>';
    html += '<div class="prod-info">';
    html += '<div class="prod-name">' + p.name + '</div>';
    html += '<div class="prod-price">' + (Number(p.price) || 0).toLocaleString() + ' ₽</div>';
    if (totalStock > 0) html += '<div class="prod-stock"><span class="dot"></span>В наличии</div>';
    else html += '<div class="prod-stock" style="color: #ff4d6d;"><span class="dot" style="background: #ff4d6d;"></span>Нет в наличии</div>';
    html += '</div></div>';
  }
  grid.innerHTML = html;
}

function filterProducts() { renderProducts(); }

function openProduct(id) {
  currentProduct = null;
  for (var i = 0; i < products.length; i++) {
    if (products[i].id === id) { currentProduct = products[i]; break; }
  }
  if (!currentProduct) return;

  selectedSize = null;
  var cat = { name: 'КАТЕГОРИЯ' };
  for (var i = 0; i < categories.length; i++) {
    if (categories[i].id === currentProduct.category) { cat = categories[i]; break; }
  }

  var totalStock = 0;
  var sizesObj = currentProduct.sizes || {};
  var sizeKeys = Object.keys(sizesObj);
  for (var i = 0; i < sizeKeys.length; i++) totalStock += Number(sizesObj[sizeKeys[i]]) || 0;

  var pImg = document.getElementById('p-image');
  if (pImg) {
    pImg.onerror = function() { this.src = FALLBACK_IMG; this.onerror = null; };
    pImg.src = currentProduct.image || FALLBACK_IMG;
  }

  var elBrand = document.getElementById('p-brand');
  var elTitle = document.getElementById('p-title');
  var elPrice = document.getElementById('p-price');
  var elStock = document.getElementById('stock-text');
  if (elBrand) elBrand.textContent = cat.name;
  if (elTitle) elTitle.textContent = currentProduct.name;
  if (elPrice) elPrice.textContent = (Number(currentProduct.price) || 0).toLocaleString() + ' ₽';
  if (elStock) elStock.textContent = totalStock > 0 ? 'В наличии' : 'Нет в наличии';

  var sizesEl = document.getElementById('p-sizes');
  var sizesHtml = '';
  var sizes = Object.entries(sizesObj);

  if (sizes.length === 0) {
    sizesHtml = '<div class="size-btn disabled">Нет размеров</div>';
  } else {
    for (var i = 0; i < sizes.length; i++) {
      var size = sizes[i][0];
      var stock = Number(sizes[i][1]) || 0;
      var disabledClass = stock === 0 ? 'disabled' : '';
      var stockLabel = stock > 0 ? stock + ' шт.' : 'Нет';
      sizesHtml += '<div class="size-btn ' + disabledClass + '" data-size="' + size + '" data-stock="' + stock + '" onclick="selectSize(this)">';
      sizesHtml += '<div class="size-name">' + size + '</div>';
      sizesHtml += '<div class="size-stock">' + stockLabel + '</div>';
      sizesHtml += '</div>';
    }
  }
  if (sizesEl) sizesEl.innerHTML = sizesHtml;
  var btnBuy = document.getElementById('btn-buy');
  if (btnBuy) btnBuy.disabled = true;
  showScreen('product');
}

function selectSize(el) {
  if (el.classList.contains('disabled')) return;
  var sizeBtns = document.querySelectorAll('.size-btn');
  for (var i = 0; i < sizeBtns.length; i++) sizeBtns[i].classList.remove('active');
  el.classList.add('active');
  selectedSize = el.dataset.size;
  var btnBuy = document.getElementById('btn-buy');
  if (btnBuy) btnBuy.disabled = false;
}

function goToPayment() {
  var elProd = document.getElementById('form-product');
  var elSize = document.getElementById('form-size');
  if (elProd && currentProduct) elProd.value = currentProduct.name;
  if (elSize && selectedSize) elSize.value = selectedSize;
  showScreen('payment2');
}

function handleFile(input, type) {
  var file = input.files[0];
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) { alert('Файл слишком большой. Максимум 10 МБ.'); return; }
  uploadedFiles[type] = file;
  document.getElementById('preview-' + type).style.display = 'block';
  if (file.type.indexOf('image/') === 0) {
    var reader = new FileReader();
    reader.onload = function(e) { document.getElementById('preview-img-' + type).src = e.target.result; };
    reader.readAsDataURL(file);
  }
  checkFormValid();
}

function checkFormValid() {
  var pvz = document.getElementById('form-pvz').value.trim();
  var btn = document.getElementById('btn-finish');
  btn.disabled = !(pvz && uploadedFiles.qr);
}

function submitApplication() {
  var product = document.getElementById('form-product').value.trim();
  var pvz = document.getElementById('form-pvz').value.trim();
  var size = document.getElementById('form-size').value.trim();
  var track = document.getElementById('form-track').value.trim();

  if (!product || !pvz || !size || !uploadedFiles.qr) { alert('Заполните ПВЗ и загрузите QR-код'); return; }

  var btn = document.getElementById('btn-finish');
  btn.disabled = true;
  btn.innerHTML = 'ОТПРАВКА...';

  var orderId = 'BX-' + Date.now().toString().slice(-6);
  var orderData = {
    orderId: orderId, product: product, pvz: pvz, size: size,
    track: track || 'Не указан',
    price: currentProduct ? currentProduct.price : 0,
    image: currentProduct ? currentProduct.image : '',
    userId: currentUser ? currentUser.id : null,
    username: currentUser ? currentUser.username : null,
    firstName: currentUser ? currentUser.first_name : null
  };

  var formData = new FormData();
  formData.append('order', JSON.stringify(orderData));
  formData.append('qrCode', uploadedFiles.qr);
  formData.append('initData', tg ? tg.initData : '');

  fetch(SERVER_URL + '/api/order', { method: 'POST', body: formData })
    .then(function(response) {
      if (!response.ok) throw new Error('Ошибка');
      return response.json();
    })
    .then(function(data) {
      document.getElementById('success-order-id').textContent = 'ЗАЯВКА #' + orderId;
      document.getElementById('success-product').textContent = product;
      document.getElementById('success-size').textContent = size;
      document.getElementById('success-pvz').textContent = pvz;
      showScreen('success');
    })
    .catch(function(error) {
      alert('Произошла ошибка. Попробуйте ещё раз.');
      btn.disabled = false;
      btn.innerHTML = 'ОТПРАВИТЬ ЗАЯВКУ →';
    });
}

function loadReturnsDropdown() {
  var select = document.getElementById('return-order-select');
  if (!select) return;
  select.innerHTML = '<option value="">— Выберите заказ —</option>';
  if (allUserOrders.length === 0) {
    select.innerHTML += '<option value="" disabled>У вас нет заказов</option>';
    return;
  }
  for (var i = 0; i < allUserOrders.length; i++) {
    var o = allUserOrders[i];
    var option = document.createElement('option');
    option.value = o.orderId;
    option.textContent = '#' + o.orderId + ' — ' + o.product + ' (' + o.size + ')';
    option.dataset.image = o.image || '';
    option.dataset.product = o.product;
    option.dataset.size = o.size;
    option.dataset.pvz = o.pvz || '';
    select.appendChild(option);
  }
}

function fillReturnFromOrder() {
  var select = document.getElementById('return-order-select');
  var selected = select.options[select.selectedIndex];
  if (!selected || !selected.value) return;
  document.getElementById('return-address').value = selected.dataset.pvz || '';
  checkReturnFormValid();
}

function handleReturnFile(input, type) {
  var file = input.files[0];
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) { alert('Файл слишком большой. Максимум 10 МБ.'); return; }
  returnFiles[type] = file;
  document.getElementById('preview-return-' + type).style.display = 'block';
  if (file.type.indexOf('image/') === 0) {
    var reader = new FileReader();
    reader.onload = function(e) { document.getElementById('preview-img-return-' + type).src = e.target.result; };
    reader.readAsDataURL(file);
  }
  checkReturnFormValid();
}

function checkReturnFormValid() {
  var orderId = document.getElementById('return-order-select').value;
  var reason = document.getElementById('return-reason').value;
  var address = document.getElementById('return-address').value.trim();
  var phone = document.getElementById('return-phone').value.trim();
  var btn = document.getElementById('btn-return');
  btn.disabled = !(orderId && reason && address && phone && returnFiles.qr);
}

function submitReturn() {
  var orderId = document.getElementById('return-order-select').value;
  var reason = document.getElementById('return-reason').value;
  var address = document.getElementById('return-address').value.trim();
  var pickupCode = document.getElementById('return-pickup-code').value.trim();
  var phone = document.getElementById('return-phone').value.trim();

  if (!orderId || !reason || !address || !phone || !returnFiles.qr) { alert('Заполните все обязательные поля и загрузите QR'); return; }

  var order = null;
  for (var i = 0; i < allUserOrders.length; i++) {
    if (allUserOrders[i].orderId === orderId) { order = allUserOrders[i]; break; }
  }
  if (!order) { alert('Заказ не найден'); return; }

  var btn = document.getElementById('btn-return');
  btn.disabled = true;
  btn.innerHTML = 'ОТПРАВКА...';

  var returnId = 'RET-' + Date.now().toString().slice(-6);
  var returnData = {
    returnId: returnId, orderId: orderId, product: order.product,
    image: order.image || '', reason: reason, address: address,
    pickupCode: pickupCode || 'Нет', phone: phone,
    userId: currentUser ? currentUser.id : null,
    username: currentUser ? currentUser.username : null,
    firstName: currentUser ? currentUser.first_name : null
  };

  var formData = new FormData();
  formData.append('return', JSON.stringify(returnData));
  formData.append('qrCode', returnFiles.qr);
  formData.append('initData', tg ? tg.initData : '');

  fetch(SERVER_URL + '/api/return', { method: 'POST', body: formData })
    .then(function(response) {
      if (!response.ok) throw new Error('Ошибка');
      return response.json();
    })
    .then(function(data) {
      alert('✅ Заявка на возврат #' + returnId + ' отправлена!');
      document.getElementById('return-order-select').value = '';
      document.getElementById('return-reason').value = '';
      document.getElementById('return-address').value = '';
      document.getElementById('return-pickup-code').value = '';
      document.getElementById('return-phone').value = '';
      document.getElementById('preview-return-qr').style.display = 'none';
      returnFiles = { qr: null };
      btn.disabled = true;
      btn.innerHTML = 'ОТПРАВИТЬ ЗАЯВКУ НА ВОЗВРАТ →';
      showScreen('profile');
    })
    .catch(function(error) {
      alert('Произошла ошибка. Попробуйте ещё раз.');
      btn.disabled = false;
      btn.innerHTML = 'ОТПРАВИТЬ ЗАЯВКУ НА ВОЗВРАТ →';
    });
}

document.addEventListener('DOMContentLoaded', function() {
  var formFields = ['form-pvz', 'form-track'];
  for (var i = 0; i < formFields.length; i++) {
    var el = document.getElementById(formFields[i]);
    if (el) el.addEventListener('input', checkFormValid);
  }
  var returnFields = ['return-order-select', 'return-reason', 'return-address', 'return-pickup-code', 'return-phone'];
  for (var i = 0; i < returnFields.length; i++) {
    var el = document.getElementById(returnFields[i]);
    if (el) {
      el.addEventListener('input', checkReturnFormValid);
      el.addEventListener('change', checkReturnFormValid);
    }
  }
});

if (window.location.hash === '#returns') {
  showScreen('returns');
}
loadData();
