// Джерела, на які спирається база правил і сторінки сайту. Кожну сторінку було відкрито й прочитано;
// поле date — дата публікації або оновлення на самій сторінці, checked — коли її востаннє перечитували.
// Правила банків змінюються: перед оновленням текстів сайту перечитайте сторінки й оновіть checked.

export const SOURCES = {
  pb_list: {
    publisher: 'ПриватБанк',
    title: 'Перелік документів, що підтверджують джерела походження коштів',
    date: '',
    url: 'https://static.privatbank.ua/files/0000005382397353.pdf',
    checked: '03.12.2026',
  },
  pb_request: {
    publisher: 'ПриватБанк',
    title: 'Пояснення до повідомлення «Щодо підтвердження ваших фінансових операцій за минулий місяць»',
    date: '',
    url: 'https://privatbank.ua/4123',
    checked: '28.11.2026',
  },
  pb_limits: {
    publisher: 'ПриватБанк',
    title: 'Пояснення до повідомлення про зміну лімітів на перекази по Україні',
    date: '',
    url: 'https://privatbank.ua/3951',
    checked: '02.12.2026',
  },
  pb_cash: {
    publisher: 'ПриватБанк',
    title: 'Пояснення до повідомлення «Просимо надати документи про походження коштів і повторити замовлення»',
    date: '',
    url: 'https://privatbank.ua/2691',
    checked: '28.11.2026',
  },
  pb_refusal: {
    publisher: 'ПриватБанк',
    title: 'Пояснення до повідомлення про відмову від підтримання ділових відносин',
    date: '',
    url: 'https://privatbank.ua/3331',
    checked: '28.11.2026',
  },
  pb_business: {
    publisher: 'ПриватБанк',
    title: 'Належна перевірка бізнес-клієнтів',
    date: '',
    url: 'https://privatbank.ua/business/npk-biznes-kliyentiv',
    checked: '28.11.2026',
  },
  nbu_threshold: {
    publisher: 'Національний банк України',
    title: 'Лист «Про розгляд листа»: відповідь Асоціації українських банків на її лист від 03.12.2025 № 01.07/1334 про порогові фінансові операції',
    date: '',
    url: 'https://bank.gov.ua/admin_uploads/law/L_31122025_100509.pdf',
    checked: '02.12.2026',
  },
  nbu_153: {
    publisher: 'Національний банк України',
    title: 'Постанова Правління Національного банку України від 20.12.2024 № 153 «Про затвердження Положення про порядок організації виконання окремих вимог законодавства у сфері фінансового моніторингу, валютного нагляду, нагляду у сфері реалізації спеціальних економічних та інших обмежувальних заходів (санкцій) протягом дії воєнного стану та внесення змін до деяких нормативно-правових актів Національного банку України» (первісна редакція)',
    date: '20.12.2024',
    url: 'https://bank.gov.ua/admin_uploads/law/20122024_153.pdf',
    checked: '02.12.2026',
  },
  nbu_pep: {
    publisher: 'Національний банк України',
    title: 'Лист банкам України «Про взаємовідносини з політично значущими особами»',
    date: '',
    url: 'https://bank.gov.ua/admin_uploads/law/L_14042026_33646.pdf',
    checked: '02.12.2026',
  },
  dtkt_guide: {
    publisher: 'Дебет-Кредит',
    title: 'Банківський фінмоніторинг у 2026 році: докладний путівник від редакції для клієнтів-фізосіб',
    date: '11.08.2026',
    url: 'https://news.dtkt.ua/finance/bank-system/113257-bankivskii-finmonitoring-u-2026-roci-dokladnii-putivnik-vid-redakciyi-dlia-klijentiv-fizosib',
    checked: '02.12.2026',
  },
  dtkt_ok: {
    publisher: 'Дебет-Кредит',
    title: 'Довідки ОК-5 та ОК-7: які дані містять і як отримати у 2026 році',
    date: '08.09.2026',
    url: 'https://news.dtkt.ua/labor/social-protection/114449-dovidki-ok-5-ta-ok-7-iaki-dani-mistiat-i-iak-otrimati-u-2026-roci',
    checked: '28.11.2026',
  },
  dtkt_nbu_letter: {
    publisher: 'Дебет-Кредит',
    title: 'Фінмоніторинг банків посилюється: НБУ хоче створити «чорні» списки клієнтів',
    date: '09.02.2026',
    url: 'https://news.dtkt.ua/finance/bank-system/107893-finmonitoring-bankiv-posiliujetsia-nbu-xoce-stvoriti-corni-spiski-klijentiv',
    checked: '28.11.2026',
  },
  dtkt_fop: {
    publisher: 'Дебет-Кредит',
    title: 'Блокування рахунків ФОП через фінмоніторинг: критерії ризику та свіжі рішення Верховного Суду 2026 року',
    date: '13.07.2026',
    url: 'https://news.dtkt.ua/finance/bank-system/112557-blokuvannia-raxunkiv-fop-cerez-finmonitoring-kriteriyi-riziku-ta-svizi-risennia-verxovnogo-sudu-2026-roku',
    checked: '28.11.2026',
  },
  dtkt_limits_nov: {
    publisher: 'Дебет-Кредит',
    title: 'З 14 листопада 2026 р. зменшуються ліміти на банківські перекази: що треба знати ФОП та юрособам',
    date: '11.11.2026',
    url: 'https://news.dtkt.ua/finance/bank-system/114547-z-14-listopada-2026-r-zmensuiutsia-limiti-na-bankivski-perekazi-shho-treba-znati-fop-ta-iurosobam',
    checked: '02.12.2026',
  },
  dtkt_court: {
    publisher: 'Дебет-Кредит',
    title: 'Банк може закрити рахунок клієнта і розірвати договір, але повинен пояснити причину: постанова Верховного Суду',
    date: '12.08.2026',
    url: 'https://news.dtkt.ua/finance/bank-system/113484-bank-moze-zakriti-raxunok-klijenta-i-rozirvati-dogovir-ale-povinen-poiasniti-pricinu-postanova-verxovnogo-sudu',
    checked: '28.11.2026',
  },
  dtkt_art15: {
    publisher: 'Дебет-Кредит',
    title: 'НБУ роз’яснив порядок припинення обслуговування клієнтів банку, які не пройшли фінмоніторинг',
    date: '21.04.2021',
    url: 'https://news.dtkt.ua/finance/bank-system/69175-nbu-roziasniv-poriadok-pripinennia-obslugovuvannia-klijentiv-banku-iaki-ne-proisli-finmonitoring',
    checked: '28.11.2026',
  },
  dtkt_signs: {
    publisher: 'Дебет-Кредит',
    title: 'Платежі через картки можуть потрапити під фінмоніторинг: НБУ визначив 16 ознак підозрілих операцій',
    date: '21.07.2026',
    url: 'https://news.dtkt.ua/finance/bank-system/113027-platezi-cerez-kartki-mozut-potrapiti-pid-finmonitoring-nbu-viznaciv-16-oznak-pidozrilix-operacii',
    checked: '02.12.2026',
  },
  finance_income: {
    publisher: 'Finance.ua',
    title: 'Банк запитує, звідки гроші? Як підтвердити доходи та не зіткнутися з блокуванням рахунку',
    date: '16.11.2026',
    url: 'https://news.finance.ua/ua/bank-zapytuye-zvidky-hroshi-yak-pidtverdyty-dohody-ta-ne-zitknutysya-z-blokuvannyam-rahunku',
    checked: '02.12.2026',
  },
  finance_tips: {
    publisher: 'Finance.ua',
    title: 'Як правильно відповідати на запити банку під час фінмоніторингу: поради',
    date: '03.07.2026',
    url: 'https://news.finance.ua/ua/yak-pravyl-no-vidpovidaty-na-zapyty-banku-pid-chas-finmonitorynhu-porady',
    checked: '02.12.2026',
  },
  finance_break: {
    publisher: 'Finance.ua',
    title: 'Банк розірвав відносини з клієнтом: коли це можливо і що робити',
    date: 'оновлено 18.10.2024',
    url: 'https://finance.ua/ua/goodtoknow/bank-rozirvav-vidnosyny-z-kliientom-koly-tse-mozhlyvo-i-shcho-robyty',
    checked: '28.11.2026',
  },
  seminar_person: {
    publisher: '7eminar',
    title: 'Фінмоніторинг і особиста картка у 2026 році: інструкція для фізосіб та фрілансерів без ФОП',
    date: '20.07.2026',
    url: 'https://7eminar.ua/news/22348-finmonitoring-i-osobista-kartka-u-2026-roci-instrukciya-dlya-fizosib',
    checked: '02.12.2026',
  },
  seminar_fop: {
    publisher: '7eminar',
    title: 'Фінмоніторинг 2026: що зробити, щоб банк не заблокував рахунок ФОП і бізнесу',
    date: '13.07.2026',
    url: 'https://7eminar.ua/news/22157-finmonitoring-2026-shho-zrobiti-shhob-bank-ne-zablokuvav-raxunok-fop',
    checked: '02.12.2026',
  },
  seminar_limits_nov: {
    publisher: '7eminar',
    title: 'З 14 листопада 2026 року нові обмеження на перекази для ФОП та юросіб: ліміти до 400 тис. грн та 1 млн грн',
    date: '16.11.2026',
    url: 'https://7eminar.ua/news/24010-z-14-listopada-2026-roku-novi-obmezennya-na-perekazi-dlya',
    checked: '02.12.2026',
  },
  seminar_sample: {
    publisher: '7eminar',
    title: 'Лист-пояснення щодо легальності походження коштів та економічного змісту операцій (ФОП)',
    date: '27.05.2026',
    url: 'https://7eminar.ua/documents/11024-list-poyasnennya-shodo-legalnosti-pohodzhennya-koshtiv-ta-ekonomichnogo-zmistu-operacij',
    checked: '28.11.2026',
  },
  yankiv_structure: {
    publisher: 'YANKIV',
    title: 'Лист-пояснення до банку про походження коштів: структура, яку сприймає фінмоніторинг',
    date: 'оновлено 08.10.2026',
    url: 'https://yankiv.ua/lyst-poyasnennya-do-banku-pohodzhennya-koshtiv/',
    checked: '02.12.2026',
  },
  yankiv_request: {
    publisher: 'YANKIV',
    title: 'Банк надіслав запит про походження коштів: як правильно відповісти',
    date: 'оновлено 08.10.2026',
    url: 'https://yankiv.ua/bank-nadislav-zapyt-pro-pohodzhennya-koshtiv/',
    checked: '02.12.2026',
  },
  novyny_tips: {
    publisher: 'Новини.LIVE',
    title: 'Помилка дорого коштуватиме: як відповісти на запит банку про походження коштів',
    date: '07.08.2026',
    url: 'https://novyny.live/ekonomi/pomilka-dorogo-koshtuvatime-iak-vidpovisti-na-zapit-banku-pro-pokhodzhennia-koshtiv-338661.html',
    checked: '28.11.2026',
  },
  unba: {
    publisher: 'НААУ (матеріал LIGA ZAKON)',
    title: 'Фінмоніторинг банку заблокував рахунок: що робити',
    date: '26.11.2025',
    url: 'https://unba.org.ua/publications/10981-finmonitoring-banku-zablokuvav-rahunok-sho-robiti.html',
    checked: '02.12.2026',
  },
  fakty: {
    publisher: 'Факти ICTV',
    title: 'Фінмоніторинг банку заблокував рахунок: банкіри пояснили, що робити клієнту',
    date: '30.07.2026',
    url: 'https://fakty.com.ua/ua/ukraine/ekonomika/20260730-finmonitoryng-banku-zablokuvav-rahunok-bankiry-poyasnyly-shho-robyty-kliyentu/',
    checked: '28.11.2026',
  },
  minjust_loan: {
    publisher: 'Міністерство юстиції України',
    title: 'Договір позики: як дати в борг і не втратити гроші',
    date: '08.09.2025',
    url: 'https://www.kmu.gov.ua/news/dohovir-pozyky-iak-daty-v-borh-i-ne-vtratyty-hroshi',
    checked: '28.11.2026',
  },
  diia_income: {
    publisher: 'Портал «Дія»',
    title: 'Довідка про доходи',
    date: '',
    url: 'https://diia.gov.ua/services/dovidka-pro-dohodi',
    checked: '28.11.2026',
  },
  dtkt_income_diia: {
    publisher: 'Дебет-Кредит',
    title: 'Як отримати довідку про доходи та сплачені податки через Портал «Дія»',
    date: '31.08.2025',
    url: 'https://news.dtkt.ua/accounting/automation/102629-iak-otrimati-dovidku-pro-doxodi-ta-splaceni-podatki-cerez-portal-diia',
    checked: '28.11.2026',
  },
  minfin_fundraiser: {
    publisher: 'Мінфін, відгуки про банки',
    title: 'Прошу допомогти пройти перевірку картки (збір на допомогу вуличним тваринам)',
    date: '06.07.2026',
    url: 'https://minfin.com.ua/ua/company/monobank/review/420618/',
    checked: '28.11.2026',
  },

  // Сторінки, прочитані 01.12.2026 для розділів «Для кого»
  finance_flat: {
    publisher: 'Finance.ua',
    title: 'Чи можна купити квартиру без довідки про доходи',
    date: '06.08.2025',
    url: 'https://news.finance.ua/ua/chy-mozhna-kupyty-kvartyru-bez-dovidky-pro-dohody',
    checked: '02.12.2026',
  },
  dtkt_notary: {
    publisher: 'Дебет-Кредит',
    title: 'Чи змінюються правила купівлі-продажу нерухомості з 2026 року?',
    date: '04.12.2025',
    url: 'https://news.dtkt.ua/law/contractual-relationship/105889-ci-zminiuiutsia-pravila-kupivli-prodazu-neruxomosti-z-2026-roku',
    checked: '01.12.2026',
  },
  dtkt_cash_limit: {
    publisher: 'Дебет-Кредит',
    title: 'Ліміти готівкових розрахунків в операціях з нерухомістю: що важливо знати рієлтору',
    date: '06.05.2026',
    url: 'https://news.dtkt.ua/state/cash-handling/110759-limiti-gotivkovix-rozraxunkiv-v-operaciiax-z-neruxomistiu-shho-vazlivo-znati-rijeltoru',
    checked: '01.12.2026',
  },
  dtkt_relatives: {
    publisher: 'Дебет-Кредит',
    title: 'Перекази між родичами: податки та фінмоніторинг у 2026 році',
    date: '08.05.2026',
    url: 'https://news.dtkt.ua/finance/bank-system/110880-perekazi-miz-rodicami-podatki-ta-finmonitoring-u-2026-roci',
    checked: '02.12.2026',
  },
  dtkt_pep: {
    publisher: 'Дебет-Кредит',
    title: 'Національний банк України уточнив правила роботи банків із державними посадовцями',
    date: '17.04.2026',
    url: 'https://news.dtkt.ua/finance/bank-system/110184-nacionalnii-bank-ukrayini-utocniv-pravila-roboti-bankiv-iz-derzavnimi-posadovciami',
    checked: '01.12.2026',
  },
  minfin_pep: {
    publisher: 'Мінфін',
    title: 'Банки не мають формально підходити до обслуговування політично значущих осіб (PEP) — НБУ',
    date: '15.04.2026',
    url: 'https://minfin.com.ua/ua/2026/04/15/172007354/',
    checked: '01.12.2026',
  },
  rau_64: {
    publisher: 'Рада адвокатів України',
    title: 'Рішення № 64 «Про роз’яснення щодо меж адвокатської таємниці та неправомірності вимог суб’єктів первинного фінансового моніторингу про надання документів і відомостей, пов’язаних із здійсненням адвокатської діяльності»',
    date: '18.08.2026',
    url: 'https://unba.org.ua/assets/uploads/legislation/rishennya/2026-08-18-r-shennya-rau-64_6a980c8145fac.pdf',
    checked: '02.12.2026',
  },
  erau: {
    publisher: 'Національна асоціація адвокатів України',
    title: 'Єдиний реєстр адвокатів України: пошук адвоката',
    date: '',
    url: 'https://erau.unba.org.ua/',
    checked: '03.12.2026',
  },
  legal_aid: {
    publisher: 'Судова влада України',
    title: 'Як отримати безоплатну правничу допомогу дистанційно: консультація Міністерства юстиції України',
    date: '21.08.2026',
    url: 'https://court.gov.ua/press/news/2084499/',
    checked: '03.12.2026',
  },
  nazk_order: {
    publisher: 'Національне агентство з питань запобігання корупції',
    title: 'Порядок формування, ведення та оприлюднення (надання) інформації Єдиного державного реєстру декларацій осіб, уповноважених на виконання функцій держави або місцевого самоврядування (наказ від 23.07.2021, зі змінами від 11.11.2022)',
    date: '11.11.2022',
    url: 'https://nazk.gov.ua/wp-content/uploads/2023/02/Poryadok-zi-zminamy_11.11.2022_257_22.pdf',
    checked: '03.12.2026',
  },
  law_adv_17: {
    publisher: 'Кодекси України (неофіційна копія закону)',
    title: 'Закон України «Про адвокатуру та адвокатську діяльність» від 05.07.2012 № 5076-VI, стаття 17 «Єдиний реєстр адвокатів України»',
    date: '',
    url: 'https://kodeksy.com.ua/pro_advokaturu_ta_advokats_ku_diyal_nist/17.htm',
    checked: '02.12.2026',
  },
  law_adv_21: {
    publisher: 'Кодекси України (неофіційна копія закону)',
    title: 'Закон України «Про адвокатуру та адвокатську діяльність» від 05.07.2012 № 5076-VI, стаття 21 «Професійні обов’язки адвоката»',
    date: '',
    url: 'https://kodeksy.com.ua/pro_advokaturu_ta_advokats_ku_diyal_nist/21.htm',
    checked: '02.12.2026',
  },
  law_adv_22: {
    publisher: 'Кодекси України (неофіційна копія закону)',
    title: 'Закон України «Про адвокатуру та адвокатську діяльність» від 05.07.2012 № 5076-VI, стаття 22 «Адвокатська таємниця»',
    date: '',
    url: 'https://kodeksy.com.ua/pro_advokaturu_ta_advokats_ku_diyal_nist/22.htm',
    checked: '01.12.2026',
  },
  law_adv_23: {
    publisher: 'Кодекси України (неофіційна копія закону)',
    title: 'Закон України «Про адвокатуру та адвокатську діяльність» від 05.07.2012 № 5076-VI, стаття 23 «Гарантії адвокатської діяльності»',
    date: '',
    url: 'https://kodeksy.com.ua/pro_advokaturu_ta_advokats_ku_diyal_nist/23.htm',
    checked: '01.12.2026',
  },
  liga_rau: {
    publisher: 'Бухгалтер.UA (ЛІГА:ЗАКОН)',
    title: 'Фінмоніторинг проти адвокатської таємниці: РАУ роз’яснила межі банківських перевірок',
    date: '14.09.2026',
    url: 'https://buh.ligazakon.net/news/246184_fnmontoring-proti-advokatsko-tamnits-rau-rozyasnila-mezh-bankvskikh-perevrok',
    checked: '01.12.2026',
  },
  dtkt_adv_bank: {
    publisher: 'Дебет-Кредит',
    title: 'Банківська інформація адвокатів підпадає під режим адвокатської таємниці: висновок НААУ',
    date: '29.09.2026',
    url: 'https://news.dtkt.ua/law/other/115085-bankivska-informaciia-advokativ-pidpadaje-pid-rezim-advokatskoyi-tajemnici-visnovok-naau',
    checked: '01.12.2026',
  },
  dtkt_record: {
    publisher: 'Дебет-Кредит',
    title: 'За якою формою фізособи, що провадять незалежну професійну діяльність, ведуть облік доходів і витрат?',
    date: '04.09.2025',
    url: 'https://news.dtkt.ua/simple/common/102794-za-iakoiu-formoiu-fizosobi-shho-provadiat-nezaleznu-profesiinu-diialnist-vedut-oblik-doxodiv-i-vitrat',
    checked: '02.12.2026',
  },
  dtkt_adv_monitoring: {
    publisher: 'Дебет-Кредит',
    title: 'Фінмоніторинг і адвокатська таємниця: де проходить межа?',
    date: '11.12.2025',
    url: 'https://news.dtkt.ua/law/contractual-relationship/106126-finmonitoring-i-advokatska-tajemnicia-de-proxodit-meza',
    checked: '01.12.2026',
  },
  liga_decl: {
    publisher: 'Бухгалтер.UA (ЛІГА:ЗАКОН)',
    title: 'Деклараційна кампанія 2026: хто і в які терміни повинен повідомити податківців про доходи',
    date: '12.02.2026',
    url: 'https://buh.ligazakon.net/news/242204_deklaratsyna-kampanya-2026-khto--v-yak-termni-povinen-povdomiti-podatkvtsv-pro-dokhodi',
    checked: '02.12.2026',
  },
  dtkt_decl: {
    publisher: 'Дебет-Кредит',
    title: 'Декларування доходів – 2026: кому необхідно подати декларацію про майновий стан?',
    date: '03.02.2026',
    url: 'https://news.dtkt.ua/accounting/reposts/107736-deklaruvannia-doxodiv-2026-komu-neobxidno-podati-deklaraciiu-pro-mainovii-stan',
    checked: '01.12.2026',
  },
  buh_decl: {
    publisher: 'Головбух',
    title: 'Декларування доходів: терміни подання податкової декларації фізичними особами',
    date: '15.01.2026',
    url: 'https://buhplatforma.com.ua/news/110644-deklaruvannia-dokhodiv-terminy-podannia-podatkovoi-deklaratsii-fizychnymy-osobamy',
    checked: '01.12.2026',
  },
  finance_decl: {
    publisher: 'Finance.ua',
    title: 'Податкова нагадує про завершення кампанії декларування доходів: що потрібно знати',
    date: '24.04.2026',
    url: 'https://news.finance.ua/ua/podatkova-nahaduye-pro-zavershennya-kampanii-deklaruvannya-dohodiv-shho-potribno-znaty',
    checked: '02.12.2026',
  },
  yankiv_currency: {
    publisher: 'YANKIV',
    title: 'Валютний дохід ФОП: як не стати жертвою власного банку?',
    date: 'оновлено 08.10.2026',
    url: 'https://yankiv.ua/valiuta-dlia-fop/',
    checked: '01.12.2026',
  },
  novyny_fop: {
    publisher: 'Новини.LIVE',
    title: 'Фінмоніторинг для ФОП: перелік питань, які поставить банк',
    date: '28.08.2026',
    url: 'https://novyny.live/ekonomi/finmonitoring-dlia-fop-perelik-pitan-iaki-postavit-bank-342087.html',
    checked: '01.12.2026',
  },
  seminar_platform: {
    publisher: '7eminar',
    title: 'Чому банк запитує документи і як підготуватися: поради експертки',
    date: '08.10.2025',
    url: 'https://7eminar.ua/news/13121-comu-bank-zapituje-dokumenti-i-yak-pidgotuvatisya',
    checked: '01.12.2026',
  },
};

export function sourceLabel(id) {
  const s = SOURCES[id];
  if (!s) return '';
  return s.date ? `${s.publisher}, ${s.date}` : s.publisher;
}

// Дату «дд.мм.рррр» перетворюємо на рядок, який можна порівнювати: рік, місяць, день.
function dateKey(text) {
  const [day, month, year] = text.split('.');
  return `${year}${month}${day}`;
}

// Коли перечитували сторінки з цього переліку: кожна дата один раз, від найдавнішої.
export function checkedDates(ids, sources = SOURCES) {
  const dates = new Set(ids.map((id) => (sources[id] ? sources[id].checked : '')).filter(Boolean));
  return [...dates].sort((a, b) => dateKey(a).localeCompare(dateKey(b)));
}

// Ті самі дати одним висловом для рядка під переліком джерел.
export function checkedText(ids, sources = SOURCES) {
  const dates = checkedDates(ids, sources);
  if (dates.length <= 1) return dates[0] || '';
  return `${dates.slice(0, -1).join(', ')} і ${dates[dates.length - 1]}`;
}

// Між якими датами перечитано весь перелік джерел.
export function checkedSpan(sources = SOURCES) {
  const dates = checkedDates(Object.keys(sources), sources);
  return { from: dates[0] || '', to: dates[dates.length - 1] || '' };
}

export function checkedSpanText(sources = SOURCES) {
  const { from, to } = checkedSpan(sources);
  if (!from) return '';
  return from === to ? from : `з ${from} по ${to}`;
}
