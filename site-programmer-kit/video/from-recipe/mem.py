# Usage: python3 -I mem.py CMD...  -> prints "peak_rss_mb=<n> exit=<code>" for the child process tree's largest process
import resource, subprocess, sys
r = subprocess.run(sys.argv[1:], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
print("peak_rss_mb=%d exit=%d" % (resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss // 1024, r.returncode))
