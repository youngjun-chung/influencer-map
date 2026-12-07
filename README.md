# 강남 인플루언서 맛집 지도

유튜브에서 소개된 서울 강남구 식당을 지도에 표시합니다. 데이터는 [공개 읽기 전용 Google 시트](https://docs.google.com/spreadsheets/d/1D_03f8j1U21FRCpFgJbQkB7FyZrievAlFmNCp0t8La0/edit)에서 읽습니다.

## 데이터 갱신

시트의 기존 열 구조에 맞춰 행을 직접 추가하거나 수정하세요. 사이트는 새 방문 시 최신 데이터를 읽으며, 서버는 최대 5분간 결과를 보관합니다. 즉시 확인하려면 `/api/places?refresh=1`을 여세요. 시트를 공개 읽기 전용으로 유지해야 사이트가 데이터를 가져올 수 있습니다.

## Cloudflare Workers 배포

1. 이 폴더를 GitHub 저장소의 루트에 올립니다.
2. Cloudflare 대시보드의 **Workers & Pages → Create application → GitHub**에서 저장소를 연결합니다.
3. Worker 이름을 `gangnam-influencer-map`으로 설정하고, 빌드 명령을 `node scripts/build.mjs`, 배포 명령을 `npx wrangler deploy`로 설정합니다.
4. 배포 후 `*.workers.dev` 주소에서 지도를 확인합니다.

코드를 변경하면 GitHub의 새 커밋이 배포를 트리거합니다. 식당 데이터만 수정할 때는 재배포할 필요가 없습니다.

## 로컬 확인

`node scripts/build.mjs`를 실행한 뒤 `dist/server/index.js`가 생성되는지 확인하세요.

## 운영 참고

현재 길찾기는 FOSSGIS의 공개 시험용 라우팅 서버를 사용합니다. 이용량이 많아지면 자체 라우팅 또는 상용 길찾기 서비스로 교체해야 합니다. 브라우저 위치 권한이 있어야 현 위치 길찾기를 사용할 수 있습니다.
