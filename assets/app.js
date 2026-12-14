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
    donation: { rate: 0.15, highRate: 0.30, highFrom: 10000000, hometownFirst: 200000, hometownRate: 0.40 },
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
    var cap = g <= 33000000 ? 740000 : g <= 70000000 ? 660000 : g <= 120000000 ? 500000 : 200000;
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

    var baseLimit = RULES.card.baseLimit(g) + Math.min(s.children, 2) * RULES.card.childBonus(g);
    var extraLimit = RULES.card.extraLimit(g);
    var deduction = Math.min(baseDeduction + extraDeduction, baseLimit + Math.min(extraDeduction, extraLimit));

    return {
      threshold: threshold, used: used, gap: Math.max(0, threshold - used),
      deduction: Math.max(0, deduction), baseLimit: baseLimit, extraLimit: extraLimit,
      passed: used > threshold
    };
  }

  function rentCredit(s) {
    if (s.housing !== 'rent' || !s.noHome) return 0;
    if (s.gross > RULES.rent.grossCap) return 0;
    var rate = s.gross <= RULES.rent.threshold ? RULES.rent.rateLow : RULES.rent.rateHigh;
    return Math.min(s.rent, RULES.rent.cap) * rate;
  }
  function medicalCredit(s) {
    return Math.max(0, s.medical - s.gross * RULES.medical.floorRate) * RULES.medical.rate;
  }
  function donationCredit(s) {
    var general = s.donation <= RULES.donation.highFrom
      ? s.donation * RULES.donation.rate
      : RULES.donation.highFrom * RULES.donation.rate + (s.donation - RULES.donation.highFrom) * RULES.donation.highRate;
    var home = Math.min(s.hometown, RULES.donation.hometownFirst) * RULES.donation.hometownRate
      + Math.max(0, s.hometown - RULES.donation.hometownFirst) * RULES.donation.rate;
    return general + home;
  }

  /* 총 결정세액 (국세). local=false */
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

    var taxableBase = Math.max(0, laborIncome - basicTotal - nationalPension - healthEmp - cardDeduction);
    var grossTax = taxOf(taxableBase);

    var childCredit = RULES.childCredit(Math.min(s.childEligible, s.children));
    var specialSum = (o.rentCredit !== undefined ? o.rentCredit : rentCredit(s))
      + (o.medicalCredit !== undefined ? o.medicalCredit : medicalCredit(s))
      + (o.donationCredit !== undefined ? o.donationCredit : donationCredit(s));
    var specialCredit = specialSum >= RULES.standardCredit ? specialSum : RULES.standardCredit;

    var pensionCredit = pension.total * pensionRate(g);

    var avail = grossTax;
    var earned = Math.min(earnedTaxCredit(grossTax, g), avail); avail -= earned;
    var child = Math.min(childCredit, avail); avail -= child;
    var special = Math.min(specialCredit, avail); avail -= special;
    var pen = Math.min(pensionCredit, avail); avail -= pen;

    return {
      taxableBase: taxableBase, taxableBaseRate: marginalRate(taxableBase),
      grossTax: grossTax, earned: earned, child: child, special: special, pension: pen,
      decision: Math.max(0, avail),
      roomBeforePension: Math.max(0, grossTax - earned - child - special),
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

  /* ---------- 상태 ---------- */
  function num(id) {
    var el = document.getElementById(id);
    if (!el) return 0;
    var v = String(el.value || '').replace(/[^\d]/g, '');
    return v ? parseInt(v, 10) : 0;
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
        items.push({
          key: 'rent', amount: rentSaving, short: L ? '월세 세액공제' : 'Rent credit',
          title: L ? '월세 세액공제 ' + fmt(rentC) + '원 챙기기' : 'Claim the rent tax credit: ' + fmt(rentC) + ' KRW',
          desc: L
            ? '연 월세 <b>' + fmt(Math.min(s.rent, RULES.rent.cap)) + '원</b> × <b>' + pct(rRate) + '%</b> (총급여 ' + (g <= RULES.rent.threshold ? '5,500만원 이하' : '8,000만원 이하') + ' 구간). 회사에 <b>임대차계약서 사본·계좌이체 내역</b>을 내야 반영됩니다.'
            : 'Annual rent <b>' + fmt(Math.min(s.rent, RULES.rent.cap)) + ' KRW</b> × <b>' + pct(rRate) + '%</b>. Submit the lease copy and bank transfer records to your employer.',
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
      items.push({
        key: 'pension', amount: pensionSaving, deposit: deposit, short: L ? '연금저축·IRP' : 'Pension / IRP',
        title: L ? '연금저축·IRP에 ' + fmt(deposit) + '원 더 넣기' : 'Put ' + fmt(deposit) + ' KRW more into a pension / IRP',
        desc: L
          ? '올해 납입 <b>' + fmt(base.pension.total) + '원</b>, 900만원 한도 중 <b>' + fmt(roomPension) + '원</b>이 남았습니다. 공제율 <b>' + pct(base.pensionRate * (1 + RULES.localTax)) + '%</b>(지방소득세 포함). 12월 31일 입금분까지 2026년 귀속에 반영됩니다.'
          : 'Paid so far <b>' + fmt(base.pension.total) + ' KRW</b>; <b>' + fmt(roomPension) + ' KRW</b> of the 9,000,000 limit is left. Credit rate <b>' + pct(base.pensionRate * (1 + RULES.localTax)) + '%</b> incl. local tax. Deposits by Dec 31 count for 2026.',
        why: L
          ? '소득세법 제59조의3. 연금저축 600만원, IRP·DC 추가납입과 합쳐 900만원까지 세액공제. 중도해지하면 받은 공제액에 기타소득세 16.5%가 붙으니 3년 이상 묶어둘 돈으로 넣으세요.'
          : 'Income Tax Act §59-3. 6M KRW in pension savings, 9M KRW combined with IRP/DC. Early withdrawal is taxed at 16.5% on the credited amount.',
        tags: [
          { text: L ? '12.31 마감' : 'Dec 31 deadline', tone: 'hot' },
          { text: L ? '넣은 돈의 ' + pct(base.pensionRate * (1 + RULES.localTax)) + '% 회수' : pct(base.pensionRate * (1 + RULES.localTax)) + '% back', tone: 'gold' }
        ]
      });
    } else {
      items.push({
        key: 'pension', amount: 0, short: L ? '연금저축·IRP' : 'Pension / IRP',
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
      items.push({
        key: 'card', amount: 0, short: L ? '카드 공제' : 'Card deduction',
        title: L ? '카드 문턱은 이미 넘었습니다 — 결제 수단만 점검' : 'Card threshold already reached — check payment methods',
        desc: L
          ? '공제 예상액 <b>' + fmt(card.deduction) + '원</b> (기본한도 ' + fmt(card.baseLimit) + '원). 남은 결제는 체크카드·현금영수증(30%), 전통시장·대중교통(40%)으로 쓰는 편이 유리합니다.'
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
            ? '고향사랑기부금은 <b>20만원까지 40%</b>, 그 위는 15%. 12월 31일까지 기부해야 올해 공제됩니다.'
            : '일반 기부금은 15%(1,000만원 초과분 30%). 영수증이 간소화에 늦게 올라오는 경우가 있어 직접 확인하세요.')
          : 'Hometown donations: 40% up to 200k KRW, 15% above. Other donations 15% (30% above 10M).',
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

    items.forEach(function (it) { it.checked = !!dismissed[it.key]; });
    items.sort(function (a, b) { return b.amount - a.amount; });
    return { base: base, card: card, items: items };
  }

  /* ---------- 렌더 ---------- */
  function render() {
    var s = state();
    var built = buildItems(s);
    var base = built.base;
    var items = built.items;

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
          '<details class="a-why"><summary>' + (LANG === 'ko' ? '근거 보기' : 'Basis') + '</summary><p>' + it.why + '</p></details>' +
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
      var s = state();
      var q = Object.keys(s).map(function (k) {
        var v = s[k];
        return k + '=' + encodeURIComponent(typeof v === 'boolean' ? (v ? 1 : 0) : v);
      }).join('&');
      var url = location.origin + location.pathname + '?' + q;
      var done = function () {
        var old = share.textContent;
        share.textContent = T.copyOk;
        setTimeout(function () { share.textContent = old; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { window.prompt(T.copyFail, url); });
      } else { window.prompt(T.copyFail, url); }
      try { history.replaceState(null, '', url); } catch (e) {}
    });

    var print = document.getElementById('btnPrint');
    if (print) print.addEventListener('click', function () { window.print(); });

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
