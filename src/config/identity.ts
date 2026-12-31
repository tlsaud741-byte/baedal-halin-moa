export interface RuntimeAppIdentity {
  displayName: string;
  englishName: string;
  appName: string;
  subtitle: string;
  primaryColor: string;
  remoteDataUrl: string;
  ads: {
    enabled: boolean;
    interstitialCooldownMinutes: number;
    unitIds: {
      bannerHome: string;
      bannerCompare: string;
      bannerDetail: string;
      interstitialDetailReturn: string;
    };
  };
}

const fallbackIdentity: RuntimeAppIdentity = {
  displayName: '배달할인모아',
  englishName: 'BaedalMoa',
  appName: 'baedal-halin-moa',
  subtitle: '오늘 치킨·피자·떡볶이 할인 큰 곳 비교',
  primaryColor: '#3182F6',
  remoteDataUrl: '',
  ads: {
    enabled: false,
    interstitialCooldownMinutes: 30,
    unitIds: {
      bannerHome: '',
      bannerCompare: '',
      bannerDetail: '',
      interstitialDetailReturn: '',
    },
  },
};

export const APP_IDENTITY: RuntimeAppIdentity =
  typeof __APP_IDENTITY__ !== 'undefined' ? __APP_IDENTITY__ : fallbackIdentity;

export const APP_NAME_CANDIDATES: { name: string; englishName: string; appName: string; reason: string }[] = [
  {
    name: '배달할인모아',
    englishName: 'BaedalMoa',
    appName: 'baedal-halin-moa',
    reason: '배달 음식 할인을 한곳에 모았다는 뜻이 바로 보여요 (현재 임시 적용)',
  },
  {
    name: '오늘치킨얼마',
    englishName: 'ChickenPrice',
    appName: 'today-chicken-price',
    reason: '가장 자주 찾는 질문과 그대로 맞아서 검색하기 좋아요',
  },
  {
    name: '치킨값비교',
    englishName: 'ChickenCheck',
    appName: 'chicken-value-check',
    reason: '짧고 직관적이며 나중에 다른 음식으로 넓혀도 어색하지 않아요',
  },
  {
    name: '배달최저가찾기',
    englishName: 'BestDelivery',
    appName: 'delivery-best-deal',
    reason: '배달·포장 가격 비교 앱이라는 목적이 한눈에 드러나요',
  },
  {
    name: '할인배달표',
    englishName: 'DealTable',
    appName: 'halin-delivery-table',
    reason: '오늘 할인을 표처럼 빠르게 본다는 느낌이 깔끔해요',
  },
];
