"""Storage backends. The game only ever calls get(key) and put(key, doc, new).

ShadeStore - the real thing: every room is one record in your shadeDB partition,
             reached with plain HTTPS POSTs (standard library only).
FileStore  - offline mode: a local JSON file, so the game runs with no network
             and no account. Also the default until you add credentials.
"""
import hashlib
import http.client
import json
import os
import re
import secrets
import socket
import threading
import time
import urllib.parse
from pathlib import Path


class FileStore:
    name = "local file"
    online = False
    partition = "local file"

    def describe(self):
        return "this device (offline mode)"

    def __init__(self, path):
        self.path = Path(path)
        self.lock = threading.Lock()
        self.docs = json.loads(self.path.read_text()) if self.path.exists() else {}

    def get(self, key, fresh=False, wait=0):
        with self.lock:
            doc = self.docs.get(key)
            return json.loads(json.dumps(doc)) if doc else None

    def _flush(self):
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.docs))
        tmp.replace(self.path)

    def put(self, key, doc, new=False):
        with self.lock:
            self.docs[key] = json.loads(json.dumps(doc))
            self._flush()

    def delete(self, key):
        with self.lock:
            if self.docs.pop(key, None) is not None:
                self._flush()


class ShadeError(Exception):
    def __init__(self, code, detail=""):
        super().__init__(f"{code} {detail}".strip())
        self.code, self.detail = code, detail


class ShadeClient:
    """Minimal shadeDB HTTP client.

    Each thread keeps one HTTPS connection open and reuses it, so a query costs one
    network round trip instead of a fresh TCP + TLS handshake every time. That alone
    removes several round trips per request, which matters most on a slow link.
    Retries ERR_TRY_AGAIN, HTTP 429 and (for reads and updates) dropped connections.
    """

    def __init__(self, endpoint, dbid, cluster_token, connection_token, timeout=10):
        self.endpoint, self.dbid, self.timeout = endpoint, dbid, timeout
        self.cluster_token, self.connection_token = cluster_token, connection_token
        self.u = urllib.parse.urlsplit(endpoint)
        self.local = threading.local()

    @property
    def host(self):
        return self.u.hostname

    @property
    def port(self):
        return self.u.port or (443 if self.u.scheme == "https" else 80)

    def _new_conn(self):
        cls = http.client.HTTPSConnection if self.u.scheme == "https" else http.client.HTTPConnection
        return cls(self.u.hostname, self.u.port, timeout=self.timeout)

    def _post(self, snl, fresh=False):
        body = json.dumps({"token": self.cluster_token, "cntoken": self.connection_token,
                           "dbid": self.dbid, "SNL": snl}).encode()
        path = (self.u.path or "/") + (("?" + self.u.query) if self.u.query else "")
        for attempt in (0, 1):
            old = None if fresh else getattr(self.local, "conn", None)
            conn = old or self._new_conn()
            try:
                conn.request("POST", path, body, {"Content-Type": "application/json"})
                res = conn.getresponse()
                raw = res.read()
            except (http.client.HTTPException, OSError) as exc:
                conn.close()
                self.local.conn = None
                if old is not None and attempt == 0 and isinstance(
                        exc, (http.client.RemoteDisconnected, ConnectionResetError, BrokenPipeError,
                              http.client.BadStatusLine, http.client.CannotSendRequest)):
                    continue  # the server closed an idle connection before seeing the request
                raise ShadeError("HTTP_UNREACHABLE", str(exc)) from None
            if fresh or res.will_close:
                conn.close()
                if not fresh:
                    self.local.conn = None
            else:
                self.local.conn = conn
            if res.status >= 400:
                raise ShadeError(f"HTTP_{res.status}", res.getheader("Retry-After") or "")
            try:
                return json.loads(raw)
            except ValueError:
                raise ShadeError("HTTP_BAD_RESPONSE", raw[:80].decode("utf-8", "replace")) from None

    def tcp_rtt(self, n=5):
        """Milliseconds to open a bare TCP connection to the database host: the network round trip."""
        ip = socket.getaddrinfo(self.host, self.port, type=socket.SOCK_STREAM)[0][4][0]  # DNS is not timed
        out = []
        for _ in range(n):
            t = time.perf_counter()
            s = socket.create_connection((ip, self.port), timeout=5)
            out.append((time.perf_counter() - t) * 1000)
            s.close()
        return out

    def query(self, snl, retry_network=True, fresh=False):
        for attempt in range(5):
            try:
                data = self._post(snl, fresh=fresh)
            except ShadeError as exc:
                if exc.code == "HTTP_429" and attempt < 2:
                    time.sleep(min(float(exc.detail or 1), 3))
                    continue
                if exc.code == "HTTP_UNREACHABLE" and retry_network and attempt < 2:
                    time.sleep(0.4 * (attempt + 1))  # a dropped connection on a phone, say
                    continue
                raise
            if not (isinstance(data, dict) and data.get("status") == "failed"):
                return data.get("message") if isinstance(data, dict) else data
            code, _, detail = str(data.get("message", "query failed")).partition(";")
            if code.strip() == "ERR_TRY_AGAIN" and attempt < 4:
                time.sleep(0.1 * 2 ** attempt)
                continue
            raise ShadeError(code.strip(), detail.strip())


def _esc(value):
    return re.sub(r"([:;&|/\\])", r"\\\1", value)


# Errors that mean "fix your setup", never "record not found".
_HARD = {"ERR_PARTITION_NOT_EXIST", "ERR_SNL_SYNTAX_MALFORMED", "ERR_MAINTENANCE_ACTIVE",
         "ERR_INGESTION_PAUSED", "ERR_OUT_OF_SCOPE"}


def miss_wait():
    """Seconds a join keeps looking for a room or clan that was just created elsewhere (HD_MISS_WAIT, default 4)."""
    try:
        return max(0.0, float(os.environ.get("HD_MISS_WAIT", "4")))
    except ValueError:
        return 4.0


def _is_miss(code):
    """Only an explicit "no such record" answer counts as a miss. Everything else (a token without READ
    permission, a partition outside the cluster's scope, an expired cluster...) used to be swallowed and
    reported to players as "no clan has that cable ID". Now it surfaces as the real database error."""
    return any(w in code for w in ("NOT_FOUND", "NO_MATCH", "NO_RECORD", "NO_SUCH"))


class ShadeStore:
    """One room = one record in the partition: {"room": key, "data": "<room JSON>"}.

    The whole room document rides in `data`, so game rules can change without
    schema changes. Credentials stay in this server process, never in the browser.

    Reads are defensive. This server is the only writer, so it remembers the newest
    version of every room it has written (`latest`). If shadeDB ever answers with an
    older copy (duplicate records for one room, or a lagging read), the newer version
    wins and is written back (it only ever fires if the database answers with something
    older than what this server just wrote, and it logs when it does). Caching proper is
    shadeDB's job, so there is no app-side cache unless HD_CACHE_TTL is set above 0, which
    lets many
    polling clients share one database read.
    """
    name = "shadeDB"
    online = True

    def __init__(self):
        endpoint = os.environ["SHADEDB_ENDPOINT"]
        self.partition = os.environ.get("SHADEDB_PARTITION", "duelers")
        self.ttl = float(os.environ.get("HD_CACHE_TTL", "0"))
        self.cache, self.latest, self.warned, self.healed = {}, {}, set(), {}
        self.bust_ok = True
        self.missing = set()
        self.alerts, self.last_verify = [], None
        self.client = ShadeClient(
            endpoint,
            os.environ.get("SHADEDB_DBID") or endpoint.rstrip("/").rsplit("/", 1)[-1],
            os.environ["SHADEDB_CLUSTER_TOKEN"],
            os.environ["SHADEDB_CONNECTION_TOKEN"],
            timeout=float(os.environ.get("SHADEDB_TIMEOUT", "10")),
        )

    def _head(self):
        return f"partition #{self.partition}#;\n"

    @staticmethod
    def _age(doc):
        """Orders versions of one room: later save first, then higher revision."""
        return (doc.get("updated", 0), doc.get("rev", 0)) if isinstance(doc, dict) else (0, 0)

    def _update_stmt(self, key, raw):
        return f"{self._head()}UPDATE;\nstr<room>::str<{_esc(key)}>;\n{json.dumps({'data': raw})};"

    def describe(self):
        """Where this server is reading and writing. Shown in 'not found' messages and /api/health."""
        return f"partition '{self.partition}' on database {self.fingerprint}"

    @property
    def fingerprint(self):
        return hashlib.sha1(self.client.dbid.encode()).hexdigest()[:6]

    def _select(self, key, bust=False):
        """The FETCH for one room. With bust=True a throwaway comment makes the statement text unique, so a
        'not found' answer the database remembered for this exact statement cannot be served again. (A
        creator's pre-insert existence check is exactly such a statement.) If the engine rejects comments
        we learn it once and stop sending them."""
        c = f"/ q{secrets.token_hex(4)} /\n" if bust and self.bust_ok else ""
        return f"{self._head()}{c}FETCH;\nstr<room>::str<{_esc(key)}>;"

    def _rows(self, key, bust=False):
        try:
            rows = self.client.query(self._select(key, bust))
        except ShadeError as exc:
            if exc.code == "ERR_SNL_SYNTAX_MALFORMED" and bust and self.bust_ok:
                self.bust_ok = False  # this engine does not take comments: carry on without them
                return self._rows(key, False)
            if _is_miss(exc.code):
                return []
            raise  # HTTP_*, scope, permission, partition, maintenance: tell the player the truth
        if isinstance(rows, dict):
            rows = [rows]
        found = []
        for row in rows if isinstance(rows, list) else []:
            if isinstance(row, dict) and row.get("room") == key and "data" in row:
                if "cable_id" in row and "game_room" in row:
                    self.missing.discard(key)
                else:
                    self.missing.add(key)  # written before these fields existed: filled in on the next read
                try:
                    found.append((self._age(json.loads(row["data"])), row["data"]))
                except ValueError:
                    pass
        return found

    def get(self, key, fresh=False, wait=0):
        doc = self._get(key, fresh)
        t0 = time.time()
        while doc is None and wait and time.time() - t0 < wait:  # a record made a moment ago on another server may take a moment to show
            time.sleep(0.4)
            doc = self._get(key, True)
        return doc

    def _get(self, key, fresh=False):
        hit = self.cache.get(key)
        if hit and not fresh and time.time() - hit[0] < self.ttl:
            return json.loads(hit[1])
        found = self._rows(key, bust=fresh)
        if not found and not fresh:
            found = self._rows(key, bust=True)  # a miss is never trusted until a never-seen-before query agrees
            if found:
                print(f"[shadeDB] {key}: a cached 'not found' hid a record that exists. Healed.")
        if len(found) > 1 and key not in self.warned:
            self.warned.add(key)
            print(f"[shadeDB] WARNING: {len(found)} records share room={key}. Mark `room` as a unique "
                  f"field in {self.describe()} (see README). Using the newest copy.")
        best = max(found, key=lambda f: f[0]) if found else None
        mine = self.latest.get(key)
        if mine and (best is None or best[0] < mine[0]):
            print(f"[shadeDB] stale read for {key}: using the newer copy this server wrote")
            best = mine
            if time.time() - self.healed.get(key, 0) > 5:  # converge the database on our copy
                self.healed[key] = time.time()
                try:
                    self.client.query(self._update_stmt(key, mine[1]))
                except ShadeError as exc:
                    print(f"[shadeDB] heal {key}: {exc}")
        if best is None:
            self.cache.pop(key, None)
            return None
        self.cache[key] = (time.time(), best[1])
        doc = json.loads(best[1])
        if key in self.missing and time.time() - self.healed.get("x" + key, 0) > 60:
            self.healed["x" + key] = time.time()
            try:  # older records gain the unique fields the first time anyone reads them
                self.client.query(f"{self._head()}UPDATE;\nstr<room>::str<{_esc(key)}>;\n{json.dumps(extras(key, doc))};")
                self.missing.discard(key)
            except ShadeError as exc:
                if exc.code == "ERR_NO_CHANGES_MADE":
                    self.missing.discard(key)
                else:
                    print(f"[shadeDB] could not add cable_id/game_room to {key}: {exc}")
        return doc

    def _verify_later(self, key):
        """Read a brand-new record back in the background. Slow visibility is normal for some setups, so this only
        warns (console and /api/health) instead of failing the create that already succeeded."""
        def run():
            t0 = time.time()
            for wait in (0, 0.3, 0.6, 1, 1.5, 2, 3):
                time.sleep(wait)
                try:
                    if self._rows(key, bust=True):
                        if time.time() - t0 > 1.5:
                            print(f"[shadeDB] {key} became readable after {time.time() - t0:.1f}s: this database shows new records late")
                        return
                except ShadeError as exc:
                    self._alert(f"{key}: {exc.code} while reading it back from {self.describe()}")
                    return
            self._alert(f"{key} was written but is still unreadable after {time.time() - t0:.0f}s in {self.describe()}. "
                        "Check the cluster's READ permission and scope, and that every player uses the same partition.")
        t = threading.Thread(target=run, daemon=True)
        t.start()
        return t

    def _alert(self, text):
        print(f"[shadeDB] WARNING: {text}")
        self.alerts = (self.alerts + [dict(at=int(time.time()), text=text)])[-10:]

    def put(self, key, doc, new=False):
        raw = json.dumps(doc, separators=(",", ":"))
        try:
            if new:  # an insert is never repeated blindly
                self.client.query(f"{self._head()}INSERT;\n{json.dumps({'room': key, 'data': raw, **extras(key, doc)})};",
                                  retry_network=False, fresh=True)
            else:
                self.client.query(self._update_stmt(key, raw))
        except ShadeError as exc:
            if exc.code != "ERR_NO_CHANGES_MADE":
                raise
        if new:
            self.last_verify = self._verify_later(key)  # never blocks or fails the create
        self.cache[key] = (time.time(), raw)
        self.latest[key] = (self._age(doc), raw)
        if len(self.latest) > 500:  # keep memory bounded: drop the oldest rooms
            for k, _ in sorted(self.latest.items(), key=lambda kv: kv[1][0])[:100]:
                self.latest.pop(k, None)

    def delete(self, key):
        """Remove the room. If duplicates exist (room not unique), keep deleting until none are left."""
        for _ in range(5):
            try:
                self.client.query(f"{self._head()}DELETE;\nstr<room>::str<{_esc(key)}>;")
            except ShadeError as exc:
                if exc.code.startswith("HTTP_") or exc.code in _HARD:
                    raise
                break  # nothing (more) to delete
            try:
                rows = self.client.query(f"{self._head()}FETCH;\nstr<room>::str<{_esc(key)}>;")
            except ShadeError:
                break
            if not (isinstance(rows, list) and any(isinstance(r, dict) and r.get("room") == key for r in rows)):
                break
        self.cache.pop(key, None)
        self.latest.pop(key, None)


def extras(key, doc):
    """cable_id and game_room are unique fields in the partition. Every record carries both, because a unique
    field with no value can collide on some engines. The one that does not apply holds "-<key>", which is
    still unique. Clans (cl_*) put their cable ID in cable_id; rooms (hd_*) put their key in game_room."""
    cid = str(doc.get("id") or "") if key.startswith("cl_") else ""
    return {"cable_id": cid or "-" + key, "game_room": key if key.startswith("hd_") else "-" + key}


def selftest(store):
    """Write, read back on a brand new connection, update and delete one scratch record."""
    key, out = "hd_selftest", dict(backend=store.name, where=store.describe())
    if not store.online:
        return dict(out, ok=True, note="offline mode: nothing to check")
    try:
        try:
            store.delete(key)
        except ShadeError:
            pass
        t = time.perf_counter()
        store.put(key, dict(key=key, rev=1, updated=int(time.time())), new=True)
        out["write_ms"] = round((time.perf_counter() - t) * 1000)
        t = time.perf_counter()
        seen = None
        while time.perf_counter() - t < 8:  # how long until a second read sees the new record?
            if store.client.query(store._select(key, True), fresh=True):
                seen = round((time.perf_counter() - t) * 1000)
                break
            time.sleep(0.1)
        out["visible_after_ms"] = seen
        out["read_back"] = seen is not None
        out["alerts"] = getattr(store, "alerts", [])
        store.delete(key)
        out["ok"] = seen is not None
    except ShadeError as exc:
        out.update(ok=False, error=exc.code, detail=exc.detail)
    return out


def make_store(base_dir):
    needed = ("SHADEDB_ENDPOINT", "SHADEDB_CONNECTION_TOKEN", "SHADEDB_CLUSTER_TOKEN")
    offline = os.environ.get("HD_MODE", "").lower() == "offline"
    if not offline and all(os.environ.get(k) for k in needed):
        return ShadeStore()
    return FileStore(Path(base_dir) / ".local-db.json")
