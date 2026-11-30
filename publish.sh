#!/usr/bin/env bash
# 한푼줍줍 GitHub Pages 배포 스크립트
# 사용: bash publish.sh            (저장소가 이미 있을 때 푸시 + Pages 활성화 + 확인)
#       bash publish.sh --check    (배포 상태만 확인)
set -u
OWNER="semisonic1988-ux"
REPO="hanpun"
DIR="$(cd "$(dirname "$0")" && pwd)"
URL="https://${OWNER}.github.io/${REPO}/"

if ! gh repo view "${OWNER}/${REPO}" --json name >/dev/null 2>&1; then
  echo "저장소 ${OWNER}/${REPO} 가 아직 없습니다."
  echo "https://github.com/new?name=${REPO}&visibility=public&description=%ED%95%9C%ED%91%BC%EC%A3%BC%EC%A3%BD%20%EC%9D%B4%EB%B2%A4%ED%8A%B8%20%EB%AA%A8%EC%95%84%EB%B3%B4%EA%B8%B0"
  exit 2
fi

if [ "${1:-}" != "--check" ]; then
  cd "$DIR" || exit 1
  git remote get-url origin >/dev/null 2>&1 || \
    git remote add origin "https://github.com/${OWNER}/${REPO}.git"
  git push -u origin main || exit 1
fi

# Pages 활성화 (이미 켜져 있으면 무시)
gh api -X POST "repos/${OWNER}/${REPO}/pages" \
  -f 'source[branch]=main' -f 'source[path]=/' >/dev/null 2>&1

echo "--- pages 상태 ---"
gh api "repos/${OWNER}/${REPO}/pages" --jq '{status, html_url, source: .source.branch + ":" + .source.path}' 2>&1
echo "--- 최근 빌드 ---"
gh api "repos/${OWNER}/${REPO}/pages/builds/latest" --jq '{status, created_at, updated_at, error: .error.message}' 2>&1
echo "--- HTTP 확인 ---"
for i in $(seq 1 20); do
  code=$(curl -s -o /tmp/hanpun.html -w '%{http_code}' "$URL")
  echo "try $i: HTTP $code $(wc -c < /tmp/hanpun.html) bytes"
  if [ "$code" = "200" ] && grep -q '한푼줍줍' /tmp/hanpun.html; then
    echo "OK: $URL"
    grep -o '<title>[^<]*</title>' /tmp/hanpun.html
    exit 0
  fi
  sleep 15
done
echo "아직 준비되지 않았습니다. 몇 분 뒤 --check 로 다시 확인하세요."
exit 1
