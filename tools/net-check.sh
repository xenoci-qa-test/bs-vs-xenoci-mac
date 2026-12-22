#!/bin/bash
now() { python3 -c 'import time;print("%.3f" % time.time())'; }
git --version; type -a git | head -3
git config --show-origin --get-regexp 'url\.|http\.' | grep -vi extraheader
env | grep -iE '^(https?|all|no)_proxy=' | sed -E 's#//[^@/]*@#//***@#'
bad=0
for round in 1 2 3; do
  for r in Alamofire/Alamofire@5.10.2 SnapKit/SnapKit@5.7.1 ReactiveX/RxSwift@6.9.0 SDWebImage/SDWebImage@5.21.0 airbnb/lottie-ios@4.5.1 SwiftyJSON/SwiftyJSON@5.0.2 hackiftekhar/IQKeyboardManager@7.1.1; do
    d=$(mktemp -d); s=$(now)
    if GIT_TRACE_CURL=$d/trace GIT_TRACE_CURL_NO_DATA=1 git clone -q "https://github.com/${r%@*}.git" "$d/c" --template= --single-branch --depth 1 --branch "${r#*@}" 2>$d/err; then ok=ok; else ok=FAIL; bad=$((bad+1)); fi
    echo "NET round=$round repo=${r%@*} start=$s end=$(now) $ok"
    if [ $ok = FAIL ]; then
      grep -vE 'advice|detached' $d/err | tail -3
      grep -E '== Info|HTTP/|=> Send header: (CONNECT|GET|POST)' $d/trace | grep -viE 'authorization|token' | cut -c1-200 | tail -40
    fi
    rm -rf "$d"
  done
done
for i in $(seq 1 20); do
  curl -sS -o /dev/null -w "CURL i=$i code=%{http_code} connect=%{time_connect} tls=%{time_appconnect} total=%{time_total} err=%{errormsg}\n" https://github.com/Alamofire/Alamofire.git/info/refs?service=git-upload-pack
done
echo "NET_BAD $bad of 21"
