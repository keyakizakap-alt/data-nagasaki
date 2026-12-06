/** 出典一覧（タイトル／URL／公式・非公式／取得日）。取得日はすべて 2026-12-06 */
export interface SourceItem {
  title: string;
  org: string;
  url: string;
  official: boolean;
  use: string;
  note?: string;
}

export const ACCESSED = '2026-12-06';

export const SOURCES: SourceItem[] = [
  {
    title: '地理院タイル（標高タイル DEM10B／全国最新写真（シームレス））',
    org: '国土地理院',
    url: 'https://maps.gsi.go.jp/development/ichiran.html',
    official: true,
    use: '3D 地形・航空写真、傾斜・標高の割合（本サイトで算出）',
  },
  {
    title: '日本の島の数（令和5年公表）',
    org: '国土地理院',
    url: 'https://www.gsi.go.jp/kihonjohochousa/islands_index.html',
    official: true,
    use: '長崎県 1,479島・北海道 1,473島・鹿児島県 1,256島',
  },
  {
    title: '日本の主な山岳標高（1003山）',
    org: '国土地理院',
    url: 'https://www.gsi.go.jp/kihonjohochousa/kihonjohochousa41139.html',
    official: true,
    use: '雲仙岳（平成新山）1,483m',
  },
  {
    title: '国土数値情報 500mメッシュ別将来推計人口（R6国政局推計）',
    org: '国土交通省',
    url: 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-mesh500r6.html',
    official: true,
    use: '人口の灯り（2020年）と 2025〜2070年の推計、無人化するメッシュ数',
  },
  {
    title: '国土数値情報 行政区域データ（2026年1月1日時点）',
    org: '国土交通省',
    url: 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html',
    official: true,
    use: '市町の境界・ホバー時の市町判定',
  },
  {
    title: '国土数値情報 定期旅客航路データ（平成24年）',
    org: '国土交通省',
    url: 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N09.html',
    official: true,
    use: '航路区間・寄港地・便数・所要時間（2012年時点）',
  },
  {
    title: '海岸統計（令和5年度版）',
    org: '国土交通省',
    url: 'https://www.nagasaki-gyokou.jp/fishingport.php',
    official: false,
    use: '海岸線延長 4,167km・全国2位・全国計 35,268km',
    note: '原本は未確認。長崎県漁港漁場協会のページに掲載された同統計の表による（二次資料）',
  },
  {
    title: '令和7年国勢調査 人口等基本集計（第1-1表・第2-7表、2026年9月29日公表）',
    org: '総務省統計局',
    url: 'https://www.e-stat.go.jp/stat-search/files?page=1&layout=datalist&lid=000001491012',
    official: true,
    use: '2025年の人口・増減率・65歳以上の割合（県・市町）',
  },
  {
    title: '国勢調査 時系列データ（大正9年〜令和2年）',
    org: '総務省統計局',
    url: 'https://www.e-stat.go.jp/stat-search/files?toukei=00200521&tstat=000001011777',
    official: true,
    use: '1920〜2020年の人口推移、1960年のピーク',
  },
  {
    title: '令和6年漁業・養殖業生産統計 海面漁業生産統計調査（2026年2月27日公表）',
    org: '農林水産省',
    url: 'https://www.e-stat.go.jp/stat-search/files?page=1&toukei=00500216&tstat=000001015174',
    official: true,
    use: '2024年の魚種別漁獲量・全国順位（魚群の数）',
  },
  {
    title: '海面漁業生産統計調査 累年統計（1957〜2015年）・各年確報（2016〜2024年）',
    org: '農林水産省',
    url: 'https://www.e-stat.go.jp/stat-search/files?page=1&toukei=00500216&tstat=000001015174&cycle=7',
    official: true,
    use: '漁獲量の長期推移、1979年のピーク',
  },
  {
    title: '有人島・無人島の数（令和2年国勢調査基準）',
    org: '長崎県',
    url: 'https://www.pref.nagasaki.jp/',
    official: true,
    use: '有人島 72・無人島 1,407',
    note: '県の資料（PDF）は取得日時点で開けず、数値は未確認',
  },
];
