"""War Room Clock: starts "Build and deploy" on time.

GitHub skips or delays most scheduled runs (Dec 19-22 2026: about 2 of 4 builds a day ran, one gap was 22 hours).
Runs started on demand aren't dropped, so this one long job wakes every minute and starts the build at the times below,
then starts the next Clock before GitHub's 6-hour limit. Same idea as the dashboard's Clock; it needs its own because
a repo's built-in token can only start jobs in that repo.
"""
import datetime as dt, os, subprocess, sys, time

# UTC. 8:22 AM to 10:22 PM Central (an hour later in summer) every 2 hours, plus 3:42 PM once the afternoon NBA picks are in
TIMES = {(h, 22) for h in (14, 16, 18, 20, 22, 0, 2, 4)} | {(21, 42)}
MINUTES, REPO = 340, os.environ.get('GITHUB_REPOSITORY', 'kfarris85/war-room')
utc = lambda: dt.datetime.now(dt.timezone.utc)

def start(wf):
    for wait in (0, 20, 40):
        time.sleep(wait); r = subprocess.run(['gh', 'workflow', 'run', wf, '-R', REPO, '--ref', 'main'], capture_output=True, text=True)
        print(f'{utc():%H:%M:%S} UTC start {wf}:', 'ok' if r.returncode == 0 else (r.stderr or r.stdout).strip()[:200], flush=True)
        if r.returncode == 0: return True
    return False

def ran_since(t):
    r = subprocess.run(['gh', 'api', f'repos/{REPO}/actions/workflows/site.yml/runs?created=>={t:%Y-%m-%dT%H:%M:%SZ}&per_page=1', '-q', '.total_count'], capture_output=True, text=True)
    return r.returncode != 0 or r.stdout.strip() != '0'

done = set()
def after_runs():
    """Jan 1 2027: GitHub never starts "Email alerts" for a run the Clock started, so a failed build sent no email. See notify.sweep."""
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import notify
        notify.sweep(done)
    except Exception as e: print('follow-up failed:', repr(e)[:300], flush=True)

if __name__ == '__main__':
    begin = utc(); seen = begin.replace(second=0, microsecond=0) - dt.timedelta(minutes=20); ok = True   # look back 20 min for one missed at the hand-off
    while utc() - begin < dt.timedelta(minutes=MINUTES):
        now = utc().replace(second=0, microsecond=0); due = None
        while seen < now:
            seen += dt.timedelta(minutes=1)
            if (seen.hour, seen.minute) in TIMES: due = seen
        if due and not (due < now and ran_since(due)): ok = start('site.yml') and ok
        after_runs()
        time.sleep(60 - utc().second)
    ok = start('clock.yml') and ok
    sys.exit(0 if ok else 1)
