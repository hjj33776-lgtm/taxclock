# 환급시계 (TAXCLOCK) — MVP

2026년 귀속 연말정산에서 **12월 31일 전에 아낄 수 있는 세금**을 원 단위로 계산하는 정적 웹앱.
한국어(`/index.html`)와 영어(`/en/index.html`) 두 버전이 같은 엔진을 공유합니다.

- 의존성 0 (프레임워크·CDN·외부 API·폰트 파일 없음)
- 입력값은 브라우저 밖으로 나가지 않음 (서버·쿠키·localStorage 저장 없음)
- 모바일 320px까지 대응, 인쇄/PDF 스타일 포함
- **초보자 안내 내장**: 입력칸마다 `어디서 확인하나요?`(`details.where`, 6곳)와 액션 카드의 `근거 및 따라하기`(app.js `STEPS`, 아이템별 3~5단계)로 "어디서 보고 어디를 누르는지"를 순서대로 설명합니다. 안내 링크는 홈택스·정부24·고향사랑e음으로만 나가고(리소스 의존 아님), 값은 여전히 서버로 보내지 않습니다.

## 파일 구조

```
mvp/
├─ index.html            한국어 랜딩 + 계산기
├─ en/index.html         영어 랜딩 + 계산기
└─ assets/
   ├─ app.js             계산 엔진 + 렌더링 + 다국어 문구
   ├─ styles.css         디자인 + 반응형 + 인쇄 스타일
   └─ ...                (없음: 외부 리소스 미사용)
robots.txt
sitemap.xml
```

## 배포 방법

### A. pickteller.com 하위 경로 (권장)
1. 워드프레스 관리자 → 미디어/파일 관리자 또는 FTP로 `/wp-content/` 밖에 `taxclock/` 폴더 생성
2. `mvp/` 안의 파일 전체를 `taxclock/`에 업로드
3. 주소: `https://pickteller.com/taxclock/` (영어: `/taxclock/en/`)
4. 워드프레스에서 페이지를 만들 때는 "전체 폭" 템플릿 + iframe(`/taxclock/`) 사용

### B. GitHub Pages (현재 배포 방식)
- 저장소: `hjj33776-lgtm/taxclock` (public)
- 주소: `https://tax.pickteller.com/` · 영어 `https://tax.pickteller.com/en/` (커스텀 도메인, 저장소 루트 `CNAME` 파일)
- 설정: Settings → Pages → Source `Deploy from a branch` → `main` / `(root)`
- 이 폴더가 그대로 저장소 루트가 됩니다. `.nojekyll` 포함(빌드 없이 정적 파일 그대로 서빙).
- 모든 자산 참조가 상대 경로(`assets/…`, `../assets/…`)라 하위 경로 배포에서도 동작합니다.
- 커스텀 도메인(`tax.pickteller.com`)을 쓰므로 `robots.txt`·`sitemap.xml`이 도메인 루트(`/robots.txt`, `/sitemap.xml`)에서 바로 서빙됩니다. DNS는 카페24에서 `tax` 서브도메인 CNAME → `hjj33776-lgtm.github.io`로 연결되어 있습니다. 검색엔진 등록은 Search Console에 `https://tax.pickteller.com/sitemap.xml`을 제출하세요.

### C. Cloudflare Pages / Netlify
`mvp/` 폴더를 드래그&드롭. 빌드 명령 없음, 출력 디렉터리 루트.

도메인이 바뀌면 `sitemap.xml`·`robots.txt` 안의 URL과 `index.html`·`en/index.html`의 `canonical`·`og:url`을 함께 바꿉니다. (현재 값은 `https://tax.pickteller.com/` 로 치환 완료)

## 요율·한도 갱신 (매년/수시)

`assets/app.js` 상단의 `RULES` 객체만 고치면 됩니다.

```js
pension: { savingsCap: 6000000, totalCap: 9000000, threshold: 55000000, rateLow: 0.15, rateHigh: 0.12 }
card:    { thresholdRate: 0.25, credit: 0.15, debit: 0.30, market: 0.40, culture: 0.30, ... }
rent:    { grossCap: 80000000, threshold: 55000000, rateLow: 0.17, rateHigh: 0.15, cap: 10000000 }
...
```

- 기준 연도가 바뀌면 `RULES.year`, `index.html`의 "2026년 귀속" 문구, D-day(`data-dday`) 4곳을 수정합니다.
- 값의 출처는 `index.html` 하단 "계산 기준" 섹션에 함께 갱신합니다.

## 새 언어/국가 추가

1. `en/index.html`을 복사해 `de/index.html` 등으로 만들고 문구만 번역
2. `app.js`의 `LANG` 판별 로직은 `<html lang>` 의 `en` 접두사만 영어로 처리 → 새 언어는 `T` 객체에 추가
3. 국가별 요율이 다르면 `RULES`를 `rules/{국가}.js`로 분리하고 페이지에서 먼저 로드

## 검증 (개발 환경)

```bash
# 정적 서버로 열기
python3 -m http.server 8791

# 헤드리스 브라우저 검증 스크립트 (저장소 루트 기준)
python3 work/venture/test_mvp.py        # 렌더·스크린샷·상호작용
python3 work/venture/test_scenarios.py  # 6개 시나리오 수치 검증(NaN/한도 초과)
python3 work/venture/test_print.py      # 인쇄 PDF·320px 오버플로 확인
python3 work/venture/taxclock_static_check.py  # 현재 도메인 기준 구조·안내·SEO 정적 검증
```

테스트 결과: 콘솔 에러 0, 시나리오 전부 NaN 없음, 320px 가로 오버플로 0.

## 검색엔진 등록 상태 (2026-12-14)

- Google Search Console `https://tax.pickteller.com/` URL 접두어 속성 인증 완료 (저장소 루트 `google0a0da08af174e792.html`)
- `https://tax.pickteller.com/sitemap.xml` 제출 완료 (상태: 성공, 발견된 페이지 2)
- 두 URL(`/`, `/en/`) 색인 생성 요청 완료
- 같은 계정의 `sc-domain:pickteller.com` 도메인 속성은 DNS TXT 미인증 상태로 남아 있습니다.

## 면책

세무 자문이 아닙니다. 계산은 2026년 귀속 법령 값 기준의 추정치이며, 확정 금액은 홈택스 연말정산 미리보기와 회사 정산으로 확인해야 합니다.
