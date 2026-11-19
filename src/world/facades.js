import * as THREE from 'three';
import { inRing } from '../life/routes.js';
import { attachWindowGlowShader, lightingMix } from './window-lighting.js';

export const FACADE_STYLES = {
  // Style 1: Pale beige KTU panel with grey-mauve vertical bays, red-brown balcony bands, and dark reddish base (Hryhorenka 14, 16)
  'ktu-red-accents': {
    label: 'КТУ бежевий з червоними акцентами',
    wall: '#c5bca9',
    core: '#91817c',
    accent: '#9b5553',
    base: '#713c37',
    roof: '#a79b8a',
    kind: 'panel'
  },
  // Style 2: Warm sandy-cream KTU tower with golden yellow-ochre & brick-terracotta alternating bays, terracotta crown & 2-level base (Hryhorenka 12)
  'ktu-yellow-ochre': {
    label: 'КТУ кремовий з жовто-вохристими та теракотовими акцентами',
    wall: '#ded1b4',
    core: '#944337',
    accent: '#d9a441',
    base: '#783b32',
    roof: '#944337',
    kind: 'ochre-tower'
  },
  // Style 3: Terracotta-red T-25 tower with pale cream vertical loggia bands, charcoal spandrels, and red crown (Hryhorenka 12-A)
  't25-terracotta': {
    label: 'Т-25 червоно-цегляний з кремовими смугами',
    wall: '#b24433',
    core: '#dfd7c4',
    accent: '#d9d0bb',
    spandrel: '#3f4448',
    base: '#6e2e26',
    roof: '#b84836',
    kind: 'terracotta-tower'
  },
  'apps-sand-tower': {
    label: 'Вежа пісочно-коричнева',
    wall: '#c6b599',
    core: '#8d7162',
    accent: '#b7a06e',
    base: '#654a3b',
    roof: '#b5a17f',
    kind: 'tower'
  },
  'ktu-dark-balcony': {
    label: 'КТУ з темно-коричневими балконами',
    wall: '#c8c3ae',
    core: '#9b8c89',
    accent: '#5e4848',
    base: '#765650',
    roof: '#aaa08e',
    kind: 'balcony'
  },
  'commercial-podium': {
    label: 'Висотка з комерційним подіумом',
    wall: '#d0c8b9',
    core: '#90766b',
    accent: '#c3a36b',
    base: '#51423f',
    roof: '#afa398',
    kind: 'commercial'
  },
  'apps-checker': {
    label: 'АППС кремово-сіра шахівниця',
    wall: '#d7d2c4',
    panelAlt: '#b3b4ae',
    base: '#89847f',
    trim: '#a6a49d',
    kind: 'checker'
  },
  'ktu-ochre-charcoal': {
    label: 'КТУ світлий з жовтими фартухами й темним ядром',
    wall: '#e1dfd2',
    core: '#343b3c',
    accent: '#d5a73f',
    balcony: '#686c6c',
    base: '#999993',
    trim: '#c5c2b7',
    kind: 'urlivska'
  },
  // Photographed P1 styles along Urlivska, Hryhorenka, Zdolbunivska, and Akhmatovoi
  'ktu-olive-terracotta': {
    label: 'КТУ оливково-кремовий з теракотовим цоколем',
    wall: '#cbc2ac',
    core: '#6c5953',
    accent: '#b5a992',
    base: '#6c392b',
    roof: '#9d8f7e',
    kind: 'tower'
  },
  'ktu-warm-sand': {
    label: 'КТУ тепло-піщаний з оливково-сірим цоколем',
    wall: '#cbbda2',
    core: '#8f8877',
    accent: '#bfa982',
    base: '#686b5b',
    roof: '#a39883',
    kind: 'panel'
  },
  'ktu-stone-plaster': {
    label: 'КТУ світло-камʼяний з тауповим ядром',
    wall: '#ccc8bf',
    core: '#988e82',
    accent: '#aba396',
    base: '#5c5953',
    roof: '#a6a095',
    kind: 'panel'
  },
  'urlivska-slate-blue': {
    label: 'КТУ кремові крила з синьо-графітовим центром',
    wall: '#dedad1',
    core: '#455f6e',
    accent: '#5c7686',
    wing: '#b8b4aa',
    base: '#3c4146',
    roof: '#b4b1a6',
    kind: 'slate-wing'
  },
  'pozniaky2-lime-ochre': {
    label: 'Позняки-2 кремовий з лаймовим та вохристим ядром',
    wall: '#e2ded3',
    core: '#7d9454',
    accent: '#c9823d',
    base: '#565b4c',
    roof: '#7d9454',
    kind: 'ochre-tower'
  },
  'ktu-ivory-taupe': {
    label: 'КТУ слонова кістка з теплим таупом',
    wall: '#dbd8d1',
    core: '#8d867a',
    accent: '#b3a895',
    base: '#57524b',
    roof: '#aba294',
    kind: 'balcony'
  },
  'akhmatovoi-cobalt-beige': {
    label: 'Серія з кобальтово-синіми крилами та теплим центром',
    wall: '#2d5aa6',
    core: '#b89f92',
    accent: '#c6afa3',
    spandrel: '#3a4149',
    base: '#253d63',
    roof: '#2d5aa6',
    kind: 'terracotta-tower'
  },
  'akhmatovoi-burgundy-core': {
    label: 'Висотка сіро-бежева з бордовим центральним ризалітом',
    wall: '#bdb4ae',
    core: '#7c514c',
    accent: '#947b75',
    base: '#4b4c54',
    roof: '#988984',
    kind: 'tower'
  },
  'kmb-restrained-podium': {
    label: 'КМБ кремово-кавовий з темним стилобатом',
    wall: '#d2ccc0',
    core: '#7b6e64',
    accent: '#ad9b82',
    base: '#454340',
    roof: '#9e958a',
    kind: 'commercial'
  },
  'apps-slate-panel': {
    label: 'АППС / АППС-люкс з синьо-сірим ядром',
    wall: '#c9cdce',
    core: '#5e7386',
    accent: '#7a8c99',
    base: '#4f565c',
    roof: '#9aa2a8',
    kind: 'panel'
  },
  'panel-96-classic': {
    label: '96-та серія панельна світло-сіра',
    wall: '#c2c5c4',
    core: '#7c848a',
    accent: '#9aa0a3',
    base: '#5a6065',
    roof: '#9da1a2',
    kind: 'panel'
  },
  'brick-sand-special': {
    label: 'Цегляний спецпроєкт з теракотовими вставками',
    wall: '#d1c2a5',
    core: '#9e664e',
    accent: '#bfa274',
    base: '#6d493c',
    roof: '#b59f7f',
    kind: 'balcony'
  },
  'civic-clinic-stone': {
    label: 'Громадська будівля з горизонтальними міжвіконними поясами',
    wall: '#d1d0c4',
    core: '#9c9683',
    accent: '#b6b19f',
    base: '#47463a',
    roof: '#a8a496',
    kind: 'civic-band'
  },
  'kindergarten-pastel': {
    label: 'Дитячий садок кремово-персиковий з кольоровими крилами',
    wall: '#eadbc0',
    core: '#4b89c4',
    accent: '#5ea058',
    base: '#8a5b48',
    roof: '#4b89c4',
    kind: 'kindergarten'
  },
  'unfinished-priozernyi': {
    label: 'Недобуд монолітно-каркасний з цегляними вставками',
    wall: '#8e908d',
    core: '#7c7e7b',
    accent: '#a85a42',
    base: '#696b68',
    roof: '#777976',
    kind: 'construction'
  },
  'korona-silver-tower': {
    label: 'Монолітна сріблясто-камʼяна вежа з темним подіумом (ЖК Корона)',
    wall: '#c5c5c5',
    core: '#9e9e9c',
    accent: '#828884',
    base: '#565e5e',
    roof: '#b8b8b8',
    kind: 'tower'
  },
  'abrikos-scanroc': {
    label: 'Сканрок кремово-піщаний з синьо-графітовим ядром (ТЖК Абрикос)',
    wall: '#c9c2b2',
    core: '#4d565e',
    accent: '#6b849b',
    wing: '#9fa4a8',
    base: '#484e53',
    roof: '#b5afa0',
    kind: 'slate-wing'
  },
  'pozniaky8-espresso': {
    label: 'Термодім піщано-сірий з темно-коричневим ядром (Позняки-8)',
    wall: '#b5afa4',
    core: '#53412d',
    accent: '#837464',
    base: '#423526',
    roof: '#8e867c',
    kind: 'tower'
  },
  'urlivska-brick-plum': {
    label: 'Цегляний бежево-сливовий спецпроєкт Урлівської',
    wall: '#bfb5a8',
    core: '#7d6b60',
    accent: '#998e86',
    base: '#5c4e4a',
    roof: '#a59c92',
    kind: 'balcony'
  },
  'kt-olive-taupe': {
    label: 'Серія КТ оливково-таупова панель',
    wall: '#b6b3a6',
    core: '#828075',
    accent: '#9e9b8f',
    base: '#636056',
    roof: '#9a978c',
    kind: 'panel'
  },
  'office-beige-glass': {
    label: 'Офісний вентфасад піщано-бежевий з темними поясами',
    wall: '#d4c08e',
    core: '#545350',
    accent: '#b6a479',
    base: '#44413c',
    roof: '#625f58',
    kind: 'civic-band'
  },
  'tradytsiia-yellow-orange': {
    label: 'ЖК «Традиція» світлий з жовто-помаранчевими акцентами',
    wall: '#e6e2d8',
    core: '#e0702c',
    accent: '#eab432',
    base: '#4a4946',
    roof: '#dcd7cb',
    kind: 'ochre-tower'
  },
  'dniprovska-curved-sand': {
    label: 'Дніпровська набережна тепло-піщаний з цегляним стилобатом',
    wall: '#d4bc92',
    core: '#8b7558',
    accent: '#c4a678',
    base: '#6f513d',
    roof: '#bfa47a',
    kind: 'tower'
  },
  'civic-logos-school': {
    label: 'Ліцей №329 «Логос» світло-рожево-кремовий з графітовим ядром',
    wall: '#d8ccc0',
    core: '#586868',
    accent: '#b86e56',
    base: '#54534e',
    roof: '#a69d94',
    kind: 'civic-band'
  }
};

export const BUILDING_STYLES = {
  // Core Hryhorenka 12..22/20 + Urlivska 24 (initial surveyed landmarks)
  'way/151482056': 'ktu-red-accents',         // проспект Петра Григоренка 14
  'way/51965651': 'ktu-red-accents',          // проспект Петра Григоренка 16
  'way/336648844': 'ktu-yellow-ochre',        // проспект Петра Григоренка 12
  'way/377556445': 't25-terracotta',          // проспект Петра Григоренка 12-А
  'way/51965645': 'apps-sand-tower',          // проспект Петра Григоренка 20
  'way/51965653': 'ktu-dark-balcony',         // проспект Петра Григоренка 20-А
  'way/51965403': 'commercial-podium',        // проспект Петра Григоренка 22/20
  'way/51965650': 'apps-checker',             // проспект Петра Григоренка 18-А
  'way/333088370': 'ktu-ochre-charcoal',      // Урлівська вулиця 24

  // Urlivska & Pozniaky-2 towers (photo-matched)
  'way/110551465': 'ktu-olive-terracotta',    // Урлівська вулиця 34
  'way/149100809': 'ktu-olive-terracotta',    // Урлівська вулиця 34-А
  'way/110551456': 'ktu-warm-sand',           // Урлівська вулиця 36
  'way/1537139105': 'ktu-warm-sand',          // Урлівська вулиця 36-А
  'way/33542955': 'ktu-warm-sand',            // Здолбунівська вулиця 11
  'way/149100813': 'ktu-stone-plaster',       // Урлівська вулиця 38
  'way/232368491': 'ktu-stone-plaster',       // Урлівська вулиця 38-А
  'way/149100370': 'urlivska-slate-blue',     // Урлівська вулиця 23
  'way/336649892': 'pozniaky2-lime-ochre',    // Урлівська вулиця 40 (Позняки-2 #9)
  'way/149100812': 'pozniaky2-lime-ochre',    // вулиця Анни Ахматової 34 (Позняки-2 #10)
  'way/110342937': 'ktu-ochre-charcoal',      // Урлівська вулиця 30
  'way/71001267': 'ktu-ivory-taupe',          // Урлівська вулиця 15
  'way/71001275': 'ktu-ivory-taupe',          // Урлівська вулиця 17
  'way/71001279': 'ktu-ivory-taupe',          // Урлівська вулиця 19
  'way/380147923': 'ktu-ivory-taupe',         // Урлівська вулиця 20
  'way/333089065': 'kmb-restrained-podium',   // Урлівська вулиця 22 (ТЦ)
  'way/34206617': 'urlivska-brick-plum',      // Урлівська вулиця 4
  'way/136110025': 'urlivska-brick-plum',     // Урлівська вулиця 4-А
  'way/30042377': 'urlivska-brick-plum',      // Урлівська вулиця 5
  'way/34406628': 'urlivska-brick-plum',      // Урлівська вулиця 7
  'way/34370958': 'urlivska-brick-plum',      // Урлівська вулиця 8
  'way/118760687': 'urlivska-brick-plum',     // Урлівська вулиця 8-А
  'way/118760689': 'urlivska-brick-plum',     // Урлівська вулиця 10-А
  'way/34406631': 'urlivska-brick-plum',      // Урлівська вулиця 12
  'way/110342960': 'urlivska-brick-plum',     // Урлівська вулиця 14
  'way/110342963': 'urlivska-brick-plum',     // Урлівська вулиця 16
  'way/110342935': 'urlivska-brick-plum',     // Урлівська вулиця 16/37
  'way/415287885': 'kmb-restrained-podium',   // Урлівська вулиця 44-А

  // Akhmatovoi street frontage
  'way/71001263': 'akhmatovoi-cobalt-beige',  // вулиця Анни Ахматової 24
  'way/71001278': 'akhmatovoi-burgundy-core', // вулиця Анни Ахматової 28
  'way/149100811': 'akhmatovoi-burgundy-core',// вулиця Анни Ахматової 32/18
  'way/148568851': 'kmb-restrained-podium',   // вулиця Анни Ахматової 30
  'way/336650183': 'kmb-restrained-podium',   // вулиця Анни Ахматової 22
  'way/51965082': 'apps-slate-panel',         // вулиця Анни Ахматової 16-Б
  'relation/21999356/0': 'apps-slate-panel',  // вулиця Анни Ахматової 16-В
  'relation/21999356/1': 'apps-slate-panel',  // вулиця Анни Ахматової 16-В
  'way/106423150': 'apps-slate-panel',        // вулиця Анни Ахматової 16-Г
  'way/614813589': 'apps-slate-panel',        // вулиця Анни Ахматової 31
  'way/614813588': 'apps-slate-panel',        // вулиця Анни Ахматової 33
  'way/110342962': 'apps-slate-panel',        // вулиця Анни Ахматової 35
  'way/110342955': 'apps-slate-panel',        // вулиця Анни Ахматової 35-А
  'way/110342932': 'apps-slate-panel',        // вулиця Анни Ахматової 35-Б
  'way/110342967': 'apps-slate-panel',        // вулиця Анни Ахматової 37
  'way/28117335': 'kmb-restrained-podium',    // вулиця Анни Ахматової 13-В
  'way/51964906': 'kmb-restrained-podium',    // вулиця Анни Ахматової 16-А

  // Hryhorenka & Zdolbunivska АППС / 96-series / ivory panels
  'way/70828519': 'apps-slate-panel',         // проспект Петра Григоренка 1
  'way/731932284': 'apps-slate-panel',        // проспект Петра Григоренка 1/7
  'way/70870607': 'apps-slate-panel',         // проспект Петра Григоренка 1-Б
  'way/29713717': 'apps-slate-panel',         // проспект Петра Григоренка 3-А
  'way/103180964': 'apps-slate-panel',        // проспект Петра Григоренка 3-Б
  'way/29713715': 'apps-slate-panel',         // проспект Петра Григоренка 5
  'way/32951007': 'apps-slate-panel',         // проспект Петра Григоренка 7-А
  'way/32951000': 'apps-slate-panel',         // проспект Петра Григоренка 9
  'way/1073094870': 'apps-slate-panel',       // проспект Петра Григоренка 11
  'way/1073094869': 'apps-slate-panel',       // проспект Петра Григоренка 11-А
  'way/29713692': 'apps-slate-panel',         // проспект Петра Григоренка 13
  'way/98042834': 'apps-slate-panel',         // Здолбунівська вулиця 9-А
  'way/32256724': 'apps-slate-panel',         // Здолбунівська вулиця 11-А
  'way/32256743': 'apps-slate-panel',         // Здолбунівська вулиця 11-Б
  'way/70828514': 'ktu-ivory-taupe',          // проспект Петра Григоренка 1-А
  'way/106423149': 'ktu-ivory-taupe',         // проспект Петра Григоренка 7-Б
  'way/51965291': 'ktu-ivory-taupe',          // проспект Петра Григоренка 13-Б
  'way/29713712': 'panel-96-classic',         // проспект Петра Григоренка 7-В
  'way/29713719': 'panel-96-classic',         // проспект Петра Григоренка 3-В
  'way/27862283': 'panel-96-classic',         // проспект Петра Григоренка 19
  'way/149405071': 'panel-96-classic',        // проспект Петра Григоренка 21
  'way/32253868': 'panel-96-classic',         // Здолбунівська вулиця 3-Б
  'way/32254388': 'panel-96-classic',         // Здолбунівська вулиця 3-В
  'way/32256673': 'panel-96-classic',         // Здолбунівська вулиця 5
  'way/32256668': 'panel-96-classic',         // Здолбунівська вулиця 7-А
  'way/32256718': 'panel-96-classic',         // Здолбунівська вулиця 9

  // Brick special-project & southern P1 towers (Korona, Abrikos, Pozniaky-8, KT)
  'way/51965289': 'brick-sand-special',       // проспект Петра Григоренка 15
  'way/110342944': 'brick-sand-special',      // Урлівська вулиця 21
  'way/110342934': 'brick-sand-special',      // Урлівська вулиця 21-А
  'way/71001257': 'brick-sand-special',       // Урлівська вулиця 11/44
  'way/51965288': 'brick-sand-special',       // вулиця Анни Ахматової 18
  'way/28117332': 'brick-sand-special',       // вулиця Анни Ахматової 17
  'way/28117331': 'brick-sand-special',       // вулиця Анни Ахматової 19
  'way/28117330': 'brick-sand-special',       // вулиця Анни Ахматової 21
  'way/28117329': 'brick-sand-special',       // вулиця Анни Ахматової 23
  'way/28117328': 'brick-sand-special',       // вулиця Анни Ахматової 25
  'way/28042618': 'brick-sand-special',       // проспект Петра Григоренка 24
  'way/110342956': 'brick-sand-special',      // проспект Петра Григоренка 26-А
  'way/34125434': 'brick-sand-special',       // проспект Петра Григоренка 28
  'way/106420615': 'kmb-restrained-podium',   // проспект Петра Григоренка 5-А
  'way/29713714': 'kmb-restrained-podium',    // проспект Петра Григоренка 16-Г
  'way/28042617': 'kmb-restrained-podium',    // проспект Петра Григоренка 26
  'way/34206803': 'kmb-restrained-podium',    // вулиця Княжий Затон 2
  'way/34407700': 'korona-silver-tower',      // Срібнокільська вулиця 1 (ЖК «Корона»)
  'way/38666832': 'abrikos-scanroc',          // проспект Петра Григоренка 23 (ТЖК «Абрикос»)
  'way/110342936': 'pozniaky8-espresso',      // проспект Петра Григоренка 28-А
  'way/110342970': 'pozniaky8-espresso',      // проспект Петра Григоренка 28-Б
  'way/110342943': 'pozniaky8-espresso',      // проспект Петра Григоренка 28-В
  'way/28117334': 'kt-olive-taupe',           // проспект Петра Григоренка 19-А
  'way/28082358': 'kt-olive-taupe',           // проспект Петра Григоренка 25
  'way/28082359': 'kt-olive-taupe',           // проспект Петра Григоренка 27
  'way/28082361': 'kt-olive-taupe',           // проспект Петра Григоренка 29
  'way/34124856': 'kt-olive-taupe',           // вулиця Княжий Затон 2-Б
  'way/34206815': 'kt-olive-taupe',           // вулиця Княжий Затон 2/30
  'way/34124818': 'kt-olive-taupe',           // вулиця Княжий Затон 4
  'way/148568860': 'kt-olive-taupe',          // вулиця Княжий Затон 4-А
  'way/30005948': 'kt-olive-taupe',           // Срібнокільська вулиця 1/2

  // Civic, kindergartens, schools & abandoned construction landmark
  'way/177596907': 'civic-clinic-stone',      // Урлівська вулиця 13 (Поліклініка)
  'relation/2175990/0': 'civic-clinic-stone', // проспект Петра Григоренка 21-Ж (Ліцей №309)
  'way/148568852': 'kindergarten-pastel',     // проспект Петра Григоренка 20-Б (ЗДО №550)
  'way/28117286': 'kindergarten-pastel',      // проспект Петра Григоренка 21-А (ЗДО №7)
  'relation/1976259/0': 'kindergarten-pastel',// Здолбунівська вулиця 3-Б/2 (ЗДО №113)
  'way/133887298': 'unfinished-priozernyi',   // Здолбунівська вулиця 11-В (ЖК «Приозерний»)
  'way/318318097': 'office-beige-glass',      // проспект Петра Григоренка 23-А (БЦ Trinetix)

  // Adjacent P2 perimeter corridors (Oleny Pchilky, Urlivska W, Akhmatovoi S, Zdolbunivska NW, Kniazhyi Zaton SW, Dniprovska Embk)
  'way/433138786': 'tradytsiia-yellow-orange', // вулиця Олени Пчілки 3 (ЖК «Традиція»)
  'way/606056594': 'tradytsiia-yellow-orange', // вулиця Олени Пчілки 3-В (ЖК «Традиція»)
  'way/606056593': 'tradytsiia-yellow-orange', // вулиця Олени Пчілки 3-Д (ЖК «Традиція»)
  'way/606050639': 'tradytsiia-yellow-orange', // вулиця Олени Пчілки 7 (ЖК «Традиція»)
  'way/70829990': 'brick-sand-special',       // вулиця Олени Пчілки 3-А
  'way/70843049': 'brick-sand-special',       // вулиця Олени Пчілки 5
  'way/30042378': 'kt-olive-taupe',           // Урлівська вулиця 3
  'way/30042380': 'kt-olive-taupe',           // Урлівська вулиця 3-А
  'way/30042381': 'kt-olive-taupe',           // Урлівська вулиця 3-Б
  'way/30042379': 'panel-96-classic',         // Урлівська вулиця 1/8
  'way/34406586': 'ktu-stone-plaster',        // Урлівська вулиця 5-А
  'way/110342973': 'ktu-olive-terracotta',    // Урлівська вулиця 9
  'way/71001283': 'ktu-ivory-taupe',          // Урлівська вулиця 11-А
  'way/110342948': 'civic-logos-school',      // Урлівська вулиця 19-Б (Ліцей №329 «Логос»)
  'way/110342966': 'ktu-stone-plaster',       // Урлівська вулиця 21-Б
  'way/149100371': 'urlivska-slate-blue',     // Урлівська вулиця 23-А
  'way/149100368': 'urlivska-slate-blue',     // Урлівська вулиця 23-Б
  'way/149100374': 'urlivska-slate-blue',     // Урлівська вулиця 23-В
  'way/388722657': 'urlivska-slate-blue',     // Урлівська вулиця 23-Г
  'way/110342939': 'kindergarten-pastel',     // Урлівська вулиця 3-Г (ЗДО)
  'way/110342941': 'kindergarten-pastel',     // Урлівська вулиця 17-А (ЗДО)
  'way/110342953': 'kindergarten-pastel',     // Урлівська вулиця 21-В (ЗДО)
  'way/28042655': 'kt-olive-taupe',           // вулиця Анни Ахматової 39-А
  'way/110342964': 'kt-olive-taupe',          // вулиця Анни Ахматової 41
  'way/110342968': 'kt-olive-taupe',          // вулиця Анни Ахматової 43
  'way/110342965': 'brick-sand-special',      // вулиця Анни Ахматової 45
  'way/110342957': 'ktu-warm-sand',           // вулиця Анни Ахматової 46
  'way/110342972': 'ktu-stone-plaster',       // вулиця Анни Ахматової 47
  'way/110342952': 'ktu-warm-sand',           // вулиця Анни Ахматової 48
  'way/110342976': 'ktu-warm-sand',           // вулиця Анни Ахматової 50
  'way/32253380': 'panel-96-classic',         // Здолбунівська вулиця 3
  'way/98040680': 'brick-sand-special',       // Здолбунівська вулиця 3-Г
  'way/32256518': 'apps-slate-panel',         // Здолбунівська вулиця 5-А
  'way/34799901': 'kindergarten-pastel',      // Здолбунівська вулиця 3-А (ЗДО)
  'way/87115585': 'kt-olive-taupe',           // Сортувальна вулиця 4
  'way/98043655': 'panel-96-classic',         // Сортувальна вулиця 2
  'way/110342942': 'ktu-ivory-taupe',         // вулиця Княжий Затон 16-А
  'way/110342950': 'ktu-ivory-taupe',         // вулиця Княжий Затон 16-Б
  'way/110342958': 'ktu-ivory-taupe',         // вулиця Княжий Затон 16-В
  'way/127123875': 'brick-sand-special',      // вулиця Княжий Затон 14-А
  'way/172065003': 'brick-sand-special',      // вулиця Княжий Затон 14-Б
  'way/118591302': 'kt-olive-taupe',          // вулиця Княжий Затон 14-В
  'way/118591303': 'kmb-restrained-podium',   // вулиця Княжий Затон 14-Г
  'way/483207440': 'kindergarten-pastel',     // вулиця Княжий Затон 15-Б (ЗДО)
  'way/62175609': 'dniprovska-curved-sand',   // Дніпровська набережна 19
  'way/152259453': 'dniprovska-curved-sand',  // Дніпровська набережна 19-А
  'way/71001290': 'dniprovska-curved-sand',   // Дніпровська набережна 19-В
  'way/62175610': 'dniprovska-curved-sand',   // Дніпровська набережна 23
  'way/108159401': 'dniprovska-curved-sand',  // Дніпровська набережна 25
  'way/149109371': 'civic-clinic-stone',      // Дніпровська набережна 19-Б (ЦНАП)
  'way/110342959': 'office-beige-glass',      // Дніпровська набережна 21
  'way/149109370': 'office-beige-glass',      // Дніпровська набережна 23-А
  'way/149109373': 'office-beige-glass',      // Дніпровська набережна 23-В
  'way/149109374': 'office-beige-glass',      // Дніпровська набережна 25-А
  'way/149109372': 'office-beige-glass',      // Дніпровська набережна 25-Б
};

export const getFacadeStyle = id => FACADE_STYLES[BUILDING_STYLES[id]] || null;
export const hasLandmarkFacade = id => Boolean(BUILDING_STYLES[id]);

// Photo references: docs/SOURCES.md and assets-source/facades/source-references.json.
// shortcut: individual apartments and the unseen elevations are approximated; survey them to place exact openings.
export function createLandmarkFacades({ scene, buildings }) {
  const group = new THREE.Group();
  group.name = 'landmark facades';
  scene.add(group);
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.88 });
  const nightUniforms = attachWindowGlowShader(material, 'landmark');
  const details = [];
  const dummy = new THREE.Object3D(), color = new THREE.Color();

  for (const building of buildings) {
    const profile = getFacadeStyle(building.id);
    if (!profile || !building.footprint?.length || !(building.height > 0)) continue;
    const ring = building.footprint;
    const edges = ring.map((a, i) => [a, ring[(i + 1) % ring.length]])
      .filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.1);
    if (!edges.length) continue;
    const longest = edges.reduce((best, edge) => Math.hypot(edge[1][0]-edge[0][0], edge[1][1]-edge[0][1]) > Math.hypot(best[1][0]-best[0][0], best[1][1]-best[0][1]) ? edge : best);
    const axisLength = Math.hypot(longest[1][0]-longest[0][0], longest[1][1]-longest[0][1]);
    const axis = [(longest[1][0]-longest[0][0])/axisLength, (longest[1][1]-longest[0][1])/axisLength];
    const projections = ring.map(p => p[0]*axis[0] + p[1]*axis[1]);
    const min = Math.min(...projections), span = Math.max(...projections)-min;
    const isLegacyGrid = profile.kind === 'checker' || profile.kind === 'urlivska';
    const isUrlivska = profile.kind === 'urlivska';
    const isConstruction = profile.kind === 'construction';
    const isCivic = profile.kind === 'civic-band' || profile.kind === 'kindergarten';
    const floors = Math.max(1, Math.round(building.height / 3.1)), floorHeight = building.height / floors;
    const solid = p => inRing(p, ring) && !(building.holes || []).some(h => inRing(p, h));
    const base = [], fine = [];

    for (const edgeRing of [ring, ...(building.holes || [])]) for (let i=0; i<edgeRing.length; i++) {
      const a=edgeRing[i], b=edgeRing[(i+1)%edgeRing.length];
      const dx=b[0]-a[0], dz=b[1]-a[1], length=Math.hypot(dx,dz);
      if (length < 0.1) continue;
      let nx=-dz/length, nz=dx/length;
      const x=(a[0]+b[0])/2, z=(a[1]+b[1])/2;
      const left=solid([x+nx*0.1,z+nz*0.1]), right=solid([x-nx*0.1,z-nz*0.1]);
      if (left === right) continue;
      if (left) { nx=-nx; nz=-nz; }
      const angle=Math.atan2(nx,nz);
      const put=(list,t,y,offset,w,h,depth,shade) => list.push([a[0]+dx*t+nx*offset,y,a[1]+dz*t+nz*offset,angle,w,h,depth,shade]);

      if (isConstruction) {
        // Frozen monolithic-frame shell: concrete floor-slab ribbons, columns, dark unlit voids (depth 0.038 outside night glow range), partial brick infill.
        const cols = length >= 2.2 ? Math.max(1, Math.floor(length / 3.4)) : 0;
        const cell = cols ? length / cols : 0;
        const groundHeight = Math.min(floorHeight * 2, building.height);
        put(base,.5,groundHeight/2,.05,length,groundHeight,.04,profile.base);
        put(base,.5,building.height-0.2,.05,length,0.4,.04,profile.roof);
        for (let floor=1; floor<floors; floor++) {
          put(base,.5,floor*floorHeight,.06,length,0.34,.06,profile.wall);
        }
        if (cols) {
          for (let col=0; col<=cols; col++) {
            const ct = col === 0 ? 0.14 / length : col === cols ? 1 - 0.14 / length : col / cols;
            put(base,ct,building.height/2,.065,0.28,building.height,.07,profile.core);
          }
          for (let col=0; col<cols; col++) {
            const t=(col+.5)/cols;
            for (let floor=0; floor<floors; floor++) {
              const y=(floor+.5)*floorHeight;
              const brickFill = floor >= 2 && floor < Math.min(floors - 3, 14) && ((col + floor + i) % 3 !== 0);
              if (brickFill) {
                put(base,t,y-floorHeight*.27,.05,cell*.88,floorHeight*.32,.038,profile.accent);
              }
              // Depth 0.038 is intentionally outside (0.0265, 0.034) so unglazed voids never glow at night.
              const voidH = Math.min(floorHeight * 0.56, 1.72);
              put(base,t,y+.08,.045,Math.min(cell*.78, 1.9),voidH,.038,'#24282c');
              if (floor > 1 && floor % 4 === 0 && col % 2 === 0) {
                put(fine,t,y-floorHeight*.30,.12,cell*.82,0.12,.14,'#6d706c');
              }
            }
          }
        }
        continue;
      }

      if (isCivic) {
        // Horizontal band-window facade for polyclinic (civic-band) and pastel play-wing kindergartens.
        const isKg = profile.kind === 'kindergarten';
        put(base,.5,building.height/2,.03,length,building.height,.04,profile.wall);
        const plinthH = Math.min(isKg ? 0.85 : floorHeight * 0.9, building.height);
        put(base,.5,plinthH/2,.055,length,plinthH,.035,profile.base);
        const crownH = Math.min(isKg ? 0.36 : 0.42, building.height * 0.12);
        put(base,.5,building.height-crownH/2,.055,length,crownH,.035,profile.roof);
        const cols = length >= 2.2 ? Math.max(1, Math.floor(length / (isKg ? 3.2 : 3.4))) : 0;
        const cell = cols ? length / cols : 0;
        const startFloor = isKg ? 0 : 1;
        for (let floor=startFloor; floor<floors; floor++) {
          const y=(floor+.5)*floorHeight;
          const spandrelY = y - floorHeight * 0.30;
          if (spandrelY - 0.3 > 0) {
            const bandCol = isKg ? (floor === 1 ? profile.accent : profile.core) : profile.core;
            put(base,.5,spandrelY,.05,length,floorHeight*0.28,.036,bandCol);
          }
          if (!cols) continue;
          for (let col=0; col<cols; col++) {
            const t=(col+.5)/cols;
            const winW = Math.min(cell * 0.72, isKg ? 1.85 : 2.1);
            const winH = Math.min(floorHeight * 0.50, 1.52);
            if (y + 0.08 + winH / 2 > building.height - 0.05) continue;
            put(base,t,y+.08,.075,winW,winH,.028,'#769098');
            put(fine,t,y+.08,.062,winW+.14,winH+.14,.024,'#ebe8de');
          }
        }
        if (!isKg && cols) {
          for (let col=0; col<cols; col++) {
            const t=(col+.5)/cols;
            put(base,t,floorHeight*.50,.085,cell*.62,floorHeight*.55,.032,'#68777a');
          }
        }
        continue;
      }

      if (!isLegacyGrid) {
        // shortcut: photographed elevations guide the palette and rhythm; survey each face for exact openings.
        put(base,.5,building.height/2,.03,length,building.height,.04,profile.wall);
        const plinthFloors = profile.kind === 'commercial' || profile.kind === 'ochre-tower' || profile.kind === 'slate-wing' ? 2 : 1;
        const groundHeight = Math.min(floorHeight * plinthFloors, building.height);
        put(base,.5,groundHeight/2,.065,length,groundHeight,.035,profile.base);
        const crownHeight = profile.kind === 'terracotta-tower'
          ? Math.min(floorHeight * 0.9, building.height * 0.2)
          : profile.kind === 'ochre-tower'
            ? Math.min(0.52, building.height * 0.12)
            : 0.32;
        put(base,.5,building.height-crownHeight/2,.065,length,crownHeight,.035,profile.roof);
        if ((profile.kind === 'tower' || profile.kind === 'ochre-tower') && length > 13 && building.height > 6) {
          for (let step=0;step<4;step++) {
            const stepShade = profile.kind === 'ochre-tower' && step < 2 ? profile.wall : profile.roof;
            put(base,.5,building.height-2.4+step*.55,.16,length*(.38-step*.08),.55,.04,stepShade);
          }
        }
        const cols = length >= 1.8 ? Math.max(1,Math.floor(length/3.1)) : 0;
        const cell = cols ? length/cols : 0;
        const upperLimit = profile.kind === 'terracotta-tower' ? Math.max(1, floors - 1) : floors;
        for (let col=0;col<cols;col++) {
          const t=(col+.5)/cols;
          const along=span > 0 ? ((a[0]+dx*t)*axis[0]+(a[1]+dz*t)*axis[1]-min)/span : 0.5;
          let stripe = false, core = false, balcony = false;
          if (profile.kind === 'ochre-tower') {
            if (cols >= 5) {
              core = col % 2 === 1 && col < cols - 1;
              balcony = core || (col > 0 && col < cols - 1 && col % 2 === 0);
            } else if (cols === 4) {
              core = col === 1;
              balcony = col === 1 || col === 2;
            } else if (cols === 3) {
              core = col === 1;
              balcony = col === 0 || col === 1;
            } else if (cols === 2) {
              balcony = col === 0;
            }
          } else if (profile.kind === 'slate-wing') {
            core = cols >= 4 ? (col >= Math.floor(cols * 0.28) && col <= Math.ceil(cols * 0.72) - 1) : (cols === 3 ? col === 1 : false);
            stripe = !core && cols >= 5 && (col === 1 || col === cols - 2);
            balcony = core || stripe;
          } else if (profile.kind === 'terracotta-tower') {
            stripe = cols >= 7
              ? (col === 2 || col === cols - 3 || col === Math.floor(cols / 2))
              : cols >= 4
                ? (col === 1 || col === cols - 2)
                : cols === 3 && col === 1;
            balcony = stripe;
          } else {
            stripe = profile.kind === 'panel' ? col%4===1 : profile.kind === 'balcony' ? col%3===1 : col%4===2;
            core = profile.kind === 'tower' && along>.35 && along<.65;
            balcony = stripe || core;
          }
          const panel = stripe || core;
          const panelHeight = Math.max(0, building.height - groundHeight - (profile.kind === 'terracotta-tower' ? crownHeight : 0));
          const panelShade = profile.kind === 'slate-wing' && stripe ? (profile.wing || profile.accent) : profile.core;
          if (panel && panelHeight > 0.15) put(base,t,groundHeight+panelHeight/2,.065,cell*.96,panelHeight,.035,panelShade);
          const shopfront = profile.kind === 'commercial' || profile.kind === 'tower' || profile.kind === 'ochre-tower' || profile.kind === 'slate-wing';
          put(base,t,groundHeight*.52,.1,cell*(shopfront ? .78 : .5),groundHeight*(shopfront ? .62 : .45),.032,'#68777a');
          for (let floor=Math.ceil(groundHeight/floorHeight);floor<upperLimit;floor++) {
            const y=(floor+.5)*floorHeight;
            if (profile.kind === 'ochre-tower' && !balcony && !core) {
              put(base,t,y-floorHeight*.27,.075,cell*.88,floorHeight*.22,.04,profile.accent);
            }
            if (profile.kind === 'terracotta-tower' && stripe && profile.spandrel) {
              put(base,t,y-floorHeight*.32,.085,cell*.86,floorHeight*.26,.04,profile.spandrel);
            }
            if (balcony) {
              const balconyShade = (profile.kind === 'ochre-tower' || profile.kind === 'slate-wing') && core ? profile.core : profile.accent;
              put(base,t,y-floorHeight*.25,.28,cell*.9,floorHeight*.35,.42,balconyShade);
            }
            const width=Math.min(cell*.78,balcony?2.35:1.65), height=Math.min(floorHeight*.55,1.7);
            const glassOffset=balcony?.50:.12, frameOffset=glassOffset-.012;
            put(base,t,y+.08,glassOffset,width,height,balcony||core?.030:.028,core?'#4e5554':'#769098');
            put(fine,t,y+.08,frameOffset,width+.14,height+.14,.024,'#e3e1d7');
          }
        }
        continue;
      }
      put(base,.5,building.height/2,.03,length,building.height,.04,profile.wall);
      put(base,.5,Math.min(floorHeight,building.height)/2,.065,length,Math.min(floorHeight,building.height),.035,profile.base);
      const cols=Math.floor(length / 3.1);
      if (!cols) continue;
      const cell=length/cols;
      const parallel=Math.abs((dx*axis[0]+dz*axis[1])/length) > .9;
      for (let col=0;col<cols;col++) {
        const t=(col+.5)/cols;
        const along=((a[0]+dx*t)*axis[0]+(a[1]+dz*t)*axis[1]-min)/span;
        const stair=isUrlivska && parallel && along>.43 && along<.57;
        const balcony=isUrlivska ? parallel && (along<.13 || along>.87) : col%5===1 || col%5===4;
        for (let floor=1;floor<floors;floor++) {
          const y=(floor+.5)*floorHeight;
          if (!isUrlivska) {
            const grey=(Math.floor(floor/4)+Math.floor(col/3))%2===1;
            put(base,t,y,.065,cell-.025,floorHeight-.025,.035,grey?profile.panelAlt:'#d7d1c2');
          } else if (stair) {
            put(base,t,y,.07,cell-.04,floorHeight-.04,.04,profile.core);
          } else {
            put(base,t,y-floorHeight*.31,.075,cell*.92,floorHeight*.32,.04,balcony?profile.balcony:profile.accent);
          }
          const open=!isUrlivska && balcony && (floor+col)%4===0;
          const width=Math.min(cell*.76, balcony?2.45:1.65), height=Math.min(floorHeight*.58,1.75);
          put(base,t,y+.1,.105,width,height,stair?.033:balcony?.030:.028,open?'#485356':stair?'#788184':'#769098');
          if (open) put(base,t,y-floorHeight*.26,.18,width+.08,floorHeight*.29,.18,'#b5b4ac');
          if (isUrlivska && balcony) put(base,t,y-floorHeight*.21,.21,cell*.86,floorHeight*.36,.23,profile.balcony);
          put(fine,t,y+.1,.092,width+.14,height+.14,.024,'#e3e1d7');
          if (width>1.3) put(fine,t,y+.1,.122,.055,height,.022,'#e3e1d7');
        }
      }
      for (let floor=1;floor<floors;floor++) put(fine,.5,floor*floorHeight,.095,length,.045,.025,profile.trim);
    }
    function batch(name, entries) {
      if (!entries.length) return null;
      const mesh=new THREE.InstancedMesh(geometry,material,entries.length);
      mesh.name=name; mesh.userData.buildingId=building.id;
      entries.forEach(([x,y,z,angle,w,h,d,shade],i) => {
        dummy.position.set(x,y,z); dummy.rotation.set(0,angle,0); dummy.scale.set(w,h,d); dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix); mesh.setColorAt(i,color.set(shade));
      });
      mesh.computeBoundingSphere();
      group.add(mesh); return mesh;
    }
    batch('landmark facade',base);
    const detail=batch('landmark facade detail',fine);
    if (detail) details.push({ mesh:detail, center:building.center || new THREE.Vector3((Math.min(...ring.map(p=>p[0]))+Math.max(...ring.map(p=>p[0])))/2,0,(Math.min(...ring.map(p=>p[1]))+Math.max(...ring.map(p=>p[1])))/2) });
  }
  return {
    group,
    uniforms: nightUniforms,
    setLighting(night = 0, blackout = 0) {
      const mix = lightingMix(night, blackout);
      nightUniforms.uWindowNight.value = mix.main;
      nightUniforms.uWindowBackup.value = mix.backup;
    },
    update(dt, playerPosition, quality) {
      for (const {mesh,center} of details) mesh.visible=quality !== 'low' && (!playerPosition || Math.hypot(center.x-playerPosition.x,center.z-playerPosition.z)<300);
    },
    dispose() { group.removeFromParent(); group.children.forEach(mesh => mesh.dispose()); geometry.dispose(); material.dispose(); }
  };
}
