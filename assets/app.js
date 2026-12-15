/* 환급시계 — TAXCLOCK engine (2026년 귀속 / tax year 2026)
   의존성 없음. 입력값은 브라우저 밖으로 나가지 않습니다. */
(function () {
  'use strict';

  var LANG = (document.documentElement.lang || 'ko').toLowerCase().indexOf('en') === 0 ? 'en' : 'ko';
  var LOCALE = LANG === 'en' ? 'en-US' : 'ko-KR';

  /* ---------- 2026년 귀속 법령 값 ---------- */
  var RULES = {
    year: 2026,
    localTax: 0.10,                                   // 지방소득세 10%
    pension: {
      savingsCap: 6000000,                            // 연금저축 600만
      totalCap: 9000000,                              // 연금저축 + IRP 900만
      threshold: 55000000,                            // 총급여 5,500만
      rateLow: 0.15,                                  // 국세 15% (지방세 포함 16.5%)
      rateHigh: 0.12                                  // 국세 12% (지방세 포함 13.2%)
    },
    card: {
      thresholdRate: 0.25,
      credit: 0.15, debit: 0.30, market: 0.40, culture: 0.30,
      cultureGrossCap: 70000000,
      baseLimit: function (g) { return g <= 70000000 ? 3000000 : 2500000; },
      childBonus: function (g) { return g <= 70000000 ? 500000 : 250000; },
      extraLimit: function (g) { return g <= 70000000 ? 3000000 : 2000000; }
    },
    rent: {
      grossCap: 80000000, threshold: 55000000,
      rateLow: 0.17, rateHigh: 0.15, cap: 10000000
    },
    medical: { floorRate: 0.03, rate: 0.15 },
    donation: { rate: 0.15, highRate: 0.30, highFrom: 10000000, hometownLow: 100000, hometownFirst: 200000, hometownRate: 0.40 },
    basicDeduction: 1500000,
    standardCredit: 130000,
    childCredit: function (n) {
      if (n <= 0) return 0;
      if (n === 1) return 250000;
      if (n === 2) return 550000;
      return 550000 + 400000 * (n - 2);
    },
    brackets: [
      [14000000, 0.06, 0],
      [50000000, 0.15, 1260000],
      [88000000, 0.24, 5760000],
      [150000000, 0.35, 15440000],
      [300000000, 0.38, 19940000],
      [500000000, 0.40, 25940000],
      [1000000000, 0.42, 35940000],
      [Infinity, 0.45, 65940000]
    ]
  };

  /* ---------- 계산 ---------- */
  function earnedDeduction(g) {
    if (g <= 5000000) return g * 0.7;
    if (g <= 15000000) return 3500000 + (g - 5000000) * 0.4;
    if (g <= 45000000) return 7500000 + (g - 15000000) * 0.15;
    if (g <= 100000000) return 12000000 + (g - 45000000) * 0.05;
    return Math.min(14750000 + (g - 100000000) * 0.02, 20000000);
  }
  function taxOf(base) {
    for (var i = 0; i < RULES.brackets.length; i++) {
      var b = RULES.brackets[i];
      if (base <= b[0]) return Math.max(0, base * b[1] - b[2]);
    }
    return 0;
  }
  function marginalRate(base) {
    for (var i = 0; i < RULES.brackets.length; i++) if (base <= RULES.brackets[i][0]) return RULES.brackets[i][1];
    return 0.45;
  }
  function earnedTaxCredit(tax, g) {
    var c = tax <= 1300000 ? tax * 0.55 : 1300000 * 0.55 + (tax - 1300000) * 0.30;
    var cap;
    if (g <= 33000000) cap = 740000;
    else if (g <= 70000000) cap = Math.max(660000, 740000 - (g - 33000000) * 0.008);
    else if (g <= 120000000) cap = Math.max(500000, 660000 - (g - 70000000) * 0.5);
    else cap = Math.max(200000, 500000 - (g - 120000000) * 0.5);
    return Math.min(c, cap);
  }

  function pensionEligible(savings, irp) {
    var s = Math.min(Math.max(savings, 0), RULES.pension.savingsCap);
    var i = Math.min(Math.max(irp, 0), Math.max(0, RULES.pension.totalCap - s));
    return { savings: s, irp: i, total: s + i };
  }
  function pensionRate(g) { return g <= RULES.pension.threshold ? RULES.pension.rateLow : RULES.pension.rateHigh; }

  function cardCalc(s) {
    var g = s.gross;
    var threshold = g * RULES.card.thresholdRate;
    var used = s.cardCredit + s.cardDebit + s.cardMarket + s.cardCulture;
    var remaining = threshold;
    var take = function (v) { var t = Math.min(v, remaining); remaining -= t; return v - t; };

    var creditLeft = take(s.cardCredit);
    var debitLeft = take(s.cardDebit);
    var marketLeft = take(s.cardMarket);
    var cultureLeft = take(s.cardCulture);

    var cultureRate = g <= RULES.card.cultureGrossCap ? RULES.card.culture : RULES.card.credit;
    var baseDeduction = creditLeft * RULES.card.credit + debitLeft * RULES.card.debit;
    var extraDeduction = marketLeft * RULES.card.market + cultureLeft * cultureRate;

    var baseLimit = RULES.card.baseLimit(g) + Math.min(s.children, 2) * RULES.card.childBonus(g);   // 자녀 2명 이상은 400만원까지
    var extraLimit = RULES.card.extraLimit(g);
    // 기본공제(신용·체크)는 기본한도, 추가공제(전통시장·대중교통·문화)는 추가한도로 각각 따로 자른다
    var deduction = Math.min(baseDeduction, baseLimit) + Math.min(extraDeduction, extraLimit);

    return {
      threshold: threshold, used: used, gap: Math.max(0, threshold - used),
      deduction: Math.max(0, deduction), baseLimit: baseLimit, extraLimit: extraLimit,
      passed: used > threshold
    };
  }

  function rentCredit(s) {
    if (s.housing !== 'rent' || !s.noHome) return 0;
    if (s.homeOk === false) return 0;                 // 85㎡ 초과이면서 기준시가 4억 초과면 대상 아님
    if (s.gross > RULES.rent.grossCap) return 0;
    var rate = s.gross <= RULES.rent.threshold ? RULES.rent.rateLow : RULES.rent.rateHigh;
    return Math.min(s.rent, RULES.rent.cap) * rate;
  }
  function medicalCredit(s) {
    return Math.max(0, s.medical - s.gross * RULES.medical.floorRate) * RULES.medical.rate;
  }
  /* 소득세법상 기부금(법정·지정) — 특별세액공제라서 표준세액공제를 대체한다 */
  function generalDonationCredit(s) {
    return s.donation <= RULES.donation.highFrom
      ? s.donation * RULES.donation.rate
      : RULES.donation.highFrom * RULES.donation.rate + (s.donation - RULES.donation.highFrom) * RULES.donation.highRate;
  }
  /* 고향사랑기부금(조세특례제한법 제58조) — 별도 규정이라 표준세액공제와 함께 받을 수 있다.
     10만원 이하 100/110, 10만원 초과~200만원 40%, 200만원 초과 15% */
  function hometownCredit(s) {
    var h = Math.max(0, s.hometown);
    var tier1 = Math.min(h, RULES.donation.hometownLow);
    var tier2 = Math.min(Math.max(0, h - RULES.donation.hometownLow), RULES.donation.hometownFirst - RULES.donation.hometownLow);
    var tier3 = Math.max(0, h - RULES.donation.hometownFirst);
    return tier1 * (100 / 110) + tier2 * RULES.donation.hometownRate + tier3 * RULES.donation.rate;
  }
  function donationCredit(s) {
    return generalDonationCredit(s) + hometownCredit(s);
  }

  /* 총 결정세액 (국세). local=false
     표준세액공제 13만원은 특별소득공제(건강보험료·고용보험료·주택자금)와
     특별세액공제(월세·의료비·기부금)를 신청하지 않은 경우에만 받을 수 있다
     (소득세법 제59조의4⑨, 국세청 연말정산 안내). 그래서 두 경로를 모두 계산해
     세금이 적게 나오는 쪽을 쓴다. 국민연금(제51조)·근로소득·자녀·연금계좌
     세액공제는 표준세액공제와 함께 받을 수 있어 두 경로 모두에 들어간다. */
  function decisionTax(s, overrides) {
    var o = overrides || {};
    var g = s.gross;
    var pension = pensionEligible(
      o.pensionSavings !== undefined ? o.pensionSavings : s.pensionSavings,
      o.pensionIrp !== undefined ? o.pensionIrp : s.pensionIrp
    );
    var laborIncome = Math.max(0, g - earnedDeduction(g));
    var basicTotal = RULES.basicDeduction * (1 + (s.spouse ? 1 : 0) + s.dependents + s.children);
    var nationalPension = Math.min(g, 79080000) * 0.0475;   // 2026년 근로자 4.75%, 기준소득월액 상한 659만
    var healthEmp = g * 0.049674;                            // 건강 3.595 + 장기요양 0.4724 + 고용 0.9
    var cardDeduction = (o.cardDeduction !== undefined ? o.cardDeduction : cardCalc(s).deduction);

    var baseNoHealth = Math.max(0, laborIncome - basicTotal - nationalPension - cardDeduction);

    var childCredit = RULES.childCredit(Math.min(s.childEligible, s.children));
    var specialSum = (o.rentCredit !== undefined ? o.rentCredit : rentCredit(s))
      + (o.medicalCredit !== undefined ? o.medicalCredit : medicalCredit(s))
      + (o.donationCredit !== undefined ? o.donationCredit : generalDonationCredit(s));
    var homeCredit = (o.hometownCredit !== undefined ? o.hometownCredit : hometownCredit(s));
    var pensionCredit = pension.total * pensionRate(g);

    /* 차감 순서: 근로소득 → 자녀 → (특별세액공제 또는 표준세액공제) → 고향사랑기부금 → 연금계좌.
       소득세법 제61조③에 따라 한도를 넘는 공제는 없는 것으로 보며, 연금계좌세액공제를 마지막에 둔다. */
    function applyCredits(grossTax, special, home) {
      var avail = grossTax;
      var earned = Math.min(earnedTaxCredit(grossTax, g), avail); avail -= earned;
      var child = Math.min(childCredit, avail); avail -= child;
      var sp = Math.min(special, avail); avail -= sp;
      var hm = Math.min(home, avail); avail -= hm;
      var pen = Math.min(pensionCredit, avail); avail -= pen;
      return { grossTax: grossTax, earned: earned, child: child, special: sp, home: hm, pension: pen,
        decision: Math.max(0, avail), room: Math.max(0, grossTax - earned - child - sp - hm) };
    }

    /* A안: 표준세액공제 13만원 (건강보험료 소득공제·특별세액공제 포기) */
    var resStd = applyCredits(taxOf(baseNoHealth), RULES.standardCredit, homeCredit);
    /* B안: 건강보험료 특별소득공제 + 특별세액공제 (표준세액공제 없음) */
    var baseHealth = Math.max(0, baseNoHealth - healthEmp);
    var resHealth = applyCredits(taxOf(baseHealth), specialSum, homeCredit);

    var useHealth = resHealth.decision < resStd.decision;
    var chosen = useHealth ? resHealth : resStd;
    var taxableBase = useHealth ? baseHealth : baseNoHealth;

    return {
      taxableBase: taxableBase, taxableBaseRate: marginalRate(taxableBase),
      grossTax: chosen.grossTax, earned: chosen.earned, child: chosen.child,
      special: chosen.special, homeCreditApplied: chosen.home, pension: chosen.pension,
      decision: chosen.decision,
      roomBeforePension: chosen.room,
      standardCredit: useHealth ? 0 : RULES.standardCredit,
      healthDeducted: useHealth ? healthEmp : 0,
      healthPath: useHealth ? 'health+special' : 'standard',
      pension: pension, pensionRate: pensionRate(g), pensionCredit: pensionCredit,
      childCredit: childCredit, specialSum: specialSum, cardDeduction: cardDeduction
    };
  }

  function won(n) { return Math.max(0, Math.round(n / 10) * 10); }
  function fmt(n) { return Math.round(n).toLocaleString(LOCALE); }
  function pct(x) { return (Math.round(x * 1000) / 10).toFixed(1).replace(/\.0$/, ''); }

  /* ---------- 문구 ---------- */
  var T = {
    ko: {
      savingLabel: '지금 하면 아끼는 세금',
      estTax: '예상 결정세액',
      creditRoom: '세액공제 여력',
      pensionRoom: '연금계좌 남은 한도',
      cardGap: '카드 25% 문턱',
      cardPassed: '넘음',
      won: '원',
      statusMax: '챙길 수 있는 항목을 모두 채웠습니다. 이제 회사 제출 서류만 확인하면 됩니다.',
      statusPension: function (dep, save) { return '연금계좌에 ' + dep + '원 더 넣으면 세금이 ' + save + '원 줄어듭니다.'; },
      statusCap: function (tax) { return '낼 세금이 ' + tax + '원뿐이라, 공제가 전액 반영되지는 않습니다.'; },
      statusNone: '총급여를 입력하면 바로 계산됩니다.',
      checked: '이미 반영함',
      notChecked: '아직 안 함',
      local: '지방소득세 포함',
      ddayLeft: function (n) { return 'D-' + n; },
      ddayToday: '오늘 마감',
      ddayPast: '마감',
      copyOk: '링크를 복사했습니다',
      copyFail: '주소창의 주소를 복사해 주세요'
    },
    en: {
      savingLabel: 'Tax you can still save before Dec 31',
      estTax: 'Estimated final tax',
      creditRoom: 'Credit headroom',
      pensionRoom: 'Pension room left',
      cardGap: 'Card 25% threshold',
      cardPassed: 'reached',
      won: 'KRW',
      statusMax: 'Nothing left to claim — check the documents you give your employer.',
      statusPension: function (dep, save) { return 'Depositing ' + dep + ' KRW more into a pension account cuts your tax by ' + save + ' KRW.'; },
      statusCap: function (tax) { return 'Your tax is only ' + tax + ' KRW, so part of the credit will not be used.'; },
      statusNone: 'Enter your gross salary to calculate.',
      checked: 'Already claimed',
      notChecked: 'Not yet',
      local: 'incl. local income tax',
      ddayLeft: function (n) { return 'D-' + n; },
      ddayToday: 'Due today',
      ddayPast: 'Closed',
      copyOk: 'Link copied',
      copyFail: 'Copy the address in your browser bar'
    }
  }[LANG];

  /* ---------- 근거 및 따라하기: 아이템별 실행 순서 ---------- */
  var STEPS = {
    ko: {
      rent: [
        '회사에 낼 <b>임대차계약서 사본</b>을 준비합니다(주소·월세·임대인 이름이 보이게).',
        '<b>월세 이체 내역</b>을 은행 앱에서 내려받거나 캡처합니다(1월~12월).',
        '정부24에서 <b>주민등록등본</b>을 발급받습니다(세대주·주소 확인용).',
        '회사 인사팀에 <b>‘소득·세액공제 신고서’</b>와 함께 제출합니다. 보통 1월 중순 마감이니 회사 공지를 확인하세요.',
        '기한을 놓쳤다면 5월 종합소득세 기간에 <b>경정청구</b>로 돌려받을 수 있습니다.'
      ],
      'rent-none': [
        '총급여 8,000만원을 넘으면 월세 세액공제 대상이 아닙니다. 이때는 카드·연금 항목으로 절세하세요.',
        '무주택·주소 요건이 안 맞는다면 계약서 주소와 주민등록 주소를 맞춰 두세요. 내년 귀속부터 받을 수 있습니다.',
        '요건 판단이 어려우면 회사 인사팀에 ‘월세 세액공제 요건’ 확인을 요청하세요.'
      ],
      pension: [
        '연금저축·IRP 계좌가 없으면 은행·증권사 앱에서 <b>비대면으로 개설</b>합니다(신분증, 약 10분).',
        '앱에서 계좌 선택 → <b>입금·이체</b>로 넣습니다. 연금저축 600만원, IRP와 합쳐 900만원까지입니다.',
        '<b>12월 31일 15:30 이전</b>에 입금을 끝내세요. IRP는 오후 3시~4시 30분에 마감하는 곳이 많고 연금저축은 더 늦게까지 받지만 금융사마다 다릅니다. <b>12월 29일까지</b> 넣는 것이 안전합니다.',
        '이체 후 앱에서 <b>‘올해 납입액’이 늘었는지</b> 확인하세요. 입금만 되고 납입 처리가 안 되면 공제에서 빠집니다.',
        '1월에 납입증명서가 나오면 회사에 제출하거나, 홈택스 간소화에 반영됐는지 확인합니다.'
      ],
      'pension-full': [
        '900만원 한도를 다 채웠으니 올해 더 넣어도 세액공제되지 않습니다.',
        '내년 1월부터 새 한도(연금저축 600만 + IRP 합산 900만)가 다시 생깁니다.',
        '3년 안에 중도해지하면 공제받은 세금에 기타소득세 16.5%가 붙으니 그대로 두세요.'
      ],
      'card-gap': [
        '카드사 앱 → 이용내역에서 12월 결제 예정분까지 확인합니다.',
        '문턱을 채우려고 <b>일부러 더 쓰지 마세요</b>. 문턱을 딱 맞춰 넘기면 초과분이 0원이라 공제도 0원입니다.',
        '앞으로 쓸 돈을 <b>체크카드·현금영수증</b>(30%)으로 바꾸세요. 카드사 앱에서 체크카드를 바로 발급받을 수 있습니다.',
        '대중교통·전통시장은 <b>40%</b>라 같은 돈으로 두 배 이상 공제됩니다.',
        '12월 31일 결제분까지 이번 연도로 인정됩니다.'
      ],
      card: [
        '문턱은 이미 넘었습니다. 남은 결제는 체크카드·현금영수증(30%)·대중교통·전통시장(40%)으로 쓰세요.',
        '1월 연말정산 간소화에서 카드사별 금액이 빠지지 않았는지 확인합니다.',
        '카드 한 장이 통째로 빠졌다면 그 카드사에서 <b>‘신용카드 사용금액 확인서’</b>를 받아 회사에 내면 됩니다.'
      ],
      child: [
        '회사에 낼 <b>‘소득·세액공제 신고서’</b>에 자녀 이름·주민등록번호·관계를 적습니다.',
        '2016년생 이전(만 9세 이상) 자녀만 자녀세액공제 칸에 표시합니다.',
        '올해 태어난 자녀가 있으면 등본과 함께 내면 이번 정산에 반영됩니다.'
      ],
      medical: [
        '홈택스 → <b>장려금·연말정산·기부금</b> → 연말정산간소화 → <b>의료비</b> 자료를 엽니다.',
        '<b>안경·콘택트렌즈(1인 50만원), 산후조리원, 보청기, 보건소 진료비</b>는 간소화에 잘 안 잡히니 영수증을 직접 챙기세요.',
        '실손보험으로 받은 돈은 빼고 금액을 넣습니다.',
        '회사에 영수증과 함께 제출합니다.'
      ],
      donation: [
        '홈택스 연말정산간소화에 기부금이 올라왔는지 확인합니다. 빠졌으면 기부금영수증을 회사에 냅니다.',
        '고향사랑기부금은 <b>고향사랑e음</b>(ilovegohyang.go.kr) → 회원가입(휴대폰·금융인증서) → 로그인 → <b>기부하기</b> → 거주지 확인(내 주소지 지자체는 제외) → 자치단체·금액·답례품 선택 → 결제 순서로 진행합니다.',
        '결제는 <b>12월 31일 이전</b>에 끝내야 올해 공제됩니다. 마이페이지 → 기부내역에서 확인하세요.',
        '기부영수증은 홈택스에서 발급되고, 다음 연도 간소화에 자동 반영됩니다.'
      ],
      dependents: [
        '정부24에서 주민등록등본을 발급해 가족 구성을 확인합니다.',
        '부모님을 형제 중 누가 올렸는지 확인합니다(한 사람만 가능).',
        '70세 이상·장애인 추가공제를 신고서에 표시합니다.',
        '회사에 등본과 함께 제출합니다.'
      ],
      cheongyak: [
        '청약저축 가입 은행 앱이나 지점에서 <b>무주택확인서</b>를 요청합니다.',
        '다음 연도 <b>2월 말까지</b> 저축기관에 내야 소득공제됩니다.',
        '납입액의 40%, 연 300만원까지 공제됩니다.'
      ],
      born2017: [
        '자녀 기본공제(1명당 150만원)는 그대로 받으니 신고서에 자녀를 올리세요.',
        '자녀세액공제는 2029년 귀속까지 없으니, 의료비·교육비 공제로 대신 줄이세요.',
        '2030년 귀속부터 자녀세액공제 인원에 들어갑니다.'
      ]
    },
    en: {
      rent: [
        'Prepare a copy of your <b>lease</b> (address, monthly rent and landlord visible).',
        'Download or capture the <b>rent transfers</b> from your bank app (January–December).',
        'Get a <b>resident registration certificate</b> from Gov24 (household head and address).',
        'Hand them to HR with the <b>deduction form</b>. The usual deadline is mid-January — check your employer’s notice.',
        'Missed it? File a <b>correction claim</b> (경정청구) during the May filing period.'
      ],
      'rent-none': [
        'Above 80M KRW gross salary you are not eligible — use the card and pension items instead.',
        'If the homeless or address condition fails, match your lease and resident registration; you can claim from next year.',
        'Unsure? Ask HR to confirm the rent credit requirements.'
      ],
      pension: [
        'No pension or IRP account? Open one in a bank or broker app — <b>no branch visit</b>, about 10 minutes.',
        'In the app, pick the account and <b>deposit or transfer</b>. Up to 6,000,000 KRW in pension savings, 9,000,000 with an IRP.',
        'Finish the deposit <b>before 15:30 on 31 December</b>. Many IRP accounts close at 3–4:30 pm and pension savings accept later, but each provider differs — <b>29 December</b> is the safe date.',
        'After transferring, check in the app that <b>this year’s contribution went up</b>. Money that arrives without being processed as a contribution misses the credit.',
        'In January, give the contribution certificate to your employer, or check it appears in Hometax’s pre-filled data.'
      ],
      'pension-full': [
        'The 9,000,000 limit is full, so more deposits give no credit this year.',
        'A fresh limit (6,000,000 pension savings, 9,000,000 with IRP) opens from January.',
        'Withdrawing within three years adds 16.5% tax on what you claimed back, so leave it in.'
      ],
      'card-gap': [
        'Check the card app for the payments due in December.',
        'Do not <b>spend more just to cross the line</b> — crossing it exactly leaves no excess and no deduction.',
        'Move the payments you already make to a <b>debit card or cash receipt</b> (30%). Card apps issue debit cards instantly.',
        'Transit and traditional markets give <b>40%</b> — more than double per won.',
        'Payments up to 31 December count for this year.'
      ],
      card: [
        'The threshold is already passed. Use debit cards or cash receipts (30%) and transit or traditional markets (40%) for the rest.',
        'In January, check that no card company is missing from the pre-filled data.',
        'If a card is missing entirely, get a <b>card usage certificate</b> from that company and give it to your employer.'
      ],
      child: [
        'Write each child’s name, resident number and relationship on the <b>deduction form</b> for your employer.',
        'Tick the child credit only for children born in 2016 or earlier (age 9+).',
        'A child born this year is included once you submit the family register copy.'
      ],
      medical: [
        'Open Hometax → <b>장려금·연말정산·기부금</b> → 연말정산간소화 → <b>의료비</b>.',
        '<b>Glasses and contacts (500,000 per person), postnatal care centres, hearing aids and public health centre fees</b> often miss the pre-filled data — keep those receipts.',
        'Subtract what private health insurance paid back.',
        'Submit the receipts to your employer.'
      ],
      donation: [
        'Check the donation appears in Hometax’s pre-filled data; if not, give the receipt to your employer.',
        'For a hometown donation: <b>ilovegohyang.go.kr</b> → sign up (mobile or financial certificate) → log in → <b>기부하기</b> → confirm your residence (you cannot donate to your own district) → pick district, amount and gift → pay.',
        'Pay <b>before 31 December</b> for it to count this year. My page → donation history confirms it.',
        'The receipt is issued on Hometax and appears automatically in next year’s pre-filled data.'
      ],
      dependents: [
        'Get the family register copy from Gov24 and check who is in your household.',
        'Check which sibling already claims your parents — only one can.',
        'Mark the age-70 and disability add-ons on the form.',
        'Submit it with the certificate to your employer.'
      ],
      cheongyak: [
        'Ask your housing-savings bank (app or branch) for the <b>homeless-household certificate</b>.',
        'Submit it to the bank <b>by the end of February</b> for the deduction.',
        '40% of what you paid in, up to 3,000,000 KRW a year.'
      ],
      born2017: [
        'The 1,500,000 basic deduction still applies — put the child on the form.',
        'There is no child credit until tax year 2029; use medical and education credits instead.',
        'The child joins the child credit from tax year 2030.'
      ]
    }
  };

  /* ---------- 상태 ---------- */
  function num(id) {
    var el = document.getElementById(id);
    if (!el) return 0;
    var raw = String(el.value || '').trim();
    if (raw.charAt(0) === '-') return 0;
    var v = raw.replace(/[^\d]/g, '');
    return v ? Math.min(parseInt(v, 10), 10000000000) : 0;
  }
  function state() {
    return {
      gross: num('gross'),
      spouse: document.getElementById('spouse').checked,
      dependents: parseInt(document.getElementById('dependents').value, 10) || 0,
      children: parseInt(document.getElementById('children').value, 10) || 0,
      childEligible: parseInt(document.getElementById('childEligible').value, 10) || 0,
      housing: document.getElementById('housing').value,
      rent: num('rent'),
      noHome: document.getElementById('noHome').checked,
      homeOk: document.getElementById('homeOk') ? document.getElementById('homeOk').checked : true,
      cardCredit: num('cardCredit'),
      cardDebit: num('cardDebit'),
      cardMarket: num('cardMarket'),
      cardCulture: num('cardCulture'),
      pensionSavings: num('pensionSavings'),
      pensionIrp: num('pensionIrp'),
      donation: num('donation'),
      hometown: num('hometown'),
      medical: num('medical')
    };
  }

  var dismissed = {};

  /* ---------- 아이템 생성 ---------- */
  function buildItems(s) {
    var L = LANG === 'ko';
    var g = s.gross;
    var items = [];

    /* 한계 절세액 계산: 다른 항목을 하나씩 얹어가며 실제 세금 감소분을 잰다.
       (세액공제는 낼 세금까지만 반영되므로 단순 합산하면 과대계상된다) */
    var base = decisionTax(s);
    var cur = decisionTax(Object.assign({}, s, { rent: 0, medical: 0, donation: 0, hometown: 0 })).decision;
    function step(patch) {
      var d = decisionTax(Object.assign({}, s, patch)).decision;
      var save = won((cur - d) * (1 + RULES.localTax));
      cur = d;
      return save;
    }
    var rentSaving = step({ medical: 0, donation: 0, hometown: 0 });
    var medSaving = step({ medical: s.medical, donation: 0, hometown: 0 });
    var donSaving = step({ donation: s.donation, hometown: s.hometown });
    var pensionSaving = won((cur - decisionTax(Object.assign({}, s, { pensionSavings: 9000000, pensionIrp: 9000000 })).decision) * (1 + RULES.localTax));

    var rentC = rentCredit(s);
    var card = cardCalc(s);
    var roomPension = Math.max(0, RULES.pension.totalCap - base.pension.total);

    /* 1. 월세 (서류만 내면 되는 돈) */
    if (s.housing === 'rent' && s.rent > 0) {
      if (rentC > 0) {
        var rRate = g <= RULES.rent.threshold ? RULES.rent.rateLow : RULES.rent.rateHigh;
        var rawRentWithLocal = won(rentC * (1 + RULES.localTax));
        var rentCapNote = '';
        if (rentSaving < rawRentWithLocal) {
          rentCapNote = L
            ? ' <b>※</b> 표준세액공제 13만원과 월세·의료비·기부금 세액공제는 <b>함께 받을 수 없습니다</b>. 그래서 단순 계산(' + fmt(rawRentWithLocal) + '원) 대신, 표준세액공제를 포기하고 월세 세액공제를 받을 때 실제로 줄어드는 금액을 표시했습니다(낼 세금이 모자란 경우도 같이 반영).'
            : ' <b>Note:</b> the 130,000 KRW standard credit and the rent/medical/donation credits cannot be claimed together, so this shows the real reduction when you give up the standard credit (a shortage of tax to offset is applied the same way).';
        }
        items.push({
          key: 'rent', amount: rentSaving, short: L ? '월세 세액공제' : 'Rent credit',
          title: L ? '월세 세액공제 ' + fmt(rentC) + '원 챙기기 (순절세 ' + fmt(rentSaving) + '원)' : 'Claim rent credit: ' + fmt(rentC) + ' KRW (net +' + fmt(rentSaving) + ' KRW)',
          desc: (L
            ? '연 월세 <b>' + fmt(Math.min(s.rent, RULES.rent.cap)) + '원</b> × <b>' + pct(rRate) + '%</b> (총급여 ' + (g <= RULES.rent.threshold ? '5,500만원 이하' : '8,000만원 이하') + ' 구간). 회사에 <b>임대차계약서 사본·계좌이체 내역</b>을 내야 반영됩니다.'
            : 'Annual rent <b>' + fmt(Math.min(s.rent, RULES.rent.cap)) + ' KRW</b> × <b>' + pct(rRate) + '%</b>. Submit the lease copy and bank transfer records to your employer.') + rentCapNote,
          why: L
            ? '조세특례제한법 제95조의2. 총급여 8,000만원 이하 무주택 세대주, 85㎡ 이하 또는 기준시가 4억원 이하 주택, 계약서 주소와 주민등록 주소 일치가 요건입니다. 2026년 지급분부터 주소가 다른 배우자도 각자 공제(부부 합산 1,000만원).'
            : 'Special Tax Treatment Control Act §95-2. Gross salary ≤ 80M KRW, homeless household head, home ≤ 85㎡ or ≤ 400M KRW, matching addresses.',
          tags: [
            { text: L ? '서류만 내면 됨' : 'Paperwork only', tone: 'gold' },
            { text: L ? '1월 중순 제출' : 'Submit mid-Jan', tone: '' }
          ]
        });
      } else {
        items.push({
          key: 'rent', amount: 0, short: L ? '월세' : 'Rent',
          variant: 'none',
          title: L ? '월세 세액공제 요건 확인' : 'Check your rent credit eligibility',
          desc: L
            ? (g > RULES.rent.grossCap
              ? '총급여가 8,000만원을 넘어 월세 세액공제 대상이 아닙니다.'
              : '무주택 세대주 요건(계약서 주소 = 주민등록 주소)을 확인하세요.')
            : 'Either your salary is above 80M KRW or the homeless-household condition is not met.',
          why: L ? '조세특례제한법 제95조의2.' : 'Special Tax Treatment Control Act §95-2.',
          tags: [{ text: L ? '확인 필요' : 'Check', tone: '' }]
        });
      }
    }

    /* 2. 연금계좌 */
    if (roomPension > 0) {
      var cappedSavings = Math.min(s.pensionSavings, RULES.pension.savingsCap);
      var addSavings = Math.min(roomPension, Math.max(0, RULES.pension.savingsCap - cappedSavings));
      var deposit = addSavings + (roomPension - addSavings);
      var pensionRateWithLocal = base.pensionRate * (1 + RULES.localTax);
      var rawPensionWithLocal = won(deposit * pensionRateWithLocal);
      var effDeposit = pensionRateWithLocal > 0 ? Math.min(deposit, won(pensionSaving / pensionRateWithLocal)) : deposit;
      var pensionCapNote = pensionSaving < rawPensionWithLocal
        ? (L
          ? ' <b>※</b> 단순 계산(' + fmt(rawPensionWithLocal) + '원)보다 적은 이유: 현재 예상 결정세액 한도까지만 공제되므로 최대 <b>' + fmt(pensionSaving) + '원</b>까지만 줄어듭니다(약 <b>' + fmt(effDeposit) + '원</b>만 넣어도 한도 도달).'
          : ' <b>Note:</b> Capped by your remaining tax bill (' + fmt(pensionSaving) + ' KRW max; depositing ~' + fmt(effDeposit) + ' KRW reaches it).')
        : '';
      if (pensionSaving <= 0) {
        items.push({
          key: 'pension', amount: 0, deposit: 0, short: L ? '연금저축·IRP' : 'Pension / IRP',
          variant: 'none',
          title: L ? '연금계좌 추가 납입 실익 없음 (결정세액 0원)' : 'No extra tax saving from adding to pension / IRP',
          desc: L
            ? '900만원 한도 중 <b>' + fmt(roomPension) + '원</b>이 남아 있지만, 현재 예상 결정세액이 이미 0원이라 추가로 넣어도 이번 연말정산 환급액은 늘어나지 않습니다.'
            : 'Although <b>' + fmt(roomPension) + ' KRW</b> of your 9M limit remains, your estimated income tax is already 0 KRW, so extra deposits will not increase this year’s refund.',
          why: L
            ? '소득세법 제59조의3. 세액공제는 산출세액(결정세액) 한도까지만 적용됩니다. 노후 자금 목적이 아니라면 세액공제용 추가 납입은 불필요합니다.'
            : 'Income Tax Act §59-3. Tax credits cannot reduce your income tax below zero.',
          tags: [{ text: L ? '추가 절세 0원' : '0 KRW extra saving', tone: '' }]
        });
      } else {
        items.push({
          key: 'pension', amount: pensionSaving, deposit: deposit, short: L ? '연금저축·IRP' : 'Pension / IRP',
          title: L
            ? (effDeposit < deposit
              ? '연금저축·IRP에 ' + fmt(effDeposit) + '원 더 넣으면 한도 도달 (제도상 한도 ' + fmt(deposit) + '원)'
              : '연금저축·IRP에 ' + fmt(deposit) + '원 더 넣기')
            : 'Put ' + fmt(effDeposit) + ' KRW more into a pension / IRP'
              + (effDeposit < deposit ? ' to reach the cap (' + fmt(deposit) + ' KRW is the legal room)' : ''),
          desc: (L
            ? '올해 납입 <b>' + fmt(base.pension.total) + '원</b>, 900만원 한도 중 <b>' + fmt(roomPension) + '원</b>이 남았습니다. 적용 공제율 <b>' + pct(pensionRateWithLocal) + '%</b>(지방소득세 포함). 12월 31일 입금분까지 2026년 귀속에 반영됩니다.'
            : 'Paid so far <b>' + fmt(base.pension.total) + ' KRW</b>; <b>' + fmt(roomPension) + ' KRW</b> of the 9,000,000 limit is left. Credit rate <b>' + pct(pensionRateWithLocal) + '%</b> incl. local tax. Deposits by Dec 31 count for 2026.') + pensionCapNote,
          why: L
            ? '소득세법 제59조의3. 연금저축 600만원, IRP·DC 추가납입과 합쳐 900만원까지 세액공제. 중도해지하면 받은 공제액에 기타소득세 16.5%가 붙으니 3년 이상 묶어둘 돈으로 넣으세요.'
            : 'Income Tax Act §59-3. 6M KRW in pension savings, 9M KRW combined with IRP/DC. Early withdrawal is taxed at 16.5% on the credited amount.',
          tags: [
            { text: L ? '12.31 마감' : 'Dec 31 deadline', tone: 'hot' },
            { text: L ? '공제율 ' + pct(pensionRateWithLocal) + '% (결정세액 한도 내)' : pct(pensionRateWithLocal) + '% credit (up to tax owed)', tone: 'gold' }
          ]
        });
      }
    } else {
      items.push({
        key: 'pension', amount: 0, short: L ? '연금저축·IRP' : 'Pension / IRP',
        variant: 'full',
        title: L ? '연금계좌 900만원 한도를 모두 채웠습니다' : 'Pension limit fully used',
        desc: L ? '올해 납입 ' + fmt(base.pension.total) + '원으로 한도를 다 채웠습니다. 추가 납입은 세액공제가 되지 않습니다.' : 'You have filled the 9,000,000 KRW limit for this year.',
        why: L ? '소득세법 제59조의3.' : 'Income Tax Act §59-3.',
        tags: [{ text: L ? '완료' : 'Done', tone: 'gold' }]
      });
    }

    /* 3. 카드 */
    if (card.gap > 0 && g > 0) {
      var shiftRate = (RULES.card.debit - RULES.card.credit) * base.taxableBaseRate * (1 + RULES.localTax);
      items.push({
        key: 'card', amount: 0, short: L ? '카드 공제' : 'Card deduction',
        variant: 'gap',
        title: L ? '카드 25% 문턱까지 ' + fmt(card.gap) + '원 — 결제 수단만 점검' : fmt(card.gap) + ' KRW short of the 25% threshold — check payment methods',
        desc: L
          ? '총급여의 25%(<b>' + fmt(card.threshold) + '원</b>)를 넘는 사용액부터 공제됩니다. 지금까지 <b>' + fmt(card.used) + '원</b> 사용. <b>문턱을 채우려고 소비를 늘리면 남는 게 없습니다.</b> 대신 앞으로 쓸 돈을 체크카드·현금영수증으로 바꾸면 결제액의 30%(신용카드 15%)가 소득공제되어, <b>결제 100만원당 약 ' + fmt(1000000 * shiftRate) + '원</b>이 줄어듭니다.'
          : 'Only spending above 25% of gross salary (<b>' + fmt(card.threshold) + ' KRW</b>) counts. You have used <b>' + fmt(card.used) + ' KRW</b>. Do not spend more just to cross it — switch the payments you already make to debit cards (30% vs 15%): about <b>' + fmt(1000000 * shiftRate) + ' KRW per 1,000,000 KRW</b> paid.',
        why: L
          ? '조세특례제한법 제126조의2. 신용카드 15%, 체크카드·현금영수증 30%, 전통시장·대중교통 40%. 문턱(총급여 25%)을 딱 맞춰 넘기면 초과분이 0원이라 공제액도 0원입니다.'
          : 'Special Tax Treatment Control Act §126-2. Credit 15%, debit/cash 30%, markets & transit 40%. Crossing the 25% line exactly gives zero excess, so zero deduction.',
        tags: [
          { text: L ? '소비 늘리지 않기' : 'No extra spending', tone: '' },
          { text: L ? '12.31 확정' : 'Dec 31 cutoff', tone: 'hot' }
        ]
      });
    } else {
      var atThreshold = card.gap === 0 && card.deduction === 0;
      items.push({
        key: 'card', amount: 0, short: L ? '카드 공제' : 'Card deduction',
        title: atThreshold
          ? (L ? '카드 사용액이 문턱(25%)에 겨우 닿았습니다 — 초과분이 없어 공제는 0원' : 'Card spend only reaches the 25% threshold — no excess, so no deduction')
          : (L ? '카드 문턱은 이미 넘었습니다 — 결제 수단만 점검' : 'Card threshold already reached — check payment methods'),
        desc: L
          ? (atThreshold
            ? '총급여의 25%(<b>' + fmt(card.threshold) + '원</b>)를 넘는 금액부터 공제되므로, 딱 25%면 공제액이 0원입니다. 남은 결제는 체크카드·현금영수증(30%)이나 전통시장·대중교통(40%)으로 쓰세요.'
            : '공제 예상액 <b>' + fmt(card.deduction) + '원</b> (기본한도 ' + fmt(card.baseLimit) + '원). 남은 결제는 체크카드·현금영수증(30%), 전통시장·대중교통(40%)으로 쓰는 편이 유리합니다.')
          : 'Estimated deduction <b>' + fmt(card.deduction) + ' KRW</b> (base limit ' + fmt(card.baseLimit) + ' KRW).',
        why: L ? '조세특례제한법 제126조의2.' : 'Special Tax Treatment Control Act §126-2.',
        tags: [{ text: L ? '완료' : 'Done', tone: 'gold' }]
      });
    }

    /* 4. 자녀세액공제 */
    var eligibleKids = Math.min(s.childEligible, s.children);
    if (eligibleKids > 0) {
      var childAmt = RULES.childCredit(eligibleKids);
      items.push({
        key: 'child', amount: childAmt > 0 ? won(Math.min(childAmt, base.roomBeforePension) * (1 + RULES.localTax)) : 0,
        short: L ? '자녀세액공제' : 'Child credit',
        title: L ? '자녀세액공제 ' + fmt(childAmt) + '원 — 신고서에 자녀 올렸는지 확인' : 'Child credit ' + fmt(childAmt) + ' KRW — make sure the child is on your form',
        desc: L
          ? '자녀 <b>' + eligibleKids + '명</b> 기준. 1명 25만원, 2명 55만원, 3명부터 2명 초과 1명당 40만원 추가. 회사에 자녀를 신고하지 않았다면 이번 정산에서 꼭 올리세요.'
          : 'For <b>' + eligibleKids + '</b> eligible child(ren): 250k / 550k / +400k each beyond two.',
        why: L
          ? '소득세법 제59조의2. 2026년 귀속부터 만 9세 이상(2016년생 이전)이 대상이고, 2017년생은 2029년 귀속까지 제외됩니다.'
          : 'Income Tax Act §59-2. For 2026 the child must be 9 or older (born 2016 or earlier).',
        tags: [{ text: L ? '체크 한 번' : 'One checkbox', tone: '' }]
      });
    }

    /* 5. 의료비 */
    if (s.medical > 0) {
      var medC = medicalCredit(s);
      items.push({
        key: 'medical', amount: medSaving, short: L ? '의료비' : 'Medical',
        title: L ? '의료비 ' + fmt(medC) + '원 — 영수증 새는 곳 확인' : 'Medical credit ' + fmt(medC) + ' KRW — find missing receipts',
        desc: L
          ? '총급여의 3%(<b>' + fmt(g * RULES.medical.floorRate) + '원</b>)를 넘는 지출의 15%. 간소화에 잘 안 잡히는 <b>안경·콘택트렌즈(1인 50만원), 산후조리원, 보청기</b>는 카드 영수증을 직접 챙기세요.'
          : '15% of medical spending above 3% of gross salary. Glasses/contacts, hearing aids and postnatal care often miss the pre-filled data.',
        why: L ? '소득세법 제59조의4. 실손보험으로 돌려받은 금액은 빼고 계산해야 합니다.' : 'Income Tax Act §59-4. Subtract insurance reimbursements.',
        tags: [{ text: L ? '영수증' : 'Receipts', tone: '' }]
      });
    }

    /* 6. 기부금 */
    if (s.donation > 0 || s.hometown > 0) {
      var donC = donationCredit(s);
      items.push({
        key: 'donation', amount: donSaving, short: L ? '기부금' : 'Donations',
        title: L ? '기부금 세액공제 ' + fmt(donC) + '원' : 'Donation credit ' + fmt(donC) + ' KRW',
        desc: L
          ? (s.hometown > 0
            ? '고향사랑기부금은 <b>10만원 이하 100/110(약 90.9%)</b>, 10만원 초과~200만원 40%, 200만원 초과분 15%로 공제됩니다. 12월 31일까지 기부해야 올해 공제됩니다.'
            : '일반 기부금은 15%(1,000만원 초과분 30%). 영수증이 간소화에 늦게 올라오는 경우가 있어 직접 확인하세요.')
          : 'Hometown donations: 100/110 (about 90.9%) on the first 100k KRW, 40% from 100k to 2M, 15% above 2M. Other donations 15% (30% above 10M).',
        why: L ? '조세특례제한법 제58조, 소득세법 제59조의4.' : 'Special Tax Treatment Control Act §58.',
        tags: [{ text: L ? '12.31 마감' : 'Dec 31', tone: 'hot' }]
      });
    }

    /* 7. 무료 확인 항목 */
    items.push({
      key: 'dependents', amount: 0, short: L ? '부양가족' : 'Dependents',
      title: L ? '부양가족 중복·누락 점검' : 'Check dependents for gaps and duplicates',
      desc: L
        ? '부모님·배우자 기본공제는 <b>한 사람만</b> 받을 수 있습니다. 형제 중 이미 올린 사람이 있는지, 70세 이상(1명당 100만원)·장애인(1명당 200만원) 추가공제가 빠지지 않았는지 확인하세요.'
        : 'Each dependent can be claimed once. Check the age-70 (+1M) and disability (+2M) add-ons.',
      why: L ? '소득세법 제50조·제51조.' : 'Income Tax Act §50-51.',
      tags: [{ text: L ? '확인' : 'Check', tone: '' }]
    });
    items.push({
      key: 'cheongyak', amount: 0, short: L ? '청약저축' : 'Subscription',
      title: L ? '주택청약저축 무주택확인서 (2월 말까지)' : 'Housing subscription proof (by end of Feb)',
      desc: L
        ? '청약저축 납입액의 40%(연 300만원 한도)가 소득공제됩니다. 다음 연도 2월 말까지 저축기관에 무주택확인서를 내야 합니다.'
        : '40% of subscription savings (up to 3M KRW) is deductible — submit proof to the bank by end of February.',
      why: L ? '조세특례제한법 제87조.' : 'Special Tax Treatment Control Act §87.',
      tags: [{ text: L ? '2.28' : 'Feb 28', tone: '' }]
    });
    if (s.children > 0 && s.childEligible < s.children) {
      items.push({
        key: 'born2017', amount: 0, short: L ? '자녀 나이' : 'Child age',
        title: L ? '2017년생 자녀는 자녀세액공제 대상이 아닙니다' : 'A child born in 2017 gets no child credit',
        desc: L
          ? '2026년 귀속부터 만 9세 이상이 대상인데, 2017년생은 부칙에 따라 2029년 귀속까지 제외됩니다. 기본공제(1명당 150만원)는 그대로 받습니다.'
          : 'For 2026 the credit starts at age 9, but children born in 2017 are excluded until 2029. The 1.5M basic deduction still applies.',
        why: L ? '소득세법 부칙(제21548호) 제2조.' : 'Income Tax Act, Addenda (Act No. 21548) §2.',
        tags: [{ text: L ? '주의' : 'Note', tone: '' }]
      });
    }

    items.forEach(function (it) {
      it.checked = !!dismissed[it.key];
      it.steps = (STEPS[LANG] || {})[it.key + (it.variant ? '-' + it.variant : '')] || null;
    });
    items.sort(function (a, b) { return b.amount - a.amount; });
    return { base: base, card: card, items: items };
  }

  /* ---------- 렌더 ---------- */
  function render() {
    var s = state();
    var built = buildItems(s);
    var base = built.base;
    var items = built.items;

    var badge = document.getElementById('sampleBadge');
    if (badge) {
      var isSample = s.gross === 48000000 && s.rent === 8400000 && s.cardCredit === 14500000 && s.pensionSavings === 2400000;
      badge.textContent = isSample ? '예시 기준 (총급여 4,800만원)' : '내 입력 기준 계산';
      badge.classList.toggle('is-user', !isSample);
    }

    var total = items.reduce(function (sum, it) { return sum + (it.checked ? 0 : it.amount); }, 0);
    var totalEl = document.getElementById('totalSaving');
    if (totalEl) {
      totalEl.innerHTML = fmt(won(total)) + '<span>' + T.won + '</span>';
      totalEl.classList.remove('bump');
      void totalEl.offsetWidth;
      totalEl.classList.add('bump');
    }

    var setText = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
    setText('estTax', fmt(base.decision) + (LANG === 'ko' ? '원' : ' KRW'));
    setText('creditRoom', fmt(base.roomBeforePension) + (LANG === 'ko' ? '원' : ' KRW'));
    setText('pensionRoom', fmt(Math.max(0, 9000000 - base.pension.total)) + (LANG === 'ko' ? '원' : ' KRW'));
    setText('cardGap', !s.gross ? '—' : built.card.gap > 0
      ? fmt(built.card.gap) + (LANG === 'ko' ? '원 남음' : ' KRW left')
      : T.cardPassed);

    var statusEl = document.getElementById('statusMsg');
    if (statusEl) {
      var live = items.filter(function (i) { return !i.checked && i.amount > 0; });
      var msg;
      if (!s.gross) msg = T.statusNone;
      else if (live.length === 0) msg = base.roomBeforePension <= 0 ? T.statusCap(fmt(base.decision)) : T.statusMax;
      else if (base.roomBeforePension <= 0) msg = T.statusCap(fmt(base.decision));
      else {
        var first = live[0], second = live[1];
        if (LANG === 'ko') {
          msg = '가장 큰 항목은 <b>' + first.short + '</b> ' + fmt(first.amount) + '원';
          msg += second ? ', 다음은 <b>' + second.short + '</b> ' + fmt(second.amount) + '원입니다.' : '입니다.';
          if (first.key === 'pension') msg = T.statusPension(fmt(first.deposit), fmt(first.amount));
        } else {
          msg = 'Biggest: <b>' + first.short + '</b> ' + fmt(first.amount) + ' KRW';
          msg += second ? ', then <b>' + second.short + '</b> ' + fmt(second.amount) + ' KRW.' : '.';
          if (first.key === 'pension') msg = T.statusPension(fmt(first.deposit), fmt(first.amount));
        }
      }
      statusEl.innerHTML = msg;
    }

    renderActions(items);
    renderBars(items);
    document.querySelectorAll('[data-dday]').forEach(paintDday);
  }

  function renderActions(items) {
    var list = document.getElementById('actionList');
    if (!list) return;
    list.innerHTML = '';
    items.forEach(function (it, i) {
      var el = document.createElement('article');
      el.className = 'action' + (i === 0 && it.amount > 0 ? ' top' : '') + (it.amount === 0 ? ' zero' : '');
      var tags = (it.tags || []).map(function (t) {
        return '<span class="tag ' + (t.tone || '') + '">' + t.text + '</span>';
      }).join('');
      el.innerHTML =
        '<div class="rank">' + (it.amount > 0 ? 'TOP ' + (i + 1) : (LANG === 'ko' ? '확인' : 'CHK')) + '</div>' +
        '<div class="a-body">' +
          '<h3>' + it.title + '</h3>' +
          '<div class="a-tags">' + tags + '</div>' +
          '<p class="a-desc">' + it.desc + '</p>' +
          '<details class="a-why"><summary>' + (LANG === 'ko' ? '근거 및 따라하기' : 'Basis & how to') + '</summary>' +
            '<p>' + it.why + '</p>' +
            (it.steps && it.steps.length
              ? '<p class="why-label">' + (LANG === 'ko' ? '오늘 할 일' : 'DO THIS') + '</p>' +
                '<ol class="how">' + it.steps.map(function (st) { return '<li>' + st + '</li>'; }).join('') + '</ol>'
              : '') +
          '</details>' +
        '</div>' +
        '<div class="a-amount">' +
          (it.amount > 0
            ? '<b>' + fmt(it.amount) + (LANG === 'ko' ? '원' : ' KRW') + '</b><span>' + T.local + '</span>'
            : '<b style="color:var(--muted-2)">—</b><span>' + (LANG === 'ko' ? '확인 항목' : 'Check') + '</span>') +
          (it.amount > 0 ? '<label class="check" style="justify-content:flex-end;margin-top:8px"><input type="checkbox" data-item="' + it.key + '"' + (it.checked ? ' checked' : '') + '> <span style="font-size:11px">' + T.checked + '</span></label>' : '') +
        '</div>';
      list.appendChild(el);
    });
    list.querySelectorAll('input[data-item]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        dismissed[cb.getAttribute('data-item')] = cb.checked;
        render();
      });
    });
  }

  function renderBars(items) {
    var box = document.getElementById('barList');
    if (!box) return;
    var shown = items.filter(function (i) { return i.amount > 0; });
    if (!shown.length) {
      box.innerHTML = '<p style="color:var(--muted);font-size:13px">' +
        (LANG === 'ko' ? '입력값을 넣으면 항목별 절세액이 표시됩니다.' : 'Enter your details to see the breakdown.') + '</p>';
      return;
    }
    var max = Math.max.apply(null, shown.map(function (i) { return i.amount; }));
    box.innerHTML = shown.map(function (it) {
      return '<div class="bar-row' + (it.checked ? ' dim' : '') + '">' +
        '<span class="bar-label">' + (it.short || it.title) + '</span>' +
        '<span class="bar-track"><span class="bar-fill" style="width:' + Math.max(3, (it.amount / max) * 100) + '%"></span></span>' +
        '<span class="bar-val">' + (it.checked ? '0' : fmt(it.amount)) + (LANG === 'ko' ? '원' : '') + '</span>' +
        '</div>';
    }).join('');
  }

  function paintDday(el) {
    var target = el.getAttribute('data-dday');
    var kst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    var days = Math.round((Date.parse(target) - Date.parse(kst)) / 86400000);
    if (days > 0) el.textContent = T.ddayLeft(days);
    else if (days === 0) el.textContent = T.ddayToday;
    else el.textContent = T.ddayPast;
  }

  /* ---------- 입력 처리 ---------- */
  function moneyFormat(el) {
    var v = el.value.replace(/[^\d]/g, '');
    el.value = v ? parseInt(v, 10).toLocaleString('ko-KR') : '';
  }

  function syncRentField() {
    var housing = document.getElementById('housing');
    var field = document.getElementById('rentField');
    if (field) field.style.display = housing.value === 'rent' ? '' : 'none';
  }

  function bind() {
    document.querySelectorAll('input[data-money]').forEach(function (el) {
      el.addEventListener('input', function () { moneyFormat(el); render(); });
      moneyFormat(el);
    });
    document.querySelectorAll('select,input[type=checkbox]').forEach(function (el) {
      el.addEventListener('change', function () { syncRentField(); render(); });
    });
    document.querySelectorAll('[data-gross]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var g = document.getElementById('gross');
        g.value = parseInt(btn.getAttribute('data-gross'), 10).toLocaleString('ko-KR');
        document.querySelectorAll('[data-gross]').forEach(function (b) { b.removeAttribute('aria-pressed'); });
        btn.setAttribute('aria-pressed', 'true');
        render();
      });
    });

    var sample = document.getElementById('btnSample');
    if (sample) sample.addEventListener('click', function () {
      var vals = {
        gross: 48000000, dependents: '0', children: '0', childEligible: '0',
        housing: 'rent', rent: 8400000, cardCredit: 14000000, cardDebit: 5000000,
        cardMarket: 0, cardCulture: 0, pensionSavings: 2400000, pensionIrp: 0,
        donation: 0, hometown: 0, medical: 0
      };
      Object.keys(vals).forEach(function (k) {
        var el = document.getElementById(k);
        if (!el) return;
        if (el.type === 'text') el.value = parseInt(vals[k], 10).toLocaleString('ko-KR');
        else el.value = String(vals[k]);
      });
      document.getElementById('spouse').checked = false;
      document.getElementById('noHome').checked = true;
      dismissed = {};
      syncRentField();
      render();
    });

    var reset = document.getElementById('btnReset');
    if (reset) reset.addEventListener('click', function () {
      document.getElementById('calcForm').reset();
      dismissed = {};
      document.querySelectorAll('input[data-money]').forEach(moneyFormat);
      syncRentField();
      render();
    });

    var share = document.getElementById('btnShare');
    if (share) share.addEventListener('click', function () {
      var url = location.origin + location.pathname;
      var done = function () {
        var old = share.textContent;
        share.textContent = T.copyOk;
        setTimeout(function () { share.textContent = old; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { window.prompt(T.copyFail, url); });
      } else { window.prompt(T.copyFail, url); }
    });

    var print = document.getElementById('btnPrint');
    if (print) print.addEventListener('click', function () { window.print(); });

    /* ---------- 1초 딸깍 자동 채움 (평균 통계 + 홈택스 PDF) ---------- */
    var qfStatus = document.getElementById('qfStatus');
    var pdfPwBox = document.getElementById('pdfPwBox');
    var pdfPwInput = document.getElementById('pdfPwInput');
    var pdfPwBtn = document.getElementById('pdfPwBtn');
    var pendingPdfData = null;

    function setQfStatus(kind, msg) {
      if (!qfStatus) return;
      qfStatus.className = 'qf-status' + (kind ? ' is-' + kind : '');
      qfStatus.textContent = msg || '';
    }

    var avgBtn = document.getElementById('btnAvgFill');
    if (avgBtn) avgBtn.addEventListener('click', function () {
      var g = num('gross');
      if (!g || g < 10000000) {
        g = 48000000;
        var gEl = document.getElementById('gross');
        if (gEl) gEl.value = g.toLocaleString(LOCALE);
      }
      var avgMap = {
        cardCredit: Math.round((g * 0.28) / 100000) * 100000,
        cardDebit: Math.round((g * 0.10) / 100000) * 100000,
        cardMarket: Math.round((g * 0.015) / 100000) * 100000,
        cardCulture: g <= 70000000 ? Math.round((g * 0.01) / 100000) * 100000 : 0,
        pensionSavings: g >= 40000000 ? 2400000 : 1200000,
        pensionIrp: g >= 60000000 ? 1200000 : 0,
        medical: Math.round((g * 0.035) / 100000) * 100000,
        hometown: 100000,
        donation: 0
      };
      Object.keys(avgMap).forEach(function (k) {
        var el = document.getElementById(k);
        if (el) el.value = avgMap[k].toLocaleString(LOCALE);
      });
      if (pdfPwBox) pdfPwBox.classList.remove('is-open');
      render();
      setQfStatus('ok', LANG === 'en'
        ? 'Filled with national average spending for ' + g.toLocaleString('en-US') + ' KRW salary. Adjust any field to match yours!'
        : '총급여 ' + (g / 10000).toLocaleString('ko-KR') + '만 원 직장인의 국세청 평균 통계로 채웠습니다. 실제 내 금액에 맞게 살짝만 수정해 보세요!');
    });

    function extractAmountFromChunk(chunk) {
      if (!chunk) return 0;
      var cleaned = chunk.replace(/\d{4}[-./]\d{1,2}[-./]\d{1,2}/g, ' ').replace(/\d{6}-\d{7}/g, ' ');
      var matches = cleaned.match(/\b\d{1,3}(?:,\d{3})+\b|\b\d{5,9}\b/g);
      if (!matches) return 0;
      for (var i = 0; i < matches.length; i++) {
        var n = parseInt(matches[i].replace(/,/g, ''), 10);
        if (n >= 1000 && n <= 500000000 && !(n >= 2015 && n <= 2035)) {
          return n;
        }
      }
      return 0;
    }

    function findKeywordAmount(text, regexList) {
      for (var i = 0; i < regexList.length; i++) {
        var re = regexList[i];
        var m = re.exec(text);
        if (m) {
          var slice = text.slice(m.index, m.index + 160);
          var amt = extractAmountFromChunk(slice);
          if (amt > 0) return amt;
        }
      }
      return 0;
    }

    function parseHometaxText(fullText) {
      var text = fullText.replace(/\s+/g, ' ');
      var found = {};
      var labels = [];

      var grossAmt = findKeywordAmount(text, [/총급여(?:\s*액)?/]);
      if (grossAmt >= 10000000) { found.gross = grossAmt; labels.push(LANG === 'en' ? 'Gross' : '총급여'); }

      var creditAmt = findKeywordAmount(text, [/신용카드(?:\s*\(?\s*일반\s*\)?)?(?:\s*사용액|\s*합계)?/]);
      if (creditAmt > 0) { found.cardCredit = creditAmt; labels.push(LANG === 'en' ? 'Credit' : '신용카드'); }

      var debitAmt = findKeywordAmount(text, [/직불[·ㆍ\s]*선불카드(?:\s*등)?/, /체크카드/]);
      var cashAmt = findKeywordAmount(text, [/현금영수증/]);
      if (debitAmt + cashAmt > 0) { found.cardDebit = debitAmt + cashAmt; labels.push(LANG === 'en' ? 'Debit/Cash' : '체크·현금'); }

      var marketAmt = findKeywordAmount(text, [/전통시장/]);
      var transitAmt = findKeywordAmount(text, [/대중교통/]);
      if (marketAmt + transitAmt > 0) { found.cardMarket = marketAmt + transitAmt; labels.push(LANG === 'en' ? 'Market/Transit' : '전통시장·교통'); }

      var cultureAmt = findKeywordAmount(text, [/도서[·ㆍ\s]*공연/, /문화비/]);
      if (cultureAmt > 0) { found.cardCulture = cultureAmt; labels.push(LANG === 'en' ? 'Culture' : '도서·공연'); }

      var pensionSav = findKeywordAmount(text, [/연금저축/]);
      if (pensionSav > 0) { found.pensionSavings = pensionSav; labels.push(LANG === 'en' ? 'Pension' : '연금저축'); }

      var irpAmt = findKeywordAmount(text, [/개인형\s*퇴직연금/, /퇴직연금/, /IRP/i]);
      if (irpAmt > 0) { found.pensionIrp = irpAmt; labels.push('IRP'); }

      var medAmt = findKeywordAmount(text, [/의료비(?:\s*세액공제|\s*납입금액|\s*합계)?/]);
      if (medAmt > 0) { found.medical = medAmt; labels.push(LANG === 'en' ? 'Medical' : '의료비'); }

      var homeAmt = findKeywordAmount(text, [/고향사랑\s*기부금/]);
      if (homeAmt > 0) { found.hometown = homeAmt; labels.push(LANG === 'en' ? 'Hometown' : '고향사랑'); }

      var donAmt = findKeywordAmount(text, [/(?:법정|지정|일반)?\s*기부금(?:\s*합계|\s*금액)?/]);
      if (donAmt > 0 && donAmt !== homeAmt) { found.donation = donAmt; labels.push(LANG === 'en' ? 'Donation' : '기부금'); }

      var rentAmt = findKeywordAmount(text, [/월세액(?:\s*세액공제)?/]);
      if (rentAmt > 0) {
        found.rent = rentAmt;
        var hEl = document.getElementById('housing');
        if (hEl) hEl.value = 'rent';
        labels.push(LANG === 'en' ? 'Rent' : '월세');
      }

      return { found: found, labels: labels };
    }

    function processPdfBuffer(arrayBuffer, password) {
      if (!window.pdfjsLib) {
        setQfStatus('err', LANG === 'en' ? 'PDF engine failed to load. Please refresh.' : 'PDF 분석 엔진을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
        return;
      }
      var isEn = location.pathname.indexOf('/en') !== -1;
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = (isEn ? '../' : '') + 'assets/vendor/pdf.worker.min.js';

      setQfStatus('info', LANG === 'en' ? 'Reading PDF in your browser…' : '브라우저에서 PDF를 읽고 있습니다… (외부 전송 없음)');
      var opts = { data: arrayBuffer.slice(0) };
      if (password) opts.password = password;

      window.pdfjsLib.getDocument(opts).promise.then(function (pdf) {
        if (pdfPwBox) pdfPwBox.classList.remove('is-open');
        var pages = [];
        for (var p = 1; p <= pdf.numPages; p++) {
          pages.push(pdf.getPage(p).then(function (page) {
            return page.getTextContent().then(function (tc) {
              return tc.items.map(function (it) { return it.str; }).join(' ');
            });
          }));
        }
        return Promise.all(pages);
      }).then(function (pageTexts) {
        if (!pageTexts) return;
        var fullText = pageTexts.join('\n');
        var parsed = parseHometaxText(fullText);
        if (parsed.labels.length === 0) {
          setQfStatus('err', LANG === 'en'
            ? 'No tax deduction numbers found in this PDF. Try the Hometax Simplified PDF or use "Fill with Salary Average".'
            : 'PDF에서 연말정산 항목 숫자를 찾지 못했습니다. 홈택스 [연말정산 간소화 PDF]가 맞는지 확인하거나 오른쪽 [내 연봉 평균으로 채우기]를 써 보세요!');
          return;
        }
        Object.keys(parsed.found).forEach(function (k) {
          var el = document.getElementById(k);
          if (el) el.value = parsed.found[k].toLocaleString(LOCALE);
        });
        syncRentField();
        render();
        setQfStatus('ok', LANG === 'en'
          ? 'Auto-filled from PDF (' + parsed.labels.join(', ') + ')!'
          : 'PDF에서 [' + parsed.labels.join(', ') + '] 항목을 자동으로 찾아 채웠습니다!');
      }).catch(function (err) {
        if (err && (err.name === 'PasswordException' || (err.message && err.message.indexOf('password') !== -1))) {
          if (pdfPwBox) {
            pdfPwBox.classList.add('is-open');
            if (pdfPwInput) { pdfPwInput.value = ''; pdfPwInput.focus(); }
          }
          setQfStatus('info', LANG === 'en'
            ? 'This PDF is locked. Enter password (usually birth date YYMMDD).'
            : '암호가 걸린 홈택스 PDF입니다. 아래에 생년월일 6자리를 입력해 주세요.');
        } else {
          setQfStatus('err', LANG === 'en'
            ? 'Could not read this PDF file. Please check the file or use Salary Average.'
            : 'PDF 파일을 읽는 중 오류가 발생했습니다. 파일 형식을 확인해 주세요.');
        }
      });
    }

    function handlePdfFile(file) {
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function (ev) {
        pendingPdfData = ev.target.result;
        processPdfBuffer(pendingPdfData, '');
      };
      reader.readAsArrayBuffer(file);
    }

    var pdfInput = document.getElementById('pdfUploadInput');
    if (pdfInput) pdfInput.addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) {
        handlePdfFile(e.target.files[0]);
        e.target.value = '';
      }
    });

    var pdfDropZone = document.getElementById('pdfDropZone');
    if (pdfDropZone) {
      pdfDropZone.addEventListener('dragover', function (e) { e.preventDefault(); pdfDropZone.classList.add('dragover'); });
      pdfDropZone.addEventListener('dragleave', function () { pdfDropZone.classList.remove('dragover'); });
      pdfDropZone.addEventListener('drop', function (e) {
        e.preventDefault();
        pdfDropZone.classList.remove('dragover');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
          handlePdfFile(e.dataTransfer.files[0]);
        }
      });
    }

    if (pdfPwBtn) pdfPwBtn.addEventListener('click', function () {
      if (pendingPdfData && pdfPwInput) processPdfBuffer(pendingPdfData, pdfPwInput.value.trim());
    });
    if (pdfPwInput) pdfPwInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (pendingPdfData) processPdfBuffer(pendingPdfData, pdfPwInput.value.trim());
      }
    });

    loadFromQuery();
  }

  function loadFromQuery() {
    if (!location.search) return;
    var p = new URLSearchParams(location.search);
    if (!p.has('gross')) return;
    Object.keys(state()).forEach(function (k) {
      if (!p.has(k)) return;
      var el = document.getElementById(k);
      if (!el) return;
      var raw = p.get(k);
      if (el.type === 'checkbox') el.checked = raw === '1';
      else if (el.type === 'text') el.value = parseInt(raw, 10).toLocaleString('ko-KR');
      else el.value = raw;
    });
    syncRentField();
  }

  var booted = false;
  function boot() { if (booted) return; booted = true; bind(); render(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
