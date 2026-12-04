import { demoUpdated, placeSchema, type Place } from '../../src/domain/model'

type Row = [string, string, string, string, number, number, Place['category'], Place['tags'], Place['setting'], number | null, number, Place['photo']?]
// Approximate sample coordinates, visits and pricing feed the demo only.
const east: Row[] = [
  ['seongsan','성산일출봉','Seongsan Ilchulbong','城山日出峰',33.459,126.942,'landmark',['nature','activity'],'outdoor',5000,70,'east'],
  ['seopji','섭지코지','Seopjikoji','ソプチコジ',33.424,126.930,'landmark',['nature','beach'],'outdoor',0,55],
  ['bijarim','비자림','Bijarim Forest','榧子林',33.491,126.810,'landmark',['nature'],'outdoor',3000,80],
  ['woljeong','월정리해변','Woljeongri Beach','月汀里海岸',33.557,126.796,'beach',['nature','beach'],'outdoor',0,45],
  ['haenyeo','제주해녀박물관','Jeju Haenyeo Museum','済州海女博物館',33.524,126.862,'museum',['culture','indoor'],'indoor',1100,60],
  ['aquaplanet','아쿠아플라넷 제주','Aqua Planet Jeju','アクアプラネット済州',33.433,126.927,'experience',['activity','indoor'],'indoor',null,100],
  ['sehwa','세화해변','Sehwa Beach','細花海岸',33.527,126.856,'beach',['nature','beach'],'outdoor',0,45],
  ['darangshi','다랑쉬오름','Darangswi Oreum','タランシオルム',33.478,126.821,'landmark',['nature','activity'],'outdoor',0,80],
  ['sangumburi','산굼부리','Sangumburi Crater','サングムブリ',33.433,126.689,'landmark',['nature','activity'],'outdoor',null,60],
  ['kimnyung','김녕해수욕장','Gimnyeong Beach','金寧海水浴場',33.558,126.759,'beach',['nature','beach'],'outdoor',0,50],
  ['udo','우도','Udo Island','牛島',33.507,126.950,'landmark',['nature','beach'],'outdoor',null,180],
  ['delmoondo','카페 델문도 함덕','Café Delmoondo','カフェ・デルムンド',33.543,126.668,'cafe',['cafe','indoor'],'mixed',null,45],
  ['gimnyeong-food','김녕오라이','Gimnyeong Orai','キムニョンオライ',33.556,126.746,'restaurant',['food','indoor'],'indoor',null,50],
]
const west: Row[] = [
  ['hyeopjae','협재해수욕장','Hyeopjae Beach','挟才海水浴場',33.394,126.240,'beach',['beach','nature'],'outdoor',0,55,'west'],
  ['osulloc','오설록 티뮤지엄','Osulloc Tea Museum','オソルロク ティーミュージアム',33.306,126.289,'cafe',['cafe','culture','indoor'],'indoor',null,55],
  ['hallim','한림공원','Hallim Park','翰林公園',33.389,126.240,'landmark',['nature'],'outdoor',null,90],
  ['geumneung','금능해수욕장','Geumneung Beach','金陵海水浴場',33.390,126.236,'beach',['beach','nature'],'outdoor',0,40],
  ['aewol','애월한담해안산책로','Aewol Handam Coastal Walk','涯月ハンダム海岸散策路',33.452,126.310,'landmark',['nature','beach'],'outdoor',0,55],
  ['arte','아르떼뮤지엄 제주','Arte Museum Jeju','アルテミュージアム済州',33.397,126.346,'museum',['culture','indoor','activity'],'indoor',null,80],
  ['space','제주항공우주박물관','Jeju Aerospace Museum','済州航空宇宙博物館',33.303,126.300,'museum',['culture','indoor'],'indoor',null,75],
  ['glass','제주 유리의성','Jeju Glass Castle','済州ガラスの城',33.314,126.273,'museum',['culture','indoor'],'mixed',null,60],
  ['suweol','수월봉','Suweolbong','水月峰',33.296,126.163,'landmark',['nature','activity'],'outdoor',0,50],
  ['spirited','생각하는 정원','Spirited Garden','考える庭園',33.325,126.256,'landmark',['nature'],'outdoor',null,65],
  ['sinchang','신창풍차해안도로','Sinchang Windmill Coast','新昌風車海岸道路',33.345,126.173,'landmark',['nature','beach'],'outdoor',0,45],
]
const south: Row[] = [
  ['jeongbang','정방폭포','Jeongbang Waterfall','正房瀑布',33.245,126.571,'landmark',['nature','beach'],'outdoor',2000,50,'south'],
  ['cheonji','천지연폭포','Cheonjiyeon Waterfall','天地淵瀑布',33.247,126.554,'landmark',['nature'],'outdoor',null,55],
  ['olle','서귀포매일올레시장','Seogwipo Maeil Olle Market','西帰浦毎日オルレ市場',33.250,126.563,'market',['culture','food'],'mixed',null,60],
  ['jungmun','중문색달해수욕장','Jungmun Saekdal Beach','中文穡達海水浴場',33.244,126.411,'beach',['beach','nature'],'outdoor',0,45],
  ['jusang','대포주상절리','Daepo Jusangjeolli','大浦柱状節理',33.237,126.426,'landmark',['beach','nature'],'outdoor',null,45],
  ['teddy','제주 테디베어뮤지엄','Teddy Bear Museum Jeju','済州テディベアミュージアム',33.250,126.412,'museum',['culture','indoor'],'indoor',null,65],
  ['sanbang','산방산','Sanbangsan','山房山',33.241,126.314,'landmark',['nature','activity'],'outdoor',null,70],
  ['yongmeori','용머리해안','Yongmeori Coast','龍頭海岸',33.231,126.314,'landmark',['nature','beach'],'outdoor',null,50],
  ['oedolgae','외돌개','Oedolgae','ウェドルゲ',33.239,126.546,'landmark',['nature','beach'],'outdoor',0,45],
  ['seogwipo','이중섭미술관','Lee Jung-seob Art Museum','李仲燮美術館',33.245,126.565,'museum',['culture','indoor'],'indoor',null,55],
  ['camellia','카멜리아힐','Camellia Hill','カメリアヒル',33.290,126.369,'landmark',['nature'],'outdoor',null,85],
]
const north: Row[] = [
  ['dongmun','동문재래시장','Dongmun Market','東門在来市場',33.512,126.526,'market',['food','culture'],'mixed',null,60],
  ['yongduam','용두암','Yongduam Rock','龍頭岩',33.516,126.512,'landmark',['nature','beach'],'outdoor',0,40],
  ['ihoteu','이호테우해변','Iho Tewoo Beach','梨湖テウ海岸',33.497,126.453,'beach',['nature','beach'],'outdoor',0,45],
  ['hallasan','한라산 어리목','Hallasan Eorimok','漢拏山オリモク',33.393,126.495,'landmark',['nature','activity'],'outdoor',null,180,'north'],
  ['eorimok','어리목 탐방로 입구','Eorimok Trail Entrance','オリモク探訪路入口',33.391,126.494,'landmark',['nature','activity'],'outdoor',null,150,'forest'],
  ['museum','국립제주박물관','Jeju National Museum','国立済州博物館',33.514,126.548,'museum',['culture','indoor'],'indoor',0,70],
  ['folklore','제주민속자연사박물관','Folklore and Natural History Museum','済州民俗自然史博物館',33.506,126.532,'museum',['culture','indoor'],'indoor',null,65],
  ['arboretum','한라수목원','Halla Arboretum','漢拏樹木園',33.469,126.493,'landmark',['nature'],'outdoor',0,55],
  ['sams','삼성혈','Samseonghyeol','三姓穴',33.503,126.529,'landmark',['culture','nature'],'outdoor',null,55],
  ['nohyeong','노형수퍼마켙','Nohyung Supermarket','ノヒョンスーパーマーケット',33.451,126.455,'experience',['culture','indoor','activity'],'indoor',null,65],
  ['dodu','도두봉','Dodubong','道頭峰',33.507,126.469,'landmark',['nature','beach'],'outdoor',0,55],
]
const seasonal: Record<string, { season: NonNullable<Place['season']>; source: string }> = {
  seopji: { season: 'spring', source: 'https://www.visitjeju.net/kr/detail/view?contentsid=CONT_000000000500343' },
  hyeopjae: { season: 'summer', source: 'https://www.visitjeju.net/kr/detail/view?contentsid=CONT_000000000500697' },
  sangumburi: { season: 'autumn', source: 'https://www.visitjeju.net/kr/detail/view?contentsid=CONT_000000000500283' },
  camellia: { season: 'winter', source: 'https://www.visitjeju.net/kr/detail/view?contentsid=CNTS_000000000001195' },
}
const catalog = { east, west, south, north } as const
export const fixturePlaces = Object.entries(catalog).flatMap(([region, rows]) =>
  rows.map(([id, ko, en, ja, lat, lng, category, tags, setting, price, duration, photo]) => placeSchema.parse({
    id, names: { ko, en, ja }, lat, lng, region, category, setting: category === 'museum' ? 'indoor' : setting, tags,
    minutes: duration, price, photo, island: id === 'udo', hidden: false,
    hours: setting === 'indoor' ? ['10:00', '17:00'] : null,
    source: seasonal[id]?.source ?? ('https://www.visitjeju.net/kr/search?q=' + encodeURIComponent(ko)),
    season: seasonal[id]?.season ?? null, seasonSource: seasonal[id]?.source,
    state: 'demo', updated: demoUpdated,
  })))
