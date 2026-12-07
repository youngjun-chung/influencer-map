const byId = id => document.getElementById(id);
const state = {
  places: [], filtered: [], selectedId: null, category: '전체', region: '전체', query: '', favoritesOnly: false,
  favorites: new Set(), tab: 'info', map: null, markers: new Map(), layer: null,
  routeMode: 'walking', routeStatus: 'idle', routeMessage: '', route: null,
  userLocation: null, routeLine: null, locationMarker: null, routeRequestId: 0,
};
const nf = new Intl.NumberFormat('ko-KR');
const sheetLabels = ['낮게', '중간', '높게'];
const sheetSnaps = { list: 1, detail: 1 };
const isMobileSheet = () => window.matchMedia('(max-width:700px)').matches;
function sheetElement(kind) { return kind === 'list' ? document.querySelector('.sidebar') : byId('detailPanel'); }
function sheetStops(kind) {
  const element = sheetElement(kind);
  const height = element.parentElement.getBoundingClientRect().height;
  const ratios = kind === 'list' ? [.22, .58, .92] : [.28, .74, .94];
  return [Math.min(height * .3, Math.max(kind === 'list' ? 140 : 160, height * ratios[0])), height * ratios[1], height * ratios[2]];
}
function applySheetHeight(kind, height) {
  const element = sheetElement(kind);
  element.style.setProperty('--sheet-height', Math.round(height) + 'px');
}
function applySheetSnap(kind) {
  if (!isMobileSheet()) return;
  const element = sheetElement(kind);
  const index = sheetSnaps[kind];
  applySheetHeight(kind, sheetStops(kind)[index]);
  element.classList.toggle('sheet-low', index === 0);
  const handle = kind === 'list' ? byId('listSheetHandle') : byId('detailSheetHandle');
  if (handle) {
    handle.setAttribute('aria-valuetext', sheetLabels[index]);
    const hint = handle.querySelector('.sheet-hint');
    if (hint) hint.textContent = index === 2 ? '끌어내리거나 눌러 목록 줄이기' : '끌어올리거나 눌러 목록 펼치기';
  }
}
function wireSheetHandle(kind) {
  const handle = kind === 'list' ? byId('listSheetHandle') : byId('detailSheetHandle');
  if (!handle) return;
  const element = sheetElement(kind);
  let drag = null;
  let suppressClick = false;
  function beginDrag(y, source, id) {
    if (!isMobileSheet()) return;
    drag = { source, id, y, height: element.getBoundingClientRect().height, moved: false };
    element.classList.add('sheet-dragging');
  }
  function moveDrag(y) {
    if (!drag) return;
    const delta = drag.y - y;
    if (Math.abs(delta) > 5) drag.moved = true;
    if (!drag.moved) return;
    const stops = sheetStops(kind);
    applySheetHeight(kind, Math.max(stops[0], Math.min(stops[2], drag.height + delta)));
  }
  function endDrag() {
    if (!drag) return;
    element.classList.remove('sheet-dragging');
    if (drag.moved) {
      const current = element.getBoundingClientRect().height;
      const stops = sheetStops(kind);
      sheetSnaps[kind] = stops.reduce((best, value, index) => Math.abs(value - current) < Math.abs(stops[best] - current) ? index : best, 0);
      applySheetSnap(kind);
      if (drag.source === 'pointer') {
        suppressClick = true;
        window.setTimeout(() => { suppressClick = false; }, 400);
      }
    }
    drag = null;
  }
  handle.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    beginDrag(event.clientY, 'pointer', event.pointerId);
    if (drag) handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (drag?.source === 'pointer' && drag.id === event.pointerId) moveDrag(event.clientY);
  });
  handle.addEventListener('pointerup', event => {
    if (drag?.source === 'pointer' && drag.id === event.pointerId) endDrag();
  });
  handle.addEventListener('pointercancel', event => {
    if (drag?.source === 'pointer' && drag.id === event.pointerId) endDrag();
  });
  handle.addEventListener('touchstart', event => {
    if (!isMobileSheet() || event.touches.length !== 1) return;
    const touch = event.touches[0];
    beginDrag(touch.clientY, 'touch', touch.identifier);
  }, { passive: true });
  handle.addEventListener('touchmove', event => {
    if (drag?.source !== 'touch') return;
    const touch = Array.from(event.touches).find(item => item.identifier === drag.id);
    if (!touch) return;
    event.preventDefault();
    moveDrag(touch.clientY);
  }, { passive: false });
  handle.addEventListener('touchend', event => {
    if (drag?.source === 'touch' && Array.from(event.changedTouches).some(item => item.identifier === drag.id)) endDrag();
  });
  handle.addEventListener('touchcancel', () => { if (drag?.source === 'touch') endDrag(); });
  handle.addEventListener('click', event => {
    if (!isMobileSheet()) return;
    if (suppressClick) { event.preventDefault(); return; }
    sheetSnaps[kind] = (sheetSnaps[kind] + 1) % 3;
    applySheetSnap(kind);
  });
  handle.addEventListener('keydown', event => {
    if (!isMobileSheet() || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    sheetSnaps[kind] = Math.max(0, Math.min(2, sheetSnaps[kind] + (event.key === 'ArrowUp' ? 1 : -1)));
    applySheetSnap(kind);
  });
}

try {
  const stored = JSON.parse(localStorage.getItem('influencer-place-favorites') || '[]');
  if (Array.isArray(stored)) state.favorites = new Set(stored);
} catch {}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch { return ''; }
}
function subsText(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '구독자 수 미표시';
  return n >= 10000 ? '구독자 ' + (Math.round(n / 1000) / 10) + '만' : '구독자 ' + nf.format(n);
}
function ratingText(value) {
  return value == null || value === '' ? '미확인' : Number(value).toFixed(1);
}
function mapRatingLink(provider, label, value, url, className = '') {
  const href = safeUrl(url);
  const rating = ratingText(value);
  const content = '<span>' + escapeHtml(label) + '</span><strong class="' + (value == null ? 'unavailable' : '') + '">' + escapeHtml(rating) + '</strong>';
  if (!href) return '<span class="' + escapeHtml(className) + ' unavailable" aria-label="' + escapeHtml(label + ' 지도 링크 미확인') + '">' + content + '</span>';
  return '<a class="' + escapeHtml(className) + ' provider-' + escapeHtml(provider) + '" href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer" aria-label="' + escapeHtml(label + ' 지도, 평점 ' + rating + ', 새 창에서 열기') + '">' + content + '</a>';
}
function thumbnail(videoId) {
  return /^[A-Za-z0-9_-]{11}$/.test(videoId || '') ? 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg' : '';
}
function favoritesSave() {
  try { localStorage.setItem('influencer-place-favorites', JSON.stringify([...state.favorites])); } catch {}
}
function selectedPlace() {
  return state.places.find(place => place.id === state.selectedId);
}
function favoriteToggle(id) {
  if (state.favorites.has(id)) state.favorites.delete(id);
  else state.favorites.add(id);
  favoritesSave();
  renderAll();
  if (state.selectedId === id) renderDetail();
}
function placeRegion(place) {
  return /서울(?:특별시)?\s*(\S+구)/.exec(place.address)?.[1] || "서울";
}
function getFiltered() {
  const query = state.query.toLocaleLowerCase('ko').trim();
  return state.places.filter(place => {
    if (state.region !== '전체' && placeRegion(place) !== state.region) return false;
    if (state.category !== '전체' && place.category !== state.category) return false;
    if (state.favoritesOnly && !state.favorites.has(place.id)) return false;
    if (!query) return true;
    const haystack = [place.name, place.address, place.category, place.hashtags, ...place.mentions.map(item => item.creator)].join(' ').toLocaleLowerCase('ko');
    return haystack.includes(query);
  });
}
function renderRegions() {
  const regions = ['전체', '강남구', '관악구', '용산구'];
  const container = byId('regionFilters');
  container.innerHTML = '';
  regions.forEach(region => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip' + (state.region === region ? ' active' : '');
    button.textContent = region;
    button.setAttribute('aria-pressed', state.region === region ? 'true' : 'false');
    button.addEventListener('click', () => {
      state.region = region;
      renderRegions();
      renderAll();
      fitMap();
    });
    container.appendChild(button);
  });
}
function renderCategories() {
  const counts = new Map();
  state.places.forEach(place => counts.set(place.category || '음식점', (counts.get(place.category || '음식점') || 0) + 1));
  const categories = ['전체', ...[...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b, 'ko'))];
  const container = byId('categoryFilters');
  container.innerHTML = '';
  categories.forEach(category => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip' + (state.category === category ? ' active' : '');
    button.textContent = category;
    button.setAttribute('aria-pressed', state.category === category ? 'true' : 'false');
    button.addEventListener('click', () => {
      state.category = category;
      renderCategories();
      renderAll();
    });
    container.appendChild(button);
  });
}
function renderList() {
  const list = byId('placeList');
  list.innerHTML = '';
  byId('filteredCount').textContent = nf.format(state.filtered.length) + '곳 표시';
  if (!state.filtered.length) {
    list.innerHTML = '<div class="empty-list">조건에 맞는 매장이 없습니다.<br>검색어나 필터를 바꿔 보세요.</div>';
    return;
  }
  const fragment = document.createDocumentFragment();
  state.filtered.forEach(place => {
    const card = document.createElement('article');
    card.className = 'place-card' + (state.selectedId === place.id ? ' selected' : '');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'place-card-main';
    button.setAttribute('aria-label', place.name + ' 상세 정보 보기');
    const isFavorite = state.favorites.has(place.id);
    button.innerHTML =
      '<div class="card-top"><span class="card-category">' + escapeHtml(place.category) + '</span><span class="card-favorite' + (isFavorite ? ' active' : '') + '" aria-hidden="true">' + (isFavorite ? '★' : '☆') + '</span></div>' +
      '<div class="card-name">' + escapeHtml(place.name) + '</div>' +
      '<div class="card-address">' + escapeHtml(place.address) + '</div>' +
      '<div class="card-bottom"><span class="youtube-badge">YouTube</span><span>영상 ' + nf.format(place.mentions.length) + '개</span></div>';
    button.addEventListener('click', () => selectPlace(place.id));
    const ratings = document.createElement('div');
    ratings.className = 'card-rating-links';
    ratings.setAttribute('aria-label', '지도별 평점과 매장 링크');
    ratings.innerHTML =
      mapRatingLink('naver', '네이버', place.ratings.naver, place.maps.naver, 'card-rating-link') +
      mapRatingLink('kakao', '카카오', place.ratings.kakao, place.maps.kakao, 'card-rating-link') +
      mapRatingLink('google', '구글', place.ratings.google, place.maps.google, 'card-rating-link');
    card.append(button, ratings);
    fragment.appendChild(card);
  });
  list.appendChild(fragment);
}
function pinIcon(active) {
  return L.divIcon({
    className: 'place-pin',
    html: '<div class="marker' + (active ? ' active' : '') + '"><span class="marker-inner"></span></div>',
    iconSize: active ? [35, 35] : [29, 29],
    iconAnchor: active ? [17, 35] : [14, 29],
  });
}
function renderMarkers() {
  if (!state.map) return;
  state.layer.clearLayers();
  state.markers.clear();
  state.filtered.forEach(place => {
    const marker = L.marker([place.lat, place.lng], { icon: pinIcon(state.selectedId === place.id), title: place.name });
    marker.addTo(state.layer);
    marker.on('click', () => selectPlace(place.id));
    state.markers.set(place.id, marker);
  });
}
function renderAll() {
  state.filtered = getFiltered();
  renderList();
  renderMarkers();
  const favoriteButton = byId('favoritesOnly');
  favoriteButton.classList.toggle('active', state.favoritesOnly);
  favoriteButton.setAttribute('aria-pressed', String(state.favoritesOnly));
  favoriteButton.innerHTML = '<span aria-hidden="true">' + (state.favoritesOnly ? '★' : '☆') + '</span> 저장';
}
function mapLink(label, url, className) {
  const safe = safeUrl(url);
  return safe ? '<a class="map-link ' + (className || '') + '" href="' + escapeHtml(safe) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(label) + '</a>' : '';
}
function kakaoDirectionsUrl(place) {
  const destination = encodeURIComponent(place.name) + ',' + place.lat + ',' + place.lng;
  if (!state.userLocation) return 'https://map.kakao.com/link/to/' + destination;
  const origin = encodeURIComponent('현재 위치') + ',' + state.userLocation.lat + ',' + state.userLocation.lng;
  return 'https://map.kakao.com/link/by/' + (state.routeMode === 'driving' ? 'car' : 'walk') + '/' + origin + '/' + destination;
}
function distanceText(meters) {
  return meters >= 1000 ? (meters / 1000).toFixed(1) + ' km' : Math.round(meters) + ' m';
}
function durationText(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes >= 60 ? Math.floor(minutes / 60) + '시간 ' + minutes % 60 + '분' : minutes + '분';
}
function routePanelHtml(place) {
  const modeName = state.routeMode === 'driving' ? '자동차' : '도보';
  const modes = [['walking', '도보'], ['driving', '자동차']];
  let status = '현 위치를 확인한 뒤 매장까지의 경로를 지도에 표시합니다.';
  if (state.routeStatus === 'locating') status = '현재 위치를 확인하고 있습니다…';
  if (state.routeStatus === 'loading') status = modeName + ' 경로를 계산하고 있습니다…';
  if (state.routeStatus === 'ready' && state.route) {
    status = modeName + ' ' + distanceText(state.route.distanceMeters) + ' · 예상 ' + durationText(state.route.durationSeconds);
  }
  if (state.routeStatus === 'error') status = state.routeMessage || '경로를 계산하지 못했습니다. 카카오맵에서 길찾기를 확인하세요.';
  const label = state.routeStatus === 'locating' || state.routeStatus === 'loading' ? '길찾기 진행 중' : state.route ? '현 위치에서 다시 찾기' : '현 위치에서 길찾기';
  const routeLink = kakaoDirectionsUrl(place);
  return '<section class="route-box" aria-label="현 위치에서 길찾기">' +
    '<div class="route-heading"><strong>길찾기</strong><span>현 위치 → 매장</span></div>' +
    '<div class="route-modes" role="group" aria-label="이동 수단">' +
    modes.map(([value, text]) => '<button type="button" data-route-mode="' + value + '" class="' + (state.routeMode === value ? 'active' : '') + '" aria-pressed="' + (state.routeMode === value) + '">' + text + '</button>').join('') +
    '</div>' +
    '<p class="route-status" role="status">' + escapeHtml(status) + '</p>' +
    '<div class="route-actions"><button id="startRoute" type="button" class="route-start" ' + (state.routeStatus === 'locating' || state.routeStatus === 'loading' ? 'disabled' : '') + '>' + label + '</button>' +
    '<a class="route-external" href="' + escapeHtml(routeLink) + '" target="_blank" rel="noopener noreferrer">카카오맵 길찾기</a></div>' +
    '<p class="route-privacy">현재 위치 허용 시 좌표가 경로 계산 서버로 전송됩니다.</p>' +
    (state.routeStatus === 'ready' ? '<p class="route-credit">경로: OpenStreetMap / FOSSGIS · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer">지도 오류 수정</a>' + (state.routeMode === 'driving' ? '<br>자동차 예상 시간은 실시간 교통을 반영하지 않습니다.' : '') + '</p>' : '') +
    '</section>';
}
function heroHtml(place) {
  const images = place.mentions.map(item => thumbnail(item.videoId)).filter(Boolean).slice(0, 2);
  const content = images.length
    ? images.map(url => '<img src="' + escapeHtml(url) + '" alt="유튜브 영상 썸네일" loading="lazy">').join('')
    : '<div class="detail-hero-placeholder" aria-hidden="true">●</div>';
  return '<div class="detail-hero">' + content + '<button id="closeDetail" class="detail-close" type="button" aria-label="상세 정보 닫기">×</button></div>';
}
function infoHtml(place) {
  const labels = [['naver', '네이버', place.ratings.naver, place.maps.naver], ['kakao', '카카오', place.ratings.kakao, place.maps.kakao], ['google', '구글', place.ratings.google, place.maps.google]];
  return '<h3 class="section-title">지도 평점</h3><div class="ratings">' +
    labels.map(pair => mapRatingLink(pair[0], pair[1], pair[2], pair[3], 'rating-card')).join('') +
    '</div><div class="review-callout"><span><strong>영상 언급 ' + nf.format(place.mentions.length) + '건</strong><br>원본 유튜브 영상으로 확인하세요.</span><span aria-hidden="true">▶</span></div>' +
    '<div class="map-links">' + mapLink('카카오맵', place.maps.kakao, 'kakao') + mapLink('네이버 지도', place.maps.naver) + mapLink('구글 지도', place.maps.google) + '</div>';
}
function menuHtml(place) {
  const videos = place.mentions.filter(item => thumbnail(item.videoId)).slice(0, 4);
  return '<h3 class="section-title">메뉴 · 사진</h3>' +
    '<p class="menu-note">메뉴와 매장 사진은 지도 서비스에서 확인할 수 있습니다. 아래 썸네일을 누르면 해당 유튜브 영상으로 이동합니다.</p>' +
    '<div class="map-links">' + mapLink('카카오맵에서 보기', place.maps.kakao, 'kakao') + mapLink('네이버 지도에서 보기', place.maps.naver) + '</div>' +
    (videos.length ? '<div class="video-gallery">' + videos.map(item => '<a href="' + escapeHtml(safeUrl(item.url)) + '" target="_blank" rel="noopener noreferrer" aria-label="' + escapeHtml(item.title) + ' 영상 보기"><img src="' + escapeHtml(thumbnail(item.videoId)) + '" loading="lazy" alt="유튜브 영상 썸네일"></a>').join('') + '</div>' : '');
}
function reviewsHtml(place) {
  return '<h3 class="section-title">매장을 언급한 영상 <span style="color:#a67c00">' + nf.format(place.mentions.length) + '</span></h3>' +
    '<div class="review-list">' + place.mentions.map(item => {
      const image = thumbnail(item.videoId);
      const href = safeUrl(item.url);
      return '<a class="review-item" href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">' +
        (image ? '<img class="review-thumb" src="' + escapeHtml(image) + '" alt="영상 썸네일" loading="lazy">' : '') +
        '<span class="review-copy"><span class="review-title">' + escapeHtml(item.title) + '</span><span class="review-creator">' + escapeHtml(item.creator) + ' · ' + escapeHtml(subsText(item.subscribers)) + '</span></span></a>';
    }).join('') + '</div>';
}
function renderDetail() {
  const panel = byId('detailPanel');
  const place = selectedPlace();
  if (!place) { panel.hidden = true; document.body.classList.remove('detail-open', 'route-active'); return; }
  panel.hidden = false;
  document.body.classList.add('detail-open');
  document.body.classList.toggle('route-active', state.routeStatus === 'ready');
  const isFavorite = state.favorites.has(place.id);
  const tabs = [['info', '정보'], ['menu', '메뉴 · 사진'], ['reviews', '인플루언서 리뷰']];
  const content = state.tab === 'menu' ? menuHtml(place) : state.tab === 'reviews' ? reviewsHtml(place) : infoHtml(place);
  panel.innerHTML = '<button id="detailSheetHandle" class="sheet-handle" type="button" aria-label="매장 정보 높이 조절" aria-valuetext="' + sheetLabels[sheetSnaps.detail] + '" title="위아래로 드래그하거나 눌러 높이 변경"><span class="sheet-grip" aria-hidden="true"></span></button>' + heroHtml(place) +
    '<div class="detail-summary"><div class="detail-kicker">' + escapeHtml(place.category) + ' · ' + escapeHtml(placeRegion(place)) + '</div>' +
    '<div class="detail-heading"><h2>' + escapeHtml(place.name) + '</h2><button id="savePlace" type="button" class="save-button' + (isFavorite ? ' saved' : '') + '" aria-pressed="' + isFavorite + '">' + (isFavorite ? '★ 저장됨' : '☆ 저장') + '</button></div>' +
    '<p class="detail-address">' + escapeHtml(place.address) + '</p><p class="detail-tags">' + escapeHtml(place.hashtags) + '</p>' + routePanelHtml(place) + '</div>' +
    '<div class="detail-tabs" role="tablist" aria-label="매장 정보 탭">' +
    tabs.map(tab => '<button type="button" class="detail-tab' + (state.tab === tab[0] ? ' active' : '') + '" data-tab="' + tab[0] + '" role="tab" aria-selected="' + (state.tab === tab[0]) + '">' + tab[1] + '</button>').join('') +
    '</div><div class="detail-content" role="tabpanel">' + content + '</div>';
  applySheetSnap('detail');
  wireSheetHandle('detail');
  panel.querySelector('#closeDetail').addEventListener('click', closeDetail);
  panel.querySelector('#savePlace').addEventListener('click', () => favoriteToggle(place.id));
  panel.querySelector('#startRoute').addEventListener('click', startRoute);
  panel.querySelectorAll('[data-route-mode]').forEach(button => button.addEventListener('click', () => setRouteMode(button.getAttribute('data-route-mode'))));
  panel.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => {
    state.tab = button.getAttribute('data-tab');
    renderDetail();
  }));
}
function removeRouteDrawing() {
  if (state.map && state.routeLine) state.map.removeLayer(state.routeLine);
  if (state.map && state.locationMarker) state.map.removeLayer(state.locationMarker);
  state.routeLine = null;
  state.locationMarker = null;
}
function clearRoute() {
  state.routeRequestId += 1;
  removeRouteDrawing();
  state.route = null;
  state.userLocation = null;
  state.routeStatus = 'idle';
  state.routeMessage = '';
  document.body.classList.remove('route-active');
}
function setRouteMode(mode) {
  if (mode !== 'walking' && mode !== 'driving') return;
  if (state.routeMode === mode) return;
  state.routeMode = mode;
  state.route = null;
  removeRouteDrawing();
  const place = selectedPlace();
  if (place && state.userLocation) calculateRoute(place);
  else renderDetail();
}
function geolocationErrorMessage(error) {
  if (error && error.code === 1) return '위치 권한이 거부됐습니다. 카카오맵에서 출발지를 선택할 수 있습니다.';
  if (error && error.code === 2) return '현재 위치를 확인할 수 없습니다. 카카오맵에서 출발지를 선택해 주세요.';
  if (error && error.code === 3) return '위치 확인 시간이 초과됐습니다. 다시 시도하거나 카카오맵에서 확인해 주세요.';
  return '현재 위치를 확인할 수 없습니다. 카카오맵 길찾기를 이용해 주세요.';
}
async function startRoute() {
  const place = selectedPlace();
  if (!place) return;
  if (!navigator.geolocation) {
    state.routeStatus = 'error';
    state.routeMessage = '이 브라우저는 위치 확인을 지원하지 않습니다. 카카오맵에서 출발지를 선택해 주세요.';
    renderDetail();
    return;
  }
  const requestId = ++state.routeRequestId;
  state.routeStatus = 'locating';
  state.routeMessage = '';
  state.route = null;
  removeRouteDrawing();
  renderDetail();
  try {
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    });
    if (requestId !== state.routeRequestId || state.selectedId !== place.id) return;
    state.userLocation = { lat: position.coords.latitude, lng: position.coords.longitude };
    await calculateRoute(place, requestId);
  } catch (error) {
    if (requestId !== state.routeRequestId || state.selectedId !== place.id) return;
    state.routeStatus = 'error';
    state.routeMessage = geolocationErrorMessage(error);
    renderDetail();
  }
}
function drawRoute() {
  removeRouteDrawing();
  if (!state.map || !window.L || !state.route || !state.userLocation) return;
  const latlngs = state.route.coordinates.map(pair => [pair[1], pair[0]]);
  state.routeLine = L.polyline(latlngs, { color: '#1878c8', weight: 6, opacity: .9, lineJoin: 'round', lineCap: 'round' }).addTo(state.map);
  state.locationMarker = L.circleMarker([state.userLocation.lat, state.userLocation.lng], {
    radius: 8, color: '#ffffff', weight: 3, fillColor: '#1878c8', fillOpacity: 1,
  }).addTo(state.map).bindTooltip('현 위치');
  requestAnimationFrame(fitRoute);
}
function fitRoute() {
  if (!state.map || !state.routeLine) return;
  const mobile = window.matchMedia('(max-width:700px)').matches;
  const bounds = state.routeLine.getBounds();
  state.map.fitBounds(bounds, {
    paddingTopLeft: [32, 32],
    paddingBottomRight: mobile ? [32, Math.min(290, Math.round(window.innerHeight * .38))] : [440, 42],
    maxZoom: 16,
  });
}
async function calculateRoute(place, requestId = ++state.routeRequestId) {
  if (!state.userLocation) return;
  state.routeStatus = 'loading';
  state.route = null;
  state.routeMessage = '';
  renderDetail();
  try {
    const url = new URL('/api/route', location.href);
    for (const [key, value] of Object.entries({
      fromLat: state.userLocation.lat, fromLng: state.userLocation.lng,
      toLat: place.lat, toLng: place.lng, mode: state.routeMode,
    })) url.searchParams.set(key, String(value));
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('경로 서비스 응답 오류');
    const route = await response.json();
    if (!Array.isArray(route.coordinates) || route.coordinates.length < 2 || route.coordinates.length > 20000 ||
        !Number.isFinite(route.distanceMeters) || !Number.isFinite(route.durationSeconds) ||
        !route.coordinates.every(pair => Array.isArray(pair) && pair.length === 2 && Number.isFinite(pair[0]) && Number.isFinite(pair[1]))) {
      throw new Error('경로 데이터 오류');
    }
    if (requestId !== state.routeRequestId || state.selectedId !== place.id) return;
    state.route = route;
    state.routeStatus = 'ready';
    renderDetail();
    drawRoute();
  } catch {
    if (requestId !== state.routeRequestId || state.selectedId !== place.id) return;
    state.routeStatus = 'error';
    state.routeMessage = '경로를 계산하지 못했습니다. 카카오맵에서 길찾기를 확인해 주세요.';
    renderDetail();
  }
}
function selectPlace(id) {
  if (state.selectedId !== id) clearRoute();
  state.selectedId = id;
  state.tab = 'info';
  renderList();
  renderMarkers();
  renderDetail();
  const place = selectedPlace();
  if (place && state.map) {
    const mobile = window.matchMedia('(max-width:700px)').matches;
    state.map.flyTo([place.lat - (mobile ? 0.004 : 0), place.lng], Math.max(state.map.getZoom(), 15), { duration: 0.35 });
  }
}
function closeDetail() {
  clearRoute();
  state.selectedId = null;
  renderDetail();
  renderList();
  renderMarkers();
}
function fitMap() {
  if (state.routeLine) { fitRoute(); return; }
  if (!state.map || !state.filtered.length) return;
  const bounds = L.latLngBounds(state.filtered.map(place => [place.lat, place.lng]));
  state.map.fitBounds(bounds.pad(0.08), { padding: [28, 28], maxZoom: 14 });
}
function initMap() {
  if (!window.L) { byId('mapError').hidden = false; return; }
  state.map = L.map('map', { zoomControl: false, attributionControl: false, scrollWheelZoom: true }).setView([37.515, 126.995], 12);
  L.control.attribution({ position: 'topright' }).addTo(state.map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> 기여자',
    maxZoom: 19,
  }).addTo(state.map);
  L.control.zoom({ position: 'bottomright' }).addTo(state.map);
  state.layer = L.layerGroup().addTo(state.map);
  window.addEventListener('resize', () => {
    state.map.invalidateSize();
    if (state.routeLine) fitRoute();
  });
}
async function load(refresh = false) {
  const button = byId('refreshData');
  button.disabled = true;
  byId('syncState').textContent = refresh ? '구글 시트를 다시 읽는 중…' : '데이터를 불러오는 중…';
  try {
    const response = await fetch(refresh ? '/api/places?refresh=1' : '/api/places', { cache: 'no-store' });
    if (!response.ok) throw new Error('데이터 응답 오류');
    const data = await response.json();
    state.places = Array.isArray(data.places) ? data.places : [];
    const hadSelection = Boolean(state.selectedId);
    if (state.selectedId && !state.places.some(place => place.id === state.selectedId)) {
      clearRoute();
      state.selectedId = null;
    } else if (refresh && state.route) {
      clearRoute();
    }
    if (hadSelection) renderDetail();
    if (state.category !== '전체' && !state.places.some(place => place.category === state.category)) state.category = '전체';
    byId('placeCount').textContent = nf.format(state.places.length);
    byId('reviewCount').textContent = nf.format(data.mentionCount || 0);
    const sync = byId('syncState');
    sync.classList.toggle('live', data.source === 'sheet');
    sync.textContent = data.source === 'sheet' ? (refresh ? '방금 구글 시트 내용을 반영했습니다' : '구글 시트 데이터 · 수정 후 시트 갱신') : '시트를 읽지 못해 저장된 데이터를 표시합니다';
    renderRegions();
    renderCategories();
    renderAll();
    if (state.map && state.places.length) {
      setTimeout(() => { state.map.invalidateSize(); fitMap(); }, 100);
    }
  } catch {
    byId('syncState').textContent = refresh && state.places.length ? '갱신 실패 · 기존 데이터를 표시합니다' : '데이터를 불러오지 못했습니다';
    if (!state.places.length) {
      byId('placeList').innerHTML = '<div class="empty-list">잠시 후 다시 시도해 주세요.</div>';
      byId('filteredCount').textContent = '0곳 표시';
    }
  } finally {
    button.disabled = false;
  }
}

byId('searchInput').addEventListener('input', event => {
  state.query = event.target.value;
  renderAll();
});
byId('favoritesOnly').addEventListener('click', () => {
  state.favoritesOnly = !state.favoritesOnly;
  renderAll();
});
byId('fitMapBtn').addEventListener('click', fitMap);
byId('refreshData').addEventListener('click', () => load(true));
document.addEventListener('keydown', event => { if (event.key === 'Escape' && state.selectedId) closeDetail(); });
let installPrompt = null;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  byId('installBtn').hidden = false;
});
byId('installBtn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  byId('installBtn').hidden = true;
});
wireSheetHandle('list');
applySheetSnap('list');
window.addEventListener('resize', () => { applySheetSnap('list'); applySheetSnap('detail'); });
initMap();
load();
