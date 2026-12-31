import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CarrierSheet } from './components/CarrierSheet';
import { SimulatedInterstitial } from './components/SimulatedInterstitial';
import { EmptyView, LoadingView, OfflineView } from './components/StateView';
import { readDevOverrides } from './config/devOverrides';
import { loadCatalog, type CatalogLoadResult } from './data/catalogLoader';
import { getKstTodayDateString, getOpenCategories } from './domain/pricing';
import { BrandDetailPage } from './pages/BrandDetailPage';
import { ComparePage } from './pages/ComparePage';
import { HomePage } from './pages/HomePage';
import { destroyAllBannerAdsSafely, initializeBannerAdsOnce } from './toss/ads';
import {
  disposeInterstitialLoader,
  hydrateInterstitialState,
  maybeShowInterstitialAfterDetailReturn,
} from './toss/interstitial';
import { closeMiniApp, subscribeTossBackEvent } from './toss/navigation';
import {
  loadSavedCarrier,
  loadSavedOrderMethod,
  saveCarrier,
  saveOrderMethod,
} from './toss/storage';
import type { Carrier, Catalog, CategoryId, OrderMethod } from './types/catalog';

type ScreenRoute =
  | { name: 'home' }
  | { name: 'compare'; categoryId: CategoryId }
  | { name: 'detail'; categoryId: CategoryId; brandId: string };

const VALID_CATEGORY_IDS: readonly CategoryId[] = ['chicken', 'pizza', 'tteokbokki'];

function isCategoryId(value: string): value is CategoryId {
  return (VALID_CATEGORY_IDS as readonly string[]).includes(value);
}

function parseRouteFromPath(pathname: string): ScreenRoute {
  const detailMatch = pathname.match(/^\/compare\/([^/]+)\/brand\/([^/]+)\/?$/);
  if (detailMatch && isCategoryId(detailMatch[1])) {
    return {
      name: 'detail',
      categoryId: detailMatch[1],
      brandId: decodeURIComponent(detailMatch[2]),
    };
  }
  const compareMatch = pathname.match(/^\/compare\/([^/]+)\/?$/);
  if (compareMatch && isCategoryId(compareMatch[1])) {
    return {
      name: 'compare',
      categoryId: compareMatch[1],
    };
  }
  return { name: 'home' };
}

function routeToPath(route: ScreenRoute): string {
  if (route.name === 'compare') {
    return `/compare/${route.categoryId}`;
  }
  if (route.name === 'detail') {
    return `/compare/${route.categoryId}/brand/${encodeURIComponent(route.brandId)}`;
  }
  return '/';
}

export function App() {
  const dev = useMemo(() => readDevOverrides(), []);
  const dateStr = useMemo(() => getKstTodayDateString(dev.dateStr), [dev.dateStr]);

  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'offline' | 'empty'>('loading');
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadNotice, setLoadNotice] = useState<string | undefined>(undefined);

  const [orderMethod, setOrderMethod] = useState<OrderMethod>('delivery');
  const [carrier, setCarrier] = useState<Carrier | null>(null);
  const [carrierSheetOpen, setCarrierSheetOpen] = useState(false);

  const [route, setRoute] = useState<ScreenRoute>(() =>
    typeof window !== 'undefined' ? parseRouteFromPath(window.location.pathname) : { name: 'home' },
  );
  const [simInterstitialOpen, setSimInterstitialOpen] = useState(false);

  const routeRef = useRef<ScreenRoute>(route);
  routeRef.current = route;
  const carrierSheetOpenRef = useRef(carrierSheetOpen);
  carrierSheetOpenRef.current = carrierSheetOpen;

  const fetchData = useCallback(async (preferLocalFallback = false) => {
    setLoadStatus('loading');
    const result: CatalogLoadResult = await loadCatalog({ preferLocalFallback });
    if (result.status === 'offline') {
      setCatalog(result.catalog);
      setLoadNotice(result.message);
      setLoadStatus('offline');
      return;
    }
    if (result.status === 'empty' || !result.catalog) {
      setCatalog(result.catalog);
      setLoadNotice(result.message);
      setLoadStatus('empty');
      return;
    }
    setCatalog(result.catalog);
    setLoadNotice(result.message);
    setLoadStatus('ready');
  }, []);

  // 앱 시작 시 1회 실행: 광고 초기화 + 저장된 선택값 복원 + 할인 정보 불러오기
  useEffect(() => {
    initializeBannerAdsOnce();
    void hydrateInterstitialState();

    void (async () => {
      const [savedCarrier, savedOrderMethod] = await Promise.all([
        loadSavedCarrier(),
        loadSavedOrderMethod(),
      ]);
      if (dev.carrier !== undefined) {
        setCarrier(dev.carrier);
      } else {
        setCarrier(savedCarrier);
      }
      setOrderMethod(savedOrderMethod);
    })();

    if (dev.state === 'loading') {
      setLoadStatus('loading');
    } else {
      void fetchData();
    }

    return () => {
      destroyAllBannerAdsSafely();
      disposeInterstitialLoader();
    };
  }, [dev.carrier, dev.state, fetchData]);

  // 토스 뒤로가기 처리: 뒤로가기를 막거나 늦추지 않으며 첫 화면에서는 미니앱을 닫습니다.
  const handleBack = useCallback(() => {
    if (carrierSheetOpenRef.current) {
      setCarrierSheetOpen(false);
      return;
    }

    const current = routeRef.current;
    if (current.name === 'detail') {
      const next: ScreenRoute = { name: 'compare', categoryId: current.categoryId };
      // 1. 즉시 비교 결과 화면으로 돌아갑니다.
      setRoute(next);
      try {
        window.history.replaceState({ routeName: next.name }, '', `${routeToPath(next)}${window.location.search}`);
      } catch {
        // 무시
      }
      // 2. 복귀 직후 비차단으로 전면 광고 노출 여부를 확인합니다(30분 쿨다운).
      void maybeShowInterstitialAfterDetailReturn(() => {
        setSimInterstitialOpen(true);
      });
      return;
    }

    if (current.name === 'compare') {
      const next: ScreenRoute = { name: 'home' };
      setRoute(next);
      try {
        window.history.replaceState({ routeName: next.name }, '', `${routeToPath(next)}${window.location.search}`);
      } catch {
        // 무시
      }
      return;
    }

    void closeMiniApp();
  }, []);

  useEffect(() => {
    const unsubscribeToss = subscribeTossBackEvent(handleBack);
    const onPopState = () => {
      if (carrierSheetOpenRef.current) {
        setCarrierSheetOpen(false);
        return;
      }
      const prev = routeRef.current;
      const next = parseRouteFromPath(window.location.pathname);
      setRoute(next);
      if (prev.name === 'detail' && next.name === 'compare') {
        void maybeShowInterstitialAfterDetailReturn(() => {
          setSimInterstitialOpen(true);
        });
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      unsubscribeToss();
      window.removeEventListener('popstate', onPopState);
    };
  }, [handleBack]);

  const navigateTo = useCallback((next: ScreenRoute) => {
    setRoute(next);
    try {
      window.history.pushState({ routeName: next.name }, '', `${routeToPath(next)}${window.location.search}`);
    } catch {
      // 히스토리 API가 제한된 환경 무시
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleChangeOrderMethod = useCallback((method: OrderMethod) => {
    setOrderMethod(method);
    void saveOrderMethod(method);
  }, []);

  const handleSelectCarrier = useCallback((nextCarrier: Carrier | null) => {
    setCarrier(nextCarrier);
    setCarrierSheetOpen(false);
    void saveCarrier(nextCarrier);
  }, []);

  const openCategories = useMemo(
    () => (catalog ? getOpenCategories(catalog) : []),
    [catalog],
  );

  const activeCategory = useMemo(() => {
    if (route.name === 'home') return null;
    return openCategories.find((cat) => cat.id === route.categoryId) ?? null;
  }, [openCategories, route]);

  const activeBrand = useMemo(() => {
    if (route.name !== 'detail' || !activeCategory) return null;
    return activeCategory.brands.find((b) => b.id === route.brandId) ?? null;
  }, [activeCategory, route]);

  const renderContent = () => {
    if (loadStatus === 'loading') {
      return <LoadingView />;
    }
    if (loadStatus === 'offline') {
      return (
        <OfflineView
          onRetry={() => void fetchData(false)}
          onUseLocal={() => void fetchData(true)}
        />
      );
    }
    if (loadStatus === 'empty' || !catalog || openCategories.length === 0) {
      return <EmptyView onRetry={() => void fetchData(false)} />;
    }

    if (route.name === 'detail' && activeCategory && activeBrand) {
      return (
        <BrandDetailPage
          brand={activeBrand}
          standardMenuLabel={activeCategory.standardMenuLabel}
          orderMethod={orderMethod}
          carrier={carrier}
          dateStr={dateStr}
          storeNotice={catalog.storeNotice}
        />
      );
    }

    if (route.name === 'compare' && activeCategory) {
      return (
        <ComparePage
          category={activeCategory}
          orderMethod={orderMethod}
          carrier={carrier}
          dateStr={dateStr}
          basisNotice={catalog.basisNotice}
          storeNotice={catalog.storeNotice}
          onChangeOrderMethod={handleChangeOrderMethod}
          onOpenCarrierSheet={() => setCarrierSheetOpen(true)}
          onSelectBrand={(brandId) =>
            navigateTo({ name: 'detail', categoryId: activeCategory.id, brandId })
          }
          onRefresh={() => void fetchData(false)}
        />
      );
    }

    return (
      <HomePage
        openCategories={openCategories}
        orderMethod={orderMethod}
        carrier={carrier}
        dateStr={dateStr}
        basisNotice={catalog.basisNotice}
        storeNotice={catalog.storeNotice}
        loadNotice={loadNotice}
        onChangeOrderMethod={handleChangeOrderMethod}
        onOpenCarrierSheet={() => setCarrierSheetOpen(true)}
        onSelectCategory={(categoryId) => navigateTo({ name: 'compare', categoryId })}
      />
    );
  };

  return (
    <main className="app-shell">
      {renderContent()}

      <CarrierSheet
        open={carrierSheetOpen}
        selectedCarrier={carrier}
        onSelect={handleSelectCarrier}
        onClose={() => setCarrierSheetOpen(false)}
      />

      <SimulatedInterstitial
        open={simInterstitialOpen}
        onClose={() => setSimInterstitialOpen(false)}
      />
    </main>
  );
}

export default App;
