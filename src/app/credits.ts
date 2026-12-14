export const credits = [
  { key: 'east', title: 'Seongsan Ilchulbong from the air', author: 'Korea.net / Korean Culture and Information Service', version: '2.0', file: 'Seongsan_Ilchulbong_from_the_air.jpg' },
  { key: 'west', title: 'Hyeopjae', author: 'Lcarrion88', version: '4.0', file: 'Hyeopjae.jpg' },
  { key: 'south', title: 'Jeongbang', author: 'Lcarrion88', version: '4.0', file: 'Jeongbang.jpg' },
  { key: 'north', title: 'Jeju Hallasan', author: 'Olga Lipunova', version: '3.0', file: 'Jeju_Hallasan.jpg' },
  { key: 'forest', title: 'Eorimok Trail at dusk', author: 'Basile Morin', version: '4.0', file: 'Wooden_staircase_steps_in_the_forest_of_Hallasan_Park_Eorimok_Trail_at_dusk_on_Jeju_Island_in_South_Korea.jpg' },
]
export const photoSource = (file: string) => 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(file)
export const officialSources = [
  ['Jeju Tourism Big Data Platform', 'https://data.ijto.or.kr/bigdata/sub01.do', 'statistics', 'sourceReference'],
  ['Jeju Tourism Big Data Archive', 'https://data.ijto.or.kr/prog/rpstr/bigdata/sub04_01/list.do', 'statistics', 'sourceReference'],
  ['Visit Jeju', 'https://www.visitjeju.net', 'catalog', 'sourceReference'],
  ['Visit Jeju Open API', 'https://www.visitjeju.net/kr/visitJejuApi', 'catalog', 'unconnected'],
  ['Korea Tourism Data Lab', 'https://datalab.visitkorea.or.kr', 'statistics', 'sourceReference'],
  ['Visit Jeju Tourism Content CSV', 'https://www.data.go.kr/data/15041982/fileData.do', 'catalog', 'sourceImported'],
  ['Visit Jeju Travel Places CSV', 'https://www.data.go.kr/data/15049995/fileData.do', 'catalog', 'sourceImported'],
  ['Korea Tourism Open API', 'https://www.data.go.kr/data/15101578/openapi.do', 'catalog', 'sourceSample'],
  ['Kakao Maps', 'https://apis.map.kakao.com/web/guide/', 'map', 'map'],
  ['Kakao Local API', 'https://developers.kakao.com/docs/latest/ko/local/dev-guide', 'catalog', 'anchorSearch'],
  ['Kakao Mobility', 'https://developers.kakaomobility.com/guide/navi-api/start', 'route', 'directions'],
  ['KMA Forecast API', 'https://www.data.go.kr/data/15084084/openapi.do', 'weather', 'forecasts'],
]
