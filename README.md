# 이터널리턴 아이템 조합 시뮬레이터 (공개용)

누구나 접속해서 쓸 수 있는 버전이에요. **API 키는 공개되는 파일에 절대 들어가지 않아요.**

## 어떻게 키를 숨기나요

```
[GitHub Actions]  ── ER_API_KEY(비밀) ──▶  이터널 리턴 Open API
      │
      └─ 게임 데이터만 site/data/game.json 으로 저장
                         │
[방문자 브라우저]  ◀── site 폴더만 공개 (index.html + game.json, 키 없음)
```

- 키는 GitHub 저장소의 **Secret**에만 넣어요. Secret은 저장소를 공개해도 다른 사람이 볼 수 없어요.
- 업데이트 스크립트가 키로 API를 불러서 **게임 데이터만** 파일로 저장해요. 방문자는 그 파일만 받아요.
- 저장하기 전에 결과물에 키가 들어 있는지 검사해요. 들어 있으면 저장과 배포를 멈춰요.
- 공개되는 건 `site` 폴더뿐이에요.

## 폴더 구성

| 경로 | 내용 | 공개 |
|---|---|---|
| `site/index.html` | 시뮬레이터 페이지 | 공개 |
| `site/data/game.json` | 자동으로 만들어지는 게임 데이터 | 공개 |
| `config/abilities.json` | 아이템 능력표 (위키 초안 303개) | 저장소에만 |
| `config/prices.json` | 재료 가격 (생명의 나무 200 등) | 저장소에만 |
| `scripts/update-data.mjs` | 키로 데이터를 받는 스크립트 | 저장소에만 |
| `.github/workflows/update-data.yml` | 6시간마다 자동 실행 설정 | 저장소에만 |

## 처음 설정 (GitHub, 무료)

1. **저장소 만들기**: GitHub에서 `New repository`를 누르고 **Public**으로 만들어요. 무료 계정은 공개 저장소에서만 Pages를 쓸 수 있어요. 공개 저장소여도 Secret은 안 보여요.
2. **파일 올리기**: 이 폴더 안의 파일을 전부 올려요. 저장소 화면에서 `Add file → Upload files`로 폴더째 끌어다 놓으면 돼요. `.github` 폴더도 꼭 같이 올라가야 해요.
3. **API 키 넣기**: `Settings → Secrets and variables → Actions → New repository secret`
   - Name: `ER_API_KEY`
   - Secret: 내 API 키
4. **Pages 켜기**: `Settings → Pages → Build and deployment → Source`를 **GitHub Actions**로 바꿔요.
5. **첫 실행**: `Actions` 탭 → `게임 데이터 업데이트` → `Run workflow`. 1~2분 뒤 초록색 체크가 뜨면 끝이에요.
6. **주소**: `https://내아이디.github.io/저장소이름/` 으로 접속해요.

## 그 뒤로는

- **게임 패치**: 6시간마다 자동으로 확인해요. 바뀐 테이블만 다시 받고, 바뀐 게 없으면 API를 2번만 불러요.
- **재료 가격 바꾸기**: `config/prices.json`을 고쳐서 올리면 바로 반영돼요.
- **능력표 바꾸기**: 개인용 `ER-시뮬레이터.html`의 "데이터 준비" 탭 6번에서 능력을 채우고 **내보내기**를 눌러요. 받은 `item-skills.json` 내용을 `config/abilities.json`에 덮어써서 올리면 돼요.
- **페이지 새 버전**: 새 `index.html`을 받으면 `site/index.html`에 덮어써서 올려요.
- **바로 다시 받기**: `Actions → 게임 데이터 업데이트 → Run workflow`에서 "바뀐 게 없어도 전부 다시 받기"를 체크해요.

## 문제가 생기면

- **Actions가 빨간색**: 실행 기록을 눌러 "게임 데이터 받기" 단계의 마지막 줄을 확인해요.
  - `ER_API_KEY 환경변수가 비어 있어요` → 3번 Secret 이름이 정확히 `ER_API_KEY`인지 확인해요.
  - `HTTP 401` 또는 `HTTP 403` → 키가 틀렸거나 만료됐어요.
  - `Get Pages site failed` → 4번 Pages Source가 GitHub Actions인지 확인해요.
- **자동 실행이 멈춤**: 공개 저장소에 60일 동안 변화가 없으면 GitHub가 예약 실행을 멈출 수 있어요. 그러면 `Actions` 탭에서 다시 켜면 돼요.
- **페이지 파일을 더블클릭하면 데이터가 안 떠요**: 정상이에요. 브라우저가 내 컴퓨터 파일끼리는 데이터를 못 읽게 막아요. 올린 주소로 접속하면 돼요.

## 내 서버에서 돌리고 싶다면 (선택)

Node 18 이상이 있으면 GitHub 없이도 돼요. 키는 파일 하나에만 두고, **`site` 폴더만** 웹에 공개해요.

키 파일 만들기 (열리면 키를 붙여 넣고 저장해요)

```
nano ~/.er_api_key
```

```
chmod 600 ~/.er_api_key
```

데이터 받기

```
cd er-simulator-public
```

```
ER_API_KEY="$(cat ~/.er_api_key)" node scripts/update-data.mjs
```

6시간마다 자동 실행 (`crontab -e`로 열고 아래 한 줄을 추가해요. 경로는 실제 위치로 바꿔요)

```
23 */6 * * * cd /경로/er-simulator-public && ER_API_KEY="$(cat ~/.er_api_key)" node scripts/update-data.mjs >> update.log 2>&1
```

## 데이터 출처

게임 데이터는 [이터널 리턴 Open API](https://developer.eternalreturn.io/)에서 가져와요. 이 사이트는 팬이 만든 비공식 도구예요.
