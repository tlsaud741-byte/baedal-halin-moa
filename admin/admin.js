let catalog = null;
let pendingData = {
  schemaVersion: 1,
  lastRunAt: null,
  lastRunDateKst: null,
  lastExpiredCount: 0,
  items: [],
  brandStatuses: [],
};
let activeCategoryId = 'chicken';
let activeFilter = 'all';
let serverAvailable = false;

const elTabs = document.getElementById('category-tabs');
const elStatusBox = document.getElementById('category-status-box');
const elBrandList = document.getElementById('brand-list');
const elToast = document.getElementById('status-toast');
const elAddBrandForm = document.getElementById('add-brand-form');
const elPromoModal = document.getElementById('promo-modal');
const elPromoForm = document.getElementById('promo-form');
const elGithubModal = document.getElementById('github-modal');
const elPendingHeading = document.getElementById('pending-heading');
const elPendingLastRun = document.getElementById('pending-last-run');
const elPendingList = document.getElementById('pending-list');
const elManualHeading = document.getElementById('manual-heading');
const elManualList = document.getElementById('manual-list');

function getTodayKst() {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const base = dateStr ? new Date(`${dateStr}T00:00:00Z`) : new Date(`${getTodayKst()}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function daysBetween(fromStr, toStr) {
  if (!fromStr || !toStr) return 0;
  const a = new Date(`${fromStr}T00:00:00Z`).getTime();
  const b = new Date(`${toStr}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

function isStalePromo(promo, today) {
  if (promo.status !== 'published') return false;
  if (promo.endDate && promo.endDate < today) return false;
  return daysBetween(promo.verifiedAt, today) > 7;
}

function showToast(msg, isError = false) {
  elToast.textContent = msg;
  elToast.classList.remove('hidden', 'error');
  if (isError) elToast.classList.add('error');
  window.clearTimeout(showToast._timer);
  showToast._timer = window.setTimeout(() => elToast.classList.add('hidden'), 4500);
}

function classifyPromo(promo, today) {
  if (promo.status !== 'published') return 'ended';
  if (promo.endDate && promo.endDate < today) return 'ended';
  if (promo.endDate && daysBetween(today, promo.endDate) <= 3) return 'ending';
  return 'active';
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getActiveCategory() {
  return catalog.categories.find((c) => c.id === activeCategoryId) || catalog.categories[0];
}

function findBrandByCategoryAndId(categoryId, brandId) {
  const cat = catalog?.categories?.find((c) => c.id === categoryId);
  return cat?.brands?.find((b) => b.id === brandId) || null;
}

async function savePendingToServer() {
  if (!serverAvailable) return;
  try {
    await fetch('/api/pending-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pendingData),
    });
  } catch {
    // 오프라인 무시
  }
}

async function saveCatalogAndPendingToServer() {
  if (!serverAvailable) {
    showToast('관리 서버가 꺼져 있어요. [catalog.json 내려받기]로 저장한 뒤 GitHub에 올려 주세요.');
    return true;
  }
  const res = await fetch('/api/approve-item', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ catalog, pending: pendingData }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    showToast(data.error || '저장하지 못했어요.', true);
    return false;
  }
  return true;
}

function isLikelyDiscountItem(item) {
  if (typeof item.likelyDiscount === 'boolean') return item.likelyDiscount;
  if (item.type === 'missing_candidate' || item.type === 'changed_candidate') return true;
  if (item.discountHint && String(item.discountHint).trim().length > 0) return true;
  const combined = `${item.title || ''} ${item.detectedSummary || ''}`;
  return /(\d{1,3}(?:,\d{3})+\s*원|\d+\s*(?:천|만)\s*원|\d{1,2}\s*%|반값)/.test(combined);
}

function renderPendingCard(item) {
  const typeLabelMap = {
    new_candidate: '새 할인 후보',
    changed_candidate: '내용 바뀜',
    missing_candidate: '공식 페이지에서 안 보임',
  };
  const label = typeLabelMap[item.type] || '확인 필요';
  const safeUrl = String(item.sourceUrl || '').startsWith('http') ? escapeHtml(item.sourceUrl) : '#';
  const approveBtnText =
    item.type === 'missing_candidate' ? '확인하고 행사 끝내기' : '확인하고 앱에 올리기';
  return `<article class="pending-card">
    <div class="pending-card-head">
      <span class="type-badge ${escapeHtml(item.type)}">${escapeHtml(label)}</span>
      <strong>${escapeHtml(item.brandName)}</strong>
      <span class="menu-meta">감지일 ${escapeHtml(item.detectedAt || '')}</span>
    </div>
    <div class="pending-title">${escapeHtml(item.title)}</div>
    ${item.previousSummary ? `<div class="menu-meta">이전: ${escapeHtml(item.previousSummary)}</div>` : ''}
    <div class="menu-meta">내용: ${escapeHtml(item.detectedSummary || '원문 링크에서 조건을 확인해 주세요.')}</div>
    <div class="pending-actions">
      <a class="btn secondary small link-btn" href="${safeUrl}" target="_blank" rel="noopener noreferrer">원래 페이지 열기 ↗</a>
      <button type="button" class="btn primary small" data-pending-action="approve" data-pending-id="${escapeHtml(item.id)}">${approveBtnText}</button>
      <button type="button" class="btn danger small" data-pending-action="reject" data-pending-id="${escapeHtml(item.id)}">올리지 않기</button>
    </div>
  </article>`;
}

function renderPendingPanel() {
  const waiting = (pendingData.items || []).filter((i) => i.status === 'pending');
  const discountItems = waiting.filter(isLikelyDiscountItem);
  const nonDiscountItems = waiting.filter((i) => !isLikelyDiscountItem(i));

  elPendingHeading.textContent =
    nonDiscountItems.length > 0
      ? `확인 대기 (할인 후보 ${discountItems.length}건 · 할인 아닐 수 있음 ${nonDiscountItems.length}건)`
      : `확인 대기 (${waiting.length}건)`;
  elPendingLastRun.textContent = pendingData.lastRunDateKst
    ? `마지막 확인: ${pendingData.lastRunDateKst} · 자동 종료 ${pendingData.lastExpiredCount || 0}건`
    : '아직 자동 확인 기록 없음';

  if (waiting.length === 0) {
    elPendingList.innerHTML = `<div class="empty-inline">지금 확인 대기 중인 새 할인 후보가 없어요. 매일 새벽 자동 확인이 새 소식을 찾으면 여기에 모여요.</div>`;
    return;
  }

  const mainHtml =
    discountItems.length > 0
      ? discountItems.map(renderPendingCard).join('')
      : `<div class="empty-inline">지금 할인 금액이나 할인율이 보이는 새 후보가 없어요.</div>`;

  const foldedHtml =
    nonDiscountItems.length > 0
      ? `<details class="non-discount-collapse" data-testid="non-discount-details">
          <summary>할인 아닐 수 있음 (${nonDiscountItems.length}건) — 굿즈·이용 안내·문화·매장 오픈 행사 펼쳐 보기</summary>
          <div class="non-discount-body">
            ${nonDiscountItems.map(renderPendingCard).join('')}
          </div>
        </details>`
      : '';

  elPendingList.innerHTML = mainHtml + foldedHtml;

  elPendingList.querySelectorAll('[data-pending-action="reject"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = pendingData.items.find((i) => i.id === btn.dataset.pendingId);
      if (!item) return;
      item.status = 'rejected';
      item.reviewedAt = getTodayKst();
      await savePendingToServer();
      renderPendingPanel();
      showToast('이 후보는 올리지 않음으로 처리했어요.');
    });
  });

  elPendingList.querySelectorAll('[data-pending-action="approve"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = pendingData.items.find((i) => i.id === btn.dataset.pendingId);
      if (!item) return;
      const today = getTodayKst();

      if (item.type === 'missing_candidate' && item.promoId) {
        const brand = findBrandByCategoryAndId(item.categoryId, item.brandId);
        const promo = brand?.promotions?.find((p) => p.id === item.promoId);
        if (promo) {
          promo.status = 'ended';
          promo.verifiedAt = today;
          catalog.updatedAt = today;
        }
        item.status = 'approved';
        item.reviewedAt = today;
        const ok = await saveCatalogAndPendingToServer();
        if (ok) {
          renderAll();
          showToast(`${item.brandName} 행사를 끝냄으로 내렸어요. GitHub에도 올려 주세요.`);
        }
        return;
      }

      // 새 후보·변경 후보는 할인 추가 창에 원문 정보를 미리 채워 사람이 최종 숫자를 확인하도록 함
      elPromoForm.reset();
      elPromoForm.elements.brandId.value = item.brandId;
      elPromoForm.elements.categoryId.value = item.categoryId;
      elPromoForm.elements.pendingItemId.value = item.id;
      elPromoForm.elements.title.value = item.title || '';
      elPromoForm.elements.sourceName.value = `${item.brandName} 공식 홈페이지`;
      elPromoForm.elements.sourceUrl.value = item.sourceUrl || '';
      elPromoForm.elements.startDate.value = item.startDate || today;
      elPromoForm.elements.endDate.value = item.endDate || '';
      elPromoForm.elements.note.value = item.discountHint
        ? `감지 문구: ${item.discountHint} (원문 페이지에서 정확한 금액·조건 확인 완료)`
        : '';

      const hint = String(item.discountHint || '');
      const wonMatch = hint.replaceAll(',', '').match(/(\d+)\s*원/);
      const pctMatch = hint.match(/(\d+)\s*%/);
      if (pctMatch) {
        elPromoForm.elements.discountType.value = 'percent';
        elPromoForm.elements.discountValue.value = pctMatch[1];
      } else if (wonMatch) {
        elPromoForm.elements.discountType.value = 'fixed';
        elPromoForm.elements.discountValue.value = wonMatch[1];
      }
      if (hint.includes('최대')) {
        elPromoForm.elements.isUpTo.checked = true;
      }

      document.getElementById('promo-modal-title').textContent = `${item.brandName} 할인 확인 후 올리기`;
      document.getElementById('btn-submit-promo').textContent = '확인하고 앱에 올리기';
      elPromoModal.classList.remove('hidden');
    });
  });
}

function renderManualPanel() {
  const manuals = (pendingData.brandStatuses || []).filter((b) => b.status === 'manual_required');
  elManualHeading.textContent = `직접 확인 필요 (${manuals.length}곳)`;

  if (manuals.length === 0) {
    elManualList.innerHTML = `<div class="empty-inline">자동 확인 목록을 불러오면 직접 확인이 필요한 브랜드와 사유가 여기에 보여요.</div>`;
    return;
  }

  const today = getTodayKst();
  elManualList.innerHTML = manuals
    .map((b) => {
      const checkedToday = b.manualCheckedAt === today;
      const safeUrl = String(b.manualCheckUrl || '').startsWith('http') ? escapeHtml(b.manualCheckUrl) : '#';
      return `<div class="manual-card${checkedToday ? ' is-checked' : ''}">
        <div class="manual-card-top">
          <strong>${escapeHtml(b.name)}</strong>
          ${checkedToday ? `<span class="promo-badge">오늘 확인함</span>` : `<span class="promo-badge ending">직접 확인</span>`}
        </div>
        <div class="menu-meta">${escapeHtml(b.reason || '사유 미상')}</div>
        <div class="promo-actions">
          <a class="btn secondary small link-btn" href="${safeUrl}" target="_blank" rel="noopener noreferrer">공식 사이트 ↗</a>
          <button type="button" class="btn secondary small" data-manual-check="${escapeHtml(b.categoryId)}:${escapeHtml(b.brandId)}">오늘 직접 확인함</button>
        </div>
      </div>`;
    })
    .join('');

  elManualList.querySelectorAll('[data-manual-check]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const [catId, brandId] = String(btn.dataset.manualCheck).split(':');
      const row = pendingData.brandStatuses.find((x) => x.categoryId === catId && x.brandId === brandId);
      if (!row) return;
      row.manualCheckedAt = getTodayKst();
      await savePendingToServer();
      renderManualPanel();
      showToast(`${row.name}을 오늘 직접 확인함으로 표시했어요.`);
    });
  });
}

function renderTabs() {
  elTabs.innerHTML = catalog.categories
    .map((cat) => {
      const isOpen = cat.brands.length >= cat.minBrandsToOpen;
      const badge = isOpen ? '공개중' : '숨김';
      return `<button type="button" class="tab-btn${cat.id === activeCategoryId ? ' active' : ''}" data-cat="${escapeHtml(cat.id)}">
        ${escapeHtml(cat.label)} (${cat.brands.length}/${cat.minBrandsToOpen} · ${badge})
      </button>`;
    })
    .join('');

  elTabs.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategoryId = btn.dataset.cat;
      renderAll();
    });
  });
}

function renderCategoryStatus(cat) {
  const isOpen = cat.brands.length >= cat.minBrandsToOpen;
  if (isOpen) {
    elStatusBox.textContent = `${cat.label}은 ${cat.brands.length}개 브랜드가 채워져 앱 화면에 공개되고 있어요. (기준 확인일: ${catalog.updatedAt})`;
  } else {
    const need = cat.minBrandsToOpen - cat.brands.length;
    elStatusBox.textContent = `${cat.label}은 아직 ${cat.brands.length}개뿐이라 앱에서 숨겨져 있어요. ${need}개만 더 채우면 자동으로 열려요.`;
  }
}

function renderBrands() {
  const cat = getActiveCategory();
  renderCategoryStatus(cat);
  const today = getTodayKst();

  const filtered = cat.brands.filter((brand) => {
    if (activeFilter === 'all') return true;
    const states = brand.promotions.map((p) => classifyPromo(p, today));
    if (activeFilter === 'stale') return brand.promotions.some((p) => isStalePromo(p, today));
    if (activeFilter === 'none') return !states.includes('active') && !states.includes('ending');
    return states.includes(activeFilter);
  });

  if (filtered.length === 0) {
    elBrandList.innerHTML = `<div class="empty-state">조건에 맞는 브랜드가 없어요.</div>`;
    return;
  }

  elBrandList.innerHTML = filtered
    .map((brand) => {
      const refBadge = brand.priceSourceType === 'reference' ? `<span class="ref-tag">참고 가격</span>` : '';
      const servingBadge = brand.servingSize ? `<span class="serving-tag">${escapeHtml(brand.servingSize)}</span>` : '';

      const promosHtml =
        brand.promotions.length === 0
          ? `<div class="menu-meta">등록된 공식 할인이 없어요.</div>`
          : brand.promotions
              .map((p) => {
                const st = classifyPromo(p, today);
                const stale = isStalePromo(p, today);
                const label = st === 'ending' ? '곧 끝남' : st === 'ended' ? '끝남(숨김)' : '진행중';
                const disc =
                  p.discountType === 'fixed'
                    ? `${p.isUpTo ? '최대 ' : ''}${Number(p.discountValue).toLocaleString('ko-KR')}원 할인`
                    : `${p.isUpTo ? '최대 ' : ''}${p.discountValue}% 할인`;
                const period = p.endDate ? `${p.startDate || ''} ~ ${p.endDate}` : '상시';
                return `<div class="promo-item${st === 'ended' ? ' is-ended' : ''}">
                  <div>
                    <span class="promo-badge ${st}">${label}</span>
                    ${stale ? `<span class="promo-badge ending">확인한 지 오래됐어요</span>` : ''}
                    ${p.isUpTo || p.hasCondition ? `<span class="promo-badge cond">조건부(순위 제외)</span>` : ''}
                    <strong>${escapeHtml(disc)}</strong> · ${escapeHtml(p.channel)}
                  </div>
                  <div style="font-size:13px;font-weight:700;">${escapeHtml(p.title)}</div>
                  <div style="font-size:12px;color:#4e5968;">기간: ${escapeHtml(period)} / 확인일: ${escapeHtml(p.verifiedAt)}</div>
                  <div class="promo-actions">
                    <button type="button" class="btn secondary small" data-action="verify-today" data-brand="${escapeHtml(brand.id)}" data-promo="${escapeHtml(p.id)}">오늘 확인함</button>
                    <button type="button" class="btn secondary small" data-action="extend" data-days="7" data-brand="${escapeHtml(brand.id)}" data-promo="${escapeHtml(p.id)}">+7일</button>
                    <button type="button" class="btn secondary small" data-action="extend" data-days="30" data-brand="${escapeHtml(brand.id)}" data-promo="${escapeHtml(p.id)}">+30일</button>
                    <button type="button" class="btn danger small" data-action="end" data-brand="${escapeHtml(brand.id)}" data-promo="${escapeHtml(p.id)}">끝내기</button>
                  </div>
                </div>`;
              })
              .join('');

      return `<article class="brand-card">
        <div class="brand-head">
          <div>
            <h3>${escapeHtml(brand.name)} ${servingBadge} ${refBadge}</h3>
            <div class="menu-meta">${escapeHtml(brand.standardMenu)}</div>
          </div>
          <button type="button" class="btn primary small" data-action="add-promo" data-brand="${escapeHtml(brand.id)}" data-name="${escapeHtml(brand.name)}">+ 할인 추가</button>
        </div>
        <div class="price-editor">
          <span style="font-size:13px;font-weight:700;">정가</span>
          <input type="number" step="100" value="${brand.basePrice}" data-price-brand="${escapeHtml(brand.id)}" />
          <span style="font-size:13px;">원</span>
          <button type="button" class="btn secondary small" data-action="save-price" data-brand="${escapeHtml(brand.id)}">정가 수정</button>
        </div>
        ${brand.deliveryPriceUnavailableText ? `<div class="menu-meta">배달 안내: ${escapeHtml(brand.deliveryPriceUnavailableText)}</div>` : ''}
        ${promosHtml}
      </article>`;
    })
    .join('');

  elBrandList.querySelectorAll('[data-action="add-promo"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      elPromoForm.reset();
      elPromoForm.elements.brandId.value = btn.dataset.brand;
      elPromoForm.elements.categoryId.value = activeCategoryId;
      elPromoForm.elements.pendingItemId.value = '';
      document.getElementById('promo-modal-title').textContent = `${btn.dataset.name} 공식 할인 추가`;
      document.getElementById('btn-submit-promo').textContent = '추가하기';
      elPromoForm.elements.startDate.value = today;
      elPromoModal.classList.remove('hidden');
    });
  });

  elBrandList.querySelectorAll('[data-action="save-price"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const brandId = btn.dataset.brand;
      const input = elBrandList.querySelector(`[data-price-brand="${brandId}"]`);
      const nextPrice = Number(input.value);
      if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
        showToast('정가를 올바른 숫자로 입력해 주세요.', true);
        return;
      }
      const brand = cat.brands.find((b) => b.id === brandId);
      if (brand) {
        brand.basePrice = Math.round(nextPrice);
        brand.priceVerifiedAt = getTodayKst();
        catalog.updatedAt = getTodayKst();
        renderAll();
        showToast(`${brand.name} 정가를 ${brand.basePrice.toLocaleString('ko-KR')}원으로 바꿨어요. 마지막에 [저장하기]를 눌러 주세요.`);
      }
    });
  });

  elBrandList.querySelectorAll('[data-action="verify-today"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const brand = cat.brands.find((b) => b.id === btn.dataset.brand);
      const promo = brand?.promotions.find((p) => p.id === btn.dataset.promo);
      if (!promo) return;
      promo.verifiedAt = today;
      catalog.updatedAt = today;
      renderAll();
      showToast(`확인 날짜를 오늘(${today})로 새로 적었어요. 마지막에 [저장하기]를 눌러 주세요.`);
    });
  });

  elBrandList.querySelectorAll('[data-action="extend"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const brand = cat.brands.find((b) => b.id === btn.dataset.brand);
      const promo = brand?.promotions.find((p) => p.id === btn.dataset.promo);
      if (!promo) return;
      const days = Number(btn.dataset.days);
      const base = promo.endDate && promo.endDate >= today ? promo.endDate : today;
      promo.endDate = addDays(base, days);
      promo.status = 'published';
      promo.verifiedAt = today;
      catalog.updatedAt = today;
      renderAll();
      showToast(`행사 기간을 ${promo.endDate}까지 ${days}일 연장했어요.`);
    });
  });

  elBrandList.querySelectorAll('[data-action="end"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const brand = cat.brands.find((b) => b.id === btn.dataset.brand);
      const promo = brand?.promotions.find((p) => p.id === btn.dataset.promo);
      if (!promo) return;
      promo.status = 'ended';
      promo.verifiedAt = today;
      catalog.updatedAt = today;
      renderAll();
      showToast('행사를 끝냄으로 바꿨어요. 앱에서 자동으로 내려가요.');
    });
  });
}

function renderAll() {
  renderPendingPanel();
  renderManualPanel();
  renderTabs();
  renderBrands();
}

async function loadInitialData() {
  try {
    const [catRes, pendRes] = await Promise.all([
      fetch('/api/catalog'),
      fetch('/api/pending-review'),
    ]);
    if (catRes.ok) {
      catalog = await catRes.json();
      serverAvailable = true;
      if (pendRes.ok) {
        pendingData = await pendRes.json();
      }
      renderAll();
      return;
    }
  } catch {
    serverAvailable = false;
  }

  try {
    const res = await fetch('../docs/catalog.json');
    if (res.ok) {
      catalog = await res.json();
      try {
        const pRes = await fetch('../automation/pending-review.json');
        if (pRes.ok) pendingData = await pRes.json();
      } catch {
        // 무시
      }
      renderAll();
      showToast('서버 없이 열렸어요. 고친 뒤에는 [catalog.json 내려받기]로 저장해 GitHub에 올려 주세요.');
      return;
    }
  } catch {
    // 수동 불러오기 대기
  }

  elBrandList.innerHTML = `<div class="empty-state">오른쪽 위 [catalog.json 열기]로 docs/catalog.json 파일을 열어 주세요.</div>`;
}

document.getElementById('status-filters').querySelectorAll('button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById('status-filters').querySelectorAll('button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeFilter = btn.dataset.filter;
    renderBrands();
  });
});

document.getElementById('btn-toggle-add-brand').addEventListener('click', () => {
  elAddBrandForm.classList.toggle('hidden');
});

document.getElementById('btn-cancel-brand').addEventListener('click', () => {
  elAddBrandForm.classList.add('hidden');
});

elAddBrandForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const fd = new FormData(elAddBrandForm);
  const id = String(fd.get('id')).trim().toLowerCase();
  const cat = getActiveCategory();
  if (cat.brands.some((b) => b.id === id)) {
    showToast('이미 같은 id의 브랜드가 있어요.', true);
    return;
  }
  const today = getTodayKst();
  const servingSize = String(fd.get('servingSize') || '').trim();
  cat.brands.push({
    id,
    name: String(fd.get('name')).trim(),
    standardMenu: String(fd.get('standardMenu')).trim(),
    basePrice: Number(fd.get('basePrice')),
    officialSiteUrl: String(fd.get('officialSiteUrl') || '').trim() || undefined,
    priceSourceType: String(fd.get('priceSourceType') || 'official'),
    priceSourceName: String(fd.get('priceSourceName')).trim(),
    priceSourceUrl: String(fd.get('officialSiteUrl') || '').trim() || 'https://example.com',
    priceVerifiedAt: today,
    servingSize: servingSize || undefined,
    servingGroup: servingSize
      ? servingSize.includes('3') || servingSize.includes('4')
        ? 'share'
        : 'solo'
      : undefined,
    promotions: [],
  });
  catalog.updatedAt = today;
  elAddBrandForm.reset();
  elAddBrandForm.classList.add('hidden');
  renderAll();
  showToast('새 브랜드를 추가했어요. 마지막에 [저장하기]를 눌러 주세요.');
});

document.getElementById('btn-close-promo').addEventListener('click', () => {
  elPromoModal.classList.add('hidden');
});

elPromoForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(elPromoForm);
  const brandId = String(fd.get('brandId'));
  const categoryId = String(fd.get('categoryId') || activeCategoryId);
  const pendingItemId = String(fd.get('pendingItemId') || '');
  const brand = findBrandByCategoryAndId(categoryId, brandId);
  if (!brand) return;

  const mode = String(fd.get('orderMethodMode'));
  const orderMethods = mode === 'both' ? ['delivery', 'pickup'] : [mode];
  const carrierVal = String(fd.get('carrier'));
  const minVal = String(fd.get('minOrderAmount')).trim();
  const today = getTodayKst();

  brand.promotions.push({
    id: `${brandId}-${Date.now()}`,
    title: String(fd.get('title')).trim(),
    channel: String(fd.get('channel')).trim(),
    orderMethods,
    discountType: String(fd.get('discountType')),
    discountValue: Number(fd.get('discountValue')),
    isUpTo: fd.get('isUpTo') === 'on',
    carrier: carrierVal || null,
    minOrderAmount: minVal ? Number(minVal) : undefined,
    startDate: String(fd.get('startDate')).trim() || null,
    endDate: String(fd.get('endDate')).trim() || null,
    sourceName: String(fd.get('sourceName')).trim(),
    sourceUrl: String(fd.get('sourceUrl')).trim(),
    verifiedAt: today,
    status: 'published',
    note: String(fd.get('note') || '').trim() || undefined,
  });

  catalog.updatedAt = today;

  if (pendingItemId) {
    const pItem = pendingData.items.find((i) => i.id === pendingItemId);
    if (pItem) {
      pItem.status = 'approved';
      pItem.reviewedAt = today;
    }
    elPromoModal.classList.add('hidden');
    const ok = await saveCatalogAndPendingToServer();
    renderAll();
    if (ok) {
      showToast(`${brand.name} 할인을 확인해 저장했어요! [GitHub 올리기 안내]를 참고해 반영해 주세요.`);
    }
    return;
  }

  elPromoModal.classList.add('hidden');
  renderAll();
  showToast(`${brand.name} 할인을 추가했어요. 마지막에 [저장하기]를 눌러 주세요.`);
});

document.getElementById('btn-github-guide').addEventListener('click', () => {
  elGithubModal.classList.remove('hidden');
});

document.getElementById('btn-close-github').addEventListener('click', () => {
  elGithubModal.classList.add('hidden');
});

document.getElementById('btn-save').addEventListener('click', async () => {
  if (!catalog) return;
  if (!serverAvailable) {
    showToast('관리 서버가 꺼져 있어서 [catalog.json 내려받기]로 저장해 주세요.', true);
    return;
  }
  try {
    const ok = await saveCatalogAndPendingToServer();
    if (ok) {
      showToast('저장 완료! 앱 기본 파일, public/catalog.json, docs/catalog.json이 함께 바뀌었어요.');
    }
  } catch {
    showToast('저장 중 오류가 났어요.', true);
  }
});

document.getElementById('btn-download').addEventListener('click', () => {
  if (!catalog) return;
  const blob = new Blob([`${JSON.stringify(catalog, null, 2)}\n`], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'catalog.json';
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('catalog.json 파일을 내려받았어요.');
});

document.getElementById('btn-import').addEventListener('click', () => {
  document.getElementById('file-input').click();
});

document.getElementById('file-input').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    catalog = JSON.parse(await file.text());
    renderAll();
    showToast('catalog.json 파일을 불러왔어요.');
  } catch {
    showToast('올바른 catalog.json 파일이 아니에요.', true);
  }
});

document.getElementById('btn-import-pending').addEventListener('click', () => {
  document.getElementById('pending-file-input').click();
});

document.getElementById('pending-file-input').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || !Array.isArray(parsed.items)) throw new Error('bad');
    pendingData = parsed;
    renderAll();
    showToast('확인 대기(pending-review.json) 파일을 불러왔어요.');
  } catch {
    showToast('올바른 pending-review.json 파일이 아니에요.', true);
  }
});

void loadInitialData();
