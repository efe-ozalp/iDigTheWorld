"""
Polite, cached calls to Wikimedia for the offline build scripts.

One request at a time, at most one a second across every script on this
machine, with Retry-After obeyed. Wikimedia allows a client that names no
contact address 10 requests a minute, and 200 with one: set CONTACT to a shared
address (never a personal one) to go faster. Answers are kept in the work folder, so a
build that was stopped carries on where it left off and asks nothing twice.
"""
import fcntl
import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

GAP_SECONDS = 1.05
CONTACT = os.environ.get('CONTACT', '').strip()
AGENT = 'iDigTheWorld/1.0' + (f' ({CONTACT})' if CONTACT else '')


class Wikimedia:
    def __init__(self, work):
        self.cache = os.path.join(work, 'wikimedia')
        os.makedirs(self.cache, exist_ok=True)
        self.gate = os.path.join(work, 'wikimedia.gate')
        self.asked = 0

    def get(self, host, **params):
        """One API answer, from the cache or the network."""
        return self._cached(f'https://{host}/w/api.php?' + urllib.parse.urlencode({'format': 'json', 'formatversion': 2, **params}))

    def sparql(self, query):
        """Rows from the Wikidata query service, as plain dicts of text."""
        answer = self._cached('https://query.wikidata.org/sparql', urllib.parse.urlencode({'query': query, 'format': 'json'}))
        return [{k: v['value'] for k, v in row.items()} for row in answer['results']['bindings']]

    def _cached(self, url, body=None):
        path = os.path.join(self.cache, hashlib.sha1((url + (body or '')).encode()).hexdigest() + '.json')
        if os.path.exists(path):
            with open(path, encoding='utf8') as f:
                return json.load(f)
        answer = self._ask(url, body)
        with open(path + '.part', 'w', encoding='utf8') as f:
            json.dump(answer, f, ensure_ascii=False)
        os.replace(path + '.part', path)
        return answer

    def _ask(self, url, body):
        for attempt in range(6):
            # The gate file holds the time of the last request by any script.
            with open(self.gate, 'a+') as gate:
                fcntl.flock(gate, fcntl.LOCK_EX)
                gate.seek(0)
                last = float(gate.read() or 0)
                time.sleep(max(0, min(GAP_SECONDS, last + GAP_SECONDS - time.time())))
                gate.truncate(0)
                gate.write(str(time.time()))
                gate.flush()
                self.asked += 1
                try:
                    request = urllib.request.Request(url, data=body.encode() if body else None, headers={'User-Agent': AGENT, 'Accept': 'application/json'})
                    with urllib.request.urlopen(request, timeout=70) as reply:
                        answer = json.load(reply)
                    if answer.get('error', {}).get('code') in ('maxlag', 'ratelimited'):
                        raise OSError(answer['error']['code'])
                    return answer
                except urllib.error.HTTPError as err:
                    wait = int(err.headers.get('Retry-After') or 0) if err.code in (429, 503) else 0
                    if err.code in (400, 404):
                        raise
                    print(f'  retry {attempt + 1}: HTTP {err.code}, waiting {max(wait, 5 * (attempt + 1))} s', flush=True)
                    time.sleep(max(wait, 5 * (attempt + 1)))
                except (OSError, ValueError) as err:
                    print(f'  retry {attempt + 1}: {type(err).__name__} {str(err)[:60]}', flush=True)
                    time.sleep(5 * (attempt + 1))
        raise RuntimeError(f'Wikimedia did not answer: {url[:120]}')

    def batches(self, host, key, values, size=50, **params):
        """The same question about many titles or ids, `size` at a time, following "continue"."""
        values = list(values)
        for at in range(0, len(values), size):
            more = {}
            while True:
                answer = self.get(host, **{key: '|'.join(values[at:at + size])}, **params, **more)
                yield answer
                if 'continue' not in answer:
                    break
                more = answer['continue']
