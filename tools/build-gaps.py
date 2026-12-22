import collections, subprocess, sys, time
out = open(sys.argv[1], 'w')
p = subprocess.Popen(sys.argv[2:], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
start = last = time.time()
kind, first = 'start', None
spent, count, gaps = collections.Counter(), collections.Counter(), []
for line in p.stdout:
    out.write(line)
    now = time.time()
    spent[kind] += now - last
    if now - last > 1:
        gaps.append((now - last, last - start, kind))
    last = now
    word = line.split(' ')[0].strip()
    if word.isalnum() and word[:1].isupper():
        kind = word
        count[word] += 1
code = p.wait()
spent[kind] += time.time() - last
out.close()
for k, s in spent.most_common(8):
    print(f'X100P mount spent {k} seconds={s:.1f} count={count[k]}')
for g, at, k in sorted(gaps, reverse=True)[:8]:
    print(f'X100P mount gap {g:.1f}s at {at:.1f}s after {k}')
sys.exit(code)
