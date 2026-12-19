# 세상탈출위키

친구들(세상탈출 단톡방)이 함께 쓰는 나무위키 스타일 위키예요.

- 사이트: https://son1cflash.github.io/uri-wiki/
- 문서는 `w/문서이름.txt` 파일이에요. 나무위키 문법을 거의 그대로 써요.
- 사진은 `files/` 폴더에, 멤버 사진은 `files/멤버/이름.jpg`로 올려요.
- 편집 방법은 위키의 "위키 사용법" 문서를 보세요.

## 친구 초대하기
저장소 **Settings → Collaborators → Add people**에서 친구 GitHub 아이디를 추가하면 편집할 수 있어요.

## 구조
- `index.html`, `app.js`, `parser.js`, `style.css`, `config.js`: 위키 화면
- `.github/workflows/pages.yml`: 문서가 바뀔 때마다 사이트를 다시 올리고 `index.json`(목록, 검색, 최근 변경)을 만들어요

## 위키 안에서 직접 편집하기

기본적으로 편집 화면과 미리보기는 제공하지만, 편집 API가 없으면 저장 버튼이 비활성화됩니다. 기존 GitHub 편집 링크는 유지됩니다.

### 관리자 최초 설정 (Cloudflare Workers 무료 플랜)

1. GitHub에서 이 저장소에만 접근 가능한 fine-grained PAT를 발급합니다. Repository permissions 중 **Contents: Read and write**만 부여하고 만료일을 지정합니다. 저장소 소유자 또는 권한 있는 관리자가 발급해야 합니다.
2. 저장소를 로컬에 받고 `worker/`에서 아래 명령을 실행합니다. Wrangler는 공식 Cloudflare CLI입니다.
   ```sh
   cd worker
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler secret put WIKI_PASSWORD
   ```
   마지막 두 명령에서 각각 토큰과 16자 이상의 **무작위 공용 비밀번호**를 입력합니다. 토큰이나 비밀번호를 채팅, config.js, 커밋 또는 로그에 기록하지 마세요.
3. 배포된 HTTPS Worker 주소(끝에 /save 없이)를 `config.js`의 `editApi`에 넣고 커밋합니다. 기본 허용 Origin은 `https://son1cflash.github.io`입니다. 다른 주소를 이용하려면 Worker 설정도 변경합니다.
4. 테스트 문서를 만들어 저장하고, GitHub 커밋 및 Pages 배포를 확인합니다.
5. 공용 비밀번호는 참여자에게만 공유합니다. 비밀번호가 노출되면 즉시 교체합니다.

GitHub 토큰은 Worker에서만 사용됩니다. Worker는 w/ 아래 .txt 문서만 쓸 수 있고, 기존 문서의 Git SHA를 검증해 동시 수정 충돌 시 저장을 거절합니다. 편집자 이름은 스스로 입력하는 기록용 별명이며 인증된 개인 식별 정보가 아닙니다. 조회는 기존과 같이 공개이고, 공용 비밀번호는 읽기 권한을 숨기지 않습니다. 이미지 업로드는 기존 GitHub 방식을 사용합니다. 공용 비밀번호는 충분히 길고 무작위로 만들고, 실제 배포 시 Cloudflare의 요청 제한 규칙 등 추가 공격 방어를 설정하세요.

테스트:
```sh
node --test tests/editor-worker.test.mjs
```
